import { blockTextNodes, restoreBlockPart, selectedBlockPart } from './ReadingTextRanges.js';
import { READING_NOTE_LIMIT } from './ReadingMemoryStore.js';

function covers(range, event) {
  return [...range.getClientRects()].some(rect =>
    rect.left <= event.clientX && event.clientX <= rect.right &&
    rect.top <= event.clientY && event.clientY <= rect.bottom);
}

export function mountArticleAnnotations(body, doc, blocks, nodes, store, onStorageError, onChange = () => {}) {
  const control = new AbortController();
  const { signal } = control;
  const entries = blocks.map((block, index) => ({ block, nodes: blockTextNodes(nodes[index]) }));
  const byId = new Map(entries.map(entry => [entry.block.id, entry.nodes]));
  const highlight = typeof Highlight === 'function' ? new Highlight() : null;
  if (highlight) CSS.highlights.set('article-annotations', highlight);
  const dialog = document.createElement('dialog');
  dialog.className = 'article-annotation-dialog';
  dialog.setAttribute('aria-labelledby', 'article-annotation-title');
  dialog.innerHTML = `<form>
    <h2 id="article-annotation-title"></h2>
    <blockquote></blockquote>
    <label>批注<textarea rows="4" maxlength="${READING_NOTE_LIMIT}"></textarea></label>
    <div class="article-annotation-actions">
      <button type="button" class="knowledge-danger" data-delete-annotation hidden>删除批注</button>
      <button type="button" class="knowledge-secondary" data-cancel-annotation>取消</button>
      <button type="button" class="knowledge-secondary" data-highlight-only>仅高亮</button>
      <button type="submit" class="knowledge-primary">保存</button>
    </div>
  </form>`;
  body.after(dialog);
  const form = dialog.querySelector('form');
  const field = dialog.querySelector('textarea');
  const remove = dialog.querySelector('[data-delete-annotation]');
  let annotations = [...store.getAnnotations(doc.id), ...(store.getExplanations?.(doc.id) ?? [])];
  let located = [];
  let draft;

  function repaint() {
    highlight?.clear();
    located = annotations.map(annotation => ({
      annotation,
      ranges: annotation.parts.flatMap(part => {
        const range = restoreBlockPart(byId.get(part.blockId) ?? [], part);
        if (!range) return [];
        highlight?.add(range);
        return [range];
      }),
    }));
  }

  function selectionParts(range) {
    return entries.map(({ block, nodes }) => selectedBlockPart(block.id, nodes, range)).filter(Boolean);
  }

  function open(annotation, event) {
    draft = annotation;
    dialog.querySelector('h2').textContent = annotation.id ? '编辑批注' : '添加批注';
    dialog.querySelector('blockquote').textContent = annotation.parts.map(({ quote }) => quote).join('\n');
    field.value = annotation.note || '';
    field.readOnly = annotation.kind === 'ai';
    form.querySelector('[type=submit]').hidden = field.readOnly;
    form.querySelector('[data-highlight-only]').hidden = field.readOnly;
    remove.hidden = !annotation.id;
    dialog.showModal();
    dialog.style.left = Math.max(8, Math.min(event.clientX, innerWidth - dialog.offsetWidth - 8)) + 'px';
    dialog.style.top = Math.max(8, Math.min(event.clientY, innerHeight - dialog.offsetHeight - 8)) + 'px';
    field.focus();
  }

  function annotationAt(event) {
    return located.findLast(({ ranges }) => ranges.some(range => covers(range, event)))?.annotation;
  }

  function openSelection(event) {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.startContainer) || !body.contains(range.endContainer)) return false;
    const parts = selectionParts(range);
    if (!parts.some(part => part.quote.trim())) return false;
    open({ parts }, event);
    return true;
  }

  body.addEventListener('contextmenu', event => {
    const selection = window.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed) {
      const range = selection.getRangeAt(0);
      if (covers(range, event) && openSelection(event)) event.preventDefault();
      return;
    }
    const annotation = annotationAt(event);
    if (!annotation) return;
    event.preventDefault();
    open(annotation, event);
  }, { signal });
  body.addEventListener('click', event => {
    if (!window.getSelection()?.isCollapsed) return;
    const annotation = annotationAt(event);
    if (annotation) open(annotation, event);
  }, { signal });

  function persist(next) {
    annotations = next;
    const saved = store.saveAnnotations(doc.id, next.filter(item => item.kind !== 'ai'));
    const ai = next.filter(item => item.kind === 'ai');
    const aiSaved = !store.saveExplanations || store.saveExplanations(doc.id, ai);
    repaint();
    onChange();
    window.getSelection()?.removeAllRanges();
    dialog.close();
    if (!saved || !aiSaved) onStorageError();
  }

  function saveNote(note) {
    const annotation = { ...draft, id: draft.id ?? crypto.randomUUID(), note };
    persist(draft.id ? annotations.map(item => item.id === draft.id ? annotation : item) : [...annotations, annotation]);
  }
  form.onsubmit = event => {
    event.preventDefault();
    const note = field.value.trim();
    if (!note) { field.focus(); return; }
    saveNote(note);
  };
  dialog.querySelector('[data-highlight-only]').onclick = () => saveNote('');
  remove.onclick = () => persist(annotations.filter(item => item.id !== draft.id));
  dialog.querySelector('[data-cancel-annotation]').onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  repaint();
  const dispose = () => {
    control.abort();
    if (highlight && CSS.highlights.get('article-annotations') === highlight) CSS.highlights.delete('article-annotations');
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  dispose.openSelection = openSelection;
  return dispose;
}
