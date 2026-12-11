const { papers, seminars } = libraryCatalog;
const isEnglish = document.documentElement.lang === 'en';
const englishLabels = new Map([
  ['模型架构', 'Model Architecture'],
  ['推理与优化', 'Reasoning and Optimization'],
  ['智能体系统', 'Agent Systems'],
  ['软件测试', 'Software Testing'],
  ['AI 安全', 'AI Safety'],
  ['Anthropic的文章', 'Anthropic Articles'],
  ['原文', 'Original'],
  ['会议原文', 'Conference Paper'],
  ['中文译本', 'Chinese Translation'],
  ['中英对照', 'English–Chinese Edition'],
  ['官方公开版', 'Official Public Version'],
  ['Inkling 2 Mini 的循环架构', 'Inkling 2 Mini’s Recurrent Architecture (in Chinese)'],
  ['介绍共享循环、块注意力残差、消息门和计算代价。',
    'An introduction to shared recurrence, block attention residuals, message gates, and computational cost.'],
]);
const label = text => isEnglish ? (englishLabels.get(text) ?? text) : text;

const filters = document.querySelector('.filters');
const search = document.querySelector('#paper-search');
const resultStatus = document.querySelector('.result-status');
const container = document.querySelector('.papers');
const empty = document.querySelector('.empty');
const reader = document.querySelector('.reader');
const readerTitle = document.querySelector('#reader-title');
const readerEditions = document.querySelector('.reader-editions');
const readerExternal = document.querySelector('.reader-external');
const readerFrame = document.querySelector('.reader-frame');
let selectedTopic = '';

function element(tag, className, label) {
  const node = document.createElement(tag);
  node.className = className;
  if (label !== undefined) node.textContent = label;
  return node;
}

function chooseEdition(paper, selected) {
  const version = paper.versions[selected];
  const pdf = new URL(version.href, document.baseURI);
  readerExternal.href = pdf.href;
  readerFrame.title = `${paper.title} · ${label(version.label)}`;
  readerFrame.src = pdf.href;
  Array.from(readerEditions.children).forEach((button, index) => {
    button.setAttribute('aria-pressed', String(index === selected));
  });
}

function openReader(paper, index) {
  readerTitle.textContent = paper.title;
  readerEditions.replaceChildren(...paper.versions.map((version, position) => {
    const button = element('button', 'reader-version', label(version.label));
    button.type = 'button';
    button.addEventListener('click', () => chooseEdition(paper, position));
    return button;
  }));
  chooseEdition(paper, index);
  reader.showModal();
}

function paperCard(paper) {
  const card = element('article', 'paper');
  card.dataset.topic = paper.topic;
  const topic = element('span', 'topic', label(paper.topic));
  const title = element('h3', 'paper-title', paper.title);
  const editions = element('div', 'editions');
  paper.versions.forEach((version, index) => {
    const link = element('a', 'edition', label(version.label));
    link.href = version.href;
    if (index === 0) {
      const arrow = element('span', 'edition-arrow', '→');
      arrow.setAttribute('aria-hidden', 'true');
      link.append(arrow);
    }
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openReader(paper, index);
    });
    editions.append(link);
  });
  card.append(topic, title, editions);
  return card;
}

const cards = papers.map(paper => {
  const node = paperCard(paper);
  const topics = [paper.topic, ...(paper.webCategories ?? [])];
  const editionLabels = paper.versions.map(version => version.label);
  const paths = paper.versions.map(version => decodeURIComponent(version.href));
  const labels = [...topics, ...editionLabels];
  const terms = [paper.title, ...labels, ...labels.map(label), ...paths];
  return { topics, node, terms: terms.join(' ').toLowerCase() };
});
const topics = [...new Set(cards.flatMap(card => card.topics))];
container.append(...cards.map(card => card.node));

function filterPapers() {
  const query = search.value.toLowerCase().trim();
  const words = query ? query.split(/\s+/) : [];
  let matches = 0;
  for (const card of cards) {
    const visible = (!selectedTopic || card.topics.includes(selectedTopic)) && words.every(word => card.terms.includes(word));
    card.node.hidden = !visible;
    if (visible) matches += 1;
  }
  empty.hidden = matches > 0;
  resultStatus.textContent = isEnglish
    ? `${matches} ${matches === 1 ? 'paper' : 'papers'} found`
    : `找到 ${matches} 篇论文`;
  resultStatus.hidden = !query && !selectedTopic;
}

const topicButtons = ['', ...topics].map(topic => {
  const button = element('button', 'filter', topic ? label(topic) : (isEnglish ? 'All' : '全部'));
  button.type = 'button';
  button.setAttribute('aria-pressed', String(!topic));
  button.addEventListener('click', () => {
    selectedTopic = topic;
    topicButtons.forEach(entry => entry.setAttribute('aria-pressed', String(entry === button)));
    filterPapers();
  });
  return button;
});
filters.append(...topicButtons);
search.addEventListener('input', filterPapers);
search.parentElement.hidden = false;

document.querySelector('#paper-total').textContent = papers.length;
document.querySelector('#topic-total').textContent = topics.length;
document.querySelector('#pdf-total').textContent = papers.reduce((sum, paper) => sum + paper.versions.length, 0);
document.querySelector('.collection-stats').hidden = false;

const seminarList = document.querySelector('.seminar-list');
for (const seminar of seminars) {
  const item = document.createElement('li');
  const link = element('a', 'seminar-card');
  link.href = seminar.href;
  link.setAttribute('aria-label', label(seminar.label));
  const text = document.createElement('span');
  text.append(element('span', 'seminar-title', label(seminar.label)));
  if (seminar.description) text.append(element('span', 'seminar-description', label(seminar.description)));
  const arrow = element('span', 'seminar-arrow', '→');
  arrow.setAttribute('aria-hidden', 'true');
  link.append(text, arrow);
  item.append(link);
  seminarList.append(item);
}
reader.addEventListener('close', () => readerFrame.removeAttribute('src'));
