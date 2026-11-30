// Editor: documento, ferramentas e histórico. Não conhece câmera, toque nem tela: só células.
// Documento = {w, h, frames: [{layers: [{name, visible, data: Uint8ClampedArray RGBA}]}]}
export const TOOLS = ['lapis', 'borracha', 'balde', 'contagotas'];
export const TOOL_NAME = {lapis: 'Lápis', borracha: 'Borracha', balde: 'Balde', contagotas: 'Conta-gotas'};
export const PICO8 = ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8',
  '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'];
export const SIZES = [16, 32, 64];
export const isHex = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

// RGBA num inteiro na ordem da memória (little endian, como em todo iPhone/PC atual)
export const hexToU32 = h => (0xff000000 | parseInt(h.slice(5, 7), 16) << 16 | parseInt(h.slice(3, 5), 16) << 8 | parseInt(h.slice(1, 3), 16)) >>> 0;
export const u32ToHex = u => '#' + [u & 255, u >>> 8 & 255, u >>> 16 & 255].map(v => v.toString(16).padStart(2, '0')).join('');

const newLayer = (w, h, name = 'Camada 1') => ({name, visible: true, data: new Uint8ClampedArray(w * h * 4)});
export const newDoc = (w, h = w) => ({w, h, frames: [{layers: [newLayer(w, h)]}]});
const u32 = layer => layer.u32 ||= new Uint32Array(layer.data.buffer, layer.data.byteOffset, layer.data.length >> 2);

export function bresenham(x0, y0, x1, y1, plot) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  for (let e = dx + dy; ;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * e;
    if (e2 >= dy) { e += dy; x0 += sx; }
    if (e2 <= dx) { e += dx; y0 += sy; }
  }
}

export class Editor {
  constructor({size = 32, historyLimit = 100, onChange = () => {}} = {}) {
    this.doc = newDoc(size); this.frame = 0; this.layer = 0;
    this.tool = 'lapis'; this.color = PICO8[8]; this.palette = [...PICO8];
    this.limit = historyLimit; this.undoStack = []; this.redoStack = []; this.stroke = null;
    this.onChange = onChange;     // (tipo) => void; tipos: 'doc', 'tool', 'color', 'palette'
  }
  get activeLayer() { return this.doc.frames[this.frame].layers[this.layer]; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.doc.w && y < this.doc.h; }

  setTool(t) { if (TOOLS.includes(t) && t !== this.tool && !this.stroke) { this.tool = t; this.onChange('tool'); } }
  setColor(c) { if (!isHex(c)) return; this.color = c.toLowerCase(); this.onChange('color'); }
  addColor(c) {
    if (!isHex(c)) return;
    c = c.toLowerCase();
    if (!this.palette.includes(c)) { this.palette.push(c); this.onChange('palette'); }
    this.setColor(c);
  }

  // pixel final do frame atual (todas as camadas visíveis, de baixo para cima); 0 = transparente
  composite() {
    const {w, h} = this.doc, out = new Uint8ClampedArray(w * h * 4);
    for (const l of this.doc.frames[this.frame].layers) {
      if (!l.visible) continue;
      const s = l.data;
      for (let i = 0; i < s.length; i += 4) {
        const a = s[i + 3] / 255;
        if (!a) continue;
        const b = out[i + 3] / 255 * (1 - a), o = a + b;
        for (let k = 0; k < 3; k++) out[i + k] = (s[i + k] * a + out[i + k] * b) / o;
        out[i + 3] = o * 255;
      }
    }
    return out;
  }

