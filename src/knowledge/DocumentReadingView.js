function create(tag, text, parent) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

function renderBlock(block, parent) {
  if (block.type === 'table' && Array.isArray(block.rows)) {
    const wrapper = create('div', '', parent);
    wrapper.className = 'document-table';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', '文档表格');
    const table = create('table', '', wrapper);
    const rows = create('tbody', '', table);
    for (const cells of block.rows) {
      const row = create('tr', '', rows);
      for (const cell of cells) create('td', cell, row);
    }
    return wrapper;
  }
  if (block.type === 'heading') return create(`h${Math.min(6, 1 + (block.level || 1))}`, block.text, parent);
  const paragraph = create('p', block.text, parent);
  if (block.type === 'bullet') {
    paragraph.className = 'document-bullet';
    paragraph.style.setProperty('--bullet-level', Math.min(4, Math.max(0, block.level || 0)));
  }
  return paragraph;
}

export function renderDocumentReading(body, doc, blocks) {
  body.replaceChildren();
  if (!Array.isArray(doc.structuredBlocks)) {
    return blocks.map(block => {
      const node = create('p', block.text, body);
      node.dataset.blockId = block.id;
      return node;
    });
  }
  body.classList.add('structured-document');
  const nodes = [];
  const locations = [];
  let group = body;
  for (const block of doc.structuredBlocks) {
    let node;
    if (block.type === 'page' || block.type === 'slide') {
      group = create('section', '', body);
      const label = block.type === 'page' ? `第 ${block.page} 页` : `第 ${block.slide} 张幻灯片`;
      group.className = 'document-reading-unit';
      group.setAttribute('aria-label', label);
      locations.push({ label, group });
      create('span', label, group).className = 'document-reading-location';
      if (block.text) node = create('h2', block.text, group);
    } else if (block.text) node = renderBlock(block, group);
    if (node) {
      node.dataset.blockId = block.id;
      nodes.push(node);
    }
  }
  for (const { group: section } of locations) {
    if (!section.querySelector('[data-block-id]')) create('p', '此处没有可提取的文字。', section);
  }
  if (locations.length) {
    const nav = document.createElement('label');
    nav.className = 'document-reading-nav';
    nav.append(doc.documentType === 'pdf' ? '跳到页码' : '跳到幻灯片');
    const select = create('select', '', nav);
    select.append(new Option('选择位置', ''));
    locations.forEach(({ label }, index) => select.append(new Option(label, String(index))));
    select.onchange = () => {
      if (select.value !== '') locations[Number(select.value)].group.scrollIntoView({ block: 'start' });
      select.value = '';
    };
    body.before(nav);
  }
  return nodes;
}
