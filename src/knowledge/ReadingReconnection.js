export function buildReconnectionExcerpt(text, checkpoint, version) {
  if (!checkpoint || checkpoint.version !== version) return '';
  const end = checkpoint.readEnd ?? checkpoint.offset;
  if (!Number.isInteger(end) || end < 0 || end > text.length) return '';
  let start = Math.max(0, end - 4000);
  if (/[\uDC00-\uDFFF]/.test(text.charAt(start))) start++;
  return text.slice(start, end).trim();
}
