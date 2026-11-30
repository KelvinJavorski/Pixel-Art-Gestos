# Pixel de Ar (protótipo v1)

Ferramenta de pixel art no navegador, controlada por gestos das mãos via câmera. Toque e mouse funcionam o tempo todo (gesto para esboçar, toque para detalhe). Nome e visual próprios; a categoria (editor de pixel art) é a única inspiração, não copiar interface de outro programa.

Uso principal: **Safari no iPhone** e **Chrome no PC**; também iPad. UI em **português (pt-BR)**. Projeto irmão: Harpa de Ar (`../MediaPipe-Hands`), de onde vieram o worker de detecção, a câmera, o mapeamento "cover" e as proteções da pinça. Não alterar nada lá a partir daqui.

**Regras de trabalho:** pedir autorização antes de cada commit/push e antes de criar repositório. Testes com câmera real são feitos pelo usuário: dizer claramente o que não foi testado.

## Rodar e testar

```bash
python3 -m http.server 8000     # abrir http://localhost:8000 (no Windows: python -m http.server 8000)
for f in js/*.js; do node --check "$f"; done
node --test tests/*.test.mjs    # editor, view e gestos com landmarks simulados (sem dependências)
```

- Câmera só em contexto seguro (`https://` ou `localhost`). No iPhone é preciso https.
- `?debug=1` expõe `window.pda` (`engine, editor, view, app, ui, tracker, feed…`). `pda.feed({hands, t}, t)` injeta mãos simuladas; `tests/mao-simulada.mjs` as gera. `tests/mao-3d.mjs` gera mãos 3D com ruído e ângulos (usada em `pinca.test.mjs`).
- As mãos simuladas provam a lógica, não a calibração: a câmera real tem tremor, oclusão e profundidade que elas não têm.

## Stack

- `index.html` (marcação, CSS, import map) + módulos ES nativos em `js/`. Sem build, sem dependências locais.
- MediaPipe Tasks Vision `0.10.14` via jsDelivr; modelo `hand_landmarker.task` float16; `numHands: 2`, `runningMode: VIDEO`.
- **Versão**: só no import map (`?v=N` em todas as linhas). Aumentar a cada publicação: força o Safari a baixar o novo e aparece na tela inicial e no status. Todo módulo novo precisa de uma linha lá (menos `detector.js`, que herda o `?v=` de `tracking.js`). Exige Safari 16.4+.

## Arquitetura

`tracking → gestures → (bus) → app → editor → render`. O editor não conhece câmera, toque nem tela; `pointer.js` emite os mesmos eventos que `gestures.js`.

| Módulo | Responsabilidade |
|---|---|
| `config.js` | `CONFIG`: todos os parâmetros de calibração. |
| `bus.js` | Eventos: `cursor`, `penDown`, `penUp`, `penCancel`, `toolSelect`, `palette`, `zoomPan`, `undo`, `redo`. Todos têm `source` (`hand`, `pointer`, `ui`). Coordenadas em px CSS. |
| `detector.js` | Web Worker do MediaPipe; mede GPU e CPU e fica com a mais rápida (com o contorno de `importScripts`). |
| `tracking.js` | `Tracker`: câmera, worker (ou thread principal, GPU com fallback CPU), um quadro por vez em 320 px, `coverMap` (espelho + object-fit: cover), `realHand`. Diferente da Harpa, aceita worker em CPU. |
| `filters.js` | One Euro. |
| `gestures.js` | `GestureEngine`: identidade das mãos, pinça, cursor, seletor, punho, zoom. Puro (sem DOM). `view` = o que o render mostra. |
| `pointer.js` | Toque/mouse: 1 dedo caneta, 2 dedos zoom/pan, roda zoom (Shift+roda desloca), botão direito/meio pan. |
| `app.js` | Único que liga tela e editor: converte px em célula, `owner` garante uma caneta por vez, paleta aberta escolhe cor em vez de desenhar. |
| `editor.js` | Documento, ferramentas, histórico, serialização. Puro. |
| `view.js` | Zoom/pan e conversão tela ↔ célula (com grade "pegajosa"). |
| `render.js` | Canvas `#art` (só redesenha quando muda; `imageSmoothingEnabled = false`) e `#fx` (cursor, mãos, anéis). Sem `shadowBlur` nem filtros. |
| `icons.js` | Ícones próprios 12×12, usados nos botões e no cursor. |
| `ui.js`, `storage.js`, `main.js` | Barra, paleta, ajustes; autosave e PNG; montagem e laço. |

