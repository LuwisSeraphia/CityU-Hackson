import { escapeText } from '../ui/WorkspacePanel.js';
import { graphPageSize, graphRequest, localKnowledgeGraph, requestKnowledge } from './knowledgeGraphData.js';

import { paintOctahedron } from './octahedron.js';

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
  const angleAt = (index) => -2.03 + index / slots * 2 * Math.PI;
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
  constructor(root, docs, page, { openDocument, turnPage, filterTag }) {
    this.root = root;
    this.documents = new Map(docs.map(doc => [doc.id, doc]));
    this.openDocument = openDocument;
    this.filterTag = filterTag;
    this.abort = new AbortController();
    this.camera = { x: 0, y: 0, scale: 1 };
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const visible = docs.slice(page * graphPageSize, (page + 1) * graphPageSize);
    const pages = Math.ceil(docs.length / graphPageSize);
    root.innerHTML = `
      <section class="knowledge-graph" aria-label="知识图谱">
        <div class="knowledge-graph-viewport" role="group" aria-label="知识图谱画布">
          <canvas class="knowledge-graph-lines" aria-hidden="true"></canvas>
          <div class="knowledge-graph-nodes"></div>
          <div class="knowledge-graph-preview" role="tooltip" hidden></div>
        </div>
        <div class="atlas-crystal" aria-hidden="true"><canvas width="280" height="256"></canvas></div>
        <div class="knowledge-graph-controls" role="group" aria-label="缩放图谱">
          <button type="button" aria-label="缩小图谱" data-zoom="0.8">−</button>
          <button type="button" data-reset>全览</button>
          <button type="button" aria-label="放大图谱" data-zoom="1.25">＋</button>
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
    this.canvas = root.querySelector('.knowledge-graph-lines');
    this.crystal = root.querySelector('.atlas-crystal canvas').getContext('2d');
    this.preview = root.querySelector('.knowledge-graph-preview');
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
    const animate = now => {
      if (!this.reducedMotion.matches && !document.hidden) {
        this.phase = now / 1000;
        this.paint();
        paintOctahedron(this.crystal, this.phase);
      }
      this.ambientFrame = requestAnimationFrame(animate);
    };
    this.phase = 0;
    paintOctahedron(this.crystal, 0);
    if (!this.reducedMotion.matches) this.ambientFrame = requestAnimationFrame(animate);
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
    this.neighbors = new Map(nodes.map(node => [node.id, new Set()]));
    for (const { from, to } of edges) {
      this.neighbors.get(from).add(to);
      this.neighbors.get(to).add(from);
    }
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
      button.setAttribute('aria-label', `${typeName[node.type]}：${node.label}`);
      button.setAttribute('aria-pressed', 'false');
      const name = document.createElement('span');
      name.textContent = node.type === 'tag' ? '# ' + node.label : node.label;
      const pointMarker = document.createElement('i');
      pointMarker.setAttribute('aria-hidden', 'true');
      button.append(pointMarker, name);
      button.onclick = () => { this.clearPreview(); this.select(node.id); };
      button.onpointerenter = e => {
        if (e.pointerType === 'mouse' && !this.dragging) this.showPreview(node);
      };
      button.onpointerleave = () => this.clearPreview();
      button.onblur = () => this.clearPreview();
      button.addEventListener('focus', () => {
        if (!button.matches(':focus-visible')) return;
        const point = this.points.get(node.id);
        const x = this.width / 2 + this.camera.x + point.x * this.camera.scale * this.spread();
        const y = this.sceneCenterY() + this.camera.y + point.y * this.camera.scale;
        this.showPreview(node);
        if (x < 55 || x > this.width - 55 || y < 25 || y > this.height - 25) {
          this.cameraTouched = true;
          this.moveCamera({ ...this.camera, x: -point.x * this.camera.scale * this.spread(), y: -point.y * this.camera.scale });
        }
      });
      this.buttons.set(node.id, button);
      this.nodeLayer.append(button);
    }
    this.reset(false);
  }

  showPreview(node) {
    if (node.id === this.selected) return;
    this.hovered = node.id;
    const doc = this.documents.get(node.documentId);
    const excerpt = doc?.text?.trim().replace(/\s+/g, ' ').slice(0, 110);
    const description = excerpt || (doc ? '仅保存链接' : `${this.neighbors.get(node.id).size} 个关联节点`);
    this.preview.innerHTML = `<small>${typeName[node.type]}</small><strong>${escapeText(node.label)}</strong><p>${escapeText(description)}</p>`;
    this.preview.hidden = false;
    this.paint();
  }

  clearPreview() {
    if (!this.hovered) return;
    this.hovered = null;
    this.preview.hidden = true;
    this.paint();
  }

  select(id) {
    this.cameraTouched = true;
    this.selected = id;
    const node = this.nodes.get(id);
    const point = this.points.get(id);
    const scale = Math.max(1.15, this.overviewScale() * 1.5);
    const linked = [...this.neighbors.get(id)];
    this.focus.hidden = false;
    this.focus.innerHTML = `<header><div><small>${typeName[node.type]}</small><h3>${escapeText(node.label)}</h3></div>${node.documentId ? '<button type="button" class="knowledge-secondary" data-open>查看知识详情 ↗</button>' : node.type === 'tag' ? '<button type="button" class="knowledge-secondary" data-filter>按此标签筛选</button>' : ''}</header>
      <div class="knowledge-graph-neighbors"><span>当前页关联</span>${linked.map(other => `<button type="button" data-linked="${escapeText(other)}">${escapeText(this.nodes.get(other).label)}</button>`).join('')}</div>`;
    this.focus.querySelectorAll('[data-linked]').forEach(button => button.onclick = () => {
      this.select(button.dataset.linked);
      this.focus.querySelector('button')?.focus();
    });
    this.focus.querySelector('[data-open]')?.addEventListener('click', () => this.openDocument(node.documentId));
    this.focus.querySelector('[data-filter]')?.addEventListener('click', () => this.filterTag(node.label));
    this.moveCamera({ x: -point.x * scale * this.spread(), y: -point.y * scale, scale });
  }

  overviewScale() {
    const points = [...this.initialPoints.values()];
    const width = 2 * Math.max(0, ...points.map(point => Math.abs(point.x))) + 150;
    const height = 2 * Math.max(0, ...points.map(point => Math.abs(point.y))) + 88;
    return Math.min(1.65, this.viewport.clientWidth * 0.86 / (width * this.spread()),
      this.viewport.clientHeight * 0.60 / height);
  }

  spread() { return Math.max(1, Math.min(1.6, this.viewport.clientWidth / this.viewport.clientHeight)); }

  sceneCenterY() { return this.height * 0.46; }

  reset(animate) {
    this.selected = null;
    this.clearPreview();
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
        this.dragging = true;
        this.clearPreview();
        viewport.setPointerCapture(e.pointerId);
        viewport.classList.add('is-dragging');
        cancelAnimationFrame(this.frame);
      }
      this.cameraTouched = true;
      if (drag.node) {
        const point = this.points.get(drag.node);
        point.x += dx / (this.camera.scale * this.spread());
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
      this.dragging = false;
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
      this.zoom(e.deltaY > 0 ? 0.92 : 1.08, e.clientX - left - this.width / 2, e.clientY - top - this.sceneCenterY());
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
    const current = this.hovered || this.selected;
    const adjacent = this.neighbors.get(current);
    const spread = this.spread();
    let index = 0;
    for (const [id, point] of this.points) {
      const drift = this.dragging || current ? 0 : Math.sin((this.phase || 0) * 0.72 + index++ * 2.9) * 3;
      const p = { x: this.width / 2 + x + point.x * scale * spread + drift, y: this.sceneCenterY() + y + point.y * scale + drift * 0.65 };
      projected.set(id, p);
      const button = this.buttons.get(id);
      const displayScale = Math.max(0.78, Math.min(1.48, scale));
      button.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${displayScale})`;
      const pressed = String(id === this.selected);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      button.classList.toggle('is-dimmed', Boolean(current && current !== id && !adjacent.has(id)));
      button.classList.toggle('is-highlighted', current === id);
    }
    if (this.hovered) {
      const { x: left, y: top } = projected.get(this.hovered);
      const { offsetWidth, offsetHeight } = this.preview;
      const nextX = left + 24 + offsetWidth <= this.width ? left + 24 : left - 24 - offsetWidth;
      this.preview.style.transform = `translate(${Math.max(8, nextX)}px, ${Math.max(8, Math.min(this.height - offsetHeight - 8, top - offsetHeight - 16))}px)`;
    }
    if (!context) return;
    context.setTransform(density, 0, 0, density, 0, 0);
    context.clearRect(0, 0, this.width, this.height);
    for (const edge of this.edges) {
      const a = projected.get(edge.from);
      const b = projected.get(edge.to);
      const selected = edge.from === current || edge.to === current;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.setLineDash(edge.type === 'tag' ? [3, 6] : []);
      context.lineDashOffset = selected && !this.reducedMotion.matches ? -(this.phase || 0) * 16 % 9 : 0;
      const gradient = context.createLinearGradient(a.x, a.y, b.x, b.y);
      gradient.addColorStop(0, selected ? '#fff2c9' : '#d9b66f');
      gradient.addColorStop(1, selected ? '#deaf5f' : '#ac9565');
      context.strokeStyle = gradient;
      context.lineWidth = selected ? 1.8 : 1;
      context.globalAlpha = selected ? 0.92 : current ? 0.23 : 0.62;
      context.stroke();
      if (selected && !this.reducedMotion.matches && edge.type !== 'tag') {
        const progress = ((this.phase || 0) * 0.66) % 1;
        context.beginPath();
        context.arc(a.x + (b.x - a.x) * progress, a.y + (b.y - a.y) * progress, 2.3, 0, Math.PI * 2);
        context.fillStyle = '#fff0c4';
        context.fill();
      }
    }
  }

  dispose() {
    this.abort.abort();
    this.resize.disconnect();
    cancelAnimationFrame(this.ambientFrame);
    cancelAnimationFrame(this.frame);
  }
}
