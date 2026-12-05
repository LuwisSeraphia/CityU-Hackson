import { focusFromEntry, prepareReadingFocus, focusDocument } from './ReadingFocus.js';
import { documentReadingBlocks } from './readingAnchors.js';
import { libraryEntries } from './KnowledgeLibraryView.js';
import { escapeText } from '../ui/WorkspacePanel.js';
import { icon } from '../ui/icons.js';

function shelfEntries(panel, memory, knowledge) {
  const entries = libraryEntries(knowledge.documents, memory, '');
  const fresh = entries.filter(entry => !entry.lastReadAt);
  const recent = entries.filter(entry => entry.lastReadAt).slice(0, fresh.length ? 2 : 3);
  return recent.concat(fresh.slice(0, 3 - recent.length)).map(entry => {
    const annotation = memory.getAnnotations(entry.doc.id).at(-1)?.parts[0];
    const selection = annotation || panel.readingHighlights?.records(entry.doc.id).entries[0];
    return { ...entry, selection, marked: !!selection, quote: selection?.quote || entry.checkpoint?.quote || '' };
  });
}

export function bindReadingShelf({ chat, knowledge, panel, memory, openLibrary, openArticle, notify }) {
  const shelf = chat.root.querySelector('.studio-prompts');
  const rows = shelf.querySelector('.reading-shelf-rows');
  let visible = [];
  let previous = null;
  function render() {
    if (!chat.root.open || shelf.hidden) return;
    visible = shelfEntries(panel, memory, knowledge);
    const html = visible.map(({ doc, type, quote, marked, checkpoint, lastReadAt }, index) => {
      const clue = quote.trim().replace(/\s+/g, ' ');
      const snippet = clue.length > 32 ? clue.slice(0, 32) + '…' : clue;
      const status = marked ? '有划线' : checkpoint?.finished ? '已读完' : checkpoint ?
        '已读 ' + Math.round(checkpoint.progress * 100) + '%' : lastReadAt ? '最近读过' : '新收藏';
      const question = marked && snippet ? '帮我理解「' + snippet + '」' : checkpoint ? '接着上次读到的地方' : '梳理全文';
      const guide = /教程|手册|指南/.test(doc.title) ? '归纳操作步骤和前提' :
        /论证|研究|报告/.test(doc.title) ? '梳理观点和依据' :
        /故事|小说/.test(doc.title) ? '梳理人物与转折' : '梳理全文';
      const suggestion = !marked && !checkpoint ? guide : question;
      const prompt = '关于《' + doc.title + '》，' + suggestion + '。';
      const ask = Boolean(doc.text?.trim());
      return `<li class="reading-shelf-row"><span class="reading-shelf-icon">${icon(doc.sourceUrl ? 'web' : 'doc')}</span>
        <div class="reading-shelf-main"><button type="button" class="reading-title" data-entry="${index}">${escapeText(doc.title)}</button>
        <button type="button" class="reading-clue" ${ask ? 'data-focus-index="' + index + '" data-prompt="' + escapeText(prompt) + '"' : 'data-entry="' + index + '"'}>${ask ? escapeText(suggestion) : '打开原文'} <span aria-hidden="true">↗</span></button></div>
        <small>${escapeText(status)}</small></li>`;
    }).join('') || '<li class="reading-shelf-empty">读过的文章和新收藏会出现在这里。</li>';
    if (html !== previous) { rows.innerHTML = html; previous = html; }
  }
  shelf.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-library')) openLibrary();
    if (button?.hasAttribute('data-entry')) {
      const entry = visible[Number(button.dataset.entry)];
      if (!entry || button.disabled) return;
      button.disabled = true;
      try { await openArticle(entry.doc); }
      catch (error) { notify(error.message); }
      finally { button.disabled = false; }
    }
  });
  chat.focusForButton = button => visible[button.dataset.focusIndex] && focusFromEntry(visible[button.dataset.focusIndex]);
  chat.readingNote = id => memory.getNote(id);
  chat.controller.prepareFocus = async (focus, question) => {
    const payload = await prepareReadingFocus(focus, question, knowledge);
    if (focus.version !== payload.version) notify('已定位到新版原文。');
    if (focus.includeNote) payload.reader_note = memory.getNote(focus.document_id);
    return payload;
  };
  chat.openFocusedSource = async (anchor, title) => {
    const focus = { ...anchor, title };
    const doc = await focusDocument(focus, knowledge);
    const at = doc.text.startsWith(anchor.quote, anchor.offset) ? anchor.offset : -1;
    const exact = at >= 0 && doc.version === anchor.version;
    const first = doc.text.indexOf(anchor.quote);
    if (!exact && (first < 0 || first !== doc.text.lastIndexOf(anchor.quote))) {
      throw new Error('原文已变化，无法唯一定位。仍可在来源预览中查看引用时的文字。');
    }
    const pos = exact ? at : first;
    const blocks = documentReadingBlocks(doc);
    const i = blocks.findIndex(b => pos >= b.offset && pos < b.offset + b.text.length);
    if (i < 0) throw new Error('无法定位原文段落。');
    const block = blocks[i];
    await openArticle(doc, { documentId: doc.id, blockId: block.id, offset: pos, quote: anchor.quote,
      page: block.page, slide: block.slide });
    if (!exact) notify('已定位到新版原文。');
  };
  chat.onShelfOpen = render;
  const stop = knowledge.subscribe(render);
  window.addEventListener('focus', render);
  return () => { stop(); window.removeEventListener('focus', render); };
}
