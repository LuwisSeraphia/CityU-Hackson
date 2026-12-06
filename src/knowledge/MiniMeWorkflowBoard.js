import { icon } from '../ui/icons.js';
import { escapeText as e } from '../ui/WorkspacePanel.js';
import { formatProvenance } from './BlockWorkflowBridge.js';
import {
  connectWorkflow,
  disconnectWorkflow,
  executeWorkflow,
  normalizeEdge,
  pruneInvalidEdges,
} from './MiniMeWorkflowEngine.js';
import {
  CATEGORIES,
  moduleOf,
  portLabel,
  portsOf,
  structureMarkdown,
  toText,
  workflowModules,
} from './MiniMeWorkflowNodes.js';

const nodeWidth = 186;
const boardWidth = 1800;
const boardHeight = 1200;
const connectorY = 64;
const portSpacing = 27;

const STATUS_LABELS = {
  pending: '等待',
  running: '运行中',
  succeeded: '完成',
  failed: '失败',
  skipped: '已跳过',
  cancelled: '已取消',
};

function formatDataPreview(value) {
  if (value == null) return '（空）';
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value, null, 2); }
  catch { return String(value); }
}

export class MiniMeWorkflowBoard {
  constructor({ avatarStore, runStore, cards, services, onSource, onOpenDoc }) {
    Object.assign(this, {
      avatarStore,
      runStore,
      cards,
      services,
      onSource,
      onOpenDoc,
      contexts: new Map(),
      zoom: 1,
      selected: null,
      inspectorTab: 'config',
      inspectorOpen: false,
      pendingWire: null,
      activeRun: null,
      runningAbort: null,
      notice: '',
      availableModels: ['qwen-plus', 'qwen-flash', 'qwen-turbo', 'qwen-max'],
    });
    this.loadModels();
  }

  async loadModels() {
    try {
      const data = await this.services?.models?.();
      if (Array.isArray(data?.models) && data.models.length) {
        this.availableModels = data.models;
        if (this.host) this.render();
      }
    } catch { /* Keep default model list when offline. */ }
  }

  get avatar() { return this.avatarStore.get(this.avatarId); }
  get graph() { return this.avatar?.workflow ?? { nodes: [], edges: [] }; }
  get context() { return this.contexts.get(this.avatarId); }

  setContext(avatarId, context) {
    if (context) this.contexts.set(avatarId, context);
    else this.contexts.delete(avatarId);
    if (this.avatarId === avatarId && this.host) this.render();
  }

  mount(host, avatarId) {
    this.host = host;
    if (this.avatarId !== avatarId) {
      this.avatarId = avatarId;
      this.selected = null;
      this.inspectorOpen = false;
      this.inspectorTab = 'config';
      this.pendingWire = null;
      this.activeRun = this.runStore.latest(avatarId);
      this.notice = '';
    }
    this.gesture = null;

    host.onclick = event => {
      if (this.suppressClick) { this.suppressClick = false; return; }
      const button = event.target.closest('[data-board-action]');
      if (button) {
        this.act(button.dataset.boardAction, button.dataset.id, button.dataset.port, button.dataset.extra);
      }
    };

    host.ondblclick = event => {
      const nodeEl = event.target.closest('[data-board-node]');
      if (!nodeEl) return;
      this.selected = nodeEl.dataset.boardNode;
      this.inspectorOpen = true;
      this.inspectorTab = 'config';
      this.render();
    };

    host.onchange = event => {
      const target = event.target;
      if (target.matches('[data-run-select]')) {
        const chosen = this.runStore.list(this.avatarId).find(item => item.id === target.value);
        if (chosen) {
          this.activeRun = chosen;
          this.render();
        }
        return;
      }
      if (target.matches('[data-prompt-template-select]')) {
        this.applyPromptTemplate(target.value);
        return;
      }
      if (target.matches('[data-local-file-input]')) {
        this.handleLocalFileUpload(target);
        return;
      }
    };

    host.oninput = event => {
      const field = event.target;
      if (!field.dataset.config) return;
      const node = this.graph.nodes.find(item => item.id === this.selected);
      if (!node) return;
      const key = field.dataset.config;
      if (key === '__title') {
        node.title = field.value.slice(0, 60);
      } else {
        node.config[key] = field.multiple
          ? [...field.selectedOptions].map(option => option.value)
          : field.type === 'checkbox'
            ? field.checked
            : field.type === 'number'
              ? Number(field.value)
              : field.value;
        if (key === 'demo') node.config.ids = [];
      }
      if (node.type === 'prompt' && ['userPrompt', 'systemPrompt', 'variables', 'outputFormat'].includes(key)) {
        pruneInvalidEdges(this.graph);
      }
      this.avatarStore.saveWorkflow(this.avatarId, this.graph);
      if (['demo', 'method', 'mode', 'outputFormat', 'userPrompt', 'variables'].includes(key) || key === '__title') {
        // Re-render canvas node ports/title without losing focus when editing textareas.
        if (key === 'userPrompt' || key === 'variables' || key === '__title') {
          this.refreshCanvasOnly();
        } else {
          this.render();
        }
      }
    };

    host.onpointerdown = event => this.startDrag(event);
    host.onpointermove = event => this.moveDrag(event);
    host.onlostpointercapture = () => {
      if (this.gesture?.node && this.gesture.moved) {
        this.avatarStore.saveWorkflow(this.avatarId, this.graph);
      }
      this.gesture = null;
      host.classList.remove('is-dragging');
    };
    this.render();
  }

