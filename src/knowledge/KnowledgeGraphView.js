import { escapeText } from '../ui/WorkspacePanel.js';
import { graphPageSize, graphRequest, localKnowledgeGraph, requestKnowledge } from './knowledgeGraphData.js';

function layout({ nodes, edges }) {
  const groups = nodes.filter(node => node.type === 'category').map(node => ({
    node, children: edges.filter(edge => edge.from === node.id).map(edge => edge.to),
  }));
  const tags = nodes.filter(node => node.type === 'tag');
  const count = nodes.length - tags.length - groups.length;
  const slots = count + groups.length * 0.6;
  const radius = Math.max(224, slots * 17);
  const points = new Map();
  const place = (id, angle, distance) => points.set(id, {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance * 0.72,
  });
  const angleAt = (index) => -Math.PI / 2 + index / slots * 2 * Math.PI;
  let cursor = 0;
  for (const { node, children } of groups) {
    place(node.id, angleAt(cursor + (children.length - 1) / 2), radius * 0.55);
    for (const id of children) place(id, angleAt(cursor++), radius);
    cursor += 0.6;
  }
  tags.forEach((node, index) => place(node.id, Math.PI * (2 * index / tags.length - 0.5),
    tags.length === 1 ? 0 : radius * 0.29));
  return points;
}

const typeName = { category: '分区', document: '知识点', tag: '共享标签' };

export class KnowledgeGraphView {
  constructor(root, docs, page, { color, openDocument, turnPage, filterTag }) {
    this.root = root;
    this.color = color;
    this.openDocument = openDocument;
    this.filterTag = filterTag;
    this.abort = new AbortController();
    this.camera = { x: 0, y: 0, scale: 1 };
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const visible = docs.slice(page * graphPageSize, (page + 1) * graphPageSize);
    const pages = Math.ceil(docs.length / graphPageSize);
    root.innerHTML = `
      <section class="knowledge-graph" aria-label="知识图谱">
        <header class="knowledge-graph-header">
          <div><h2>知识图谱</h2><p>拖动节点或画布，滚轮缩放，点击节点聚焦。</p></div>
          <div class="knowledge-graph-controls">
            <button type="button" aria-label="缩小图谱" data-zoom="0.8">−</button>
            <button type="button" data-reset>全览</button>
            <button type="button" aria-label="放大图谱" data-zoom="1.25">＋</button>
          </div>
        </header>
        <div class="knowledge-graph-viewport" role="group" aria-label="知识图谱画布">
          <canvas aria-hidden="true"></canvas><div class="knowledge-graph-nodes"></div>
        </div>
        <div class="knowledge-graph-key">
          <span><i></i>分区归属</span><span><i></i>共享标签</span>
          <span data-graph-source role="status"></span>
          ${pages > 1 ? `<div class="knowledge-graph-pages">
            <button type="button" data-page="-1" ${page === 0 ? 'disabled' : ''}>上一页</button>
            <span>第 ${page + 1} / ${pages} 页</span>
            <button type="button" data-page="1" ${page + 1 === pages ? 'disabled' : ''}>下一页</button>
          </div>` : ''}
        </div>
        <div class="knowledge-graph-focus" hidden></div>
      </section>`;
    this.viewport = root.querySelector('.knowledge-graph-viewport');
    this.canvas = root.querySelector('canvas');
    this.nodeLayer = root.querySelector('.knowledge-graph-nodes');
    this.focus = root.querySelector('.knowledge-graph-focus');
    this.source = root.querySelector('[data-graph-source]');
    this.context = this.canvas.getContext('2d');
    root.querySelectorAll('[data-page]').forEach(button => {
      button.onclick = () => turnPage(page + Number(button.dataset.page));
    });
    root.querySelectorAll('[data-zoom]').forEach(button => {
      button.onclick = () => this.zoom(Number(button.dataset.zoom));
    });
    root.querySelector('[data-reset]').onclick = () => this.reset(true);
    this.bindPointer();
    const body = graphRequest(visible, docs);
    const localGraph = localKnowledgeGraph(body);
    this.mountGraph(localGraph);
    this.source.textContent = '正在连接图谱服务…';
    this.resize = new ResizeObserver(() => this.paint());
    this.resize.observe(this.viewport);
    requestKnowledge('graph', body, AbortSignal.any([this.abort.signal, AbortSignal.timeout(4000)]))
      .then(graph => {
        if (this.abort.signal.aborted) return;
        // Preserve a drag or selection made while the equivalent local graph was visible.
        if (JSON.stringify(graph) !== JSON.stringify(localGraph) && !this.cameraTouched) this.mountGraph(graph);
        this.source.textContent = '图谱服务已连接';
      })
      .catch(() => {
        if (!this.abort.signal.aborted) this.source.textContent = '本地图谱 · 服务暂不可用';
      });
  }

