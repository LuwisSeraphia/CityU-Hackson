import test from 'node:test';
import assert from 'node:assert/strict';
import { ArticleDOMRegistry } from '../src/dom/extract.js';

test('reads a non-Zhihu article and its visible images without collecting navigation', () => {
  const document = {
    title: 'Site title',
    getSelection: () => null,
    defaultView: { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) },
  };
  const element = (tagName, innerText, excluded = false) => ({
    tagName, innerText, ownerDocument: document, isConnected: true, nodeType: 1,
    getClientRects: () => [1], querySelector: () => null, querySelectorAll: () => [],
    closest: selector => excluded && selector.startsWith('nav') ? {} : null,
  });
  const paragraph = element('P', 'Article body');
  const navigation = element('P', 'Navigation text', true);
  const image = { ...element('IMG', ''), currentSrc: 'https://example.com/figure.jpg', alt: 'A figure' };
  const article = {
    ...element('ARTICLE', ''),
    querySelectorAll: selector => selector === 'img' ? [image] :
      selector === 'h1' ? [element('H1', 'Headline')] :
      selector.startsWith('h1,') ? [paragraph, navigation] : [],
  };
  document.querySelectorAll = selector => selector === 'article' ? [article] : [];
  const result = new ArticleDOMRegistry().extract(document, 'https://example.com/news#section');
  assert.equal(result.status, 'ready');
  assert.equal(result.article.key, 'https://example.com/news');
  assert.equal(result.article.title, 'Headline');
  assert.deepEqual(result.article.blocks.map(block => block.text), ['Article body']);
  assert.equal(result.article.images[0].url, image.currentSrc);
});
