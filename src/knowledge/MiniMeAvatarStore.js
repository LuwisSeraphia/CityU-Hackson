import { connectWorkflow, normalizeEdge, topologicalSort } from './MiniMeWorkflowEngine.js';
import { accepts, moduleOf, portsOf, requiredTools, TOOLS } from './MiniMeWorkflowNodes.js';

export const AVATAR_STORAGE_KEY = 'hackson.mini-me.avatars.v2';
export const RUN_STORAGE_KEY = 'hackson.mini-me.runs.v1';
export const PROMPT_TEMPLATE_STORAGE_KEY = 'hackson.mini-me.prompt-templates.v1';
const LEGACY_BOARD_PREFIX = 'hackson.mini-me.boards.v1.';

const ALL_TOOLS = Object.keys(TOOLS);
const SECRET_KEY_RE = /^(?:api[_-]?key|secret|token|password|private[_-]?key|authorization|dashscope[_-]?api[_-]?key)$/i;
const SECRET_VALUE_RE = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\bsk-[a-zA-Z0-9_-]{16,}|Bearer\s+[a-zA-Z0-9._-]{20,}/i;
const CODE_INJECTION_RE = /(?:<script\b|javascript:|new\s+Function\s*\(|\beval\s*\()/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function makeNode(id, type, x, y, config = {}, title = '') {
  return { id, type, x, y, config, ...(title ? { title } : {}) };
}

function makeEdge(from, fromPort, to, toPort) {
  return { id: `${from}:${fromPort}->${to}:${toPort}`, from, fromPort, to, toPort };
}

export function presetAvatars() {
  return [
    {
      id: 'reuse',
      agentId: 'browser',
      preset: true,
      name: '看山一号',
      role: '文章摘要助手',
      description: '导入文章，分析结构并提取核心观点，生成 Markdown 摘要并导入写作台。',
      systemPrompt: '你是看山一号（文章摘要助手）。擅长快速梳理文章脉络、提炼核心观点，并输出结构清晰的 Markdown 摘要。',
      defaultModel: 'qwen-plus',
      tools: ['llm', 'web_import', 'local_files', 'desk_read', 'desk_write', 'knowledge_read', 'knowledge_write', 'shared_chat'],
      knowledge: { scope: 'all', categories: [], includeDemo: false },
      workflow: {
        nodes: [
          makeNode('import-article', 'deskDocument', 28, 150, { scope: 'full' }, '导入文章'),
          makeNode('analyze-structure', 'structure', 240, 150, { temperature: 0.2 }, '分析文章结构'),
          makeNode('extract-points', 'prompt', 452, 150, {
            systemPrompt: '你是资深编辑，只基于原文和结构提炼核心观点，不编造原文未提及的事实。',
            userPrompt: '请结合文章原文与结构分析，提取 3-5 条核心观点，每条给出简明依据：\n\n文章：\n{{input.article}}\n\n结构：\n{{input.structure}}',
            variables: 'article,structure',
            temperature: 0.3,
            outputFormat: 'markdown',
          }, '提取核心观点'),
          makeNode('generate-summary', 'summary', 664, 150, { length: 'medium', temperature: 0.3 }, '生成 Markdown 摘要'),
          makeNode('import-desk', 'toDesk', 876, 86, { mode: 'create', title: '' }, '导入写作台'),
          makeNode('show-result', 'output', 876, 236, {}, '展示结果'),
        ],
        edges: [
          makeEdge('import-article', 'article', 'analyze-structure', 'article'),
          makeEdge('import-article', 'article', 'extract-points', 'article'),
          makeEdge('analyze-structure', 'structure', 'extract-points', 'structure'),
          makeEdge('extract-points', 'result', 'generate-summary', 'source'),
          makeEdge('analyze-structure', 'structure', 'generate-summary', 'context'),
          makeEdge('generate-summary', 'summary', 'import-desk', 'content'),
          makeEdge('generate-summary', 'summary', 'show-result', 'result'),
        ],
      },
    },
    {
      id: 'alchemy',
      agentId: 'computer',
      preset: true,
      name: '看山二号',
      role: '文章写作助手',
      description: '围绕主题检索知识库，生成文章大纲并撰写成稿，可直接导入写作台。',
      systemPrompt: '你是看山二号（文章写作助手）。擅长结合已有知识卡构思大纲、撰写逻辑清晰且有据可查的中文长文。',
      defaultModel: 'qwen-plus',
      tools: ['llm', 'web_import', 'local_files', 'desk_read', 'desk_write', 'knowledge_read', 'knowledge_write', 'shared_chat'],
      knowledge: { scope: 'all', categories: [], includeDemo: true },
      workflow: {
        nodes: [
          makeNode('topic', 'question', 28, 130, { text: '' }, '写作主题'),
          makeNode('match-knowledge', 'retrieve', 240, 230, { limit: 6 }, '匹配相关知识'),
          makeNode('make-outline', 'outline', 240, 60, { depth: '2', temperature: 0.5 }, '生成大纲'),
          makeNode('write-article', 'write', 468, 130, { style: 'essay', length: 1000, temperature: 0.7 }, '文章写作'),
          makeNode('to-desk', 'toDesk', 690, 76, { mode: 'create', title: '' }, '导入写作台'),
          makeNode('show-article', 'output', 690, 224, {}, '展示结果'),
        ],
        edges: [
          makeEdge('topic', 'question', 'make-outline', 'topic'),
          makeEdge('topic', 'question', 'match-knowledge', 'query'),
          makeEdge('topic', 'question', 'write-article', 'topic'),
          makeEdge('make-outline', 'outline', 'write-article', 'outline'),
          makeEdge('match-knowledge', 'matches', 'write-article', 'material'),
          makeEdge('write-article', 'article', 'to-desk', 'content'),
          makeEdge('write-article', 'article', 'show-article', 'result'),
        ],
      },
    },
    {
      id: 'custom',
      agentId: 'file',
      preset: true,
      name: '看山三号',
      role: '知识分析助手',
      description: '提取关键词、检索关联知识卡并分析跨文档关系，沉淀为新的知识卡。',
      systemPrompt: '你是看山三号（知识分析助手）。擅长从资料中抽取关键词与概念关联，发现跨领域洞察并整理成知识卡。',
      defaultModel: 'qwen-plus',
      tools: ['llm', 'web_import', 'local_files', 'desk_read', 'desk_write', 'knowledge_read', 'knowledge_write', 'shared_chat'],
      knowledge: { scope: 'all', categories: [], includeDemo: true },
      workflow: {
        nodes: [
          makeNode('source-doc', 'deskDocument', 28, 150, { scope: 'full' }, '导入写作台文档'),
          makeNode('extract-kw', 'keywords', 240, 150, { method: 'local', count: 8 }, '关键词提取'),
          makeNode('match-cards', 'retrieve', 452, 150, { limit: 6 }, '匹配相关知识'),
          makeNode('hit-cards', 'extract', 664, 150, {}, '提取命中卡片'),
          makeNode('analyze-rel', 'compare', 876, 150, {}, '分析卡片关联'),
          makeNode('show-rel', 'output', 1088, 150, {}, '展示结果'),
        ],
        edges: [
          makeEdge('source-doc', 'article', 'extract-kw', 'source'),
          makeEdge('extract-kw', 'keywords', 'match-cards', 'query'),
          makeEdge('match-cards', 'matches', 'hit-cards', 'matches'),
          makeEdge('hit-cards', 'cards', 'analyze-rel', 'cards'),
          makeEdge('analyze-rel', 'relations', 'show-rel', 'result'),
        ],
      },
    },
  ];
}

export function defaultPromptTemplates() {
  return [
    {
      id: 'core-points',
      name: '提取核心观点',
      systemPrompt: '你是资深编辑，只基于原文提炼核心观点，不编造事实。',
      userPrompt: '请提取以下资料中的 3-5 条核心观点，并说明每条观点的支撑论据：\n\n{{input.article}}',
      variables: 'article',
      outputFormat: 'markdown',
      temperature: 0.3,
    },
    {
      id: 'compare-knowledge',
      name: '结合知识库批判分析',
      systemPrompt: '你擅长对照新文章与已有知识卡，找出共识、冲突与可迁移的新问题。',
      userPrompt: '新文章：\n{{input.article}}\n\n相关知识卡：\n{{input.knowledge}}\n\n请分析两者的共同点、分歧与下一步值得研究的问题。',
      variables: 'article,knowledge',
      outputFormat: 'markdown',
      temperature: 0.5,
    },
    {
      id: 'polish-previous',
      name: '润色上游输出',
      systemPrompt: '请在不改变事实的前提下，优化逻辑衔接与中文表达，输出结构清晰的 Markdown。',
      userPrompt: '请润色以下内容：\n\n{{input.previousOutput}}',
      variables: 'previousOutput',
      outputFormat: 'markdown',
      temperature: 0.4,
    },
  ];
}

function scanUnsafe(value, path = 'root', depth = 0) {
  if (depth > 12) throw new Error('模板嵌套层级过深，已拒绝导入。');
  if (typeof value === 'string') {
    if (SECRET_VALUE_RE.test(value)) throw new Error(`模板字段 ${path} 疑似包含 API Key 或私钥，已拒绝导入。`);
    if (CODE_INJECTION_RE.test(value)) throw new Error(`模板字段 ${path} 包含不允许的可执行脚本片段，已拒绝导入。`);
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanUnsafe(item, `${path}[${index}]`, depth + 1));
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error(`模板包含非法属性名 ${key}，已拒绝导入。`);
    if (SECRET_KEY_RE.test(key) && item !== '' && item != null) {
      throw new Error(`模板不允许携带敏感字段 ${key}（API Key / Token），已拒绝导入。`);
    }
    scanUnsafe(item, `${path}.${key}`, depth + 1);
  }
}

/**
 * Validate and sanitize an avatar template (used for JSON import and storage loading).
 * Rejects API keys, code injection, unknown node types, unauthorized tools, invalid edges, and cycles.
 */
export function validateAvatarTemplate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('模板必须是一个 JSON 对象。');
  }
  scanUnsafe(raw);

  const name = String(raw.name ?? '').trim().slice(0, 60);
  if (!name) throw new Error('模板缺少有效的分身名称（name）。');

  const tools = Array.isArray(raw.tools) ? [...new Set(raw.tools.map(String))] : [...ALL_TOOLS];
  const invalidTools = tools.filter(tool => !Object.hasOwn(TOOLS, tool));
  if (invalidTools.length) {
    throw new Error(`模板包含未授权或未知的工具权限：${invalidTools.join('、')}。`);
  }
  const toolSet = new Set(tools);

  if (!raw.workflow || !Array.isArray(raw.workflow.nodes) || !Array.isArray(raw.workflow.edges)) {
    throw new Error('模板缺少合法的 workflow.nodes 和 workflow.edges 结构。');
  }
  if (raw.workflow.nodes.length > 60) throw new Error('单个工作流节点数量不能超过 60 个。');
  if (raw.workflow.edges.length > 200) throw new Error('单个工作流连线数量不能超过 200 条。');

  const seenIds = new Set();
  const nodes = [];
  for (const item of raw.workflow.nodes) {
    if (!item || typeof item !== 'object') throw new Error('节点数据结构无效。');
    const id = String(item.id ?? '').trim();
    if (!id || id.length > 80 || seenIds.has(id)) throw new Error(`节点 ID 无效或重复：${id || '(空)'}`);
    seenIds.add(id);
    if (!moduleOf(item.type)) throw new Error(`不支持的节点类型：${String(item.type)}`);
    const x = Number.isFinite(Number(item.x)) ? Math.max(0, Math.min(2400, Math.round(Number(item.x)))) : 40;
    const y = Number.isFinite(Number(item.y)) ? Math.max(0, Math.min(1800, Math.round(Number(item.y)))) : 40;
    const config = item.config && typeof item.config === 'object' && !Array.isArray(item.config)
      ? structuredClone(item.config) : {};
    const node = { id, type: item.type, x, y, config, ...(item.title ? { title: String(item.title).trim().slice(0, 60) } : {}) };
    const missingTools = requiredTools(node).filter(tool => !toolSet.has(tool));
    if (missingTools.length) {
      throw new Error(`节点「${moduleOf(node.type).label}」需要工具权限 ${missingTools.join('、')}，但模板未授权。`);
    }
    nodes.push(node);
  }

  const graph = { nodes, edges: [] };
  for (const rawEdge of raw.workflow.edges) {
    const edge = normalizeEdge(graph, rawEdge);
    if (!edge) throw new Error('模板包含指向不存在节点或端口的连线。');
    const sourceNode = nodes.find(n => n.id === edge.from);
    const targetNode = nodes.find(n => n.id === edge.to);
    const sourcePort = portsOf(sourceNode).outputs.find(p => p.name === edge.fromPort);
    const targetPort = portsOf(targetNode).inputs.find(p => p.name === edge.toPort);
    if (!sourcePort || !targetPort || !accepts(targetPort, sourcePort.type)) {
      throw new Error(`连线端口不合法：${edge.from}.${edge.fromPort} → ${edge.to}.${edge.toPort}`);
    }
    connectWorkflow(graph, edge);
  }

  const sorted = topologicalSort(graph);
  if (sorted.hasCycle) throw new Error('模板工作流存在循环依赖，已拒绝导入。');

  const knowledge = raw.knowledge && typeof raw.knowledge === 'object' ? {
    scope: raw.knowledge.scope === 'categories' ? 'categories' : 'all',
    categories: Array.isArray(raw.knowledge.categories) ? raw.knowledge.categories.map(String).slice(0, 20) : [],
    includeDemo: Boolean(raw.knowledge.includeDemo),
  } : { scope: 'all', categories: [], includeDemo: false };

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : crypto.randomUUID(),
    agentId: ['browser', 'computer', 'file'].includes(raw.agentId) ? raw.agentId : undefined,
    preset: Boolean(raw.preset),
    name,
    role: String(raw.role ?? '自定义分身').trim().slice(0, 60),
    description: String(raw.description ?? '').trim().slice(0, 300),
    systemPrompt: String(raw.systemPrompt ?? '').slice(0, 4000),
    defaultModel: String(raw.defaultModel ?? 'qwen-plus').trim().slice(0, 64) || 'qwen-plus',
    tools,
    knowledge,
    workflow: graph,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now(),
  };
}

