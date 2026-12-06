export function readingParagraphs(text) {
  return Array.from(text.matchAll(/\S[\s\S]*?(?=\r?\n[^\S\r\n]*\r?\n|$)/g), match => ({
    text: match[0],
    offset: match.index,
  }));
}

export function documentReadingBlocks(doc) {
  if (!Array.isArray(doc.structuredBlocks)) {
    const occurrences = new Map();
    const blocks = [];
    for (const match of doc.text.matchAll(/[^\r\n]+/g)) {
      const line = match[0].trimStart();
      const text = line.trimEnd();
      if (!text) continue;
      const hash = fingerprint(text);
      const occurrence = (occurrences.get(hash) ?? 0) + 1;
      occurrences.set(hash, occurrence);
      blocks.push({ id: `paragraph-${hash}-${occurrence}`, text, offset: match.index + match[0].length - line.length });
    }
    return blocks;
  }
  const headings = [];
  let sectionId;
  let offset = 0;
  let blockNumber = 0;
  let location;
  const blocks = [];
  for (const block of doc.structuredBlocks) {
    const currentLocation = block.page ?? block.slide;
    if (currentLocation !== location) blockNumber = 0;
    location = currentLocation;
    if (block.type === 'heading') {
      const level = Math.max(1, Math.min(9, block.level || 1));
      headings.length = level - 1;
      headings.push(block.text);
      sectionId = block.id;
    }
    if (!block.text) continue;
    blocks.push({ ...block, offset, sectionId, heading: headings.filter(Boolean).join(' › '), blockNumber: ++blockNumber });
    offset += block.text.length + 2;
  }
  return blocks;
}

export function structureLocations(doc, blocks) {
  if (!doc.structuredBlocks) return {};
  return {
    documentType: doc.documentType,
    locations: blocks.map(block => ({
      id: block.id,
      ...(block.page || block.slide ? { unit: block.page || block.slide } : {}),
      ...(block.type === 'heading' ? { headingLevel: block.level || 1 } : {}),
    })),
  };
}

export function readingPositionLabel(block, index) {
  if (block?.page) return `第 ${block.page} 页 · 文本块 ${block.blockNumber}`;
  if (block?.slide) return `第 ${block.slide} 张幻灯片`;
  if (block?.heading) return block.type === 'heading' ? block.heading : `${block.heading} · 第 ${index + 1} 块`;
  return `第 ${index + 1} 段`;
}

export function fingerprint(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `${text.length}:${hash >>> 0}`;
}

export function restoreAnchor(paragraphs, checkpoint, version, length) {
  if (!paragraphs.length || !checkpoint) return null;
  const stable = checkpoint.blockId ? paragraphs.findIndex(p => p.id === checkpoint.blockId) : -1;
  if (stable >= 0) return { index: stable, fraction: checkpoint.fraction, approximate: false };
  const sameVersion = checkpoint.version === version;
  if (sameVersion) {
    let index = paragraphs.findIndex(p => p.offset === checkpoint.offset);
    if (index !== -1) return { index, fraction: checkpoint.fraction, approximate: false };
    // Prior releases saved offsets inside blocks that were rendered as plain paragraphs.
    index = paragraphs.findIndex(p => p.id && p.offset < checkpoint.offset &&
      checkpoint.offset < p.offset + p.text.length);
    if (index !== -1) {
      const block = paragraphs[index];
      return { index, fraction: (checkpoint.offset - block.offset) / block.text.length, approximate: true };
    }
  }
  const matches = paragraphs.flatMap((p, i) => p.text.startsWith(checkpoint.quote) ? [i] : []);
  if (matches.length === 1) return { index: matches[0], fraction: checkpoint.fraction, approximate: true };
  const offset = length * checkpoint.progress;
  const candidates = matches.length ? matches : paragraphs.map((_, i) => i);
  const index = candidates.reduce((nearest, i) =>
    Math.abs(paragraphs[i].offset - offset) < Math.abs(paragraphs[nearest].offset - offset) ? i : nearest);
  return { index, fraction: 0, approximate: true };
}
