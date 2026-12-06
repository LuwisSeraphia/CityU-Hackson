import { articleKey, blockId, normalizeText, webPageKey, isAllowedPage } from './identity.js';

export function isVisible(element) {
  if (!element?.isConnected || element.closest('[hidden], [aria-hidden="true"], script, style, noscript, template')) return false;
  const win = element.ownerDocument.defaultView;
  for (let node = element; node?.nodeType === 1; node = node.parentElement) {
    const style = win.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  return element.getClientRects().length > 0;
}
const textOf = element => normalizeText(element?.innerText ?? '');
const firstVisible = (root, selectors) => [...root.querySelectorAll(selectors)].find(isVisible);

/** References stay in the content script; only serializable data crosses extension messaging. */
export class ArticleDOMRegistry {
  constructor() { this.nodes = new Map(); this.current = null; }
  getElement(id) { const node = this.nodes.get(id); return node?.isConnected ? node : null; }
  clear() { this.nodes.clear(); this.current = null; }
  extract(document, href) {
    const isZhihu = isAllowedPage(href);
    const key = isZhihu ? articleKey(href) : webPageKey(href);
    this.clear();
    if (!key) return this.result('unsupported', '请打开普通网页，或一篇知乎专栏文章或独立回答。');
    // Never dismiss login/verification, fetch hidden APIs, or expand restricted content.
    const gate = isZhihu && firstVisible(document, '.SignFlow, .SignFlowModal, .Captcha, #captcha');
    if (gate) return this.result('restricted', '页面正在要求登录或验证，请先在知乎正常完成访问。');
    const isAnswer = new URL(key).pathname.includes('/answer/');
    const root = isZhihu
      ? document.querySelector(isAnswer ? '.QuestionAnswer-content .AnswerItem, .AnswerItem' : 'article.Post-Main, .Post-Main')
      : firstVisible(document, '[itemprop="articleBody"]') ||
        firstVisible(document, 'article') || firstVisible(document, 'main, [role="main"]') || document.body;
    const body = isZhihu
      ? root && firstVisible(root, '.RichContent-inner .RichText, .Post-RichText, [itemprop="articleBody"], .RichText.ztext')
      : root;
    if (!body) return this.result('waiting', '尚未找到可见正文；等待页面载入，或检查知乎是否更改了页面结构。');
    const titleElement = isZhihu
      ? firstVisible(document, isAnswer ? '.QuestionHeader-title' : '.Post-Title, h1')
      : firstVisible(root, 'h1') || firstVisible(document, 'h1');
    const authorElement = firstVisible(root, isZhihu
      ? '.AuthorInfo-name, .AuthorInfo-content .UserLink-link, .Post-Author .UserLink-link'
      : '[rel="author"], [itemprop="author"]');
    const skip = node => !isZhihu && Boolean(node.closest('nav, aside, footer, form, [role="navigation"]'));
    const seen = new Map(), blocks = [];
    for (const node of body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,figure')) {
      if (!isVisible(node) || skip(node)) continue;
      // Keep leaf text blocks only; containers must not duplicate their nested paragraphs.
      if (node.tagName !== 'FIGURE' && node.querySelector('p,li,blockquote,figure')) continue;
      if (node.tagName !== 'FIGURE' && node.closest('figure')) continue;
      const kind = /^H[1-6]$/.test(node.tagName) ? 'heading' : node.tagName === 'FIGURE' ? 'figure' : 'paragraph';
      const text = textOf(node); if (!text && kind !== 'figure') continue;
      const signature = `${kind}\u0000${text}`, occurrence = seen.get(signature) || 0;
      seen.set(signature, occurrence + 1);
      const id = blockId(key, kind, text, occurrence);
      this.nodes.set(id, node);
      blocks.push({ id, kind, text, ...(kind === 'heading' ? { level: Number(node.tagName[1]) } : {}) });
    }
    const selection = document.getSelection();
    const selectedText = selection?.rangeCount && body.contains(selection.anchorNode) && body.contains(selection.focusNode) && !skip(selection.anchorNode.parentElement) && !skip(selection.focusNode.parentElement) ? selection.toString().trim() : "";
    const images = [...body.querySelectorAll('img')].filter(image => isVisible(image) && !skip(image)).map((image, index) => {
      const id = `image-${index}`;
      this.nodes.set(id, image);
      return { id, url: image.currentSrc || image.src, alt: normalizeText(image.alt),
        caption: textOf(image.closest('figure')?.querySelector('figcaption')) };
    });
    const article = { key, title: textOf(titleElement) || (!isZhihu ? normalizeText(document.title) : ''), author: textOf(authorElement), blocks, images };
    const missing = [!article.title && '标题', isZhihu && !article.author && '作者', !blocks.length && '正文段落'].filter(Boolean);
    this.current = article;
    return { status: missing.length ? 'partial' : 'ready', message: missing.length ? `未找到${missing.join('、')}；不猜测缺失内容。` : '已从当前页面 DOM 读取文章，未访问远程接口。', article, selectedText };
  }
  result(status, message) { return { status, message, article: null }; }
}
