import { icon } from '../ui/icons.js';
import { escapeText as e } from '../ui/WorkspacePanel.js';
import { formatProvenance } from './BlockWorkflowBridge.js';
import { executeWorkflow, normalizeEdge } from './MiniMeWorkflowEngine.js';
import { localKeywords, moduleOf, portsOf } from './MiniMeWorkflowNodes.js';

const nodeWidth = 204;
const promptNodeWidth = 280;
const boardWidth = 1100;
const boardHeight = 360;
const connectorY = 58;
const widthOfNode = node => (node?.type === 'prompt' ? promptNodeWidth : nodeWidth);

const STATUS_LABELS = {
  pending: '待执行',
  running: '生成中…',
  succeeded: '已完成',
  failed: '执行失败',
  skipped: '已跳过',
  cancelled: '已取消',
};

const PROMPT_PRESETS = [
  { label: '知乎高赞体', text: '用知乎高赞回答风格输出：先抛一个反常识结论，再分 3 点展开论证，最后附 2 个吸引点击的标题。' },
  { label: '反常识洞察', text: '找出所选文章之间最意想不到的 3 个隐秘连接或反常识观点，每条给出可验证的论据。' },
  { label: '跨领域类比', text: '把核心概念迁移到完全不同的领域做类比拆解，产出 1 份可直接发布的灵感提纲。' },
  { label: '结构化大纲', text: '提炼结构化写作大纲（核心论点、分论点、案例位、金句收尾），控制在 400 字以内。' },
];

function softRopePath(x1, y1, x2, y2) {
  const mx = (x1 + x2) / 2;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const sag = Math.max(26, Math.min(64, dist * 0.24));
  const my = Math.max(y1, y2) + sag;
  // Midpoint on quadratic Bézier at t=0.5: 0.25*P0 + 0.5*P1 + 0.25*P2
  const midX = 0.25 * x1 + 0.5 * mx + 0.25 * x2;
  const midY = 0.25 * y1 + 0.5 * my + 0.25 * y2;
  return { d: `M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}`, midX, midY };
}

export class MiniMeWorkflowBoard {
  constructor({ flowProvider, runStore, services, onOpenDoc, onConversation }) {
    Object.assign(this, {
      flowProvider,
      runStore,
      services,
      onOpenDoc,
      onConversation,
      contexts: new Map(),
      graphs: new Map(),
      prompts: new Map(),
      selectedDocIds: new Set(),
      boardMemoryCards: new Map(),
      lastDroppedDocId: null,
      dropAnimTimer: 0,
      activeRun: null,
      runningAbort: null,
      notice: '',
    });
  }

  get avatar() { return this.flowProvider(this.avatarId); }
  get graph() {
    if (!this.avatarId) return { nodes: [], edges: [] };
    if (!this.graphs.has(this.avatarId)) {
      const base = this.avatar?.workflow ?? { nodes: [], edges: [] };
      this.graphs.set(this.avatarId, structuredClone(base));
    }
    return this.graphs.get(this.avatarId);
  }
  get context() { return this.contexts.get(this.avatarId); }
  get customPrompt() { return this.prompts.get(this.avatarId) ?? ''; }
  set customPrompt(value) { this.prompts.set(this.avatarId, value); }

  resetGraph() {
    if (!this.avatarId) return;
    const base = this.avatar?.workflow ?? { nodes: [], edges: [] };
    this.graphs.set(this.avatarId, structuredClone(base));
    this.notice = '已恢复默认软连接与节点位置。';
    this.render();
  }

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

  addMemoryCard(payload) {
    if (!payload?.document_id) return;
    if (!this.selectedDocIds.has(payload.document_id) && this.selectedDocIds.size >= 5) {
      this.notice = '一次最多结合 5 篇文章素材，请先取消一篇再拖入。';
      this.render();
      return;
    }
    this.selectedDocIds.add(payload.document_id);
    this.boardMemoryCards.set(payload.document_id, payload);
    this.lastDroppedDocId = payload.document_id;
    clearTimeout(this.dropAnimTimer);
    this.dropAnimTimer = setTimeout(() => {
      this.lastDroppedDocId = null;
      this.host?.querySelectorAll('.is-just-dropped, .is-card-received')
        .forEach(el => el.classList.remove('is-just-dropped', 'is-card-received'));
    }, 950);
    this.notice = `已将《${payload.title || '文章'}》记忆地图卡片放入白板！`;
    this.render();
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

  disconnectEdge(edgeIndex) {
    const graph = this.graph;
    if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= graph.edges.length) return;
    graph.edges.splice(edgeIndex, 1);
    this.notice = '已拆开该段软连接；可从节点右侧圆点拖向另一节点左侧圆点重新连线。';
    this.render();
  }