  // ---- caneta (um traço inteiro = um passo do histórico) ----
  penDown(x, y) {
    if (this.stroke) return;
    this.stroke = {tool: this.tool, last: {x, y}, before: new Map(), layer: this.activeLayer, color0: this.color};
    if (this.tool === 'balde') this.#fill(x, y); else this.#apply(x, y);
  }
  penMove(x, y) {
    const s = this.stroke;
    if (!s || (s.last.x === x && s.last.y === y)) return;
    if (s.tool === 'contagotas') this.#apply(x, y);
    else if (s.tool !== 'balde') bresenham(s.last.x, s.last.y, x, y, (a, b) => this.#plot(a, b));
    s.last = {x, y};
    this.onChange('doc');
  }
  penUp() {
    const s = this.stroke; if (!s) return;
    this.stroke = null;
    this.#push(this.#patch(s.layer, s.before));
    this.onChange('doc');
  }
  penCancel() {
    const s = this.stroke; if (!s) return;
    this.stroke = null;
    const d = u32(s.layer);
    for (const [i, v] of s.before) d[i] = v;
    if (this.color !== s.color0) this.setColor(s.color0);
    this.onChange('doc');
  }
  #apply(x, y) {
    if (this.stroke.tool === 'contagotas') {
      if (!this.inside(x, y)) return;
      const v = new Uint32Array(this.composite().buffer)[y * this.doc.w + x];
      if (v >>> 24) this.setColor(u32ToHex(v));
    } else this.#plot(x, y);
    this.onChange('doc');
  }
  #plot(x, y) { if (this.inside(x, y)) this.#set(y * this.doc.w + x, this.stroke.tool === 'borracha' ? 0 : hexToU32(this.color)); }
  #set(i, v) {
    const s = this.stroke, d = u32(s.layer);
    if (d[i] === v) return;
    if (!s.before.has(i)) s.before.set(i, d[i]);
    d[i] = v;
  }
  #fill(x, y) {
    if (!this.inside(x, y)) return;
    const {w, h} = this.doc, d = u32(this.stroke.layer), to = hexToU32(this.color), from = d[y * w + x];
    if (from === to) return;
    const stack = [y * w + x];
    while (stack.length) {
      const i = stack.pop();
      if (d[i] !== from) continue;
      this.#set(i, to);
      const cx = i % w;
      if (cx > 0) stack.push(i - 1);
      if (cx < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w);
      if (i < w * (h - 1)) stack.push(i + w);
    }
    this.onChange('doc');
  }

  // ---- histórico: {layer, idx, before, after} (pixels trocados) ou {docs: [antes, depois]} ----
  #patch(layer, map) {
    const d = u32(layer), idx = [], before = [], after = [];
    for (const [i, v] of map) if (d[i] !== v) { idx.push(i); before.push(v); after.push(d[i]); }
    return idx.length ? {layer, idx, before, after} : null;
  }
  #push(step) {
    if (!step) return;
    this.undoStack.push(step); this.redoStack.length = 0;
    if (this.undoStack.length > this.limit) this.undoStack.shift();
  }
  #go(from, to, back) {
    if (this.stroke) this.penUp();
    const s = from.pop(); if (!s) return false;
    if (s.docs) this.doc = s.docs[back ? 0 : 1];
    else { const d = u32(s.layer), v = back ? s.before : s.after; s.idx.forEach((i, k) => { d[i] = v[k]; }); }
    to.push(s); this.onChange('doc');
    return true;
  }
  undo() { return this.#go(this.undoStack, this.redoStack, true); }
  redo() { return this.#go(this.redoStack, this.undoStack, false); }

  clear() {
    if (this.stroke) this.penUp();
    const l = this.activeLayer, d = u32(l), before = new Map();
    d.forEach((v, i) => { if (v) before.set(i, v); });
    d.fill(0);
    this.#push(this.#patch(l, before)); this.onChange('doc');
  }
  // muda o tamanho mantendo o desenho centralizado (encolher corta as bordas); não altera o documento atual
  resized(n) {
    const {w, h, frames} = this.doc, ox = Math.floor((n - w) / 2), oy = Math.floor((n - h) / 2), doc = newDoc(n);
    let lost = 0;
    doc.frames = frames.map(f => ({...f, layers: f.layers.map(l => {
      const nl = {...newLayer(n, n, l.name), visible: l.visible}, s = u32(l), d = u32(nl);
      s.forEach((v, i) => {
        if (!v) return;
        const x = i % w + ox, y = Math.floor(i / w) + oy;
        if (x < 0 || y < 0 || x >= n || y >= n) lost++; else d[y * n + x] = v;
      });
      return nl;
    })}));
    return {doc, lost};
  }
  resize(n) {
    if (this.stroke) this.penUp();
    if (!SIZES.includes(n) || n === this.doc.w) return;
    const {doc} = this.resized(n);
    this.#push({docs: [this.doc, doc]}); this.doc = doc; this.onChange('doc');
  }

  // ---- salvar / abrir ----
  serialize() {
    const b64 = d => { let s = ''; for (const v of d) s += String.fromCharCode(v); return btoa(s); };
    return {v: 1, w: this.doc.w, h: this.doc.h, palette: this.palette, color: this.color, tool: this.tool,
      frames: this.doc.frames.map(f => ({layers: f.layers.map(l => ({name: l.name, visible: l.visible, data: b64(l.data)}))}))};
  }
  // devolve false (sem mexer em nada) se o conteúdo salvo não for válido
  load(o) {
    try {
      if (o?.v !== 1 || !SIZES.includes(o.w) || o.w !== o.h || !o.frames.length) return false;
      const frames = o.frames.map(f => ({layers: f.layers.map(l => {
        const s = atob(l.data);
        if (s.length !== o.w * o.h * 4) throw new Error('tamanho');
        return {name: String(l.name), visible: l.visible !== false, data: Uint8ClampedArray.from(s, c => c.charCodeAt(0))};
      })}));
      if (frames.some(f => !f.layers.length)) return false;
      this.doc = {w: o.w, h: o.h, frames}; this.frame = this.layer = 0;
      this.undoStack.length = this.redoStack.length = 0; this.stroke = null;
      const pal = (Array.isArray(o.palette) ? o.palette : []).filter(isHex);
      if (pal.length) this.palette = pal;
      if (isHex(o.color)) this.color = o.color;
      if (TOOLS.includes(o.tool)) this.tool = o.tool;
      for (const k of ['doc', 'palette', 'color', 'tool']) this.onChange(k);
      return true;
    } catch { return false; }
  }
}
