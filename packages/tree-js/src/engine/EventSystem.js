export class EventSystem {
  constructor() { this.listeners = new Set(); this.history = []; this.sequence = 0; }
  emit(type, data = {}) {
    const event = { id: ++this.sequence, type, timestamp: new Date().toISOString(), ...data };
    this.history.push(event); if (this.history.length > 200) this.history.shift();
    for (const listener of this.listeners) { try { listener(event); } catch (error) { console.error('World event listener', error); } }
    return event;
  }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
}
export class WorldError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}
export const copy = value => structuredClone(value);
export const uid = () => crypto.randomUUID();