  connectNodes(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    const graph = this.graph;
    const source = graph.nodes.find(n => n.id === fromId);
    const target = graph.nodes.find(n => n.id === toId);
    if (!source || !target) return;
    const exists = graph.edges.some(raw => {
      const edge = normalizeEdge(graph, raw);
      return edge && edge.from === fromId && edge.to === toId;
    });
    if (exists) {
      this.notice = '这两个节点之间已经连上线了。';
      this.render();
      return;
    }
    const outPorts = portsOf(source.type)?.outputs ?? [];
    const inPorts = portsOf(target.type)?.inputs ?? [];
    const fromPort = outPorts[0]?.name || 'output';
    const toPort = inPorts[0]?.name || 'input';
    graph.edges.push({ from: fromId, fromPort, to: toId, toPort });
    this.notice = `已软连接「${source.title || source.id}」→「${target.title || target.id}」。`;
    this.render();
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
      const cut = event.target.closest('[data-disconnect-edge]');
      if (cut) {
        event.stopPropagation();
        this.disconnectEdge(Number(cut.dataset.disconnectEdge));
        return;
      }
      const preset = event.target.closest('[data-prompt-preset]');
      if (preset) {
        const text = preset.dataset.promptPreset || '';
        this.customPrompt = text;
        const textarea = host.querySelector('[data-custom-prompt]');
        if (textarea) { textarea.value = text; textarea.focus(); }
        return;
      }
      const removeCard = event.target.closest('[data-remove-memory-card]');
      if (removeCard) {
        const id = removeCard.dataset.removeMemoryCard;
        this.boardMemoryCards.delete(id);
        this.selectedDocIds.delete(id);
        this.render();
        return;
      }
      const chip = event.target.closest('[data-doc-toggle]');
      if (chip) {
        const id = chip.dataset.docToggle;
        if (this.selectedDocIds.has(id)) {
          this.selectedDocIds.delete(id);
          this.boardMemoryCards.delete(id);
        } else if (this.selectedDocIds.size < 5) this.selectedDocIds.add(id);
        else this.notice = '一次最多结合 5 篇文章素材。';
        this.render();
        return;
      }
      const button = event.target.closest('[data-board-action]');
      if (!button) return;
      const action = button.dataset.boardAction;
      if (action === 'run') this.runFlow();
      else if (action === 'cancel') this.runningAbort?.abort();
      else if (action === 'reset-wires') this.resetGraph();
      else if (action === 'open-doc') {
        const docId = this.latestCreatedDocId();
        if (docId) this.onOpenDoc?.(docId);
      } else if (action === 'chat') {
        this.onConversation?.(this.avatar?.agentId || 'browser');
      }
    };

    host.oninput = event => {
      if (event.target.matches('[data-custom-prompt]')) {
        this.customPrompt = event.target.value;
      }
    };

