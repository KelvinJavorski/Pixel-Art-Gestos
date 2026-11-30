// Todos os parâmetros de calibração ficam aqui (documentados no CLAUDE.md).
export const CONFIG = {
  pinch: {
    in2d: .28, out2d: .45,        // distância polegar-indicador ÷ tamanho da mão (pontos 0–9)
    use3d: true,                  // também exige distância real (worldLandmarks, metros)
    in3d: .05, out3d: .075,
    framesIn: 2, framesOut: 3,    // leituras seguidas para confirmar fechar / abrir
    maxMove: .35,                 // indicador andando mais que isto (× mão) por leitura não começa pinça
  },
  cursor: {
    minCutoff: 1.3, beta: 4, dCutoff: 1,   // One Euro; velocidade em "lados menores da tela" por segundo
    freezeMs: 80,                 // cursor parado logo após fechar a pinça
    closeRatio: .6,               // abaixo disto, e fechando, o cursor deixa de seguir a ponta do dedo
    closeDrop: .12,               // quanto a distância precisa cair em closeWindowMs para ser "fechando"
    closeWindowMs: 200, closeMaxMs: 400,
    blendMs: 120,                 // volta suave à ponta do dedo depois de soltar
    snap: .2,                     // histerese da grade (× célula) para o cursor não tremer na divisa
    maxJump: 1.2,                 // mão que volta de um sumiço e pula mais que isto (× mão) encerra o traço
  },
  finger: {tipOverPip: 1.1, straight: .8, thumbOut: 1.1, thumbAway: .45, curl: 1},
  select: {holdMs: 300, minReads: 3, cooldownMs: 600},
  fist: {holdMs: 1000, gapMs: 150, rearmMs: 250, minReads: 5, showAfterMs: 150},
  twoHand: {
    windowMs: 400,                // 2ª pinça até este tempo depois da 1ª: cancela o traço e vira zoom
    minDist: 40,                  // px
    minCutoff: 1.5, beta: 2,
  },
  track: {
    lostGraceMs: 300,             // mão sumida por menos que isto não solta nada
    matchDist: 2.5,               // × mão: mesma mão entre duas leituras
    duplicateDist: .5,            // × mão: duas detecções coladas são a mesma mão
    voteMax: 8, voteFlip: 5,      // votos para trocar o rótulo direita/esquerda de uma mão
    flipLabels: false,            // true se o MediaPipe trocar direita/esquerda (botão "Trocar mãos")
  },
  detect: {width: 320, conf: .5, busyTimeoutMs: 1000},
  view: {maxPixels: 2e6, maxDpr: 2, minZoom: .5, maxZoom: 16, gridMinCell: 5},
  fps: {coarse: 33, fine: 16},    // ms mínimos entre desenhos (celular / PC)
  history: 100,
  autosaveMs: 400,
};
