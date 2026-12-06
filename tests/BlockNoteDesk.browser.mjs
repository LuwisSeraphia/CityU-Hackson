import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const mcpRequire = createRequire(require.resolve('@playwright/mcp/package.json'));
const { chromium } = mcpRequire('playwright');

const browser = await chromium.launch({ channel: 'chromium' });
const errors = [];
const failedModules = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(18000);
page.on('pageerror', error => errors.push(error.message));
page.on('requestfailed', request => {
  if (request.resourceType() === 'script') failedModules.push(request.url() + ': ' + request.failure()?.errorText);
});
const lines = [
  '第一段包含稳定的阅读重点和术语，用来测试段落在编辑后仍可找到。',
  ...Array.from({ length: 32 }, (_, i) => '用来测试阅读位置恢复的段落 ' + (i + 1) + '，保存时应保持原区块的唯一编号。'),
];
const title = 'BlockNote 测试文章';
const second = '第二篇独立资料';
const aiText = '这是来自测试模型的预览，确认后才会写入正文。';
const app = process.env.HACKSON_TEST_URL || 'http://127.0.0.1:5173/';
await page.route('https://fixture.example/**', route => route.fulfill({
  contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><rect width="60" height="30" fill="teal"/></svg>',
}));
await page.route('**/api/knowledge/writing-assistant', route => route.fulfill({ json: { text: aiText } }));
await page.addInitScript(({ lines, title, second }) => {
  if (localStorage.getItem('blocknote-e2e-seeded')) return;
  const item = (id, title, text) => ({ id, title, text, sourceUrl: 'https://fixture.example/' + id,
    category: '待整理', tags: [], kind: 'web', documentType: 'web', createdAt: Date.now(), updatedAt: Date.now() });
  localStorage.setItem('office-knowledge-v1', JSON.stringify([
    { ...item('first-e2e', title, lines.join('\n\n')), images: [{ url: 'https://fixture.example/image.svg', alt: '配图' }] },
    item('second-e2e', second, '第二篇资料的初始原文。'),
  ]));
  localStorage.setItem('hackson.block-documents.v1:second-e2e', JSON.stringify({
    version: 1, revision: 2, stamp: 'previous-editor-stamp',
    original: { id: 'second-e2e', title: second, text: '第二篇资料的初始原文。' },
    blocks: [{ id: 'previous-editor-id', type: 'paragraph', props: {}, children: [],
      content: [{ type: 'text', text: '这是另一篇文章的独立正文。', styles: {} }] }],
  }));
  localStorage.setItem('office-writing-desk-v1', JSON.stringify({ readingId: 'first-e2e', closed: [] }));
  localStorage.setItem('hackson.reading-highlights.v1:first-e2e', JSON.stringify({
    entries: [{ key: 'legacy-highlight', title: '既有重点', quote: lines[0], location: '第 1 段', savedAt: Date.now() }],
    hidden: [],
  }));
  localStorage.setItem('blocknote-e2e-seeded', 'yes');
}, { lines, title, second });
const editable = page.locator('.hackson-bn-content .bn-editor');
const block = text => editable.locator('[data-node-type="blockContainer"]').filter({ hasText: text }).first();
const openDesk = () => page.locator('[data-nav="desk"]').click();
const mode = label => page.getByRole('group', { name: '正文模式' }).getByRole('button', { name: label, exact: true });
const turn = async label => {
  await mode(label).click();
  assert.equal(await mode(label).getAttribute('aria-pressed'), 'true');
};
const scrollPosition = () => page.evaluate(() => document.querySelector('.zhihu-web-content').scrollTop || window.scrollY);
try {
  await page.goto(app, { waitUntil: 'domcontentloaded' });
  await openDesk();
  await editable.waitFor();
  assert.equal(await editable.getAttribute('contenteditable'), 'false');
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: /打开原文/ }).getAttribute('href'), 'https://fixture.example/first-e2e');
  await editable.locator('img').first().evaluate(img => img.decode());
  await page.getByRole('button', { name: '刘看山，打开共享对话' }).waitFor();

  const firstId = await block(lines[0]).getAttribute('data-id');
  await block(lines[0]).evaluate(node => {
    const text = node.querySelector('.bn-inline-content').firstChild;
    const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 6);
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
  });
  await page.getByRole('button', { name: '刘看山，打开共享对话' }).click();
  await page.locator('[data-focus-preview]').filter({ hasText: '选中段落' }).waitFor();
  await page.getByRole('dialog', { name: '写作台看山对话' }).getByRole('button', { name: '关闭对话' }).click();
  await editable.waitFor();

  await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.bn-editor .bn-inline-content')];
    const range = document.createRange();
    range.setStart(nodes[0].firstChild, 0);
    range.setEnd(nodes[1].firstChild, 5);
    const selected = getSelection();
    selected.removeAllRanges();
    selected.addRange(range);
  });
  await page.getByRole('button', { name: '高亮或批注', exact: true }).click();
  await page.getByRole('button', { name: '仅高亮', exact: true }).click();
  const annotations = await page.evaluate(() => JSON.parse(localStorage.getItem('office-reading-annotations-v1:first-e2e')));
  assert.equal(annotations[0].parts.length, 2);
  console.log('旧文章与配图、原文链接、刘看山选字和跨块高亮通过');

  await block(lines[9]).evaluate(node => node.scrollIntoView({ block: 'start' }));
  const before = await scrollPosition();
  await turn('编辑');
  assert.ok(Math.abs(await scrollPosition() - before) <= 50);
  assert.equal(await editable.getAttribute('contenteditable'), 'true');
  assert.equal(await block(lines[0]).getAttribute('data-id'), firstId);

  const first = block(lines[0]).locator('.bn-inline-content').first();
  await first.click();
  await page.keyboard.press('Home');
  await page.keyboard.insertText('已编辑：');
  await page.locator('[data-block-save]').filter({ hasText: '已保存' }).waitFor();

  // Verify normal keyboard entry for BlockNote's built-in Markdown input rules.
  // Set the caret explicitly because Control+End is platform-dependent.
  const lastParagraph = block(lines.at(-1)).locator('.bn-inline-content');
  await lastParagraph.click();
  await lastParagraph.evaluate(node => getSelection().collapse(node, node.childNodes.length));
  await page.keyboard.press('Enter');
  await page.keyboard.type('# ');
  await page.keyboard.insertText('快捷标题');
  await editable.getByRole('heading', { name: '快捷标题' }).waitFor();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await page.keyboard.insertText('表格');
  await page.locator('.bn-suggestion-menu').getByText('表格', { exact: true }).waitFor();
  await page.keyboard.press('Enter');
  await editable.locator('table').waitFor();

  const upload = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '导入 Markdown', exact: true }).click();
  await (await upload).setFiles({ name: 'sample.md', mimeType: 'text/markdown', buffer: Buffer.from('# 导入标题\n\n- 列表项\n\n**加粗测试**\n') });
  await editable.getByRole('heading', { name: '导入标题' }).waitFor();
  await editable.locator('strong').filter({ hasText: '加粗测试' }).waitFor();
  await editable.getByText('列表项', { exact: true }).waitFor();
  await page.locator('[data-block-save]').filter({ hasText: '已保存' }).waitFor();

  await first.click();
  await page.getByRole('button', { name: '刘看山写作助手', exact: true }).click();
  const assistant = page.getByRole('dialog').filter({ hasText: '刘看山 · 写作助手' });
  await assistant.locator('select').selectOption('supplement');
  await assistant.getByRole('button', { name: '生成预览' }).click();
  await assistant.locator('textarea').waitFor();
  assert.equal(await editable.getByText(aiText).count(), 0);
  await assistant.getByRole('button', { name: '确认插入' }).click();
  await editable.getByText(aiText, { exact: true }).waitFor();
  console.log('原生编辑、Markdown 标题与导入、AI 预览确认通过');

  const rail = page.locator('.bn-side-menu');
  await block(lines[5]).hover();
  await rail.locator('[draggable=true]').dispatchEvent('click');
  await page.locator('.bn-menu-dropdown').getByText(/删除|移除/).first().click();
  await block(lines[5]).waitFor({ state: 'detached' });
  await first.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await first.hover();
  const orderBeforeDrag = await editable.locator('[data-node-type="blockContainer"]').evaluateAll(nodes => nodes.map(node => node.dataset.id));
  const handle = await rail.locator('[draggable=true]').boundingBox();
  const destination = await block(lines[2]).boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(destination.x + 20, destination.y + destination.height - 3, { steps: 10 });
  // Allow Chromium to dispatch dragover at the destination before dropping.
  await page.mouse.move(destination.x + 22, destination.y + destination.height - 2);
  await page.mouse.up();
  await page.waitForFunction(({ firstId, index }) => Array.from(document.querySelectorAll('.bn-editor [data-node-type="blockContainer"]')).findIndex(node => node.dataset.id === firstId) !== index,
    { firstId, index: orderBeforeDrag.indexOf(firstId) });
  assert.equal(await block(lines[0]).getAttribute('data-id'), firstId);
  await turn('阅读');
  assert.equal(await editable.getAttribute('contenteditable'), 'false');
  assert.equal(await page.locator('[data-reading-resume-panel], .reading-highlights, [data-block-outline]').count(), 0);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hackson.reading-highlights.v1:first-e2e')).entries[0].title), '既有重点');
  await block(lines[15]).evaluate(node => node.scrollIntoView({ block: 'start' }));
  await page.waitForFunction(() => {
    const state = JSON.parse(localStorage.getItem('office-reading-memory-v1:first-e2e') || 'null');
    return state?.blockId && state.progress > 0.2;
  });
  const checkpoint = await page.evaluate(() => JSON.parse(localStorage.getItem('office-reading-memory-v1:first-e2e')));
  assert.ok(checkpoint.blockId);

  await page.getByRole('tab', { name: second, exact: true }).click();
  await editable.getByText('这是另一篇文章的独立正文。', { exact: true }).waitFor();
  await editable.locator('.bn-block[data-id="previous-editor-id"]').waitFor();
  assert.equal(await editable.getByText(aiText).count(), 0);
  await page.getByRole('tab', { name: title, exact: true }).click();
  await editable.getByText(aiText, { exact: true }).waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openDesk();
  await editable.getByText(aiText, { exact: true }).waitFor();
  assert.equal(await editable.getAttribute('contenteditable'), 'false');
  assert.equal(await block(lines[0]).getAttribute('data-id'), firstId);
  await page.waitForFunction(({ id }) => {
    const item = document.querySelector('.bn-block[data-id="' + CSS.escape(id) + '"]');
    return item && item.getBoundingClientRect().top >= -350 && item.getBoundingClientRect().top < innerHeight;
  }, { id: checkpoint.blockId });
  assert.deepEqual(errors, []);
  console.log('区块调整、精简阅读栏、阅读位置、切换资料与刷新持久化通过，页面无未捕获异常');
} catch (error) {
  console.error('页面异常：', errors);
  console.error('写作台状态：', await page.locator('#toast').textContent().catch(() => ''));
  console.error('正文编辑器数量：', await editable.count());
  console.error('当前导航：', await page.locator('[data-nav][aria-current="page"]').getAttribute('data-nav').catch(() => null));
  console.error('正文加载状态：', await page.locator('[data-block-save]').textContent({ timeout: 500 }).catch(() => null));
  console.error('失败的脚本请求：', failedModules);
  throw error;
} finally {
  await browser.close();
}