    host.onpointerdown = event => {
      // 1) Drag from output port to connect a soft rope
      const outPort = event.target.closest('[data-port-out]');
      if (outPort) {
        event.preventDefault();
        const fromId = outPort.dataset.portOut;
        const plane = host.querySelector('.mini-board-plane');
        const svg = host.querySelector('.mini-board-wires');
        if (!plane || !svg) return;
        const source = this.graph.nodes.find(n => n.id === fromId);
        if (!source) return;
        const startX = source.x + widthOfNode(source);
        const startY = source.y + connectorY;
        const draft = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        draft.setAttribute('class', 'mini-rope-draft');
        svg.append(draft);

        const move = ev => {
          const rect = plane.getBoundingClientRect();
          const x2 = ev.clientX - rect.left;
          const y2 = ev.clientY - rect.top;
          draft.setAttribute('d', softRopePath(startX, startY, x2, y2).d);
        };
        const up = ev => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          draft.remove();
          const targetEl = document.elementFromPoint(ev.clientX, ev.clientY);
          const inNode = targetEl?.closest('[data-port-in], [data-board-node]');
          const toId = inNode?.dataset.portIn || inNode?.dataset.boardNode;
          if (toId && toId !== fromId) this.connectNodes(fromId, toId);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        return;
      }

      // 2) Drag a node by its title bar — soft ropes flex live!
      const titleBar = event.target.closest('.mini-board-node-title');
      if (titleBar) {
        const nodeEl = titleBar.closest('[data-board-node]');
        const nodeId = nodeEl?.dataset.boardNode;
        const node = this.graph.nodes.find(n => n.id === nodeId);
        if (!node) return;
        event.preventDefault();
        const startX = event.clientX;
        const startY = event.clientY;
        const origX = node.x;
        const origY = node.y;
        nodeEl.classList.add('is-dragging-node');

        const move = ev => {
          node.x = Math.max(8, Math.min(boardWidth - widthOfNode(node) - 8, Math.round(origX + (ev.clientX - startX))));
          node.y = Math.max(8, Math.min(boardHeight - 115, Math.round(origY + (ev.clientY - startY))));
          nodeEl.style.left = `${node.x}px`;
          nodeEl.style.top = `${node.y}px`;
          const svg = host.querySelector('.mini-board-wires');
          if (svg) svg.innerHTML = this.wires();
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          nodeEl.classList.remove('is-dragging-node');
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }
    };

    const isMemoryDrag = event => [...(event.dataTransfer?.types || [])].includes('application/x-hackson-memory');
    host.ondragover = event => {
      if (!isMemoryDrag(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      host.querySelector('.mini-workflow-canvas')?.classList.add('is-drop-target');
    };
    host.ondragleave = event => {
      if (!host.contains(event.relatedTarget)) {
        host.querySelector('.mini-workflow-canvas')?.classList.remove('is-drop-target');
      }
    };
    host.ondrop = event => {
      host.querySelector('.mini-workflow-canvas')?.classList.remove('is-drop-target');
      if (!isMemoryDrag(event)) return;
      event.preventDefault();
      try {
        const payload = JSON.parse(event.dataTransfer.getData('application/x-hackson-memory'));
        this.addMemoryCard(payload);
      } catch { /* Ignore invalid drop payload. */ }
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
      this.notice = '请先勾选至少 1 篇文章素材（或从刘看山记忆口袋拖入记忆地图卡片）。';
      this.render();
      return;
    }

    const graph = structuredClone(this.graph);
    const inputNode = graph.nodes.find(node => node.id === 'select-articles');
    if (inputNode) {
      inputNode.config = { ...inputNode.config, documentIds: ids };
    }
    const promptText = this.customPrompt.trim();
    if (promptText) {
      const promptNode = graph.nodes.find(node =>
        node.id === 'kanshan-summary' || node.id === 'cross-summary' || node.type === 'prompt' || node.type === 'llm'
      );
      if (promptNode) {
        const basePrompt = promptNode.config?.userPrompt || promptNode.config?.prompt || '';
        promptNode.config = {
          ...promptNode.config,
          userPrompt: `${basePrompt}\n\n【用户自定义 Prompt 指令（请优先按此要求组织输出）】\n${promptText}`.trim(),
        };
      }
    }

    const controller = new AbortController();
    this.runningAbort = controller;
    this.notice = promptText
      ? `正在按你的 Prompt 指令融合 ${ids.length || 1} 篇文章生成结果…`
      : `正在融合 ${ids.length || 1} 篇文章并提炼热词与灵感…`;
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
        ? '看山灵感总结已生成！'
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
    return graph.edges.map((raw, index) => {
      const edge = normalizeEdge(graph, raw);
      if (!edge) return '';
      const source = graph.nodes.find(node => node.id === edge.from);
      const target = graph.nodes.find(node => node.id === edge.to);
      if (!source || !target) return '';
      const x1 = source.x + widthOfNode(source);
      const y1 = source.y + connectorY;
      const x2 = target.x;
      const y2 = target.y + connectorY;
      const { d, midX, midY } = softRopePath(x1, y1, x2, y2);
      const runState = this.activeRun?.nodes?.[edge.from]?.status ?? '';
      return `<g class="mini-rope-group" data-disconnect-edge="${index}">
        <path class="mini-rope-hit" d="${d}"/>
        <path class="mini-soft-rope mini-wire-${runState}" d="${d}"/>
        <g class="mini-rope-cut" transform="translate(${midX.toFixed(1)}, ${midY.toFixed(1)})">
          <circle r="11"/>
          <text text-anchor="middle" dominant-baseline="central">✂</text>
        </g>
      </g>`;
    }).join('');
  }

  nodeMarkup(node) {
    const mod = moduleOf(node.type);
    if (!mod) return '';
    const runRecord = this.activeRun?.nodes?.[node.id];
    const status = runRecord?.status ?? '';
    const title = node.title || mod.label;
    const isHotwordNode = node.id === 'hot-keywords';
    const isPromptNode = node.type === 'prompt';
    const isInputNode = node.id === 'select-articles';
    const hotwords = isHotwordNode ? this.previewHotwords() : [];
    const statusText = runRecord
      ? `${STATUS_LABELS[status] || status}${Number.isFinite(runRecord.elapsedMs) ? ` · ${runRecord.elapsedMs}ms` : ''}`
      : '可拖动 · 可拆连线';
    const ports = portsOf(node.type);
    const hasIn = (ports?.inputs?.length ?? 0) > 0;
    const hasOut = (ports?.outputs?.length ?? 0) > 0;
    const receivedClass = isInputNode && this.lastDroppedDocId ? ' is-card-received' : '';
    const promptClass = isPromptNode ? ' mini-prompt-node' : '';

    return `<section class="mini-board-node mini-fixed-node${receivedClass}${promptClass}" data-board-node="${e(node.id)}" data-category="${mod.category}"
      data-status="${e(status)}" style="left:${node.x}px;top:${node.y}px">
      ${hasIn ? `<button type="button" class="mini-port mini-port-in" data-port-in="${e(node.id)}" aria-label="输入接口" title="拖入连线到此节点"></button>` : ''}
      ${hasOut ? `<button type="button" class="mini-port mini-port-out" data-port-out="${e(node.id)}" aria-label="输出接口" title="按住拖出软连接到下一节点"></button>` : ''}
      <div class="mini-board-node-title mini-fixed-title" title="按住拖动节点位置">
        <span class="mini-workflow-node-icon">${icon(mod.icon)}</span>
        <span class="mini-board-node-heading"><strong>${e(title)}</strong><small>${e(mod.label)}</small></span>
      </div>
      ${isHotwordNode ? `<div class="mini-hotword-box" aria-label="提取的热词">${hotwords.length
        ? hotwords.slice(0, 8).map(word => `<span class="mini-hotword-chip">#${e(word)}</span>`).join('')
        : '<span class="mini-hotword-empty">选文章后自动露出热词</span>'}</div>` : ''}
      ${isPromptNode ? `<div class="mini-node-prompt-box">
        <div class="mini-prompt-presets">
          ${PROMPT_PRESETS.map(p => `<button type="button" class="mini-prompt-preset" data-prompt-preset="${e(p.text)}">${e(p.label)}</button>`).join('')}
        </div>
        <textarea data-custom-prompt rows="3" placeholder="输入 Prompt 指令（如：用知乎高赞体输出 3 个反常识观点…）">${e(this.customPrompt)}</textarea>
        <button type="button" class="knowledge-primary mini-node-prompt-run" data-board-action="${this.runningAbort ? 'cancel' : 'run'}">${this.runningAbort ? '停止生成' : '按指令生成'}</button>
      </div>` : ''}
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

    const droppedCards = [...this.boardMemoryCards.values()];
    const memoryCardsMarkup = droppedCards.length
      ? `<div class="mini-board-memory-strip" aria-label="白板中的记忆地图卡片">${droppedCards.map(card => {
          const cells = (Array.isArray(card.cellStates) && card.cellStates.length ? card.cellStates : ['seen', 'seen', 'current', 'unread', 'unread', 'unread']).slice(0, 14);
          const justDropped = card.document_id === this.lastDroppedDocId ? ' is-just-dropped' : '';
          return `<div class="mini-board-memory-card${justDropped}">
            <span class="kanshan-mini-grid" aria-hidden="true">${cells.map(s => `<i data-state="${e(s)}"></i>`).join('')}</span>
            <span class="mini-board-memory-info"><strong>${e(card.title || '记忆地图')}</strong><small>${Number.isFinite(card.totalCount) ? `已读 ${card.seenCount ?? 0}/${card.totalCount} 段` : '整篇记忆地图'}</small></span>
            <button type="button" class="mini-board-memory-remove" data-remove-memory-card="${e(card.document_id)}" aria-label="移出白板">×</button>
          </div>`;
        }).join('')}</div>`
      : `<p class="mini-board-drop-hint">💡 可直接从右下角「刘看山记忆口袋」拖入文章记忆地图卡片 · 点击绳子 ✂ 可拆开连线，拖动节点圆点可重新软连接</p>`;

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
    <section class="mini-workflow-canvas mini-fixed-canvas" aria-label="可拆连线软连接白板">
      <div class="mini-canvas-toolbar">
        ${memoryCardsMarkup}
        <button type="button" class="mini-reset-wires" data-board-action="reset-wires" title="恢复默认连线与节点位置">重置连线</button>
      </div>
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
