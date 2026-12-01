import { READING_NOTE_LIMIT } from './ReadingMemoryStore.js';

export function showReadingContext({ body, checkpoint, resume, excerpt: readExcerpt, doc, store, signal, onResume, onRecovery, compact }) {
  const card = document.createElement('section');
  card.className = 'reading-context';
  card.setAttribute('aria-label', '阅读上下文');
  const heading = document.createElement('h3');
  heading.textContent = resume ? '上次阅读' : '阅读备注';
  card.append(heading);

  if (resume) {
    const excerpt = document.createElement('blockquote');
    excerpt.className = 'reading-excerpt';
    const savedExcerpt = typeof checkpoint.excerpt === 'string' && checkpoint.excerpt
      ? checkpoint.excerpt : checkpoint.quote;
    excerpt.textContent = readExcerpt ? [...readExcerpt].slice(-120).join('').trim() : savedExcerpt.slice(0, 160);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'knowledge-secondary reading-resume';
    button.textContent = resume.approximate ? '继续阅读（近似位置）' : '继续阅读';
    button.addEventListener('click', onResume, { signal });
    card.append(excerpt, button);
    if (onRecovery) {
      const recovery = document.createElement('button');
      recovery.type = 'button';
      recovery.className = 'knowledge-secondary reading-recovery-trigger';
      recovery.textContent = '思维重连';
      recovery.addEventListener('click', () => onRecovery(recovery), { signal });
      card.append(recovery);
    }
  }

  const form = document.createElement('form');
  form.className = 'reading-note';
  const label = document.createElement('label');
  label.textContent = resume ? '我的阅读备注' : '记录读到这里时的想法或疑问';
  const input = document.createElement('textarea');
  input.rows = 2;
  input.maxLength = READING_NOTE_LIMIT;
  input.value = store.getNote(doc.id);
  label.append(input);
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'knowledge-secondary';
  save.textContent = '保存备注';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  form.append(label, save, status);
  form.addEventListener('input', () => { status.textContent = ''; }, { signal });
  form.addEventListener('submit', event => {
    event.preventDefault();
    input.value = input.value.trim();
    const saved = store.saveNote(doc.id, input.value);
    status.textContent = saved
      ? (input.value ? '备注已保存' : '备注已清除')
      : '浏览器存储不可用，备注变更仅在本次会话生效';
  }, { signal });
  if (compact) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '阅读备注';
    details.append(summary, form);
    if (!resume) heading.remove();
    card.append(details);
  } else card.append(form);
  body.before(card);
}
