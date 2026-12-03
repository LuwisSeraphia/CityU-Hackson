export const graphPageSize = 24;

export function graphTagKey(value) {
  return value.normalize('NFKC').trim().toLowerCase();
}

function labels(tags) {
  const result = new Map();
  for (const tag of tags.slice(0, 8)) {
    const label = tag.trim().slice(0, 24);
    const key = graphTagKey(label);
    if (key && key !== '示例' && !result.has(key)) result.set(key, label);
  }
  return result;
}

export function graphRequest(page, matches) {
  const counts = new Map();
  for (const doc of matches) {
    for (const key of labels(doc.tags).keys()) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return {
    documents: page.map(({ id, title, category, tags }) => ({
      id, title: title.slice(0, 120), category: category.slice(0, 120), tags: [...labels(tags).values()],
    })),
    shared_tags: [...new Set(page.flatMap(doc => [...labels(doc.tags).keys()]))]
      .filter(key => counts.get(key) > 1 && key.length <= 96),
  };
}

export function localKnowledgeGraph({ documents, shared_tags }, categories = new Map()) {
  const nodes = new Map(Array.from(categories, ([category, label]) => {
    const id = 'category:' + category;
    return [id, { id, type: 'category', label, category }];
  }));
  const edges = [];
  const tagged = new Map();
  const shared = new Set(shared_tags);
  for (const doc of documents) {
    const category = doc.category.trim() || '待整理';
    const group = 'category:' + category;
    const id = 'document:' + doc.id;
    nodes.set(group, { id: group, type: 'category', label: categories.get(category) ?? category, category });
    nodes.set(id, { id, type: 'document', label: doc.title, category, documentId: doc.id });
    edges.push({ from: group, to: id, type: 'category' });
    for (const [key, label] of labels(doc.tags)) {
      if (!tagged.has(key)) tagged.set(key, { label, sources: [] });
      tagged.get(key).sources.push(id);
    }
  }
  const candidates = [...tagged].filter(([key, { sources }]) => sources.length > 1 || shared.has(key));
  candidates.sort((a, b) => b[1].sources.length - a[1].sources.length);
  for (const [key, { label, sources }] of candidates.slice(0, 12)) {
    const id = 'tag:' + key;
    nodes.set(id, { id, type: 'tag', label });
    for (const source of sources) edges.push({ from: id, to: source, type: 'tag' });
  }
  return { nodes: [...nodes.values()], edges };
}

export async function requestKnowledge(path, body, signal) {
  const response = await fetch('/api/knowledge/' + path, {
    method: 'POST', body: JSON.stringify(body), signal,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || '知识服务暂时无法连接');
  return data;
}

export function graphPair(a, b) {
  return JSON.stringify([a, b].sort());
}

export function editedGraphEdges(nodes, edges, overrides) {
  const ids = new Set(nodes.map(node => node.id));
  const result = new Map(edges.map(edge => [graphPair(edge.from, edge.to), edge]));
  for (const [key, linked] of overrides) {
    const [from, to] = JSON.parse(key);
    if (!ids.has(from) || !ids.has(to)) continue;
    if (!linked) result.delete(key);
    else if (!result.has(key)) result.set(key, { from, to, type: 'manual' });
  }
  return [...result.values()];
}
