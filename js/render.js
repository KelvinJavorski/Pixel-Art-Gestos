// Desenho na tela. Dois canvas: #art (o desenho; só redesenha quando muda) e #fx (cursor, mãos, anéis).
import {CONFIG} from './config.js';
import {drawIcon} from './icons.js';
import {TOOL_NAME} from './editor.js';

const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const MINT = '#5ff0b8', SUN = '#ffc857', CORAL = '#ff6b6b';
const SELECT = {1: 'lapis', 2: 'borracha', 3: 'balde', 4: 'contagotas'};

export class Renderer {
  constructor(art, fx, view, editor) {
    Object.assign(this, {art, fx, view, editor, a: art.getContext('2d'), f: fx.getContext('2d'), dirty: true, fxDirty: true, opts: {grid: true, skel: true}});
    this.buf = document.createElement('canvas'); this.chk = document.createElement('canvas');
    this.resize();
  }
  resize() {
    const v = CONFIG.view;
    this.dpr = Math.min(devicePixelRatio || 1, v.maxDpr, Math.sqrt(v.maxPixels / (innerWidth * innerHeight)));
    for (const c of [this.art, this.fx]) { c.width = Math.round(innerWidth * this.dpr); c.height = Math.round(innerHeight * this.dpr); }
    this.dirty = this.fxDirty = true;
  }
  docChanged() { this.docDirty = true; this.dirty = true; }
  #updateBuf() {
    const {w, h} = this.editor.doc;
    if (this.buf.width !== w || this.buf.height !== h || !this.chkOk) {
      this.buf.width = w; this.buf.height = h;
      this.chk.width = w * 2; this.chk.height = h * 2;
      const c = this.chk.getContext('2d');
      c.fillStyle = '#d9dbe3'; c.fillRect(0, 0, w * 2, h * 2); c.fillStyle = '#b9bcc9';
      for (let y = 0; y < h * 2; y++) for (let x = y & 1; x < w * 2; x += 2) c.fillRect(x, y, 1, 1);
      this.chkOk = true;
    }
    this.buf.getContext('2d').putImageData(new ImageData(this.editor.composite(), w, h), 0, 0);
    this.docDirty = false;
  }
  drawArt() {
    if (!this.dirty) return;
    this.dirty = false;
    if (this.docDirty !== false) this.#updateBuf();
    const {a, dpr} = this, r = this.view.rect, n = this.editor.doc.w;
    a.clearRect(0, 0, this.art.width, this.art.height);
    a.imageSmoothingEnabled = false;
    const x = Math.round(r.x * dpr), y = Math.round(r.y * dpr), s = Math.round((r.x + r.s) * dpr) - x;
    a.drawImage(this.chk, x, y, s, s);
    a.drawImage(this.buf, x, y, s, s);
    const cell = s / n;
    if (this.opts.grid && cell / dpr >= CONFIG.view.gridMinCell) {
      const t = Math.max(1, Math.round(dpr * .5));
      for (let i = 1; i < n; i++) {
        a.fillStyle = i % 8 ? 'rgba(20,16,40,.22)' : 'rgba(20,16,40,.5)';
        const p = Math.round(i * cell);
        a.fillRect(x + p, y, t, s); a.fillRect(x, y + p, s, t);
      }
    }
    a.strokeStyle = MINT; a.lineWidth = Math.max(1, 2 * dpr);
    a.strokeRect(x - dpr, y - dpr, s + 2 * dpr, s + 2 * dpr);
  }

  // cur = {x, y, cell, pen, source} | null; hands = engine.view
  drawFx(cur, hands, overlayOpen) {
    const {f, dpr} = this;
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.clearRect(0, 0, this.fx.width, this.fx.height);
    f.setTransform(dpr, 0, 0, dpr, 0, 0);
    f.lineCap = f.lineJoin = 'round';
    if (cur) this.#cursor(cur, overlayOpen);
    for (const h of hands.hands) this.#hand(h, hands);
    if (hands.zoom) {
      const {a, b} = hands.zoom;
      f.strokeStyle = SUN; f.lineWidth = 2; f.setLineDash([6, 6]);
      f.beginPath(); f.moveTo(a.x, a.y); f.lineTo(b.x, b.y); f.stroke(); f.setLineDash([]);
      this.#label('zoom e mover', (a.x + b.x) / 2, (a.y + b.y) / 2 - 18, SUN);
    }
  }
  #cursor(c, overlayOpen) {
    const {f, view, editor} = this, r = view.rect, n = editor.doc.w;
    if (!overlayOpen && c.cell && editor.inside(c.cell.x, c.cell.y)) {
      const s = r.s / n, x = r.x + c.cell.x * s, y = r.y + c.cell.y * s;
      if (!c.pen && editor.tool === 'lapis') { f.globalAlpha = .65; f.fillStyle = editor.color; f.fillRect(x, y, s, s); f.globalAlpha = 1; }
      f.lineWidth = 3; f.strokeStyle = '#120f22'; f.strokeRect(x - 1, y - 1, s + 2, s + 2);
      f.lineWidth = 1.5; f.strokeStyle = c.pen ? SUN : '#fff'; f.strokeRect(x - 1, y - 1, s + 2, s + 2);
    }
    if (c.source !== 'hand') return;                    // no toque/mouse o dedo ou o ponteiro já mostra o lugar
    f.fillStyle = c.pen ? SUN : '#fff'; f.strokeStyle = '#120f22'; f.lineWidth = 1.5;
    f.beginPath(); f.arc(c.x, c.y, c.pen ? 5 : 3.5, 0, 7); f.fill(); f.stroke();
    if (overlayOpen) return;
    const ix = Math.min(c.x + 14, innerWidth - 34), iy = Math.max(c.y - 38, 4);
    f.fillStyle = 'rgba(18,15,34,.85)'; f.fillRect(ix - 4, iy - 4, 32, 32);
    f.fillStyle = editor.color; f.fillRect(ix - 4, iy + 28, 32, 4);
    f.fillStyle = c.pen ? SUN : '#fff'; drawIcon(f, editor.tool, ix, iy, 2);
  }
  #hand(h, hands) {
    const {f} = this, col = h.pinch ? SUN : h.role === 'draw' ? MINT : '#8fb4ff', p = h.pts;
    if (this.opts.skel) {
      f.globalAlpha = .6; f.strokeStyle = col; f.lineWidth = 1.5;
      f.beginPath(); for (const [a, b] of BONES) { f.moveTo(p[a].x, p[a].y); f.lineTo(p[b].x, p[b].y); } f.stroke();
      f.globalAlpha = 1;
    }
    const top = {x: p[9].x, y: p[9].y};
    if (h.fistP) {
      this.#ring(top, h.size * .55, h.fistP, CORAL);
      this.#label('segure: desfazer', top.x, top.y - h.size * .55 - 14, CORAL);
    } else {
      let txt = h.role === 'draw' ? (h.pinch ? (hands.mode === 'draw' ? 'caneta' : 'pinça') : 'apontando') : h.pinch ? 'pinça'
        : h.count === 5 ? '5 · paleta' : SELECT[h.count] ? `${h.count} · ${TOOL_NAME[SELECT[h.count]]}` : 'ferramentas';
      if (h.fist) txt = 'punho';
      this.#label(txt, p[0].x, p[0].y + 16, col);
      if (h.selP) this.#ring(top, h.size * .5, h.selP, '#8fb4ff');
    }
  }
  #ring(c, r, k, col) {
    const {f} = this;
    f.lineWidth = 8; f.strokeStyle = 'rgba(18,15,34,.7)'; f.beginPath(); f.arc(c.x, c.y, r, 0, 2 * Math.PI); f.stroke();
    f.lineWidth = 5; f.strokeStyle = col; f.beginPath(); f.arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + k * 2 * Math.PI); f.stroke();
  }
  #label(txt, x, y, col) {
    const {f} = this;
    f.font = '600 12px ui-monospace,Menlo,Consolas,monospace'; f.textAlign = 'center'; f.textBaseline = 'middle';
    const w = f.measureText(txt).width + 14;
    x = Math.min(innerWidth - w / 2 - 4, Math.max(w / 2 + 4, x)); y = Math.min(innerHeight - 14, Math.max(14, y));
    f.fillStyle = 'rgba(18,15,34,.85)'; f.fillRect(x - w / 2, y - 10, w, 20);
    f.fillStyle = col; f.fillText(txt, x, y + .5);
  }
}
