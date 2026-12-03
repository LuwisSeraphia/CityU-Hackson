/** Deterministic local identifiers, not cryptographic hashes or user identifiers. */
export function hashText(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(36);
}
export const normalizeText = text => String(text ?? '').replace(/\s+/g, ' ').trim();
export function isAllowedPage(value) {
  try {
    const url = new URL(value);
    const supported = url.hostname === 'www.zhihu.com' ||
      (url.hostname === 'zhuanlan.zhihu.com' && /^\/p\/\d+\/?$/.test(url.pathname));
    return supported && url.protocol === 'https:' && !url.port && !url.username && !url.password;
  }
  catch { return false; }
}
export function articleKey(value) {
  if (!isAllowedPage(value)) return null;
  const url = new URL(value);
  return /^\/(?:question\/\d+\/)?answer\/\d+\/?$/.test(url.pathname) || /^\/p\/\d+\/?$/.test(url.pathname)
    ? `${url.origin}${url.pathname.replace(/\/$/, '')}` : null;
}
export function blockId(key, kind, text, occurrence = 0) {
  return `p-${hashText(key)}-${hashText(`${kind}\u0000${normalizeText(text)}`)}-${occurrence}`;
}
