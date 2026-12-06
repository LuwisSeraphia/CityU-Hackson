import { escapeText } from '../ui/WorkspacePanel.js';
import { editedGraphEdges, graphPageSize, graphRequest, localKnowledgeGraph, requestKnowledge } from './knowledgeGraphData.js';

function projectSpace(point, yaw, pitch, depth) {
  const z = point.z * depth;
  const x = Math.cos(yaw) * point.x + Math.sin(yaw) * z;
  const forward = -Math.sin(yaw) * point.x + Math.cos(yaw) * z;
  const y = Math.cos(pitch) * point.y - Math.sin(pitch) * forward;
  const distance = Math.sin(pitch) * point.y + Math.cos(pitch) * forward;
  const lens = 1000 / Math.max(430, 1000 - distance);
  return { x: x * lens, y: y * lens, lens, distance };
}

// Equal-area angular samples and cube-root radii cover the volume of a ball.
export function layoutKnowledgeNodes(nodes, documents) {
  const sites = Array.from({ length: 420 }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / 420;
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const radius = 300 * Math.cbrt(((i * 157) % 420 + 0.5) / 420);
    const ring = radius * Math.sqrt(1 - y * y);
    return { x: ring * Math.cos(angle), y: radius * y, z: ring * Math.sin(angle) };
  });
  const initialView = orientation;
  const projected = new Map(sites.map(site => [site, projectSpace(site, initialView.yaw, initialView.pitch, 1)]));
  const occupied = [];
  const points = new Map();
  const rank = { category: 0, document: 1, tag: 2 };
  const ordered = [...nodes].sort((a, b) => rank[a.type] - rank[b.type]
    || (documents.get(a.documentId)?.createdAt || 0) - (documents.get(b.documentId)?.createdAt || 0)
    || a.id.localeCompare(b.id));
  for (const node of ordered) {
    const anchor = points.get('category:' + node.category);
    let best, score = -Infinity;
    for (const site of sites) {
      const { x, y, z } = site;
      let clearance = 320 - Math.hypot(x, y, z) * 0.4;
      for (const other of occupied) {
        const dx = x - other.x, dy = y - other.y, dz = z - other.z;
        const a = projected.get(site), b = projected.get(other);
        const front = Math.hypot(a.x - b.x, a.y - b.y);
        clearance = Math.min(clearance, 0.47 * Math.hypot(dx, dy, dz) + 0.53 * front, 1.55 * front);
      }
      if (anchor) clearance -= Math.hypot(x - anchor.x, y - anchor.y, z - anchor.z) * 0.16;
      if (clearance > score) { best = site; score = clearance; }
    }
    occupied.push(best);
    points.set(node.id, { ...best });
  }
  return points;
}

const typeName = { category: '分区', document: '资料', tag: '标签' };
const shortExamples = new Map([
  ['给好奇心留一个位置', '好奇心'], ['星光是一封迟到的信', '星光'],
  ['一片叶子的能量旅行', '光合作用'], ['留白，让设计呼吸', '留白'],
  ['读完之后，问三个问题', '阅读三问'], ['一次没有目的的散步', '散步'],
  ['整理，从一小块桌面开始', '整理术'], ['还没想好的小点子', '随想'],
]);
const shortCategories = new Map([
  ['人文知识', '人文'], ['自然知识', '自然'], ['生活常识', '生活'], ['技术与创造', '创造'],
]);
function displayLabel(node, document) {
  const label = (node.type === 'category' ? shortCategories.get(node.label) : document?.isExample && shortExamples.get(node.label)) || node.label;
  const chars = [...label];
  const length = /[\u3000-\u9fff]/.test(label) ? 8 : 15;
  return chars.length > length ? chars.slice(0, length - 1).join('') + '…' : label;
}
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const orientation = { yaw: -0.38, pitch: 0.28, depth: 1 };

function skyPoint(longitude, latitude) {
  const ring = Math.cos(latitude);
  return { x: ring * Math.sin(longitude), y: Math.sin(latitude), z: ring * Math.cos(longitude) };
}

const skyMeridians = Array.from({ length: 12 }, (_, line) => Array.from({ length: 49 }, (_, i) =>
  skyPoint(line * Math.PI / 6, (i / 48 - .5) * Math.PI)));
const skyParallels = [-60, -30, 0, 30, 60].map(degrees => Array.from({ length: 97 }, (_, i) =>
  skyPoint(i * Math.PI / 48, degrees * Math.PI / 180)));
const stars = Array.from({ length: 180 }, (_, i) =>
  skyPoint(i * 2.399963, Math.asin(1 - (2 * i + 1) / 180)));

