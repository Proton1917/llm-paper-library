const { papers, seminars } = libraryCatalog;
const isEnglish = document.documentElement.lang === 'en';
const englishLabels = new Map([
  ['模型架构', 'Model Architecture'],
  ['推理与优化', 'Reasoning and Optimization'],
  ['智能体系统', 'Agent Systems'],
  ['软件测试', 'Software Testing'],
  ['AI 安全', 'AI Safety'],
  ['Anthropic 的文章', 'Anthropic Articles'],
  ['原文', 'Original'],
  ['会议原文', 'Conference paper'],
  ['中文译本', 'Chinese translation'],
  ['中英对照', 'English–Chinese edition'],
  ['官方公开版', 'Official public version'],
  ['Inkling 2 Mini 的循环架构', 'Inkling 2 Mini’s Recurrent Architecture (in Chinese)'],
  ['介绍共享循环、块注意力残差、消息门和计算代价。',
    'An introduction to shared recurrence, block attention residuals, message gates, and computational cost.'],
]);
const label = text => isEnglish ? (englishLabels.get(text) ?? text) : text;
const copy = isEnglish ? {
  all: 'All',
  separator: ': ',
  summary: (total, chinese) => `${total} ${total === 1 ? 'paper' : 'papers'}, ${chinese} with a Chinese edition. Select a title or an edition to read it.`,
  status: (shown, total) => `Showing ${shown} of ${total}`,
  missing: slot => ({ chinese: 'No Chinese translation', bilingual: 'No English–Chinese edition', original: 'No original' })[slot],
} : {
  all: '全部',
  separator: '：',
  summary: (total, chinese) => `收录 ${total} 篇论文，其中 ${chinese} 篇有中文版。点标题或右侧的版本即可阅读。`,
  status: (shown, total) => `显示 ${shown} / ${total} 篇`,
  missing: slot => ({ chinese: '暂无中文译本', bilingual: '暂无中英对照', original: '暂无原文' })[slot],
};

