export function recallMemoryPassages(blocks, id, map, annotations = [], highlights = []) {
  const current = blocks.findIndex(block => block.id === id);
  if (current < 0) throw new Error('当前段落已删除，请从阅读地图重新选择。');
  const previous = blocks.slice(0, current);
  const bookmarks = new Set(map?.bookmarks.map(item => item.id));
  const notes = new Map();
  for (const entry of annotations) {
    for (const part of entry.parts) notes.set(part.blockId, entry.note);
  }
  const highlightsByBlock = new Map(highlights.map(entry => [entry.blockId, entry.title]));
  const priority = block => bookmarks.has(block.id) ? 3 : notes.has(block.id) ? 2 : highlightsByBlock.has(block.id) ? 1 : 0;
  const selected = new Set(previous.map((_, index) => index).filter(index => priority(previous[index]))
    .sort((a, b) => priority(previous[b]) - priority(previous[a]) || b - a).slice(0, 3));
  const recent = current - 1;
  if (recent >= 0) selected.add(recent);
  const seen = new Set(map?.seen);
  for (let index = recent - 1; index >= 0 && selected.size < 4; index--) {
    if (seen.has(previous[index].id)) selected.add(index);
  }
  selected.add(current);
  return [...selected].sort((a, b) => a - b).map(index => {
    const block = blocks[index];
    const cleanSlice = (value, limit) => value.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
    const text = cleanSlice(block.text, 880);
    const label = index === current ? '当前位置' : priority(block) ? '记忆节点' : '前文';
    return { offset: block.offset, text, quote: cleanSlice(text, 80), quote_offset: 0,
      label: label + ' · 第 ' + (index + 1) + ' 段', summary: cleanSlice(notes.get(block.id) || '', 400) };
  });
}
