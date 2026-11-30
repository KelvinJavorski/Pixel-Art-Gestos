// Liga os eventos (de mãos, toque ou mouse) ao editor. É o único lugar que conhece tela E editor.
import {CONFIG} from './config.js';

export class App {
  // ui: {paletteOpen(), openPalette(), closePalette(), hover(x, y), pick(x, y) -> cor|null, blocked(x, y), toast(txt)}
  constructor(bus, editor, view, ui, onView) {
    Object.assign(this, {bus, editor, view, ui});
    this.cursor = null; this.owner = null;        // quem está com a caneta abaixada (hand | pointer)
    bus.on('cursor', e => this.#cursor(e));
    bus.on('penDown', e => this.#down(e));
    bus.on('penUp', e => { if (this.owner === e.source) { this.#lift(); editor.penUp(); } });
    bus.on('penCancel', e => { if (this.owner === e.source) { this.#lift(); editor.penCancel(); } });
    bus.on('zoomPan', e => { if (!this.owner) { view.zoomPan(e); onView(); } });
    bus.on('toolSelect', e => {
      if (this.owner) return;
      ui.closePalette(); editor.setTool(e.tool); ui.toolToast(e.tool);
    });
    bus.on('palette', () => { if (!this.owner) ui.openPalette(); });
    bus.on('undo', () => { if (!this.owner) ui.toast(editor.undo() ? 'Desfeito' : 'Nada para desfazer'); });
    bus.on('redo', () => { if (!this.owner) ui.toast(editor.redo() ? 'Refeito' : 'Nada para refazer'); });
  }
  #lift() { this.owner = null; if (this.cursor) this.cursor.pen = false; }
  #cell(e) {
    const same = this.cursor && this.cursor.source === e.source ? this.cursor.cell : null;
    return e.source === 'hand' ? this.view.toCellSticky(e.x, e.y, same, CONFIG.cursor.snap) : this.view.toCell(e.x, e.y);
  }
  #cursor(e) {
    if (this.owner && this.owner !== e.source) return;
    if (!e.visible) { if (this.cursor?.source === e.source) this.cursor = null; if (e.source === 'hand') this.ui.hover(null); return; }
    this.cursor = {source: e.source, x: e.x, y: e.y, cell: this.#cell(e), pen: this.owner === e.source};
    if (e.source === 'hand') this.ui.hover(this.ui.paletteOpen() ? e : null);
    if (this.owner === e.source) this.editor.penMove(this.cursor.cell.x, this.cursor.cell.y);
  }
  #down(e) {
    if (this.owner) return;
    if (e.source === 'pointer') this.ui.menu(null);
    if (this.ui.paletteOpen()) {
      // paleta aberta: pinça/toque escolhe a cor; fora dela só fecha. Nunca desenha por baixo.
      const c = this.ui.pick(e.x, e.y);
      if (c) { this.editor.setColor(c); this.ui.toast('Cor escolhida'); }
      this.ui.closePalette();
      return;
    }
    if (e.source === 'hand' && this.ui.blocked(e.x, e.y)) return;   // por cima da barra/painel: não desenha escondido
    const cell = this.#cell(e);
    this.owner = e.source;
    this.cursor = {source: e.source, x: e.x, y: e.y, cell, pen: true};
    this.editor.penDown(cell.x, cell.y);
  }
}
