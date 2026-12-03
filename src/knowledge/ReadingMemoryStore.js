const prefix = 'office-reading-memory-v1:';
const annotationPrefix = 'office-reading-annotations-v1:';
const notePrefix = 'office-reading-note-v1:';
export const READING_NOTE_LIMIT = 1000;
const ratio = value => Number.isFinite(value) && value >= 0 && value <= 1;

export class ReadingMemoryStore {
  constructor(storage) {
    this.storage = storage;
    this.unsaved = new Map();
    this.unsavedNotes = new Map();
    this.unsavedAnnotations = new Map();
    this.reconnections = new Map();
  }

  get(id) {
    if (this.unsaved.has(id)) return this.unsaved.get(id);
    try {
      const data = JSON.parse((this.storage ?? globalThis.localStorage).getItem(prefix + id));
      if (typeof data?.version === 'string' && Number.isInteger(data.offset) && data.offset >= 0 &&
          typeof data.quote === 'string' && data.quote && ratio(data.fraction) && ratio(data.progress)) return data;
    } catch { /* Reading remains available when storage is unavailable. */ }
    return null;
  }

  saveCheckpoint(id, checkpoint) {
    try {
      (this.storage ?? globalThis.localStorage).setItem(prefix + id, JSON.stringify(checkpoint));
      this.unsaved.delete(id);
      return true;
    } catch {
      this.unsaved.set(id, checkpoint);
      return false;
    }
  }

  unfinished(doc) {
    const checkpoint = this.get(doc.id);
    if (!checkpoint || checkpoint.finished || checkpoint.progress >= 1 ||
        !Number.isFinite(checkpoint.savedAt) || checkpoint.savedAt <= 0) return null;
    const hasVisualPosition = (doc.documentType === 'pdf' && checkpoint.pageNumber) ||
      (doc.documentType === 'pptx' && checkpoint.slideNumber);
    return doc.text?.trim() || hasVisualPosition ? { doc, checkpoint } : null;
  }

  latestUnfinished(documents) {
    let latest = null;
    for (const doc of documents) {
      const entry = this.unfinished(doc);
      if (entry && (!latest || entry.checkpoint.savedAt > latest.checkpoint.savedAt)) latest = entry;
    }
    return latest;
  }

  getNote(id) {
    if (this.unsavedNotes.has(id)) return this.unsavedNotes.get(id);
    try {
      return (this.storage ?? globalThis.localStorage).getItem(notePrefix + id)?.slice(0, READING_NOTE_LIMIT) ?? '';
    } catch {
      return '';
    }
  }

  saveNote(id, note) {
    const value = note.trim().slice(0, READING_NOTE_LIMIT);
    if (value !== this.getNote(id)) this.reconnections.delete(id);
    try {
      const storage = this.storage ?? globalThis.localStorage;
      if (value) storage.setItem(notePrefix + id, value);
      else storage.removeItem(notePrefix + id);
      this.unsavedNotes.delete(id);
      return true;
    } catch {
      this.unsavedNotes.set(id, value);
      return false;
    }
  }

  getAnnotations(id) {
    if (this.unsavedAnnotations.has(id)) return this.unsavedAnnotations.get(id);
    try {
      const records = JSON.parse((this.storage ?? globalThis.localStorage).getItem(annotationPrefix + id));
      if (!Array.isArray(records)) return [];
      return records.filter(record => typeof record?.id === 'string' && typeof record.note === 'string' &&
        record.parts?.length && Array.isArray(record.parts) && record.parts.every(part =>
          typeof part?.blockId === 'string' && typeof part.quote === 'string' &&
          Number.isInteger(part.start) && part.start >= 0 && part.end === part.start + part.quote.length &&
          part.end > part.start));
    } catch { return []; }
  }

  saveAnnotations(id, records) {
    try {
      const storage = this.storage ?? globalThis.localStorage;
      if (records.length) storage.setItem(annotationPrefix + id, JSON.stringify(records));
      else storage.removeItem(annotationPrefix + id);
      this.unsavedAnnotations.delete(id);
      return true;
    } catch {
      this.unsavedAnnotations.set(id, records);
      return false;
    }
  }

  remove(id) {
    this.reconnections.delete(id);
    const noteRemoved = this.saveNote(id, '');
    const annotationsRemoved = this.saveAnnotations(id, []);
    try {
      (this.storage ?? globalThis.localStorage).removeItem(prefix + id);
      this.unsaved.delete(id);
      return noteRemoved && annotationsRemoved;
    } catch {
      this.unsaved.set(id, null);
      return false;
    }
  }
}