  refreshCanvasOnly() {
    const plane = this.host?.querySelector('.mini-board-plane');
    if (!plane) return;
    plane.innerHTML = `<svg class="mini-board-wires" aria-hidden="true" width="${boardWidth}" height="${boardHeight}">${this.wires()}</svg>
      ${this.graph.nodes.map(node => this.nodeMarkup(node)).join('')}
      ${!this.graph.nodes.length ? '<p class="mini-board-empty">添加卡牌开始编排。点击输出端口，再点击目标输入端口连线；双击卡牌打开参数配置。</p>' : ''}`;
  }

  async handleLocalFileUpload(input) {
    const file = input.files?.[0];
    const node = this.graph.nodes.find(item => item.id === this.selected);
    if (!file || !node) return;
    if (file.size > 400_000) {
      this.notice = '本地文本文件不得大于 400 KB。';
      this.render();
      return;
    }
    try {
      const text = await file.text();
      node.config.fileName = file.name;
      node.config.fileText = text.slice(0, 100000);
      node.config.documentId = '';
      this.avatarStore.saveWorkflow(this.avatarId, this.graph);
      this.notice = `已载入本地文件：${file.name}`;
      this.render();
    } catch {
      this.notice = '无法读取该文件。';
      this.render();
    }
  }

  applyPromptTemplate(templateId) {
    const node = this.graph.nodes.find(item => item.id === this.selected);
    const tpl = this.avatarStore.promptTemplates.find(item => item.id === templateId);
    if (!node || !tpl) return;
    node.title = tpl.name;
    node.config = {
      ...node.config,
      systemPrompt: tpl.systemPrompt,
      userPrompt: tpl.userPrompt,
      variables: tpl.variables,
      outputFormat: tpl.outputFormat,
      temperature: tpl.temperature,
      ...(tpl.model ? { model: tpl.model } : {}),
    };
    pruneInvalidEdges(this.graph);
    this.avatarStore.saveWorkflow(this.avatarId, this.graph);
    this.notice = `已套用 Prompt 模板「${tpl.name}」。`;
    this.render();
  }

  startDrag(event) {
    this.suppressClick = false;
    if (!event.isPrimary || event.button !== 0) return;
    const scroller = this.host.querySelector('.mini-board-scroll');
    const handle = event.target.closest('[data-node-handle]');
    if (!handle && !event.target.matches('.mini-board-plane, .mini-board-scroll')) return;
    if (!handle && event.pointerType === 'touch') return;
    const node = this.graph.nodes.find(item => item.id === handle?.dataset.id);
    this.gesture = {
      node,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: node?.x ?? scroller.scrollLeft,
      top: node?.y ?? scroller.scrollTop,
    };
    (handle || scroller).setPointerCapture(event.pointerId);
  }

  moveDrag(event) {
    const drag = this.gesture;
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = this.suppressClick = true;
    this.host.classList.add('is-dragging');
    if (drag.node) {
      const node = drag.node;
      node.x = Math.round(Math.max(12, Math.min(drag.left + dx / this.zoom, boardWidth - nodeWidth - 12)));
      node.y = Math.round(Math.max(12, Math.min(drag.top + dy / this.zoom, boardHeight - 180)));
      const element = this.host.querySelector(`[data-board-node="${CSS.escape(node.id)}"]`);
      if (element) Object.assign(element.style, { left: `${node.x}px`, top: `${node.y}px` });
      const wires = this.host.querySelector('.mini-board-wires');
      if (wires) wires.innerHTML = this.wires();
    } else {
      const scroll = this.host.querySelector('.mini-board-scroll');
      scroll.scrollLeft = drag.left - dx;
      scroll.scrollTop = drag.top - dy;
    }
  }

