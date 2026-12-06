import { AgentClient } from '../api/AgentClient.js';
import kanshanLogo from '../ui/kanshan-logo.png';
import { escapeText as e } from '../ui/WorkspacePanel.js';
import { blockText, flattenBlocks } from './BlockDocuments.js';

const ACTIONS = [
  { id: 'supplement', icon: '🧩', name: '补充', hint: '结合知识卡片生成延伸段落，确认后自然落入当前段下方。', applyLabel: '✨ 落入文章下方' },
  { id: 'expand', icon: '✍️', name: '扩写', hint: '结合所选知识卡片丰富当前段落，确认后替换当前段。', applyLabel: '✨ 落入并替换当前段' },
  { id: 'polish', icon: '✨', name: '润色', hint: '优化语气、节奏与表达张力，确认后替换当前段。', applyLabel: '✨ 落入并替换当前段' },
  { id: 'explain', icon: '💡', name: '解释', hint: '提炼概念解释与知识对照，确认后保存为独立批注。', applyLabel: '💡 保存为批注' },
];

function suggestCards(knowledge, currentDocId, query) {
  const docs = (knowledge?.documents ?? []).filter(doc => doc.id !== currentDocId && doc.text?.trim());
  if (!docs.length) return [];
  const ranked = [];
  const seen = new Set();
  if (typeof knowledge?.search === 'function' && query.trim()) {
    for (const hit of knowledge.search(query.slice(0, 120), 4)) {
      const doc = docs.find(item => item.id === hit.documentId || item.id === hit.id);
      if (doc && !seen.has(doc.id)) { seen.add(doc.id); ranked.push(doc); }
    }
  }
  for (const doc of docs) {
    if (ranked.length >= 6) break;
    if (!seen.has(doc.id)) { seen.add(doc.id); ranked.push(doc); }
  }
  return ranked;
}

