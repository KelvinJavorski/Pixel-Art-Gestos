// Salvar no navegador (localStorage) e exportar PNG.
import {CONFIG} from './config.js';
const DOC = 'pixel-de-ar:doc', PREFS = 'pixel-de-ar:prefs';
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { console.warn('não salvou', e); return false; } };

export const loadDoc = () => read(DOC);
export const loadPrefs = () => read(PREFS) || {};
export const savePrefs = p => write(PREFS, p);

export function autosave(editor, onSaved) {
  let timer = 0;
  // no meio de um traço espera: o traço ainda pode ser cancelado
  const now = () => { clearTimeout(timer); timer = 0; if (editor.stroke) return later(); onSaved(write(DOC, editor.serialize())); };
  const later = () => { if (!timer) timer = setTimeout(now, CONFIG.autosaveMs); };
  // ao sair, salva o que estiver pendente (o iOS pode matar a página sem avisar)
  const flush = () => { if (!timer) return; clearTimeout(timer); timer = 0; write(DOC, editor.serialize()); };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  return later;
}

export function toPngBlob(editor, scale) {
  const {w, h} = editor.doc, src = document.createElement('canvas'), out = document.createElement('canvas');
  src.width = w; src.height = h;
  src.getContext('2d').putImageData(new ImageData(editor.composite(), w, h), 0, 0);
  out.width = w * scale; out.height = h * scale;
  const c = out.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.drawImage(src, 0, 0, w * scale, h * scale);
  return new Promise((res, rej) => out.toBlob(b => b ? res(b) : rej(new Error('PNG vazio')), 'image/png'));
}
export async function exportPng(editor, scale) {
  const url = URL.createObjectURL(await toPngBlob(editor, scale)), a = document.createElement('a');
  a.href = url; a.download = `pixel-de-ar-${editor.doc.w}x${editor.doc.h}${scale > 1 ? `-${scale}x` : ''}.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
