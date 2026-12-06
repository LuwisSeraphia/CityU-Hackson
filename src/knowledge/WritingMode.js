export class WritingMode {
  constructor(editor, mount, flush, onModeChange) {
    Object.assign(this, { editor, mount, flush, onModeChange, mode: 'reading' });
    editor.isEditable = false;
  }

  set(mode) {
    if (this.mode === mode) return true;
    if (mode === 'reading' && !this.flush()) return false;
    const x = window.scrollX, y = window.scrollY;
    const panel = this.mount.closest('.zhihu-web-content');
    const panelTop = panel?.scrollTop;
    this.mode = mode;
    this.editor.isEditable = mode === 'editing';
    this.onModeChange(mode);
    if (panelTop !== undefined) panel.scrollTop = panelTop;
    window.scrollTo({ left: x, top: y, behavior: 'instant' });
    return true;
  }
}
