import { documentReadingBlocks, fingerprint, readingPositionLabel, restoreAnchor, structureLocations } from './readingAnchors.js';
import { libraryDocumentType } from './KnowledgeLibraryView.js';
import { pdfReadingPage } from './PdfReadingView.js';
import { sectionAtParagraph, showFullReview, showSectionChoices } from './ArticleStructureView.js';
import { buildReconnectionExcerpt, showReadingReconnection } from './ReadingReconnection.js';
import { readCharactersAtCheckpoint, showRecallQuestion } from './ReadingRecallView.js';

const dismissedKey = 'office-reading-reminder-dismissed-v1';

export class ReadingRecoveryDialog {
  constructor({ openArticle, store }) {
    this.openArticle = openArticle;
    this.store = store;
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'reading-recovery-dialog';
    this.dialog.setAttribute('aria-labelledby', 'reading-recovery-title');
    this.dialog.innerHTML = `
      <button class="reading-recovery-close" type="button" aria-label="关闭">×</button>
      <h2 id="reading-recovery-title" tabindex="-1"></h2>
      <h3></h3>
      <dl></dl>
      <blockquote class="reading-excerpt"></blockquote>
      <p class="reading-recovery-status" role="status"></p>
      <div class="reading-recovery-content"></div>
      <div class="reading-recovery-actions">
        <button class="knowledge-secondary" type="button" data-cancel>取消</button>
        <button class="knowledge-secondary" type="button" data-resume hidden>继续上次阅读</button>
        <button class="knowledge-primary" type="button" data-continue></button>
      </div>`;
    document.body.append(this.dialog);
    this.primary = this.dialog.querySelector('[data-continue]');
    this.cancel = this.dialog.querySelector('[data-cancel]');
    this.resume = this.dialog.querySelector('[data-resume]');
    this.heading = this.dialog.querySelector('h2');
    this.status = this.dialog.querySelector('[role=status]');
    this.content = this.dialog.querySelector('.reading-recovery-content');
    this.primary.onclick = () => this.advance();
    this.resume.onclick = () => this.resumeReading();
    this.cancel.onclick = this.dialog.querySelector('.reading-recovery-close').onclick = () => this.close();
    this.dialog.addEventListener('cancel', event => {
      event.preventDefault();
      this.close();
    });
  }

  resolvePosition(entry) {
    if (!entry) return;
    const { doc, checkpoint } = entry;
    const paragraphs = documentReadingBlocks(doc);
    const visual = ['pdf', 'pptx'].includes(doc.documentType) && pdfReadingPage(doc, checkpoint, paragraphs);
    const visualIndex = visual ? paragraphs.findIndex(block => (block.page ?? block.slide) === visual.page) : -1;
    const anchor = visual
      ? (visualIndex >= 0 ? { index: visualIndex, fraction: 0, approximate: visual.approximate } : null)
      : restoreAnchor(paragraphs, checkpoint, fingerprint(doc.text), doc.text.length);
    if (!anchor && !visual) return;
    return { ...entry, anchor, paragraphs, visual };
  }

  reopen(entry, article) {
    const position = this.resolvePosition(entry);
    if (!position || !article) return;
    this.article = article;
    this.entry = position;
    this.show('position');
  }

  remind(entry) {
    const position = this.resolvePosition(entry);
    if (!position) return;
    const { doc, checkpoint } = position;
    const key = `${dismissedKey}:${doc.id}`;
    const signature = JSON.stringify([checkpoint.savedAt, checkpoint.version, checkpoint.offset]);
    try {
      if (sessionStorage.getItem(key) === signature) return;
    } catch { /* A disabled session store still allows one reminder per app load. */ }
    this.entry = { ...position, key, signature };
    this.show('reminder');
  }