export class KnowledgeGraphView {
  constructor(root, docs, page, { openDocument, onDocumentSelect, onCategorySelect, categoryAction, activeCategory, categories = new Map(), layoutNodes = layoutKnowledgeNodes, domeLayoutNodes = layoutKnowledgeNodes, pageSize = graphPageSize, turnPage, filterTag, overrides = new Map(), setRelation, dome = false, onModeChange, localOnly = false, documentActionLabel = '打开资料 ↗' }) {
    this.root = root;
    this.documents = new Map(docs.map(doc => [doc.id, doc]));
    this.turnPage = turnPage;
    this.overrides = overrides;
    this.setRelation = setRelation;
    this.dome = dome;
    this.onModeChange = onModeChange;
    this.layoutNodes = layoutNodes;
    this.domeLayoutNodes = domeLayoutNodes;
    this.onCategorySelect = onCategorySelect;
    this.categoryAction = categoryAction;
    this.activeCategory = activeCategory;
    this.catalog = localKnowledgeGraph(graphRequest(docs, docs), categories);
    this.docPages = new Map(docs.map((doc, i) => [doc.id, Math.floor(i / pageSize)]));
    this.openDocument = openDocument;
    this.onDocumentSelect = onDocumentSelect;
    this.documentActionLabel = documentActionLabel;
    this.filterTag = filterTag;
    this.abort = new AbortController();
    this.camera = { x: 0, y: 0, scale: 1, ...orientation };
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const visible = docs.slice(page * pageSize, (page + 1) * pageSize);
    const pages = Math.ceil(docs.length / pageSize);
    root.innerHTML = `
      <section class="knowledge-graph" aria-label="知识图谱">
        <div class="knowledge-graph-viewport" role="group" aria-label="图谱画布">
          <canvas class="knowledge-graph-lines" aria-hidden="true"></canvas>
          <div class="knowledge-graph-nodes"></div>
          <div class="knowledge-graph-preview" role="tooltip" hidden></div>
        </div>
        <div class="knowledge-graph-controls" role="group" aria-label="图谱缩放">
          <button type="button" aria-label="缩小" data-zoom="0.8">−</button>
          <button type="button" data-reset>总览</button>
          <button type="button" aria-label="放大" data-zoom="1.25">＋</button>
        </div>
        ${pages > 1 ? `<div class="knowledge-graph-pages">
          <button type="button" data-page="-1" ${page === 0 ? 'disabled' : ''}>上一页</button>
          <span>${page + 1} / ${pages}</span>
          <button type="button" data-page="1" ${page + 1 === pages ? 'disabled' : ''}>下一页</button>
        </div>` : ''}
        <div class="knowledge-graph-focus" hidden></div>
        ${categoryAction ? '<button type="button" class="knowledge-graph-category-action" data-graph-category-action hidden></button>' : ''}
      </section>`;
    this.viewport = root.querySelector('.knowledge-graph-viewport');
    this.canvas = root.querySelector('.knowledge-graph-lines');
    this.preview = root.querySelector('.knowledge-graph-preview');
    this.nodeLayer = root.querySelector('.knowledge-graph-nodes');
    this.focus = root.querySelector('.knowledge-graph-focus');
    this.categoryButton = root.querySelector('[data-graph-category-action]');
    this.context = this.canvas.getContext('2d');
    root.querySelectorAll('[data-page]').forEach(button => {
      button.onclick = () => turnPage(page + Number(button.dataset.page));
    });
    this.zoomButtons = [...root.querySelectorAll('[data-zoom]')];
    this.zoomButtons.forEach(button => {
      button.onclick = () => this.zoom(Number(button.dataset.zoom));
    });
    root.querySelector('[data-reset]').onclick = () => this.reset(true);
    this.viewport.classList.toggle('is-dome', this.dome);
    this.bindPointer();
    const body = graphRequest(visible, docs);
    const localGraph = localKnowledgeGraph(body, categories);
    this.mountGraph(localGraph);
    this.resize = new ResizeObserver(() => this.paint());
    this.resize.observe(this.viewport);
    const animate = now => {
      if (!this.reducedMotion.matches && !document.hidden) {
        this.phase = now / 1000;
        this.paint();
      }
      this.ambientFrame = requestAnimationFrame(animate);
    };
    this.phase = 0;
    if (!this.reducedMotion.matches) this.ambientFrame = requestAnimationFrame(animate);
    if (!localOnly) requestKnowledge('graph', body, AbortSignal.any([this.abort.signal, AbortSignal.timeout(4000)]))
      .then(graph => {
        if (this.abort.signal.aborted) return;
        // Preserve a drag or selection made while the equivalent local graph was visible.
        if (JSON.stringify(graph) !== JSON.stringify(localGraph) && !this.cameraTouched) this.mountGraph(graph);
      })
      .catch(() => { /* The local projection is already available. */ });
  }

