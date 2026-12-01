function element(tag, value, parent) {
  const node = document.createElement(tag);
  node.textContent = value;
  parent.append(node);
  return node;
}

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

export function showSectionChoices(container, structure, select, showSummaries, blocks) {
  for (const section of structure.sections) {
    const item = element('section', '', container);
    item.className = 'reading-structure-section';
    const button = element('button', section.title, item);
    button.type = 'button';
    button.className = 'knowledge-secondary reading-section-choice';
    button.dataset.section = section.id;
    button.onclick = () => select(section.id);
    element('p', `${sectionRange(section, blocks)} · ${section.ideas.join('；')}`, item);
    if (showSummaries) element('p', section.summary, item);
  }
}

export function showFullReview(container, structure, blocks) {
  element('h4', '全文主旨', container);
  element('p', structure.theme, container);
  for (const section of structure.sections) {
    const item = element('section', '', container);
    item.className = 'reading-structure-section';
    element('h4', `${section.title} · ${sectionRange(section, blocks)}`, item);
    element('p', section.summary, item);
    const ideas = element('ul', '', item);
    for (const idea of section.ideas) element('li', idea, ideas);
    if (section.concepts.length) element('p', `重要概念：${section.concepts.join('、')}`, item);
  }
}

export function sectionAtParagraph(sections, index) {
  return sections.find(section => section.start <= index && index <= section.end);
}
