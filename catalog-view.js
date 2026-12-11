const { items } = libraryCatalog;
const isEnglish = document.documentElement.lang === 'en';
const englishLabels = new Map([
  ['模型架构', 'Model Architecture'],
  ['推理与优化', 'Reasoning and Optimization'],
  ['智能体系统', 'Agent Systems'],
  ['软件测试', 'Software Testing'],
  ['AI 安全', 'AI Safety'],
  ['AI 辅助科研', 'AI-Assisted Research'],
  ['AI 辅助写作', 'AI-Assisted Writing'],
  ['论文', 'Paper'],
  ['报告', 'Report'],
  ['网页', 'Web page'],
  ['讲义', 'Lecture notes'],
  ['原文', 'Original'],
  ['会议原文', 'Conference paper'],
  ['中文译本', 'Chinese translation'],
  ['中英对照', 'English–Chinese edition'],
  ['官方公开版', 'Official public version'],
  ['网页存档', 'Saved page'],
  ['原网页', 'Original page'],
  ['仓库', 'Repository'],
  ['中文讲义', 'Lecture notes (Chinese)'],
  ['组会', 'Group seminar'],
  ['Inkling 2 Mini 的循环架构', 'Inkling 2 Mini’s Recurrent Architecture'],
]);
const englishPlurals = new Map([
  ['论文', 'papers'],
  ['报告', 'reports'],
  ['网页', 'web pages'],
  ['讲义', 'lecture notes'],
]);
const label = text => isEnglish ? (englishLabels.get(text) ?? text) : text;
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const copy = isEnglish ? {
  all: 'All',
  separator: ': ',
  listSeparator: ', ',
  partSeparator: ', ',
  typeGroup: 'Type',
  topicGroup: 'Topic',
  sourceGroup: 'Source',
  date: date => date.length === 7 ? `${months[Number(date.slice(5)) - 1]} ${date.slice(0, 4)}` : date,
  summary: (total, parts, chinese) => `${total} ${total === 1 ? 'item' : 'items'} (${parts}), ${chinese} with a Chinese edition. Select a title or an edition to read it.`,
  part: (type, count) => count === 1 ? `1 ${label(type).toLowerCase()}` : `${count} ${englishPlurals.get(type) ?? label(type).toLowerCase()}`,
  status: (shown, total) => `Showing ${shown} of ${total}`,
  missing: slot => ({ chinese: 'No Chinese translation', bilingual: 'No English–Chinese edition', original: 'No original' })[slot],
} : {
  all: '全部',
  separator: '：',
  listSeparator: '，',
  partSeparator: '、',
  typeGroup: '类型',
  topicGroup: '主题',
  sourceGroup: '来源',
  date: date => date.length === 7 ? `${date.slice(0, 4)} 年 ${Number(date.slice(5))} 月` : `${date} 年`,
  summary: (total, parts, chinese) => `收录 ${total} 份资料（${parts}），其中 ${chinese} 份有中文版。点标题或右侧的版本即可阅读。`,
  part: (type, count) => `${type} ${count}`,
  status: (shown, total) => `显示 ${shown} / ${total} 份`,
  missing: slot => ({ chinese: '暂无中文译本', bilingual: '暂无中英对照', original: '暂无原文' })[slot],
};

