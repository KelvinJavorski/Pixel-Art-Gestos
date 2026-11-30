import test from 'node:test';
import assert from 'node:assert/strict';
import {CONFIG} from '../js/config.js';
import {Bus} from '../js/bus.js';
import {GestureEngine, readPose} from '../js/gestures.js';
import {OneEuro} from '../js/filters.js';
import {realHand, coverMap} from '../js/tracking.js';
import {fakeHand as H, FIST, OPEN, count} from './mao-simulada.mjs';

const DT = 33;
function rig() {
  const bus = new Bus(), log = [], eng = new GestureEngine(CONFIG, bus);
  for (const k of ['cursor', 'penDown', 'penUp', 'penCancel', 'toolSelect', 'palette', 'zoomPan', 'undo']) bus.on(k, e => log.push({k, ...e}));
  const r = {eng, log, t: 1000, DT,
    step(...hands) { r.t += r.DT; eng.update(hands, r.t, 800); },
    run(ms, ...hands) { for (let i = 0; i < Math.round(ms / r.DT); i++) r.step(...hands); },
    of: k => log.filter(e => e.k === k), n: k => log.filter(e => e.k === k).length};
  return r;
}
const R = o => H({label: 'Right', x: 600, ...o}), L = o => H({label: 'Left', x: 200, ...o});
const PINCH = {pinch: 1};

test('poses: 0 a 5 dedos e punho', () => {
  for (let n = 1; n <= 5; n++) { const h = H(count(n)); assert.equal(readPose(h.pts, h.world, CONFIG).count, n); assert.equal(readPose(h.pts, null, CONFIG).count, n); }
  const f = H(FIST); assert.equal(readPose(f.pts, f.world, CONFIG).fist, true);
  const p = H(PINCH); assert.equal(readPose(p.pts, p.world, CONFIG).fist, false);
});

test('apontar move o cursor; nada é desenhado', () => {
  const r = rig();
  for (let i = 0; i < 30; i++) r.step(R({x: 400 + i * 5}));
  assert.ok(r.n('cursor') === 30); assert.equal(r.n('penDown'), 0);
  assert.ok(Math.abs(r.log.at(-1).x - R({x: 545}).pts[8].x) < 40);
});

test('pinça abaixa e solta a caneta uma vez; 1 leitura de ruído não faz nada', () => {
  const r = rig();
  r.run(300, R()); r.step(R(PINCH)); r.run(200, R({pinch: .01}));
  assert.equal(r.n('penDown'), 0);
  r.run(300, R(PINCH)); assert.equal(r.n('penDown'), 1);
  r.step(R({pinch: .01})); r.step(R({pinch: .01})); r.run(100, R(PINCH));   // 2 leituras abertas: continua
  assert.equal(r.n('penUp'), 0);
  r.run(300, R({pinch: .01})); assert.equal(r.n('penUp'), 1); assert.equal(r.n('penDown'), 1);
});

test('histerese: entre os limites de entrar e sair mantém o estado', () => {
  const k = v => { for (let p = 0; p <= 1; p += .002) { const h = R({pinch: p}); const d = Math.hypot(h.pts[4].x - h.pts[8].x, h.pts[4].y - h.pts[8].y) / 100; if (d < v) return p; } };
  const r = rig(), mid = k((CONFIG.pinch.in2d + CONFIG.pinch.out2d) / 2);
  r.run(300, R({pinch: .01})); r.run(600, R({pinch: mid})); assert.equal(r.n('penDown'), 0);
  r.run(300, R(PINCH)); r.run(600, R({pinch: mid})); assert.equal(r.n('penDown'), 1); assert.equal(r.n('penUp'), 0);
});

test('o pixel não pula: fechar a pinça mantém o ponto apontado (60 e 15 leituras/s)', () => {
  for (const dt of [16, 33, 66]) {
    const r = rig(); r.DT = dt;
    r.run(1000, R({pinch: .01}));
    const aim = r.of('cursor').at(-1);
    for (let t = 0; t <= 180; t += dt) r.step(R({pinch: Math.max(.01, Math.min(1, t / 180))}));
    r.run(400, R(PINCH));
    const d = r.of('penDown')[0];
    assert.ok(Math.hypot(d.x - aim.x, d.y - aim.y) < 3, `dt ${dt}: pulou ${Math.hypot(d.x - aim.x, d.y - aim.y).toFixed(1)} px`);
    const after = r.of('cursor').at(-1);
    assert.ok(Math.hypot(after.x - aim.x, after.y - aim.y) < 8, `dt ${dt}: andou ${Math.hypot(after.x - aim.x, after.y - aim.y).toFixed(1)} px parado`);
    // a ponta do dedo sozinha andou muito mais que isso
    assert.ok(Math.hypot(R(PINCH).pts[8].x - R({pinch: .01}).pts[8].x, R(PINCH).pts[8].y - R({pinch: .01}).pts[8].y) > 60);
  }
});

