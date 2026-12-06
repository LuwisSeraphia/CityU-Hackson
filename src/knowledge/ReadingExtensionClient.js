import { READING_EXTENSION_ID } from '../../packages/reading-extension/src/bridge-config.js';

export class ReadingExtensionClient {
  constructor(runtime = globalThis.chrome?.runtime) { this.runtime = runtime; this.token = null; }
  request(message) {
    return new Promise((resolve, reject) => {
      if (!this.runtime?.sendMessage) { reject(new Error('请在 Chrome 中打开此页面，并先安装或更新阅读扩展。')); return; }
      const timer = setTimeout(() => reject(new Error('扩展连接超时，请重新加载扩展并刷新本页。')), 10000);
      try {
        this.runtime.sendMessage(READING_EXTENSION_ID, message, response => {
          clearTimeout(timer);
          if (this.runtime.lastError || !response) reject(new Error('未连接阅读扩展，请完成首次安装，或更新扩展后刷新本页。'));
          else if (!response.ok) reject(new Error(response.error || '扩展未完成操作，请重试。'));
          else resolve(response);
        });
      } catch { clearTimeout(timer); reject(new Error('无法连接扩展，请确认使用 Chrome 且已完成首次安装。')); }
    });
  }
  async ping() { return this.request({ type: 'HACKSON_READING_PING' }); }
  async open(url) { const result = await this.request({ type: 'HACKSON_READING_OPEN', url }); this.token = result.token; return result; }
  async read() {
    if (!this.token) throw new Error('请先点击“打开知乎并连接”，在连接的标签页选择文章。');
    return (await this.request({ type: 'HACKSON_READING_READ', token: this.token })).result;
  }
  async capture(expand = false) {
    return (await this.request({ type: 'HACKSON_READING_CAPTURE', expand })).clip;
  }
}
