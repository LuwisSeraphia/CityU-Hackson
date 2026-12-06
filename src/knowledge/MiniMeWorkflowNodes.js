import { cardRelations, matchCards } from './MiniMeCards.js';

/** Data types that can travel along a wire. `any` is only used by input ports. */
export const DATA_TYPES = {
  text: '文本', markdown: 'Markdown', article: '文章', cards: '知识卡', matches: '匹配结果',
  relations: '卡片关系', structure: '文章结构', keywords: '关键词', json: '结构化数据', delivery: '投递回执',
};
export const portLabel = type => DATA_TYPES[type] ?? '任意';

/** Tools a node may need. Avatar templates grant a subset of them. */
export const TOOLS = {
  llm: '调用模型（后端）', web_import: '读取网页', local_files: '读取本地资料', desk_read: '读取写作台',
  desk_write: '写入写作台', knowledge_read: '读取知识卡', knowledge_write: '保存知识卡', shared_chat: '发送到共享对话',
};

export const CATEGORIES = { input: '输入类', process: '处理类', output: '输出类' };
const TEXTUAL = ['text', 'markdown', 'article', 'structure', 'keywords', 'matches', 'cards', 'relations', 'json'];
const VARIABLE = /\{\{\s*input\.([A-Za-z_][A-Za-z0-9_]{0,40})\s*\}\}/g;
const clip = (value, limit) => String(value ?? '').slice(0, limit);

export function accepts(port, type) {
  return port.accepts.includes('any') || port.accepts.includes(type);
}

/** Turn any wire value into prompt-ready text. Content always stays data; the backend quotes it. */
export function toText(value, type) {
  if (value == null) return '';
  if (Array.isArray(value) && type === undefined) return value.map(item => toText(item.value, item.type)).join('\n\n');
  switch (type) {
    case 'article': return [value.title && '标题：' + value.title, value.text].filter(Boolean).join('\n\n');
    case 'cards': return value.map(card => `- ${card.title}：${card.quote}`).join('\n');
    case 'matches': return value.map(({ card, reason }) => `- ${card.title}：${card.quote}${reason ? `（${reason}）` : ''}`).join('\n');
    case 'relations': return value.map(({ a, b, label, reason }) => `- 《${a.title}》×《${b.title}》${label}：${reason}`).join('\n');
    case 'keywords': return value.join('、');
    case 'structure': return structureMarkdown(value);
    case 'json': return JSON.stringify(value, null, 2);
    default: return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  }
}

export function structureMarkdown(structure) {
  if (!structure || typeof structure !== 'object') return '';
  const sections = Array.isArray(structure.sections) ? structure.sections : [];
  return [structure.theme && `**主题**：${structure.theme}`, ...sections.map((section, index) =>
    `${index + 1}. **${section.title ?? '段落'}**：${section.summary ?? ''}${Array.isArray(section.ideas) && section.ideas.length ? `\n   - ${section.ideas.join('\n   - ')}` : ''}`)]
    .filter(Boolean).join('\n');
}

export function promptVariables(...templates) {
  const names = [];
  for (const template of templates) {
    for (const match of String(template ?? '').matchAll(VARIABLE)) if (!names.includes(match[1])) names.push(match[1]);
  }
  return names;
}

const words = text => String(text ?? '').toLowerCase().match(/[a-z][a-z0-9-]{2,}|[\u3400-\u9fff]{2,4}/g) || [];
const STOP = new Set(['我们', '他们', '你们', '这个', '那个', '一个', '没有', '可以', '因为', '所以', '但是', '如果', '就是', '还是', '以及', '而且', '什么', '自己', '这些', '那些', '已经', '进行', 'the', 'and', 'for', 'that', 'with', 'this', 'are']);

export function localKeywords(text, count = 8) {
  const frequency = new Map();
  for (const word of words(text)) if (!STOP.has(word)) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  return [...frequency].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, count).map(([word]) => word);
}

function single(inputs, name) {
  const item = inputs[name];
  return Array.isArray(item) ? item[0] : item;
}
const textOf = (inputs, name) => {
  const item = single(inputs, name);
  return item ? toText(item.value, item.type) : '';
};

const modelFields = [
  { key: 'model', label: '模型', kind: 'model' },
  { key: 'temperature', label: 'Temperature', kind: 'number', min: 0, max: 2, step: 0.1 },
];