  mountGraph({ nodes, edges }) {
    this.nodes = new Map(nodes.map(node => [node.id, node]));
    this.baseEdges = edges;
    this.catalogNodes = new Map([...this.catalog.nodes, ...nodes].map(n => [n.id, n]));
    this.refreshEdges();
    this.arrangePoints();
    this.buttons = new Map();
    this.labelWidths = new Map();
    this.nodeLayer.replaceChildren();
    for (const node of nodes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'knowledge-graph-node';
      button.dataset.node = node.id;
      button.dataset.type = node.type;
      button.style.setProperty('--pulse-delay', `${-(this.buttons.size % 6) * 0.58}s`);
      button.setAttribute('aria-label', `${typeName[node.type]} · ${node.label}`);
      button.setAttribute('aria-pressed', 'false');
      if (node.type === 'category') {
        if (node.category === this.activeCategory) button.setAttribute('aria-current', 'true');
        if (this.categoryAction?.(node.category)) button.setAttribute('aria-expanded', 'false');
      }
      const name = document.createElement('span');
      name.textContent = (node.type === 'tag' ? '# ' : '') + displayLabel(node, this.documents.get(node.documentId));
      this.labelWidths.set(node.id, 8 + [...name.textContent].reduce((width, char) =>
        width + (/[^\x00-\x7f]/.test(char) ? 9.5 : 5.6), 0));
      const pointMarker = document.createElement('i');
      pointMarker.setAttribute('aria-hidden', 'true');
      button.append(pointMarker, name);
      button.onclick = () => { this.clearPreview(); if (this.selected === node.id) this.dismissSelection(); else this.select(node.id); };
      button.onpointerenter = e => {
        if (e.pointerType === 'mouse' && !this.dragging) this.showPreview(node);
      };
      button.onpointerleave = () => this.clearPreview();
      button.onblur = () => this.clearPreview();
      button.addEventListener('focus', () => {
        if (!button.matches(':focus-visible')) return;
        const point = this.points.get(node.id);
        const projected = this.project(point);
        const x = this.width / 2 + this.camera.x + projected.x;
        const y = this.sceneCenterY() + this.camera.y + projected.y;
        this.showPreview(node);
        if (x < 55 || x > this.width - 55 || y < 25 || y > this.height - 25) {
          this.cameraTouched = true;
          this.moveCamera({ ...this.camera, x: -projected.x, y: -projected.y });
        }
      });
      this.buttons.set(node.id, button);
      this.nodeLayer.append(button);
    }
    this.reset(false);
  }

  arrangePoints() {
    const layout = this.dome ? this.domeLayoutNodes : this.layoutNodes;
    this.clustered = layout !== layoutKnowledgeNodes;
    this.domeSpacing = null;
    this.points = layout([...this.nodes.values()], this.documents, orientation);
    this.initialPoints = new Map([...this.points].map(([id, point]) => [id, { ...point }]));
    const positions = [...this.points.values()];
    const bounds = !this.clustered ? positions :
      positions.map(point => projectSpace(point, orientation.yaw, orientation.pitch, orientation.depth));
    this.overviewWidth = 2 * Math.max(0, ...bounds.map(point => Math.abs(point.x))) + 150;
    this.overviewHeight = 2 * Math.max(0, ...bounds.map(point => Math.abs(point.y))) + 88;
  }

