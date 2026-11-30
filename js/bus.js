// Barramento de eventos: cursor, penDown, penUp, penCancel, toolSelect, palette, zoomPan, undo, redo.
export class Bus {
  #m = new Map();
  on(type, fn) { if (!this.#m.has(type)) this.#m.set(type, []); this.#m.get(type).push(fn); return this; }
  emit(type, data = {}) { for (const fn of this.#m.get(type) || []) fn(data); }
}
