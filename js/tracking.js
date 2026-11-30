// Rastreamento: câmera + MediaPipe (worker de preferência; senão thread principal, GPU com fallback CPU).
// Entrega leituras prontas para os gestos: mãos com pontos em px CSS da tela (espelhadas como o vídeo).
import {CONFIG} from './config.js';

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// mesmo mapeamento do "object-fit: cover" do <video>
export function coverMap(vw, vh, W, H, mirror) {
  const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
  return p => { const x = ox + p.x * vw * s; return {x: mirror ? W - x : x, y: oy + p.y * vh * s}; };
}

export class Tracker {
  constructor(video) {
    this.video = video; this.mirror = true; this.stream = null; this.devices = []; this.devIdx = -1;
    this.worker = null; this.lm = null; this.delegate = ''; this.info = '';
    this.busy = false; this.busyT = 0; this.lastVT = -1; this.pending = null; this.epoch = 0;
    this.ms = 0;
  }
  get active() { return !!this.stream; }

  /* ---------- modelo ---------- */
  async load() {
    if (this.worker || this.lm) return;
    this.worker = await this.#startWorker();
    if (!this.worker) await this.#loadMain();
  }
  async #startWorker() {
    if (!window.Worker || !window.createImageBitmap) return null;
    let w;
    try {
      // mesma versão (?v=N) deste módulo, para o Safari não usar um worker velho do cache
      w = new Worker(new URL('./detector.js' + new URL(import.meta.url).search, import.meta.url), {type: 'module'});
      const info = await new Promise((res, rej) => {
        w.onmessage = e => e.data.type === 'ready' ? res(e.data) : rej(new Error(e.data.message));
        w.onerror = e => rej(new Error(e.message || 'erro no worker'));
        setTimeout(() => rej(new Error('worker demorou demais')), 25000);
      });
      this.delegate = info.delegate;
      w.onmessage = e => {
        if (e.data.type !== 'result') return;
        this.busy = false;
        if (e.data.error) console.warn('detecção:', e.data.error);
        this.ms = this.ms * .9 + e.data.ms * .1;
        const b = e.data.bench;
        this.info = `worker ${e.data.delegate}` + (b ? ` (GPU ${b.gpu}/CPU ${b.cpu} ms)` : '');
        if (e.data.t >= this.epoch) this.pending = e.data;        // ignora leitura da câmera anterior
      };
      w.onerror = async e => {                                    // quebrou no meio: volta ao thread principal
        console.warn('worker caiu', e); w.terminate(); this.worker = null; this.busy = false;
        this.pending = {t: performance.now(), landmarks: []};
        await this.#loadMain();
      };
      return w;
    } catch (e) {
      console.warn('Worker indisponível, usando thread principal:', e);
      w?.terminate();
      return null;
    }
  }
  async #loadMain() {
    const {FilesetResolver, HandLandmarker} = await import(CDN + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(CDN + '/wasm'), c = CONFIG.detect.conf;
    const cfg = d => ({baseOptions: {modelAssetPath: MODEL, delegate: d}, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: c, minHandPresenceConfidence: c, minTrackingConfidence: c});
    try { this.lm = await HandLandmarker.createFromOptions(files, cfg('GPU')); this.delegate = 'GPU'; }
    catch (e) { console.warn('GPU falhou, usando CPU', e); this.lm = await HandLandmarker.createFromOptions(files, cfg('CPU')); this.delegate = 'CPU'; }
    this.info = 'principal ' + this.delegate;
  }

  /* ---------- câmera ---------- */
  async open(deviceId) {
    this.close();
    const vc = deviceId ? {deviceId: {exact: deviceId}} : {facingMode: 'user'};
    const stream = await navigator.mediaDevices.getUserMedia({audio: false,
      video: {...vc, width: {ideal: 640}, height: {ideal: 480}, frameRate: {ideal: 30}}});
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
    const s = stream.getVideoTracks()[0].getSettings();
    this.setMirror(s.facingMode ? s.facingMode === 'user' : true);
    this.devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    this.devIdx = Math.max(0, this.devices.findIndex(d => d.deviceId === s.deviceId));
    this.lastVT = -1; this.epoch = performance.now();
  }
  close() {
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null; this.video.srcObject = null; this.pending = null; this.epoch = performance.now();
  }
  async next() {
    if (this.devices.length < 2) return false;
    this.devIdx = (this.devIdx + 1) % this.devices.length;
    await this.open(this.devices[this.devIdx].deviceId);
    return true;
  }
  setMirror(v) { this.mirror = v; this.video.classList.toggle('mirror', v); }

  /* ---------- leitura: chamar a cada quadro; devolve {hands, t} só quando há resultado novo ---------- */
  poll(now) {
    const v = this.video;
    if (this.stream && v.readyState >= 2 && v.videoWidth) {
      if (this.worker) {
        // um quadro por vez, sem fila acumulando atraso
        if (this.busy && now - this.busyT > CONFIG.detect.busyTimeoutMs) this.busy = false;
        if (!this.busy && v.currentTime !== this.lastVT) {
          this.lastVT = v.currentTime; this.busy = true; this.busyT = now;
          const sc = Math.min(1, CONFIG.detect.width / v.videoWidth), t = performance.now(), w = this.worker;
          createImageBitmap(v, {resizeWidth: Math.round(v.videoWidth * sc), resizeHeight: Math.round(v.videoHeight * sc), resizeQuality: 'low'})
            .catch(() => createImageBitmap(v))                    // navegador sem suporte a resize
            .then(bitmap => w.postMessage({bitmap, t}, [bitmap]))
            .catch(() => { this.busy = false; });
        }
      } else if (this.lm && v.currentTime !== this.lastVT) {
        this.lastVT = v.currentTime;
        const t = performance.now(), r = this.lm.detectForVideo(v, t);
        this.ms = this.ms * .9 + (performance.now() - t) * .1;
        this.pending = {t, ...r, landmarks: r.landmarks, worldLandmarks: r.worldLandmarks, handedness: r.handedness};
      }
    }
    const r = this.pending;
    if (!r) return null;
    this.pending = null;
    return {t: r.t, hands: this.toHands(r)};
  }
  toHands(r) {
    if (!r.landmarks.length || !this.video.videoWidth) return [];
    const map = coverMap(this.video.videoWidth, this.video.videoHeight, innerWidth, innerHeight, this.mirror);
    return r.landmarks.map((l, i) => {
      const h = r.handedness?.[i]?.[0];
      return {label: realHand(h?.categoryName, CONFIG.track.flipLabels), score: h?.score || 0, pts: l.map(map), world: r.worldLandmarks?.[i] || null};
    });
  }
}

// Rótulo do MediaPipe -> mão real da pessoa. Ver "Direita e esquerda" no CLAUDE.md.
export const LABEL_INVERTED = false;
export function realHand(name, flip) {
  const right = (name === 'Right') !== (LABEL_INVERTED !== !!flip);
  return right ? 'Right' : 'Left';
}
