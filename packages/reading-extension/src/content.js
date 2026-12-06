import { createDOMProbe } from './dom/probe.js';
import { createPagePicker } from './page-picker.js';

if (!globalThis.hacksonReadingContentInstalled) {
  globalThis.hacksonReadingContentInstalled = true;
  installContent();
}

function installContent() {
  let picker;

  const probe = createDOMProbe({ document, onSnapshot(snapshot) {
    picker?.sync(snapshot.article);
    const count = snapshot.article?.blocks.filter(block => block.kind === 'paragraph').length || 0;
    // The worker receives counts only. Article content stays in this tab until inspected.
    try { chrome.runtime.sendMessage({ type: 'DOM_PROBE_READY', status: snapshot.status, count }).catch(() => {}); } catch { /* extension reloaded */ }
  } });
  picker = createPagePicker(document, probe.registry);
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === 'START_PAGE_PICKER') {
      if (!probe.scan().article) { respond({ ok: false }); return; }
      picker.start();
      respond({ ok: true });
      return;
    }
    if (!['GET_DOM_PROBE', 'GET_WRITING_CLIP'].includes(message?.type)) return;
    const latest = probe.scan();
    respond({
      ...latest,
      ...(message.type === 'GET_WRITING_CLIP' && { picked: picker.finish(latest.article) }),
      paragraphCount: latest.article?.blocks.filter(block => block.kind === 'paragraph').length || 0,
      domReferences: probe.registry.nodes.size,
      checkedAt: new Date().toISOString(),
    });
  });
}
