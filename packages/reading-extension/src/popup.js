import { webPageKey } from './dom/identity.js';
import { APP_ORIGINS, DEFAULT_APP_ORIGIN, WRITING_APP_KEY, WRITING_IMPORT_KEY, WRITING_IMPORT_PARAM } from './bridge-config.js';

const importButton = document.querySelector('#import');
const selection = document.querySelector('#selection');
const images = document.querySelector('#images');
const pickButton = document.querySelector('#pick');
const allButton = document.querySelector('#all');
let clip = null, currentArticle = null, activeTabId = null;

pickButton.onclick = async () => {
  try {
    const result = await chrome.tabs.sendMessage(activeTabId, { type: 'START_PAGE_PICKER' });
    if (!result?.ok) throw new Error('还未读到正文，请等页面加载后重试。');
    window.close();
  } catch (error) {
    status.textContent = error.message;
  }
};
allButton.onclick = () => {
  clip.text = currentArticle.blocks.map(block => block.text).filter(Boolean).join('\n\n');
  selection.hidden = !clip.text;
  selection.textContent = clip.text.slice(0, 300) + (clip.text.length > 300 ? '…' : '');
  images.querySelectorAll('input').forEach(input => { input.checked = true; });
  status.textContent = '已选取当前页面可读取的正文和配图。';
  updateImportButton();
};

function updateImportButton() {
  importButton.disabled = !clip || (!clip.text && !images.querySelector(':checked'));
}
images.onchange = updateImportButton;

importButton.onclick = async () => {
  if (!clip) return;
  button.disabled = importButton.disabled = true;
  try {
    const selectedImages = Array.from(images.querySelectorAll(':checked'), input => clip.images[Number(input.value)]);
    const token = crypto.randomUUID();
    const saved = (await chrome.storage.session.get(WRITING_APP_KEY))[WRITING_APP_KEY];
    const origin = APP_ORIGINS.includes(saved) ? saved : DEFAULT_APP_ORIGIN;
    const tab = await chrome.tabs.create({ active: false });
    const importKey = WRITING_IMPORT_KEY + ':' + token;
    const oldImports = await chrome.storage.session.get(null);
    const expired = Object.keys(oldImports).filter(key => key.startsWith(WRITING_IMPORT_KEY + ':') && oldImports[key].expires < Date.now());
    if (expired.length) await chrome.storage.session.remove(expired);
    await chrome.storage.session.set({ [importKey]: {
      tabId: tab.id, origin, expires: Date.now() + 5 * 60_000,
      clip: { ...clip, images: selectedImages },
    } });
    await chrome.tabs.update(tab.id, { active: true, url: origin + '/#' + WRITING_IMPORT_PARAM + '=' + token });
  } catch {
    status.textContent = '无法打开 Hackson 写作台。请确认本地服务已启动后重试。';
  } finally {
    button.disabled = false;
    updateImportButton();
  }
};

const status = document.querySelector('#status'), summary = document.querySelector('#summary'), list = document.querySelector('#blocks');
const button = document.querySelector('#inspect'), details = document.querySelector('#details');
function entry(label, value) {
  const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = String(value || '未找到'); summary.append(dt, dd);
}
async function readCurrentTab(tab) {
  const message = { type: 'GET_WRITING_CLIP' };
  try {
    return await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  } catch {
    const target = { tabId: tab.id };
    await chrome.scripting.insertCSS({ target, files: ['picker.css'] });
    await chrome.scripting.executeScript({ target, files: ['content.js'] });
    return chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  }
}
async function inspect() {
  clip = currentArticle = null;
  pickButton.disabled = allButton.disabled = true;
  selection.hidden = images.hidden = true;
  images.querySelectorAll('label').forEach(label => label.remove());
  updateImportButton();
  button.disabled = true; summary.replaceChildren(); list.replaceChildren(); details.hidden = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('未找到当前标签页。');
    if (!webPageKey(tab.url)) {
      status.textContent = '请切换到普通网页。Chrome 设置、扩展页和本地文件无法读取。';
      return;
    }
    activeTabId = tab.id;
    const result = await readCurrentTab(tab);
    status.textContent = `${result.status} · ${result.message}`;
    if (result.article) {
      currentArticle = result.article;
      pickButton.disabled = allButton.disabled = false;
      clip = {
        key: result.article.key, title: result.article.title, author: result.article.author,
        text: result.picked?.text ?? (result.selectedText || ''), images: result.article.images.filter(image => /^https:\/\//i.test(image.url)),
      };
      const fullText = result.article.blocks.map(block => block.text).filter(Boolean).join('\n\n');
      const clipOrigin = (() => { try { return new URL(result.article.key).origin; } catch { return ''; } })();
      if (!APP_ORIGINS.includes(clipOrigin)) {
        chrome.storage.session.set({
          hacksonLatestClip: {
            expires: Date.now() + 10 * 60_000,
            clip: { ...clip, text: clip.text || fullText },
          },
        }).catch(() => {});
      }
      selection.hidden = !clip.text;
      selection.textContent = clip.text.length > 300 ? clip.text.slice(0, 300) + '…' : clip.text;
      images.hidden = !clip.images.length;
      clip.images.forEach((image, index) => {
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox'; checkbox.value = String(index);
        checkbox.checked = result.picked?.imageIds.includes(image.id) ?? false;
        checkbox.setAttribute('aria-label', image.caption || image.alt || '图片 ' + (index + 1));
        const preview = document.createElement('img');
        preview.src = image.url; preview.alt = image.alt;
        label.append(checkbox, preview); images.append(label);
      });
      updateImportButton();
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
    status.textContent = '无法读取此页面。请确认 Chrome 允许扩展访问当前网站，并刷新后重试。';
  } finally { button.disabled = false; }
}
button.onclick = inspect; inspect();
