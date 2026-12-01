import { createDOMProbe } from './dom/probe.js';

const probe = createDOMProbe({ document, onSnapshot(snapshot) {
  const count = snapshot.article?.blocks.filter(block => block.kind === 'paragraph').length || 0;
  // The worker receives counts only. Article content stays in this tab until inspected.
  try { chrome.runtime.sendMessage({ type: 'DOM_PROBE_READY', status: snapshot.status, count }).catch(() => {}); } catch { /* extension reloaded */ }
} });
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'GET_DOM_PROBE') return;
  const latest = probe.scan();
  respond({ ...latest, paragraphCount: latest.article?.blocks.filter(block => block.kind === 'paragraph').length || 0, domReferences: probe.registry.nodes.size, checkedAt: new Date().toISOString() });
});
