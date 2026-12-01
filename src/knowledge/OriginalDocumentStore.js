function openOriginals() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('office-original-documents', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('originals');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function originalRequest(mode, operation) {
  const database = await openOriginals();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('originals', mode);
      const request = operation(transaction.objectStore('originals'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || new Error('Original file storage was interrupted'));
    });
  } finally {
    database.close();
  }
}

export const getOriginal = hash => originalRequest('readonly', store => store.get(hash));
export const presentationPdfKey = hash => `${hash}:presentation-pdf`;
export const saveOriginal = (hash, file, rendered) => originalRequest('readwrite', store => {
  if (rendered) store.put(rendered, presentationPdfKey(hash));
  return store.put(file, hash);
});
export const removeOriginal = hash => originalRequest('readwrite', store => {
  store.delete(presentationPdfKey(hash));
  return store.delete(hash);
});

export async function convertPresentation(file, signal) {
  const body = new FormData();
  body.append('file', file);
  const response = await fetch('/api/knowledge/render-presentation', {
    method: 'POST', body, signal: AbortSignal.any([signal, AbortSignal.timeout(100000)]),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error?.message || '无法转换 PowerPoint，请稍后重试。');
  }
  return response.blob();
}

export async function matchesOriginal(file, hash) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') === hash;
}
