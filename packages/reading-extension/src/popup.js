const status = document.querySelector('#status'), summary = document.querySelector('#summary'), list = document.querySelector('#blocks');
const button = document.querySelector('#inspect'), details = document.querySelector('#details');
function entry(label, value) {
  const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = String(value || '未找到'); summary.append(dt, dd);
}
async function inspect() {
  button.disabled = true; summary.replaceChildren(); list.replaceChildren(); details.hidden = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('未找到当前标签页。');
    const result = await chrome.tabs.sendMessage(tab.id, { type: 'GET_DOM_PROBE' });
    status.textContent = `${result.status} · ${result.message}`;
    if (result.article) {
      entry('页面', result.article.key); entry('标题', result.article.title); entry('作者', result.article.author);
      entry('段落', String(result.paragraphCount)); entry('标题层级', String(result.article.blocks.filter(b => b.kind === 'heading').length));
      entry('图片', String(result.article.images.length)); entry('原始 DOM 引用', String(result.domReferences));
      entry('检查时间', result.checkedAt);
      for (const block of result.article.blocks) {
        const item = document.createElement('li'), id = document.createElement('small'), text = document.createElement('p');
        id.textContent = `${block.kind} · ${block.id}`; text.textContent = block.text.slice(0, 500); item.append(id, text); list.append(item);
      }
      details.hidden = false;
    }
  } catch {
    status.textContent = '未连接内容脚本。请在 https://www.zhihu.com 的独立回答或文章页刷新后重试；其他网站不会注入脚本。';
  } finally { button.disabled = false; }
}
button.onclick = inspect; inspect();
