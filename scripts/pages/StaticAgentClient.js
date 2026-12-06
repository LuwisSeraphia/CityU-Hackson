// Browser-only adapter for the GitHub Pages export. No network or model calls.
export class ApiError extends Error {}
const KEY = 'office-pages-api-v1';
export class AgentClient {
  async request() {
    throw new ApiError('静态版无法调用在线服务，请启动本地完整应用。');
  }
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    try { this.data = JSON.parse(storage?.getItem(KEY) || 'null'); } catch {}
    if (!this.data?.conversations || !this.data?.runs || !this.data?.files) this.data = { conversations: {}, runs: {}, files: {} };
  }
  save() {
    try { this.storage?.setItem(KEY, JSON.stringify(this.data)); }
    catch { throw new ApiError('浏览器存储不可用或已满，请清理空间后重试。'); }
  }
  async health() { return { database: true, api_token_configured: true, mode: 'local_demo' }; }
  async workspace() { return { conversations: Object.values(this.data.conversations) }; }
  async conversation(id) {
    const conversation = this.data.conversations[id];
    if (!conversation) throw new ApiError('本地会话不存在，请新建对话。');
    return structuredClone(conversation);
  }
  async create(id) {
    this.data.conversations[id] ||= { id, title: '新对话', messages: [], updatedAt: Date.now() };
    this.save(); return this.conversation(id);
  }
  async uploadContext(conversationId, text) {
    const id = crypto.randomUUID();
    this.data.files[id] = { id, title: '知识书墙检索节选', text, conversationId };
    this.save(); return { id };
  }
  async evidence(id) {
    if (!this.data.files[id]) throw new ApiError('本地来源不存在。');
    return this.data.files[id];
  }
  async start(body) {
    const existing = Object.values(this.data.runs).find(run => run.requestId === body.request_id);
    if (existing) return { run_id: existing.id };
    const conversation = this.data.conversations[body.conversation_id];
    if (!conversation) throw new ApiError('请先创建会话。');
    const id = crypto.randomUUID();
    conversation.messages.push({ id: crypto.randomUUID(), role: 'user', text: body.text, createdAt: Date.now() });
    conversation.title = conversation.messages[0].text.slice(0, 28);
    const fileIds = [...(body.file_ids || [])];
    if (body.recall_reading && body.reading_focus) {
      const { title, document_id, version, origin, passages } = body.reading_focus;
      for (const passage of passages) {
        const sourceId = crypto.randomUUID();
        this.data.files[sourceId] = { title, text: passage.text, conversationId: conversation.id,
          anchor: { document_id, version, origin, quote: passage.quote, quote_offset: passage.quote_offset,
            offset: passage.offset + passage.quote_offset } };
        fileIds.push(sourceId);
      }
    }
    this.data.runs[id] = { id, requestId: body.request_id, conversationId: conversation.id, text: body.text, fileIds, graphContext: body.recall_reading ? body.graph_context : '', status: 'RUNNING', stage: 'received' };
    this.save(); return { run_id: id };
  }
  async cancel(id) { return this.finish(id, 'CANCELLED'); }
  finish(id, status) {
    const run = this.data.runs[id];
    if (!run) throw new ApiError('本地任务不存在。');
    if (run.status !== 'RUNNING') return run;
    const conversation = this.data.conversations[run.conversationId];
    const context = run.fileIds.map(id => this.data.files[id]?.text || '').filter(Boolean).join('\n\n');
    conversation.messages.push({ id: crypto.randomUUID(), role: 'assistant', createdAt: Date.now(),
      text: status === 'CANCELLED' ? '已停止本次演示任务。' : `【静态演示 · 非 AI 回答】\n已记录任务：${run.text}${run.graphContext ? '\n\n' + run.graphContext : ''}\n\n${context ? '以下是知识书墙命中的原文节选，未进行模型推理：\n' + context : '伙伴已完成任务流程演示。此页面没有连接模型，不会实际浏览网页、生成内容或操作文件。'}\n\n对话保存在当前浏览器中。`,
      citations: status === 'CANCELLED' ? [] : run.fileIds,
      ...(status === 'CANCELLED' ? { answer: { retryText: run.text } } : {}),
    });
    conversation.updatedAt = Date.now(); run.status = status; run.stage = 'complete'; this.save(); return structuredClone(run);
  }
  async watch(id, onStatus, signal) {
    const run = this.data.runs[id];
    if (!run) throw new ApiError('本地任务不存在。');
    for (const stage of ['received', 'retrieving', 'generating']) {
      if (signal?.aborted) throw new DOMException('请求已停止', 'AbortError');
      if (run.status !== 'RUNNING') break;
      run.stage = stage; onStatus(structuredClone(run));
      await new Promise(resolve => setTimeout(resolve, 450));
    }
    if (signal?.aborted) throw new DOMException('请求已停止', 'AbortError');
    const result = this.finish(id, 'SUCCEEDED'); onStatus(result); return result;
  }
}