O painel da paleta (`#palette`) fica atrás do canvas `#fx` para o cursor da mão aparecer por cima: toque, mouse e pinça nele chegam todos como `penDown` em `app.js`.

### Documento (pronto para camadas e frames)

`{w, h, frames: [{layers: [{name, visible, data: Uint8ClampedArray RGBA}]}]}`. A v1 usa 1 frame e 1 camada, mas `composite()`, `serialize()` e `resized()` já percorrem tudo. O editor guarda `frame` e `layer` ativos; os passos do histórico guardam referência à camada.

Histórico (100 passos): um traço = `{layer, idx, before, after}` só com os pixels trocados; mudança de tamanho = `{docs: [antes, depois]}`. `penCancel` devolve os pixels e a cor. O histórico não é salvo. Autosave em `localStorage` (`pixel-de-ar:doc`, `pixel-de-ar:prefs`), 400 ms depois da última mudança e ao sair da página.

## Gestos

Mão que desenha = direita (Ajustes → canhoto inverte).

- **Cursor**: ponta do indicador (8) com One Euro. Enquanto a pinça está *fechando* (distância caindo rápido) o cursor fica onde apontava e só acompanha a base do dedo (5), porque a ponta anda sozinha. Ao confirmar, congela `freezeMs` e depois segue o ponto médio 4–8 relativo a esse ponto. Ao abrir, segura até confirmar e volta suave à ponta.
- **Pinça** = caneta. Valores da Harpa: 2D < .38 / > .55 e 3D < 5 / > 7,5 cm (os .28/.45 da v1 e a exigência de indicador esticado quase nunca deixavam a pinça entrar). Tamanho da mão na imagem = maior entre 0–9 e a largura da palma × `palmRatio` (aguenta mão inclinada). Para entrar: 2 leituras boas em 3, ponta com ponta (média de 3 leituras), palma não rápida e indicador não *recolhido* (ponta longe de encostar no pulso; dobrar é normal na pinça). Para sair: 3 leituras seguidas. Se a mão vira punho até `fistCancelMs` depois de abaixar a caneta, o traço é cancelado. 300 ms de tolerância se a mão some.
- **Diagnóstico**: no topo da tela, por mão, razão 2D, cm e o que bloqueia a pinça; lembra a tentativa mais próxima por `bestMs`. Ajustes → sensibilidade multiplica os quatro limites de distância (`pinch.sens`).
- **Mão de apoio**: 1 lápis, 2 borracha, 3 balde, 4 conta-gotas, 5 paleta; 300 ms estável e ≥ 3 leituras; cada pose vale uma vez (mudar de pose ou fechar a mão rearma). O polegar só conta para separar 4 de 5. Não vale durante traço ou zoom, nem logo depois de abrir uma pinça (a pose em que a mão ficou é ignorada até mudar).
- **Duas pinças**: zoom (distância) e pan (ponto médio). Se a segunda chega até 400 ms depois da primeira, o traço começado é **cancelado**; depois disso, é ignorada até soltar. Ao terminar, é preciso soltar as duas mãos antes de desenhar.
- **Punho 1 s** (qualquer mão): desfazer, com anel; precisa abrir a mão para repetir; não vale com alguma pinça fechada.
- **Identidade das mãos**: por proximidade + votos do rótulo; uma leitura com rótulo trocado não muda o papel, e ninguém troca de papel com pinça fechada. Duas detecções coladas contam como uma mão.

### Direita e esquerda

O quadro enviado ao MediaPipe é sempre o **cru** da câmera (o espelho é só visual). Com a 0.10.14, conferido em duas fotos de teste do MediaPipe (não espelhadas), `Right` = mão direita real: não inverter por causa do espelho nem da câmera traseira. Exceção: webcams virtuais que já entregam a imagem espelhada; para elas existe Ajustes → "Trocar mãos" (`track.flipLabels`).