const slots = ['original', 'chinese', 'bilingual'];
const slotOf = versionLabel => {
  if (versionLabel.includes('对照')) return 'bilingual';
  if (versionLabel.includes('中文') || versionLabel.includes('译')) return 'chinese';
  return 'original';
};
const formatOf = href => href.toLowerCase().endsWith('.html') ? 'web' : 'pdf';
const arxivIdOf = item => {
  for (const version of item.versions) {
    const match = decodeURIComponent(version.href).match(/(?:^|\/)(\d{4}\.\d{4,5})(?:v\d+)?(?=[\s./（(]|$)/);
    if (match) return match[1];
  }
  return '';
};

const search = document.querySelector('#item-search');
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
// 窄屏和触屏浏览器对内嵌 PDF 支持不稳定，直接打开文件。
const inlineReader = window.matchMedia('(min-width: 641px) and (hover: hover)');
const selected = { type: '', topic: '', source: '' };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sheet(slot, format = 'pdf') {
  const page = element('span', 'sheet-page');
  page.dataset.slot = slot;
  page.dataset.format = format;
  page.setAttribute('aria-hidden', 'true');
  return page;
}

function chooseEdition(item, index) {
  const version = item.versions[index];
  const url = new URL(version.href, document.baseURI);
  readerExternal.href = url.href;
  readerFrame.title = `${label(item.title)}${copy.separator}${label(version.label)}`;
  readerFrame.src = url.href;
  Array.from(readerEditions.children).forEach((button, position) => {
    button.setAttribute('aria-pressed', String(position === index));
  });
}

function openReader(item, index) {
  readerTitle.textContent = label(item.title);
  readerEditions.replaceChildren(...item.versions.map((version, position) => {
    const button = element('button', 'reader-version');
    button.type = 'button';
    button.append(sheet(slotOf(version.label), formatOf(version.href)), element('span', '', label(version.label)));
    button.addEventListener('click', () => chooseEdition(item, position));
    return button;
  }));
  chooseEdition(item, index);
  reader.showModal();
}

function readerLink(link, item, index) {
  link.href = item.versions[index].href;
  link.addEventListener('click', event => {
    if (!inlineReader.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openReader(item, index);
  });
  return link;
}

function externalLink(text, href) {
  const link = element('a', '', text);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

function entryRow(item) {
  const row = element('li', 'entry');
  const text = element('div', 'entry-text');
  text.append(readerLink(element('a', 'entry-title', label(item.title)), item, 0));

  // 资料类型、来源和日期，加上 arXiv 摘要页或原网页等外部出处。
  const meta = element('p', 'entry-source');
  const parts = [label(item.type), item.source && label(item.source), item.date && copy.date(item.date)].filter(Boolean);
  // 首个版本是会议版、官方公开版等特殊原文时加以注明。
  const firstLabel = item.versions[0].label;
  if (slotOf(firstLabel) === 'original' && !['原文', '网页存档'].includes(firstLabel)) parts.push(label(firstLabel));
  meta.append(parts.join(copy.listSeparator));
  const arxivId = arxivIdOf(item);
  const sources = [
    ...(arxivId ? [{ label: `arXiv:${arxivId}`, href: `https://arxiv.org/abs/${arxivId}` }] : []),
    ...(item.links ?? []).map(link => ({ label: label(link.label), href: link.href })),
  ];
  for (const source of sources) meta.append(copy.listSeparator, externalLink(source.label, source.href));
  text.append(meta);
  row.append(text);

  for (const slot of slots) {
    const cell = element('div', 'slot');
    const matches = item.versions.flatMap((version, index) => slotOf(version.label) === slot ? [index] : []);
    for (const index of matches) {
      const version = item.versions[index];
      const versionLabel = label(version.label);
      const link = readerLink(element('a', 'sheet'), item, index);
      link.title = versionLabel;
      link.setAttribute('aria-label', `${versionLabel}${copy.separator}${label(item.title)}`);
      link.append(sheet(slot, formatOf(version.href)));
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

const entries = items.map(item => {
  const labels = [item.topic, item.type, item.source ?? '', ...item.versions.map(version => version.label)];
  const paths = item.versions.map(version => decodeURIComponent(version.href));
  const terms = [item.title, label(item.title), item.date ?? '', arxivIdOf(item), ...labels, ...labels.map(label), ...paths]
    .join(' ').toLowerCase();
  const hasChinese = item.versions.some(version => slotOf(version.label) !== 'original');
  return { item, terms, hasChinese, node: entryRow(item) };
});

const unique = values => [...new Set(values)];
const topics = unique(items.map(item => item.topic));
const typeOrder = ['论文', '报告', '网页', '讲义'];
const typeRank = type => typeOrder.includes(type) ? typeOrder.indexOf(type) : typeOrder.length;
const types = unique(items.map(item => item.type)).sort((a, b) => typeRank(a) - typeRank(b));
// 来源按资料数量从多到少排列，数量相同时按名称排序。
const sourceCount = source => items.filter(item => item.source === source).length;
const sources = unique(items.map(item => item.source).filter(Boolean))
  .sort((a, b) => sourceCount(b) - sourceCount(a) || a.localeCompare(b, 'en'));
const groups = topics.map(topic => {
  const section = element('section', 'group');
  const heading = element('h3', 'group-title', label(topic));
  const count = element('span', 'group-count');
  heading.append(count);
  const list = element('ul', 'entries');
  const members = entries.filter(entry => entry.item.topic === topic);
  list.append(...members.map(entry => entry.node));
  section.append(heading, list);
  return { section, count, members };
});
groupsContainer.append(...groups.map(group => group.section));

function filterGroup(field, name, values) {
  const group = element('div', 'filter-group');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', name);
  const buttons = ['', ...values].map(value => {
    const button = element('button', 'filter');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(value === selected[field]));
    const count = value ? entries.filter(entry => entry.item[field] === value).length : entries.length;
    button.append(element('span', '', value ? label(value) : copy.all), element('span', 'filter-count', String(count)));
    button.addEventListener('click', () => {
      selected[field] = value;
      buttons.forEach(entry => entry.setAttribute('aria-pressed', String(entry === button)));
      applyFilters();
    });
    return button;
  });
  group.append(element('span', 'filter-name', name), ...buttons);
  return group;
}

// 只有一种类型时不显示类型筛选。
if (types.length > 1) filters.append(filterGroup('type', copy.typeGroup, types));
filters.append(filterGroup('topic', copy.topicGroup, topics));
if (sources.length > 1) filters.append(filterGroup('source', copy.sourceGroup, sources));

function applyFilters() {
  const words = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const entry of entries) {
    const visible = (!selected.type || entry.item.type === selected.type) &&
      (!selected.topic || entry.item.topic === selected.topic) &&
      (!selected.source || entry.item.source === selected.source) &&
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
const typeParts = types.map(type => copy.part(type, items.filter(item => item.type === type).length));
document.querySelector('#collection-summary').textContent =
  copy.summary(entries.length, typeParts.join(copy.partSeparator), entries.filter(entry => entry.hasChinese).length);
applyFilters();
reader.addEventListener('close', () => readerFrame.removeAttribute('src'));
