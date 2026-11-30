// Toque e mouse: produzem os mesmos eventos que as mãos (cursor, penDown, penUp, penCancel, zoomPan).
// 1 dedo/botão esquerdo = caneta · 2 dedos = zoom e pan · roda = zoom · botão do meio/direito = pan.
import {CONFIG} from './config.js';

export function bindPointer(el, bus) {
  const pts = new Map();
  let mode = 'idle', downT = 0, prev = null;       // idle | pen | pan | two | wait (esperando soltar todos)
  const P = e => ({x: e.clientX, y: e.clientY});
  const two = () => { const [a, b] = [...pts.values()]; return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y))}; };

  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch {}
    pts.set(e.pointerId, P(e));
    if (pts.size === 1) {
      downT = performance.now();
      if (e.pointerType === 'mouse' && e.button !== 0) { mode = 'pan'; prev = P(e); return; }
      mode = 'pen';
      bus.emit('cursor', {source: 'pointer', visible: true, ...P(e)});
      bus.emit('penDown', {source: 'pointer', ...P(e)});
    } else if (pts.size === 2 && (mode === 'pen' || mode === 'wait')) {
      // segundo dedo logo em seguida: era zoom, o risquinho do primeiro é descartado
      if (mode === 'pen') bus.emit(performance.now() - downT <= CONFIG.twoHand.windowMs ? 'penCancel' : 'penUp', {source: 'pointer'});
      mode = 'two'; prev = two();
      bus.emit('cursor', {source: 'pointer', visible: false});
    }
  });
  el.addEventListener('pointermove', e => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, P(e));
    if (mode === 'two') {
      if (pts.size < 2) return;
      const n = two();
      bus.emit('zoomPan', {source: 'pointer', x: n.x, y: n.y, dx: n.x - prev.x, dy: n.y - prev.y, scale: n.d / prev.d});
      prev = n;
    } else if (mode === 'pan') {
      const n = P(e);
      bus.emit('zoomPan', {source: 'pointer', ...n, dx: n.x - prev.x, dy: n.y - prev.y, scale: 1});
      prev = n;
    } else if (mode === 'pen' || (mode === 'idle' && e.pointerType !== 'touch')) {
      // movimentos intermediários (telas rápidas) deixam o traço mais fiel
      const list = mode === 'pen' && e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e];
      for (const c of list) bus.emit('cursor', {source: 'pointer', visible: true, ...P(c)});
    }
  });
  const up = cancel => e => {
    if (!pts.delete(e.pointerId)) return;
    if (mode === 'pen') {
      bus.emit(cancel ? 'penCancel' : 'penUp', {source: 'pointer'});
      if (e.pointerType === 'touch') bus.emit('cursor', {source: 'pointer', visible: false});
    }
    mode = pts.size ? (mode === 'two' || mode === 'wait' ? 'wait' : mode) : 'idle';
    if (!pts.size) prev = null;
  };
  el.addEventListener('pointerup', up(false));
  el.addEventListener('pointercancel', up(true));
  el.addEventListener('pointerleave', e => { if (!pts.size) bus.emit('cursor', {source: 'pointer', visible: false}); });
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.shiftKey) bus.emit('zoomPan', {source: 'pointer', ...P(e), dx: -e.deltaX - e.deltaY, dy: 0, scale: 1});
    else bus.emit('zoomPan', {source: 'pointer', ...P(e), scale: Math.exp(-Math.max(-80, Math.min(80, e.deltaY)) * .003)});
  }, {passive: false});
}