  show(stage) {
    this.stage = stage;
    const { doc, checkpoint, anchor, paragraphs, visual } = this.entry;
    const reminder = stage === 'reminder';
    this.structure = null;
    this.incorrect = false;
    this.resetDetails(true);
    this.dialog.querySelector('h2').textContent = reminder ? '上次读到这里，要继续吗？' : '你上次读到哪里了？';
    this.dialog.querySelector('h3').textContent = doc.title;
    const fields = this.dialog.querySelector('dl');
    fields.replaceChildren();
    const source = doc.kind === 'zhihu' ? '知乎' : libraryDocumentType(doc);
    for (const [label, value] of [
      ['来源', source],
      ['上次位置', visual
        ? `第 ${visual.page} ${doc.documentType === 'pptx' ? '张幻灯片' : '页'}${visual.approximate ? '（近似）' : ''}`
        : `${readingPositionLabel(paragraphs[anchor.index], anchor.index)}${anchor.approximate ? '（近似）' : ''}`],
      ['阅读进度', `约 ${Math.floor(checkpoint.progress * 100)}%`],
    ]) {
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value;
      fields.append(term, description);
    }
    this.dialog.querySelector('blockquote').textContent =
      (typeof checkpoint.excerpt === 'string' && checkpoint.excerpt || checkpoint.quote).slice(0, 160);
    if (!reminder) this.status.textContent = anchor
      ? '启动思维重连会发送资料全文。选项和全文回顾可能包含尚未读到的内容。'
      : '当前位置没有可用于出题的提取文字，可直接继续阅读原件。';
    this.primary.textContent = reminder ? '继续阅读' : anchor ? '思维重连' : '继续上次阅读';
    this.resume.hidden = reminder || !anchor;
    if (!this.dialog.open) this.dialog.showModal();
    this.cancel.focus({ preventScroll: true });
  }

  openPosition(entry) {
    if (!entry.anchor) return;
    this.entry = entry;
    this.show('position');
  }

  resetDetails(visible) {
    this.dialog.querySelector('dl').hidden = !visible;
    this.dialog.querySelector('blockquote').hidden = !visible;
    this.content.replaceChildren();
    this.status.textContent = '';
    this.primary.hidden = false;
    this.primary.disabled = false;
    this.resume.hidden = true;
    this.cancel.textContent = '取消';
  }

  advance() {
    if (this.stage === 'reminder') {
      this.rememberDismissal();
      this.article = this.openArticle(this.entry.doc.id);
      if (this.article) {
        this.show('position');
        return;
      }
      this.close();
    } else if (this.stage === 'position' && !this.entry.anchor) {
      this.resumeReading();
    } else if (this.stage === 'position' || this.stage === 'structure-error') {
      this.loadStructure();
    } else if (this.stage === 'choices' && this.incorrect) {
      this.renderReview();
    } else if (this.stage === 'review') {
      this.renderChoices();
    } else if (this.stage === 'matched') {
      this.loadRecall();
    } else if (this.stage === 'quiz') {
      this.advanceQuiz();
    } else if (this.stage === 'recall-error') {
      this.resumeReading();
    }
  }