  mountGraph({ nodes, edges }) {
    this.nodes = new Map(nodes.map(node => [node.id, node]));
    this.edges = edges;
    this.points = layout({ nodes, edges });
    this.initialPoints = new Map([...this.points].map(([id, point]) => [id, { ...point }]));
    this.buttons = new Map();
    this.nodeLayer.replaceChildren();
    for (const node of nodes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'knowledge-graph-node';
      button.dataset.node = node.id;
      button.dataset.type = node.type;
      button.title = node.label;
      button.setAttribute('aria-label', `${typeName[node.type]}：${node.label}`);
      button.setAttribute('aria-pressed', 'false');
      if (node.category) button.style.setProperty('--node-color', this.color(node.category));
      const name = document.createElement('span');
      name.textContent = node.type === 'tag' ? '# ' + node.label : node.label;
      button.append(name);
      button.onclick = () => this.select(node.id);
      button.addEventListener('focus', () => {
        if (!button.matches(':focus-visible')) return;
        const point = this.points.get(node.id);
        const x = this.width / 2 + this.camera.x + point.x * this.camera.scale;
        const y = this.height / 2 + this.camera.y + point.y * this.camera.scale;
        if (x < 55 || x > this.width - 55 || y < 25 || y > this.height - 25) {
          this.cameraTouched = true;
          this.moveCamera({ ...this.camera, x: -point.x * this.camera.scale, y: -point.y * this.camera.scale });
        }
      });
      this.buttons.set(node.id, button);
      this.nodeLayer.append(button);
    }
    this.reset(false);
  }

  select(id) {
    this.cameraTouched = true;
    this.selected = id;
    const node = this.nodes.get(id);
    const point = this.points.get(id);
    const scale = Math.max(1.15, this.overviewScale() * 1.5);
    const linked = [...new Set(this.edges.flatMap(edge => edge.from === id ? [edge.to] : edge.to === id ? [edge.from] : []))];
    this.highlighted = new Set([id, ...linked]);
    this.focus.hidden = false;
    this.focus.innerHTML = `<header><div><small>${typeName[node.type]}</small><h3>${escapeText(node.label)}</h3></div>${node.documentId ? '<button type="button" class="knowledge-secondary" data-open>查看知识详情 ↗</button>' : node.type === 'tag' ? '<button type="button" class="knowledge-secondary" data-filter>按此标签筛选</button>' : ''}</header>
      <div class="knowledge-graph-neighbors"><span>当前页关联</span>${linked.map(other => `<button type="button" data-linked="${escapeText(other)}">${escapeText(this.nodes.get(other).label)}</button>`).join('')}</div>`;
    this.focus.querySelectorAll('[data-linked]').forEach(button => button.onclick = () => {
      this.select(button.dataset.linked);
      this.focus.querySelector('button')?.focus();
    });
    this.focus.querySelector('[data-open]')?.addEventListener('click', () => this.openDocument(node.documentId));
    this.focus.querySelector('[data-filter]')?.addEventListener('click', () => this.filterTag(node.label));
    this.moveCamera({ x: -point.x * scale, y: -point.y * scale, scale });
  }

  overviewScale() {
    const points = [...this.initialPoints.values()];
    const width = 2 * Math.max(0, ...points.map(point => Math.abs(point.x))) + 150;
    const height = 2 * Math.max(0, ...points.map(point => Math.abs(point.y))) + 88;
    return Math.min(1.18, this.viewport.clientWidth / width, this.viewport.clientHeight / height);
  }

  reset(animate) {
    this.selected = null;
    this.highlighted = null;
    this.cameraTouched = false;
    this.focus.hidden = true;
    this.points = new Map([...this.initialPoints].map(([id, point]) => [id, { ...point }]));
    const camera = { x: 0, y: 0, scale: this.overviewScale() };
    if (animate) this.moveCamera(camera);
    else {
      this.camera = camera;
      this.paint();
    }
  }

