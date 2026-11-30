import test from 'node:test';
import assert from 'node:assert/strict';
import {Editor, bresenham, hexToU32, u32ToHex, PICO8} from '../js/editor.js';
import {View} from '../js/view.js';

const px = (e, x, y) => { const d = e.activeLayer.data, i = (y * e.doc.w + x) * 4; return d[i + 3] ? u32ToHex(new Uint32Array(d.buffer)[y * e.doc.w + x]) : null; };
const filled = e => e.activeLayer.data.filter((v, i) => i % 4 === 3 && v).length;
const line = (e, ...pts) => { e.penDown(...pts[0]); for (const p of pts.slice(1)) e.penMove(...p); e.penUp(); };

test('cores ida e volta', () => { for (const c of PICO8) assert.equal(u32ToHex(hexToU32(c)), c); });

test('bresenham não deixa buracos em nenhuma direção', () => {
  for (const [x, y] of [[9, 3], [-9, 3], [2, 9], [-2, -9], [5, 5], [0, -7]]) {
    const p = []; bresenham(0, 0, x, y, (a, b) => p.push([a, b]));
    assert.deepEqual(p.at(-1), [x, y]);
    assert.equal(p.length, Math.max(Math.abs(x), Math.abs(y)) + 1);
    for (let i = 1; i < p.length; i++) assert.ok(Math.max(Math.abs(p[i][0] - p[i - 1][0]), Math.abs(p[i][1] - p[i - 1][1])) === 1);
  }
});

test('um traço inteiro = um passo; desfazer e refazer', () => {
  const e = new Editor();
  line(e, [2, 2], [10, 2], [10, 9]);
  assert.equal(filled(e), 16); assert.equal(e.undoStack.length, 1);
  e.undo(); assert.equal(filled(e), 0);
  e.redo(); assert.equal(filled(e), 16);
  e.undo(); line(e, [0, 0]); assert.equal(e.canRedo, false);
});

test('traço que sai e volta é cortado na borda; traço sem efeito não vira passo', () => {
  const e = new Editor();
  line(e, [-5, 4], [40, 4]);
  assert.equal(filled(e), 32);
  e.penDown(3, 4); e.penUp();
  assert.equal(e.undoStack.length, 1);
});

test('cancelar o traço devolve tudo, inclusive balde e conta-gotas', () => {
  const e = new Editor();
  line(e, [1, 1], [5, 1]);
  e.penDown(0, 0); e.penMove(20, 20); e.penCancel();
  assert.equal(filled(e), 5); assert.equal(e.undoStack.length, 1);
  e.setTool('balde'); e.penDown(9, 9); assert.equal(filled(e), 1024 ); e.penCancel(); assert.equal(filled(e), 5);
  e.setColor('#29adff'); e.setTool('contagotas'); e.penDown(1, 1); assert.equal(e.color, '#ff004d'); e.penCancel(); assert.equal(e.color, '#29adff');
});

test('balde respeita diagonal (4 direções) e não faz nada fora', () => {
  const e = new Editor({size: 16});
  // diagonal completa separa em dois triângulos no preenchimento de 4 direções
  line(e, [0, 0], [15, 15]);
  e.setTool('balde'); e.setColor('#00e436');
  e.penDown(10, 2); e.penUp();
  assert.equal(px(e, 15, 0), '#00e436'); assert.equal(px(e, 0, 15), null);
  assert.equal(filled(e), 16 + 120);
  const n = e.undoStack.length; e.penDown(-1, 3); e.penUp(); assert.equal(e.undoStack.length, n);
});

test('borracha e conta-gotas em transparente', () => {
  const e = new Editor();
  line(e, [0, 0], [4, 0]); e.setTool('borracha'); line(e, [1, 0], [2, 0]);
  assert.equal(filled(e), 3);
  e.setTool('contagotas'); const c = e.color; line(e, [30, 30]); assert.equal(e.color, c);
});

test('histórico guarda pelo menos 50 passos e tem limite', () => {
  const e = new Editor({historyLimit: 100});
  for (let i = 0; i < 130; i++) line(e, [i % 32, i >> 5]);
  let n = 0; while (e.undo()) n++;
  assert.equal(n, 100);
});

test('tamanho: aumenta centralizado, reduz cortando, desfaz', () => {
  const e = new Editor({size: 16});
  line(e, [0, 0]); e.resize(32);
  assert.equal(px(e, 8, 8), '#ff004d');
  line(e, [0, 0]); assert.equal(e.resized(16).lost, 1);
  e.resize(16); assert.equal(filled(e), 1);
  e.undo(); assert.equal(e.doc.w, 32); assert.equal(filled(e), 2);
  e.undo(); e.undo(); assert.equal(e.doc.w, 16); e.undo(); assert.equal(filled(e), 0);
  e.redo(); e.redo(); e.redo(); e.redo(); assert.equal(e.doc.w, 16); assert.equal(filled(e), 1);
});

test('salvar/abrir e conteúdo inválido', () => {
  const e = new Editor({size: 64}); line(e, [1, 1], [60, 33]); e.addColor('#123456'); e.setTool('balde');
  const o = JSON.parse(JSON.stringify(e.serialize())), f = new Editor();
  assert.equal(f.load(o), true);
  assert.deepEqual(f.activeLayer.data, e.activeLayer.data); assert.equal(f.palette.at(-1), '#123456'); assert.equal(f.tool, 'balde');
  for (const bad of [null, {}, {...o, w: 7}, {...o, frames: [{layers: [{data: 'AAAA'}]}]}, {...o, frames: []}]) {
    const g = new Editor(); line(g, [0, 0]); assert.equal(g.load(bad), false); assert.equal(filled(g), 1);
  }
});

test('composição junta camadas visíveis', () => {
  const e = new Editor({size: 16});
  line(e, [0, 0]);
  e.doc.frames[0].layers.push({name: 'C2', visible: true, data: new Uint8ClampedArray(16 * 16 * 4)});
  e.layer = 1; e.setColor('#00e436'); line(e, [0, 0], [1, 0]);
  const c = new Uint32Array(e.composite().buffer);
  assert.equal(u32ToHex(c[0]), '#00e436');
  e.doc.frames[0].layers[1].visible = false;
  assert.equal(u32ToHex(new Uint32Array(e.composite().buffer)[0]), '#ff004d');
});

test('view: ida e volta, zoom mantém o ponto fixo, grade pegajosa', () => {
  const v = new View(); v.setArea({x: 10, y: 50, w: 320, h: 500}); v.setSize(32);
  assert.equal(v.cell, 10);
  const r = v.rect; assert.deepEqual(v.toCell(r.x + 5, r.y + 315), {x: 0, y: 31});
  const p = {x: 100, y: 250}, u = (p.x - r.x) / v.cell;
  v.zoomPan({...p, scale: 2}); assert.ok(Math.abs((p.x - v.rect.x) / v.cell - u) < 1e-9);
  v.reset();
  assert.equal(v.toCellSticky(r.x + 51, r.y + 5, {x: 4, y: 0}, .2).x, 4);
  assert.equal(v.toCellSticky(r.x + 53, r.y + 5, {x: 4, y: 0}, .2).x, 5);
});
