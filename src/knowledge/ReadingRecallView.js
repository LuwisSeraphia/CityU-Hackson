export function readCharactersAtCheckpoint(paragraph, checkpoint) {
  const length = (checkpoint.readEnd ?? checkpoint.offset) - paragraph.offset;
  if (!Number.isInteger(length) || length <= 0 || length > paragraph.text.length) return 0;
  const text = paragraph.text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');
  return [...text].length;
}
