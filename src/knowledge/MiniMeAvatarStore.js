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

export function creatorFixedFlows() {
  return [
    {
      id: 'reuse',
      agentId: 'browser',
      preset: true,
      name: '多文融合 · 灵感总结',
      role: '多篇文章结合，看山为你提炼热词与创作灵感',
      description: '勾选 1 篇或多篇文章，看山自动抽取核心热词、碰撞跨文观点，生成一份可直接开写的灵感总结并导入写作台。',
      systemPrompt: '你是看山灵感助手，专为知乎创作者服务。擅长把多篇文章融合对照，提炼高价值热词、核心分歧与爆款写作切入点，并给出清晰的看山总结。',
      defaultModel: 'qwen-plus',
      tools: [...ALL_TOOLS],
      knowledge: { scope: 'all', categories: [], includeDemo: true },
      workflow: {
        nodes: [
          makeNode('select-articles', 'deskDocument', 28, 120, { scope: 'full', documentIds: [] }, '① 选入多篇文章'),
          makeNode('hot-keywords', 'keywords', 268, 120, { method: 'local', count: 10 }, '② 提取核心热词'),
          makeNode('kanshan-summary', 'prompt', 508, 120, {
            systemPrompt: '只依据输入的多篇资料与核心热词生成灵感总结，禁止编造原文未提及的事实。输出结构清晰的 Markdown。',
            userPrompt: '请结合以下多篇文章素材和提取出的核心热词，为创作者输出一份《看山灵感总结》：\n1. **一句话核心洞察**\n2. **多文观点交锋 / 互补点**（若为单篇则拆解核心论点）\n3. **3 个适合在知乎创作的灵感选题 & 开头钩子**\n4. **看山精炼总结**\n\n核心热词：\n{{input.keywords}}\n\n文章素材：\n{{input.article}}',
            variables: 'keywords,article',
            outputFormat: 'markdown',
            temperature: 0.55,
          }, '③ 看山灵感总结'),
          makeNode('import-desk', 'toDesk', 748, 120, { mode: 'create', title: '' }, '④ 输出到写作台'),
        ],
        edges: [
          makeEdge('select-articles', 'article', 'hot-keywords', 'source'),
          makeEdge('select-articles', 'article', 'kanshan-summary', 'article'),
          makeEdge('hot-keywords', 'keywords', 'kanshan-summary', 'keywords'),
          makeEdge('kanshan-summary', 'result', 'import-desk', 'content'),
        ],
      },
    },
    {
      id: 'alchemy',
      agentId: 'computer',
      preset: true,
      name: '热点借势 · 跨领域迁移',
      role: '结合新文章热词与历史素材卡，碰撞反常识洞察',
      description: '选入新文章或热点素材，抽取核心热词并自动匹配你的历史知识卡，产出跨领域迁移灵感与看山总结。',
      systemPrompt: '你是看山跨领域灵感助手，擅长把系统思维、认知科学、历史等旧素材机制迁移到新热点中，帮知乎创作者写出独特视角。',
      defaultModel: 'qwen-plus',
      tools: [...ALL_TOOLS],
      knowledge: { scope: 'all', categories: [], includeDemo: true },
      workflow: {
        nodes: [
          makeNode('select-articles', 'deskDocument', 28, 120, { scope: 'full', documentIds: [] }, '① 选入热点文章'),
          makeNode('hot-keywords', 'keywords', 252, 120, { method: 'local', count: 10 }, '② 提取核心热词'),
          makeNode('cross-match', 'retrieve', 476, 120, { limit: 6 }, '③ 关联历史素材'),
          makeNode('cross-summary', 'prompt', 700, 120, {
            systemPrompt: '结合新文章、核心热词与召回的历史素材卡做跨领域类比，禁止生搬硬套，输出清晰的 Markdown。',
            userPrompt: '请结合新文章、提取出的核心热词，以及召回的跨领域历史素材，输出一份《跨领域灵感与看山总结》：\n1. **热词背后的深层共性机制**\n2. **3 个跨领域反常识切入点**（含建议知乎标题与开头）\n3. **看山总结**\n\n核心热词：\n{{input.keywords}}\n\n新文章素材：\n{{input.article}}\n\n召回的关联素材：\n{{input.knowledge}}',
            variables: 'keywords,article,knowledge',
            outputFormat: 'markdown',
            temperature: 0.65,
          }, '④ 跨领域灵感总结'),
          makeNode('import-desk', 'toDesk', 924, 120, { mode: 'create', title: '' }, '⑤ 输出到写作台'),
        ],
        edges: [
          makeEdge('select-articles', 'article', 'hot-keywords', 'source'),
          makeEdge('hot-keywords', 'keywords', 'cross-match', 'query'),
          makeEdge('select-articles', 'article', 'cross-summary', 'article'),
          makeEdge('hot-keywords', 'keywords', 'cross-summary', 'keywords'),
          makeEdge('cross-match', 'matches', 'cross-summary', 'knowledge'),
          makeEdge('cross-summary', 'result', 'import-desk', 'content'),
        ],
      },
    },
  ];
}

