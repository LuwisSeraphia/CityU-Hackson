import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = createRequire(require.resolve('@playwright/mcp/package.json'))('playwright');

const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  const failedScripts = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.request().resourceType() === 'script' && !response.ok()) failedScripts.push([response.status(), response.url()]);
  });
  await page.route('https://fixture.example/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('.svg')) return route.fulfill({ contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"/>' });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<article><p>开头段落</p><figure><img src="/one.svg" alt="第一张图"><figcaption>示例说明</figcaption></figure><p>中间段落</p><img src="/two.svg" alt="第二张图"><p>结束段落</p></article>' });
  });
  const url = 'https://fixture.example/story';
  await page.goto(url);
  await page.getByText("开头段落", { exact: true }).waitFor({ timeout: 5000 });
  const extract = readFileSync(new URL('../apps/api/app/infrastructure/browser_article.js', import.meta.url), 'utf8');
  const clip = { key: url, ...await page.evaluate('(' + extract + ')()') };
  clip.title = '顺序测试文章';
  assert.deepEqual(clip.images.map(({ after }) => clip.text.slice(0, after)), ['开头段落', '开头段落\n\n中间段落']);
  assert.equal(clip.images[0].caption, '示例说明');

  let imports = 0;
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/health/ready')) return route.fulfill({ json: {
      mode: 'cloud', database: true, model_configured: true, api_token_configured: true, worker: true,
    } });
    if (path.endsWith('/workspace')) return route.fulfill({ json: { conversations: [] } });
    return route.fallback();
  });
  await page.exposeFunction('captureFixture', expand => {
    assert.equal(expand, false);
    imports++;
    return clip;
  });
  await page.addInitScript(() => {
    window.chrome ??= {};
    window.chrome.runtime = {
      async sendMessage(id, message, reply) {
        if (message.type === 'HACKSON_READING_PING') return reply({ ok: true });
        if (message.type === 'HACKSON_READING_CAPTURE') {
          return reply({ ok: true, clip: await window.captureFixture(message.expand) });
        }
        reply({ ok: false });
      },
    };
  });
  const app = process.env.HACKSON_TEST_URL || 'http://127.0.0.1:5173/';
  await page.addInitScript(() => {
    if (localStorage.getItem('category-fixture')) return;
    localStorage.setItem('category-fixture', '1');
    localStorage.setItem('office-knowledge-categories-v1', JSON.stringify(['文章翻译', '待整理']));
    localStorage.setItem('hackson.block-documents.v1:legacy-translation', JSON.stringify({
      version: 1, revision: 1, stamp: 'fixture-book',
      blocks: [
        { id: 'book-heading', type: 'heading', props: { level: 2 }, content: '保留的标题' },
        { id: 'book-link', type: 'paragraph', content: [{
          type: 'link', href: 'https://fixture.example/story', content: [{ type: 'text', text: '保留的链接', styles: {} }],
        }] },
        { id: 'book-table', type: 'table', content: {
          type: 'tableContent', rows: [{ cells: [['测试列'], ['测试值']] }],
        } },
      ],
    }));
    localStorage.setItem('office-knowledge-v1', JSON.stringify([{
      id: 'legacy-translation', title: '旧翻译资料', text: '旧翻译正文仍在。', category: '文章翻译', tags: [],
    }]));
  });
  await page.goto(app);
  const chat = page.getByRole('dialog', { name: '对话内容' });
  const openAttachment = async () => {
    await chat.getByRole('button', { name: '立即拉取已读取文章' }).click();
    const attachment = chat.getByRole('button', { name: /顺序测试文章.*已导入原文/ });
    await attachment.waitFor();
    assert.equal(await page.locator('[data-nav=chat]').getAttribute('aria-current'), 'page');
    await attachment.click();
    await chat.getByRole('button', { name: '在写作台打开' }).click();
  };
  await chat.getByRole('button', { name: '导入 Chrome 文章', exact: true }).click();
  await openAttachment();
  const map = page.getByRole('complementary', { name: '阅读记忆地图' });
  const expectOrder = async () => {
    await page.getByRole('heading', { name: clip.title, exact: true }).waitFor();
    try {
      await page.locator('.bn-editor img').nth(1).waitFor({ timeout: 12000 });
    } catch (error) {
      console.error('正文状态', await page.locator('[data-block-save]').textContent(), failedScripts, errors);
      throw error;
    }
    const actual = await page.locator('.bn-editor').evaluate(root =>
      [...root.querySelectorAll('.bn-inline-content, img')].map(element => element.tagName === 'IMG' ? element.getAttribute('src').split('/').at(-1) : element.textContent).filter(Boolean));
    assert.deepEqual(actual, ['开头段落', 'one.svg', '中间段落', 'two.svg', '结束段落']);
  };
  await expectOrder();
  await map.waitFor();
  assert.equal(await page.locator('.reading-note').count(), 0);
  const layout = await page.evaluate(() => {
    const map = document.querySelector('[data-memory-map]');
    const article = document.querySelector('.zhihu-reader');
    const tabs = document.querySelector('.article-index');
    return {
      gap: article.getBoundingClientRect().left - map.getBoundingClientRect().right,
      edge: map.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom,
      surfacesMatch: getComputedStyle(article).backgroundColor === getComputedStyle(map).backgroundColor &&
        getComputedStyle(article).backgroundColor === getComputedStyle(document.querySelector('.article-document-bar')).backgroundColor,
      oneContinuousBackground: getComputedStyle(article.closest('.writing-desk-theme')).backgroundColor === 'rgba(0, 0, 0, 0)' &&
        getComputedStyle(document.querySelector('.sidebar')).backgroundColor === 'rgba(0, 0, 0, 0)' &&
        getComputedStyle(document.body).backgroundImage.includes('linear-gradient'),
      headerMatchesArticle: getComputedStyle(article).backgroundColor === getComputedStyle(document.querySelector('.library-header')).backgroundColor,
      articleScheme: getComputedStyle(article).colorScheme,
      tabScheme: getComputedStyle(tabs).colorScheme,
      activeTabColor: getComputedStyle(tabs.querySelector('.article-tab:has([aria-selected="true"])')).backgroundColor,
    };
  });
  assert.deepEqual(layout, {
    gap: 0, edge: 0, surfacesMatch: true, oneContinuousBackground: true, headerMatchesArticle: true,
    articleScheme: 'light', tabScheme: 'light', activeTabColor: 'rgb(255, 255, 255)',
  });
  await page.reload();
  await page.locator('[data-nav=desk]').click();
  await expectOrder();
  await page.getByRole('button', { name: '添加知识内容', exact: true }).click();
  const importsPanel = page.locator('#library-imports');
  await importsPanel.getByRole('heading', { name: '浏览器导入' }).waitFor();
  await importsPanel.getByRole('heading', { name: '知识星球' }).waitFor();
  assert.equal(await importsPanel.locator('input').count(), 0);
  assert.equal(await importsPanel.locator('.library-import-card').count(), 4);
  await importsPanel.getByRole('button', { name: '从 Chrome 导入' }).click();
  await openAttachment();
  await expectOrder();
  assert.equal(imports, 2);
  await page.getByRole('button', { name: '管理分区' }).click();
  const categories = page.getByRole('dialog', { name: '知识分区' });
  assert.equal(await categories.getByRole('listitem').count(), 5);
  assert.equal(await categories.getByText('文章翻译').count(), 0);
  assert.equal(await categories.getByRole('textbox').count(), 0);
  await categories.getByRole('button', { name: '关闭详情' }).click();

  const draftId = await page.locator('[data-read][aria-selected=true]').getAttribute('data-read');
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const editable = page.locator('.bn-editor[contenteditable=true]');
  await editable.getByText('结束段落').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('写作台新保存的段落。');
  await editable.getByText('写作台新保存的段落。', { exact: true }).waitFor();
  await page.getByRole('button', { name: '阅读', exact: true }).click();
  await page.locator('[data-nav=knowledge]').click();
  assert.equal(await page.locator('.atlas-shelf').count(), 5);
  await page.locator('.atlas-shelf').filter({ hasText: '待整理' }).getByRole('button', { name: '旧翻译资料' }).click();
  const migratedBook = page.locator('.atlas-text-leaf .bn-editor');
  await migratedBook.getByRole('heading', { name: '保留的标题' }).waitFor();
  assert.equal(await migratedBook.getByRole('link', { name: '保留的链接' }).getAttribute('href'), url);
  await migratedBook.locator('table').getByText('测试值').waitFor();
  await page.getByRole('button', { name: '关闭详情' }).click();
  await page.locator('[data-doc="' + draftId + '"]').click();
  const book = page.locator('.atlas-text-leaf .bn-editor');
  await book.getByText('写作台新保存的段落。', { exact: true }).waitFor();
  assert.equal(await book.getAttribute('contenteditable'), 'false');
  const order = await book.evaluate(root =>
    [...root.querySelectorAll('.bn-inline-content, img')].map(el => el.tagName === 'IMG' ? el.getAttribute('src').split('/').at(-1) : el.textContent).filter(Boolean));
  assert.deepEqual(order, ['开头段落', 'one.svg', '中间段落', 'two.svg', '结束段落', '写作台新保存的段落。']);
  await page.getByRole('button', { name: '编辑知识' }).click();
  await page.locator('.zhihu-web-window .bn-editor').getByText('写作台新保存的段落。', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('通过：固定五个分区、迁移旧翻译资料，书本显示写作台最新文本、图片、链接和表格。');
} finally {
  await browser.close();
}
