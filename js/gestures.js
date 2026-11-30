// Gestos: máquina de estados por mão. Recebe leituras de mãos (pontos já em px CSS da tela) e emite
// eventos no barramento: cursor, penDown, penUp, penCancel, toolSelect, palette, zoomPan, undo.
// Não conhece câmera, DOM nem editor: dá para testar com mãos simuladas.
import {OneEuro, OneEuro2} from './filters.js';

const TOOL_BY_COUNT = [null, 'lapis', 'borracha', 'balde', 'contagotas'];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});
const add = (a, b) => ({x: a.x + b.x, y: a.y + b.y});
const sub = (a, b) => ({x: a.x - b.x, y: a.y - b.y});
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

// leitura estática de uma mão: dedos levantados e punho
export function readPose(pts, world, cfg) {
  const f = cfg.finger, p = world || pts, size = dist(p[0], p[9]) || 1;
  let up = 0, curled = 0;
  for (const [m, a, b, c] of FINGERS) {
    const straight = dist(p[m], p[c]) / (dist(p[m], p[a]) + dist(p[a], p[b]) + dist(p[b], p[c]) || 1);
    const tip = dist(p[c], p[0]), pip = dist(p[a], p[0]);
    if (tip > pip * f.tipOverPip && straight > f.straight) up++;
    if (tip < pip * f.curl) curled++;
  }
  const thumb = dist(p[4], p[17]) > dist(p[2], p[17]) * f.thumbOut && dist(p[4], p[5]) > f.thumbAway * size;
  // o polegar só decide entre 4 e 5: nos outros números ele é ruidoso demais
  return {count: up === 4 && thumb ? 5 : up, fist: curled === 4, indexCurled: dist(p[8], p[0]) < dist(p[6], p[0]) * f.curl};
}

const newSel = () => ({cand: -1, t: 0, n: 0, p: 0, done: 0, until: 0, blocked: null});

export class GestureEngine {
  constructor(cfg, bus) {
    this.cfg = cfg; this.bus = bus; this.leftHanded = false; this.unit = 800;
    this.tracks = []; this.mode = 'idle'; this.nextId = 1;
    this.view = {hands: [], cursor: null, mode: 'idle'};      // o que o render mostra
  }
  // câmera fechada, detector caiu ou troca de mão dominante
  reset() {
    if (this.mode === 'draw') this.bus.emit('penUp', {source: 'hand'});
    this.mode = 'idle'; this.tracks = []; this.drawer = null;
    this.bus.emit('cursor', {source: 'hand', visible: false});
    this.view = {hands: [], cursor: null, mode: 'idle'};
  }
  setLeftHanded(v) { if (v !== this.leftHanded) { this.reset(); this.leftHanded = v; } }

  // hands: [{label: 'Right'|'Left', score, pts: [21 {x,y} px], world: [21 {x,y,z} m] | null}]
  // t em ms; unit = menor lado da tela em px
  update(hands, t, unit = 800) {
    this.unit = unit;
    this.#match(hands, t);
    for (const tr of this.tracks) if (tr.live) this.#read(tr, t);
    const dom = this.leftHanded ? 'Left' : 'Right';
    const D = this.tracks.find(k => k.role === dom), S = this.tracks.find(k => k.role !== dom);
    this.#modes(D, S, t);
    if (D?.live) this.#cursor(D, t);
    else if (this.view.cursor) { this.bus.emit('cursor', {source: 'hand', visible: false}); this.view.cursor = null; }
    this.#select(S, D, t);
    for (const tr of this.tracks) this.#fist(tr, t);
    this.view.mode = this.mode;
    this.view.zoom = this.mode === 'zoom' && D && S ? {a: mid(D.pts[4], D.pts[8]), b: mid(S.pts[4], S.pts[8])} : null;
    this.view.hands = this.tracks.filter(k => k.live).map(k => ({role: k === D ? 'draw' : 'tools', pts: k.pts, size: k.size,
      pinch: k.pinch, count: k.pose.count, fist: k.pose.fist && !k.pinch, ratio: k.ratio, cm: k.cm,
      selP: k === S ? k.sel.p : 0, fistP: k.fistP}));
  }

