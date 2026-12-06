import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mcpRequire = createRequire(require.resolve('@playwright/mcp/package.json'));
const { chromium } = mcpRequire('playwright');

const app = process.env.HACKSON_TEST_URL || 'http://127.0.0.1:5179/';
const browser = await chromium.launch();
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(20000);
page.on('pageerror', error => errors.push(error.message));

const llmCalls = [];
await page.route('**/api/knowledge/workflow/models', route => route.fulfill({
  json: { default: 'qwen-plus', models: ['qwen-plus', 'qwen-flash', 'qwen-max'] },
}));
await page.route('**/api/knowledge/workflow/llm', async route => {
  const payload = route.request().postDataJSON();
  llmCalls.push(payload);
  if (payload.node_type === 'structure') {
    return route.fulfill({
      json: {
        text: '{"theme":"AI 效率与时间自主权","sections":[{"title":"效率悖论","summary":"工具提效后任务反而增多","ideas":["缺乏边界导致过载"]},{"title":"深度专注","summary":"保留连续专注时间块","ideas":["主动规划空闲时间"]}]}',
        data: {
          theme: 'AI 效率与时间自主权',
          sections: [
            { title: '效率悖论', summary: '工具提效后任务反而增多', ideas: ['缺乏边界导致过载'] },
            { title: '深度专注', summary: '保留连续专注时间块', ideas: ['主动规划空闲时间'] },
          ],
        },
        model: 'qwen-plus',
        usage: { prompt_tokens: 90, completion_tokens: 55, total_tokens: 145 },
        elapsed_ms: 42,
      },
    });
  }
  if (payload.node_type === 'prompt') {
    assert.ok(payload.inputs.article?.includes('AI 时代的时间自主权'));
    assert.ok(payload.inputs.structure?.includes('效率悖论'));
    return route.fulfill({
      json: {
        text: '- 核心观点 1：效率提升本身不会自动带来自由时间。\n- 核心观点 2：建立连续专注块是保护时间自主权的关键。',
        model: 'qwen-plus',
        usage: { prompt_tokens: 110, completion_tokens: 45, total_tokens: 155 },
        elapsed_ms: 38,
      },
    });
  }
  return route.fulfill({
    json: {
      text: '# AI 时代的时间自主权 · 核心摘要\n\n效率红利只有在明确边界的保护下，才能真正转化为可支配的自由时间。\n\n- 警惕效率提升后的任务扩张\n- 为深度工作预留连续时间块',
      model: 'qwen-plus',
      usage: { prompt_tokens: 85, completion_tokens: 60, total_tokens: 145 },
      elapsed_ms: 35,
    },
  });
});

await page.addInitScript(() => {
  if (localStorage.getItem('workflow-e2e-seeded')) return;
  localStorage.setItem('workflow-e2e-seeded', '1');
  localStorage.setItem('office-knowledge-v1', JSON.stringify([{
    id: 'wf-source-doc',
    title: 'AI 时代的时间自主权',
    text: '效率工具缩短了单个任务的耗时，但如果没有明确的时间边界，节省下来的时间很快会被新增任务吞噬。\n\n为深度工作保留连续的专注时间块，才能真正把 AI 省下的时间变成自己的时间。',
    category: '待整理',
    tags: ['AI', '时间管理'],
    kind: 'web',
    documentType: 'web',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }]));
  localStorage.setItem('office-writing-desk-v1', JSON.stringify({ readingId: 'wf-source-doc', closed: [] }));
});

try {
  await page.goto(app, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-nav="desk"]').click();
  await page.locator('.hackson-bn-content .bn-editor').waitFor();

  // Send full article from BlockNote Writing Desk to 看山一号
  await page.locator('[data-send-avatar]').selectOption('reuse');
  await page.locator('[data-send-scope]').selectOption('full');
  await page.locator('[data-send-to-avatar]').click();

  await page.locator('.mini-board-context').getByText('AI 时代的时间自主权').waitFor();

  // Double-click Custom Prompt node to open parameter configuration panel
  await page.locator('[data-board-node="extract-points"]').dblclick();
  await page.locator('.mini-workflow-inspector textarea[data-config="userPrompt"]').waitFor();
  assert.match(await page.locator('.mini-workflow-inspector textarea[data-config="userPrompt"]').inputValue(), /\{\{input\.article\}\}/);

  // Run the full workflow DAG
  await page.locator('[data-board-action="run"]').click();
  for (const nodeId of ['import-article', 'analyze-structure', 'extract-points', 'generate-summary', 'import-desk', 'show-result']) {
    await page.locator(`[data-board-node="${nodeId}"][data-status="succeeded"]`).waitFor();
  }
  assert.equal(llmCalls.length, 3);

  // Inspect Input & Output of a node
  await page.locator('[data-board-node="generate-summary"] .mini-node-status').click();
  const ioBlocks = page.locator('.mini-workflow-inspector .mini-io-pre');
  assert.equal(await ioBlocks.count(), 2);
  assert.match(await ioBlocks.nth(0).textContent(), /核心观点 1/);
  assert.match(await ioBlocks.nth(1).textContent(), /AI 时代的时间自主权 · 核心摘要/);

  // Open the generated BlockNote document from the workflow receipt
  await page.locator('[data-board-results] [data-board-action="open-doc"]').click();
  await page.locator('.hackson-bn-content .bn-editor').getByText('效率红利只有在明确边界的保护下').waitFor();
  await page.locator('.zhihu-reader-meta').filter({ hasText: '执行 ID' }).waitFor();

  // Edit the generated document, save, reload, and verify persistence
  await page.getByRole('group', { name: '正文模式' }).getByRole('button', { name: '编辑', exact: true }).click();
  const paragraph = page.locator('.hackson-bn-content .bn-editor [data-node-type="blockContainer"]').filter({ hasText: '效率红利' }).first();
  await paragraph.click();
  await page.keyboard.type('（已人工校对）');
  await page.locator('[data-block-save]').getByText('已保存').waitFor();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-nav="desk"]').click();
  await page.locator('.hackson-bn-content .bn-editor').getByText('已人工校对').waitFor();

  assert.deepEqual(errors, []);
  console.log('E2E 验收通过：写作台发送文章 → 看山一号工作流真实执行（结构分析/提取核心观点/生成摘要）→ Input/Output 可查 → BlockNote 官方转换生成文档并可编辑保存与重新打开。');
} finally {
  await browser.close();
}
