() => {
  const root = [
    ...document.querySelectorAll('[itemprop="articleBody"], article, main, [role="main"]'),
    document.body,
  ].filter(Boolean).find(node => node.querySelector('p, h2, pre'));
  if (!root) return null;
  const visible = node => node.getClientRects().length &&
    getComputedStyle(node).visibility === 'visible' &&
    !node.closest('nav, aside, footer, form, [hidden], [aria-hidden="true"]');
  let text = '';
  const images = [];
  const placements = new Set();
  for (const node of root.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre, img')) {
    if (!visible(node) || node.closest('figcaption')) continue;
    if (node.tagName !== 'IMG') {
      if (node.querySelector('p, li, pre')) continue;
      const value = node.innerText.trim();
      if (!value) continue;
      const next = text ? text + '\n\n' + value : value;
      text = next.slice(0, 100000).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
      if (next.length >= 100000) break;
      continue;
    }
    if (images.length >= 30) continue;
    try {
      const url = new URL(node.getAttribute('data-src') || node.currentSrc || node.src, location.href);
      if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048) continue;
      const placement = text.length + ':' + url.href;
      if (placements.has(placement)) continue;
      placements.add(placement);
      images.push({
        url: url.href, alt: node.alt.slice(0, 200), after: text.length,
        caption: (node.closest('figure')?.querySelector('figcaption')?.innerText || '').trim().slice(0, 500),
      });
    } catch { /* Skip invalid image sources. */ }
  }
  return {
    title: (root.querySelector('h1')?.innerText || document.title || location.hostname).trim().slice(0, 120),
    author: (document.querySelector('meta[name="author"]')?.content || '').trim().slice(0, 120),
    text,
    images,
  };
}
