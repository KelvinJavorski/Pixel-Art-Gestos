// Gera os 21 pontos de uma mão simulada, em px, com "world" em metros (mão de ~9 cm pulso–médio).
// pose: {fingers: [indicador, médio, anelar, mínimo], thumb, pinch: 0..1 (1 = pontas encostadas)}
export function fakeHand({x = 400, y = 400, size = 100, label = 'Right', score = .95, fingers = [1, 0, 0, 0], thumb = 0, pinch = 0} = {}) {
  const P = [];
  P[0] = [0, 0];
  const bases = [[-.25, -.95], [0, -1], [.22, -.93], [.42, -.8]];
  bases.forEach(([bx, by], f) => {
    const i = 5 + f * 4;
    P[i] = [bx, by];
    if (fingers[f]) { P[i + 1] = [bx, by - .4]; P[i + 2] = [bx, by - .65]; P[i + 3] = [bx, by - .85]; }
    else { P[i + 1] = [bx, by - .3]; P[i + 2] = [bx, by - .1]; P[i + 3] = [bx * .8, by + .25]; }
  });
  P[1] = [-.3, -.2]; P[2] = [-.5, -.4];
  P[3] = thumb ? [-.75, -.6] : [-.4, -.6];
  P[4] = thumb ? [-.95, -.75] : [-.1, -.65];
  if (pinch) {
    // as pontas viajam uma até a outra: é o "pulo" que o cursor precisa ignorar
    const meet = [-.6, -1.2], far = [-.95, -.75], k = pinch, mix = (a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    P[3] = mix([-.75, -.6], [-.7, -.8]); P[4] = mix(far, [meet[0], meet[1] + .06]);
    P[6] = mix([-.25, -1.35], [-.32, -1.3]); P[7] = mix([-.25, -1.6], [-.5, -1.35]); P[8] = mix([-.25, -1.8], meet);
  }
  const m = label === 'Left' ? -1 : 1;
  return {label, score, pts: P.map(([a, b]) => ({x: x + a * m * size, y: y + b * size})), world: P.map(([a, b]) => ({x: a * m * .09, y: b * .09, z: 0}))};
}
export const FIST = {fingers: [0, 0, 0, 0]};
export const OPEN = {fingers: [1, 1, 1, 1], thumb: 1};
export const count = n => n === 5 ? OPEN : {fingers: [0, 1, 2, 3].map(i => i < n ? 1 : 0)};
