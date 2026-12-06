import { fingerprint } from './readingAnchors.js';
import { graphPair, graphTagKey } from './knowledgeGraphData.js';
import { MORE_EXAMPLE_KNOWLEDGE, STARTER_KNOWLEDGE } from './exampleKnowledge.js';
const KEY = 'office-knowledge-v1';
const EXAMPLE_KEY = 'office-knowledge-examples-v2';
const LEGACY_EXAMPLE_KEY = 'office-knowledge-examples-v1';
const RELATIONS_KEY = 'office-knowledge-relations-v1';
const CATEGORY_KEY = 'office-knowledge-categories-v1';
export const CATEGORY_COLORS = ['#5b8def', '#c29a73', '#6c9d78', '#b394ba', '#baae70', '#7ba9ad'];
export const DEFAULT_CATEGORIES = ['人文知识', '生活常识', '自然知识', '技术与创造', '待整理'];
export function categoryColor(name, index = 0) {
  const coreIndex = DEFAULT_CATEGORIES.indexOf(name);
  return CATEGORY_COLORS[(coreIndex < 0 ? index : coreIndex) % CATEGORY_COLORS.length];
}
export function suggestCategory(title, text) {
  const content = `${title} ${text}`;
  const rules = [
    ['人文知识', /历史|哲学|文学|艺术|文化|社会|心理|诗歌|history|culture/gi],
    ['生活常识', /生活|健康|饮食|烹饪|旅行|收纳|运动|睡眠|食谱|health|travel/gi],
    ['自然知识', /自然|物理|化学|生物|植物|动物|宇宙|地理|科学|science|nature/gi],
    ['技术与创造', /代码|编程|算法|设计|技术|数据库|软件|javascript|python|api|ai/gi],
  ];
  return rules.map(([name, pattern]) => [name, (content.match(pattern) || []).length])
    .sort((a, b) => b[1] - a[1]).find(([, score]) => score > 0)?.[0] || '待整理';
}
function tokens(text) {
  const source = text.toLowerCase();
  const result = source.match(/[a-z0-9]{2,}|[\u4e00-\u9fff]/g) || [];
  for (const run of source.match(/[\u4e00-\u9fff]{2,}/g) || []) {
    for (let i = 0; i < run.length - 1; i++) result.push(run.slice(i, i + 2));
  }
  return [...new Set(result)];
}

/** Local chunk retrieval with source attribution, without embeddings or model calls. */
function zhihuSourceKey(url) {
  try {
    const source = new URL(url);
    if (source.protocol !== 'https:' || source.username || source.password ||
      !(source.hostname === 'zhihu.com' || source.hostname.endsWith('.zhihu.com'))) return null;
    const answer = source.hostname === 'www.zhihu.com' && source.pathname.match(/^\/(?:question\/\d+\/)?answer\/(\d+)\/?$/);
    if (answer) return `https://www.zhihu.com/answer/${answer[1]}`;
    const article = source.pathname.match(/^\/p\/(\d+)\/?$/);
    if (article && ['www.zhihu.com', 'zhuanlan.zhihu.com'].includes(source.hostname)) return `https://zhuanlan.zhihu.com/p/${article[1]}`;
    for (const key of [...source.searchParams.keys()]) {
      if (key.startsWith('utm_')) source.searchParams.delete(key);
    }
    source.searchParams.sort();
    source.hash = '';
    return source.href;
  } catch { return null; }
}

