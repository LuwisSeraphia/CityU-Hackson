import { renderAsync } from 'docx-preview';

export async function drawWord(file, target) {
  const shadow = target.shadowRoot || target.attachShadow({ mode: 'open' });
  const content = document.createElement('div');
  const styles = document.createElement('div');
  shadow.replaceChildren(styles, content);
  content.addEventListener('click', event => {
    if (event.target.closest?.('a')) event.preventDefault();
  });
  await renderAsync(file, content, styles, {
    className: 'original-word',
    renderAltChunks: false,
    useBase64URL: true,
  });
  return content;
}
