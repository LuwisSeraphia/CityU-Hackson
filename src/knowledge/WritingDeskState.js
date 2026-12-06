const key = 'office-writing-desk-v1';

export function loadWritingDesk(storage) {
  try {
    const saved = JSON.parse(storage?.getItem(key) ?? 'null');
    return {
      readingId: typeof saved?.readingId === 'string' ? saved.readingId : null,
      closedReaderTabs: new Set((Array.isArray(saved?.closed) ? saved.closed : []).filter(id => typeof id === 'string')),
    };
  } catch {
    return { readingId: null, closedReaderTabs: new Set() };
  }
}

export function saveWritingDesk(storage, readingId, closedReaderTabs) {
  try {
    storage?.setItem(key, JSON.stringify({ readingId, closed: [...closedReaderTabs] }));
  } catch { /* The current desk can still be used in this tab. */ }
}
