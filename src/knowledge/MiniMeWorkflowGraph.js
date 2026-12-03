import { cardRelations, matchCards } from './MiniMeCards.js';

const TYPES = {
  text: '文本', cards: '知识卡', matches: '匹配结果', relations: '卡片关系',
};

export const portLabel = type => TYPES[type] ?? '知识卡或分析结果';

export const workflowModules = {
  question: { label: '问题输入', icon: 'doc', inputs: {}, output: 'text' },
  library: { label: '读取知识库', icon: 'knowledge', inputs: {}, output: 'cards' },
  cards: { label: '选择知识卡', icon: 'archive', inputs: {}, output: 'cards' },
  retrieve: { label: '匹配相关知识', icon: 'search', inputs: { 问题: 'text', 卡库: 'cards' }, output: 'matches' },
  locate: { label: '定位文章段落', icon: 'search', inputs: { 关键词: 'text' }, output: 'cards' },
  extract: { label: '提取命中卡片', icon: 'tool', inputs: { 匹配: 'matches' }, output: 'cards' },
  compare: { label: '分析卡片关联', icon: 'workflow', inputs: { 卡片: 'cards' }, output: 'relations' },
  output: { label: '展示结果', icon: 'doc', inputs: { 结果: 'result' } },
};

const storageKey = 'hackson.mini-me.boards.v1';

function defaults(task) {
  const node = (id, type, x, y) => ({ id, type, x, y, config: {} });
  const edge = (from, to, port) => ({ from, to, port });
  if (task === 'reuse') return {
    nodes: [node('question', 'question', 28, 106), node('library', 'library', 28, 298),
      node('retrieve', 'retrieve', 250, 170), node('output', 'output', 488, 170)],
    edges: [edge('question', 'retrieve', '问题'), edge('library', 'retrieve', '卡库'), edge('retrieve', 'output', '结果')],
  };
  if (task === 'alchemy') return {
    nodes: [node('cards', 'cards', 28, 170), node('compare', 'compare', 250, 170), node('output', 'output', 488, 170)],
    edges: [edge('cards', 'compare', '卡片'), edge('compare', 'output', '结果')],
  };
  return { nodes: [], edges: [] };
}

export function saveWorkflow(task, graph) {
  try { localStorage.setItem(storageKey + '.' + task, JSON.stringify(graph)); }
  catch { /* The current session still has the workflow. */ }
}

export function loadWorkflow(task) {
  try {
    const graph = JSON.parse(localStorage.getItem(storageKey + '.' + task));
    if (graph && Array.isArray(graph.nodes) && Array.isArray(graph.edges)) {
      const nodes = graph.nodes.filter(node => node && Object.hasOwn(workflowModules, node.type) &&
        typeof node.id === 'string' && Number.isFinite(node.x) && Number.isFinite(node.y) && node.config);
      const restored = { nodes, edges: [] };
      for (const edge of graph.edges) {
        try { connectWorkflow(restored, edge.from, edge.to, edge.port); }
        catch { /* Skip invalid or obsolete links. */ }
      }
      return restored;
    }
  } catch { /* Use the template when settings cannot be read. */ }
  return defaults(task);
}

export function connectWorkflow(graph, from, to, port) {
  const source = workflowModules[graph.nodes.find(node => node.id === from)?.type];
  const target = workflowModules[graph.nodes.find(node => node.id === to)?.type];
  const expects = target?.inputs[port];
  if (!source?.output || !expects || (expects === 'result' ? source.output === 'text' : expects !== source.output)) {
    throw new Error('端口类型不匹配。');
  }
  const visited = new Set();
  function reachesSource(id) {
    if (id === from) return true;
    if (visited.has(id)) return false;
    visited.add(id);
    return graph.edges.some(edge => edge.from === id && reachesSource(edge.to));
  }
  if (reachesSource(to)) throw new Error('这条连线会形成循环。');
  graph.edges = graph.edges.filter(edge => edge.to !== to || edge.port !== port);
  graph.edges.push({ from, to, port });
}

export function runWorkflow(graph, cards, context) {
  const outputs = graph.nodes.filter(node => node.type === 'output');
  if (!outputs.length) throw new Error('请添加「展示结果」模块。');
  const cache = new Map();

  function evaluate(id) {
    if (cache.has(id)) return cache.get(id);
    const node = graph.nodes.find(item => item.id === id);
    const module = workflowModules[node.type];
    const links = Object.keys(module.inputs).map(port => {
      const edge = graph.edges.find(item => item.to === id && item.port === port);
      if (!edge) throw new Error(`${module.label}的「${port}」还没连接。`);
      return evaluate(edge.from);
    });
    const values = links.map(link => link.value);
    let value;
    switch (node.type) {
      case 'question':
        value = String(node.config.text ?? '').trim() || context?.quote || '';
        if (!value) throw new Error('请在「问题输入」节点填写问题。');
        break;
      case 'library':
        value = cards.list(Boolean(node.config.demo));
        break;
      case 'cards': {
        const available = cards.list(Boolean(node.config.demo));
        value = available.filter(card => node.config.ids?.includes(card.id));
        if (!value.length) throw new Error('请在「选择知识卡」节点选卡。');
        break;
      }
      case 'retrieve':
        value = matchCards(values[1], values[0], 0, context).slice(0, Math.max(1, Math.min(30, Number(node.config.limit) || 6)));
        break;
      case 'locate':
        if (!context?.documentId) throw new Error('请先从写作台把当前文章的一段交给分身。');
        value = cards.locateParagraphs(context.documentId, values[0], 30);
        break;
      case 'extract':
        value = values[0].map(match => match.card);
        break;
      case 'compare':
        value = values[0].length < 2 ? [] : cardRelations(values[0].slice(0, 12));
        break;
      case 'output':
        return links[0];
    }
    const result = { type: module.output, value };
    cache.set(id, result);
    return result;
  }

  return outputs.map(node => ({ id: node.id, ...evaluate(node.id) }));
}
