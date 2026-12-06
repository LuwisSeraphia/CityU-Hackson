import { icon } from '../ui/icons.js';
import { escapeText as e } from '../ui/WorkspacePanel.js';
import { formatProvenance } from './BlockWorkflowBridge.js';
import { executeWorkflow, normalizeEdge } from './MiniMeWorkflowEngine.js';
import { localKeywords, moduleOf, portsOf } from './MiniMeWorkflowNodes.js';

const nodeWidth = 204;
const boardWidth = 1180;
const boardHeight = 330;
const connectorY = 58;

const STATUS_LABELS = {
  pending: '待执行',
  running: '生成中…',
  succeeded: '已完成',
  failed: '执行失败',
  skipped: '已跳过',
  cancelled: '已取消',
};

export class MiniMeWorkflowBoard {
  constructor({ flowProvider, runStore, services, onOpenDoc, onConversation }) {
    Object.assign(this, {
      flowProvider,
      runStore,
      services,
      onOpenDoc,
      onConversation,
      contexts: new Map(),
      selectedDocIds: new Set(),
      activeRun: null,
      runningAbort: null,
      notice: '',
    });
  }

  get avatar() { return this.flowProvider(this.avatarId); }
  get graph() { return this.avatar?.workflow ?? { nodes: [], edges: [] }; }
  get context() { return this.contexts.get(this.avatarId); }

  setContext(avatarId, context) {
    if (context) {
      this.contexts.set(avatarId, context);
      if (context.documentId) {
        this.selectedDocIds.add(context.documentId);
      }
    } else {
      this.contexts.delete(avatarId);
    }
    if (this.avatarId === avatarId && this.host) this.render();
  }

  availableDocs() {
    return this.services?.desk?.list?.() ?? [];
  }

  ensureDefaultSelection() {
    const docs = this.availableDocs();
    const validIds = new Set(docs.map(d => d.id));
    for (const id of [...this.selectedDocIds]) {
      if (!validIds.has(id)) this.selectedDocIds.delete(id);
    }
    if (!this.selectedDocIds.size && docs.length) {
      // Pre-select up to 2 recent articles so creators can click "一键生成灵感" immediately.
      for (const doc of docs.slice(0, Math.min(2, docs.length))) {
        this.selectedDocIds.add(doc.id);
      }
    }
  }

  previewHotwords() {
    const runKeywords = this.activeRun?.nodes?.['hot-keywords']?.output;
    if (Array.isArray(runKeywords) && runKeywords.length) return runKeywords;
    const docs = [...this.selectedDocIds]
      .map(id => this.services?.desk?.get?.(id))
      .filter(doc => doc?.text);
    const combined = docs.map(d => `${d.title} ${d.text}`).join('\n');
    return combined ? localKeywords(combined, 10) : [];
  }

  mount(host, avatarId) {
    this.host = host;
    if (this.avatarId !== avatarId) {
      this.avatarId = avatarId;
      this.activeRun = this.runStore.latest(avatarId);
      this.notice = '';
    }
    this.ensureDefaultSelection();

    host.onclick = event => {
      const chip = event.target.closest('[data-doc-toggle]');
      if (chip) {
        const id = chip.dataset.docToggle;
        if (this.selectedDocIds.has(id)) this.selectedDocIds.delete(id);
        else if (this.selectedDocIds.size < 5) this.selectedDocIds.add(id);
        else this.notice = '一次最多结合 5 篇文章素材。';
        this.render();
        return;
      }
      const button = event.target.closest('[data-board-action]');
      if (!button) return;
      const action = button.dataset.boardAction;
      if (action === 'run') this.runFlow();
      else if (action === 'cancel') this.runningAbort?.abort();
      else if (action === 'open-doc') {
        const docId = this.latestCreatedDocId();
        if (docId) this.onOpenDoc?.(docId);
      } else if (action === 'chat') {
        this.onConversation?.(this.avatar?.agentId || 'browser');
      }
    };

    this.render();
  }

