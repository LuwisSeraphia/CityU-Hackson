import test from 'node:test';
import assert from 'node:assert/strict';

import { BlockDocumentStore } from '../src/knowledge/BlockDocuments.js';
import { createWorkflowDeskService } from '../src/knowledge/BlockWorkflowBridge.js';
import {
  AVATAR_STORAGE_KEY,
  creatorInspirationRecipes,
  defaultPromptTemplates,
  MiniMeAvatarStore,
  RUN_STORAGE_KEY,
  validateAvatarTemplate,
  WorkflowRunStore,
} from '../src/knowledge/MiniMeAvatarStore.js';
import {
  connectWorkflow,
  executeWorkflow,
  topologicalSort,
  validateWorkflow,
} from '../src/knowledge/MiniMeWorkflowEngine.js';
import { portsOf, workflowModules } from '../src/knowledge/MiniMeWorkflowNodes.js';
import { ReadingMemoryStore } from '../src/knowledge/ReadingMemoryStore.js';
import { WritingDrafts } from '../src/knowledge/WritingDrafts.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  };
}

function fakeMarkdownParser(markdown) {
  return String(markdown).split(/\n\n+/).filter(Boolean).map((line, index) => {
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      return { id: `b-${index}`, type: 'heading', props: { level: heading[1].length }, content: heading[2] };
    }
    return { id: `b-${index}`, type: 'paragraph', content: line };
  });
}

test('node registry includes all required input, processing, and output cards', () => {
  const required = [
    'question', 'webArticle', 'localFile', 'deskDocument', 'cards',
    'prompt', 'retrieve', 'structure', 'keywords', 'summary', 'outline', 'write', 'merge',
    'output', 'toDesk', 'saveCard', 'toChat',
  ];
  for (const key of required) {
    assert.ok(workflowModules[key], `missing node type: ${key}`);
    assert.equal(typeof workflowModules[key].execute, 'function');
  }
  const promptPorts = portsOf({
    type: 'prompt',
    config: { userPrompt: '{{input.article}} {{input.knowledge}} {{input.previousOutput}}' },
  });
  assert.deepEqual(promptPorts.inputs.map(item => item.name), ['article', 'knowledge', 'previousOutput']);
});

test('DAG enforces port types, cycle detection, and topological ordering', () => {
  const graph = {
    nodes: [
      { id: 'q', type: 'question', x: 0, y: 0, config: { text: 'AI 效率' } },
      { id: 'kw', type: 'keywords', x: 200, y: 0, config: { method: 'local' } },
      { id: 'm', type: 'merge', x: 400, y: 0, config: { headings: true } },
    ],
    edges: [],
  };
  connectWorkflow(graph, { from: 'q', fromPort: 'question', to: 'kw', toPort: 'source' });
  connectWorkflow(graph, { from: 'q', fromPort: 'question', to: 'm', toPort: 'items' });
  connectWorkflow(graph, { from: 'kw', fromPort: 'keywords', to: 'm', toPort: 'items' });
  assert.equal(graph.edges.length, 3);

  assert.throws(() => connectWorkflow(graph, { from: 'm', fromPort: 'merged', to: 'kw', toPort: 'source' }), /循环依赖/);
  const sorted = topologicalSort(graph);
  assert.equal(sorted.hasCycle, false);
  assert.deepEqual(sorted.order, ['q', 'kw', 'm']);

  // Type mismatch: question(text) cannot connect to extract(matches)
  graph.nodes.push({ id: 'ex', type: 'extract', x: 200, y: 200, config: {} });
  assert.throws(() => connectWorkflow(graph, { from: 'q', fromPort: 'question', to: 'ex', toPort: 'matches' }), /端口类型不匹配/);
});

test('DAG executes independent branches in parallel', async () => {
  const graph = {
    nodes: [
      { id: 'q', type: 'question', x: 0, y: 0, config: { text: '测试并行' } },
      { id: 'p1', type: 'prompt', x: 200, y: 0, config: { userPrompt: 'A {{input.question}}' } },
      { id: 'p2', type: 'prompt', x: 200, y: 150, config: { userPrompt: 'B {{input.question}}' } },
      { id: 'm', type: 'merge', x: 400, y: 75, config: { headings: false } },
    ],
    edges: [
      { from: 'q', fromPort: 'question', to: 'p1', toPort: 'question' },
      { from: 'q', fromPort: 'question', to: 'p2', toPort: 'question' },
      { from: 'p1', fromPort: 'result', to: 'm', toPort: 'items' },
      { from: 'p2', fromPort: 'result', to: 'm', toPort: 'items' },
    ],
  };

  let active = 0;
  let peakActive = 0;
  const run = await executeWorkflow(graph, {
    services: {
      llm: async payload => {
        active++;
        peakActive = Math.max(peakActive, active);
        await new Promise(resolve => setTimeout(resolve, 40));
        active--;
        return { text: 'OUT:' + payload.user_prompt.slice(0, 1), usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 }, model: 'qwen-plus' };
      },
    },
  });

  assert.equal(run.status, 'succeeded');
  assert.equal(peakActive, 2, 'independent branches must run concurrently');
  assert.equal(run.usage.total_tokens, 20);
  assert.match(run.nodes.m.output, /OUT:A/);
  assert.match(run.nodes.m.output, /OUT:B/);
});

