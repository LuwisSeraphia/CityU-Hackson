import test from 'node:test';
import assert from 'node:assert/strict';
import { browserImportCommand } from '../src/state/browserImportCommand.js';

test('explicit Chrome commands can import or expand the selected article', () => {
  assert.deepEqual(browserImportCommand('读取当前文章并导入写作台'), { expand: false });
  assert.deepEqual(browserImportCommand('展开当前文章并导入写作台'), { expand: true });
  assert.deepEqual(browserImportCommand('读取当前文章的正文和配图，导入写作台。'), { expand: false });
});
test('ordinary conversation never triggers Chrome connection', () => {
  assert.equal(browserImportCommand('为什么读取当前文章失败？'), null);
  assert.equal(browserImportCommand('请总结这段新闻'), null);
});
