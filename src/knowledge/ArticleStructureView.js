export function sectionRange(section, blocks) {
  const first = blocks?.[section.start];
  const last = blocks?.[section.end];
  const unitRange = (start, end) => start === end ? String(start) : `${start}–${end}`;
  if (first?.page && last?.page) return `第 ${unitRange(first.page, last.page)} 页`;
  if (first?.slide && last?.slide) return `第 ${unitRange(first.slide, last.slide)} 张幻灯片`;
  if (first?.id && last?.id) {
    const range = `第 ${unitRange(section.start + 1, section.end + 1)} 块`;
    return first.heading && first.heading === last.heading ? `${first.heading} · ${range}` : range;
  }
  return `第 ${unitRange(section.start + 1, section.end + 1)} 段`;
}

export function sectionAtParagraph(sections, index) {
  return sections.find(section => section.start <= index && index <= section.end);
}