  setActiveCategory(category) {
    this.activeCategory = category;
    for (const node of this.nodes.values()) {
      if (node.type !== 'category') continue;
      const button = this.buttons.get(node.id);
      if (node.category === category) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  }

  refreshEdges() {
    this.edges = editedGraphEdges([...this.nodes.values()], this.baseEdges, this.overrides);
    const edges = editedGraphEdges([...this.catalogNodes.values()], [...this.catalog.edges, ...this.baseEdges], this.overrides);
    this.neighbors = new Map([...this.catalogNodes.keys()].map(id => [id, new Set()]));
    for (const { from, to } of edges) {
      this.neighbors.get(from).add(to);
      this.neighbors.get(to).add(from);
    }
  }

  followNode(id) {
    if (this.nodes.has(id)) return this.select(id);
    const node = this.catalogNodes.get(id);
    const doc = node.documentId || [...this.documents.values()].find(d => d.category === node.label ||
      d.tags.some(t => 'tag:' + t.normalize('NFKC').trim().toLowerCase() === id))?.id;
    if (doc) this.turnPage(this.docPages.get(doc), id);
  }

  showPreview(node) {
    if (node.id === this.selected) return;
    this.hovered = node.id;
    const doc = this.documents.get(node.documentId);
    const excerpt = doc?.text?.trim().replace(/\s+/g, ' ').slice(0, 110);
    const description = excerpt || (doc ? '网页收藏' : `${this.neighbors.get(node.id).size} 条关联`);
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
    const node = this.nodes.get(id);
    const actionWasOpen = this.categoryActionNode === id;
    this.closeCategoryAction();
    if (node.type === 'category' && this.onCategorySelect?.(node.category)) {
      this.selected = null;
      this.focus.hidden = true;
      const action = this.categoryAction?.(node.category);
      if (action && !actionWasOpen) this.openCategoryAction(id, action);
      else this.paint();
      return;
    }
    this.cameraTouched = true;
    this.selected = id;
    this.onDocumentSelect?.(node.documentId ?? null);
    const point = this.points.get(id);
    const scale = Math.min(this.zoomRange().max, Math.max(this.camera.scale, 1.05, this.overviewScale() * 1.8));
    const linked = [...this.neighbors.get(id)];
    this.focus.hidden = false;
    this.focus.innerHTML = `<header><div><small>${typeName[node.type]}</small><h3>${escapeText(node.label)}</h3></div>${node.documentId ? `<button type="button" class="knowledge-secondary" data-open>${escapeText(this.documentActionLabel)}</button>` : node.type === 'tag' ? '<button type="button" class="knowledge-secondary" data-filter>按标签筛选</button>' : ''}<button type="button" data-dismiss aria-label="关闭节点">×</button></header>
      <div class="knowledge-graph-neighbors"><span>关联</span>${linked.map(other => `<button type="button" data-linked="${escapeText(other)}">${escapeText(this.catalogNodes.get(other).label)}</button>`).join('')}</div>`;
    const choices = [...this.catalogNodes.values()].filter(n => n.id !== id);
    if (choices.length && this.setRelation) {
      const options = choices.map(n => `<option value="${escapeText(n.id)}">${typeName[n.type]} · ${escapeText(n.label)}</option>`).join('');
      this.focus.insertAdjacentHTML('beforeend', `<details class="atlas-relations"><summary>编辑关联</summary><select aria-label="目标节点">${options}</select><button type="button" data-relation></button></details>`);
      const picker = this.focus.querySelector('select');
      const action = this.focus.querySelector('[data-relation]');
      const sync = () => { action.textContent = this.neighbors.get(id).has(picker.value) ? '取消关联' : '建立关联'; };
      picker.onchange = sync;
      sync();
      action.onclick = () => {
        const other = picker.value;
        this.setRelation(id, other, !this.neighbors.get(id).has(other));
        this.refreshEdges();
        this.select(id);
        this.focus.querySelector('details').open = true;
        const next = this.focus.querySelector('select');
        next.value = other;
        next.onchange();
        this.focus.querySelector('[data-relation]').focus();
      };
    }
    this.focus.querySelector('[data-dismiss]').onclick = () => { this.buttons.get(id)?.focus(); this.dismissSelection(); };
    this.focus.querySelectorAll('[data-linked]').forEach(button => button.onclick = () => {
      this.followNode(button.dataset.linked);
      if (this.focus.isConnected) this.focus.querySelector('button')?.focus();
    });
    this.focus.querySelector('[data-open]')?.addEventListener('click', () => this.openDocument(node.documentId));
    this.focus.querySelector('[data-filter]')?.addEventListener('click', () => this.filterTag(node.label));
    if (this.dome) {
      const yaw = -Math.atan2(point.x, point.z);
      const delta = yaw - this.camera.yaw;
      this.moveCamera({ ...this.camera, yaw: this.camera.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)),
        pitch: Math.atan2(point.y, Math.hypot(point.x, point.z)), scale });
      return;
    }
    const projected = this.project(point, { ...this.camera, scale });
    this.moveCamera({ ...this.camera, x: -projected.x, y: -projected.y, scale });
  }

  openCategoryAction(id, action) {
    this.categoryActionNode = id;
    this.buttons.get(id).setAttribute('aria-expanded', 'true');
    this.categoryButton.textContent = action.label;
    this.categoryButton.onclick = action.run;
    this.categoryButton.hidden = false;
    this.paint();
    this.categoryButton.focus({ preventScroll: true });
  }

  closeCategoryAction() {
    if (!this.categoryActionNode) return;
    this.buttons.get(this.categoryActionNode)?.setAttribute('aria-expanded', 'false');
    this.categoryActionNode = null;
    this.categoryButton.hidden = true;
    this.categoryButton.onclick = null;
  }

  positionCategoryAction(point) {
    if (!point || point.x < 0 || point.x > this.width || point.y < 0 || point.y > this.height) {
      this.closeCategoryAction();
      return;
    }
    const { offsetWidth, offsetHeight } = this.categoryButton;
    const left = point.x + 22 + offsetWidth <= this.width - 6 ? point.x + 22 : point.x - 22 - offsetWidth;
    this.categoryButton.style.left = clamp(left, 6, Math.max(6, this.width - offsetWidth - 6)) + 'px';
    this.categoryButton.style.top = clamp(point.y - offsetHeight / 2, 6, Math.max(6, this.height - offsetHeight - 6)) + 'px';
  }

  overviewScale() {
    const clustered = this.clustered;
    if (this.dome) return clustered ? 1.48 : 1;
    return Math.min(1.65, this.viewport.clientWidth * (clustered ? .97 : .86) / (this.overviewWidth * this.spread()),
      this.viewport.clientHeight * (clustered ? .90 : .60) / this.overviewHeight);
  }

  zoomRange() {
    const overview = this.overviewScale();
    return { min: overview * 0.76, max: Math.min(2, Math.max(1.1, overview * 1.95)) };
  }

  limitCamera(camera) {
    const { min, max } = this.zoomRange();
    if (this.dome) return { ...camera, x: 0, y: 0, pitch: clamp(camera.pitch, -Math.PI / 2, Math.PI / 2), scale: clamp(camera.scale, min, max) };
    const limited = {
      ...camera,
      scale: clamp(camera.scale, min, max),
      yaw: clamp(camera.yaw, -1, 1),
      pitch: clamp(camera.pitch, -0.72, 0.72),
    };
    let minX = 0, minY = 0, maxX = 0, maxY = 0;
    for (const point of this.points.values()) {
      const { x, y } = this.project(point, limited);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    const horizontal = this.viewport.clientWidth * 0.90;
    const vertical = this.viewport.clientHeight * 0.83;
    limited.x = clamp(camera.x, -Math.min(horizontal, maxX + 16), Math.min(horizontal, 16 - minX));
    limited.y = clamp(camera.y, -Math.min(vertical, maxY + 16), Math.min(vertical, 16 - minY));
    return limited;
  }

  spread() {
    if (this.clustered) return 1;
    return Math.max(1, Math.min(1.6, this.viewport.clientWidth / this.viewport.clientHeight));
  }

  fitDomeSpacing() {
    const overview = { ...orientation, scale: this.overviewScale() };
    const projected = [...this.initialPoints.values()].map(point => this.project(point, overview, false))
      .filter(point => !point.behind);
    const x = Math.max(1, ...projected.map(point => Math.abs(point.x)));
    const top = Math.max(1, ...projected.map(point => -point.y));
    const bottom = Math.max(1, ...projected.map(point => point.y));
    const sideMargin = Math.min(56, this.width * .12);
    const topMargin = Math.min(34, this.height * .10);
    const bottomMargin = Math.min(48, this.height * .12);
    return {
      x: Math.min(1.3, (this.width / 2 - sideMargin) / x),
      y: Math.min(1.08, (this.sceneCenterY() - topMargin) / top,
        (this.height - this.sceneCenterY() - bottomMargin) / bottom),
    };
  }

  sceneCenterY() { return this.height * 0.49; }

  project(point, camera = this.camera, expandDome = true) {
    const { yaw, pitch, depth, scale } = camera;
    if (this.dome) {
      // Azimuthal equidistant projection keeps the whole forward hemisphere continuous.
      const horizontal = Math.cos(yaw) * point.x + Math.sin(yaw) * point.z;
      const forward = -Math.sin(yaw) * point.x + Math.cos(yaw) * point.z;
      const vertical = Math.cos(pitch) * point.y - Math.sin(pitch) * forward;
      const facing = Math.sin(pitch) * point.y + Math.cos(pitch) * forward;
      const transverse = Math.hypot(horizontal, vertical);
      const angle = Math.atan2(transverse, facing);
      const radius = Math.min(this.viewport.clientWidth, this.viewport.clientHeight) * .34 * angle * scale;
      const factor = transverse ? radius / transverse : 0;
      const spacing = expandDome && this.domeSpacing;
      return {
        x: horizontal * factor * (spacing?.x ?? 1), y: vertical * factor * (spacing?.y ?? 1),
        lens: 1, distance: facing, behind: angle > Math.PI * .56,
      };
    }
    const p = projectSpace(point, yaw, pitch, depth);
    return { ...p, x: p.x * scale * this.spread(), y: p.y * scale };
  }

  dragNode(id, dx, dy) {
    const point = this.points.get(id);
    const origin = this.initialPoints.get(id);
    const { yaw, pitch, scale, depth } = this.camera;
    const { lens } = this.project(point);
    const x = dx / (scale * this.spread() * lens);
    const y = dy / (scale * lens);
    const forward = -Math.sin(pitch) * y;
    point.x = clamp(point.x + Math.cos(yaw) * x - Math.sin(yaw) * forward, origin.x - 120, origin.x + 120);
    point.y = clamp(point.y + Math.cos(pitch) * y, origin.y - 100, origin.y + 100);
    if (depth > 0.02) {
      point.z = clamp(point.z + (Math.sin(yaw) * x + Math.cos(yaw) * forward) / depth, origin.z - 80, origin.z + 80);
    }
  }

  dismissSelection() {
    this.onDocumentSelect?.(null);
    this.selected = null;
    this.focus.hidden = true;
    this.clearPreview();
    this.moveCamera({ ...this.camera, x: 0, y: 0, scale: this.overviewScale() });
  }

  reset(animate) {
    this.closeCategoryAction();
    if (this.selected) this.onDocumentSelect?.(null);
    this.selected = null;
    this.clearPreview();
    this.cameraTouched = false;
    this.focus.hidden = true;
    this.points = new Map([...this.initialPoints].map(([id, point]) => [id, { ...point }]));
    const camera = { x: 0, y: 0, scale: this.overviewScale(), ...orientation };
    if (animate) this.moveCamera(camera);
    else {
      this.camera = camera;
      this.paint();
    }
  }

  moveCamera(target, duration = 260) {
    cancelAnimationFrame(this.frame);
    const next = this.limitCamera(target);
    if (this.reducedMotion.matches) {
      this.camera = next;
      this.paint();
      return;
    }
    const start = performance.now();
    const from = this.camera;
    const tick = now => {
      const fraction = Math.min(1, (now - start) / duration);
      const ease = 1 - (1 - fraction) ** 3;
      this.camera = this.limitCamera({
        x: from.x + (next.x - from.x) * ease,
        y: from.y + (next.y - from.y) * ease,
        scale: from.scale + (next.scale - from.scale) * ease,
        yaw: from.yaw + (next.yaw - from.yaw) * ease,
        pitch: from.pitch + (next.pitch - from.pitch) * ease,
        depth: from.depth + (next.depth - from.depth) * ease,
      });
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
    const { min, max } = this.zoomRange();
    const next = clamp(scale * factor, min, max);
    if (next === scale) return;
    this.camera = this.limitCamera({ ...this.camera, x: x + (left - x) * next / scale,
      y: y + (top - y) * next / scale, scale: next });
    this.paint();
  }

  orbit(yaw, pitch) {
    const pivot = this.points.get(this.selected);
    const before = pivot && this.project(pivot);
    const next = this.limitCamera({ ...this.camera, yaw: this.camera.yaw + yaw, pitch: this.camera.pitch + pitch });
    if (pivot) {
      const after = this.project(pivot, next);
      next.x += before.x - after.x;
      next.y += before.y - after.y;
    }
    this.camera = this.limitCamera(next);
  }

  coast(vx, vy) {
    if (this.reducedMotion.matches) return;
    let last = performance.now();
    const tick = now => {
      const decay = Math.exp(-(now - last) / 180);
      const travel = 180 * (1 - decay);
      const { yaw, pitch } = this.camera;
      this.orbit(vx * travel, vy * travel);
      vx = this.camera.yaw === yaw ? 0 : vx * decay;
      vy = this.camera.pitch === pitch ? 0 : vy * decay;
      this.paint();
      last = now;
      if (Math.hypot(vx, vy) > 0.000035) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  toggleDome() {
    this.setDome(!this.dome);
  }

  setDome(dome) {
    if (this.dome === dome) return;
    this.closeCategoryAction();
    cancelAnimationFrame(this.frame);
    this.dome = dome;
    this.arrangePoints();
    this.viewport.classList.toggle('is-dome', dome);
    this.onModeChange?.(dome);
    this.clearPreview();
    if (this.selected) this.onDocumentSelect?.(null);
    this.selected = null;
    this.focus.hidden = true;
    this.camera = { x: 0, y: 0, ...orientation, scale: this.overviewScale() };
    this.cameraTouched = true;
    this.paint();
  }

  bindPointer() {
    const { viewport } = this;
    const options = { signal: this.abort.signal };
    let previousTap, lastTouchSwitch = -Infinity;
    viewport.addEventListener('dblclick', e => {
      if (!e.target.closest('[data-node]') && e.timeStamp - lastTouchSwitch > 400) this.toggleDome();
    }, options);
    let drag;
    let suppressClick = false;
    viewport.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      suppressClick = false;
      cancelAnimationFrame(this.frame);
      drag = { time: e.timeStamp, vx: 0, vy: 0, pointer: e.pointerId, x: e.clientX, y: e.clientY, node: e.target.closest('[data-node]')?.dataset.node };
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
      if (drag.node && !this.dome) {
        this.dragNode(drag.node, dx, dy);
      } else {
        const gain = 2 / Math.max(320, Math.min(this.width, this.height));
        const yaw = dx * gain, pitch = -dy * gain;
        const dt = Math.max(4, e.timeStamp - drag.time);
        const blend = 1 - Math.exp(-dt / 25);
        drag.vx += (clamp(yaw / dt, -0.005, 0.005) - drag.vx) * blend;
        drag.vy += (clamp(pitch / dt, -0.005, 0.005) - drag.vy) * blend;
        drag.time = e.timeStamp;
        this.orbit(yaw, pitch);
      }
      this.camera = this.limitCamera(this.camera);
      drag.x = e.clientX;
      drag.y = e.clientY;
      this.paint();
    }, options);
    const endDrag = e => {
      if (drag?.pointer !== e.pointerId) return;
      if (e.type === 'pointerleave' && viewport.hasPointerCapture(e.pointerId)) return;
      if (e.type === 'pointerup' && this.dragging && (!drag.node || this.dome) && e.timeStamp - drag.time < 90) {
        this.coast(drag.vx, drag.vy);
      }
      if (e.type === 'pointerup' && e.pointerType === 'touch' && !drag.node && !this.dragging) {
        if (previousTap && e.timeStamp - previousTap.time < 340 && Math.hypot(e.clientX - previousTap.x, e.clientY - previousTap.y) < 20) {
          this.toggleDome();
          lastTouchSwitch = e.timeStamp;
          previousTap = null;
        } else previousTap = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      } else previousTap = null;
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
    viewport.addEventListener('click', e => {
      if (!suppressClick && this.selected && !e.target.closest('[data-node]')) this.dismissSelection();
    }, options);
    document.addEventListener('pointerdown', e => {
      if (this.categoryActionNode && !this.categoryButton.contains(e.target) &&
          !this.buttons.get(this.categoryActionNode)?.contains(e.target)) this.closeCategoryAction();
    }, { ...options, capture: true });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.categoryActionNode) {
        e.stopImmediatePropagation();
        const trigger = this.buttons.get(this.categoryActionNode);
        this.closeCategoryAction();
        trigger?.focus({ preventScroll: true });
        return;
      }
      if (e.key === 'Escape' && this.selected && !this.root.closest('.has-detail') && !this.root.closest('.knowledge-atlas')?.querySelector('.atlas-search-tray:not([hidden])')) {
        e.stopImmediatePropagation();
        this.buttons.get(this.selected)?.focus();
        this.dismissSelection();
      }
    }, { ...options, capture: true });
    viewport.addEventListener('wheel', e => {
      e.preventDefault();
      const { left, top } = viewport.getBoundingClientRect();
      this.zoom(e.deltaY > 0 ? 0.92 : 1.08, e.clientX - left - this.width / 2, e.clientY - top - this.sceneCenterY());
    }, { ...options, passive: false });
  }

  paintSky(context) {
    context.save();
    context.translate(this.width / 2, this.sceneCenterY());
    context.setLineDash([]);
    context.shadowBlur = 0;
    context.globalAlpha = 1;
    context.strokeStyle = '#a6d3d124';
    context.lineWidth = .7;
    context.beginPath();
    for (const line of [...skyMeridians, ...skyParallels]) {
      let visible = false;
      for (const direction of line) {
        const p = this.project(direction, this.camera, false);
        if (!p.behind) {
          if (visible) context.lineTo(p.x, p.y);
          else context.moveTo(p.x, p.y);
        }
        visible = !p.behind;
      }
    }
    context.stroke();
    context.fillStyle = '#ffedbdab';
    for (const star of stars) {
      const p = this.project(star, this.camera, false);
      if (!p.behind) context.fillRect(p.x, p.y, 1.2, 1.2);
    }
    context.restore();
  }

  placeClusterLabels(projected, current) {
    const priority = id => {
      if (id === current) return 3;
      const node = this.nodes.get(id);
      if (node.type === 'category') return 2;
      return Number(node.category === this.activeCategory);
    };
    const ordered = [...projected].sort(([a], [b]) => priority(b) - priority(a));
    const occupied = [];
    for (const [id, point] of ordered) {
      const button = this.buttons.get(id);
      const category = this.nodes.get(id).type === 'category';
      const width = this.labelWidths.get(id);
      const offset = (category ? 13 : 9) * point.displayScale;
      const box = above => ({
        left: point.x - width / 2, right: point.x + width / 2,
        top: above ? point.y - offset - 16 : point.y + offset,
        bottom: above ? point.y - offset : point.y + offset + 16,
      });
      const canPlace = bounds => bounds.left >= 1 && bounds.right <= this.width - 1 &&
        bounds.top >= 1 && bounds.bottom <= this.height - 1 &&
        !occupied.some(other => bounds.left < other.right && bounds.right > other.left &&
          bounds.top < other.bottom && bounds.bottom > other.top) &&
        !ordered.some(([otherId, other]) => otherId !== id &&
          other.x > bounds.left - 4 && other.x < bounds.right + 4 &&
          other.y > bounds.top - 4 && other.y < bounds.bottom + 4);
      const below = canPlace(box(false));
      const above = !below && canPlace(box(true));
      const visible = below || above || category || id === current;
      button.classList.toggle('is-label-above', above || (!below && point.y > this.height - 36));
      button.classList.toggle('is-label-hidden', !visible);
      if (visible) occupied.push(box(button.classList.contains('is-label-above')));
    }
  }

  paint() {
    const { canvas, context, viewport } = this;
    const resized = this.width !== viewport.clientWidth || this.height !== viewport.clientHeight;
    this.width = viewport.clientWidth;
    this.height = viewport.clientHeight;
    if (!this.width || !this.height) return;
    if (this.dome && this.clustered && (resized || !this.domeSpacing)) this.domeSpacing = this.fitDomeSpacing();
    const density = Math.min(2, devicePixelRatio || 1);
    const pixelWidth = Math.round(this.width * density);
    const pixelHeight = Math.round(this.height * density);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      if (!this.cameraTouched) this.camera = { ...this.camera, x: 0, y: 0, scale: this.overviewScale() };
      else this.camera = this.limitCamera(this.camera);
    }
    const { x, y, scale } = this.camera;
    const { min, max } = this.zoomRange();
    for (const button of this.zoomButtons) {
      const limit = Number(button.dataset.zoom) < 1 ? scale <= min + 0.001 : scale >= max - 0.001;
      if (button.disabled !== limit) button.disabled = limit;
    }
    const projected = new Map();
    const clustered = this.clustered;
    const current = this.selected || this.hovered;
    const adjacent = this.neighbors.get(current);
    let index = 0;
    for (const [id, point] of this.points) {
      const drift = this.dragging || current ? 0 : Math.sin((this.phase || 0) * 0.72 + index++ * 2.9) * (clustered ? .7 : 3);
      const position = this.project(point);
      const p = { x: this.width / 2 + x + position.x + drift, y: this.sceneCenterY() + y + position.y + drift * 0.65 };
      const button = this.buttons.get(id);
      button.hidden = Boolean(position.behind);
      if (button.hidden) continue;
      projected.set(id, p);
      const displayScale = Math.max(0.72, Math.min(1.55, Math.max(0.8, scale) * position.lens));
      p.displayScale = displayScale;
      button.style.zIndex = Math.max(2, Math.round(position.distance + 400)) + (current === id ? 2000 : 0);
      button.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${displayScale})`;
      button.style.setProperty('--label-size', `${8.8 / displayScale}px`);
      const pressed = String(id === this.selected);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      const related = current === id || adjacent?.has(id);

      button.classList.toggle('is-dimmed', Boolean(current && !related));
      button.classList.toggle('is-highlighted', current === id);
    }
    if (clustered) this.placeClusterLabels(projected, current);
    if (this.categoryActionNode) this.positionCategoryAction(projected.get(this.categoryActionNode));
    if (projected.has(this.hovered)) {
      const { x: left, y: top } = projected.get(this.hovered);
      const { offsetWidth, offsetHeight } = this.preview;
      const nextX = left + 24 + offsetWidth <= this.width ? left + 24 : left - 24 - offsetWidth;
      this.preview.style.transform = `translate(${Math.max(8, nextX)}px, ${Math.max(8, Math.min(this.height - offsetHeight - 8, top - offsetHeight - 16))}px)`;
    }
    if (!context) return;
    context.setTransform(density, 0, 0, density, 0, 0);
    context.clearRect(0, 0, this.width, this.height);
    if (this.dome) this.paintSky(context);
    for (const edge of this.edges) {
      const a = projected.get(edge.from);
      const b = projected.get(edge.to);
      if (!a || !b) continue;
      const selected = edge.from === current || edge.to === current;
      if (edge.type === 'tag' && !selected) continue;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.setLineDash(edge.type === 'tag' ? [3, 6] : []);
      context.lineDashOffset = selected && !this.reducedMotion.matches ? -(this.phase || 0) * 16 % 9 : 0;
      const gradient = context.createLinearGradient(a.x, a.y, b.x, b.y);
      gradient.addColorStop(0, selected ? '#fff7d4' : '#ffd68d');
      gradient.addColorStop(1, selected ? '#ffcb79' : '#c49658');
      context.strokeStyle = gradient;
      context.lineWidth = selected ? 2.1 : 1.2;
      context.globalAlpha = selected ? 0.98 : current ? 0.24 : 0.72;
      context.shadowColor = '#ffb94bab';
      context.shadowBlur = selected ? 13 : 6;
      context.stroke();
      if (!this.reducedMotion.matches && edge.type !== 'tag' && (!current || selected)) {
        const progress = ((this.phase || 0) * (selected ? 0.62 : 0.27) + Math.abs(a.x - b.y) * 0.01) % 1;
        context.beginPath();
        context.arc(a.x + (b.x - a.x) * progress, a.y + (b.y - a.y) * progress, selected ? 2.5 : 1.65, 0, Math.PI * 2);
        context.fillStyle = '#fff1c2';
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