test('supports cancellation and retrying only failed nodes without re-running succeeded upstream nodes', async () => {
  const graph = {
    nodes: [
      { id: 'q', type: 'question', x: 0, y: 0, config: { text: '测试重试' } },
      { id: 'p1', type: 'prompt', x: 200, y: 0, config: { userPrompt: 'Step1 {{input.question}}' } },
      { id: 'p2', type: 'prompt', x: 400, y: 0, config: { userPrompt: 'Step2 {{input.previousOutput}}' } },
    ],
    edges: [
      { from: 'q', fromPort: 'question', to: 'p1', toPort: 'question' },
      { from: 'p1', fromPort: 'result', to: 'p2', toPort: 'previousOutput' },
    ],
  };

  let callsP1 = 0;
  let failP2 = true;
  const services = {
    llm: async payload => {
      if (payload.user_prompt.startsWith('Step1')) {
        callsP1++;
        return { text: 'step1-ok', usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 }, model: 'qwen-plus' };
      }
      if (failP2) throw new Error('模拟下游超时');
      return { text: 'step2-ok', usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 }, model: 'qwen-plus' };
    },
  };

  const firstRun = await executeWorkflow(graph, { services });
  assert.equal(firstRun.status, 'failed');
  assert.equal(firstRun.nodes.p1.status, 'succeeded');
  assert.equal(firstRun.nodes.p2.status, 'failed');
  assert.match(firstRun.nodes.p2.error, /模拟下游超时/);
  assert.equal(callsP1, 1);

  failP2 = false;
  const retryRun = await executeWorkflow(graph, {
    services,
    previousRun: firstRun,
    retryFailedOnly: true,
  });
  assert.equal(retryRun.status, 'succeeded');
  assert.equal(callsP1, 1, 'upstream succeeded node must be reused, not re-executed');
  assert.equal(retryRun.nodes.p2.output, 'step2-ok');

  // Cancellation test
  const ac = new AbortController();
  const cancelledRun = await executeWorkflow(graph, {
    signal: ac.signal,
    services: {
      llm: async (_payload, signal) => {
        ac.abort();
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        return { text: 'never' };
      },
    },
  });
  assert.equal(cancelledRun.status, 'cancelled');
});

test('avatar template security validation rejects API keys, scripts, unknown nodes, unauthorized tools, and cycles', () => {
  const storage = memoryStorage();
  const store = new MiniMeAvatarStore(storage);
  assert.deepEqual(store.list().map(a => a.name), ['看山一号', '看山二号', '看山三号']);

  const exported = store.exportJSON('reuse');
  const imported = store.importJSON(exported);
  assert.equal(imported.name, '看山一号');
  assert.equal(imported.preset, false);

  // Separate storage for templates vs runs
  const runStore = new WorkflowRunStore(storage);
  runStore.save({ id: 'run-1', avatarId: 'reuse', status: 'succeeded', startedAt: Date.now(), nodes: {} });
  assert.ok(storage.getItem(AVATAR_STORAGE_KEY));
  assert.ok(storage.getItem(RUN_STORAGE_KEY));
  assert.notEqual(AVATAR_STORAGE_KEY, RUN_STORAGE_KEY);

  // Reject API key in field or value
  assert.throws(() => validateAvatarTemplate({ name: 'bad', apiKey: 'sk-12345678901234567890', workflow: { nodes: [], edges: [] } }), /API Key/);
  assert.throws(() => validateAvatarTemplate({ name: 'bad', systemPrompt: 'use sk-12345678901234567890', workflow: { nodes: [], edges: [] } }), /API Key/);
  // Reject script / eval injection
  assert.throws(() => validateAvatarTemplate({ name: 'bad', description: '<script>alert(1)</script>', workflow: { nodes: [], edges: [] } }), /脚本/);
  // Reject unknown node type
  assert.throws(() => validateAvatarTemplate({
    name: 'bad',
    workflow: { nodes: [{ id: 'n1', type: 'shellExec', x: 0, y: 0, config: {} }], edges: [] },
  }), /不支持的节点类型/);
  // Reject unauthorized tool permission
  assert.throws(() => validateAvatarTemplate({
    name: 'bad',
    tools: ['knowledge_read'],
    workflow: { nodes: [{ id: 'n1', type: 'summary', x: 0, y: 0, config: {} }], edges: [] },
  }), /未授权/);
  // Reject cycle
  assert.throws(() => validateAvatarTemplate({
    name: 'bad',
    workflow: {
      nodes: [
        { id: 'a', type: 'merge', x: 0, y: 0, config: {} },
        { id: 'b', type: 'merge', x: 100, y: 0, config: {} },
      ],
      edges: [
        { from: 'a', fromPort: 'merged', to: 'b', toPort: 'items' },
        { from: 'b', fromPort: 'merged', to: 'a', toPort: 'items' },
      ],
    },
  }), /循环依赖/);
});

