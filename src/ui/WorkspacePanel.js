import { STATE_LABELS } from '../state/AgentStore.js';
export const escapeText = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

export class WorkspacePanel {
  constructor(store, getAnimationLoop) {
    this.store = store;
    this.getAnimationLoop = getAnimationLoop;
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'workspace-dialog';
    document.body.append(this.dialog);
    this.dialog.addEventListener('close', () => this.onClose?.());
    this.dialog.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if ('close' in button.dataset) this.dialog.close();
      if (button.dataset.agent) {
        this.dialog.close();
        this.store.select(button.dataset.agent);
      }
    });
  }

  open(page) {
    this.page = page;
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
  }

  render() {
    const p = this.page;
    const titles = { settings: '设置', notifications: '通知' };
    let html = '';
    if(p==='notifications') html=`<div class="notification-list">${this.store.getSnapshot().tasks.map(t=>`<article><strong>${escapeText(t.name)}</strong><small>${STATE_LABELS[t.status]||'已重置'} · ${new Date(t.createdAt).toLocaleString()}</small><button data-agent="${t.agentId}">查看伙伴 →</button></article>`).join('')||'<p>暂无任务通知。</p>'}</div>`;
    if(p==='settings') html='<p>调整办公室场景的动画播放。</p><label class="workspace-setting">动画速度<select id="preference-speed"><option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label><label class="workspace-setting">暂停动画<input id="preference-pause" type="checkbox"></label>';
    this.dialog.innerHTML=`<header><h2>${titles[p]||'工作空间'}</h2><button data-close aria-label="关闭">×</button></header>${html}`;
    if(p==='settings') {
      const loop = this.getAnimationLoop?.();
      const speed = this.dialog.querySelector('#preference-speed');
      const paused = this.dialog.querySelector('#preference-pause');
      speed.value = String(loop?.speed ?? 1);
      paused.checked = loop?.paused ?? false;
      speed.disabled = paused.disabled = !loop;
      if (loop) {
        speed.onchange = () => { loop.speed = Number(speed.value); };
        paused.onchange = () => { loop.paused = paused.checked; };
      }
    }
  }
  dispose() { this.dialog.remove(); }
}