  moveCamera(next) {
    cancelAnimationFrame(this.frame);
    if (this.reducedMotion.matches) {
      this.camera = next;
      this.paint();
      return;
    }
    const start = performance.now();
    const from = this.camera;
    const tick = now => {
      const fraction = Math.min(1, (now - start) / 260);
      const ease = 1 - (1 - fraction) ** 3;
      this.camera = {
        x: from.x + (next.x - from.x) * ease,
        y: from.y + (next.y - from.y) * ease,
        scale: from.scale + (next.scale - from.scale) * ease,
      };
      this.paint();
      if (fraction < 1) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
    this.paint();
  }

  zoom(factor, x = 0, y = 0) {
    cancelAnimationFrame(this.frame);
    this.cameraTouched = true;
    const { scale, x: left, y: top } = this.camera;
    const next = Math.max(Math.min(0.35, this.overviewScale()), Math.min(2.5, scale * factor));
    this.camera = { x: x + (left - x) * next / scale, y: y + (top - y) * next / scale, scale: next };
    this.paint();
  }

  bindPointer() {
    const { viewport } = this;
    const options = { signal: this.abort.signal };
    let drag;
    let suppressClick = false;
    viewport.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      suppressClick = false;
      drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, node: e.target.closest('[data-node]')?.dataset.node };
    }, options);
    viewport.addEventListener('pointermove', e => {
      if (drag?.pointer !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!suppressClick && Math.hypot(dx, dy) < 5) return;
      if (!suppressClick) {
        suppressClick = true;
        viewport.setPointerCapture(e.pointerId);
        viewport.classList.add('is-dragging');
        cancelAnimationFrame(this.frame);
      }
      this.cameraTouched = true;
      if (drag.node) {
        const point = this.points.get(drag.node);
        point.x += dx / this.camera.scale;
        point.y += dy / this.camera.scale;
      } else {
        this.camera.x += dx;
        this.camera.y += dy;
      }
      drag.x = e.clientX;
      drag.y = e.clientY;
      this.paint();
    }, options);
    const endDrag = e => {
      if (drag?.pointer !== e.pointerId) return;
      drag = null;
      viewport.classList.remove('is-dragging');
    };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) {
      viewport.addEventListener(event, endDrag, options);
    }
    viewport.addEventListener('click', e => {
      if (suppressClick && e.detail > 0) e.stopPropagation();
    }, { ...options, capture: true });
    viewport.addEventListener('wheel', e => {
      e.preventDefault();
      const { left, top } = viewport.getBoundingClientRect();
      this.zoom(e.deltaY > 0 ? 0.92 : 1.08, e.clientX - left - this.width / 2, e.clientY - top - this.height / 2);
    }, { ...options, passive: false });
  }

  paint() {
    const { canvas, context, viewport } = this;
    this.width = viewport.clientWidth;
    this.height = viewport.clientHeight;
    if (!this.width || !this.height) return;
    const density = Math.min(2, devicePixelRatio || 1);
    const pixelWidth = Math.round(this.width * density);
    const pixelHeight = Math.round(this.height * density);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      if (!this.cameraTouched) this.camera = { x: 0, y: 0, scale: this.overviewScale() };
    }
    const { x, y, scale } = this.camera;
    const projected = new Map();
    for (const [id, point] of this.points) {
      const p = { x: this.width / 2 + x + point.x * scale, y: this.height / 2 + y + point.y * scale };
      projected.set(id, p);
      const button = this.buttons.get(id);
      button.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${scale})`;
      button.setAttribute('aria-pressed', String(id === this.selected));
      button.classList.toggle('is-dimmed', Boolean(this.highlighted && !this.highlighted.has(id)));
    }
    if (!context) return;
    context.setTransform(density, 0, 0, density, 0, 0);
    context.clearRect(0, 0, this.width, this.height);
    for (const edge of this.edges) {
      const a = projected.get(edge.from);
      const b = projected.get(edge.to);
      const selected = edge.from === this.selected || edge.to === this.selected;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.setLineDash(edge.type === 'tag' ? [4, 5] : []);
      context.strokeStyle = edge.type === 'tag' ? '#8273a4' : this.color(this.nodes.get(edge.from).category);
      context.lineWidth = selected ? 2 : 1.35;
      context.globalAlpha = selected ? 0.95 : this.selected ? 0.2 : 0.7;
      context.stroke();
    }
  }

  dispose() {
    this.abort.abort();
    this.resize.disconnect();
    cancelAnimationFrame(this.frame);
  }
}
