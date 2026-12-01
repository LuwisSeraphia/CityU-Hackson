import { articleKey, blockId, normalizeText } from './identity.js';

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
    const key = articleKey(href); this.clear();
    if (!key) return this.result('unsupported', '请打开知乎独立回答页（/question/…/answer/…）或文章页（/p/…）。');
    // Never dismiss login/verification, fetch hidden APIs, or expand restricted content.
    const gate = firstVisible(document, '.SignFlow, .SignFlowModal, .Captcha, #captcha');
    if (gate) return this.result('restricted', '页面正在要求登录或验证，请先在知乎正常完成访问。');
    const isAnswer = new URL(key).pathname.startsWith('/question/');
    const root = isAnswer
      ? document.querySelector('.QuestionAnswer-content .AnswerItem, .AnswerItem')
      : document.querySelector('article.Post-Main, .Post-Main');
    const body = root && firstVisible(root, '.RichContent-inner .RichText, .Post-RichText, [itemprop="articleBody"], .RichText.ztext');
    if (!body) return this.result('waiting', '尚未找到可见正文；等待页面载入，或检查知乎是否更改了页面结构。');
    const titleElement = firstVisible(document, isAnswer ? '.QuestionHeader-title' : '.Post-Title, h1');
    const authorElement = firstVisible(root, '.AuthorInfo-name, .AuthorInfo-content .UserLink-link, .Post-Author .UserLink-link');
    const seen = new Map(), blocks = [];
    for (const node of body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,figure')) {
      if (!isVisible(node)) continue;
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
    const images = [...body.querySelectorAll('img')].filter(isVisible).map((image, index) => ({
      id: `image-${index}`, alt: normalizeText(image.alt),
      caption: textOf(image.closest('figure')?.querySelector('figcaption')),
    }));
    const article = { key, title: textOf(titleElement), author: textOf(authorElement), blocks, images };
    const missing = [!article.title && '标题', !article.author && '作者', !blocks.length && '正文段落'].filter(Boolean);
    this.current = article;
    return { status: missing.length ? 'partial' : 'ready', message: missing.length ? `未找到${missing.join('、')}；不猜测缺失内容。` : '已从当前页面 DOM 读取文章，未访问远程接口。', article };
  }
  result(status, message) { return { status, message, article: null }; }
}
