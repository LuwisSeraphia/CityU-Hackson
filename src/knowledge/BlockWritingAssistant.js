import { AgentClient } from '../api/AgentClient.js';
import { blockText, flattenBlocks } from './BlockDocuments.js';

const actions = { explain: '解释', expand: '扩写', polish: '润色', supplement: '补充' };

export function openWritingAssistant(host, api, selected) {
  const block = (selected?.block?.id && flattenBlocks(api.getDocument()).find(item => item.id === selected.block.id))
    || api.getCurrentBlock();
  const quote = selected?.quote || api.getSelectedText();
  const original = blockText(block?.content);
  if (!block || (!original.trim() && !quote.trim())) throw new Error('请先选中一段文字，或将光标放到要处理的正文块。');

  const dialog = document.createElement('dialog');
  dialog.className = 'hackson-block-assistant';
  dialog.innerHTML = `<form>
    <h2>刘看山 · 写作助手</h2>
    <label>操作 <select name="action">${Object.entries(actions).map(([id, name]) => '<option value="' + id + '">' + name + '</option>').join('')}</select></label>
    <p data-assistant-context></p>
    <button class="knowledge-primary" type="submit">生成预览</button>
    <p role="status"></p>
    <label data-assistant-preview hidden>修改预览<textarea name="result" rows="6" maxlength="8000"></textarea></label>
    <button class="knowledge-primary" data-assistant-apply type="button" hidden></button>
    <button class="knowledge-secondary" data-assistant-cancel type="button">关闭</button>
  </form>`;
  const control = new AbortController();
  const form = dialog.querySelector('form');
  const status = form.querySelector('[role=status]');
  const action = form.elements.action;
  const preview = form.querySelector('[data-assistant-preview]');
  const apply = form.querySelector('[data-assistant-apply]');
  const context = form.querySelector('[data-assistant-context]');
  let prepared;
  function reset() {
    prepared = null;
    preview.hidden = apply.hidden = true;
    context.textContent = ['expand', 'polish'].includes(action.value)
      ? '生成结果将替换当前整块，确认前正文不会变化。'
      : action.value === 'explain' ? '解释会在确认后保存为独立批注。' : '补充内容会在确认后插入当前块下方。';
  }
  action.onchange = reset;
  form.onsubmit = async event => {
    event.preventDefault();
    reset();
    const task = action.value;
    const input = task === 'explain' ? quote || original : original;
    if (!input.trim()) { status.textContent = '该块没有可处理的文字。'; return; }
    form.querySelector('[type=submit]').disabled = action.disabled = true;
    status.textContent = '正在生成预览…';
    try {
      const assistant = new AgentClient(undefined, '/api/knowledge');
      const { text } = await assistant.request('/writing-assistant', {
        method: 'POST', body: JSON.stringify({ task, text: input.slice(0, 8000) }),
        signal: control.signal, timeoutMs: 45000,
      });
      if (!text?.trim()) throw new Error('模型未返回可用内容。');
      form.elements.result.value = text;
      prepared = task;
      preview.hidden = apply.hidden = false;
      apply.textContent = task === 'explain' ? '保存为批注' : task === 'supplement' ? '确认插入' : '确认替换当前块';
      status.textContent = '请确认预览后再应用。';
    } catch (error) {
      if (!control.signal.aborted) status.textContent = error.message;
    } finally {
      form.querySelector('[type=submit]').disabled = action.disabled = false;
    }
  };
  apply.onclick = () => {
    const text = form.elements.result.value.trim();
    if (!prepared || !text) return;
    try {
      const current = flattenBlocks(api.getDocument()).find(item => item.id === block.id);
      if (!current || blockText(current.content) !== original) throw new Error('原区块已修改或删除，请重新生成。');
      if (prepared === 'explain') {
        if (!api.addAIExplanation(text, block.id)) throw new Error('批注存储失败，请复制预览以保留。');
      } else if (prepared === 'supplement') api.insertBlocks([{ type: 'paragraph', content: text }], block.id, 'after');
      else api.updateBlock(block.id, { content: text });
      dialog.close();
    } catch (error) { status.textContent = error.message; }
  };
  form.querySelector('[data-assistant-cancel]').onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  dialog.addEventListener('close', () => { control.abort(); dialog.remove(); }, { once: true });
  host.append(dialog);
  reset();
  dialog.showModal();
  return () => { control.abort(); dialog.remove(); };
}
