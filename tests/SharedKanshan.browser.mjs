import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = createRequire(require.resolve('@playwright/mcp/package.json'))('playwright');

const browser = await chromium.launch({ channel: 'chromium' });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => console.error(error));
  const app = process.env.HACKSON_TEST_URL || 'http://127.0.0.1:5173/';
  const remote = { id: 'shared-backend', title: '共享对话测试', messages: [
    { id: 'msg-1', role: 'user', text: '共享历史消息' },
    { id: 'msg-2', role: 'assistant', text: '看山一号的历史回答' },
  ], updatedAt: Date.now() };
  let recallRequest;
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/health/ready')) return route.fulfill({ json: {
      mode: 'cloud', database: true, model_configured: true, api_token_configured: true, worker: true,
    } });
    if (path.endsWith('/agent/runs') && route.request().method() === 'POST') {
      recallRequest = route.request().postDataJSON();
      return route.fulfill({ status: 400, json: { detail: '测试已捕获请求' } });
    }
    if (path.endsWith('/workspace')) return route.fulfill({ json: { conversations: [remote] } });
    if (path.endsWith('/conversations/shared-backend')) return route.fulfill({ json: remote });
    return route.fallback();
  });
  await page.addInitScript(remote => {
    if (localStorage.getItem('shared-e2e-seeded')) return;
    localStorage.setItem('shared-e2e-seeded', '1');
    localStorage.setItem('office-conversations-v1', JSON.stringify([{
      ...remote, id: 'shared-local', backendId: remote.id, agentId: 'browser', draft: '保留共享草稿',
    }]));
    localStorage.setItem('office-active-conversation-v1', 'shared-local');
    const blocks = ['保存第一段的关键论点。', '用于验证选中字句可以进入共享对话。', '现在继续读第三段并回顾前文。', '后续段落不能发送。'].map((text, index) => ({ id: 'memory-' + index, text, type: 'paragraph' }));
    localStorage.setItem('office-mini-me-marks-v1', JSON.stringify([
      { id: 'early-card', documentId: 'desk-doc', blockId: 'memory-0', title: '白板卡片', quote: '白板里的第一段摘录' },
      { id: 'future-card', documentId: 'desk-doc', blockId: 'memory-3', title: '未读卡片', quote: '禁止提前引用白板后文' },
    ]));
    localStorage.setItem('hackson.mini-me.boards.v1.alchemy', JSON.stringify({
      nodes: [
        { id: 'cards', type: 'cards', x: 20, y: 20, config: { ids: ['early-card', 'future-card'] } },
        { id: 'compare', type: 'compare', x: 240, y: 20, config: {} },
      ],
      edges: [{ from: 'cards', to: 'compare', port: '卡片' }],
    }));
    localStorage.setItem('office-knowledge-v1', JSON.stringify([{
      id: 'desk-doc', title: '看山对话测试文章', kind: 'web', documentType: 'web',
      text: blocks.map(block => block.text).join('\n\n'), structuredBlocks: blocks, category: '待整理', tags: [],
    }]));
  }, remote);
  await page.goto(app, { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog', { name: /^(对话内容|写作台看山对话)$/ });
  const participant = dialog.getByRole('combobox', { name: '选择对话伙伴', exact: true });
  async function expectThread(agent) {
    await dialog.getByText('共享历史消息', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('textbox', { name: '输入消息' }).inputValue(), '保留共享草稿');
    if (agent) assert.equal(await participant.inputValue(), agent);
    assert.equal(await page.evaluate(() => localStorage.getItem('office-active-conversation-v1')), 'shared-local');
  }
  await expectThread('browser');

  for (const id of ['browser', 'computer', 'file']) {
    await dialog.getByRole('button', { name: /返回办公室/ }).click();
    const label = page.locator('#agent-labels [data-agent="' + id + '"]');
    if (await label.isVisible()) await label.click();
    else {
      await page.locator('[data-select-agent="' + id + '"]').first().click();
      await page.getByRole('button', { name: '打开共享对话', exact: true }).click();
    }
    await expectThread(id);
  }

  await page.locator('[data-nav=desk]').click();
  for (const selector of ['[data-reading-resume-panel]', '.reading-highlights', '[data-block-outline]']) {
    assert.equal(await page.locator(selector).count(), 0);
  }
  const pet = page.getByRole('button', { name: '刘看山，打开共享对话' });
  await pet.waitFor();
  await page.getByRole('button', { name: '调整看山' }).click();
  await page.getByLabel('看山大小').selectOption('small');
  assert.equal(await page.locator('.mini-reading-tools').getAttribute('data-pet-size'), 'small');
  await page.getByLabel('显示看山').uncheck();
  await pet.waitFor({ state: 'hidden' });
  await page.getByLabel('显示看山').check();
  await page.getByRole('button', { name: '关闭设置' }).click();
  await pet.click();
  await expectThread('file');
  await page.getByRole('dialog', { name: '写作台看山对话' }).waitFor();
  assert.equal(await page.locator('[data-nav=desk]').getAttribute('aria-current'), 'page');
  assert.equal(await page.locator('.bn-editor').isVisible(), true);
  await participant.selectOption('computer');
  await dialog.getByRole('button', { name: '关闭对话', exact: true }).click();
  await pet.waitFor();
  await page.locator('[data-nav=chat]').click();
  await expectThread('computer');
  await page.locator('[data-nav=desk]').click();
  const map = page.getByRole('complementary', { name: '阅读记忆地图' });
  await map.getByRole('button', { name: /^第 1 段/ }).click();
  await map.getByRole('button', { name: '添加书签' }).click();
  await map.getByRole('list', { name: '书签' }).getByText(/保存第一段/).waitFor();
  await map.getByRole('button', { name: /^第 3 段/ }).click();
  await map.getByRole('button', { name: '回顾前文', exact: true }).click();
  await dialog.getByRole('button', { name: /阅读记忆地图/ }).waitFor();
  assert.match(await dialog.getByRole('textbox', { name: '输入消息' }).inputValue(), /^保留共享草稿\n.*回顾前文/);
  await dialog.getByRole('button', { name: '发送消息' }).click();
  await page.waitForFunction(() => document.querySelector('.chat-backend-error')?.textContent);
  assert.equal(recallRequest.conversation_id, 'shared-backend');
  assert.deepEqual(recallRequest.reading_focus.passages.map(item => item.label), ['记忆节点 · 第 1 段', '前文 · 第 2 段', '当前位置 · 第 3 段']);
  assert.match(recallRequest.graph_context, /分身白板连线.*选择知识卡.*分析卡片关联/);
  assert.match(recallRequest.graph_context, /白板里的第一段摘录/);
  assert.doesNotMatch(JSON.stringify(recallRequest), /后续段落不能发送|禁止提前引用白板后文/);
  await dialog.getByRole('textbox', { name: '输入消息' }).fill('保留共享草稿');
  await dialog.getByRole('button', { name: '移除原文' }).click();
  await dialog.getByRole('textbox', { name: '输入消息' }).press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await map.waitFor();
  await page.locator('[data-nav=mini-me]').click();
  await page.locator('[data-agent-workflow=alchemy]').click();
  await page.getByRole('button', { name: '打开共享对话', exact: true }).click();
  await expectThread('computer');
  await dialog.getByRole('button', { name: /返回看山分身/ }).click();
  await page.locator('[data-agent-workflow=alchemy][aria-pressed=true]').waitFor();

  await page.reload();
  await expectThread('computer');
  await page.locator('[data-nav=desk]').click();
  await map.getByRole('list', { name: '书签' }).getByText(/保存第一段/).click();
  assert.equal(await map.locator('[data-block=memory-0]').getAttribute('aria-current'), 'location');
  await page.setViewportSize({ width: 390, height: 844 });
  await pet.click();
  await dialog.waitFor();
  const box = await dialog.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 391 && box.y >= 0 && box.y + box.height <= 845, JSON.stringify(box));
  console.log('通过：Block ID 书签刷新恢复、回顾只带前文和已关联白板卡片、右侧对话分享总控台会话及看山，手机尺寸内可打开。');
} finally {
  await browser.close();
}