test('acceptance scenario: import article -> analyze structure -> extract core points -> generate Markdown summary -> import into BlockNote writing desk', async () => {
  const storage = memoryStorage();
  const avatarStore = new MiniMeAvatarStore(storage);
  const writingDrafts = new WritingDrafts(storage);
  const blockDocuments = new BlockDocumentStore(storage);
  const readingMemory = new ReadingMemoryStore(storage);

  // Seed an article in the writing desk
  const { doc: sourceDoc } = writingDrafts.save({
    title: 'AI 时代的深度工作',
    text: '效率工具缩短了单个任务的耗时，但如果没有明确的时间边界，节省下来的时间很快会被新需求填满。\n\n保护连续专注块，是把 AI 红利转化为个人时间自主权的关键。',
  });

  const panelStub = {
    readingId: sourceDoc.id,
    readerDocuments: () => [...writingDrafts.entries.values()],
    readerDocument: id => writingDrafts.entries.get(id) ?? null,
    blockDesk: null,
  };
  const deskService = createWorkflowDeskService({
    panel: panelStub,
    writingDrafts,
    blockDocuments,
    readingMemory,
    markdownParser: fakeMarkdownParser,
  });

  const avatar = avatarStore.get('reuse'); // 看山一号
  const validation = validateWorkflow(avatar.workflow, { avatar });
  assert.equal(validation.valid, true);

  const run = await executeWorkflow(avatar.workflow, {
    avatar,
    services: {
      desk: deskService,
      llm: async payload => {
        if (payload.node_type === 'structure') {
          return {
            text: '{"theme":"AI 效率与时间自主权","sections":[{"title":"效率悖论","summary":"任务缩短引发需求扩张","ideas":["时间边界缺失导致过载"]},{"title":"深度专注","summary":"保留连续专注块","ideas":["主动规划空闲时间"]}]}',
            data: {
              theme: 'AI 效率与时间自主权',
              sections: [
                { title: '效率悖论', summary: '任务缩短引发需求扩张', ideas: ['时间边界缺失导致过载'] },
                { title: '深度专注', summary: '保留连续专注块', ideas: ['主动规划空闲时间'] },
              ],
            },
            model: 'qwen-plus',
            usage: { prompt_tokens: 100, completion_tokens: 60, total_tokens: 160 },
          };
        }
        if (payload.node_type === 'prompt') {
          assert.ok(payload.inputs.article.includes('AI 时代的深度工作'));
          assert.ok(payload.inputs.structure.includes('效率悖论'));
          return {
            text: '- 核心观点 1：效率提升本身不会自动带来自由时间。\n- 核心观点 2：必须通过连续专注块建立时间边界。',
            model: 'qwen-plus',
            usage: { prompt_tokens: 120, completion_tokens: 50, total_tokens: 170 },
          };
        }
        return {
          text: '# AI 时代的深度工作 · 摘要\n\n效率红利需要通过明确边界与连续专注块才能转化为时间自主权。\n\n- 避免任务扩张吞噬省下的时间\n- 主动预留完整专注时段',
          model: 'qwen-plus',
          usage: { prompt_tokens: 90, completion_tokens: 70, total_tokens: 160 },
        };
      },
    },
  });

  assert.equal(run.status, 'succeeded');
  assert.equal(run.usage.total_tokens, 490);
  for (const nodeId of ['import-article', 'analyze-structure', 'extract-points', 'generate-summary', 'import-desk', 'show-result']) {
    const rec = run.nodes[nodeId];
    assert.equal(rec.status, 'succeeded', `${nodeId} should succeed`);
    assert.ok(Number.isFinite(rec.elapsedMs));
  }

  // Verify the new BlockNote document was created, persisted with provenance, and can be reopened
  const receipt = run.nodes['import-desk'].output;
  assert.equal(receipt.mode, 'create');
  assert.equal(receipt.applied, true);
  assert.ok(receipt.provenance.runId);
  assert.equal(receipt.provenance.sources[0].title, 'AI 时代的深度工作');

  const reopenedDraft = new WritingDrafts(storage).entries.get(receipt.documentId);
  const reopenedBlocks = new BlockDocumentStore(storage).current(receipt.documentId);
  assert.ok(reopenedDraft);
  assert.equal(reopenedDraft.title, 'AI 时代的深度工作 · 摘要');
  assert.ok(reopenedBlocks.blocks.length >= 3);
  assert.equal(reopenedBlocks.original.workflowProvenance.runId, run.id);

  // Verify reading mode blocks direct edit on append, and editing mode applies after confirmation
  const appendReceipt = await deskService.deliver({
    mode: 'append',
    markdown: '## 补充结论\n\n来自工作流的追加段落。',
    documentId: sourceDoc.id,
    provenance: receipt.provenance,
  });
  assert.equal(appendReceipt.requiresConfirmation, true);

  let inserted = null;
  const readingDeskApi = {
    isReading: () => true,
    getDocument: () => [{ id: 'p0', type: 'paragraph', content: 'old' }],
    insertBlocks: blocks => { inserted = blocks; },
    flush: () => true,
  };
  assert.throws(() => deskService.applyPending(sourceDoc.id, readingDeskApi), /阅读模式，禁止直接修改正文/);
  assert.equal(inserted, null);

  const editingDeskApi = { ...readingDeskApi, isReading: () => false };
  deskService.applyPending(sourceDoc.id, editingDeskApi);
  assert.ok(Array.isArray(inserted) && inserted.length === 2);

  // Verify AI annotation mode
  const annotationReceipt = await deskService.deliver({
    mode: 'annotation',
    markdown: 'AI 批注：注意区分效率提升与时间自主权。',
    documentId: sourceDoc.id,
    provenance: receipt.provenance,
  });
  assert.equal(annotationReceipt.applied, true);
  assert.equal(readingMemory.getExplanations(sourceDoc.id).length, 1);
});

