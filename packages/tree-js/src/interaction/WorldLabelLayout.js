/** Screen-space labels stay readable as perspective packs distant desks together. */
export function layoutWorldLabels(entries, viewportWidth, viewportHeight) {
  const placed = [], padding = 8, gap = 5;
  const candidates = [[0, 0], [-45, -12], [45, -12], [0, -35], [-65, -38], [65, -38], [0, -70], [0, 35], [0, 70], [-110, 0], [110, 0], [0, -105]];
  const clamp = (v, low, high) => Math.max(low, Math.min(Math.max(low, high), v));
  for (const entry of entries) {
    const width = Math.min(entry.width, Math.max(0, viewportWidth - padding * 2));
    const height = entry.height;
    let result;
    for (const [dx, dy] of candidates) {
      const x = clamp(entry.x + dx, padding + width / 2, viewportWidth - padding - width / 2);
      const y = clamp(entry.y + dy, padding + height, viewportHeight - padding);
      const rect = { left: x - width / 2, right: x + width / 2, top: y - height, bottom: y };
      const overlaps = placed.some(p => rect.left < p.rect.right + gap && rect.right > p.rect.left - gap && rect.top < p.rect.bottom + gap && rect.bottom > p.rect.top - gap);
      result = { ...entry, x, y, rect };
      if (!overlaps) break;
    }
    placed.push(result);
  }
  return placed;
}