const slots = ['original', 'chinese', 'bilingual'];
const slotOf = versionLabel => {
  if (versionLabel.includes('对照')) return 'bilingual';
  if (versionLabel.includes('中文') || versionLabel.includes('译')) return 'chinese';
  return 'original';
};
const arxivIdOf = paper => {
  for (const version of paper.versions) {
    const match = decodeURIComponent(version.href).match(/(?:^|\/)(\d{4}\.\d{4,5})(?:v\d+)?(?=[\s./（(]|$)/);
    if (match) return match[1];
  }
  return '';
};

const search = document.querySelector('#paper-search');
const chineseOnly = document.querySelector('#chinese-only');
const filters = document.querySelector('.filters');
const resultStatus = document.querySelector('.result-status');
const groupsContainer = document.querySelector('.groups');
const empty = document.querySelector('.empty');
const reader = document.querySelector('.reader');
const readerTitle = document.querySelector('#reader-title');
const readerEditions = document.querySelector('.reader-editions');
const readerExternal = document.querySelector('.reader-external');
const readerFrame = document.querySelector('.reader-frame');
// 窄屏和触屏浏览器对内嵌 PDF 支持不稳定，直接跳转到 PDF。
const inlineReader = window.matchMedia('(min-width: 641px) and (hover: hover)');
let selectedFilter = '';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sheet(slot) {
  const page = element('span', 'sheet-page');
  page.dataset.slot = slot;
  page.setAttribute('aria-hidden', 'true');
  return page;
}

function chooseEdition(paper, selected) {
  const version = paper.versions[selected];
  const pdf = new URL(version.href, document.baseURI);
  readerExternal.href = pdf.href;
  readerFrame.title = `${paper.title}${copy.separator}${label(version.label)}`;
  readerFrame.src = pdf.href;
  Array.from(readerEditions.children).forEach((button, index) => {
    button.setAttribute('aria-pressed', String(index === selected));
  });
}

function openReader(paper, index) {
  readerTitle.textContent = paper.title;
  readerEditions.replaceChildren(...paper.versions.map((version, position) => {
    const button = element('button', 'reader-version');
    button.type = 'button';
    button.append(sheet(slotOf(version.label)), element('span', '', label(version.label)));
    button.addEventListener('click', () => chooseEdition(paper, position));
    return button;
  }));
  chooseEdition(paper, index);
  reader.showModal();
}

function readerLink(link, paper, index) {
  link.href = paper.versions[index].href;
  link.addEventListener('click', event => {
    if (!inlineReader.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openReader(paper, index);
  });
  return link;
}

function entryRow(paper) {
  const row = element('li', 'entry');
  const text = element('div', 'entry-text');
  text.append(readerLink(element('a', 'entry-title', paper.title), paper, 0));

  const arxivId = arxivIdOf(paper);
  // 有 arXiv 编号时链接到摘要页；其余只在首个版本不是普通原文时注明来源，例如会议版。
  const firstLabel = paper.versions[0].label;
  if (arxivId || firstLabel !== '原文') {
    const source = element('p', 'entry-source');
    if (arxivId) {
      const link = element('a', '', `arXiv:${arxivId}`);
      link.href = `https://arxiv.org/abs/${arxivId}`;
      source.append(link);
    } else {
      source.textContent = label(firstLabel);
    }
    text.append(source);
  }
  row.append(text);

  for (const slot of slots) {
    const cell = element('div', 'slot');
    const matches = paper.versions.flatMap((version, index) => slotOf(version.label) === slot ? [index] : []);
    for (const index of matches) {
      const versionLabel = label(paper.versions[index].label);
      const link = readerLink(element('a', 'sheet'), paper, index);
      link.title = versionLabel;
      link.setAttribute('aria-label', `${versionLabel}${copy.separator}${paper.title}`);
      link.append(sheet(slot));
      cell.append(link);
    }
    if (!matches.length) {
      const blank = element('span', 'slot-empty');
      blank.title = copy.missing(slot);
      blank.append(element('span', 'visually-hidden', copy.missing(slot)));
      cell.append(blank);
    }
    row.append(cell);
  }
  return row;
}

const entries = papers.map(paper => {
  const filterKeys = [paper.topic, ...(paper.webCategories ?? [])];
  const labels = [...filterKeys, ...paper.versions.map(version => version.label)];
  const paths = paper.versions.map(version => decodeURIComponent(version.href));
  const terms = [paper.title, arxivIdOf(paper), ...labels, ...labels.map(label), ...paths].join(' ').toLowerCase();
  const hasChinese = paper.versions.some(version => slotOf(version.label) !== 'original');
  return { paper, filterKeys, terms, hasChinese, node: entryRow(paper) };
});

const topics = [...new Set(papers.map(paper => paper.topic))];
const webCategories = [...new Set(papers.flatMap(paper => paper.webCategories ?? []))];
const groups = topics.map(topic => {
  const section = element('section', 'group');
  const heading = element('h3', 'group-title', label(topic));
  const count = element('span', 'group-count');
  heading.append(count);
  const list = element('ul', 'entries');
  const members = entries.filter(entry => entry.paper.topic === topic);
  list.append(...members.map(entry => entry.node));
  section.append(heading, list);
  return { section, count, members };
});
groupsContainer.append(...groups.map(group => group.section));

function filterButton(key, count) {
  const button = element('button', 'filter');
  button.type = 'button';
  button.dataset.key = key;
  button.setAttribute('aria-pressed', String(key === selectedFilter));
  button.append(element('span', '', key ? label(key) : copy.all), element('span', 'filter-count', String(count)));
  button.addEventListener('click', () => {
    selectedFilter = key;
    filters.querySelectorAll('.filter').forEach(entry => {
      entry.setAttribute('aria-pressed', String(entry === button));
    });
    applyFilters();
  });
  return button;
}

const countFor = key => entries.filter(entry => entry.filterKeys.includes(key)).length;
filters.append(filterButton('', entries.length), ...topics.map(topic => filterButton(topic, countFor(topic))));
if (webCategories.length) {
  const divider = element('span', 'filter-divider');
  divider.setAttribute('aria-hidden', 'true');
  filters.append(divider, ...webCategories.map(category => filterButton(category, countFor(category))));
}

function applyFilters() {
  const words = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const entry of entries) {
    const visible = (!selectedFilter || entry.filterKeys.includes(selectedFilter)) &&
      (!chineseOnly.checked || entry.hasChinese) &&
      words.every(word => entry.terms.includes(word));
    entry.node.hidden = !visible;
    if (visible) shown += 1;
  }
  for (const group of groups) {
    const visible = group.members.filter(entry => !entry.node.hidden).length;
    group.count.textContent = String(visible);
    group.section.hidden = visible === 0;
  }
  empty.hidden = shown > 0;
  resultStatus.textContent = shown === entries.length ? '' : copy.status(shown, entries.length);
}

search.addEventListener('input', applyFilters);
chineseOnly.addEventListener('change', applyFilters);
document.querySelector('.toolbar').hidden = false;
document.querySelector('.matrix-head').hidden = false;
document.querySelector('#collection-summary').textContent =
  copy.summary(entries.length, entries.filter(entry => entry.hasChinese).length);
applyFilters();

const seminarList = document.querySelector('.seminar-list');
for (const seminar of seminars) {
  const item = document.createElement('li');
  const link = element('a', 'seminar-link');
  link.href = seminar.href;
  link.append(element('span', 'seminar-title', label(seminar.label)));
  if (seminar.description) link.append(element('span', 'seminar-description', label(seminar.description)));
  item.append(link);
  seminarList.append(item);
}
reader.addEventListener('close', () => readerFrame.removeAttribute('src'));