test('all creator inspiration recipes are valid DAGs and style-clone executes end-to-end', async () => {
  const storage = memoryStorage();
  const store = new MiniMeAvatarStore(storage);
  const recipes = creatorInspirationRecipes();
  assert.equal(recipes.length, 4);
  assert.ok(defaultPromptTemplates().some(tpl => tpl.id === 'extract-style-prompt'));

  for (const recipe of recipes) {
    const avatar = store.applyCreatorRecipe(recipe.id);
    const check = validateWorkflow(avatar.workflow, { avatar });
    assert.equal(check.valid, true, `recipe ${recipe.id} invalid: ${JSON.stringify(check.errors)}`);
  }

  // Execute style-clone recipe: reference article -> extract style Prompt -> rewrite new topic
  const styleAvatar = store.get('style-clone');
  styleAvatar.workflow.nodes.find(n => n.id === 'new-topic').config.text = '为什么很多团队用了 AI 反而更忙？';
  const writingDrafts = new WritingDrafts(storage);
  const blockDocuments = new BlockDocumentStore(storage);
  const { doc: refDoc } = writingDrafts.save({
    title: '爆款范文示例',
    text: '先说结论：工具提效只是起点，真正决定产出质量的是问题定义能力。',
  });
  const deskService = createWorkflowDeskService({
    panel: { readingId: refDoc.id, readerDocuments: () => [...writingDrafts.entries.values()], readerDocument: id => writingDrafts.entries.get(id) ?? null },
    writingDrafts,
    blockDocuments,
    markdownParser: fakeMarkdownParser,
  });

  const run = await executeWorkflow(styleAvatar.workflow, {
    avatar: styleAvatar,
    services: {
      desk: deskService,
      llm: async payload => {
        if (payload.inputs.article) {
          return { text: '风格指南：开头先给反常识结论，段落短促有力。', model: 'qwen-plus', usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 } };
        }
        assert.ok(payload.inputs.styleGuide.includes('反常识结论'));
        assert.ok(payload.inputs.topic.includes('为什么很多团队用了 AI 反而更忙'));
        return { text: '# 为什么用了 AI 反而更忙？\n\n先说结论：没有边界的提效只会放大任务总量。', model: 'qwen-plus', usage: { prompt_tokens: 50, completion_tokens: 30, total_tokens: 80 } };
      },
    },
  });

  assert.equal(run.status, 'succeeded');
  assert.equal(run.nodes['extract-style'].status, 'succeeded');
  assert.equal(run.nodes['rewrite-style'].status, 'succeeded');
  assert.equal(run.nodes['style-desk'].output.applied, true);
});
