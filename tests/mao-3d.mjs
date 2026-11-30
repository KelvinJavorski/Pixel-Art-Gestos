// Mão 3D articulada (metros), mais parecida com a real que mao-simulada.mjs: dedos que dobram, mão inclinada, ruído.
// x para o mínimo, y para baixo, z para longe da câmera (convenção do MediaPipe); palma virada para a câmera.
const BASE = {5: [-.025, -.088, 0], 9: [0, -.09, 0], 13: [.02, -.084, 0], 17: [.038, -.073, 0]};
const LEN = {5: [.042, .025, .021], 9: [.046, .029, .022], 13: [.042, .027, .022], 17: [.033, .02, .019]};
const OPEN = [10, 10, 5], CURL = [80, 100, 60];
const rad = g => g * Math.PI / 180;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const add = (a, b) => a.map((v, i) => v + b[i]);

// semente fixa: o ruído é sempre o mesmo
export function noise(seed = 1) {
  let s = seed;
  const u = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

/* index: ângulos [base, meio, ponta] do indicador; others: idem para os outros três ('aberto' | 'fechado' | ângulos)
   thumb: {near: i, off: [x, y, z]} ponta do polegar = ponto i + off | {at: [x, y, z]}
   tilt: dedos para a câmera (graus); yaw: mão de lado; roll: giro na tela; rnd + sd (m): ruído (z com o dobro) */
export function hand3d({x = 600, y = 450, size = 100, label = 'Right', index = OPEN, others = 'aberto', thumb = {at: [-.085, -.065, -.01]},
  tilt = 0, yaw = 0, roll = 0, rnd = null, sd = .002} = {}) {
  const P = []; P[0] = [0, 0, 0];
  const o = others === 'aberto' ? OPEN : others === 'fechado' ? CURL : others;
  for (const b of [5, 9, 13, 17]) {
    let p = BASE[b], a = 0; P[b] = p;
    (b === 5 ? index : o).forEach((g, j) => { a += rad(g); p = add(p, [0, -Math.cos(a) * LEN[b][j], -Math.sin(a) * LEN[b][j]]); P[b + 1 + j] = p; });
  }
  const tip = thumb.at || add(P[thumb.near], thumb.off);
  P[1] = [-.022, -.018, -.008]; P[2] = [-.042, -.042, -.016]; P[4] = tip;
  P[3] = add(mix(P[2], tip, .55), [-.008, 0, -.004]);
  const [t, w, r] = [rad(tilt), rad(yaw), rad(roll)];
  const rot = ([a, b, c]) => {
    [b, c] = [b * Math.cos(t) - c * Math.sin(t), c * Math.cos(t) + b * Math.sin(t)];
    [a, c] = [a * Math.cos(w) + c * Math.sin(w), -a * Math.sin(w) + c * Math.cos(w)];
    return [a * Math.cos(r) - b * Math.sin(r), a * Math.sin(r) + b * Math.cos(r), c];
  };
  const n = k => rnd ? rnd() * sd * k : 0, m = label === 'Left' ? -1 : 1, px = size / .09;
  const R = P.map(rot);
  return {label, score: .95, pts: R.map(([a, b]) => ({x: x + (a + n(1)) * m * px, y: y + (b + n(1)) * px})),
    world: R.map(([a, b, c]) => ({x: (a + n(1)) * m, y: b + n(1), z: c + n(2)}))};
}

// pinças de verdade: as polpas se tocam, mas os pontos do MediaPipe ficam dentro dos dedos, a ~1,5–2,5 cm um do outro
const TOUCH = {near: 8, off: [-.008, .013, -.009]};            // polpa com polpa
const PAD = {near: 8, off: [-.008, .017, .001]};               // polegar mais para dentro, perto da última articulação
export const PINCHES = {
  'arredondada, outros abertos': {index: [40, 55, 30], thumb: TOUCH},
  'arredondada, outros fechados': {index: [40, 55, 30], others: 'fechado', thumb: TOUCH},
  'indicador bem dobrado, outros abertos': {index: [55, 85, 35], thumb: TOUCH},
  'indicador bem dobrado, outros fechados': {index: [55, 85, 35], others: 'fechado', thumb: TOUCH},
  'bico (indicador quase reto)': {index: [55, 20, 10], others: [60, 40, 20], thumb: PAD},
  'polpas folgadas': {index: [40, 50, 25], others: [30, 40, 20], thumb: {near: 8, off: [-.012, .022, -.012]}},
};
export const ANGLES = [{}, {tilt: 35}, {tilt: 60}, {tilt: -30}, {yaw: 45}, {yaw: -45}, {yaw: 75}, {roll: 30}, {roll: -40, tilt: 35}, {tilt: 45, yaw: 40}];
export const NEGATIVES = {
  'apontando, polegar solto': {others: 'fechado'},
  'apontando, polegar na lateral do indicador': {others: 'fechado', thumb: {near: 6, off: [-.01, .006, -.004]}},
  'apontando, polegar na última articulação': {others: 'fechado', thumb: {near: 7, off: [-.011, .006, -.002]}},
  'apontando, polegar sobre o médio': {others: 'fechado', thumb: {near: 11, off: [0, 0, -.012]}},
  'punho, polegar por cima': {index: CURL, others: 'fechado', thumb: {near: 7, off: [.008, .004, -.012]}},
  'punho, polegar na ponta do indicador': {index: [75, 95, 50], others: 'fechado', thumb: {near: 8, off: [-.012, .004, -.014]}},
  'punho, polegar do lado': {index: CURL, others: 'fechado', thumb: {near: 6, off: [-.014, .002, 0]}},
  'punho frouxo (alcance 0,93, como na foto real)': {index: [55, 105, 45], others: 'fechado', thumb: {near: 7, off: [.008, .004, -.012]}},
  'joinha': {index: [60, 95, 45], others: 'fechado', thumb: {at: [-.06, -.12, -.01]}},
  'mão aberta': {},
  'mão relaxada': {index: [25, 35, 20], others: [30, 40, 20], thumb: {at: [-.07, -.085, -.03]}},
};
export {CURL as CURLED, OPEN as STRAIGHT};
