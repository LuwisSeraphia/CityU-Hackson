import { icon } from '../ui/icons.js';
import { escapeText as e } from '../ui/WorkspacePanel.js';
import { connectWorkflow, loadWorkflow, portLabel, runWorkflow, saveWorkflow, workflowModules } from './MiniMeWorkflowGraph.js';

const nodeWidth = 164;
const boardWidth = 1600;
const boardHeight = 1100;
const connectorY = 62;
const inputSpacing = 27;

export class MiniMeWorkflowBoard {
  constructor({ cards, onSource }) {
    Object.assign(this, { cards, onSource, graphs: new Map(), contexts: new Map(), zoom: 1 });
  }

  get graph() { return this.graphs.get(this.task); }
  get context() { return this.contexts.get(this.task); }

  setContext(task, context) {
    if (context) this.contexts.set(task, context);
    else this.contexts.delete(task);
    if (this.task === task) this.results = null;
  }

  mount(host, task) {
    this.host = host;
    if (this.task !== task) {
      this.task = task;
      this.selected = null;
      this.pending = null;
      this.results = null;
      this.notice = '';
    }
    if (!this.graphs.has(task)) this.graphs.set(task, loadWorkflow(task));
    this.gesture = null;
    host.onclick = event => {
      if (this.suppressClick) { this.suppressClick = false; return; }
      const button = event.target.closest('[data-board-action]');
      if (button) this.act(button.dataset.boardAction, button.dataset.id, button.dataset.port);
    };
    host.oninput = event => {
      const node = this.graph.nodes.find(item => item.id === this.selected);
      const field = event.target;
      if (!node || !field.dataset.config) return;
      const key = field.dataset.config;
      node.config[key] = field.multiple ? [...field.selectedOptions].map(option => option.value)
        : field.type === 'checkbox' ? field.checked : field.type === 'number' ? Number(field.value) : field.value;
      if (key === 'demo') node.config.ids = [];
      this.results = null;
      host.querySelector('[data-board-results]').hidden = true;
      saveWorkflow(this.task, this.graph);
      if (key === 'demo') this.render();
    };
    host.onpointerdown = event => this.startDrag(event);
    host.onpointermove = event => this.moveDrag(event);
    host.onlostpointercapture = () => {
      if (this.gesture?.node && this.gesture.moved) saveWorkflow(this.task, this.graph);
      this.gesture = null;
      host.classList.remove('is-dragging');
    };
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
    this.gesture = { node, id: event.pointerId, x: event.clientX, y: event.clientY,
      left: node?.x ?? scroller.scrollLeft, top: node?.y ?? scroller.scrollTop };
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
      node.y = Math.round(Math.max(12, Math.min(drag.top + dy / this.zoom, boardHeight - 166)));
      const element = this.host.querySelector(`[data-board-node="${CSS.escape(node.id)}"]`);
      Object.assign(element.style, { left: `${node.x}px`, top: `${node.y}px` });
      this.host.querySelector('.mini-board-wires').innerHTML = this.wires();
    } else {
      const scroll = this.host.querySelector('.mini-board-scroll');
      scroll.scrollLeft = drag.left - dx;
      scroll.scrollTop = drag.top - dy;
    }
  }

  act(action, id, port) {
    this.notice = '';
    if (action === 'source') {
      const card = this.context?.id === id ? this.context : this.sourceCards?.get(id);
      if (card?.documentId) this.onSource(card);
      return;
    }
    const graph = this.graph;
    const node = graph.nodes.find(item => item.id === id);
    if (action === 'select') this.selected = this.selected === id ? null : id;
    if (action === 'close') this.selected = null;
    if (action === 'zoom') this.zoom = Math.max(0.5, Math.min(1.5, Math.round((this.zoom + Number(id)) * 100) / 100));
    if (action === 'fit') this.zoom = 1;
    if (action === 'out') {
      this.pending = this.pending === id ? null : id;
      if (this.pending) this.notice = '选择一个匹配的输入端口。';
    }
    let changed = false;
    if (action === 'in') {
      if (!this.pending) this.notice = '先点击一个模块的输出端口。';
      else {
        try {
          connectWorkflow(graph, this.pending, id, port);
          this.pending = null;
          changed = true;
        } catch (error) { this.notice = error.message; }
      }
    }
    if (action === 'add') {
      const type = this.host.querySelector('[data-board-module]').value;
      const scroll = this.host.querySelector('.mini-board-scroll');
      const originX = Math.max(22, Math.round(scroll.scrollLeft / this.zoom + 22));
      const originY = Math.max(22, Math.round(scroll.scrollTop / this.zoom + 22));
      const visibleRight = Math.min(boardWidth, (scroll.clientWidth + scroll.scrollLeft) / this.zoom);
      const columns = Math.max(1, Math.floor((visibleRight - originX) / 192));
      let position;
      for (let index = 0; index <= graph.nodes.length; index++) {
        const x = Math.min(boardWidth - nodeWidth - 12, originX + (index % columns) * 192);
        const y = Math.min(boardHeight - 166, originY + Math.floor(index / columns) * 136);
        if (!graph.nodes.some(item => Math.abs(item.x - x) < 174 && Math.abs(item.y - y) < 126)) {
          position = { x, y };
          break;
        }
      }
      const item = { id: crypto.randomUUID(), type, ...(position ?? { x: originX, y: originY }), config: {} };
      graph.nodes.push(item);
      this.selected = item.id;
      changed = true;
    }
    if (action === 'remove' && node) {
      graph.nodes = graph.nodes.filter(item => item !== node);
      graph.edges = graph.edges.filter(edge => edge.from !== id && edge.to !== id);
      if (this.pending === id) this.pending = null;
      this.selected = null;
      changed = true;
    }
    if (action === 'disconnect') {
      graph.edges = graph.edges.filter(edge => edge.to !== id || edge.port !== port);
      changed = true;
    }
    if (changed) {
      this.results = null;
      saveWorkflow(this.task, graph);
    }
    if (action === 'clear-context') this.setContext(this.task);
    if (action === 'run') {
      this.results = null;
      try { this.results = runWorkflow(graph, this.cards, this.context); }
      catch (error) { this.notice = error.message; }
    }
    this.render();
    if (action === 'run' && this.results) this.host.querySelector('[data-board-results]').scrollIntoView({ block: 'nearest' });
    if (action === 'run' && !this.results) this.host.querySelector('[role=status]').focus();
    if (action === 'add' || action === 'out' || action === 'in') {
      const next = action === 'add' ? this.selected : id;
      const control = this.host.querySelector(`[data-board-node="${CSS.escape(next)}"] button`);
      control?.focus({ preventScroll: true });
      if (action === 'add') control?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  wires() {
    const { nodes, edges } = this.graph;
    return edges.map(({ from, to, port }) => {
      const source = nodes.find(node => node.id === from);
      const target = nodes.find(node => node.id === to);
      const index = Object.keys(workflowModules[target.type].inputs).indexOf(port);
      const x = source.x + nodeWidth;
      const y = source.y + connectorY;
      const endX = target.x;
      const endY = target.y + connectorY + index * inputSpacing;
      const curve = Math.max(32, Math.abs(endX - x) / 2);
      return `<path d="M${x} ${y} C${x + curve} ${y} ${endX - curve} ${endY} ${endX} ${endY}"/>`;
    }).join('');
  }

  nodeMarkup(node) {
    const module = workflowModules[node.type];
    const connected = port => this.graph.edges.some(edge => edge.to === node.id && edge.port === port);
    return `<section class="mini-board-node" data-board-node="${e(node.id)}" data-selected="${node.id === this.selected}"
      style="left:${node.x}px;top:${node.y}px">
      <button class="mini-board-node-title" type="button" data-board-action="select" data-node-handle data-id="${e(node.id)}"
        aria-pressed="${node.id === this.selected}"><span class="mini-workflow-node-icon">${icon(module.icon)}</span><strong>${module.label}</strong></button>
      <div class="mini-board-ports"><div>
      ${Object.entries(module.inputs).map(([port, type]) => `<button type="button" data-board-action="in" data-id="${e(node.id)}" data-port="${e(port)}"
        data-linked="${connected(port)}" aria-label="${module.label}输入：${portLabel(type)}"><i></i>${portLabel(type)}</button>`).join('')}
      </div><div>
      ${module.output ? `<button type="button" data-board-action="out" data-id="${e(node.id)}" aria-pressed="${this.pending === node.id}"
        aria-label="${module.label}输出：${portLabel(module.output)}">${portLabel(module.output)}<i></i></button>` : ''}
      </div></div>
    </section>`;
  }

  inspector(node) {
    if (!node) return '';
    const module = workflowModules[node.type];
    const graph = this.graph;
    const config = node.config;
    let fields = '';
    if (node.type === 'question') fields = `<label>问题<textarea data-config="text" rows="4" maxlength="1400" placeholder="${this.context ? '留空时使用文章选段' : '输入问题'}">${e(config.text ?? '')}</textarea></label>`;
    if (node.type === 'retrieve') fields = `<label>结果数量<input data-config="limit" type="number" min="1" max="30" value="${Math.max(1, Math.min(30, Number(config.limit) || 6))}"></label>`;
    if (['library', 'cards'].includes(node.type)) {
      fields = `<label class="mini-board-check"><input type="checkbox" data-config="demo" ${config.demo ? 'checked' : ''}>使用示例卡</label>`;
      if (node.type === 'cards') {
        const cards = this.cards.list(Boolean(config.demo));
        fields += cards.length ? `<label>知识卡<select data-config="ids" multiple size="6">${cards.map(card =>
          `<option value="${e(card.id)}" ${config.ids?.includes(card.id) ? 'selected' : ''}>${e(card.title)}</option>`).join('')}</select></label>`
          : '<p>暂无知识卡，可勾选示例卡试跑。</p>';
      }
    }
    return `<aside class="mini-workflow-inspector" aria-label="模块设置">
      <div class="mini-board-inspector-title"><h3>${module.label}</h3><button type="button" data-board-action="close" aria-label="关闭模块设置">×</button></div>
      ${fields}
      <dl>${Object.entries(module.inputs).map(([port, type]) => {
        const link = graph.edges.find(edge => edge.to === node.id && edge.port === port);
        const source = graph.nodes.find(item => item.id === link?.from);
        return `<dt>${port}输入 · ${portLabel(type)}</dt><dd>${source ? workflowModules[source.type].label : '未连接'}
          ${source ? `<button type="button" data-board-action="disconnect" data-id="${e(node.id)}" data-port="${e(port)}">断开</button>` : ''}</dd>`;
      }).join('')}${module.output ? `<dt>输出</dt><dd>${portLabel(module.output)}</dd>` : ''}</dl>
      <button type="button" class="knowledge-danger" data-board-action="remove" data-id="${e(node.id)}">删除模块</button>
    </aside>`;
  }

  resultMarkup() {
    this.sourceCards = new Map();
    const source = card => {
      if (!card.documentId) return '';
      this.sourceCards.set(card.id, card);
      return `<button type="button" class="knowledge-secondary" data-board-action="source" data-id="${e(card.id)}">回到原文</button>`;
    };
    return (this.results ?? []).map(({ value, type }, index) => `<section><h3>输出 ${index + 1} · ${portLabel(type)}（${value.length}）</h3>
      ${value.length ? value.map(item => {
        if (type === 'relations') return `<article><strong>${e(item.label)}</strong><p>${e(item.reason)}</p>
          ${[item.a, item.b].map(card => `<p>${e(card.title)} · ${e(card.quote)}</p>${source(card)}`).join('')}</article>`;
        const card = item.card ?? item;
        return `<article><strong>${e(card.title)}</strong><p>${e(card.quote)}</p>
          ${item.reason ? `<p>${e(item.reason)}</p>` : ''}${source(card)}</article>`;
      }).join('') : '<p>没有可返回的结果。</p>'}</section>`).join('');
  }

  render() {
    const scroll = this.host.querySelector('.mini-board-scroll');
    const left = scroll?.scrollLeft ?? 0;
    const top = scroll?.scrollTop ?? 0;
    const lastModule = this.host.querySelector('[data-board-module]')?.value;
    const selected = this.graph.nodes.find(node => node.id === this.selected);
    this.host.innerHTML = `<div class="mini-board-toolbar">
      <select data-board-module aria-label="选择模块">${Object.entries(workflowModules).map(([key, module]) =>
        `<option value="${key}" ${key === lastModule ? 'selected' : ''}>${module.label}</option>`).join('')}</select>
      <button type="button" class="knowledge-secondary" data-board-action="add">＋ 添加模块</button>
      <button type="button" class="knowledge-primary" data-board-action="run">运行白板</button>
      <p role="status" tabindex="-1">${e(this.notice)}</p>
    </div>
    ${this.context ? `<div class="mini-board-context"><p><strong>文章选段</strong> · ${e(this.context.quote)}</p><button type="button" class="knowledge-secondary" data-board-action="source" data-id="${e(this.context.id)}">回到原文</button><button type="button" class="knowledge-secondary" data-board-action="clear-context">清除选段</button></div>` : ''}
    <div class="mini-board-layout ${selected ? 'has-inspector' : ''}">
      <section class="mini-workflow-canvas" aria-label="工作流白板">
        <div class="mini-board-scroll" tabindex="0" aria-label="可平移画布">
          <div class="mini-board-plane" style="zoom:${this.zoom};width:${boardWidth}px;height:${boardHeight}px">
            <svg class="mini-board-wires" aria-hidden="true" width="${boardWidth}" height="${boardHeight}">${this.wires()}</svg>
            ${this.graph.nodes.map(node => this.nodeMarkup(node)).join('')}
            ${!this.graph.nodes.length ? '<p class="mini-board-empty">添加模块开始编排。点输出端口，再点目标输入端口连线。</p>' : ''}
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
    <div class="mini-board-results" data-board-results ${this.results ? '' : 'hidden'}>${this.resultMarkup()}</div>`;
    const next = this.host.querySelector('.mini-board-scroll');
    Object.assign(next, { scrollLeft: left, scrollTop: top });
  }
}
