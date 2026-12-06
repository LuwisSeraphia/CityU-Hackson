import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = createRequire(require.resolve('@playwright/mcp/package.json'))('playwright');
const app = process.env.HACKSON_TEST_URL || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(app).origin) return route.abort();
    if (url.pathname.startsWith('/api/zhihu/')) return route.fulfill({ json: {
      items: [{ title: url.searchParams.get('q') || '本地热榜', url: 'https://www.zhihu.com/question/123', summary: '测试摘要' }],
      updatedAt: Date.now(),
    } });
    if (url.pathname === '/api/news/world') return route.fulfill({ json: {
      updatedAt: Date.now(), regions: { asia: [{ title: '亚洲样例', url: 'https://www.bbc.com/news/test' }], europe: [] },
    } });
    return route.continue();
  });
  const el = selector => page.locator(selector);
  const click = selector => el(selector).click();
  await page.goto(app);
  await click('[data-nav=office]');
  const teammate = el('.team-agent').first();
  await teammate.click();
  for (const state of ['working', 'thinking', 'completed', 'idle']) {
    await click('.agent-actions [data-state=' + state + ']');
    assert.equal(await teammate.getAttribute('data-state'), state);
  }
  await el('#agent-chat-input').fill('本地验收任务');
  await page.getByRole('button', { name: '发送任务' }).click();
  const chat = page.getByRole('dialog', { name: '对话内容' });
  await chat.getByText('本地验收任务', { exact: true }).first().waitFor();
  await chat.getByRole('button', { name: /返回办公室/ }).click();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await el('#preference-speed').selectOption('0.5');
  await el('#preference-pause').check();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  assert.equal(await el('#preference-speed').inputValue(), '0.5');
  assert.equal(await el('#preference-pause').isChecked(), true);
  await page.keyboard.press('Escape');
  console.log('办公室任务状态与动画设置通过');
  await click('[data-nav=planet]');
  await el('[data-planet-items]').getByText('本地热榜').waitFor();
  const input = el('[data-planet-search] input');
  await input.fill('海洋观测');
  await input.press('Enter');
  await el('[data-planet-items]').getByText('海洋观测').waitFor();
  await click('[data-planet-hot]');
  await el('[data-planet-items]').getByText('本地热榜').waitFor();
  for (const view of ['dome', 'orbit', 'world']) {
    await click('[data-planet-view=' + view + ']');
    assert.equal(await el('[data-planet-view=' + view + ']').getAttribute('aria-pressed'), 'true');
  }
  await el('[data-news-items]').getByText('亚洲样例').waitFor();
  await click('[data-news-region=europe]');
  assert.match(await el('[data-news-status]').innerText(), /暂无报道/);
  await click('[data-planet-view=connections]');
  const graph = el('#library-graph');
  await graph.getByRole('button', { name: /^资料 ·/ }).first().press('Enter');
  await graph.getByText('编辑关联').click();
  const toggle = graph.locator('[data-relation]');
  const initial = await toggle.innerText();
  await toggle.click();
  assert.equal(await toggle.innerText(), initial === '建立关联' ? '取消关联' : '建立关联');
  await toggle.click();
  assert.equal(await toggle.innerText(), initial);
  await graph.locator('[data-dismiss]').click();
  await toggle.waitFor({ state: 'hidden' });
  console.log('热榜、搜索、视图切换、地区新闻、编辑关联和关闭节点通过');
  await click('[data-nav=desk]');
  await page.getByRole('button', { name: '添加知识内容', exact: true }).click();
  await click('[data-new-blank-doc]');
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await el('.bn-editor[contenteditable=true]').click();
  await page.keyboard.insertText('本地验收');
  const count = el('[data-desk-count]');
  await count.getByText('4', { exact: true }).waitFor();
  await page.reload();
  await click('[data-nav=desk]');
  await el('.bn-editor').getByText('本地验收').waitFor();
  assert.equal(await count.innerText(), '4');
  assert.deepEqual(errors, []);
  console.log('空白草稿编辑、自动保存、刷新后正文与字符数一致');
} finally {
  await browser.close();
}
