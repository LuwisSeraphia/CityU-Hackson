export function showReadingContext({ body, checkpoint, resume, excerpt: readExcerpt, signal, onResume, resumeHost }) {
  if (!resume) return;
  const card = document.createElement('section');
  card.className = 'reading-context';
  card.setAttribute('aria-label', '阅读上下文');
  const heading = document.createElement('h3');
  heading.textContent = '上次阅读';
  card.append(heading);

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
  if (resumeHost) {
    const title = document.createElement('h3');
    title.textContent = '上次阅读';
    resumeHost.replaceChildren(title, excerpt, button);
    resumeHost.hidden = false;
    signal.addEventListener('abort', () => {
      resumeHost.hidden = true;
      resumeHost.replaceChildren();
    }, { once: true });
  } else {
    card.append(excerpt, button);
    body.before(card);
    signal.addEventListener('abort', () => card.remove(), { once: true });
  }
}
