import { ReadingExtensionClient } from './ReadingExtensionClient.js';
import { isAllowedPage } from '../../packages/reading-extension/src/dom/identity.js';

/** Sidebar entry for the installed extension. Captures remain transient until Save is clicked. */
export class ZhihuReadingLauncher {
  constructor({ onSave, notify, client = new ReadingExtensionClient() }) {
    Object.assign(this, { onSave, notify, client });
    this.root = document.createElement('section'); this.root.className = 'zhihu-reading-launcher';
    this.root.setAttribute('aria-label', '知乎阅读助手连接');
    this.root.innerHTML = `<div class="reading-launcher-heading"><div><small>HACKSON READING</small><h2>连接知乎，直接带回阅读内容</h2><p>在 Chrome 中打开知乎阅读，回到这里即可查看文章诊断。</p></div><span data-connection>正在检测扩展…</span></div>
      <label class="reading-url-label">知乎链接（可选）<input type="url" data-reading-url placeholder="https://www.zhihu.com/question/…/answer/…" aria-label="要打开的知乎链接"></label>
      <div class="reading-launcher-actions"><button type="button" data-open class="knowledge-primary">打开知乎并连接 ↗</button><button type="button" data-read class="knowledge-secondary" disabled>读取连接的文章</button></div>
      <p class="reading-launcher-status" data-status role="status">首次使用需安装一次扩展；之后从这里操作，无需点击扩展图标。</p>
      <details data-setup><summary>首次安装／更新扩展</summary><ol><li><a href="./reading-extension.zip" download="hackson-reading-extension.zip">下载阅读扩展安装包</a>并解压。</li><li>在 Chrome 打开 <code>chrome://extensions</code>，开启开发者模式，选择“加载已解压的扩展程序”，选中解压后的文件夹。</li><li>更新已有扩展时点击其“重新加载”，然后刷新本页。旧版 0.1 扩展需移除后加载新版，才能连接侧边栏。</li></ol><button type="button" data-copy>复制扩展管理地址</button><button type="button" data-check>重新检测连接</button><p>首次需安装扩展并在知乎正常登录。阅读器支持独立回答和专栏文章。</p></details>
      <div data-result hidden><div class="reading-result-summary"></div><details><summary>查看读取的段落</summary><ol data-paragraphs></ol></details><button type="button" data-save class="knowledge-primary">保存正文到阅读器</button></div>`;
    this.status = this.root.querySelector('[data-status]');
    this.openButton = this.root.querySelector('[data-open]'); this.readButton = this.root.querySelector('[data-read]');
    this.root.querySelector('[data-check]').onclick = () => this.check();
    this.root.querySelector('[data-copy]').onclick = async () => {
      try { await navigator.clipboard.writeText('chrome://extensions'); this.notify('已复制，在 Chrome 地址栏粘贴打开'); }
      catch { this.status.textContent = '请复制此地址，在 Chrome 地址栏打开：chrome://extensions'; }
    };
    this.openButton.onclick = () => this.open(); this.readButton.onclick = () => this.read();
    this.root.querySelector('[data-save]').onclick = () => {
      if (this.snapshot?.article) {
        try { this.onSave(this.snapshot.article); this.status.textContent = '已保存到本地知识区，可在下方已保存网页中阅读。'; }
        catch (error) { this.status.textContent = error.message; }
      }
    };
    this.focus = () => { if (this.client.token && this.root.isConnected && !this.root.closest('[hidden]') && !this.busy) this.read(); };
    window.addEventListener('focus', this.focus);
    this.check();
  }
  async check() {
    try {
      const connection = await this.client.ping(); if (!this.root.isConnected) return;
      this.root.querySelector('[data-connection]').textContent = `扩展已连接 · ${connection.version}`;
      this.root.querySelector('[data-setup]').open = false;
      this.status.textContent = '已就绪，点击“打开知乎并连接”，选择一篇独立回答后回到此页。';
    } catch (error) {
      if (!this.root.isConnected) return;
      this.root.querySelector('[data-connection]').textContent = '扩展未连接';
      this.root.querySelector('[data-setup]').open = true; this.status.textContent = error.message;
    }
  }
  async open(sourceUrl) {
    if (this.busy) return;
    const field = this.root.querySelector('[data-reading-url]');
    if (sourceUrl) field.value = sourceUrl;
    const url = field.value.trim() || 'https://www.zhihu.com/';
    if (!isAllowedPage(url)) { this.status.textContent = '请填写知乎独立回答、问题或专栏文章链接。'; return; }
    this.setBusy(true);
    this.snapshot = null;
    this.root.querySelector('[data-result]').hidden = true;
    try {
      await this.client.open(url);
      this.status.textContent = '知乎已在连接的标签页打开。请正常登录、打开独立回答或专栏文章；返回阅读器后会自动读取，也可手动点击读取。';
      this.root.querySelector('[data-connection]').textContent = '知乎标签页已连接';
    } catch (error) { this.status.textContent = error.message; this.root.querySelector('[data-setup]').open = true; }
    finally { this.setBusy(false); }
  }
  async read() {
    if (this.busy) return; this.setBusy(true);
    try {
      const result = await this.client.read(); if (!this.root.isConnected) return;
      this.snapshot = result; this.status.textContent = result.message;
      const article = result.article, target = this.root.querySelector('[data-result]'); target.hidden = !article;
      if (article) {
        const summary = this.root.querySelector('.reading-result-summary'); summary.replaceChildren();
        const h3 = document.createElement('h3'); h3.textContent = article.title || '标题未识别';
        const meta = document.createElement('p'); meta.textContent = `${article.author || '作者未识别'} · ${result.paragraphCount ?? article.blocks.filter(b => b.kind === 'paragraph').length} 段正文 · ${article.images.length} 张图片 · ${result.status}`;
        summary.append(h3, meta);
        const list = this.root.querySelector('[data-paragraphs]'); list.replaceChildren();
        for (const block of article.blocks) { const li = document.createElement('li'); li.textContent = block.text; list.append(li); }
      }
    } catch (error) { if (this.root.isConnected) this.status.textContent = error.message; }
    finally { this.setBusy(false); }
  }
  setBusy(value) { this.busy = value; this.openButton.disabled = value; this.readButton.disabled = value || !this.client.token; }
  dispose() { window.removeEventListener('focus', this.focus); this.root.remove(); }
}