  async runBoard({ retryFailedOnly = false } = {}) {
    if (this.runningAbort) return;
    const controller = new AbortController();
    this.runningAbort = controller;
    this.notice = retryFailedOnly ? '正在重新执行失败节点…' : '正在执行工作流…';
    this.render();

    try {
      const finalRun = await executeWorkflow(this.graph, {
        avatar: this.avatar,
        context: this.context,
        services: this.services,
        signal: controller.signal,
        previousRun: retryFailedOnly ? this.activeRun : null,
        retryFailedOnly,
        onUpdate: snapshot => {
          this.activeRun = snapshot;
          this.render();
        },
      });
      this.activeRun = finalRun;
      this.runStore.save(finalRun);
      this.notice = finalRun.status === 'succeeded'
        ? `执行完成（${finalRun.elapsedMs} ms${finalRun.usage?.total_tokens ? ` · ${finalRun.usage.total_tokens} tokens` : ''}）。`
        : finalRun.error || '执行未完成。';
    } catch (error) {
      this.notice = error.message || '工作流校验失败。';
    } finally {
      this.runningAbort = null;
      this.render();
      if (this.activeRun?.outputs?.length) {
        this.host?.querySelector('[data-board-results]')?.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  act(action, id, port, extra) {
    this.notice = '';
    if (action === 'source') {
      const card = this.context?.id === id ? this.context : this.sourceCards?.get(id);
      if (card?.documentId) this.onSource?.(card);
      return;
    }
    if (action === 'open-doc') {
      if (id) this.onOpenDoc?.(id);
      return;
    }
    if (action === 'run') {
      this.runBoard({ retryFailedOnly: false });
      return;
    }
    if (action === 'retry-failed') {
      this.runBoard({ retryFailedOnly: true });
      return;
    }
    if (action === 'cancel') {
      this.runningAbort?.abort();
      this.notice = '正在取消运行…';
      this.render();
      return;
    }

    const graph = this.graph;
    const node = graph.nodes.find(item => item.id === id);

    if (action === 'select') {
      if (this.selected === id && this.inspectorOpen) {
        this.inspectorOpen = false;
        this.selected = null;
      } else {
        this.selected = id;
        this.inspectorOpen = true;
      }
    }
    if (action === 'inspect-io') {
      this.selected = id;
      this.inspectorOpen = true;
      this.inspectorTab = 'io';
    }
    if (action === 'tab') {
      this.inspectorTab = id;
    }
    if (action === 'close') {
      this.selected = null;
      this.inspectorOpen = false;
    }
    if (action === 'zoom') this.zoom = Math.max(0.5, Math.min(1.5, Math.round((this.zoom + Number(id)) * 100) / 100));
    if (action === 'fit') this.zoom = 1;
    if (action === 'out') {
      const same = this.pendingWire?.from === id && this.pendingWire?.fromPort === port;
      this.pendingWire = same ? null : { from: id, fromPort: port };
      if (this.pendingWire) this.notice = '请点击目标节点的输入端口完成连线。';
    }

    let changed = false;
    if (action === 'in') {
      if (!this.pendingWire) this.notice = '请先点击上游卡牌的输出端口。';
      else {
        try {
          connectWorkflow(graph, {
            from: this.pendingWire.from,
            fromPort: this.pendingWire.fromPort,
            to: id,
            toPort: port,
          });
          this.pendingWire = null;
          changed = true;
        } catch (error) { this.notice = error.message; }
      }
    }
    if (action === 'add') {
      const type = this.host.querySelector('[data-board-module]')?.value;
      const mod = moduleOf(type);
      if (mod) {
        const scroll = this.host.querySelector('.mini-board-scroll');
        const originX = Math.max(24, Math.round((scroll?.scrollLeft ?? 0) / this.zoom + 24));
        const originY = Math.max(24, Math.round((scroll?.scrollTop ?? 0) / this.zoom + 24));
        const visibleRight = Math.min(boardWidth, ((scroll?.clientWidth ?? 900) + (scroll?.scrollLeft ?? 0)) / this.zoom);
        const columns = Math.max(1, Math.floor((visibleRight - originX) / 212));
        let position;
        for (let index = 0; index <= graph.nodes.length; index++) {
          const x = Math.min(boardWidth - nodeWidth - 12, originX + (index % columns) * 212);
          const y = Math.min(boardHeight - 180, originY + Math.floor(index / columns) * 150);
          if (!graph.nodes.some(item => Math.abs(item.x - x) < 194 && Math.abs(item.y - y) < 134)) {
            position = { x, y };
            break;
          }
        }
        const item = {
          id: crypto.randomUUID(),
          type,
          ...(position ?? { x: originX, y: originY }),
          config: structuredClone(mod.defaults ?? {}),
        };
        graph.nodes.push(item);
        this.selected = item.id;
        this.inspectorOpen = true;
        this.inspectorTab = 'config';
        changed = true;
      }
    }
    if (action === 'remove' && node) {
      graph.nodes = graph.nodes.filter(item => item !== node);
      graph.edges = graph.edges.filter(edge => edge.from !== id && edge.to !== id);
      if (this.pendingWire?.from === id) this.pendingWire = null;
      this.selected = null;
      this.inspectorOpen = false;
      changed = true;
    }
    if (action === 'disconnect') {
      disconnectWorkflow(graph, id, port, extra);
      changed = true;
    }
    if (action === 'insert-var' && node && node.type === 'prompt') {
      const token = `{{input.${port}}}`;
      node.config.userPrompt = `${node.config.userPrompt ?? ''}${node.config.userPrompt ? '\n' : ''}${token}`;
      const vars = new Set(String(node.config.variables ?? '').split(/[,，\s]+/).filter(Boolean));
      vars.add(port);
      node.config.variables = [...vars].join(',');
      changed = true;
    }
    if (action === 'save-prompt-template' && node && node.type === 'prompt') {
      try {
        const name = (node.title || '').trim() || `Prompt 模板 ${this.avatarStore.promptTemplates.length + 1}`;
        this.avatarStore.savePromptTemplate({
          name,
          systemPrompt: node.config.systemPrompt,
          userPrompt: node.config.userPrompt,
          variables: node.config.variables,
          outputFormat: node.config.outputFormat,
          temperature: node.config.temperature,
          model: node.config.model,
        });
        this.notice = `已保存 Prompt 模板「${name}」。`;
      } catch (error) {
        this.notice = error.message;
      }
    }
    if (action === 'clear-context') this.setContext(this.avatarId, null);

    if (changed) {
      this.avatarStore.saveWorkflow(this.avatarId, graph);
    }
    this.render();
  }

  wires() {
    const graph = this.graph;
    return graph.edges.map(raw => {
      const edge = normalizeEdge(graph, raw);
      if (!edge) return '';
      const source = graph.nodes.find(node => node.id === edge.from);
      const target = graph.nodes.find(node => node.id === edge.to);
      if (!source || !target) return '';
      const outIndex = Math.max(0, portsOf(source).outputs.findIndex(item => item.name === edge.fromPort));
      const inIndex = Math.max(0, portsOf(target).inputs.findIndex(item => item.name === edge.toPort));
      const x = source.x + nodeWidth;
      const y = source.y + connectorY + outIndex * portSpacing;
      const endX = target.x;
      const endY = target.y + connectorY + inIndex * portSpacing;
      const curve = Math.max(36, Math.abs(endX - x) / 2);
      const runState = this.activeRun?.nodes?.[edge.from]?.status ?? '';
      return `<path class="mini-wire-${runState}" d="M${x} ${y} C${x + curve} ${y} ${endX - curve} ${endY} ${endX} ${endY}"/>`;
    }).join('');
  }

  nodeMarkup(node) {
    const mod = moduleOf(node.type);
    if (!mod) return '';
    const { inputs, outputs } = portsOf(node);
    const runRecord = this.activeRun?.nodes?.[node.id];
    const status = runRecord?.status ?? '';
    const title = node.title || mod.label;
    const isConnected = portName => this.graph.edges.some(raw => {
      const edge = normalizeEdge(this.graph, raw);
      return edge && edge.to === node.id && edge.toPort === portName;
    });
    const meta = runRecord ? [
      STATUS_LABELS[status] || status,
      Number.isFinite(runRecord.elapsedMs) ? `${runRecord.elapsedMs}ms` : '',
      runRecord.usage?.total_tokens ? `${runRecord.usage.total_tokens} tok` : '',
    ].filter(Boolean).join(' · ') : '';

    return `<section class="mini-board-node" data-board-node="${e(node.id)}" data-category="${mod.category}"
      data-selected="${node.id === this.selected}" data-status="${e(status)}"
      style="left:${node.x}px;top:${node.y}px" title="双击打开参数配置">
      <button class="mini-board-node-title" type="button" data-board-action="select" data-node-handle data-id="${e(node.id)}"
        aria-pressed="${node.id === this.selected}">
        <span class="mini-workflow-node-icon">${icon(mod.icon)}</span>
        <span class="mini-board-node-heading"><strong>${e(title)}</strong><small>${e(mod.label)}</small></span>
      </button>
      <div class="mini-board-ports">
        <div>${inputs.map(input => `<button type="button" data-board-action="in" data-id="${e(node.id)}" data-port="${e(input.name)}"
          data-linked="${isConnected(input.name)}" title="${e(input.label)}（${e(input.accepts.map(portLabel).join('/'))}）"
          aria-label="${e(title)}输入：${e(input.label)}"><i></i>${e(input.label)}</button>`).join('')}</div>
        <div>${outputs.map(output => `<button type="button" data-board-action="out" data-id="${e(node.id)}" data-port="${e(output.name)}"
          aria-pressed="${this.pendingWire?.from === node.id && this.pendingWire?.fromPort === output.name}"
          title="${e(output.label)}（${e(portLabel(output.type))}）"
          aria-label="${e(title)}输出：${e(output.label)}">${e(output.label)}<i></i></button>`).join('')}</div>
      </div>
      ${meta ? `<button type="button" class="mini-node-status" data-board-action="inspect-io" data-id="${e(node.id)}" data-status="${e(status)}">${e(meta)}</button>` : ''}
    </section>`;
  }

  fieldMarkup(node, field) {
    const mod = moduleOf(node.type);
    const config = { ...mod.defaults, ...node.config };
    const value = config[field.key];
    if (field.kind === 'textarea') {
      return `<label>${e(field.label)}<textarea data-config="${e(field.key)}" rows="${field.rows || 3}" maxlength="${field.max || 4000}">${e(value ?? '')}</textarea></label>`;
    }
    if (field.kind === 'text') {
      return `<label>${e(field.label)}<input type="text" data-config="${e(field.key)}" maxlength="${field.max || 500}" placeholder="${e(field.placeholder ?? '')}" value="${e(value ?? '')}"></label>`;
    }
    if (field.kind === 'number') {
      return `<label>${e(field.label)}<input type="number" data-config="${e(field.key)}" min="${field.min ?? 0}" max="${field.max ?? 100}" step="${field.step ?? 1}" value="${e(value ?? '')}"></label>`;
    }
    if (field.kind === 'checkbox') {
      return `<label class="mini-board-check"><input type="checkbox" data-config="${e(field.key)}" ${value ? 'checked' : ''}>${e(field.label)}</label>`;
    }
    if (field.kind === 'select') {
      return `<label>${e(field.label)}<select data-config="${e(field.key)}">${field.options.map(([optVal, optLabel]) =>
        `<option value="${e(optVal)}" ${String(value) === String(optVal) ? 'selected' : ''}>${e(optLabel)}</option>`).join('')}</select></label>`;
    }
    if (field.kind === 'model') {
      const models = [...new Set([this.avatar?.defaultModel, ...this.availableModels, value].filter(Boolean))];
      return `<label>${e(field.label)}<select data-config="${e(field.key)}">
        <option value="" ${!value ? 'selected' : ''}>跟随分身默认（${e(this.avatar?.defaultModel || 'qwen-plus')}）</option>
        ${models.map(model => `<option value="${e(model)}" ${value === model ? 'selected' : ''}>${e(model)}</option>`).join('')}
      </select></label>`;
    }
    if (field.kind === 'desk-document') {
      const docs = this.services?.desk?.list?.() ?? [];
      return `<label>${e(field.label)}<select data-config="${e(field.key)}">
        <option value="" ${!value ? 'selected' : ''}>自动（写作台发送内容 / 当前打开文档）</option>
        ${docs.map(doc => `<option value="${e(doc.id)}" ${value === doc.id ? 'selected' : ''}>${e(doc.title)}</option>`).join('')}
      </select></label>`;
    }
    if (field.kind === 'library-document') {
      const docs = this.services?.library?.list?.() ?? [];
      return `<label>${e(field.label)}<select data-config="${e(field.key)}">
        <option value="" ${!value ? 'selected' : ''}>选择知识库资料…</option>
        ${docs.map(doc => `<option value="${e(doc.id)}" ${value === doc.id ? 'selected' : ''}>${e(doc.title)}</option>`).join('')}
      </select></label>`;
    }
    if (field.kind === 'file') {
      return `<label>${e(field.label)}<input type="file" data-local-file-input accept=".md,.markdown,.txt,text/plain,text/markdown">${config.fileName ? `<small>已载入：${e(config.fileName)}（${(config.fileText || '').length} 字）</small>` : ''}</label>`;
    }
    if (field.kind === 'cards') {
      const cards = this.cards.list(Boolean(config.demo));
      return cards.length
        ? `<label>${e(field.label)}<select data-config="ids" multiple size="5">${cards.map(card =>
          `<option value="${e(card.id)}" ${config.ids?.includes(card.id) ? 'selected' : ''}>${e(card.title)}</option>`).join('')}</select></label>`
        : '<p>暂无知识卡，可勾选「使用示例卡」试跑。</p>';
    }
    if (field.kind === 'prompt-template') {
      return `<div class="mini-prompt-template-bar">
        <label>套用模板<select data-prompt-template-select>
          <option value="">选择 Prompt 模板…</option>
          ${this.avatarStore.promptTemplates.map(tpl => `<option value="${e(tpl.id)}">${e(tpl.name)}</option>`).join('')}
        </select></label>
        <div class="mini-var-chips" aria-label="快捷插入变量">
          <span>插入变量：</span>
          ${['article', 'articleA', 'articleB', 'styleGuide', 'topic', 'knowledge', 'previousOutput', 'structure'].map(name =>
            `<button type="button" data-board-action="insert-var" data-id="${e(node.id)}" data-port="${name}">{{input.${name}}}</button>`).join('')}
        </div>
        <button type="button" class="knowledge-secondary" data-board-action="save-prompt-template" data-id="${e(node.id)}">存为新 Prompt 模板</button>
      </div>`;
    }
    return '';
  }

  inspector(node) {
    if (!node || !this.inspectorOpen) return '';
    const mod = moduleOf(node.type);
    const { inputs, outputs } = portsOf(node);
    const runRecord = this.activeRun?.nodes?.[node.id];

    const configPane = `
      <label>节点显示名称<input type="text" data-config="__title" maxlength="60" placeholder="${e(mod.label)}" value="${e(node.title ?? '')}"></label>
      ${mod.description ? `<p class="mini-inspector-desc">${e(mod.description)}</p>` : ''}
      ${mod.fields.map(field => this.fieldMarkup(node, field)).join('')}
      <dl>
        ${inputs.map(input => {
          const links = this.graph.edges
            .map(raw => normalizeEdge(this.graph, raw))
            .filter(edge => edge && edge.to === node.id && edge.toPort === input.name);
          return `<dt>${e(input.label)}输入 · ${e(input.accepts.map(portLabel).join(' / '))}</dt>
            <dd>${links.length ? links.map(link => {
              const source = this.graph.nodes.find(item => item.id === link.from);
              const label = source ? (source.title || moduleOf(source.type)?.label) : link.from;
              return `<span>${e(label)} <button type="button" data-board-action="disconnect" data-id="${e(node.id)}" data-port="${e(input.name)}" data-extra="${e(link.from)}">断开</button></span>`;
            }).join(' ') : '未连接'}</dd>`;
        }).join('')}
        ${outputs.map(output => `<dt>输出 · ${e(output.label)}</dt><dd>${e(portLabel(output.type))}</dd>`).join('')}
      </dl>
      <button type="button" class="knowledge-danger" data-board-action="remove" data-id="${e(node.id)}">删除卡牌</button>
    `;

    const ioPane = runRecord ? `
      <div class="mini-io-meta">
        <span class="mini-status-pill" data-status="${e(runRecord.status)}">${e(STATUS_LABELS[runRecord.status] || runRecord.status)}</span>
        ${Number.isFinite(runRecord.elapsedMs) ? `<span>耗时 ${runRecord.elapsedMs} ms</span>` : ''}
        ${runRecord.model ? `<span>模型 ${e(runRecord.model)}</span>` : ''}
        ${runRecord.usage?.total_tokens ? `<span>Tokens ${runRecord.usage.total_tokens} (入 ${runRecord.usage.prompt_tokens ?? '-'} / 出 ${runRecord.usage.completion_tokens ?? '-'})</span>` : ''}
      </div>
      ${runRecord.error ? `<p class="mini-io-error">错误：${e(runRecord.error)}</p>` : ''}
      <h4>Input</h4>
      <pre class="mini-io-pre">${e(formatDataPreview(runRecord.input))}</pre>
      <h4>Output${runRecord.outputType ? `（${e(portLabel(runRecord.outputType))}）` : ''}</h4>
      <pre class="mini-io-pre">${e(formatDataPreview(runRecord.output))}</pre>
    ` : '<p class="mini-inspector-desc">尚未运行。点击「运行白板」后可在此查看该节点的 Input、Output、耗时和 Token 用量。</p>';

    return `<aside class="mini-workflow-inspector" aria-label="卡牌配置与结果">
      <div class="mini-board-inspector-title">
        <h3>${e(node.title || mod.label)}</h3>
        <button type="button" data-board-action="close" aria-label="关闭面板">×</button>
      </div>
      <div class="mini-inspector-tabs" role="tablist">
        <button type="button" role="tab" aria-selected="${this.inspectorTab === 'config'}" data-board-action="tab" data-id="config">参数配置</button>
        <button type="button" role="tab" aria-selected="${this.inspectorTab === 'io'}" data-board-action="tab" data-id="io">输入 / 输出</button>
      </div>
      ${this.inspectorTab === 'io' ? ioPane : configPane}
    </aside>`;
  }

  resultMarkup() {
    this.sourceCards = new Map();
    const run = this.activeRun;
    if (!run) return '';
    const sourceBtn = card => {
      if (!card?.documentId) return '';
      this.sourceCards.set(card.id, card);
      return `<button type="button" class="knowledge-secondary" data-board-action="source" data-id="${e(card.id)}">回到原文</button>`;
    };

    const provenanceText = formatProvenance({
      runId: run.id,
      avatarName: run.avatarName,
      generatedAt: run.finishedAt || run.startedAt,
      sources: run.sources,
    });

    const nodeSummary = Object.values(run.nodes ?? {}).map(item =>
      `<button type="button" class="mini-run-chip" data-board-action="inspect-io" data-id="${e(item.nodeId)}" data-status="${e(item.status)}">
        ${e(item.label)} · ${e(STATUS_LABELS[item.status] || item.status)}${Number.isFinite(item.elapsedMs) ? ` (${item.elapsedMs}ms)` : ''}
      </button>`).join('');

    const outputs = (run.outputs ?? []).map(item => {
      if (item.type === 'toDesk' && item.outputValue) {
        const receipt = item.outputValue;
        return `<section>
          <h3>${e(item.label)} · BlockNote 写作台回执</h3>
          <p>${e(receipt.summary)}</p>
          ${receipt.provenance ? `<p class="mini-provenance">${e(formatProvenance(receipt.provenance))}</p>` : ''}
          ${receipt.documentId ? `<button type="button" class="knowledge-primary" data-board-action="open-doc" data-id="${e(receipt.documentId)}">${receipt.requiresConfirmation ? '前往写作台确认应用' : '在写作台打开文档'}</button>` : ''}
        </section>`;
      }
      if (item.type === 'saveCard' && Array.isArray(item.outputValue)) {
        return `<section>
          <h3>${e(item.label)} · 已保存知识卡</h3>
          ${item.outputValue.map(card => `<article><strong>${e(card.title)}</strong><p>${e(card.quote)}</p></article>`).join('')}
        </section>`;
      }
      if (item.type === 'toChat') {
        return `<section><h3>${e(item.label)}</h3><p>已发送至刘看山共享对话。</p></section>`;
      }
      const value = item.inputValue;
      const type = item.inputType;
      if (type === 'relations' && Array.isArray(value)) {
        return `<section><h3>${e(item.label)} · 卡片关系（${value.length}）</h3>
          ${value.length ? value.map(rel => `<article><strong>${e(rel.label)}</strong><p>${e(rel.reason)}</p>
            ${[rel.a, rel.b].map(card => `<p>${e(card.title)} · ${e(card.quote)}</p>${sourceBtn(card)}`).join('')}</article>`).join('') : '<p>没有发现关联。</p>'}</section>`;
      }
      if ((type === 'cards' || type === 'matches') && Array.isArray(value)) {
        return `<section><h3>${e(item.label)} · ${e(portLabel(type))}（${value.length}）</h3>
          ${value.length ? value.map(entry => {
            const card = entry.card ?? entry;
            return `<article><strong>${e(card.title)}</strong><p>${e(card.quote)}</p>${entry.reason ? `<p>${e(entry.reason)}</p>` : ''}${sourceBtn(card)}</article>`;
          }).join('') : '<p>没有匹配结果。</p>'}</section>`;
      }
      const text = type === 'structure' ? structureMarkdown(value) : toText(value, type);
      return `<section>
        <h3>${e(item.label)} · ${e(portLabel(type))}</h3>
        <pre class="mini-result-markdown">${e(text || '（无输出）')}</pre>
      </section>`;
    }).join('');

    return `<div class="mini-run-summary">
      <div class="mini-run-summary-head">
        <strong>执行状态：${e(STATUS_LABELS[run.status] || run.status)}</strong>
        <span>${e(provenanceText)}</span>
        ${run.usage?.total_tokens ? `<span>总 Token：${run.usage.total_tokens}</span>` : ''}
      </div>
      <div class="mini-run-chips">${nodeSummary}</div>
    </div>${outputs}`;
  }

  moduleSelectMarkup(lastModule) {
    return Object.entries(CATEGORIES).map(([catKey, catLabel]) => {
      const items = Object.entries(workflowModules).filter(([, mod]) => mod.category === catKey);
      return `<optgroup label="${e(catLabel)}">${items.map(([key, mod]) =>
        `<option value="${e(key)}" ${key === lastModule ? 'selected' : ''}>${e(mod.label)}</option>`).join('')}</optgroup>`;
    }).join('');
  }

  render() {
    if (!this.host) return;
    const scroll = this.host.querySelector('.mini-board-scroll');
    const left = scroll?.scrollLeft ?? 0;
    const top = scroll?.scrollTop ?? 0;
    const lastModule = this.host.querySelector('[data-board-module]')?.value || 'prompt';
    const selected = this.graph.nodes.find(node => node.id === this.selected);
    const runs = this.runStore.list(this.avatarId);
    const canRetry = !this.runningAbort && this.activeRun && ['failed', 'cancelled'].includes(this.activeRun.status);

    this.host.innerHTML = `<div class="mini-board-toolbar">
      <select data-board-module aria-label="选择卡牌类型">${this.moduleSelectMarkup(lastModule)}</select>
      <button type="button" class="knowledge-secondary" data-board-action="add">＋ 添加卡牌</button>
      <button type="button" class="knowledge-primary" data-board-action="run" ${this.runningAbort ? 'disabled' : ''}>${this.runningAbort ? '运行中…' : '运行白板'}</button>
      ${this.runningAbort ? '<button type="button" class="knowledge-danger" data-board-action="cancel">取消运行</button>' : ''}
      ${canRetry ? '<button type="button" class="knowledge-secondary" data-board-action="retry-failed">重试失败节点</button>' : ''}
      ${runs.length ? `<select data-run-select aria-label="历史执行记录">${runs.map((run, idx) =>
        `<option value="${e(run.id)}" ${run.id === this.activeRun?.id ? 'selected' : ''}>记录 #${runs.length - idx} · ${e(STATUS_LABELS[run.status] || run.status)} · ${new Date(run.startedAt).toLocaleTimeString('zh-CN')}</option>`).join('')}</select>` : ''}
      <p role="status" tabindex="-1">${e(this.notice)}</p>
    </div>
    ${this.context ? `<div class="mini-board-context">
      <p><strong>来自写作台（${e({ full: '整篇文章', selection: '选中段落', highlights: '阅读重点' }[this.context.kind] || '文章选段')}）</strong> · ${e(this.context.title || '')}：${e((this.context.quote || this.context.text || '').slice(0, 140))}</p>
      ${this.context.documentId ? `<button type="button" class="knowledge-secondary" data-board-action="source" data-id="${e(this.context.id)}">回到原文</button>` : ''}
      <button type="button" class="knowledge-secondary" data-board-action="clear-context">清除</button>
    </div>` : ''}
    <div class="mini-board-layout ${selected && this.inspectorOpen ? 'has-inspector' : ''}">
      <section class="mini-workflow-canvas" aria-label="工作流白板">
        <div class="mini-board-scroll" tabindex="0" aria-label="可平移画布">
          <div class="mini-board-plane" style="zoom:${this.zoom};width:${boardWidth}px;height:${boardHeight}px">
            <svg class="mini-board-wires" aria-hidden="true" width="${boardWidth}" height="${boardHeight}">${this.wires()}</svg>
            ${this.graph.nodes.map(node => this.nodeMarkup(node)).join('')}
            ${!this.graph.nodes.length ? '<p class="mini-board-empty">添加卡牌开始编排。点击输出端口，再点击目标输入端口连线；双击卡牌打开参数配置。</p>' : ''}
          </div>
        </div>
        <div class="mini-workflow-zoom" role="group" aria-label="画布缩放">
          <button type="button" data-board-action="zoom" data-id="-0.1" aria-label="缩小画布" ${this.zoom <= 0.5 ? 'disabled' : ''}>−</button>
          <button type="button" data-board-action="fit" aria-label="重置画布缩放">${Math.round(this.zoom * 100)}%</button>
          <button type="button" data-board-action="zoom" data-id="0.1" aria-label="放大画布" ${this.zoom >= 1.5 ? 'disabled' : ''}>＋</button>
        </div>
      </section>
      ${this.inspector(selected)}
    </div>
    <div class="mini-board-results" data-board-results ${this.activeRun ? '' : 'hidden'}>${this.resultMarkup()}</div>`;

    const next = this.host.querySelector('.mini-board-scroll');
    if (next) Object.assign(next, { scrollLeft: left, scrollTop: top });
  }
}