## Calibração (`js/config.js`)

| Parâmetro | Valor | Se… |
|---|---|---|
| `pinch.sens` | 1 | pinça difícil: suba (Ajustes, .7 a 1.4) |
| `pinch.in2d` / `out2d` | .38 / .55 | "longe na imagem": suba `in2d`. Solta sozinha: suba `out2d` |
| `pinch.near3d` / `near2d` / `palmRatio` | .035 m / 1.35 / 1.4 | folga do limite 2D quando o 3D diz que está perto; escala com a mão inclinada |
| `pinch.use3d`, `in3d` / `out3d` | true, .05 / .075 m | "longe em cm": suba `in3d` (3 cm na Harpa ficou difícil) |
| `pinch.framesIn` / `windowIn` / `framesOut` | 2 / 3 / 3 | latência × falsos toques |
| `pinch.tipMargin` / `tipSure` | 1 / .8 | "polegar na lateral" em pinça real: suba |
| `pinch.maxSpeed` | 9 mãos/s (palma) | "mão rápida" em pinça real: suba |
| `pinch.tuck` / `tuckFist` | .8 / .94 | "indicador recolhido" ou "punho" em pinça real: desça; punho pinta: suba |
| `pinch.tuckOut` / `tuckOutSide` / `fistCancelMs` | .86 / .97 / 500 ms | punho no meio do traço encerra (ou cancela) |
| `pinch.bestMs` | 8000 | memória do diagnóstico |
| `cursor.minCutoff`, `dCutoff` | 1.3, 1 Hz | cursor treme parado: desça `minCutoff`; arrasta: suba |
| `cursor.beta` | 4 | atrasa em movimento rápido: suba; treme em movimento: desça |
| `cursor.snap` | .2 célula | cursor pisca entre duas células: suba |
| `cursor.freezeMs` | 80 | pixel "escorrega" ao pinçar: suba |
| `cursor.closeRatio` / `closeDrop` | .6 / .12 | cursor pula antes da pinça: suba `closeRatio`; trava sem querer: desça |
| `cursor.closeWindowMs` / `closeMaxMs` / `blendMs` | 200 / 400 / 120 | janela de "fechando", duração máxima e volta à ponta do dedo |
| `cursor.maxJump` | 1.2 × mão | risco atravessando a tela depois de perder a mão: desça |
| `finger.*` | 1.1, .8, 1.1, .45, 1, 1 | contagem errada: `tipOverPip`/`straight` (dedos), `thumbOut`/`thumbAway` (4 × 5), `curl` e `fistReach` (punho; menor = mais exigente) |
| `select.holdMs` / `minReads` / `cooldownMs` | 300 / 3 / 600 | ferramenta troca sem querer: suba |
| `fist.holdMs` / `gapMs` / `rearmMs` | 1000 / 150 / 250 | tempo do desfazer, ruído tolerado, tempo aberto para repetir |
| `fist.minReads` / `showAfterMs` | 5 / 150 | leituras mínimas de punho; atraso do anel |
| `twoHand.windowMs` | 400 | vira traço em vez de zoom: suba (vale também para toque) |
| `twoHand.minCutoff` / `beta` / `minDist` | 1.5 / 2 / 40 px | zoom treme: desça `minCutoff` |
| `track.lostGraceMs` | 300 | traço quebra quando a mão pisca: suba |
| `track.matchDist` / `duplicateDist` / `voteMax` / `voteFlip` | 2.5 / .5 / 8 / 5 | identidade das mãos |
| `detect.width` / `busyTimeoutMs` | 320 / 1000 | mão longe não é detectada: suba `width` (custa desempenho). `detect.conf` só vale no thread principal |
| `view.maxPixels` / `maxDpr` / zoom / `gridMinCell` | 2 MP / 2 / .5–16 / 5 px | nitidez × desempenho; a grade some em célula menor que 5 px |
| `fps.coarse` / `fine` | 33 / 16 ms | teto de desenho (celular / PC); leitura nova sempre desenha na hora |
| `history` / `autosaveMs` | 100 / 400 | |

## Fora da v1

Camadas e frames na UI, onion skin, GIF/spritesheet, simetria, seleção, formato `.aseprite`.
