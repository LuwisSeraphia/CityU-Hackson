export function createPagePicker(document, registry) {
  const selected = new Set();
  let articleKey, active = false, hovered = null, notice = null;

  function hover(node) {
    if (node === hovered) return;
    hovered?.classList.remove('hackson-pick-hover');
    hovered = node;
    hovered?.classList.add('hackson-pick-hover');
  }
  function stop() {
    active = false;
    hover(null);
    notice?.remove();
    notice = null;
    for (const node of selected) node.classList.remove('hackson-pick-selected');
  }
  function sync(article) {
    if (article?.key !== articleKey) {
      stop();
      selected.clear();
      articleKey = article?.key;
    }
    for (const node of selected) if (!node.isConnected) selected.delete(node);
  }
  function target(event) {
    for (let node = event.target; node && node !== document.body; node = node.parentElement) {
      for (const candidate of registry.nodes.values()) if (candidate === node) return node;
    }
    return null;
  }
  document.addEventListener('pointermove', event => { if (active) hover(target(event)); }, true);
  document.addEventListener('click', event => {
    if (!active) return;
    const node = target(event);
    if (!node) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (selected.has(node)) selected.delete(node);
    else selected.add(node);
    node.classList.toggle('hackson-pick-selected', selected.has(node));
  }, true);
  document.addEventListener('keydown', event => {
    if (!active || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
  }, true);

  return {
    sync,
    start() {
      stop();
      selected.clear();
      active = true;
      notice = document.createElement('div');
      notice.className = 'hackson-pick-notice';
      notice.setAttribute('role', 'status');
      notice.textContent = '点击正文段落或图片以选中，再点取消。选好后打开 Hackson 扩展导入，或按 Esc 退出选取。';
      document.body.append(notice);
    },
    finish(article) {
      sync(article);
      stop();
      if (!article || !selected.size) return null;
      const has = item => selected.has(registry.getElement(item.id));
      return {
        text: article.blocks.filter(block => block.kind !== 'figure' && has(block)).map(block => block.text).join('\n\n'),
        imageIds: article.images.filter(has).map(image => image.id),
      };
    },
  };
}