  async loadStructure() {
    this.request?.abort();
    const controller = new AbortController();
    this.request = controller;
    this.stage = 'loading';
    this.resetDetails(false);
    this.heading.textContent = '正在分析资料结构';
    this.status.textContent = '正在分析全文，长文可能需要分批处理。';
    this.primary.hidden = true;
    this.heading.focus();
    const { doc, paragraphs, checkpoint } = this.entry;
    const version = fingerprint(doc.text);
    try {
      const response = await fetch('/api/knowledge/article-structure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: doc.id, version, title: doc.title,
          paragraphs: paragraphs.map(paragraph => paragraph.text),
          ...structureLocations(doc, paragraphs),
        }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(900000)]),
      });
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(result?.error?.message || '文章结构分析暂不可用。');
      if (fingerprint(doc.text) !== version) throw new Error('文章内容已更新，请重新打开思维重连。');
      if (result?.documentId !== doc.id || result.version !== version || !result.analysisId || !Array.isArray(result.sections) ||
          !sectionAtParagraph(result.sections, this.entry.anchor.index)) throw new Error('文章结构返回不完整，请重试。');
      this.structure = result;
      this.renderChoices();
    } catch (error) {
      if (controller.signal.aborted) return;
      this.stage = 'structure-error';
      this.heading.textContent = '暂时无法打开选段回忆';
      this.status.textContent = error.name === 'TimeoutError' ? '文章分析超时，请重试。'
        : error instanceof TypeError ? '无法连接文章分析服务，请重试。' : error.message;
      this.primary.hidden = false;
      this.primary.textContent = '重试分析';
      showReadingReconnection(this.content, {
        doc, store: this.store, signal: controller.signal,
        excerpt: buildReconnectionExcerpt(doc.text, checkpoint, version),
      });
      this.heading.focus();
    }
  }

  renderChoices() {
    this.stage = 'choices';
    this.resetDetails(false);
    this.heading.textContent = '你记得上次读到哪一部分吗？';
    if (this.incorrect) this.status.textContent = '上次的停留点在另一部分。可以查看各部分概要，再试一次。';
    showSectionChoices(this.content, this.structure, id => this.selectSection(id), this.incorrect, this.entry.paragraphs);
    this.primary.hidden = !this.incorrect;
    this.primary.textContent = '查看全文回顾';
    this.dialog.scrollTop = 0;
    this.heading.focus();
  }

  selectSection(id) {
    const expected = sectionAtParagraph(this.structure.sections, this.entry.anchor.index);
    if (id !== expected.id) {
      this.incorrect = true;
      this.renderChoices();
      return;
    }
    this.stage = 'matched';
    this.resetDetails(false);
    this.selectedSection = expected.id;
    this.readerNote = '';
    this.heading.textContent = '找对了上次读到的部分';
    const { anchor, paragraphs } = this.entry;
    this.status.textContent = `上次停在「${expected.title}」 · ${readingPositionLabel(paragraphs[anchor.index], anchor.index)}`;
    const note = this.store.getNote(this.entry.doc.id);
    if (note) {
      const label = document.createElement('label');
      label.className = 'reading-recall-consent';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.onchange = () => { this.readerNote = checkbox.checked ? note : ''; };
      label.append(checkbox, ' 同时发送已保存的阅读备注');
      this.content.append(label);
    }
    this.primary.textContent = '开始回忆测验';
    this.heading.focus();
  }

  async loadRecall() {
    const { doc, checkpoint, anchor, paragraphs } = this.entry;
    const { version, analysisId } = this.structure;
    if (checkpoint.version !== version || anchor.approximate || fingerprint(doc.text) !== version) {
      this.showRecallError('正文已更新，无法确认旧版的已读范围。继续阅读后可再试。');
      return;
    }
    const unit = checkpoint.pageNumber ?? checkpoint.slideNumber;
    const isPaginatedOriginal = ['pdf', 'pptx'].includes(doc.documentType) && checkpoint.contentHash === doc.fileHash &&
      Number.isInteger(unit);
    const readBefore = isPaginatedOriginal ? paragraphs.findIndex(block => (block.page ?? block.slide) >
      Math.min(checkpoint.readThroughPage || 0, unit - 1)) : -1;
    this.request?.abort();
    const controller = new AbortController();
    this.request = controller;
    this.stage = 'recall-loading';
    this.resetDetails(false);
    this.heading.textContent = '正在生成回忆测验';
    this.status.textContent = '题目会涵盖停留点之前已读过的部分，并按原文顺序排列。';
    this.primary.hidden = true;
    this.heading.focus();
    try {
      const response = await fetch('/api/knowledge/reading-recall', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: doc.id, version, analysisId, sectionId: this.selectedSection,
          interruptionParagraph: anchor.index,
          ...(isPaginatedOriginal ? { readBeforeParagraph: readBefore < 0 ? anchor.index : readBefore } : {}),
          ...(paragraphs[anchor.index].id ? { interruptionBlockId: paragraphs[anchor.index].id } : {}),
          readCharacters: readCharactersAtCheckpoint(paragraphs[anchor.index], checkpoint),
          ...(this.readerNote ? { readerNote: this.readerNote } : {}),
        }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(100000)]),
      });
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (fingerprint(doc.text) !== version) {
        this.showRecallError('正文已更新，请继续阅读后再试。');
        return;
      }
      if (!response.ok) {
        const retry = response.status === 409 ? () => this.loadStructure()
          : response.status >= 500 ? () => this.loadRecall() : null;
        this.showRecallError(result?.error?.message || '回忆测验暂不可用。', retry);
        return;
      }
      if (result?.analysisId !== analysisId || result.sectionId !== this.selectedSection ||
          !Array.isArray(result.questions) || result.questions.length !== 3) throw new Error('回忆测验返回不完整，请重试。');
      this.quiz = { questions: result.questions, answers: [], index: 0 };
      this.renderQuiz();
    } catch (error) {
      if (controller.signal.aborted) return;
      this.showRecallError(error.name === 'TimeoutError' ? '生成题目超时。'
        : error instanceof TypeError ? '无法连接测验服务。' : error.message, () => this.loadRecall());
    }
  }

  showRecallError(message, retry) {
    this.stage = 'recall-error';
    this.resetDetails(false);
    this.heading.textContent = '暂时无法开始回忆测验';
    this.status.textContent = message;
    if (retry) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'knowledge-secondary';
      button.textContent = '重试';
      button.onclick = retry;
      this.content.append(button);
    }
    this.primary.textContent = '继续上次阅读';
    this.heading.focus();
  }

  renderQuiz() {
    this.stage = 'quiz';
    this.resetDetails(false);
    const { questions, answers, index } = this.quiz;
    const answer = answers[index];
    this.heading.textContent = `回忆测验 · 第 ${index + 1} / ${questions.length} 题`;
    const feedback = showRecallQuestion(this.content, {
      question: questions[index], answer, step: index + 1, total: questions.length, blocks: this.entry.paragraphs,
      onSelect: choice => {
        this.quiz.choice = choice;
        this.primary.disabled = false;
      },
    });
    if (answer === undefined) {
      this.primary.disabled = true;
      this.primary.textContent = '提交答案';
    } else if (index === 2) {
      this.status.textContent = '思维重连已完成，可以从上次停留的位置继续。';
      this.primary.textContent = '继续上次阅读';
    } else this.primary.textContent = '下一题';
    this.dialog.scrollTop = 0;
    (feedback ?? this.heading).focus();
  }

  advanceQuiz() {
    const quiz = this.quiz;
    if (quiz.answers[quiz.index] === undefined) {
      if (quiz.choice === undefined) return;
      quiz.answers[quiz.index] = quiz.choice;
      quiz.choice = undefined;
    } else if (quiz.index === 2) {
      this.resumeReading();
      return;
    } else quiz.index++;
    this.renderQuiz();
  }

  resumeReading() {
    const resume = this.article?.querySelector('.reading-resume') ??
      this.entry.trigger?.parentElement.querySelector('.reading-resume');
    this.close();
    resume?.click();
  }

  renderReview() {
    this.stage = 'review';
    this.resetDetails(false);
    this.heading.textContent = '全文回顾';
    showFullReview(this.content, this.structure, this.entry.paragraphs);
    this.primary.textContent = '返回选段';
    this.dialog.scrollTop = 0;
    this.heading.focus();
  }

  rememberDismissal() {
    try { sessionStorage.setItem(this.entry.key, this.entry.signature); } catch { /* Session storage is optional. */ }
  }

  close() {
    if (!this.dialog.open) return;
    const onArticle = this.stage !== 'reminder';
    if (!onArticle) this.rememberDismissal();
    this.request?.abort();
    this.request = null;
    this.quiz = null;
    this.selectedSection = null;
    this.readerNote = '';
    this.dialog.close();
    if (onArticle) (this.entry.trigger ?? this.article?.querySelector('.zhihu-back'))?.focus({ preventScroll: true });
    this.article = null;
    this.stage = null;
    this.entry = null;
  }

  closeArticle() { if (this.stage !== 'reminder') this.close(); }

  dispose() { this.close(); this.dialog.remove(); }
}
