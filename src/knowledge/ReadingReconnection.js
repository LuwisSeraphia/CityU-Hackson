export function buildReconnectionExcerpt(text, checkpoint, version) {
  if (!checkpoint || checkpoint.version !== version) return '';
  const end = checkpoint.readEnd ?? checkpoint.offset;
  if (!Number.isInteger(end) || end < 0 || end > text.length) return '';
  let start = Math.max(0, end - 4000);
  if (/[\uDC00-\uDFFF]/.test(text.charAt(start))) start++;
  return text.slice(start, end).trim();
}

function validResult(result, id) {
  const bounded = (value, max) => typeof value === 'string' && value.trim() && [...value].length <= max;
  return result?.requestId === id && ['ai', 'demo'].includes(result.mode) &&
    bounded(result.recap, 500) && bounded(result.nextStep, 250) &&
    Array.isArray(result.questions) && result.questions.length >= 1 && result.questions.length <= 2 &&
    result.questions.every(question => bounded(question, 200));
}

function renderResult(output, result) {
  output.replaceChildren();
  if (!result) return;
  const heading = document.createElement('h5');
  heading.textContent = result.mode === 'demo' ? '本地联调示例 · 固定提示' : 'AI 重连提示';
  const details = document.createElement('dl');
  output.append(heading, details);
  for (const [label, value] of [
    ['读到哪里了', result.recap],
    ['可以继续想什么', result.questions.join('\n')],
    ['接下来留意什么', result.nextStep],
  ]) {
    const title = document.createElement('dt');
    const detail = document.createElement('dd');
    title.textContent = label;
    detail.textContent = value;
    details.append(title, detail);
  }
}

export function showReadingReconnection(card, { excerpt, doc, store, noteForm, signal }) {
  const section = document.createElement('section');
  section.className = 'reading-reconnection';
  section.innerHTML = `<h4>思维重连</h4>
    <p>生成时会发送文章标题和最多 4000 字的已读摘录。</p>
    <label><input type="checkbox"> 同时发送已保存的阅读备注</label>
    <button type="button" class="knowledge-secondary">生成重连提示</button>
    <p role="status"></p>
    <div class="reading-reconnection-result"></div>`;
  card.append(section);
  const checkbox = section.querySelector('input');
  const button = section.querySelector('button');
  const status = section.querySelector('[role=status]');
  const output = section.querySelector('.reading-reconnection-result');
  let request;
  const payload = () => ({
    title: doc.title, excerpt, ...(checkbox.checked ? { readerNote: store.getNote(doc.id) } : {}),
  });

  function refresh() {
    request?.abort();
    request = null;
    checkbox.disabled = !excerpt || !store.getNote(doc.id);
    if (checkbox.disabled) checkbox.checked = false;
    const cached = store.reconnections.get(doc.id);
    const result = cached?.key === JSON.stringify(payload()) ? cached.result : null;
    button.disabled = !excerpt;
    button.textContent = result ? '重新生成' : '生成重连提示';
    status.textContent = excerpt ? '' : '继续阅读并保存新位置后，即可使用此前的已读摘录。';
    renderResult(output, result);
  }

  noteForm?.addEventListener('submit', refresh, { signal });
  checkbox.addEventListener('change', refresh, { signal });
  button.addEventListener('click', async () => {
    const data = payload();
    const requestId = crypto.randomUUID();
    const controller = new AbortController();
    request = controller;
    button.disabled = true;
    status.textContent = '正在生成重连提示…';
    try {
      const response = await fetch('/api/knowledge/reconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, requestId }),
        signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(95000)]),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error?.message || '重连服务暂不可用，请稍后重试。');
      if (!validResult(result, requestId)) throw new Error('重连服务返回了无效提示，请重试。');
      if (signal.aborted || controller.signal.aborted) return;
      store.reconnections.set(doc.id, { key: JSON.stringify(data), result });
      renderResult(output, result);
      status.textContent = '重连提示已生成。';
      button.textContent = '重新生成';
    } catch (error) {
      if (signal.aborted || controller.signal.aborted) return;
      status.textContent = error.name === 'TimeoutError' ? '生成超时，请重试。'
        : error instanceof TypeError ? '无法连接重连服务，请稍后重试。' : error.message;
    } finally {
      if (request === controller && !signal.aborted) {
        request = null;
        button.disabled = false;
      }
    }
  }, { signal });
  refresh();
}
