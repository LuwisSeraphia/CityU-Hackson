import test from 'node:test';
import assert from 'node:assert/strict';
import { articleKey, blockId, normalizeText, isAllowedPage } from '../src/dom/identity.js';

test('scope accepts HTTPS main-site pages and column articles; article identity ignores tracking', () => {
  assert.equal(articleKey('https://www.zhihu.com/question/123/answer/456?utm_source=x#reply'), 'https://www.zhihu.com/question/123/answer/456');
  assert.equal(articleKey('https://www.zhihu.com/p/123/'), 'https://www.zhihu.com/p/123');
  assert.equal(articleKey('https://www.zhihu.com/answer/456?utm_source=x'), 'https://www.zhihu.com/answer/456');
  assert.equal(articleKey('https://zhuanlan.zhihu.com/p/123?utm_source=x'), 'https://zhuanlan.zhihu.com/p/123');
  for (const value of ['https://www.zhihu.com/', 'https://www.zhihu.com/question/123', 'https://www.zhihu.com/search?q=test', 'https://www.zhihu.com/people/me']) assert.equal(articleKey(value), null);
  for (const value of ['http://www.zhihu.com/p/1', 'https://www.zhihu.com.evil.example/p/1', 'https://zhuanlan.zhihu.com/other/1', 'https://www.zhihu.com:8443/p/1', 'https://user:secret@www.zhihu.com/p/1', 'javascript:alert(1)', 'not a URL']) {
    assert.equal(isAllowedPage(value), false); assert.equal(articleKey(value), null);
  }
});
test('paragraph IDs are reproducible across layout changes and distinct across content, copies and articles', () => {
  const key = 'https://www.zhihu.com/p/1';
  assert.equal(normalizeText('  示例\n 正文  '), '示例 正文');
  assert.equal(blockId(key, 'paragraph', ' 示例\n正文 '), blockId(key, 'paragraph', '示例 正文'));
  assert.notEqual(blockId(key, 'paragraph', '正文'), blockId(key, 'heading', '正文'));
  assert.notEqual(blockId(key, 'paragraph', '正文', 0), blockId(key, 'paragraph', '正文', 1));
  assert.notEqual(blockId(key, 'paragraph', '正文'), blockId(key, 'paragraph', '修改后的正文'));
  assert.notEqual(blockId(key, 'paragraph', '正文'), blockId('https://www.zhihu.com/p/2', 'paragraph', '正文'));
});