  /* ---------- identidade das mãos ---------- */
  #match(hands, t) {
    const c = this.cfg.track;
    const list = hands.map(h => ({...h, size: dist2(h.pts[0], h.pts[9]) || 1})).sort((a, b) => (b.score || 0) - (a.score || 0));
    const uniq = [];
    for (const h of list) if (!uniq.some(o => dist2(o.pts[9], h.pts[9]) < c.duplicateDist * Math.max(o.size, h.size))) uniq.push(h);
    for (const tr of this.tracks) tr.live = false;
    const pairs = [];
    for (const tr of this.tracks) for (const h of uniq) {
      const d = dist2(tr.pts[9], h.pts[9]) / Math.max(tr.size, h.size);
      // rótulo diferente pesa contra, mas não impede (o MediaPipe às vezes troca por um instante)
      if (d < c.matchDist) pairs.push({tr, h, d: d + (h.label === tr.role ? 0 : .5)});
    }
    pairs.sort((a, b) => a.d - b.d);
    const used = new Set();
    for (const {tr, h} of pairs) {
      if (tr.live || used.has(h)) continue;
      used.add(h);
      tr.gap = t - tr.t; tr.prevPts = tr.pts;
      Object.assign(tr, {live: true, pts: h.pts, world: h.world || null, size: h.size, t});
      tr.vote = clamp(tr.vote + (h.label === 'Right' ? 1 : -1), -c.voteMax, c.voteMax);
    }
    for (const h of uniq) if (!used.has(h)) this.tracks.push(this.#newTrack(h, t));
    this.tracks = this.tracks.filter(tr => tr.live || t - tr.t <= c.lostGraceMs);
    if (this.tracks.length > 2) this.tracks = this.tracks.sort((a, b) => b.live - a.live || b.t - a.t).slice(0, 2);
    this.#roles();
  }
  #newTrack(h, t) {
    const k = this.cfg.cursor;
    return {id: this.nextId++, live: true, pts: h.pts, prevPts: null, world: h.world || null, size: h.size, t, gap: 0,
      vote: h.label === 'Right' ? 1 : -1, role: null, pinch: false, flip: 0, pinchT: -1e9, tipPrev: null, ratio: 1, cm: null,
      pose: {count: 0, fist: false, indexCurled: false}, filt: new OneEuro2(k.minCutoff, k.beta, k.dCutoff), hist: [], out: null,
      anchor: null, mid0: null, closing: null, closeDone: false, offset: null, sel: newSel(),
      fistT: 0, fistLast: -1e9, fistN: 0, fistArmed: true, fistP: 0};
  }
  #roles() {
    const [a, b] = this.tracks, flip = this.cfg.track.voteFlip;
    if (!a) return;
    const free = !this.tracks.some(k => k.pinch);         // com pinça fechada ninguém troca de papel
    const set = (tr, r) => {
      if (tr.role === r) return;
      Object.assign(tr, {role: r, out: null, hist: [], closing: null, offset: null, sel: newSel()});
      tr.filt.reset(null);
    };
    const by = v => v > 0 ? 'Right' : 'Left', other = r => r === 'Right' ? 'Left' : 'Right';
    if (!b) {
      if (!a.role || (free && by(a.vote) !== a.role && Math.abs(a.vote) >= flip)) set(a, by(a.vote));
      return;
    }
    if (!a.role && !b.role) {
      const r = a.vote === b.vote ? (a.pts[9].x > b.pts[9].x ? 'Right' : 'Left') : by(a.vote - b.vote);
      set(a, r); set(b, other(r));
    } else if (!b.role) set(b, other(a.role));
    else if (!a.role) set(a, other(b.role));
    else if (a.role === b.role) set(b, other(a.role));
    else if (free && Math.abs(a.vote - b.vote) >= flip && by(a.vote - b.vote) !== a.role) { const r = a.role; set(a, b.role); set(b, r); }
  }

  /* ---------- leitura de uma mão ---------- */
  #read(tr, t) {
    const c = this.cfg.pinch, {pts, world} = tr;
    tr.pose = readPose(pts, world, this.cfg);
    tr.ratio = dist2(pts[4], pts[8]) / tr.size;
    const m = c.use3d && world ? dist(world[4], world[8]) : null;
    tr.cm = m === null ? null : m * 100;
    const d = (i, j) => world ? dist(world[i], world[j]) : dist2(pts[i], pts[j]);
    const tipToTip = d(4, 8) < Math.min(d(4, 6), d(4, 7));
    // movimento por leitura; depois de um sumiço não há leitura anterior confiável
    const move = tr.tipPrev && tr.gap < 200 ? dist2(pts[8], tr.tipPrev) / tr.size : 0;
    tr.tipPrev = pts[8];
    const open = tr.ratio > c.out2d || (m !== null && m > c.out3d);
    const closed = tr.ratio < c.in2d && (m === null || m < c.in3d) && tipToTip && !tr.pose.fist && !tr.pose.indexCurled && move < c.maxMove;
    const raw = tr.pinch ? !open : closed;
    if (raw === tr.pinch) tr.flip = 0;
    else if (++tr.flip >= (raw ? c.framesIn : c.framesOut)) {
      tr.pinch = raw; tr.flip = 0;
      if (raw) tr.pinchT = t;
      else { tr.sel.until = t + this.cfg.select.cooldownMs; tr.sel.blocked = -1; }   // abrir a pinça não pode escolher ferramenta
    }
  }

  /* ---------- modos: idle (parado), draw, zoom, release (esperando soltar as duas) ---------- */
  #modes(D, S, t) {
    const c = this.cfg, both = D?.live && S?.live;
    if (this.mode === 'draw') {
      const jumped = D?.live && D.gap > 120 && D.prevPts && dist2(D.pts[9], D.prevPts[9]) > c.cursor.maxJump * D.size;
      if (D !== this.drawer) this.#endDraw('penUp', 'release');            // mão sumiu de vez: o que já desenhou fica
      else if (jumped) this.#endDraw('penUp', 'release', D, t);
      else if (!D.pinch) this.#endDraw('penUp', 'idle', D, t);
      else if (both && S.pinch && S.pinchT >= this.drawT && t - this.drawT <= c.twoHand.windowMs) {
        this.#endDraw('penCancel', 'idle', D, t); this.#startZoom(D, S, t);
      }
    } else if (this.mode === 'zoom') {
      if (!D?.pinch || !S?.pinch) {
        this.mode = 'release';
        for (const k of [D, S]) if (k) Object.assign(k.sel, {until: t + c.select.cooldownMs, blocked: -1});
      } else if (both) this.#zoomStep(D, S, t);
      else this.zoom.prev = null;                                          // uma mão piscou: recomeça a medida quando voltar
    } else if (this.mode === 'release') {
      if (!D?.pinch && !S?.pinch) this.mode = 'idle';
    } else if (D?.live && D.pinch) {
      if (both && S.pinch) this.#startZoom(D, S, t);
      else {
        this.mode = 'draw'; this.drawer = D; this.drawT = t;
        D.anchor = D.out || D.pts[8]; D.mid0 = null; D.closing = null; D.offset = null;
        this.bus.emit('cursor', {source: 'hand', visible: true, ...D.anchor});
        this.bus.emit('penDown', {source: 'hand', ...D.anchor});
      }
    }
  }
  #endDraw(ev, mode, tr, t) {
    this.bus.emit(ev, {source: 'hand'}); this.mode = mode; this.drawer = null;
    if (tr) this.#leave(tr, t);
  }
  #startZoom(D, S, t) {
    const z = this.cfg.twoHand;
    this.mode = 'zoom';
    this.zoom = {prev: null, fm: new OneEuro2(z.minCutoff, z.beta), fd: new OneEuro(z.minCutoff, z.beta)};
    this.bus.emit('cursor', {source: 'hand', visible: false}); this.view.cursor = null;
    this.#zoomStep(D, S, t);
  }
  #zoomStep(D, S, t) {
    const z = this.zoom, a = mid(D.pts[4], D.pts[8]), b = mid(S.pts[4], S.pts[8]);
    if (!z.prev) { z.fm.reset(null); z.fd.reset(null); }
    const m = z.fm.next(mid(a, b), t, this.unit), d = Math.max(this.cfg.twoHand.minDist, z.fd.next(dist2(a, b), t, this.unit));
    if (z.prev) this.bus.emit('zoomPan', {source: 'hand', x: m.x, y: m.y, dx: m.x - z.prev.m.x, dy: m.y - z.prev.m.y, scale: d / z.prev.d});
    z.prev = {m, d};
  }

  /* ---------- cursor ----------
     Aberta: ponta do indicador (filtrada). Fechando a pinça: a ponta anda sozinha, então o cursor fica onde
     apontava e só acompanha a base do dedo (5). Pinçada: congela freezeMs e depois segue o ponto médio 4–8. */
  #leave(tr, t) {
    const tip = tr.pts[8];
    tr.offset = tr.out ? {d: sub(tr.out, tip), t} : null;
    tr.filt.reset(tip, t); tr.closing = null; tr.hist = []; tr.closeDone = true;
  }
  #cursor(tr, t) {
    const c = this.cfg.cursor, tip = tr.pts[8], kn = tr.pts[5];
    if (this.mode === 'zoom' || this.mode === 'release') {
      tr.out = null; tr.hist = []; tr.offset = null; tr.closing = null; tr.filt.reset(null);
      return;
    }
    if (this.mode === 'draw') {
      const m = mid(tr.pts[4], tr.pts[8]);
      if (tr.flip === 0) {                                              // abrindo (flip > 0): segura até confirmar
        if (t - this.drawT < c.freezeMs || !tr.mid0) { tr.mid0 = m; tr.out = tr.anchor; tr.filt.reset(tr.anchor, t); }
        else tr.out = tr.filt.next(add(tr.anchor, sub(m, tr.mid0)), t, this.unit);
      }
    } else {
      tr.hist = tr.hist.filter(h => t - h.t <= c.closeWindowMs);
      if (tr.ratio > c.closeRatio) tr.closeDone = false;
      if (!tr.closing && !tr.closeDone && tr.ratio < c.closeRatio && tr.hist.length) {
        const top = tr.hist.reduce((a, b) => b.r >= a.r ? b : a);
        if (top.r - tr.ratio > c.closeDrop) tr.closing = {t, out: top.out, kn: top.kn};
      }
      if (tr.closing && (tr.ratio > c.closeRatio + .1 || t - tr.closing.t > c.closeMaxMs)) this.#leave(tr, t);
      if (tr.closing) tr.out = add(tr.closing.out, sub(kn, tr.closing.kn));
      else {
        let p = tr.filt.next(tip, t, this.unit);
        if (tr.offset) {
          const k = Math.exp(-(t - tr.offset.t) / c.blendMs);
          if (k < .02) tr.offset = null; else p = add(p, {x: tr.offset.d.x * k, y: tr.offset.d.y * k});
        }
        tr.out = p;
        tr.hist.push({t, r: tr.ratio, out: p, kn});
      }
    }
    const visible = this.mode === 'draw' || !(tr.pose.fist || (tr.pose.indexCurled && !tr.closing));
    this.view.cursor = visible ? tr.out : null;
    this.bus.emit('cursor', {source: 'hand', visible, ...tr.out});
  }

  /* ---------- mão de apoio: número de dedos ---------- */
  #select(S, D, t) {
    if (!S?.live) return;
    const c = this.cfg.select, s = S.sel, n = S.pose.fist ? 0 : S.pose.count;
    s.p = 0;
    // pinçando, quase pinçando, desenhando com a outra mão ou logo depois de uma pinça: não vale
    const nearPinch = !S.pose.fist && S.ratio < this.cfg.pinch.out2d;
    if (this.mode !== 'idle' || S.pinch || nearPinch || t < s.until || D?.closing) { s.cand = -1; return; }
    if (n !== s.cand) { s.cand = n; s.t = t; s.n = 0; }
    s.n++;
    if (s.blocked === -1) s.blocked = n;            // pose em que a mão ficou ao soltar a pinça: só vale depois de mudar
    const full = t - s.t >= c.holdMs && s.n >= c.minReads;
    if (s.blocked !== null && full && n !== s.blocked) s.blocked = null;
    if (n === s.blocked || n === s.done) return;
    s.p = n ? clamp((t - s.t) / c.holdMs, 0, 1) : 0;
    if (!full) return;
    s.done = n; s.p = 0;
    if (n === 5) this.bus.emit('palette', {source: 'hand'});
    else if (n) this.bus.emit('toolSelect', {source: 'hand', tool: TOOL_BY_COUNT[n]});
  }

  /* ---------- punho segurado = desfazer ---------- */
  #fist(tr, t) {
    const c = this.cfg.fist, on = tr.live && tr.pose.fist && !tr.pinch;
    tr.fistP = 0;
    if (this.mode !== 'idle' || this.tracks.some(k => k.pinch)) { tr.fistT = 0; return; }
    if (on) {
      if (!tr.fistT) { tr.fistT = t; tr.fistN = 0; }
      tr.fistLast = t; tr.fistN++;
    } else {
      if (t - tr.fistLast > c.gapMs) tr.fistT = 0;
      if (t - tr.fistLast > c.rearmMs) tr.fistArmed = true;
      return;
    }
    if (!tr.fistArmed) return;
    const held = t - tr.fistT;
    if (held > c.showAfterMs) tr.fistP = clamp(held / c.holdMs, 0, 1);
    if (held >= c.holdMs && tr.fistN >= c.minReads) {
      for (const k of this.tracks) { k.fistArmed = false; k.fistT = 0; k.fistP = 0; }   // dois punhos = um desfazer só
      this.bus.emit('undo', {source: 'hand'});
    }
  }
}