export function creatorInspirationRecipes() {
  return [
    {
      id: 'dual-clash',
      badge: '双网页 / 双文章',
      name: '双源对撞 · 观点交锋',
      role: '双文对比与选题挖掘',
      description: '把两篇不同立场的网页或文章连在一起并行拆解，找出共识、分歧与 3 个差异化知乎选题。',
      systemPrompt: '你是资深知乎选题策划，擅长把两篇不同来源的资料放在一起对照，挖掘反常识分歧与高讨论度切入点。',
      defaultModel: 'qwen-plus',
      tools: [...ALL_TOOLS],
      knowledge: { scope: 'all', categories: [], includeDemo: false },
      workflow: {
        nodes: [
          makeNode('web-a', 'webArticle', 28, 70, { url: '' }, '网页/文章 A'),
          makeNode('web-b', 'webArticle', 28, 250, { url: '' }, '网页/文章 B'),
          makeNode('struct-a', 'structure', 248, 70, { temperature: 0.2 }, '拆解结构 A'),
          makeNode('struct-b', 'structure', 248, 250, { temperature: 0.2 }, '拆解结构 B'),
          makeNode('merge-ab', 'merge', 470, 160, { headings: true }, '合并双源分析'),
          makeNode('clash-prompt', 'prompt', 692, 160, {
            systemPrompt: '只依据输入的两篇资料分析，禁止编造原文没有的论据。',
            userPrompt: '以下是两篇独立文章的结构拆解，请输出一份《双源观点对撞报告》：\n1. 两者的核心共识\n2. 最尖锐的 3 个观点分歧\n3. 面向知乎创作者的 3 个爆款切入角度与建议标题\n\n双源资料：\n{{input.previousOutput}}',
            variables: 'previousOutput',
            outputFormat: 'markdown',
            temperature: 0.5,
          }, '观点碰撞 & 选题灵感'),
          makeNode('clash-desk', 'toDesk', 914, 76, { mode: 'create', title: '' }, '导入写作台'),
          makeNode('clash-card', 'saveCard', 914, 186, { title: '', tags: '选题灵感,观点对撞' }, '沉淀素材卡'),
          makeNode('clash-out', 'output', 914, 296, {}, '展示结果'),
        ],
        edges: [
          makeEdge('web-a', 'article', 'struct-a', 'article'),
          makeEdge('web-b', 'article', 'struct-b', 'article'),
          makeEdge('struct-a', 'structure', 'merge-ab', 'items'),
          makeEdge('struct-b', 'structure', 'merge-ab', 'items'),
          makeEdge('merge-ab', 'merged', 'clash-prompt', 'previousOutput'),
          makeEdge('clash-prompt', 'result', 'clash-desk', 'content'),
          makeEdge('clash-prompt', 'result', 'clash-card', 'content'),
          makeEdge('clash-prompt', 'result', 'clash-out', 'result'),
        ],
      },
    },
    {
      id: 'style-clone',
      badge: '风格 Prompt 提取',
      name: '文风提取 · 风格复刻',
      role: '写作风格拆解与迁移',
      description: '从一篇爆款参考文章中提取可复用的「写作风格 Prompt」，再套用到你的新选题上生成同款文风初稿。',
      systemPrompt: '你是写作风格分析专家，擅长把优秀创作者的叙事节奏、开头钩子、句式特征抽象成可复用的风格指南，并精准迁移到新主题。',
      defaultModel: 'qwen-plus',
      tools: [...ALL_TOOLS],
      knowledge: { scope: 'all', categories: [], includeDemo: false },
      workflow: {
        nodes: [
          makeNode('ref-article', 'deskDocument', 28, 86, { scope: 'full' }, '参考范文（写作台）'),
          makeNode('new-topic', 'question', 28, 250, { text: '' }, '我的新选题 / 提纲'),
          makeNode('extract-style', 'prompt', 260, 86, {
            systemPrompt: '只分析写作技法与风格，不复述原文具体事实。输出清晰可直接当作 System Prompt 使用的风格说明书。',
            userPrompt: '请拆解以下参考范文的写作风格，输出一份《可复用风格 Prompt 指南》，包含：\n1. 开头钩子套路\n2. 段落节奏与句式长短特征\n3. 论证与举例方式\n4. 语气与高频表达特征\n5. 写作禁忌\n\n参考范文：\n{{input.article}}',
            variables: 'article',
            outputFormat: 'markdown',
            temperature: 0.3,
          }, '提取写作风格 Prompt'),
          makeNode('rewrite-style', 'prompt', 512, 166, {
            systemPrompt: '严格遵循上游提供的《风格 Prompt 指南》进行创作，保持自然流畅的中文表达。',
            userPrompt: '请严格按照以下风格指南，围绕我的新选题撰写一篇完整的 Markdown 文章：\n\n风格指南：\n{{input.styleGuide}}\n\n我的新选题：\n{{input.topic}}',
            variables: 'styleGuide,topic',
            outputFormat: 'markdown',
            temperature: 0.75,
          }, '按风格指南生成新稿'),
          makeNode('style-desk', 'toDesk', 758, 96, { mode: 'create', title: '' }, '导入写作台'),
          makeNode('style-out', 'output', 758, 236, {}, '展示结果'),
        ],
        edges: [
          makeEdge('ref-article', 'article', 'extract-style', 'article'),
          makeEdge('extract-style', 'result', 'rewrite-style', 'styleGuide'),
          makeEdge('new-topic', 'question', 'rewrite-style', 'topic'),
          makeEdge('rewrite-style', 'result', 'style-desk', 'content'),
          makeEdge('rewrite-style', 'result', 'style-out', 'result'),
        ],
      },
    },
    {
      id: 'multi-remix',
      badge: '三源素材拼装',
      name: '三源拼装 · 深度回答工坊',
      role: '多素材融合写作',
      description: '把「知乎提问 + 写作台文章素材 + 历史知识卡」三路融合，先出大纲再写成有理有据的知乎深度回答。',
      systemPrompt: '你是知乎高赞专栏作者，擅长把多方资料和个人长期积累的素材卡融合成逻辑严密、有案例支撑的长文回答。',
      defaultModel: 'qwen-plus',
      tools: [...ALL_TOOLS],
      knowledge: { scope: 'all', categories: [], includeDemo: true },
      workflow: {
        nodes: [
          makeNode('zhihu-q', 'question', 28, 56, { text: '' }, '知乎提问 / 选题'),
          makeNode('desk-mat', 'deskDocument', 28, 190, { scope: 'full' }, '核心参考文章'),
          makeNode('match-old', 'retrieve', 248, 300, { limit: 6 }, '匹配历史素材卡'),
          makeNode('merge-mat', 'merge', 468, 210, { headings: true }, '融合多源素材'),
          makeNode('remix-outline', 'outline', 468, 56, { depth: '2', temperature: 0.4 }, '生成回答大纲'),
          makeNode('remix-write', 'write', 694, 130, { style: 'essay', length: 1200, temperature: 0.7 }, '撰写深度回答'),
          makeNode('remix-desk', 'toDesk', 916, 76, { mode: 'create', title: '' }, '导入写作台'),
          makeNode('remix-out', 'output', 916, 210, {}, '展示结果'),
        ],
        edges: [
          makeEdge('zhihu-q', 'question', 'remix-outline', 'topic'),
          makeEdge('zhihu-q', 'question', 'match-old', 'query'),
          makeEdge('zhihu-q', 'question', 'remix-write', 'topic'),
          makeEdge('desk-mat', 'article', 'merge-mat', 'items'),
          makeEdge('match-old', 'matches', 'merge-mat', 'items'),
          makeEdge('merge-mat', 'merged', 'remix-write', 'material'),
          makeEdge('remix-outline', 'outline', 'remix-write', 'outline'),
          makeEdge('remix-write', 'article', 'remix-desk', 'content'),
          makeEdge('remix-write', 'article', 'remix-out', 'result'),
        ],
      },
    },
    {
      id: 'cross-domain',
      badge: '热点 × 旧素材',
      name: '热点借势 · 跨领域迁移',
      role: '跨学科灵感碰撞',
      description: '输入一篇最新热点网页，自动抽取关键词并召回你知识库里的跨领域旧素材，碰撞出反常识洞察。',
      systemPrompt: '你擅长跨学科类比思维，把系统思维、认知科学、历史或城市设计等旧知识迁移到当下热点事件中，提出独特观点。',
      defaultModel: 'qwen-plus',
      tools: [...ALL_TOOLS],
      knowledge: { scope: 'all', categories: [], includeDemo: true },
      workflow: {
        nodes: [
          makeNode('hot-web', 'webArticle', 28, 150, { url: '' }, '热点网页文章'),
          makeNode('hot-kw', 'keywords', 240, 230, { method: 'local', count: 8 }, '提取热点关键词'),
          makeNode('cross-ret', 'retrieve', 452, 230, { limit: 6 }, '召回跨领域素材'),
          makeNode('cross-idea', 'prompt', 676, 150, {
            systemPrompt: '结合新热点与历史素材卡的底层机制做跨领域类比，不生搬硬套，每条灵感给出可落地的写作切入点。',
            userPrompt: '最新热点文章：\n{{input.article}}\n\n召回的历史跨领域素材卡：\n{{input.knowledge}}\n\n请产出 3 条跨领域迁移灵感（包含：底层共通机制、反常识观点、适合知乎的开头钩子）。',
            variables: 'article,knowledge',
            outputFormat: 'markdown',
            temperature: 0.65,
          }, '跨领域灵感碰撞'),
          makeNode('cross-card', 'saveCard', 900, 70, { title: '', tags: '跨领域灵感,热点借势' }, '沉淀灵感卡'),
          makeNode('cross-chat', 'toChat', 900, 170, { prefix: '【跨领域热点灵感】' }, '发到共享对话'),
          makeNode('cross-out', 'output', 900, 270, {}, '展示结果'),
        ],
        edges: [
          makeEdge('hot-web', 'article', 'hot-kw', 'source'),
          makeEdge('hot-kw', 'keywords', 'cross-ret', 'query'),
          makeEdge('hot-web', 'article', 'cross-idea', 'article'),
          makeEdge('cross-ret', 'matches', 'cross-idea', 'knowledge'),
          makeEdge('cross-idea', 'result', 'cross-card', 'content'),
          makeEdge('cross-idea', 'result', 'cross-chat', 'content'),
          makeEdge('cross-idea', 'result', 'cross-out', 'result'),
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
      id: 'extract-style-prompt',
      name: '提取文章写作风格 Prompt',
      systemPrompt: '只拆解写作技法、叙事节奏、开头钩子与句式特征，输出可直接复用的风格指南 Prompt。',
      userPrompt: '请分析以下范文的写作风格，输出一份《可复用风格 Prompt 指南》（含开头钩子、段落节奏、论证方式、语气与禁忌）：\n\n{{input.article}}',
      variables: 'article',
      outputFormat: 'markdown',
      temperature: 0.3,
    },
    {
      id: 'rewrite-by-style',
      name: '按风格指南重写新主题',
      systemPrompt: '严格遵循给定的风格指南创作，保持自然流畅的中文表达。',
      userPrompt: '风格指南：\n{{input.styleGuide}}\n\n新主题：\n{{input.topic}}\n\n请按该风格写一篇完整 Markdown 文章。',
      variables: 'styleGuide,topic',
      outputFormat: 'markdown',
      temperature: 0.75,
    },
    {
      id: 'dual-clash-prompt',
      name: '双文章观点碰撞与选题挖掘',
      systemPrompt: '擅长对比两份独立资料的共识与分歧，挖掘高讨论度知乎选题。',
      userPrompt: '资料 A：\n{{input.articleA}}\n\n资料 B：\n{{input.articleB}}\n\n请总结共识、3 个核心分歧，以及 3 个差异化写作切入点。',
      variables: 'articleA,articleB',
      outputFormat: 'markdown',
      temperature: 0.5,
    },
    {
      id: 'zhihu-hooks',
      name: '知乎高赞开头钩子生成器',
      systemPrompt: '你是知乎资深运营，擅长用反常识、故事切入、数据反差写出高完读率开头。',
      userPrompt: '基于以下文章核心内容，生成 5 种不同风格的知乎回答开头（反常识型、故事代入型、数据冲击型、金句提问型、直接结论型）：\n\n{{input.article}}',
      variables: 'article',
      outputFormat: 'markdown',
      temperature: 0.8,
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

  applyCreatorRecipe(recipeId) {
    const existing = this.avatars.find(item => item.id === recipeId);
    if (existing) return existing;
    const recipe = creatorInspirationRecipes().find(item => item.id === recipeId);
    if (!recipe) throw new Error('未找到对应的创作者灵感配方。');
    const created = validateAvatarTemplate({ ...structuredClone(recipe), preset: false, updatedAt: Date.now() });
    this.avatars.push(created);
    this.saveAll();
    return created;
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
