#!/usr/bin/env python3
"""把网页存成资料库风格的离线页面。

流程：SingleFile 抓取网页 → Chrome 把图表 SVG 的计算样式写回元素 → 提取标题、
元信息和正文 → 删除导航、按钮和站点外壳 → 套用资料库样式，输出单个自包含 HTML。

用法（项目根目录）：
  conda run -n base python tools/archive-webpage.py <原网址> 资料/<主题>/<资料目录>/<简短英文名>.html
  已有快照时加 --snapshot <快照路径> 跳过下载。原始快照默认保存在 .artifacts/snapshots/，不提交。
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup, NavigableString, Tag

ROOT = Path(__file__).resolve().parent.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# 在 Chrome 中运行：把 SVG 依赖站点 CSS 的颜色、线型和字号写成内联样式，去掉站点样式后图表仍能正确显示。
INLINE_SVG_STYLES = """
<script>
(() => {
  const props = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity',
    'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'opacity',
    'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'letter-spacing',
    'paint-order', 'marker-start', 'marker-mid', 'marker-end'];
  for (const svg of document.querySelectorAll('svg')) {
    const box = svg.getBoundingClientRect();
    if (box.width && !svg.getAttribute('width')) svg.setAttribute('width', Math.round(box.width));
    if (box.height && !svg.getAttribute('height')) svg.setAttribute('height', Math.round(box.height));
    for (const node of [svg, ...svg.querySelectorAll('*')]) {
      const computed = getComputedStyle(node);
      const rules = props.map(p => `${p}:${computed.getPropertyValue(p)}`);
      // 只保留隐藏状态，布局交给资料库样式表。
      if (computed.display === 'none') rules.push('display:none');
      if (computed.visibility === 'hidden') rules.push('visibility:hidden');
      node.setAttribute('style', rules.join(';'));
    }
  }
})();
</script>
"""

MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec"
DATE_PATTERN = re.compile(rf"\b(?:{MONTHS})[a-z]*\.?\s+\d{{1,2}},\s+\d{{4}}")
DROP_TAGS = ["script", "style", "noscript", "template", "iframe", "form", "input", "select", "textarea",
             "nav", "aside", "dialog", "link", "meta", "object", "embed"]
UI_LABEL = re.compile(r"download|copy|share|expand|collapse|close|menu|play|pause|toggle|open", re.I)
UI_LINK_TEXT = {"see more...", "see more…", "see more", "copy link", "share", "back to top"}
KEEP_ATTRS = {"href", "src", "alt", "title", "id", "colspan", "rowspan", "start", "reversed", "lang",
              "dir", "datetime", "data-layout"}
MEDIA_TAGS = ["img", "svg", "figure", "pre", "table", "video", "picture", "math", "hr", "br"]


def run_singlefile(url: str, snapshot: Path) -> None:
    snapshot.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["npx", "-y", "single-file-cli", url, str(snapshot), f"--browser-executable-path={CHROME}"],
                   check=True, cwd=ROOT)


def inline_svg_styles(snapshot: Path) -> str:
    source = snapshot.read_text(encoding="utf-8")
    marker = source.lower().rfind("</body>")
    patched = source[:marker] + INLINE_SVG_STYLES + source[marker:] if marker != -1 else source + INLINE_SVG_STYLES
    with tempfile.TemporaryDirectory() as tmp:
        page = Path(tmp) / "page.html"
        page.write_text(patched, encoding="utf-8")
        result = subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--window-size=1280,2000", "--virtual-time-budget=5000",
             "--host-resolver-rules=MAP * ~NOTFOUND", "--dump-dom", page.as_uri()],
            check=True, capture_output=True, text=True)
    return result.stdout


def text_of(node: Tag | None) -> str:
    return re.sub(r"\s+", " ", node.get_text(" ", strip=True)) if node else ""


def meta_content(soup: BeautifulSoup, *names: str) -> str:
    for name in names:
        tag = soup.find("meta", attrs={"property": name}) or soup.find("meta", attrs={"name": name})
        if tag and tag.get("content"):
            return html.unescape(tag["content"]).strip()
    return ""


def find_date(text: str) -> str:
    match = DATE_PATTERN.search(text)
    if not match:
        return ""
    raw = re.sub(r"\s+", " ", match.group(0)).replace("Sept", "Sep").replace(".", "")
    for fmt in ("%b %d, %Y", "%B %d, %Y"):
        try:
            return dt.datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            continue
    return ""


def largest(candidates: list[Tag]) -> Tag | None:
    return max(candidates, key=lambda el: len(el.get_text()), default=None)


def extract_anthropic(soup: BeautifulSoup) -> dict:
    """anthropic.com 的文章页：article > header（标题、封面、元信息）+ 正文 + 致谢。"""
    article = soup.find("article")
    header = article.find("header")
    date = ""
    for dt_tag in header.find_all("dt"):
        if text_of(dt_tag).lower().startswith("published"):
            date = find_date(text_of(dt_tag.find_next_sibling("dd")))
    body = largest(article.select('[class*="_body"]'))
    cover = header.select_one('[class*="Cover"] img')
    blocks = ([cover] if cover else []) + [child for child in body.children if isinstance(child, Tag)]
    appendix = [section for section in article.find_all("section", recursive=False)
                if "acknowledg" in text_of(section).lower()]
    # 作者署名来自致谢或正文首段。
    authors = ""
    written = re.search(r"Written by (.+?)(?= with |\.|$)", " ".join(text_of(section) for section in appendix))
    first_paragraph = body.find("p")
    byline = re.match(r"By ([^,.]+)", text_of(first_paragraph)) if first_paragraph else None
    lead_author = body.select_one(":scope > p.post-footnote:first-child")
    if written:
        authors = written.group(1).strip()
    elif byline:
        authors = byline.group(1).strip()
    elif lead_author:
        authors = text_of(lead_author)
        blocks.remove(lead_author)
    footnotes = body.find_next_sibling("div", class_=re.compile(r"_Footnotes$"))
    if footnotes:
        appendix.insert(0, footnotes)
    return {
        "title": text_of(header.find("h1")),
        "site": "Anthropic",
        "date": date,
        "authors": authors,
        "blocks": blocks,
        "appendix": appendix,
    }


def extract_distill(soup: BeautifulSoup) -> dict:
    """Distill 模板的博客（如 Anthropic Safeguards Blog）：d-title、d-byline、d-article、d-appendix。"""
    byline = text_of(soup.find("d-byline"))
    date = find_date(byline)
    # 去掉日期和表示共同一作的星号，整理逗号前多余的空格。
    authors = re.sub(r"\s+,", ",", DATE_PATTERN.sub("", byline).replace("*", "")).strip(" ,")
    site_header = soup.find("header")
    return {
        "title": text_of(soup.find("d-title").find("h1")) or text_of(soup.find("d-title")),
        "site": text_of(site_header) if site_header else "",
        "date": date,
        "authors": authors,
        "blocks": [child for child in soup.find("d-article").children if isinstance(child, Tag)],
        "appendix": [soup.find("d-appendix")] if soup.find("d-appendix") else [],
    }


def extract_x_article(soup: BeautifulSoup, url: str) -> dict:
    title = soup.select_one('article h1[data-article-part="title"]')
    article = title.find_parent("article") if title else None
    body = article.select_one('[data-article-part="body"] .x-article-body') if article else None
    if body is None:
        sys.exit("请保存含完整正文的 X 长文快照后再归档。")
    cover = article.select_one('[data-article-part="cover"] img')
    profile = meta_content(soup, "article:author")
    author = next((link for link in article.find_all("a", href=True)
                   if urljoin(url, link["href"]) == profile and text_of(link)), None)
    published = meta_content(soup, "article:published_time")
    return {
        "title": text_of(title),
        "site": "X",
        "date": dt.datetime.fromisoformat(published).date().isoformat() if published else "",
        "authors": text_of(author),
        "blocks": ([cover] if cover else []) + body.find_all(recursive=False),
        "appendix": [],
    }


def extract_generic(soup: BeautifulSoup) -> dict:
    root = largest(soup.find_all("article")) or largest(soup.find_all("main")) or soup.body
    title = text_of(root.find("h1")) or meta_content(soup, "og:title") or text_of(soup.title)
    if root.find("h1"):
        root.find("h1").decompose()
    return {
        "title": title,
        "site": meta_content(soup, "og:site_name"),
        "date": find_date(text_of(root)[:600]),
        "authors": meta_content(soup, "author"),
        "blocks": [child for child in root.children if isinstance(child, Tag)],
        "appendix": [],
    }


def extract(soup: BeautifulSoup, url: str) -> dict:
    host = urlparse(url).hostname or ""
    if host in {"x.com", "www.x.com"}:
        return extract_x_article(soup, url)
    if soup.find("d-article"):
        return extract_distill(soup)
    if host.endswith("anthropic.com") and soup.find("article") and soup.find("article").find("header"):
        return extract_anthropic(soup)
    return extract_generic(soup)


def in_svg(node: Tag) -> bool:
    return node.name == "svg" or node.find_parent("svg") is not None


def clean(node: Tag, base_url: str) -> None:
    """删除导航、按钮和隐藏元素，只保留内容所需的标签和属性。"""
    for tag in node.find_all(DROP_TAGS):
        tag.decompose()
    for tag in node.find_all(attrs={"data-chart-export-skip": True}):
        tag.decompose()
    for tag in node.find_all(class_=lambda c: c and "sf-hidden" in c):
        tag.decompose()
    for tag in node.find_all(attrs={"hidden": True}):
        tag.decompose()
    for button in node.find_all(["button", "summary"]):
        label = button.get("aria-label", "")
        if not text_of(button) or UI_LABEL.search(label):
            button.decompose()
        else:
            button.name = "span"
    for link in node.find_all("a"):
        if text_of(link).lower() in UI_LINK_TEXT:
            link.decompose()
    # 并排的图表组在去掉类名前做标记，供样式表横向排列。
    for tag in node.find_all(class_=lambda c: c and re.search(r"chart-pair|side-by-side", c)):
        tag["data-layout"] = "pair"
    # SingleFile 常把图片数据放在 srcset（或外层 picture 的 source）里，取最后一个即分辨率最高的内嵌图片。
    for img in ([node] if node.name == "img" else []) + node.find_all("img"):
        if str(img.get("src", "")).startswith("data:"):
            continue
        sources = [img.get("srcset", "")]
        if img.parent and img.parent.name == "picture":
            sources += [source.get("srcset", "") for source in img.parent.find_all("source")]
        embedded = [uri for candidates in sources for uri in re.findall(r"data:[^\s,]+,[^\s,]+", candidates)]
        if embedded:
            img["src"] = embedded[-1]
    for source in node.select("picture > source"):
        source.decompose()
    for tag in [node, *node.find_all(True)]:
        if tag.name and "-" in tag.name and not in_svg(tag):
            tag.name = "div"
        if in_svg(tag):
            tag.attrs.pop("class", None)
            continue
        attrs = {key: value for key, value in tag.attrs.items() if key in KEEP_ATTRS}
        if tag.name == "img":
            if "width" in tag.attrs and "height" in tag.attrs:
                attrs["width"], attrs["height"] = tag["width"], tag["height"]
            attrs["loading"] = "lazy"
        if tag.name == "a" and attrs.get("href") and not attrs["href"].startswith("#"):
            attrs["href"] = urljoin(base_url, attrs["href"])
        if tag.name == "a" and tag.get("role") == "doc-backlink":
            attrs.update({key: tag[key] for key in ("role", "aria-label") if tag.has_attr(key)})
        tag.attrs = attrs
    # 反复删除清理后留下的空容器。
    changed = True
    while changed:
        changed = False
        for tag in node.find_all(["div", "span", "p", "section", "li", "ul", "figure", "figcaption", "header"]):
            if tag.parent is None:
                continue
            if not text_of(tag) and not tag.find(MEDIA_TAGS) and tag.name not in MEDIA_TAGS:
                tag.decompose()
                changed = True


def format_date(iso: str) -> str:
    if not iso:
        return ""
    year, month, day = iso.split("-")
    return f"{year} 年 {int(month)} 月 {int(day)} 日"


def render(info: dict, url: str, lang: str, description: str) -> str:
    library_css = (ROOT / "library.css").read_text(encoding="utf-8")
    page_css = (ROOT / "tools" / "webpage.css").read_text(encoding="utf-8")
    title = html.escape(info["title"])
    display_url = re.sub(r"^https?://(www\.)?", "", url).rstrip("/")
    meta_rows = [("来源", html.escape(info["site"])), ("作者", html.escape(info["authors"])),
                 ("发布", format_date(info["date"])),
                 ("原网页", f'<a href="{html.escape(url)}">{html.escape(display_url)}</a>')]
    meta = "\n".join(f"        <div><dt>{name}</dt><dd>{value}</dd></div>" for name, value in meta_rows if value)
    lede = f'\n      <p class="doc-lede">{html.escape(description)}</p>' if description else ""
    body = "\n".join(str(block) for block in info["blocks"])
    appendix = "\n".join(str(block) for block in info["appendix"])
    appendix_html = f'\n    <section class="doc-appendix">\n{appendix}\n    </section>' if appendix.strip() else ""
    archived = dt.date.today().isoformat()
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{html.escape(description)}">
  <title>{title} · LLM 技术资料库</title>
  <link rel="icon" href="data:,">
  <style>
{library_css}
{page_css}
  </style>
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a href="../../../index.html" class="brand"><span class="book-mark" aria-hidden="true"></span>资料库</a>
      <nav class="site-nav" aria-label="站点导航">
        <a href="../../../index.html#catalog" class="library-return">返回资料库</a>
      </nav>
    </div>
  </header>
  <main class="doc" lang="{lang}">
    <header class="doc-head">
      <h1>{title}</h1>{lede}
      <dl class="doc-meta" lang="zh-CN">
{meta}
      </dl>
    </header>
    <div class="doc-body">
{body}
    </div>{appendix_html}
    <footer class="doc-foot" lang="zh-CN">离线存档，保存于 {archived}。正文、图片和图表的版权归原作者所有，以 <a href="{html.escape(url)}">原网页</a> 为准。</footer>
  </main>
</body>
</html>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description="把网页存成资料库风格的离线页面")
    parser.add_argument("url", help="原网址")
    parser.add_argument("output", type=Path, help="输出路径，如 资料/<主题>/<资料目录>/<简短英文名>.html")
    parser.add_argument("--snapshot", type=Path, help="已有的 SingleFile 快照，给出时跳过下载")
    parser.add_argument("--lang", help="文章正文的语言标签，例如 en")
    args = parser.parse_args()

    snapshot = args.snapshot or ROOT / ".artifacts" / "snapshots" / args.output.name
    if not args.snapshot:
        run_singlefile(args.url, snapshot)
    soup = BeautifulSoup(inline_svg_styles(snapshot), "lxml")
    description = meta_content(soup, "og:description", "description")
    lang = args.lang or ((soup.html.get("lang") if soup.html else "") or "en").split("-")[0]
    info = extract(soup, args.url)
    if description == info["title"]:
        description = ""
    if not info["title"] or not info["blocks"]:
        sys.exit("没有找到标题或正文，请检查快照或为该网站补充提取规则。")
    for block in info["blocks"] + info["appendix"]:
        clean(block, args.url)
    has_content = lambda block: text_of(block) or block.name in MEDIA_TAGS or block.find(MEDIA_TAGS)
    info["blocks"] = [block for block in info["blocks"] if has_content(block)]
    info["appendix"] = [block for block in info["appendix"] if has_content(block)]
    output = args.output if args.output.is_absolute() else ROOT / args.output
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(render(info, args.url, html.escape(lang), description), encoding="utf-8")
    leftovers = BeautifulSoup(output.read_text(encoding="utf-8"), "lxml")
    print(f"已生成 {output.relative_to(ROOT)}：{len(output.read_bytes()) // 1024} KB，"
          f"图片 {len(leftovers.find_all('img'))}，SVG {len(leftovers.find_all('svg'))}，"
          f"按钮 {len(leftovers.find_all('button'))}")


if __name__ == "__main__":
    main()
