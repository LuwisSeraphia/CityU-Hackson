import './chatStudio.css';
import { escapeText } from './WorkspacePanel.js';
import { ConversationStore } from '../state/ConversationStore.js';
import { ChatController } from '../state/ChatController.js';

/** Backend conversations with a local cache; no fallback to simulated replies. */
export class ChatDrawer {
  constructor(store, notify, { knowledgeSearch = () => [], graphRecall = () => '', client } = {}) {
    Object.assign(this, { store, notify, knowledgeSearch, graphRecall, officeRuns: new Map() });
    this.conversations = new ConversationStore();
    this.root = document.createElement('dialog'); this.root.className = 'chat-drawer'; this.root.setAttribute('aria-label', '对话内容');
    this.root.innerHTML = `
      <header class="studio-header">
        <h2>总控台</h2><button type="button" data-new>新对话</button><button type="button" data-history aria-controls="chat-history" aria-expanded="false">对话历史</button>
        <span class="studio-connection" data-connection role="status"></span>
        <button data-connect>重新连接</button><button data-close>返回办公室 ↗</button>
      </header>
      <div class="chat-console-layout">
      <section class="chat-conversation-view" aria-label="当前对话">
      <section class="studio-intro" aria-labelledby="chat-greeting">
        <button class="studio-mascot" type="button" aria-label="和读书的刘看山打招呼"></button>
        <div><h3 id="chat-greeting">有什么想交给伙伴？</h3>
        <p>继续上次的阅读，或从一个新问题开始。</p></div>
      </section>
      <div class="chat-drawer-messages" role="log" aria-live="polite"></div>
      <aside class="chat-source" hidden aria-label="引用来源"></aside>
      <div class="chat-run-state" role="status"></div>
      <div class="chat-backend-error" role="alert" hidden></div>
      <button class="studio-resume" data-resume hidden>恢复回答连接</button>
      <div class="studio-compose">
        <form>
          <textarea aria-label="输入消息" placeholder="输入消息，交给伙伴处理…" rows="2" maxlength="4000" required></textarea>
          <div class="focus-attachment" hidden>
            <button type="button" data-focus-preview aria-expanded="false"></button>
            <button type="button" data-focus-remove aria-label="移除原文">×</button>
            <div data-focus-detail hidden><p></p><label>取材范围 <select data-focus-intent>
              <option value="explain">理解选句</option><option value="resume">接着上次读</option>
              <option value="overview">梳理全文</option></select></label> <label data-focus-note-label><input type="checkbox" data-focus-note> 同时附上阅读备注</label><div data-focus-choices></div></div>
          </div>
          <footer>
            <select aria-label="选择对话伙伴">${store.getSnapshot().agents.map(a => `<option value="${escapeText(a.id)}">${escapeText(a.name)}</option>`).join('')}</select>
            <label class="studio-knowledge"><input type="checkbox" data-knowledge checked>使用阅读记忆</label>
            <button type="submit" class="studio-action" aria-label="发送消息" title="发送消息">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-7 7 7-7 7 7"/></svg>
            </button>
            <button type="button" class="studio-action" data-cancel hidden aria-label="停止回答" title="停止回答">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
            </button>
          </footer>
        </form>
        <div class="studio-hints">
          <span data-recall-note hidden>发送时会附上所选原文或匹配的资料片段</span>
          <span class="studio-key-hint">Enter 发送 · Shift+Enter 换行</span>
        </div>
        <section class="studio-prompts" aria-labelledby="reading-shelf-heading">
          <div class="reading-shelf-heading"><h4 id="reading-shelf-heading">接着上次读</h4><button type="button" data-library>打开写作台 ↗</button></div>
          <ul class="reading-shelf-rows"></ul>
        </section>
      </div></section>
      <button type="button" class="chat-history-scrim" data-history-scrim tabindex="-1" aria-hidden="true" hidden></button>
      <aside id="chat-history" class="chat-history" aria-labelledby="chat-history-title" hidden>
        <div class="chat-history-heading"><h3 id="chat-history-title">对话历史</h3><button type="button" data-collapse-history aria-label="折叠对话历史" title="折叠对话历史">×</button></div>
        <p class="chat-history-empty" role="status"></p>
        <ul class="chat-history-list"></ul>
      </aside>
      </div>`;
    document.querySelector('.workspace').append(this.root);
    this.controller = new ChatController(this.conversations, { ...(client ? { client } : {}), onChange: () => this.render(), onTask: event => this.syncOffice(event) });
    this.root.querySelector('[data-close]').onclick = () => this.close();
    this.root.querySelector('[data-new]').onclick = () => this.newConversation();
    this.narrowHistory = matchMedia('(max-width: 900px)');
    const historyToggle = this.root.querySelector('[data-history]');
    historyToggle.onclick = () => {
      this.setHistoryOpen(!this.historyOpen);
      if (this.historyOpen && this.narrowHistory.matches) this.root.querySelector('[data-collapse-history]').focus();
    };
    const collapseHistory = () => {
      this.setHistoryOpen(false);
      historyToggle.focus();
    };
    this.root.querySelector('[data-collapse-history]').onclick = collapseHistory;
    this.root.querySelector('[data-history-scrim]').onclick = collapseHistory;
    this.root.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.historyOpen &&
          (this.narrowHistory.matches || event.target.closest('.chat-history'))) {
        event.preventDefault();
        event.stopPropagation();
        collapseHistory();
      }
    });
    this.root.querySelector('.chat-history-list').onclick = event => {
      const button = event.target.closest('[data-conversation-id]');
      if (button) this.open(button.dataset.conversationId);
    };
    this.root.querySelector('[data-resume]').onclick = () => this.controller.resume();
    this.root.querySelector('[data-cancel]').onclick = () => this.controller.cancel();
    this.root.addEventListener('close', () => { document.body.classList.remove('conversation-mode'); this.onClose?.(); });
    this.root.querySelector('[data-connect]').onclick = async () => {
      await this.controller.connect();
      if (this.controller.ready) await this.controller.activate(this.conversations.active);
    };
    const form = this.root.querySelector('form'), input = form.querySelector('textarea'), select = form.querySelector('select[aria-label="选择对话伙伴"]');
    const mascot = this.root.querySelector('.studio-mascot');
    const knowledge = form.querySelector('[data-knowledge]');
    const react = pose => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || mascot.dataset.pose) return;
      mascot.dataset.pose = pose;
      this.poseTimer = setTimeout(() => { delete mascot.dataset.pose; }, 820);
    };
    mascot.onclick = () => react('look');
    const preview = form.querySelector('[data-focus-preview]'), detail = form.querySelector('[data-focus-detail]');
    const togglePreview = open => { detail.hidden = !open; preview.setAttribute('aria-expanded', String(open)); };
    form.querySelector('[data-focus-note]').onchange = event => {
      this.conversations.active.readingFocus.includeNote = event.target.checked;
      this.conversations.save();
    };
    preview.onclick = () => togglePreview(detail.hidden);
    form.querySelector('[data-focus-remove]').onclick = () => {
      delete this.conversations.active.readingFocus;
      togglePreview(false); this.conversations.save(); input.focus();
    };
    form.querySelector('[data-focus-intent]').onchange = event => {
      const session = this.conversations.active;
      session.readingFocus.intent = event.target.value;
      this.conversations.save();
    };
    knowledge.onchange = () => {
      if (!knowledge.checked && this.conversations.active) {
        delete this.conversations.active.readingFocus;
        togglePreview(false); this.conversations.save();
      }
      this.root.querySelector('[data-recall-note]').hidden = !knowledge.checked;
      if (knowledge.checked) react('turn');
    };
    this.root.querySelector('[data-recall-note]').hidden = !knowledge.checked;
    this.root.querySelector('.studio-prompts').onclick = event => {
      const prompt = event.target.closest('button')?.dataset.prompt;
      if (!prompt || input.disabled) return;
      const session = this.conversations.active;
      if (!session) return;
      const old = session.draftSuggestion;
      const replace = old && input.value.slice(old.start, old.start + old.text.length) === old.text;
      const start = replace ? old.start : input.value.length;
      const end = replace ? start + old.text.length : start;
      const separator = !replace && start && !/\s$/.test(input.value) ? '\n' : '';
      const inserted = separator + prompt;
      if (input.value.length - (end - start) + inserted.length > input.maxLength) {
        this.notify('输入内容已达到字数上限');
        return;
      }
      const focus = this.focusForButton?.(event.target.closest('button'));
      if (focus) {
        session.readingFocus = focus;
        knowledge.checked = true;
        this.root.querySelector('[data-recall-note]').hidden = false;
        togglePreview(false);
      }
      input.setRangeText(inserted, start, end, 'end');
      session.draftSuggestion = { start: start + separator.length, text: prompt };
      session.draft = input.value;
      this.conversations.save();
      input.focus();
    };
    input.oninput = () => {
      const session = this.conversations.active;
      if (!session) return;
      const mark = session.draftSuggestion;
      if (mark && input.value.slice(mark.start, mark.start + mark.text.length) !== mark.text) {
        // An edit before the suggestion shifts its unchanged suffix. Edits inside it make it user text.
        const suffix = session.draft.slice(mark.start);
        if (suffix.startsWith(mark.text) && input.value.endsWith(suffix)) mark.start = input.value.length - suffix.length;
        else delete session.draftSuggestion;
      }
      session.draft = input.value;
      this.conversations.save();
    };
    select.onchange = () => { if (this.conversations.active) { this.conversations.active.agentId = select.value; this.conversations.save(); } };
    input.onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); } };
    form.onsubmit = async event => {
      event.preventDefault();
      const session = this.conversations.active, text = input.value.trim();
      if (!text || !session || this.controller.busy) return;
      session.draft = text; this.conversations.save();
      let context = '';
      if (!session.readingFocus && this.root.querySelector('[data-knowledge]').checked) {
        const matches = this.knowledgeSearch(text);
        const hits = matches.filter(hit => hit.score >= (matches[0]?.score || 0) * .6);
        if (hits.length) context = '# 用户从本地知识墙选择的资料节选\n\n' + hits.map(hit => `## ${hit.title}\n原文第 ${hit.offset + 1} 字起${hit.sourceUrl ? '\n来源：' + hit.sourceUrl : ''}\n\n${hit.excerpt}`).join('\n\n');
      }
      const graphContext = this.root.querySelector('[data-knowledge]').checked ? this.graphRecall(text, session.readingFocus?.document_id) : '';
      await this.controller.send(text, { context, graphContext, recallReading: this.root.querySelector('[data-knowledge]').checked, focus: session.readingFocus });
      if (this.conversations.active === session) { input.value = session.draft || ''; if (!this.controller.busy) input.focus(); }
      if (this.conversations.storageFailed) notify('本地缓存无法保存，消息仍可从后端恢复');
    };
    this.unsubscribe = this.conversations.subscribe(() => this.render());
    this.controller.connect();
  }
  syncOffice({ agentId, text, status, runId }) {
    if (status === 'RUNNING') {
      this.store.assignTask(agentId, text);
      this.officeRuns.set(runId, this.store.getSnapshot().agents.find(a => a.id === agentId)?.taskId);
    } else {
      const agent = this.store.getSnapshot().agents.find(a => a.id === agentId);
      const task = this.store.getSnapshot().tasks.find(t => t.id === agent?.taskId);
      if (this.officeRuns.has(runId) && agent?.taskId === this.officeRuns.get(runId) && task?.name === text.slice(0, 240)) this.store.transition(agentId, status === 'SUCCEEDED' ? 'completed' : 'idle');
      this.officeRuns.delete(runId);
    }
  }
  newConversation(agentId = 'browser', draft = '') { const session = this.conversations.create(agentId); session.draft = draft; this.conversations.save(); this.openActive(); }
  setHistoryOpen(open) {
    this.historyOpen = open;
    this.root.querySelector('.chat-history').hidden = !open;
    this.root.querySelector('[data-history-scrim]').hidden = !open;
    this.root.querySelector('[data-history]').setAttribute('aria-expanded', String(open));
  }
  openConsole() {
    const { active, history } = this.conversations;
    this.open(active?.id || history[0]?.id);
  }
  open(id) {
    if (id) { if (!this.conversations.select(id)) return; if (this.narrowHistory.matches) this.setHistoryOpen(false); }
    else this.conversations.create();
    this.openActive();
  }
  openActive() {
    this.setHistoryOpen(this.historyOpen ?? !this.narrowHistory.matches);
    this.store.select(null); document.body.classList.add('conversation-mode');
    if (!this.root.open) this.root.show(); this.root.classList.add('is-open');
    const session = this.conversations.active;
    this.root.querySelector('textarea').value = session?.draft || '';
    this.root.querySelector('.chat-source').hidden = true;
    this.root.querySelector('[data-focus-detail]').hidden = true;
    this.root.querySelector('[data-focus-preview]').setAttribute('aria-expanded', 'false');
    if (session?.readingFocus) this.root.querySelector('[data-knowledge]').checked = true;
    this.render(); this.onShelfOpen?.(); this.controller.activate(session);
    if (matchMedia('(pointer: fine)').matches) this.root.querySelector('textarea').focus({ preventScroll: true });
  }
  close() { if (this.root.open) this.root.close(); document.body.classList.remove('conversation-mode'); this.root.classList.remove('is-open'); }
  avatar(agent) { return `<span class="conversation-avatar" style="--agent-color:${agent.color}" role="img" aria-label="${agent.name} 头像"><i class="portrait-ear left"></i><i class="portrait-ear right"></i><i class="portrait-eye left"></i><i class="portrait-eye right"></i><i class="portrait-nose"></i></span>`; }
  async showSource(identifier) {
    const request = this.sourceRequest = Symbol(), sessionId = this.conversations.activeId, panel = this.root.querySelector('.chat-source');
    panel.hidden = false; panel.innerHTML = '<p>正在读取后端来源…</p>';
    try {
      const source = await this.controller.client.evidence(identifier);
      if (request !== this.sourceRequest || this.conversations.activeId !== sessionId) return;
      panel.innerHTML = `<button data-source-close aria-label="关闭来源">×</button><h3>${escapeText(source.title || '引用来源')}</h3><p>${escapeText(source.text || source.excerpt || '暂无原文')}</p>`;
      if (source.anchor) {
        const paragraph = panel.querySelector('p'), quote = source.anchor.quote;
        const at = source.anchor.quote_offset ?? paragraph.textContent.indexOf(quote);
        if (at >= 0) {
          const mark = document.createElement('mark'); mark.textContent = quote;
          paragraph.replaceChildren(source.text.slice(0, at), mark, source.text.slice(at + quote.length));
        }
        const jump = document.createElement('button'); jump.textContent = '回到文中 ↗';
        jump.onclick = () => this.openFocusedSource(source.anchor, source.title).catch(error => this.notify(error.message));
        panel.append(jump);
      }
    } catch (error) {
      if (request !== this.sourceRequest || this.conversations.activeId !== sessionId) return;
      panel.innerHTML = `<button data-source-close aria-label="关闭来源">×</button><p>${escapeText(error.message)}</p>`; }
    panel.querySelector('[data-source-close]').onclick = () => { panel.hidden = true; };
  }
  render() {
    const session = this.conversations.active, controller = this.controller;
    const agents = this.store.getSnapshot().agents, log = this.root.querySelector('.chat-drawer-messages');
    const keepAtBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const empty = !session?.messages.length;
    const composer = this.root.querySelector('.studio-compose');
    const reveal = !empty && this.root.open && this.renderedSession === session.id &&
      this.root.classList.contains('studio-empty') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const previousTop = reveal ? composer.getBoundingClientRect().top : 0;
    const focus = session?.readingFocus;
    const attachment = this.root.querySelector('.focus-attachment');
    attachment.hidden = !focus;
    if (focus) {
      const labels = { explain: '选中段落', resume: '上次读到', overview: '全文' };
      attachment.querySelector('[data-focus-note-label]').hidden = !this.readingNote?.(focus.document_id);
      attachment.querySelector('[data-focus-note]').checked = !!focus.includeNote;
      attachment.querySelector('[data-focus-note]').disabled = controller.busy;
      const preview = attachment.querySelector('[data-focus-preview]');
      preview.textContent = '《' + focus.title + '》 · ' + labels[focus.intent];
      attachment.querySelector('p').textContent = focus.quote || '将依据整篇文章整理要点。';
      const intent = attachment.querySelector('select');
      intent.value = focus.intent;
      intent.options[0].disabled = !focus.quote;
      intent.options[1].disabled = !focus.checkpoint;
      for (const control of attachment.querySelectorAll('button, select')) control.disabled = controller.busy;
      const choices = attachment.querySelector('[data-focus-choices]');
      if (focus.choices?.length && !controller.busy) {
        attachment.querySelector('[data-focus-detail]').hidden = false;
        preview.setAttribute('aria-expanded', 'true');
        choices.replaceChildren(...focus.choices.map(choice => {
          const button = document.createElement('button');
          button.type = 'button'; button.textContent = choice.label;
          button.onclick = () => {
            Object.assign(focus, { offset: choice.offset, version: choice.version });
            delete focus.choices; this.conversations.save();
          };
          return button;
        }));
      } else choices.replaceChildren();
    }
    this.renderedSession = session?.id;
    this.root.classList.toggle('studio-submitting', empty && controller.busy && controller.runSession === session);
    this.root.classList.toggle('studio-empty', empty);
    this.root.querySelector('h2').textContent = empty ? '总控台' : session.title;
    this.renderHistory();
    this.root.querySelector('.studio-intro').hidden = !empty;
    this.root.querySelector('.studio-prompts').hidden = !empty;
    log.hidden = empty;
    log.innerHTML = session?.messages.length ? session.messages.map((m, index) => {
      const agent = agents.find(a => a.id === m.agentId) || agents[0];
      const citations = Array.isArray(m.citations) ? m.citations.filter(id => typeof id === 'string') : [];
      return `<article class="conversation-message ${m.role}">${m.role === 'assistant' ? this.avatar(agent) : '<span class="user-portrait" aria-label="用户头像">我</span>'}<div class="chat-bubble ${m.role}"><small>${m.role === 'assistant' ? agent.name : '你'}</small><p>${escapeText(m.text)}</p>${citations.map(id => `<button class="chat-citation" data-citation="${escapeText(id)}">查看来源 ${citations.indexOf(id) + 1}</button>`).join('')}${m.answer?.retryText && m.id ? `<button data-retry="${index}">重试回答</button>` : ''}${Array.isArray(m.answer?.warnings) ? m.answer.warnings.map(w => `<small class="chat-warning">${escapeText(w)}</small>`).join('') : ''}</div></article>`;
    }).join('') : '';
    log.querySelectorAll('[data-citation]').forEach(b => b.onclick = () => this.showSource(b.dataset.citation));
    log.querySelectorAll('[data-retry]').forEach(b => { b.disabled = controller.busy; b.onclick = () => { const m = session.messages[Number(b.dataset.retry)]; this.controller.send(m.answer.retryText, { retryMessageId: m.id }); }; });
    if (keepAtBottom) log.scrollTop = log.scrollHeight;
    const legacy = !!(session?.messages.length && !session.backendId);
    const connection = this.root.querySelector('[data-connection]');
    connection.dataset.ready = String(controller.ready);
    connection.textContent = controller.loading ? '连接中' : !controller.ready ? '未连接' :
      controller.health.mode === 'local_demo' ? '本地演示' : controller.health.mode === 'codex_cli' ? 'Codex CLI' : '已连接';
    const reconnect = this.root.querySelector('[data-connect]');
    reconnect.hidden = controller.ready || controller.loading;
    reconnect.disabled = controller.busy;
    const error = this.root.querySelector('.chat-backend-error'); error.hidden = !controller.error && !legacy; error.textContent = legacy ? '这是旧版本地演示记录。请新建对话使用后端，原记录仍保留。' : controller.error;
    const stages = { connecting: '正在连接并提交消息…', reconnecting: '正在恢复回答连接…', received: '后端已接收', retrieving: '正在读取上下文与资料…', generating: '后端正在生成回答…', complete: '回答已保存', failed: '本次运行已结束' };
    const another = controller.busy && controller.runSession?.id !== session?.id;
    this.root.querySelector('.chat-run-state').textContent = controller.busy ? (another ? '另一个会话正在回答，可切回查看或停止。' : stages[controller.stage] || '后端正在处理…') : '';
    const cancel = this.root.querySelector('[data-cancel]');
    cancel.hidden = !(controller.runSession?.pendingRunId || session?.pendingRunId);
    cancel.disabled = !!controller.cancelling;
    cancel.setAttribute('aria-label', controller.cancelling ? '正在停止回答' : '停止回答');
    this.root.querySelector('[data-resume]').hidden = !session?.pendingRunId || controller.busy;
    const send = this.root.querySelector('[type="submit"]');
    send.hidden = !cancel.hidden;
    send.disabled = controller.busy || controller.loading || legacy || !!session?.pendingRunId || !session?.draft?.trim();
    this.root.querySelector('textarea').disabled = controller.busy || legacy;
    const select = this.root.querySelector('select[aria-label="选择对话伙伴"]');
    select.value = agents.some(agent => agent.id === session?.agentId) ? session.agentId : agents[0].id;
    select.disabled = controller.busy || !empty || !!session?.pendingRunId;
    this.root.querySelector('[data-knowledge]').disabled = controller.busy || legacy;
    if (controller.busy && session?.pendingRunId && controller.runSession?.id === session.id) this.root.querySelector('textarea').value = '';
    if (reveal) {
      const offset = previousTop - composer.getBoundingClientRect().top;
      composer.animate([{ transform: `translateY(${offset}px)` }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
      log.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
    }
  }
  renderHistory() {
    const list = this.root.querySelector('.chat-history-list');
    const empty = this.root.querySelector('.chat-history-empty');
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.conversationId : null;
    const { history: sessions, activeId } = this.conversations;
    empty.hidden = sessions.length > 0;
    empty.textContent = this.controller.loading ? '正在载入对话历史…' : '暂无对话记录';
    list.replaceChildren(...sessions.map(session => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'history-conversation';
      button.dataset.conversationId = session.id;
      if (session.id === activeId) {
        button.classList.add('active');
        button.setAttribute('aria-current', 'true');
      }
      button.textContent = (!session.backendId && session.messages.length ? '旧记录 · ' : '') + (session.messages.length ? session.title : '草稿 · ' + (session.draft || session.pendingRequest?.text || session.title).trim().slice(0, 28));
      button.title = button.textContent;
      row.append(button);
      return row;
    }));
    if (focused) list.querySelector(`[data-conversation-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  dispose() { clearTimeout(this.poseTimer); this.controller.dispose(); this.unsubscribe(); this.root.remove(); document.body.classList.remove('conversation-mode'); }
}
