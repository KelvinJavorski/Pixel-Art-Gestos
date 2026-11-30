// Interface DOM: barra, paleta, ajustes, avisos. Só mexe no editor por métodos públicos e no barramento.
import {TOOLS, TOOL_NAME} from './editor.js';
import {iconSvg} from './icons.js';

const $ = s => document.querySelector(s);
const KEYS = {lapis: 'B', borracha: 'E', balde: 'G', contagotas: 'I'};

export function buildUI(editor, bus, act) {
  // ferramentas
  for (const [i, t] of TOOLS.entries()) {
    const b = document.createElement('button');
    b.dataset.tool = t; b.innerHTML = iconSvg(t) + `<i>${i + 1}</i>`;
    b.title = `${TOOL_NAME[t]} (${KEYS[t]}) · ${i + 1} dedo${i ? 's' : ''}`; b.setAttribute('aria-label', TOOL_NAME[t]);
    b.onclick = () => bus.emit('toolSelect', {source: 'ui', tool: t});
    $('#tools').append(b);
  }
  document.querySelectorAll('[data-icon]').forEach(b => { b.innerHTML = iconSvg(b.dataset.icon) + b.innerHTML; });
  $('#bUndo').onclick = () => bus.emit('undo', {source: 'ui'});
  $('#bRedo').onclick = () => bus.emit('redo', {source: 'ui'});
  $('#bCenter').onclick = act.center;
  $('#bClear').onclick = () => { editor.clear(); ui.toast('Desenho limpo · Desfazer traz de volta'); };
  $('#size').onchange = e => { act.resize(+e.target.value); e.target.value = editor.doc.w; };
  $('#bExport').onclick = () => menu('#exportMenu');
  $('#bSettings').onclick = () => menu('#settings');
  document.querySelectorAll('[data-export]').forEach(b => { b.onclick = () => { menu(null); act.exportPng(+b.dataset.export); }; });
  const menu = id => { for (const m of ['#exportMenu', '#settings']) $(m).hidden = m !== id || !$(m).hidden; };

  // paleta: faixa da barra e painel grande (gesto de mão aberta)
  const add = $('#addColor');
  add.addEventListener('change', () => { editor.addColor(add.value); ui.toast('Cor adicionada'); });
  $('#swatchNow').onclick = () => ui.paletteOpen() ? ui.closePalette() : ui.openPalette();
  $('#strip').addEventListener('click', e => {
    const c = e.target.closest('[data-color]')?.dataset.color;
    if (c) { editor.setColor(c); ui.closePalette(); }
  });
  // o painel grande fica ATRÁS do canvas de efeitos (o cursor da mão aparece por cima), então toque e mouse
  // nele chegam como penDown e quem escolhe a cor é o app.js, igual à pinça
  const inRect = (el, x, y) => { const r = el.getBoundingClientRect(); return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
  const swatchAt = (x, y) => [...$('#paletteGrid').children].find(el => inRect(el, x, y));
  let toastT = 0;

  const ui = {
    menu,
    paletteOpen: () => !$('#palette').hidden,
    openPalette() {
      const n = editor.palette.length, g = $('#paletteGrid');
      const cols = Math.max(4, Math.min(12, Math.round(Math.sqrt(n * Math.min(2.5, innerWidth / (innerHeight * .6))))));
      g.style.setProperty('--cols', cols); g.style.setProperty('--rows', Math.ceil(n / cols));
      menu(null); $('#palette').hidden = false;
    },
    closePalette() { $('#palette').hidden = true; ui.hover(null); },
    hover(p) {
      const el = p && swatchAt(p.x, p.y);
      for (const k of $('#paletteGrid').children) k.classList.toggle('hover', k === el);
    },
    pick: (x, y) => swatchAt(x, y)?.dataset.color || null,
    blocked: (x, y) => ['#bar', '#status', '#pinchDiag', '#settings', '#exportMenu'].some(id => !$(id).hidden && inRect($(id), x, y)),
    toast(txt) {
      const t = $('#toast');
      t.textContent = txt; t.classList.add('show');
      clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1400);
    },
    toolToast(t) { ui.toast(TOOL_NAME[t]); },
    refresh(kind) {
      if (kind === 'palette' || kind === 'all') {
        const html = editor.palette.map(c => `<button data-color="${c}" style="background:${c}" aria-label="Cor ${c}"></button>`).join('');
        $('#strip').innerHTML = html; $('#paletteGrid').innerHTML = html;
      }
      if (kind !== 'doc') {
        $('#swatchNow').style.background = editor.color;
        document.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('on', b.dataset.color === editor.color));
        document.querySelectorAll('[data-tool]').forEach(b => { b.classList.toggle('on', b.dataset.tool === editor.tool); b.setAttribute('aria-pressed', b.dataset.tool === editor.tool); });
      }
      $('#bUndo').disabled = !editor.canUndo; $('#bRedo').disabled = !editor.canRedo;
      $('#size').value = editor.doc.w;
    },
    // diagnóstico da pinça: por mão, valor/limite agora, o que bloqueia e a tentativa mais próxima dos últimos segundos
    pinchDiag(engine) {
      const n = (v, d) => v.toFixed(d).replace('.', ','), rows = $('#pinchDiag').children;
      const vals = o => `${n(o.ratio, 2)}/${n(o.lim.in2, 2)} · ` + (o.cm === null ? 'sem 3D' : `${n(o.cm, 1)}/${n(o.lim.in3 * 100, 1)} cm`);
      const set = (i, txt, cls = '') => { if (rows[i].textContent !== txt) rows[i].textContent = txt; rows[i].className = cls; };
      for (const [i, [role, name]] of [['draw', 'desenho'], ['tools', 'apoio  ']].entries()) {
        const h = engine.view.hands.find(k => k.role === role), b = engine.best[role];
        const state = h && (!h.pinch ? h.blocks.join(', ') || 'confirmando'
          : engine.view.mode === 'release' ? 'PINÇA, solte as duas mãos' : role === 'tools' && engine.view.mode !== 'zoom' ? 'PINÇA (não desenha)' : 'PINÇA');
        set(i * 2, `${name} ` + (h ? `${vals(h)} · ${state}` : 'mão não vista'), h?.pinch ? 'ok' : h ? 'now' : '');
        set(i * 2 + 1, b ? `  melhor ${vals(b)} · ${b.blocks.join(', ') || 'ok'}` : '');
      }
    },
    status({fps, reads, gap, ms, info, hands, camera}) {
      $('#sTool').textContent = TOOL_NAME[editor.tool];
      $('#sColor').style.background = editor.color;
      $('#sHand').textContent = !camera ? 'câmera desligada' : hands.length
        ? hands.map(h => h === 'draw' ? 'desenho' : 'ferramentas').join('+') : 'nenhuma mão';
      $('#sFps').textContent = `${fps} fps` + (camera ? ` · mãos ${reads}/s` : '');
      $('#sFps').title = $('#diag').textContent = camera ? `${info} · ${Math.round(ms)} ms por leitura · pior intervalo ${Math.round(gap)} ms` : '';
    },
  };

  addEventListener('keydown', e => {
    if (e.target.matches('input, select') || !$('#intro').hidden) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') { e.preventDefault(); bus.emit(e.shiftKey ? 'redo' : 'undo', {source: 'ui'}); }
      else if (k === 'y') { e.preventDefault(); bus.emit('redo', {source: 'ui'}); }
      return;
    }
    const t = TOOLS.find(q => KEYS[q].toLowerCase() === k) || TOOLS[+k - 1];
    if (t) bus.emit('toolSelect', {source: 'ui', tool: t});
    else if (k === 'escape') { ui.closePalette(); menu(null); }
    else if (k === '0') act.center();
  });
  ui.refresh('all');
  return ui;
}