export class KnowledgeStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage; this.documents = []; this.listeners = new Set();
    this.categories = [...DEFAULT_CATEGORIES];
    try {
      const saved = JSON.parse(storage?.getItem(KEY) || '[]');
      if (Array.isArray(saved)) this.documents = saved.filter(d => d && typeof d.id === 'string' && typeof d.title === 'string' && typeof d.text === 'string');
    } catch { /* optional storage */ }
    try {
      const saved = JSON.parse(storage?.getItem(CATEGORY_KEY) || 'null');
      if (Array.isArray(saved)) this.categories = [...new Set([...saved.filter(c => typeof c === 'string' && c.trim()), '待整理'])];
    } catch { /* optional storage */ }
    this.graphOverrides = new Map();
    try {
      for (const [a, b, linked] of JSON.parse(storage?.getItem(RELATIONS_KEY) || '[]')) {
        if (typeof a === 'string' && typeof b === 'string' && a !== b && typeof linked === 'boolean') {
          this.graphOverrides.set(graphPair(a, b), linked);
        }
      }
    } catch { /* Legacy libraries have no manual relations. */ }
    this.documents.forEach((d, i) => {
      d.category ||= '待整理'; d.tags = Array.isArray(d.tags) ? d.tags.filter(t => typeof t === 'string') : [];
      d.createdAt ||= i + 1; d.updatedAt ||= d.createdAt; d.lastViewedAt ||= 0;
      if (!this.categories.includes(d.category)) this.categories.push(d.category);
    });
  }
  addExamples({ automatic = false } = {}) {
    let samples = [...STARTER_KNOWLEDGE, ...MORE_EXAMPLE_KNOWLEDGE];
    if (automatic) {
      try {
        if (this.storage?.getItem(EXAMPLE_KEY) === 'loaded') return 0;
        if (!this.documents.length && this.storage?.getItem(LEGACY_EXAMPLE_KEY) === 'loaded') return 0;
      } catch { /* optional storage */ }
      if (this.documents.length) {
        const prior = new Set(this.documents.filter(doc => doc.isExample).map(doc => doc.id));
        if (!STARTER_KNOWLEDGE.every(sample => prior.has(sample.id))) return 0;
        samples = MORE_EXAMPLE_KNOWLEDGE;
      }
    }
    const existing = new Set(this.documents.map(d => d.id));
    const now = Date.now(); let added = 0;
    samples.forEach((sample, index) => {
      if (existing.has(sample.id)) return;
      if (!this.categories.includes(sample.category)) this.categories.push(sample.category);
      this.documents.push({ ...sample, tags: [...sample.tags], isExample: true, createdAt: now - index * 60000, updatedAt: now - index * 60000, lastViewedAt: 0 });
      added++;
    });
    this.persisted = this.save();
    if (this.persisted) {
      try {
        this.storage?.setItem(EXAMPLE_KEY, 'loaded');
        this.storage?.setItem(LEGACY_EXAMPLE_KEY, 'loaded');
      } catch { /* optional storage */ }
    }
    return added;
  }
  subscribe(listener) { this.listeners.add(listener); listener(this.getCategoryStats()); return () => this.listeners.delete(listener); }
  getCategoryStats() {
    return this.categories.map((name, index) => ({ name, color: categoryColor(name, index), count: this.documents.filter(doc => doc.category === name).length }));
  }
  save() {
    let persisted = true;
    try { this.storage?.setItem(KEY, JSON.stringify(this.documents)); this.storage?.setItem(CATEGORY_KEY, JSON.stringify(this.categories));
      this.storage?.setItem(RELATIONS_KEY, JSON.stringify([...this.graphOverrides].map(([key, value]) => [...JSON.parse(key), value]))); } catch { persisted = false; }
    // Keep the spatial view current even when browser persistence is unavailable.
    this.persisted = persisted;
    const stats = this.getCategoryStats(); this.listeners.forEach(listener => listener(stats));
    return persisted;
  }
  // Resolve saved edges against live titles and categories, including off-page nodes.
  relationIndex() {
    const nodes = new Map();
    const put = (id, type, label, category) => nodes.set(id, { id, type, label, category, links: [] });
    for (const category of this.categories) put('category:' + category, '分区', category);
    for (const doc of this.documents) {
      put('document:' + doc.id, '资料', doc.title, doc.category);
      for (const tag of doc.tags) put('tag:' + graphTagKey(tag), '标签', tag);
    }
    for (const [pair, linked] of this.graphOverrides) {
      if (!linked) continue;
      const [a, b] = JSON.parse(pair).map(id => nodes.get(id));
      if (a && b) { a.links.push(b); b.links.push(a); }
    }
    return nodes;
  }
  graphContext(question, documentId) {
    const nodes = this.relationIndex();
    const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const query = normalize(question);
    const titleTerms = text => tokens(text.replace(/为什么|有哪些|是什么|关于|这篇|文章|帮我|之前/g, ' ')).filter(term => term.length > 1);
    const terms = new Set(titleTerms(question));
    const matches = [];
    for (const node of nodes.values()) {
      const label = normalize(node.label);
      if (!label) continue;
      let score = 0;
      if (documentId && node.id === 'document:' + documentId) score = 10000;
      else if (label.length >= 2 && query.includes(label)) score = 100 + label.length;
      else if (node.type === '资料') {
        const words = titleTerms(node.label);
        const common = words.filter(term => terms.has(term));
        if (common.length >= 3 && common.length / words.length >= .2) score = common.length / Math.sqrt(words.length * terms.size);
      }
      if (score) matches.push({ node, score });
    }
    matches.sort((a, b) => b.score - a.score);
    const best = matches[0];
    if (!best && /书墙|知识库|知识星球/.test(question)) {
      return '书墙共有 ' + this.documents.length + ' 份资料。已有分区：' +
        this.getCategoryStats().slice(0, 40).map(c => c.name + '（' + c.count + '份）').join('、') + '。';
    }
    if (!best || (best.score < 100 && matches[1]?.score >= best.score * .9)) return '';
    const node = best.node;
    const name = item => item.type === '资料' ? '《' + item.label + '》' : item.type + '「' + item.label + '」';
    const lines = [name(node) + (node.category ? '归在「' + node.category + '」。' : '。')];
    const direct = node.links.slice(0, 8);
    if (direct.length) lines.push('你为它连过这些节点：' + direct.map(name).join('、') + '。');
    else lines.push('这个节点目前没有手动连线。');
    if (node.type === '分区' || node.type === '标签') {
      const members = this.documents.filter(doc => node.type === '分区' ? doc.category === node.label :
        doc.tags.some(tag => graphTagKey(tag) === graphTagKey(node.label)));
      lines.push('收录 ' + members.length + ' 份资料：' + members.slice(0, 6).map(doc => '《' + doc.title + '》').join('、'));
    }
    const seen = new Set([node.id, ...node.links.map(item => item.id)]);
    let remaining = 3;
    for (const via of direct) {
      const next = via.links.filter(item => !seen.has(item.id)).slice(0, remaining);
      if (next.length) lines.push('顺着' + name(via) + '，还能找到' + next.map(name).join('、') + '。');
      for (const item of next) seen.add(item.id);
      remaining -= next.length;
      if (!remaining) break;
    }
    if (direct.length) lines.push('如果现在还没想清楚，也可以先只看一处。想沿着这条线回看时，可以先从' + name(direct[0]) + '开始，看看当时是什么让你把它们放在一起。');
    return lines.join('\n');
  }
  readingMatch(question) {
    const hit = this.search(question)[0];
    if (!hit || hit.score < 4) return undefined;
    const doc = this.documents.find(item => item.id === hit.documentId);
    return { origin: 'browser', document_id: doc.id, version: fingerprint(doc.text), title: doc.title,
      intent: 'lookup', passages: [{ offset: hit.offset, text: hit.excerpt, quote: hit.excerpt.slice(0, 80),
        quote_offset: 0, label: '书墙正文节选' }] };
  }
  setGraphRelation(a, b, linked) {
    if (a === b) throw new Error('请选择另一个节点');
    this.graphOverrides.set(graphPair(a, b), linked);
    this.save();
  }
  remapGraphNode(id, replacement) {
    for (const [key, linked] of [...this.graphOverrides]) {
      const pair = JSON.parse(key);
      if (!pair.includes(id)) continue;
      this.graphOverrides.delete(key);
      const other = pair.find(item => item !== id);
      if (replacement && replacement !== other) this.graphOverrides.set(graphPair(other, replacement), linked);
    }
  }
  addCategory(name) {
    name = String(name).trim().slice(0, 30);
    if (!name) throw new Error('请填写分区名称');
    if (!this.categories.includes(name)) this.categories.push(name);
    this.persisted = this.save(); return name;
  }
  renameCategory(previous, next) {
    next = String(next).trim().slice(0, 30);
    if (!next) throw new Error('请填写分区名称');
    if (previous === '待整理') throw new Error('默认待整理分区需要保留');
    if (!this.categories.includes(previous)) throw new Error('分区不存在');
    if (next !== previous && this.categories.includes(next)) throw new Error('已有同名分区');
    this.remapGraphNode('category:' + previous, 'category:' + next);
    this.categories = this.categories.map(c => c === previous ? next : c);
    this.documents.forEach(d => { if (d.category === previous) d.category = next; });
    this.persisted = this.save();
  }
  removeCategory(name) {
    if (name === '待整理') throw new Error('默认待整理分区需要保留');
    this.remapGraphNode('category:' + name);
    this.categories = this.categories.filter(c => c !== name);
    this.documents.forEach(d => { if (d.category === name) d.category = '待整理'; });
    this.persisted = this.save();
  }
  update(id, values) {
    const d = this.documents.find(d => d.id === id);
    if (!d) throw new Error('资料不存在');
    const title = String(values.title ?? d.title).trim().slice(0, 120);
    const text = values.text === undefined ? d.text : String(values.text).trim();
    if (d.structuredBlocks && text !== d.text) throw new Error('导入文档的正文需通过重新导入更新。');
    if (!title || (!text && !d.sourceUrl && d.kind !== 'zhihu' && d.documentType !== 'pdf')) throw new Error('请填写资料名称与内容');
    if (text.length > 100000) throw new Error('单份资料请控制在 10 万字符以内');
    const category = String(values.category ?? d.category).trim() || '待整理';
    const tags = values.tags === undefined ? d.tags : String(values.tags).split(/[,，]/).map(t => t.trim().slice(0, 24)).filter(Boolean).slice(0, 8);
    this.addCategory(category);
    Object.assign(d, { title, text, category, tags, updatedAt: Date.now() });
    if (values.sourceExcerpt === true) d.sourceExcerpt = true;
    if (values.sourceExcerpt === false) delete d.sourceExcerpt;
    this.persisted = this.save(); return d;
  }
  touch(id) {
    const d = this.documents.find(d => d.id === id);
    if (d) { d.lastViewedAt = Date.now(); this.persisted = this.save(); }
  }
  recent(limit = 18) {
    return [...this.documents].sort((a, b) => Math.max(b.lastViewedAt, b.updatedAt, b.createdAt) - Math.max(a.lastViewedAt, a.updatedAt, a.createdAt)).slice(0, limit);
  }
  add(title, text, category = '待整理', tags = '', { id = crypto.randomUUID(), source } = {}) {
    title = String(title).trim();
    text = source?.structuredBlocks ? source.text : String(text).trim();
    if (!title || (!text && !source?.sourceUrl && source?.documentType !== 'pdf')) throw new Error('请填写资料名称与内容');
    if (text.length > 100000) throw new Error('单份资料请控制在 10 万字符以内');
    if (this.documents.some(doc => doc.id === id)) throw new Error('该资料已存在。');
    const document = { ...source, id, title: title.slice(0, 120), text, category: this.addCategory(category), tags: String(tags).split(/[,，]/).map(t => t.trim().slice(0, 24)).filter(Boolean).slice(0, 8), createdAt: Date.now(), updatedAt: Date.now(), lastViewedAt: 0 };
    this.documents.push(document); this.persisted = this.save(); return document;
  }
  findZhihuSource(url) {
    const key = zhihuSourceKey(url);
    return key && this.documents.find(doc => doc.kind === 'zhihu' && zhihuSourceKey(doc.sourceUrl) === key);
  }
  addZhihuResult({ title, url, summary = '', author = '' }) {
    if (!zhihuSourceKey(url)) throw new Error('无法识别这条知乎内容的来源链接。');
    const existing = this.findZhihuSource(url);
    if (existing) {
      if (!existing.text && summary.trim()) this.update(existing.id, { text: summary, sourceExcerpt: true });
      return { doc: existing, duplicate: true };
    }
    const doc = this.addWebLink(title, url, summary, author, { sourceExcerpt: Boolean(summary.trim()) });
    return { doc, duplicate: false };
  }
  addZhihuLink(title, url, text = '') {
    const source = new URL(String(url).trim());
    if (source.protocol !== 'https:' || !(source.hostname === 'zhihu.com' || source.hostname.endsWith('.zhihu.com')) || source.username || source.password) {
      throw new Error('请填写 https://www.zhihu.com 或知乎子域名的网页链接');
    }
    return this.addWebLink(title, source.href, text);
  }
  addWebLink(title, url, text = '', author = '', { sourceExcerpt = false } = {}) {
    const source = new URL(String(url).trim());
    if (source.protocol !== 'https:' || source.username || source.password) {
      throw new Error('请填写有效的 HTTPS 网页链接');
    }
    const isZhihu = source.hostname === 'zhihu.com' || source.hostname.endsWith('.zhihu.com');
    title = String(title).trim(); text = String(text).trim();
    if (!title) throw new Error('请填写网页标题');
    if (text.length > 100000) throw new Error('正文请控制在 10 万字符以内');
    const document = { id: crypto.randomUUID(), title: title.slice(0, 120), text, sourceUrl: source.href, kind: isZhihu ? 'zhihu' : 'web', documentType: 'web', author: String(author).trim().slice(0, 120), ...(sourceExcerpt ? { sourceExcerpt: true } : {}), category: '待整理', tags: [], createdAt: Date.now(), updatedAt: Date.now(), lastViewedAt: 0 };
    this.documents.push(document); this.persisted = this.save(); return document;
  }
  addImportedDocument(preview) {
    const { fileHash, contentHash, documentType, structuredBlocks } = preview;
    if (!['docx', 'pdf', 'pptx'].includes(documentType) ||
        ![fileHash, contentHash].every(hash => /^[a-f\d]{64}$/.test(hash)) ||
        !Array.isArray(structuredBlocks) || structuredBlocks.some(block =>
          !block || typeof block.id !== 'string' || typeof block.type !== 'string' || typeof block.text !== 'string')) {
      throw new Error('导入结果格式不完整，请重新选择文件。');
    }
    const text = structuredBlocks.map(block => block.text).filter(Boolean).join('\n\n');
    if ((!text.trim() && (documentType !== 'pdf' || !structuredBlocks.some(block => block.type === 'page'))) ||
        text.length > 100000) throw new Error('文档正文为空或超过写作台限制。');
    // Check the persisted copy too, for documents imported in another tab.
    let stored;
    try { stored = JSON.parse(this.storage?.getItem(KEY) || 'null'); } catch { /* Existing in-memory documents remain available. */ }
    const documents = Array.isArray(stored) ? [
      ...this.documents, ...stored.filter(doc => doc && typeof doc.id === 'string' &&
        typeof doc.title === 'string' && typeof doc.text === 'string' &&
        !this.documents.some(current => current.id === doc.id)),
    ] : this.documents;
    const existing = documents.find(doc => doc.fileHash === fileHash);
    if (existing) {
      this.documents = documents;
      return { doc: existing, duplicate: true };
    }
    const now = Date.now();
    const doc = {
      id: crypto.randomUUID(), ...Object.fromEntries(['title', 'author', 'originalFilename', 'size', 'contentVersion']
        .map(key => [key, preview[key]])),
      documentType, fileHash, contentHash, structuredBlocks, text,
      category: '待整理', tags: [], createdAt: now, updatedAt: now, lastViewedAt: 0,
    };
    if (typeof doc.title !== 'string' || !doc.title.trim()) throw new Error('解析结果缺少文档标题。');
    try {
      if (!this.storage) throw new Error('Storage unavailable');
      this.storage.setItem(KEY, JSON.stringify([...documents, doc]));
    } catch {
      throw new Error('浏览器存储空间不足或不可用，文档尚未保存。');
    }
    this.documents = [...documents, doc];
    this.persisted = true;
    return { doc, duplicate: false };
  }
  remove(id) { this.remapGraphNode('document:' + id); this.documents = this.documents.filter(d => d.id !== id); this.persisted = this.save(); }
  search(query, limit = 3) {
    const terms = tokens(query); if (!terms.length) return [];
    const hits = [];
    for (const document of this.documents) {
      for (let offset = 0; offset < document.text.length; offset += 360) {
        const excerpt = document.text.slice(offset, offset + 480);
        const content = (document.title + ' ' + excerpt).toLowerCase();
        const score = terms.reduce((sum, term) => sum + (content.includes(term) ? term.length : 0), 0);
        if (score) hits.push({ documentId: document.id, title: document.title, excerpt, offset, score, sourceUrl: document.sourceUrl });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
