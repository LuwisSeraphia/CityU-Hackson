const blockSelector = '[data-block-id],.bn-block[data-id]';

export function readingBlockElement(node) {
  return node?.parentElement?.closest(blockSelector);
}

export function readingBlockId(node) {
  const block = readingBlockElement(node);
  return block?.dataset.blockId ?? block?.dataset.id;
}

export function blockTextNodes(element) {
  if (!element) return [];
  const content = element.querySelector(':scope > .bn-block-content') || element;
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const owner = readingBlockElement(node);
    if (!owner || owner === element) nodes.push(node);
  }
  return nodes;
}

export function rangeInText(nodes, start, end) {
  const range = new Range();
  let offset = 0, started = false;
  for (const node of nodes) {
    const next = offset + node.length;
    if (!started && start < next) {
      range.setStart(node, start - offset);
      started = true;
    }
    if (started && end <= next) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset = next;
  }
  return null;
}

export function selectedBlockPart(blockId, nodes, range) {
  let offset = 0, start, end;
  for (const node of nodes) {
    if (range.intersectsNode(node)) {
      const left = range.startContainer === node ? range.startOffset : 0;
      const right = range.endContainer === node ? range.endOffset : node.length;
      if (right > left) {
        start ??= offset + left;
        end = offset + right;
      }
    }
    offset += node.length;
  }
  if (end > start) {
    return { blockId, start, end, quote: nodes.map(node => node.data).join('').slice(start, end) };
  }
  return null;
}

export function restoreBlockPart(nodes, part) {
  const text = nodes.map(node => node.data).join('');
  let start = part.start;
  if (text.slice(start, part.end) !== part.quote) {
    start = text.indexOf(part.quote);
    if (start < 0 || text.indexOf(part.quote, start + 1) >= 0) return null;
  }
  return rangeInText(nodes, start, start + part.quote.length);
}
