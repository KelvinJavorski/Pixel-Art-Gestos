// Pinça com mãos 3D realistas: dedos dobrados, mão inclinada, ruído, e os gestos que não podem virar pinça.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CONFIG} from '../js/config.js';
import {Bus} from '../js/bus.js';
import {GestureEngine} from '../js/gestures.js';
import {hand3d, noise, PINCHES, NEGATIVES, ANGLES, CURLED, STRAIGHT} from './mao-3d.mjs';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8], REST = NEGATIVES['mão relaxada'], POINT = NEGATIVES['apontando, polegar solto'];
const mixN = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
function rig(cfg = CONFIG, dt = 50) {
  const bus = new Bus(), log = [], eng = new GestureEngine(cfg, bus);
  for (const k of ['penDown', 'penUp', 'penCancel', 'undo', 'cursor', 'zoomPan', 'toolSelect', 'palette']) bus.on(k, e => log.push(k));
  const r = {eng, t: 1000, step(...h) { r.t += dt; eng.update(h, r.t, 800); }, run(n, f) { for (let i = 0; i < n; i++) r.step(f(i)); }, n: k => log.filter(x => x === k).length};
  return r;
}
const each = (set, fn) => { for (const [name, o] of Object.entries(set)) for (const a of ANGLES) for (const s of SEEDS) fn(o, a, noise(s), `${name} ${JSON.stringify(a)} semente ${s}`); };
const withSens = sens => ({...CONFIG, pinch: {...CONFIG.pinch, sens}});

test('toda pinça realista fecha em até 300 ms e não solta sozinha (6 formas × 10 ângulos × 8 ruídos)', () => {
  each(PINCHES, (o, a, rnd, id) => {
    const r = rig();
    r.run(8, () => hand3d({...POINT, ...a, rnd})); assert.equal(r.n('penDown'), 0, id);
    r.run(6, () => hand3d({...o, ...a, rnd})); assert.equal(r.n('penDown'), 1, id);
    r.run(40, () => hand3d({...o, ...a, rnd}));
    assert.equal(r.n('penUp') + r.n('penCancel'), 0, id);
    r.run(6, () => hand3d({...POINT, ...a, rnd})); assert.equal(r.n('penUp'), 1, id);
  });
});

test('gestos que não são pinça nunca abaixam a caneta, nem com ruído maior', () => {
  let runs = 0, downs = 0;
  each(NEGATIVES, (o, a, rnd, id) => {
    const r = rig(); r.run(40, () => hand3d({...o, ...a, rnd, sd: .003}));
    runs++; downs += r.n('penDown');
    // punho frouxo com ruído exagerado ainda pode começar um traço, desde que seja cancelado (nada pintado)
    if (id.startsWith('punho frouxo')) assert.deepEqual([r.n('penUp'), r.n('penDown')], [0, r.n('penCancel')], id);
    else assert.equal(r.n('penDown'), 0, id);
  });
  assert.ok(downs <= runs * .005, `${downs} de ${runs}`);
});

test('fechar e abrir o punho não pinta: o que começar é cancelado; 1 s de punho desfaz uma vez', () => {
  const fists = Object.entries(NEGATIVES).filter(([k]) => k.startsWith('punho'));
  for (const [name, f] of fists) for (const ms of [100, 250, 450]) for (const a of [{}, {tilt: 35}, {yaw: 45}]) for (const s of SEEDS) {
    const r = rig(), rnd = noise(s), n = ms / 50, id = `${name} ${ms} ms ${JSON.stringify(a)} semente ${s}`;
    const tip = k => ({near: f.thumb.near, off: mixN([-.07, .04, -.01], f.thumb.off, k)});
    const shape = k => hand3d({index: mixN(STRAIGHT, f.index, k), others: mixN(STRAIGHT, CURLED, k), thumb: tip(k), ...a, rnd});
    r.run(6, () => shape(0)); r.run(n, i => shape((i + 1) / n)); r.run(30, () => shape(1));
    assert.equal(r.n('penDown'), r.n('penCancel'), id); assert.equal(r.n('penUp'), 0, id); assert.equal(r.n('undo'), 1, id);
  }
});