function loadLegacyGraph(storage, task) {
  try {
    const raw = storage?.getItem(LEGACY_BOARD_PREFIX + task);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) return null;
    const nodes = parsed.nodes.filter(node => node && moduleOf(node.type) && typeof node.id === 'string');
    const graph = { nodes, edges: [] };
    for (const edge of parsed.edges) {
      try { connectWorkflow(graph, edge.from, edge.to, edge.toPort || edge.port, edge.fromPort); }
      catch { /* Skip obsolete edge. */ }
    }
    return graph;
  } catch {
    return null;
  }
}

export class MiniMeAvatarStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.avatars = this.load();
    this.promptTemplates = this.loadPromptTemplates();
  }

  load() {
    const presets = presetAvatars();
    let stored = null;
    try {
      const raw = this.storage?.getItem(AVATAR_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          stored = parsed.map(item => {
            try { return validateAvatarTemplate(item); }
            catch { return null; }
          }).filter(Boolean);
        }
      }
    } catch { /* Fall back to presets. */ }

    const list = stored?.length ? stored : presets;
    // Ensure the three preset avatars always exist.
    for (const preset of presets) {
      if (!list.some(item => item.id === preset.id)) list.push(preset);
    }
    // Only migrate a legacy v1 board if it contains user-pinned (non-demo) reading cards (e.g. SharedKanshan E2E),
    // so existing users immediately get the upgraded v2 preset workflows for 看山一号/二号/三号.
    if (!stored) {
      for (const avatar of list) {
        const legacy = loadLegacyGraph(this.storage, avatar.id);
        const hasPinnedCards = legacy?.nodes?.some(node =>
          node.type === 'cards' && !node.config?.demo && Array.isArray(node.config?.ids) && node.config.ids.length);
        if (hasPinnedCards) avatar.workflow = legacy;
      }
    }
    return list;
  }

  saveAll() {
    try {
      this.storage?.setItem(AVATAR_STORAGE_KEY, JSON.stringify(this.avatars));
      return true;
    } catch { return false; }
  }

  list() { return this.avatars; }

  get(id) { return this.avatars.find(item => item.id === id) ?? this.avatars[0]; }

  getByAgentId(agentId) {
    return this.avatars.find(item => item.agentId === agentId) ?? this.avatars[0];
  }

  update(id, patch) {
    const index = this.avatars.findIndex(item => item.id === id);
    if (index < 0) return null;
    const next = validateAvatarTemplate({ ...this.avatars[index], ...patch, id, updatedAt: Date.now() });
    this.avatars[index] = next;
    this.saveAll();
    return next;
  }

  saveWorkflow(id, graph) {
    const avatar = this.get(id);
    if (!avatar) return;
    avatar.workflow = graph;
    avatar.updatedAt = Date.now();
    this.saveAll();
  }

  create({ name = '新分身', role = '自定义助手', systemPrompt = '', defaultModel = 'qwen-plus' } = {}) {
    const created = validateAvatarTemplate({
      id: 'avatar-' + crypto.randomUUID().slice(0, 8),
      preset: false,
      name,
      role,
      description: '自定义 AI 工作流分身。',
      systemPrompt: systemPrompt || `你是${name}。请严格依据输入资料完成任务。`,
      defaultModel,
      tools: [...ALL_TOOLS],
      knowledge: { scope: 'all', categories: [], includeDemo: false },
      workflow: {
        nodes: [
          makeNode('q1', 'question', 36, 140, { text: '' }),
          makeNode('p1', 'prompt', 260, 140, {
            systemPrompt: '',
            userPrompt: '请回答以下问题：\n{{input.question}}',
            variables: 'question',
            outputFormat: 'markdown',
            temperature: 0.6,
          }),
          makeNode('o1', 'output', 484, 140, {}),
        ],
        edges: [
          makeEdge('q1', 'question', 'p1', 'question'),
          makeEdge('p1', 'result', 'o1', 'result'),
        ],
      },
    });
    this.avatars.push(created);
    this.saveAll();
    return created;
  }

  duplicate(id) {
    const source = this.get(id);
    if (!source) return null;
    const copy = validateAvatarTemplate({
      ...structuredClone(source),
      id: 'avatar-' + crypto.randomUUID().slice(0, 8),
      agentId: undefined,
      preset: false,
      name: `${source.name} 副本`,
      updatedAt: Date.now(),
    });
    this.avatars.push(copy);
    this.saveAll();
    return copy;
  }

  remove(id) {
    const target = this.avatars.find(item => item.id === id);
    if (!target || target.preset) throw new Error('预设分身不可删除，可重置或复制。');
    this.avatars = this.avatars.filter(item => item.id !== id);
    this.saveAll();
    return true;
  }

  resetPreset(id) {
    const preset = presetAvatars().find(item => item.id === id);
    if (!preset) return null;
    const index = this.avatars.findIndex(item => item.id === id);
    if (index >= 0) this.avatars[index] = preset;
    else this.avatars.push(preset);
    this.saveAll();
    return preset;
  }

  exportJSON(id) {
    const avatar = this.get(id);
    if (!avatar) throw new Error('未找到要导出的分身模板。');
    return JSON.stringify({
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      template: {
        name: avatar.name,
        role: avatar.role,
        description: avatar.description,
        systemPrompt: avatar.systemPrompt,
        defaultModel: avatar.defaultModel,
        tools: avatar.tools,
        knowledge: avatar.knowledge,
        workflow: avatar.workflow,
      },
    }, null, 2);
  }

  importJSON(jsonText) {
    let parsed;
    try { parsed = JSON.parse(String(jsonText ?? '')); }
    catch { throw new Error('JSON 格式无效，请检查文件内容。'); }
    const raw = parsed?.template ?? parsed;
    const validated = validateAvatarTemplate({
      ...raw,
      id: 'avatar-' + crypto.randomUUID().slice(0, 8),
      agentId: undefined,
      preset: false,
      updatedAt: Date.now(),
    });
    this.avatars.push(validated);
    this.saveAll();
    return validated;
  }

  // ---------- Prompt Card Templates ----------
  loadPromptTemplates() {
    try {
      const raw = this.storage?.getItem(PROMPT_TEMPLATE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch { /* Fall back to defaults. */ }
    return defaultPromptTemplates();
  }

  savePromptTemplate(template) {
    const name = String(template?.name ?? '').trim().slice(0, 60);
    const userPrompt = String(template?.userPrompt ?? '').trim().slice(0, 8000);
    if (!name || !userPrompt) throw new Error('请填写模板名称和 User Prompt。');
    const entry = {
      id: template.id || 'pt-' + crypto.randomUUID().slice(0, 8),
      name,
      systemPrompt: String(template.systemPrompt ?? '').slice(0, 6000),
      userPrompt,
      variables: String(template.variables ?? '').slice(0, 200),
      outputFormat: ['markdown', 'text', 'json'].includes(template.outputFormat) ? template.outputFormat : 'markdown',
      temperature: Number.isFinite(Number(template.temperature)) ? Math.max(0, Math.min(2, Number(template.temperature))) : 0.7,
      model: String(template.model ?? '').slice(0, 64),
    };
    const index = this.promptTemplates.findIndex(item => item.id === entry.id || item.name === entry.name);
    if (index >= 0) this.promptTemplates[index] = entry;
    else this.promptTemplates.unshift(entry);
    try { this.storage?.setItem(PROMPT_TEMPLATE_STORAGE_KEY, JSON.stringify(this.promptTemplates)); }
    catch { /* Keep in memory. */ }
    return entry;
  }
}

function compactValue(value, limit = 12000) {
  if (typeof value === 'string') return value.length > limit ? value.slice(0, limit) + '…' : value;
  try {
    const text = JSON.stringify(value);
    if (text && text.length > limit) return { truncated: true, preview: text.slice(0, limit) + '…' };
  } catch { return String(value); }
  return value;
}

/** Separate persistence store for single workflow execution runs (decoupled from avatar templates). */
export class WorkflowRunStore {
  constructor(storage = globalThis.localStorage, maxRuns = 20) {
    this.storage = storage;
    this.maxRuns = maxRuns;
    this.runs = this.load();
  }

  load() {
    try {
      const raw = this.storage?.getItem(RUN_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }

  list(avatarId) {
    return avatarId ? this.runs.filter(run => run.avatarId === avatarId) : this.runs;
  }

  latest(avatarId) {
    return this.list(avatarId)[0] ?? null;
  }

  save(run) {
    if (!run?.id) return;
    const compactNodes = {};
    for (const [id, record] of Object.entries(run.nodes ?? {})) {
      compactNodes[id] = {
        ...record,
        input: compactValue(record.input, 8000),
        output: compactValue(record.output, 16000),
        rawOutput: undefined,
      };
    }
    const stored = { ...run, nodes: compactNodes };
    this.runs = [stored, ...this.runs.filter(item => item.id !== run.id)].slice(0, this.maxRuns);
    try { this.storage?.setItem(RUN_STORAGE_KEY, JSON.stringify(this.runs)); }
    catch { /* Keep in memory if storage quota exceeded. */ }
    return stored;
  }

  clear(avatarId) {
    this.runs = avatarId ? this.runs.filter(run => run.avatarId !== avatarId) : [];
    try { this.storage?.setItem(RUN_STORAGE_KEY, JSON.stringify(this.runs)); }
    catch { /* Ignore. */ }
  }
}
