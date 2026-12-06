import { normalizeCategory } from './KnowledgeStore.js';

const key = 'office-writing-drafts-v1';

export class WritingDrafts {
  constructor(storage) {
    this.storage = storage;
    this.entries = new Map();
    try {
      const saved = JSON.parse(storage?.getItem(key) ?? '[]');
      if (Array.isArray(saved)) {
        for (const doc of saved) {
          if (typeof doc?.id === 'string' && typeof doc.title === 'string' &&
              typeof doc.text === 'string' && typeof doc.category === 'string' && Array.isArray(doc.tags)) {
            this.entries.set(doc.id, { ...doc, category: normalizeCategory(doc.category) });
          }
        }
      }
    } catch { /* Drafts can still be edited in memory. */ }
  }

  receiveImport(event) {
    if (event.key !== key || event.storageArea !== this.storage) return null;
    let saved;
    try { saved = JSON.parse(event.newValue); }
    catch { return null; }
    if (!Array.isArray(saved)) return null;
    let latest = null;
    for (const doc of saved) {
      if (typeof doc?.extensionImportToken !== 'string' || typeof doc.id !== 'string' ||
          typeof doc.title !== 'string' || typeof doc.text !== 'string' || !Array.isArray(doc.tags)) continue;
      const existing = this.entries.get(doc.id);
      if (existing?.extensionImportToken === doc.extensionImportToken || existing?.updatedAt > doc.updatedAt) continue;
      const normalized = { ...doc, category: normalizeCategory(doc.category) };
      this.entries.set(doc.id, normalized);
      if (!latest || normalized.updatedAt >= latest.updatedAt) latest = normalized;
    }
    return latest;
  }

  save(values, original) {
    const title = String(values.title ?? original?.title ?? '').trim().slice(0, 120);
    const text = values.text === undefined ? original?.text ?? '' : String(values.text).trim();
    if (!title || (!text && !values.allowEmpty && !original?.sourceUrl && original?.documentType !== 'pdf')) {
      throw new Error('请填写资料标题和正文。');
    }
    if (text.length > 100000) throw new Error('单份资料请控制在 10 万字符以内。');
    const now = Date.now();
    const doc = {
      ...original,
      id: original?.id ?? crypto.randomUUID(),
      title, text,
      category: normalizeCategory(values.category ?? original?.category),
      tags: values.tags === undefined ? original?.tags ?? [] :
        String(values.tags).split(/[,，]/).map(tag => tag.trim().slice(0, 24)).filter(Boolean).slice(0, 8),
      createdAt: original?.createdAt ?? now, updatedAt: now, lastViewedAt: now, isExample: false,
    };
    this.entries.set(doc.id, doc);
    return { doc, persisted: this.persist() };
  }

  remove(id) {
    this.entries.delete(id);
    return this.persist();
  }

  persist() {
    try {
      if (!this.storage) return false;
      this.storage.setItem(key, JSON.stringify([...this.entries.values()]));
      return true;
    } catch { return false; }
  }
}
