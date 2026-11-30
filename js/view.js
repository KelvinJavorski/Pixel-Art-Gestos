// Enquadramento do desenho na tela: zoom, pan e conversão tela <-> célula. Tudo em px CSS.
import {CONFIG} from './config.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export class View {
  constructor() { this.zoom = 1; this.px = 0; this.py = 0; this.area = {x: 0, y: 0, w: 100, h: 100}; this.n = 32; }
  setArea(a) { this.area = a; this.#clampPan(); }
  setSize(n) { this.n = n; }
  get cell() { return Math.min(this.area.w, this.area.h) / this.n * this.zoom; }
  get rect() {
    const {x, y, w, h} = this.area, s = this.cell * this.n;
    return {x: x + (w - s) / 2 + this.px, y: y + (h - s) / 2 + this.py, s};
  }
  reset() { this.zoom = 1; this.px = this.py = 0; }
  // zoom em torno de (x, y) + deslocamento
  zoomPan({x, y, dx = 0, dy = 0, scale = 1}) {
    this.px += dx; this.py += dy;
    const z = clamp(this.zoom * scale, CONFIG.view.minZoom, CONFIG.view.maxZoom), k = z / this.zoom;
    const cx = this.area.x + this.area.w / 2 + this.px, cy = this.area.y + this.area.h / 2 + this.py;
    this.px += (x - cx) * (1 - k); this.py += (y - cy) * (1 - k);
    this.zoom = z;
    this.#clampPan();
  }
  // o desenho nunca sai inteiro da tela
  #clampPan() {
    const s = this.cell * this.n, mx = (this.area.w + s) / 2 - Math.min(60, s / 2), my = (this.area.h + s) / 2 - Math.min(60, s / 2);
    this.px = clamp(this.px, -mx, mx); this.py = clamp(this.py, -my, my);
  }
  toCell(x, y) {
    const r = this.rect, c = this.cell;
    return {x: Math.floor((x - r.x) / c), y: Math.floor((y - r.y) / c)};
  }
  // histerese: só troca de célula quando passa da divisa por "snap" de célula
  toCellSticky(x, y, prev, snap) {
    const r = this.rect, u = (x - r.x) / this.cell, v = (y - r.y) / this.cell;
    const keep = (p, q) => q > p - snap && q < p + 1 + snap;
    return {x: prev && keep(prev.x, u) ? prev.x : Math.floor(u), y: prev && keep(prev.y, v) ? prev.y : Math.floor(v)};
  }
}
