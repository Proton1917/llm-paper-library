import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const document = JSON.parse(execFileSync("pandoc", ["--from=gfm", "--to=json", "README.md"], {
  cwd: root,
  encoding: "utf8",
}));

function paragraphText(inlines) {
  return inlines.map(inline => {
    switch (inline.t) {
      case "Str":
        return inline.c;
      case "Space":
      case "SoftBreak":
      case "LineBreak":
        return " ";
      case "Code":
        return inline.c[1];
      case "Link":
        return paragraphText(inline.c[1]);
      case "RawInline":
        return "";
      default:
        return Array.isArray(inline.c) ? paragraphText(inline.c) : "";
    }
  }).join("");
}

function section(name) {
  const start = document.blocks.findIndex(block =>
    block.t === "Header" && block.c[0] === 2 && paragraphText(block.c[2]) === name);
  if (start === -1) {
    throw new Error(`README.md 缺少「${name}」一节。`);
  }
  const end = document.blocks.findIndex((block, index) =>
    index > start && block.t === "Header" && block.c[0] <= 2);
  return document.blocks.slice(start + 1, end === -1 ? undefined : end);
}

// 本地链接须指向指定目录内的文件；http(s) 链接保留为原始出处。
function links(inlines, directory, suffixes) {
  const local = [];
  const external = [];
  for (const { c: [, label, [href]] } of inlines.filter(inline => inline.t === "Link")) {
    const text = paragraphText(label);
    if (/^https?:\/\//.test(href)) {
      external.push({ label: text, href });
      continue;
    }
    const path = decodeURIComponent(href);
    if (!path.startsWith(`${directory}/`) || !suffixes.some(suffix => path.toLowerCase().endsWith(suffix)) ||
        path.split("/").includes("..") || /[\\?#]/.test(path)) {
      throw new Error(`请使用 ${directory}/ 内的 ${suffixes.join(" 或 ")} 相对链接：${href}`);
    }
    local.push({ label: text, href });
  }
  return { local, external };
}

const cellText = cell => paragraphText(cell[4].flatMap(block => block.c)).trim();
const columns = ["主题", "类型", "标题", "来源", "日期", "阅读版本"];
const table = section("资料").find(block => block.t === "Table");
if (!table) {
  throw new Error("README.md 的「资料」一节需要包含资料索引表。");
}
// Pandoc 的 Table 依次为 attr、caption、colspecs、head、bodies、foot；Cell 最后一项为块内容。
const header = table.c[3][1][0][1].map(cellText);
if (header.join("|") !== columns.join("|")) {
  throw new Error(`资料索引表的列应为：${columns.join(" | ")}`);
}

const items = table.c[4].flatMap(([, , , rows]) => rows.map(([, cells]) => {
  const [topic, type, title, source, date] = cells.slice(0, 5).map(cellText);
  const { local, external } = links(cells[5][4].flatMap(block => block.c), "资料", [".pdf", ".html"]);
  if (!topic || !type || !title) {
    throw new Error(`资料索引表中有一行缺少主题、类型或标题：${title || "（无标题）"}`);
  }
  if (!local.length) {
    throw new Error(`请为「${title}」添加 资料/ 内的 PDF 或网页存档链接。`);
  }
  if (date && !/^\d{4}(-\d{2})?$/.test(date)) {
    throw new Error(`「${title}」的日期请写成 YYYY 或 YYYY-MM：${date}`);
  }
  const item = { topic, type, title, versions: local };
  if (source) item.source = source;
  if (date) item.date = date;
  if (external.length) item.links = external;
  return item;
}));

const seminars = section("组会资料").filter(block => block.t === "BulletList")
  .flatMap(list => list.c.flatMap(item => {
    const inlines = item.flatMap(block => block.c);
    const description = paragraphText(inlines.filter(inline => inline.t !== "Link")).trim();
    return links(inlines, "组会资料", [".html"]).local.map(link => ({ ...link, description }));
  }));

writeFileSync(new URL("../catalog.js", import.meta.url),
  `// 资料和组会条目来自 README.md，由 tools/update-catalog.mjs 生成。\n` +
  `const libraryCatalog = ${JSON.stringify({ items, seminars }, null, 2)};\n`);