export function openWritingAssistant(host, api, selected, { knowledge, currentDocId } = {}) {
  const block = (selected?.block?.id && flattenBlocks(api.getDocument()).find(item => item.id === selected.block.id))
    || api.getCurrentBlock();
  const quote = selected?.quote || api.getSelectedText();
  const original = blockText(block?.content);
  if (!block || (!original.trim() && !quote.trim())) throw new Error('请先选中一段文字，或将光标放到要处理的正文块。');

  const cards = suggestCards(knowledge, currentDocId, quote || original);
  const selectedCardIds = new Set(cards.slice(0, 1).map(c => c.id));
  let currentTask = 'supplement';
  let prepared = null;

  const dialog = document.createElement('dialog');
  dialog.className = 'hackson-block-assistant hackson-assistant-card';
  dialog.innerHTML = `<form class="assistant-form">
    <header class="assistant-head">
      <div class="assistant-brand">
        <img src="${kanshanLogo}" alt="刘看山" class="assistant-avatar"/>
        <div>
          <h2>刘看山 · 写作助手</h2>
          <p class="assistant-sub">结合知识库卡片，直接生成并落入文章</p>
        </div>
      </div>
      <button class="assistant-close" data-assistant-cancel type="button" aria-label="关闭">×</button>
    </header>
    <blockquote class="assistant-quote" title="当前选中的文章段落">${e((quote || original).slice(0, 120))}${(quote || original).length > 120 ? '…' : ''}</blockquote>
    <div class="assistant-section">
      <span class="assistant-label">选择写作方式</span>
      <div class="assistant-mode-pills" role="radiogroup" aria-label="写作方式">
        ${ACTIONS.map(item => `
          <button type="button" class="assistant-mode-pill" data-action-pill="${item.id}" aria-pressed="${item.id === currentTask}">
            <span class="assistant-pill-icon" aria-hidden="true">${item.icon}</span>
            <span>${item.name}</span>
          </button>`).join('')}
      </div>
      <p class="assistant-hint" data-assistant-context></p>
    </div>
    ${cards.length ? `<div class="assistant-section">
      <span class="assistant-label">结合知识卡片 <small>（点选 1~3 张融入段落）</small></span>
      <div class="assistant-card-chips" data-card-chips>
        ${cards.map(doc => `
          <button type="button" class="assistant-card-chip" data-card-id="${e(doc.id)}" aria-pressed="${selectedCardIds.has(doc.id)}">
            <span class="assistant-card-cat">${e(doc.category || '知识')}</span>
            <span class="assistant-card-title">${e(doc.title)}</span>
          </button>`).join('')}
      </div>
    </div>` : ''}
    <div class="assistant-preview-wrap" data-assistant-preview hidden>
      <label class="assistant-label" for="assistant-result-box">生成预览（可微调后再落入文章）</label>
      <textarea id="assistant-result-box" name="result" rows="6" maxlength="8000"></textarea>
    </div>
    <p class="assistant-status" role="status"></p>
    <footer class="assistant-footer">
      <button class="knowledge-secondary" data-assistant-cancel type="button">取消</button>
      <button class="knowledge-primary assistant-submit" type="submit">✨ 生成预览</button>
      <button class="knowledge-primary assistant-apply" data-assistant-apply type="button" hidden></button>
    </footer>
  </form>`;

  const control = new AbortController();
  const form = dialog.querySelector('form');
  const status = form.querySelector('[role=status]');
  const preview = form.querySelector('[data-assistant-preview]');
  const submitBtn = form.querySelector('[type=submit]');
  const apply = form.querySelector('[data-assistant-apply]');
  const context = form.querySelector('[data-assistant-context]');

  function currentMeta() {
    return ACTIONS.find(item => item.id === currentTask) ?? ACTIONS[0];
  }
  function reset() {
    prepared = null;
    preview.hidden = apply.hidden = true;
    context.textContent = currentMeta().hint;
  }

  form.querySelectorAll('[data-action-pill]').forEach(btn => {
    btn.onclick = () => {
      if (submitBtn.disabled) return;
      currentTask = btn.dataset.actionPill;
      form.querySelectorAll('[data-action-pill]').forEach(el =>
        el.setAttribute('aria-pressed', String(el.dataset.actionPill === currentTask))
      );
      reset();
    };
  });

  form.querySelectorAll('[data-card-id]').forEach(btn => {
    btn.onclick = () => {
      if (submitBtn.disabled) return;
      const id = btn.dataset.cardId;
      if (selectedCardIds.has(id)) selectedCardIds.delete(id);
      else if (selectedCardIds.size < 3) selectedCardIds.add(id);
      else { status.textContent = '一次最多结合 3 张知识卡片。'; return; }
      btn.setAttribute('aria-pressed', String(selectedCardIds.has(id)));
      status.textContent = '';
    };
  });

  form.onsubmit = async event => {
    event.preventDefault();
    reset();
    const task = currentTask;
    const baseInput = task === 'explain' ? quote || original : original;
    if (!baseInput.trim()) { status.textContent = '该块没有可处理的文字。'; return; }

    const chosenCards = cards.filter(doc => selectedCardIds.has(doc.id));
    const cardContext = chosenCards.length
      ? `【结合以下知识卡片的观点与案例自然融入写作】\n${chosenCards.map(doc => `《${doc.title}》（${doc.category}）：${doc.text.slice(0, 320)}`).join('\n\n')}\n\n【当前文章段落】\n`
      : '';
    const payloadText = `${cardContext}${baseInput}`.slice(0, 8000);

    submitBtn.disabled = true;
    submitBtn.classList.add('is-loading');
    submitBtn.textContent = '正在结合知识生成…';
    status.textContent = chosenCards.length
      ? `正在融合「${chosenCards.map(c => c.title).join('、')}」生成预览…`
      : '正在生成预览…';

    try {
      const assistant = new AgentClient(undefined, '/api/knowledge');
      const { text } = await assistant.request('/writing-assistant', {
        method: 'POST',
        body: JSON.stringify({ task, text: payloadText }),
        signal: control.signal,
        timeoutMs: 45000,
      });
      if (!text?.trim()) throw new Error('模型未返回可用内容。');
      form.elements.result.value = text;
      prepared = task;
      preview.hidden = apply.hidden = false;
      preview.classList.remove('is-revealed');
      void preview.offsetWidth;
      preview.classList.add('is-revealed');
      apply.textContent = currentMeta().applyLabel;
      status.textContent = '已生成，可编辑微调后一键落入文章中。';
    } catch (error) {
      if (!control.signal.aborted) status.textContent = error.message;
    } finally {
      submitBtn.disabled = false;
      submitBtn.classList.remove('is-loading');
      submitBtn.textContent = '重新生成';
    }
  };

  function flashBlockInArticle(targetBlockId) {
    requestAnimationFrame(() => {
      const node = api.elementFor?.(targetBlockId);
      if (!node) return;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      node.classList.remove('hackson-block-landed');
      void node.offsetWidth;
      node.classList.add('hackson-block-landed');
      setTimeout(() => node.classList.remove('hackson-block-landed'), 1400);
    });
  }

  apply.onclick = () => {
    const text = form.elements.result.value.trim();
    if (!prepared || !text) return;
    try {
      const current = flattenBlocks(api.getDocument()).find(item => item.id === block.id);
      if (!current || blockText(current.content) !== original) throw new Error('原区块已修改或删除，请重新生成。');
      if (prepared === 'explain') {
        if (!api.addAIExplanation(text, block.id)) throw new Error('批注存储失败，请复制预览以保留。');
        flashBlockInArticle(block.id);
      } else if (prepared === 'supplement') {
        const paragraphs = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
        api.insertBlocks(paragraphs.map(p => ({ type: 'paragraph', content: p })), block.id, 'after');
        const all = flattenBlocks(api.getDocument());
        const idx = all.findIndex(item => item.id === block.id);
        flashBlockInArticle(all[idx + 1]?.id || block.id);
      } else {
        api.updateBlock(block.id, { content: text });
        flashBlockInArticle(block.id);
      }
      dialog.close();
    } catch (error) { status.textContent = error.message; }
  };

  form.querySelectorAll('[data-assistant-cancel]').forEach(btn => { btn.onclick = () => dialog.close(); });
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  dialog.addEventListener('close', () => { control.abort(); dialog.remove(); }, { once: true });
  host.append(dialog);
  reset();
  dialog.showModal();
  return () => { control.abort(); dialog.remove(); };
}
