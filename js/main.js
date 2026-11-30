// Ponto de entrada: monta as peças e roda o laço (câmera -> gestos -> desenho).
import {CONFIG} from './config.js';
import {Bus} from './bus.js';
import {Editor} from './editor.js';
import {View} from './view.js';
import {Renderer} from './render.js';
import {GestureEngine} from './gestures.js';
import {Tracker} from './tracking.js';
import {bindPointer} from './pointer.js';
import {App} from './app.js';
import {buildUI} from './ui.js';
import {autosave, loadDoc, loadPrefs, savePrefs, exportPng, toPngBlob} from './storage.js';

// a versão vem do "?v=N" do import map: é o único lugar onde ela é definida
const VERSION = 'v' + (new URL(import.meta.url).searchParams.get('v') || 'dev');
const $ = s => document.querySelector(s);
const prefs = {opacity: 35, hideCam: false, grid: true, skel: true, sens: 100, diag: true, left: false, flip: false, ...loadPrefs()};

const bus = new Bus(), editor = new Editor({historyLimit: CONFIG.history}), view = new View();
editor.load(loadDoc());
view.setSize(editor.doc.w);
const renderer = new Renderer($('#art'), $('#fx'), view, editor);
const tracker = new Tracker($('#v'));
const engine = new GestureEngine(CONFIG, bus);
const save = autosave(editor, ok => { if (!ok) ui.toast('Não deu para salvar neste navegador'); });

const act = {
  center() { view.reset(); renderer.dirty = true; },
  resize(n) {
    if (n === editor.doc.w) return;
    const {lost} = editor.resized(n);
    if (lost && !confirm(`Reduzir para ${n}×${n} corta ${lost} pixels das bordas. Continuar? (Desfazer traz de volta.)`)) return;
    editor.resize(n); view.reset();
  },
  async exportPng(scale) {
    try { await exportPng(editor, scale); ui.toast(`PNG ${scale}× exportado`); } catch (e) { console.error(e); ui.toast('Não deu para exportar'); }
  },
};
const ui = buildUI(editor, bus, act);
const app = new App(bus, editor, view, ui, () => { renderer.dirty = true; });
editor.onChange = kind => {
  if (kind === 'doc') { view.setSize(editor.doc.w); renderer.docChanged(); }
  ui.refresh(kind); save();
};
bindPointer($('#fx'), bus);

/* ---------- tela ---------- */
function layout() {
  renderer.resize();
  const top = Math.max($('#status').getBoundingClientRect().bottom, $('#pinchDiag').getBoundingClientRect().bottom), bar = $('#bar').getBoundingClientRect().top, m = 10;
  view.setArea({x: m, y: top + m, w: Math.max(50, innerWidth - 2 * m), h: Math.max(50, bar - top - 2 * m)});
  document.documentElement.style.setProperty('--barH', innerHeight - bar + 'px');
  renderer.dirty = true;
}
addEventListener('resize', layout);
addEventListener('orientationchange', () => setTimeout(layout, 300));
new ResizeObserver(layout).observe($('#bar'));

