import { isAllowedPage } from './dom/identity.js';

// MV3 worker can be suspended at any time. No article text or state depends on its lifetime.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || !isAllowedPage(sender.url) || message?.type !== 'DOM_PROBE_READY') return;
  const ready = ['ready', 'partial'].includes(message.status);
  const count = Number.isSafeInteger(message.count) && message.count >= 0 ? message.count : 0;
  const tabId = sender.tab.id;
  chrome.action.setBadgeText({ tabId, text: ready ? String(Math.min(count, 999)) : '' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: message.status === 'ready' ? '#167d69' : '#9a7533' }).catch(() => {});
});

import { registerSidebarBridge } from './sidebar-bridge.js';
registerSidebarBridge(chrome);