test('arrastar em pinça acompanha a mão; abrir não puxa o traço', () => {
  const r = rig();
  r.run(500, R({pinch: .01})); r.run(300, R(PINCH));
  const a = r.of('cursor').at(-1);
  for (let i = 0; i <= 30; i++) r.step(R({...PINCH, x: 600 - i * 5}));
  r.run(400, R({...PINCH, x: 450}));
  const b = r.of('cursor').at(-1);
  assert.ok(Math.abs((b.x - a.x) + 150) < 6, `andou ${b.x - a.x}`);
  r.log.length = 0;
  for (const p of [.9, .7, .4, .2, .01]) r.step(R({pinch: p, x: 450}));
  const up = r.log.findIndex(e => e.k === 'penUp');
  assert.ok(up >= 0);
  for (const e of r.log.slice(0, up).filter(e => e.k === 'cursor')) assert.ok(Math.hypot(e.x - b.x, e.y - b.y) < 12);
});

test('mão some por 200 ms: traço continua; some de vez: termina', () => {
  const r = rig();
  r.run(300, R()); r.run(300, R(PINCH)); r.run(200); r.run(200, R(PINCH));
  assert.equal(r.n('penDown'), 1); assert.equal(r.n('penUp'), 0);
  r.run(500); assert.equal(r.n('penUp'), 1);
  assert.equal(r.of('cursor').at(-1).visible, false);
});

test('mão que reaparece longe encerra o traço em vez de riscar a tela', () => {
  const r = rig();
  r.run(300, R()); r.run(300, R(PINCH)); r.run(200); r.run(100, R({...PINCH, x: 420}));
  assert.equal(r.n('penUp'), 1); assert.equal(r.n('penDown'), 1);
});

test('mão em movimento rápido não fecha pinça; punho não é pinça', () => {
  const r = rig();
  r.run(200, R()); for (let i = 0; i < 8; i++) r.step(R({...PINCH, x: 600 - i * 45}));
  assert.equal(r.n('penDown'), 0);
  const q = rig(); q.run(700, R(FIST)); assert.equal(q.n('penDown'), 0);
});

test('seletor: cada contagem escolhe a ferramenta certa, uma vez, depois de 300 ms', () => {
  const tools = ['lapis', 'borracha', 'balde', 'contagotas'];
  for (let n = 1; n <= 4; n++) {
    const r = rig(); r.run(250, L(count(n))); assert.equal(r.n('toolSelect'), 0);
    r.run(1500, L(count(n))); assert.deepEqual(r.of('toolSelect').map(e => e.tool), [tools[n - 1]]);
  }
  const r = rig(); r.run(1000, L(OPEN)); assert.equal(r.n('palette'), 1);
  r.run(500, L(FIST)); r.run(500, L(OPEN)); assert.equal(r.n('palette'), 2);   // fechar a mão permite abrir de novo
});

test('seletor: contagem trocando a cada 200 ms nunca confirma', () => {
  const r = rig();
  for (let i = 0; i < 20; i++) r.run(200, L(count(1 + i % 4)));
  assert.equal(r.n('toolSelect'), 0);
});

test('seletor: não troca no meio do traço nem ao abrir a pinça da esquerda', () => {
  const r = rig();
  r.run(300, R(), L(FIST)); r.run(300, R(PINCH), L(FIST)); r.run(900, R(PINCH), L(count(3)));
  assert.equal(r.n('toolSelect'), 0);
  const q = rig();
  q.run(300, L(FIST)); q.run(300, L({...PINCH, fingers: [1, 1, 1, 1]})); q.run(2000, L(OPEN));
  assert.equal(q.n('palette'), 0);
  q.run(500, L(count(2))); assert.equal(q.n('toolSelect'), 1);
  q.run(500, L(OPEN)); assert.equal(q.n('palette'), 1);
});

test('duas pinças: zoom e pan, sem desenhar; soltar não risca', () => {
  const r = rig();
  r.run(300, R(), L()); r.run(200, R(PINCH), L(PINCH));
  for (let i = 0; i <= 30; i++) r.step(R({...PINCH, x: 600 + i * 3}), L({...PINCH, x: 200 - i * 3}));
  r.run(300, R({...PINCH, x: 690}), L({...PINCH, x: 110}));
  const z = r.of('zoomPan').reduce((a, e) => a * e.scale, 1);
  assert.equal(r.n('penDown'), 0);
  assert.ok(z > 1.3 && z < 1.8, `zoom ${z}`);
  r.run(300, R({...PINCH, x: 690}), L({x: 110, pinch: .01}));   // só a esquerda soltou
  r.run(300, R({x: 690, pinch: .01}), L({x: 110, pinch: .01}));
  assert.equal(r.n('penDown'), 0); assert.equal(r.n('toolSelect'), 0);
});