/* ---------- ajustes ---------- */
function applyPrefs() {
  $('#v').style.opacity = prefs.hideCam ? 0 : prefs.opacity / 100;
  $('#oOpacity').value = prefs.opacity;
  $('#oSens').value = prefs.sens; $('#vSens').textContent = prefs.sens + '%';
  CONFIG.pinch.sens = prefs.sens / 100;
  diagVisible();
  for (const [id, k] of Object.entries(CHECKS)) $(id).checked = prefs[k];
  renderer.opts.grid = prefs.grid; renderer.opts.skel = prefs.skel; renderer.dirty = true;
  engine.setLeftHanded(prefs.left);
  if (CONFIG.track.flipLabels !== prefs.flip) { engine.reset(); CONFIG.track.flipLabels = prefs.flip; }
  savePrefs(prefs);
}
// só aparece com a câmera ligada; ocupa espaço no topo, então muda a área do desenho
function diagVisible() {
  const hide = !(prefs.diag && tracker.active);
  if ($('#pinchDiag').hidden !== hide) { $('#pinchDiag').hidden = hide; layout(); }
}
const CHECKS = {'#oDiag': 'diag', '#oHide': 'hideCam', '#oGrid': 'grid', '#oSkel': 'skel', '#oLeft': 'left', '#oFlip': 'flip'};
for (const [id, k] of Object.entries(CHECKS)) $(id).onchange = e => { prefs[k] = e.target.checked; applyPrefs(); };
$('#oOpacity').oninput = e => { prefs.opacity = +e.target.value; applyPrefs(); };
$('#oSens').oninput = e => { prefs.sens = +e.target.value; applyPrefs(); };
$('#bMirror').onclick = () => { tracker.setMirror(!tracker.mirror); engine.reset(); };
$('#bCam').onclick = async () => {
  engine.reset();
  try { if (!await tracker.next()) ui.toast('Só há uma câmera'); } catch (e) { console.error(e); ui.toast('Não deu para trocar de câmera'); }
};
$('#bCamToggle').onclick = async () => {
  if (tracker.active) { tracker.close(); engine.reset(); camButtons(); } else await startCamera(t => ui.toast(t));
};
function camButtons() {
  $('#bCamToggle').textContent = tracker.active ? 'Desligar câmera' : 'Ligar câmera';
  $('#bCam').disabled = $('#bMirror').disabled = !tracker.active;
  diagVisible();
}
async function startCamera(say) {
  try {
    if (!navigator.mediaDevices) throw new Error('a câmera só funciona via https:// ou localhost');
    $('#bCamToggle').disabled = true;
    say('Abrindo câmera…');
    await tracker.open();                // antes do modelo: o pedido de permissão fica colado no toque
    say('Carregando modelo de mãos…');
    await tracker.load();
    return true;
  } catch (e) {
    console.error(e);
    tracker.close();
    say(e.name === 'NotAllowedError' ? 'Permissão da câmera negada.' : e.name === 'NotFoundError' ? 'Nenhuma câmera encontrada.' : 'Erro: ' + e.message);
    return false;
  } finally { $('#bCamToggle').disabled = false; camButtons(); }
}

/* ---------- tela inicial ---------- */
$('#ver').textContent = VERSION;
const enter = () => { $('#intro').hidden = true; };
$('#start').onclick = async () => {
  $('#start').disabled = true;
  if (await startCamera(t => { $('#msg').textContent = t; })) enter();
  $('#start').disabled = false;
};
$('#startTouch').onclick = enter;

/* ---------- laço ---------- */
const minMs = matchMedia('(pointer: coarse)').matches ? CONFIG.fps.coarse : CONFIG.fps.fine;
let lastDraw = 0, frames = 0, reads = 0, lastRead = 0, gap = 0, statT = performance.now(), diagT = 0;
function feed(r, now) {                    // leitura nova das mãos (da câmera ou simulada)
  engine.update(r.hands, r.t, Math.min(innerWidth, innerHeight));
  reads++; if (lastRead) gap = Math.max(gap, now - lastRead); lastRead = now;
}
function loop(now) {
  requestAnimationFrame(loop);
  let fresh = null;
  try { fresh = tracker.poll(now); } catch (e) { console.warn('detecção:', e); }
  if (fresh && tracker.active) feed(fresh, now);
  if (now - statT >= 500) {
    const s = (now - statT) / 1000;
    ui.status({fps: Math.round(frames / s), reads: Math.round(reads / s), gap, ms: tracker.ms, info: tracker.info,
      hands: engine.view.hands.map(h => h.role), camera: tracker.active});
    frames = reads = gap = 0; statT = now;
  }
  if (now - diagT >= 100 && !$('#pinchDiag').hidden) { diagT = now; ui.pinchDiag(engine); }
  if (!fresh && now - lastDraw < minMs - 2) return;
  lastDraw = now; frames++;
  renderer.drawArt();
  renderer.drawFx(app.cursor, engine.view, ui.paletteOpen());
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) engine.reset();
  else if (tracker.active) $('#v').play().catch(() => {});
});

$('#sVer').textContent = VERSION;
applyPrefs(); camButtons(); layout();
requestAnimationFrame(loop);

// ?debug=1 expõe as peças para testes no console (inclusive mãos simuladas via feed)
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, {pda: {CONFIG, bus, editor, view, engine, app, ui, tracker, renderer, feed, toPngBlob}});