  latestCreatedDocId() {
    return this.activeRun?.nodes?.['import-desk']?.output?.documentId || null;
  }

  async runFlow() {
    if (this.runningAbort) return;
    const ids = [...this.selectedDocIds];
    if (!ids.length && !this.context?.text) {
      this.notice = '请先勾选至少 1 篇文章素材（或在写作台导入文章后再试）。';
      this.render();
      return;
    }

    // Clone the fixed graph and inject the selected article IDs into step 1.
    const graph = structuredClone(this.graph);
    const inputNode = graph.nodes.find(node => node.id === 'select-articles');
    if (inputNode) {
      inputNode.config = { ...inputNode.config, documentIds: ids };
    }

    const controller = new AbortController();
    this.runningAbort = controller;
    this.notice = `正在融合 ${ids.length || 1} 篇文章并提炼热词与灵感…`;
    this.render();

    try {
      const finalRun = await executeWorkflow(graph, {
        avatar: this.avatar,
        context: this.context,
        services: this.services,
        signal: controller.signal,
        onUpdate: snapshot => {
          this.activeRun = snapshot;
          this.render();
        },
      });
      this.activeRun = finalRun;
      this.runStore.save(finalRun);
      this.notice = finalRun.status === 'succeeded'
        ? '看山灵感总结已生成并同步到写作台！'
        : finalRun.error || '生成未完成，请稍后重试。';
    } catch (error) {
      this.notice = error.message || '执行失败，请检查后端连接。';
    } finally {
      this.runningAbort = null;
      this.render();
      if (this.activeRun?.status === 'succeeded') {
        this.host?.querySelector('[data-board-results]')?.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  wires() {
    const graph = this.graph;
    return graph.edges.map(raw => {
      const edge = normalizeEdge(graph, raw);
      if (!edge) return '';
      const source = graph.nodes.find(node => node.id === edge.from);
      const target = graph.nodes.find(node => node.id === edge.to);
      if (!source || !target) return '';
      const x = source.x + nodeWidth;
      const y = source.y + connectorY;
      const endX = target.x;
      const endY = target.y + connectorY;
      const curve = Math.max(28, Math.abs(endX - x) / 2);
      const runState = this.activeRun?.nodes?.[edge.from]?.status ?? '';
      return `<path class="mini-wire-${runState}" d="M${x} ${y} C${x + curve} ${y} ${endX - curve} ${endY} ${endX} ${endY}"/>`;
    }).join('');
  }

  nodeMarkup(node) {
    const mod = moduleOf(node.type);
    if (!mod) return '';
    const runRecord = this.activeRun?.nodes?.[node.id];
    const status = runRecord?.status ?? '';
    const title = node.title || mod.label;
    const isHotwordNode = node.id === 'hot-keywords';
    const hotwords = isHotwordNode ? this.previewHotwords() : [];
    const statusText = runRecord
      ? `${STATUS_LABELS[status] || status}${Number.isFinite(runRecord.elapsedMs) ? ` · ${runRecord.elapsedMs}ms` : ''}`
      : '固定步骤';

    return `<section class="mini-board-node mini-fixed-node" data-board-node="${e(node.id)}" data-category="${mod.category}"
      data-status="${e(status)}" style="left:${node.x}px;top:${node.y}px">
      <div class="mini-board-node-title mini-fixed-title">
        <span class="mini-workflow-node-icon">${icon(mod.icon)}</span>
        <span class="mini-board-node-heading"><strong>${e(title)}</strong><small>${e(mod.label)}</small></span>
      </div>
      ${isHotwordNode ? `<div class="mini-hotword-box" aria-label="提取的热词">${hotwords.length
        ? hotwords.slice(0, 8).map(word => `<span class="mini-hotword-chip">#${e(word)}</span>`).join('')
        : '<span class="mini-hotword-empty">选文章后自动露出热词</span>'}</div>` : ''}
      <div class="mini-node-status" data-status="${e(status)}">${e(runRecord?.error ? `失败：${runRecord.error}` : statusText)}</div>
    </section>`;
  }

  resultMarkup() {
    const run = this.activeRun;
    if (!run) return '';
    const summaryNode = run.nodes?.['kanshan-summary'] ?? run.nodes?.['cross-summary'];
    const hotwords = run.nodes?.['hot-keywords']?.output;
    const receipt = run.nodes?.['import-desk']?.output;
    const summaryText = typeof summaryNode?.output === 'string' ? summaryNode.output : '';
    const provenanceText = receipt?.provenance ? formatProvenance(receipt.provenance) : '';

    return `<section class="mini-creator-result">
      <div class="mini-creator-result-head">
        <h3>看山灵感总结</h3>
        ${provenanceText ? `<span class="mini-provenance">${e(provenanceText)}</span>` : ''}
      </div>
      ${Array.isArray(hotwords) && hotwords.length ? `<div class="mini-hotword-strip" aria-label="本次核心热词">
        <span class="mini-hotword-label">核心热词：</span>
        ${hotwords.map(word => `<span class="mini-hotword-chip">#${e(word)}</span>`).join('')}
      </div>` : ''}
      ${summaryText
        ? `<pre class="mini-result-markdown">${e(summaryText)}</pre>`
        : `<p>${e(run.error || '正在生成灵感总结…')}</p>`}
    </section>`;
  }

  render() {
    if (!this.host) return;
    this.ensureDefaultSelection();
    const docs = this.availableDocs();
    const createdDocId = this.latestCreatedDocId();

    this.host.innerHTML = `<section class="mini-creator-picker" aria-label="选择要结合的文章素材">
      <div class="mini-creator-picker-head">
        <strong>选择文章素材（已选 ${this.selectedDocIds.size} 篇，支持多篇结合）</strong>
        <div class="mini-creator-actions" role="group" aria-label="核心操作">
          <button type="button" class="knowledge-primary" data-board-action="${this.runningAbort ? 'cancel' : 'run'}">
            ${this.runningAbort ? '停止生成' : '一键生成灵感'}
          </button>
          <button type="button" class="knowledge-secondary" data-board-action="open-doc" ${createdDocId ? '' : 'disabled'}>
            在写作台打开
          </button>
          <button type="button" class="knowledge-secondary" data-board-action="chat">
            打开共享对话
          </button>
        </div>
      </div>
      <div class="mini-doc-chips">
        ${docs.length ? docs.slice(0, 14).map(doc => `
          <button type="button" class="mini-doc-chip" data-doc-toggle="${e(doc.id)}" aria-pressed="${this.selectedDocIds.has(doc.id)}">
            ${this.selectedDocIds.has(doc.id) ? '✓ ' : '＋ '}${e(doc.title)}
          </button>`).join('')
          : '<p class="mini-doc-empty">写作台还没有文章，请先从知识星球、书墙或 Chrome 插件导入 1 篇以上文章。</p>'}
      </div>
      ${this.notice ? `<p class="mini-creator-notice" role="status">${e(this.notice)}</p>` : ''}
    </section>
    <section class="mini-workflow-canvas mini-fixed-canvas" aria-label="固定创作工作流">
      <div class="mini-board-scroll" tabindex="0">
        <div class="mini-board-plane" style="width:${boardWidth}px;height:${boardHeight}px">
          <svg class="mini-board-wires" aria-hidden="true" width="${boardWidth}" height="${boardHeight}">${this.wires()}</svg>
          ${this.graph.nodes.map(node => this.nodeMarkup(node)).join('')}
        </div>
      </div>
    </section>
    <div class="mini-board-results" data-board-results ${this.activeRun ? '' : 'hidden'}>${this.resultMarkup()}</div>`;
  }
}