async function callModel(ctx, { system, prompt, inputs, format = 'markdown', config, maxTokens }) {
  const result = await ctx.services.llm({
    node_type: ctx.node.type,
    system_prompt: [system, config.instructions && '附加要求：' + config.instructions].filter(Boolean).join('\n'),
    avatar_prompt: clip(ctx.avatar?.systemPrompt, 4000),
    user_prompt: prompt,
    inputs: Object.fromEntries(Object.entries(inputs).map(([key, value]) => [key, clip(value, 40000)]).filter(([, value]) => value.trim())),
    model: config.model || ctx.avatar?.defaultModel || undefined,
    temperature: Number.isFinite(Number(config.temperature)) ? Number(config.temperature) : 0.5,
    output_format: format,
    ...(maxTokens && { max_tokens: maxTokens }),
  }, ctx.signal);
  ctx.setUsage(result.usage, result.model);
  return result;
}

const port = (name, label, acceptsTypes, extra = {}) => ({ name, label, accepts: acceptsTypes, ...extra });
const out = (name, label, type) => ({ name, label, type });

const node = definition => ({ inputs: [], outputs: [], fields: [], defaults: {}, requires: [], ...definition });

export const workflowModules = {
  // ---------- 输入类 ----------
  question: node({
    category: 'input', label: '问题输入', icon: 'doc', description: '输入一个问题或写作主题；留空时使用写作台发来的选段。',
    outputs: [out('question', '问题', 'text')],
    fields: [{ key: 'text', label: '问题', kind: 'textarea', rows: 4, max: 1400 }],
    async execute({ config, ctx }) {
      const value = String(config.text ?? '').trim() || ctx.context?.quote || '';
      if (!value) throw new Error('请在「问题输入」中填写问题。');
      return { question: value };
    },
  }),
  webArticle: node({
    category: 'input', label: '导入网页文章', icon: 'web', description: '由后端浏览器读取公开网页正文。',
    requires: ['web_import'], outputs: [out('article', '文章', 'article')],
    fields: [{ key: 'url', label: '网页地址', kind: 'text', placeholder: 'https://…', max: 2048 }],
    async execute({ config, ctx }) {
      const url = String(config.url ?? '').trim();
      if (!/^https?:\/\/\S+$/i.test(url)) throw new Error('请填写以 http(s):// 开头的网页地址。');
      const article = await ctx.services.importWeb(url, ctx.signal);
      if (!article?.text?.trim()) throw new Error('网页中没有读到正文。');
      ctx.addSource({ kind: 'web', title: article.title || url, url: article.key || url });
      return { article: { title: article.title || url, text: clip(article.text, 100000), source: { kind: 'web', url: article.key || url } } };
    },
  }),
  localFile: node({
    category: 'input', label: '导入本地资料', icon: 'archive', description: '选择知识库中的本地资料，或直接载入 .md / .txt 文件。',
    requires: ['local_files'], outputs: [out('article', '资料', 'article')],
    fields: [
      { key: 'documentId', label: '知识库资料', kind: 'library-document' },
      { key: 'file', label: '或载入本地文件', kind: 'file' },
    ],
    async execute({ config, ctx }) {
      if (config.fileText) {
        ctx.addSource({ kind: 'file', title: config.fileName || '本地文件' });
        return { article: { title: config.fileName || '本地文件', text: clip(config.fileText, 100000), source: { kind: 'file', name: config.fileName } } };
      }
      const doc = config.documentId && ctx.services.library.get(config.documentId);
      if (!doc?.text) throw new Error('请选择一份知识库资料或载入本地文件。');
      ctx.addSource({ kind: 'library', title: doc.title, documentId: doc.id, url: doc.sourceUrl });
      return { article: { title: doc.title, text: clip(doc.text, 100000), source: { kind: 'library', documentId: doc.id, url: doc.sourceUrl } } };
    },
  }),
  deskDocument: node({
    category: 'input', label: '导入写作台文档', icon: 'pen', description: '读取写作台文档的全文、选中段落或阅读重点；未指定文档时使用写作台发送来的内容。',
    requires: ['desk_read'], outputs: [out('article', '文章', 'article')],
    fields: [
      { key: 'documentId', label: '文档', kind: 'desk-document' },
      { key: 'scope', label: '范围', kind: 'select', options: [['full', '整篇文章'], ['selection', '选中段落'], ['highlights', '阅读重点']] },
    ],
    defaults: { scope: 'full' },
    async execute({ config, ctx }) {
      const ids = Array.isArray(config.documentIds) ? config.documentIds.filter(Boolean) : [];
      if (ids.length) {
        const docs = ids.map(docId => ctx.services.desk.get(docId)).filter(doc => doc?.text?.trim());
        if (!docs.length) throw new Error('请至少选择一篇包含正文的文章素材。');
        for (const doc of docs) {
          ctx.addSource({ kind: 'desk', title: doc.title, documentId: doc.id, url: doc.sourceUrl, scope: 'full' });
        }
        if (docs.length === 1) {
          return { article: { title: docs[0].title, text: clip(docs[0].text, 100000), source: { kind: 'desk', documentId: docs[0].id } } };
        }
        const mergedTitle = `多文融合（${docs.map(d => d.title.slice(0, 14)).join(' × ')}）`.slice(0, 100);
        const mergedText = docs.map((doc, idx) => `【素材 ${idx + 1}：《${doc.title}》】\n${doc.text}`).join('\n\n---\n\n');
        return { article: { title: mergedTitle, text: clip(mergedText, 100000), source: { kind: 'desk', count: docs.length } } };
      }
      const sent = ctx.context;
      if (!config.documentId && sent?.text) {
        ctx.addSource({ kind: 'desk', title: sent.title, documentId: sent.documentId, url: sent.sourceUrl, scope: sent.kind });
        return { article: { title: sent.title, text: clip(sent.text, 100000), source: { kind: 'desk', documentId: sent.documentId, scope: sent.kind } } };
      }
      const id = config.documentId || sent?.documentId || ctx.services.desk.currentId();
      const doc = id && ctx.services.desk.get(id);
      if (!doc) throw new Error('没有可读取的写作台文档：请在节点中选择文档，或从写作台「发送到分身」。');
      let text = doc.text;
      if (config.scope === 'highlights') {
        text = ctx.services.desk.highlights(doc.id);
        if (!text) throw new Error(`《${doc.title}》还没有阅读重点（高亮或批注）。`);
      }
      if (config.scope === 'selection') {
        text = sent?.documentId === doc.id && sent.quote ? sent.quote : '';
        if (!text) throw new Error('没有选中段落：请在写作台选中文字后点「发送到分身」。');
      }
      if (!text?.trim()) throw new Error(`《${doc.title}》没有正文。`);
      ctx.addSource({ kind: 'desk', title: doc.title, documentId: doc.id, url: doc.sourceUrl, scope: config.scope });
      return { article: { title: doc.title, text: clip(text, 100000), source: { kind: 'desk', documentId: doc.id, scope: config.scope } } };
    },
  }),
  cards: node({
    category: 'input', label: '选择知识卡', icon: 'archive', requires: ['knowledge_read'],
    outputs: [out('cards', '知识卡', 'cards')],
    fields: [{ key: 'demo', label: '使用示例卡', kind: 'checkbox' }, { key: 'ids', label: '知识卡', kind: 'cards' }],
    async execute({ config, ctx }) {
      const value = ctx.services.cards.list(Boolean(config.demo)).filter(card => config.ids?.includes(card.id));
      if (!value.length) throw new Error('请在「选择知识卡」中勾选至少一张卡。');
      for (const card of value) ctx.addSource({ kind: 'card', title: card.title, documentId: card.documentId });
      return { cards: value };
    },
  }),
  library: node({
    category: 'input', label: '读取知识库', icon: 'knowledge', requires: ['knowledge_read'],
    description: '读取分身知识库配置范围内的全部知识卡。', outputs: [out('cards', '卡库', 'cards')],
    fields: [{ key: 'demo', label: '使用示例卡', kind: 'checkbox' }],
    async execute({ config, ctx }) {
      return { cards: ctx.services.cards.forAvatar(ctx.avatar, Boolean(config.demo)) };
    },
  }),

  // ---------- 处理类 ----------
  prompt: node({
    category: 'process', label: '自定义 Prompt', icon: 'tool', requires: ['llm'],
    description: '在 Prompt 中用 {{input.变量名}} 引用上游输出，每个变量都会成为一个输入端口。',
    inputs: config => {
      const names = promptVariables(config.systemPrompt, config.userPrompt);
      for (const name of String(config.variables ?? '').split(/[,，\s]+/)) {
        if (/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(name) && !names.includes(name)) names.push(name);
      }
      return (names.length ? names : ['input']).map(name => port(name, name, ['any'], { optional: true }));
    },
    outputs: config => [out('result', '结果', config.outputFormat === 'json' ? 'json' : config.outputFormat === 'text' ? 'text' : 'markdown')],
    fields: [
      { key: 'template', label: 'Prompt 模板', kind: 'prompt-template' },
      { key: 'systemPrompt', label: 'System Prompt', kind: 'textarea', rows: 3, max: 6000 },
      { key: 'userPrompt', label: 'User Prompt', kind: 'textarea', rows: 6, max: 8000 },
      { key: 'variables', label: '输入变量（逗号分隔，Prompt 中的变量会自动加入）', kind: 'text', max: 200 },
      ...modelFields,
      { key: 'outputFormat', label: '输出格式', kind: 'select', options: [['markdown', 'Markdown'], ['text', '纯文本'], ['json', 'JSON']] },
    ],
    defaults: { systemPrompt: '', userPrompt: '请处理以下资料：\n{{input.article}}', outputFormat: 'markdown', temperature: 0.7 },
    async execute({ inputs, config, ctx, ports }) {
      if (!String(config.userPrompt ?? '').trim()) throw new Error('User Prompt 不能为空。');
      const values = Object.fromEntries(ports.inputs.map(item => [item.name, textOf(inputs, item.name)]));
      const missing = promptVariables(config.systemPrompt, config.userPrompt).filter(name => !values[name]?.trim());
      if (missing.length) throw new Error(`变量 ${missing.map(name => `{{input.${name}}}`).join('、')} 没有连接上游输出或上游为空。`);
      // Variables in the system prompt are resolved as quoted data in the user message instead.
      const system = String(config.systemPrompt ?? '').replace(VARIABLE, (_, name) => `（见资料 ${name}）`);
      const result = await callModel(ctx, { system, prompt: config.userPrompt, inputs: values, format: config.outputFormat || 'markdown', config: { ...config, instructions: '' } });
      return { result: config.outputFormat === 'json' ? result.data : result.text };
    },
  }),
  retrieve: node({
    category: 'process', label: '匹配相关知识', icon: 'search', requires: ['knowledge_read'],
    description: '用问题、关键词或文章在知识卡中检索相关内容；未连接卡库时使用分身知识库。',
    inputs: [port('query', '查询', ['text', 'markdown', 'article', 'keywords']), port('cards', '卡库', ['cards'], { optional: true })],
    outputs: [out('matches', '匹配结果', 'matches')],
    fields: [{ key: 'limit', label: '结果数量', kind: 'number', min: 1, max: 30, step: 1 }],
    defaults: { limit: 6 },
    async execute({ inputs, config, ctx }) {
      const query = single(inputs, 'query');
      const text = query.type === 'keywords' ? query.value.join(' ') : toText(query.value, query.type).slice(0, 4000);
      const pool = single(inputs, 'cards')?.value ?? ctx.services.cards.forAvatar(ctx.avatar);
      const exclude = query.type === 'article' && query.value.source?.documentId ? { documentId: query.value.source.documentId } : ctx.context;
      const limit = Math.max(1, Math.min(30, Number(config.limit) || 6));
      return { matches: matchCards(pool, text, 0, exclude).slice(0, limit) };
    },
  }),
  structure: node({
    category: 'process', label: '文章结构分析', icon: 'workflow', requires: ['llm'],
    description: '分析文章主题、段落层次和每部分的核心观点，输出结构化 JSON。',
    inputs: [port('article', '文章', ['article', 'text', 'markdown'])],
    outputs: [out('structure', '结构', 'structure')],
    fields: [...modelFields, { key: 'instructions', label: '附加要求', kind: 'textarea', rows: 2, max: 600 }],
    defaults: { temperature: 0.2 },
    async execute({ inputs, config, ctx }) {
      const result = await callModel(ctx, {
        system: '你是文章结构分析器。输出 JSON：{"theme": string, "sections": [{"title": string, "summary": string, "ideas": string[]}]}，sections 按原文顺序 2-8 个。',
        prompt: '分析下面文章的结构：\n{{input.article}}', inputs: { article: textOf(inputs, 'article') }, format: 'json', config,
      });
      const data = result.data;
      if (!data || !Array.isArray(data.sections)) throw new Error('模型返回的结构缺少 sections 字段。');
      return { structure: { theme: String(data.theme ?? ''), sections: data.sections.slice(0, 12).map(section => ({
        title: String(section.title ?? ''), summary: String(section.summary ?? ''),
        ideas: Array.isArray(section.ideas) ? section.ideas.map(String).slice(0, 6) : [],
      })) } };
    },
  }),
  keywords: node({
    category: 'process', label: '关键词提取', icon: 'search',
    description: '本地词频算法即时提取，或调用模型理解语义后提取。',
    requires: config => config.method === 'llm' ? ['llm'] : [],
    inputs: [port('source', '资料', TEXTUAL)], outputs: [out('keywords', '关键词', 'keywords')],
    fields: [{ key: 'method', label: '提取方式', kind: 'select', options: [['local', '本地词频'], ['llm', '模型语义']] },
      { key: 'count', label: '数量', kind: 'number', min: 1, max: 20, step: 1 }, ...modelFields],
    defaults: { method: 'local', count: 8, temperature: 0.2 },
    async execute({ inputs, config, ctx }) {
      const text = textOf(inputs, 'source');
      const count = Math.max(1, Math.min(20, Number(config.count) || 8));
      if (config.method !== 'llm') {
        const value = localKeywords(text, count);
        if (!value.length) throw new Error('资料中没有可提取的关键词。');
        return { keywords: value };
      }
      const result = await callModel(ctx, { system: `提取最能代表资料主题的 ${count} 个关键词。输出 JSON：{"keywords": string[]}`,
        prompt: '{{input.source}}', inputs: { source: text }, format: 'json', config });
      const value = Array.isArray(result.data?.keywords) ? result.data.keywords.map(String).filter(Boolean).slice(0, count) : [];
      if (!value.length) throw new Error('模型没有返回关键词。');
      return { keywords: value };
    },
  }),
  summary: node({
    category: 'process', label: '生成摘要', icon: 'doc', requires: ['llm'],
    inputs: [port('source', '资料', TEXTUAL), port('context', '参考', TEXTUAL, { optional: true })],
    outputs: [out('summary', '摘要', 'markdown')],
    fields: [{ key: 'length', label: '篇幅', kind: 'select', options: [['short', '精简（约 150 字）'], ['medium', '标准（约 400 字）'], ['long', '详细（约 800 字）']] },
      ...modelFields, { key: 'instructions', label: '附加要求', kind: 'textarea', rows: 2, max: 600 }],
    defaults: { length: 'medium', temperature: 0.3 },
    async execute({ inputs, config, ctx }) {
      const size = { short: '约 150 字', medium: '约 400 字', long: '约 800 字' }[config.length] ?? '约 400 字';
      const result = await callModel(ctx, {
        system: `生成 Markdown 摘要，${size}。结构：一级标题为摘要标题；「核心结论」一段；「要点」列表；如有参考结构，可用「结构脉络」小节。`,
        prompt: '资料：\n{{input.source}}' + (textOf(inputs, 'context') ? '\n\n参考：\n{{input.context}}' : ''),
        inputs: { source: textOf(inputs, 'source'), context: textOf(inputs, 'context') }, config,
      });
      return { summary: result.text };
    },
  }),
  outline: node({
    category: 'process', label: '生成大纲', icon: 'workflow', requires: ['llm'],
    inputs: [port('topic', '主题', ['text', 'markdown', 'keywords']), port('material', '资料', TEXTUAL, { optional: true })],
    outputs: [out('outline', '大纲', 'markdown')],
    fields: [{ key: 'depth', label: '层级', kind: 'select', options: [['2', '两级'], ['3', '三级']] }, ...modelFields,
      { key: 'instructions', label: '附加要求', kind: 'textarea', rows: 2, max: 600 }],
    defaults: { depth: '2', temperature: 0.5 },
    async execute({ inputs, config, ctx }) {
      const result = await callModel(ctx, {
        system: `为文章生成 ${config.depth === '3' ? '三' : '两'}级 Markdown 大纲，每个小节附一句写作要点。只使用资料中能支撑的论点。`,
        prompt: '主题：\n{{input.topic}}' + (textOf(inputs, 'material') ? '\n\n可用资料：\n{{input.material}}' : ''),
        inputs: { topic: textOf(inputs, 'topic'), material: textOf(inputs, 'material') }, config,
      });
      return { outline: result.text };
    },
  }),
  write: node({
    category: 'process', label: '文章写作', icon: 'pen', requires: ['llm'],
    inputs: [port('topic', '主题', ['text', 'markdown', 'keywords'], { optional: true }), port('outline', '大纲', ['markdown', 'text', 'structure'], { optional: true }),
      port('material', '资料', TEXTUAL, { optional: true })],
    outputs: [out('article', '正文', 'markdown')],
    fields: [{ key: 'style', label: '文风', kind: 'select', options: [['essay', '知乎回答式'], ['report', '报告'], ['casual', '轻松随笔']] },
      { key: 'length', label: '目标字数', kind: 'number', min: 200, max: 3000, step: 100 }, ...modelFields,
      { key: 'instructions', label: '附加要求', kind: 'textarea', rows: 2, max: 600 }],
    defaults: { style: 'essay', length: 1000, temperature: 0.8 },
    async execute({ inputs, config, ctx }) {
      const values = { topic: textOf(inputs, 'topic'), outline: textOf(inputs, 'outline'), material: textOf(inputs, 'material') };
      if (!Object.values(values).some(value => value.trim())) throw new Error('「文章写作」至少需要连接主题、大纲或资料之一。');
      const style = { essay: '知乎回答式：观点鲜明、有例子', report: '正式报告', casual: '轻松随笔' }[config.style] ?? '知乎回答式';
      const result = await callModel(ctx, {
        system: `写一篇 Markdown 文章，${style}，约 ${Math.max(200, Math.min(3000, Number(config.length) || 1000))} 字。引用资料时保持事实准确。`,
        prompt: [values.topic && '主题：\n{{input.topic}}', values.outline && '大纲：\n{{input.outline}}', values.material && '资料：\n{{input.material}}'].filter(Boolean).join('\n\n'),
        inputs: values, config, maxTokens: 4000,
      });
      return { article: result.text };
    },
  }),
  merge: node({
    category: 'process', label: '合并多个输入', icon: 'apps',
    description: '把多条上游输出按连线顺序合并成一份 Markdown。',
    inputs: [port('items', '输入', ['any'], { multiple: true })], outputs: [out('merged', '合并结果', 'markdown')],
    fields: [{ key: 'headings', label: '为每条输入加标题', kind: 'checkbox' }], defaults: { headings: true },
    async execute({ inputs, config }) {
      const items = inputs.items ?? [];
      if (!items.length) throw new Error('「合并多个输入」至少需要一条连线。');
      return { merged: items.map((item, index) => (config.headings ? `## ${item.label || '输入 ' + (index + 1)}\n\n` : '') + toText(item.value, item.type)).join('\n\n') };
    },
  }),
  locate: node({
    category: 'process', label: '定位文章段落', icon: 'search', requires: ['desk_read'],
    inputs: [port('keyword', '关键词', ['text', 'keywords'])], outputs: [out('cards', '段落', 'cards')],
    async execute({ inputs, ctx }) {
      if (!ctx.context?.documentId) throw new Error('请先从写作台把当前文章的一段交给分身。');
      const keyword = single(inputs, 'keyword');
      const text = keyword.type === 'keywords' ? keyword.value[0] ?? '' : keyword.value;
      return { cards: ctx.services.cards.locateParagraphs(ctx.context.documentId, text, 30) };
    },
  }),
  extract: node({
    category: 'process', label: '提取命中卡片', icon: 'tool',
    inputs: [port('matches', '匹配', ['matches'])], outputs: [out('cards', '卡片', 'cards')],
    async execute({ inputs }) { return { cards: single(inputs, 'matches').value.map(match => match.card) }; },
  }),
  compare: node({
    category: 'process', label: '分析卡片关联', icon: 'workflow',
    inputs: [port('cards', '卡片', ['cards'])], outputs: [out('relations', '关系', 'relations')],
    async execute({ inputs }) {
      const cards = single(inputs, 'cards').value;
      return { relations: cards.length < 2 ? [] : cardRelations(cards.slice(0, 12)) };
    },
  }),

  // ---------- 输出类 ----------
  output: node({
    category: 'output', label: '展示结果', icon: 'doc', inputs: [port('result', '结果', ['any'])],
    async execute() { return {}; },
  }),
  toDesk: node({
    category: 'output', label: '导入写作台', icon: 'pen', requires: ['desk_write'],
    description: 'Markdown 经 BlockNote 官方转换为区块。追加/插入需在写作台编辑模式确认后才会改动正文。',
    inputs: [port('content', '内容', ['markdown', 'text', 'structure', 'json'])], outputs: [out('receipt', '回执', 'delivery')],
    fields: [
      { key: 'mode', label: '写入方式', kind: 'select', options: [['create', '创建新文档'], ['append', '追加到已有文档'], ['insert', '插入当前编辑位置'], ['annotation', '保存为 AI 批注']] },
      { key: 'title', label: '新文档标题（留空自动生成）', kind: 'text', max: 120 },
      { key: 'documentId', label: '目标文档（追加/插入/批注）', kind: 'desk-document' },
    ],
    defaults: { mode: 'create' },
    async execute({ inputs, config, ctx }) {
      const content = single(inputs, 'content');
      const markdown = content.type === 'structure' ? structureMarkdown(content.value) : content.type === 'json' ? '```json\n' + toText(content.value, 'json') + '\n```' : String(content.value ?? '');
      if (!markdown.trim()) throw new Error('没有可导入写作台的内容。');
      const receipt = await ctx.services.desk.deliver({
        mode: config.mode || 'create', markdown, title: String(config.title ?? '').trim(),
        documentId: config.documentId || ctx.context?.documentId || '', provenance: ctx.provenance(),
      });
      return { receipt };
    },
  }),
  saveCard: node({
    category: 'output', label: '保存知识卡', icon: 'archive', requires: ['knowledge_write'],
    inputs: [port('content', '内容', TEXTUAL)], outputs: [out('cards', '新卡片', 'cards')],
    fields: [{ key: 'title', label: '卡片标题（留空自动生成）', kind: 'text', max: 120 }, { key: 'tags', label: '标签（逗号分隔）', kind: 'text', max: 120 }],
    async execute({ inputs, config, ctx }) {
      const content = single(inputs, 'content');
      const text = toText(content.value, content.type).trim();
      if (!text) throw new Error('没有可保存的内容。');
      const provenance = ctx.provenance();
      const card = ctx.services.cards.saveCard({
        title: String(config.title ?? '').trim() || `${ctx.avatar?.name ?? '分身'}的知识卡 · ${new Date(provenance.generatedAt).toLocaleString('zh-CN')}`,
        quote: text.slice(0, 2000), tags: String(config.tags ?? '').split(/[,，]/).map(tag => tag.trim()).filter(Boolean).slice(0, 8), provenance,
      });
      return { cards: [card] };
    },
  }),
  toChat: node({
    category: 'output', label: '发送至共享对话', icon: 'chat', requires: ['shared_chat'],
    description: '工作流全部结束后，把内容作为一条消息发送到看山共享对话。',
    inputs: [port('content', '内容', TEXTUAL)],
    fields: [{ key: 'prefix', label: '消息前缀', kind: 'text', max: 200 }],
    async execute({ inputs, config, ctx }) {
      const content = single(inputs, 'content');
      const text = [String(config.prefix ?? '').trim(), toText(content.value, content.type)].filter(Boolean).join('\n\n').slice(0, 4000);
      if (!text.trim()) throw new Error('没有可发送的内容。');
      ctx.services.sharedChat(text);
      return {};
    },
  }),
};

export function moduleOf(type) {
  return Object.hasOwn(workflowModules, type) ? workflowModules[type] : null;
}

/** Resolve the (possibly config-dependent) ports, tools and defaults of a node. */
export function portsOf(item) {
  const module = moduleOf(item.type);
  if (!module) return { inputs: [], outputs: [] };
  const config = { ...module.defaults, ...item.config };
  return {
    inputs: typeof module.inputs === 'function' ? module.inputs(config) : module.inputs,
    outputs: typeof module.outputs === 'function' ? module.outputs(config) : module.outputs,
  };
}

export function requiredTools(item) {
  const module = moduleOf(item.type);
  if (!module) return [];
  const config = { ...module.defaults, ...item.config };
  return typeof module.requires === 'function' ? module.requires(config) : module.requires;
}