test('segunda pinça logo depois cancela o traço; tarde demais é ignorada', () => {
  const r = rig();
  r.run(300, R(), L()); r.run(150, R(PINCH), L()); assert.equal(r.n('penDown'), 1);
  r.run(200, R(PINCH), L(PINCH)); assert.equal(r.n('penCancel'), 1); assert.equal(r.n('penUp'), 0); assert.equal(r.eng.mode, 'zoom');
  const q = rig();
  q.run(300, R(), L()); q.run(900, R(PINCH), L()); q.run(300, R(PINCH), L(PINCH));
  assert.equal(q.n('penCancel'), 0); assert.equal(q.eng.mode, 'draw');
});

test('punho: 1 s desfaz uma vez, mostra progresso; antes disso não; precisa abrir para repetir', () => {
  const r = rig();
  r.run(800, R(FIST)); assert.equal(r.n('undo'), 0); assert.ok(r.eng.view.hands[0].fistP > .6);
  r.run(200, R()); r.run(800, R(FIST)); assert.equal(r.n('undo'), 0);
  r.run(200, R()); r.run(3000, R(FIST)); assert.equal(r.n('undo'), 1);
  r.run(500, R()); r.run(1200, R(FIST)); assert.equal(r.n('undo'), 2);
  const q = rig(); q.run(2500, R(FIST), L(FIST)); assert.equal(q.n('undo'), 1);
  const s = rig(); s.run(1300, L(FIST)); assert.equal(s.n('undo'), 1);            // mão esquerda também
  const d = rig(); d.run(300, R()); d.run(300, R(PINCH)); d.run(1500, R(PINCH), L(FIST)); assert.equal(d.n('undo'), 0);
});

test('rótulo direita/esquerda piscando não troca as mãos nem solta a caneta', () => {
  const r = rig();
  r.run(500, R(), L(FIST)); r.run(200, R(PINCH), L(FIST));
  for (let i = 0; i < 30; i++) { const a = R(PINCH), b = L(FIST); if (i % 3 === 0) { a.label = 'Left'; b.label = 'Right'; } r.step(a, b); }
  assert.equal(r.n('penUp'), 0); assert.equal(r.n('penDown'), 1);
});

test('mesma mão detectada duas vezes conta como uma', () => {
  const r = rig();
  r.run(300, R(), {...R(), label: 'Left', score: .5}); r.run(800, R(PINCH), {...R(PINCH), label: 'Left', score: .5});
  assert.equal(r.n('zoomPan'), 0); assert.equal(r.n('penDown'), 1); assert.equal(r.eng.view.hands.length, 1);
});

test('canhoto: os papéis se invertem; trocar no meio do traço encerra a caneta', () => {
  const r = rig(); r.eng.setLeftHanded(true);
  r.run(300, L()); r.run(300, L(PINCH)); assert.equal(r.n('penDown'), 1);
  r.eng.setLeftHanded(false); assert.equal(r.n('penUp'), 1);
  const q = rig(); q.eng.setLeftHanded(true); q.run(600, R(count(2))); assert.equal(q.of('toolSelect')[0].tool, 'borracha');
});

test('One Euro: segura tremor parado, acompanha movimento rápido', () => {
  const f = new OneEuro(1.3, 4); let mn = 1e9, mx = -1e9;
  for (let i = 0; i < 90; i++) { const v = f.next(400 + (i % 2 ? 3 : -3), i * 33, 800); if (i > 30) { mn = Math.min(mn, v); mx = Math.max(mx, v); } }
  assert.ok(mx - mn < 2.5, `tremor ${mx - mn}`);
  const g = new OneEuro(1.3, 4); let v; for (let i = 0; i < 20; i++) v = g.next(i * 30, i * 33, 800);
  assert.ok(570 - v < 70, `atraso ${570 - v}`);
});

test('rótulo da mão e mapeamento cover espelhado', () => {
  assert.notEqual(realHand('Right', false), realHand('Left', false)); assert.notEqual(realHand('Right', false), realHand('Right', true));
  const m = coverMap(480, 640, 390, 844, true);
  assert.deepEqual(m({x: .5, y: .5}), {x: 195, y: 422}); assert.ok(m({x: .4, y: .5}).x > 195);
});