test('punho durante um traço já antigo encerra e preserva o traço', () => {
  const r = rig(), o = PINCHES['arredondada, outros fechados'];
  r.run(30, () => hand3d(o)); r.run(10, () => hand3d(NEGATIVES['punho, polegar por cima']));
  assert.deepEqual([r.n('penDown'), r.n('penUp'), r.n('penCancel')], [1, 1, 0]);
});

test('uma leitura ruim no meio não recomeça a contagem; uma boa sozinha não basta', () => {
  const ok = hand3d(PINCHES['arredondada, outros abertos']), no = hand3d(REST);
  const r = rig(); for (const h of [no, no, ok, no, ok]) r.step(h); assert.equal(r.n('penDown'), 1);
  const q = rig(); for (let i = 0; i < 30; i++) q.step(i % 3 ? no : ok); assert.equal(q.n('penDown'), 0);
});

test('fechar devagar ou rápido, a 13 leituras/s, abaixa a caneta uma vez', () => {
  const o = PINCHES['arredondada, outros fechados'];
  for (const n of [2, 4, 8]) for (const s of SEEDS) {
    const r = rig(CONFIG, 77), rnd = noise(s);
    r.run(6, () => hand3d({...POINT, rnd}));
    r.run(n, i => { const k = (i + 1) / n; return hand3d({...o, index: mixN(STRAIGHT, o.index, k), thumb: {near: 8, off: mixN([-.06, .05, 0], o.thumb.off, k)}, rnd}); });
    r.run(10, () => hand3d({...o, rnd}));
    assert.equal(r.n('penDown'), 1, `n ${n} semente ${s}`); assert.equal(r.n('penUp'), 0);
  }
});

test('mão grande, pequena, esquerda e sem 3D', () => {
  for (const size of [35, 70, 180]) for (const o of Object.values(PINCHES)) {
    const r = rig(); r.run(10, () => hand3d({...o, size})); assert.equal(r.n('penDown'), 1);
    const q = rig(); q.eng.setLeftHanded(true); q.run(10, () => hand3d({...o, size, label: 'Left'})); assert.equal(q.n('penDown'), 1);
  }
  const r = rig(); r.run(10, () => ({...hand3d(PINCHES['arredondada, outros abertos']), world: null})); assert.equal(r.n('penDown'), 1);
});

test('sensibilidade: muda o limite e não deixa passar punho nem dedo apontando', () => {
  const loose = {index: [40, 45, 20], others: [30, 40, 20], thumb: {near: 8, off: [-.03, .032, -.012]}};
  const go = sens => { const r = rig(withSens(sens)); r.run(10, () => hand3d(loose)); return r.n('penDown'); };
  assert.equal(go(.7), 0); assert.equal(go(1.4), 1);
  for (const [name, o] of Object.entries(NEGATIVES)) for (const a of [{}, {yaw: 45}]) {
    const r = rig(withSens(1.4)), rnd = noise(3); r.run(40, () => hand3d({...o, ...a, rnd})); assert.equal(r.n('penDown'), 0, name);
  }
  for (const o of Object.values(PINCHES).slice(0, 5)) { const r = rig(withSens(.7)), rnd = noise(3); r.run(10, () => hand3d({...o, rnd})); assert.equal(r.n('penDown'), 1); }
});

test('diagnóstico: diz o que bloqueia e lembra a tentativa mais próxima por alguns segundos', () => {
  const r = rig();
  r.step(hand3d(REST)); const h = r.eng.view.hands[0];
  assert.equal(h.role, 'draw'); assert.ok(h.blocks.includes('longe na imagem') && h.blocks.includes('longe em cm'));
  assert.ok(h.ratio > h.lim.in2 && h.cm > 5);
  r.step(hand3d(NEGATIVES['apontando, polegar na última articulação']));
  assert.deepEqual(r.eng.view.hands[0].blocks, ['polegar na lateral']);
  r.run(20, () => hand3d(POINT)); assert.deepEqual(r.eng.best.draw.blocks, ['polegar na lateral']);
  r.run(200, () => hand3d(POINT)); assert.ok(r.eng.best.draw.cm > 8);
  const f = rig(); f.run(5, () => hand3d(NEGATIVES['punho, polegar por cima'])); assert.ok(f.eng.view.hands[0].blocks.includes('punho'));
  f.step(hand3d({...REST, x: 700})); assert.ok(f.eng.view.hands[0].blocks.includes('mão rápida'));
});
