// Filtro One Euro: suaviza bastante quando parado, pouco quando rápido.
const alpha = (cut, dt) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
export class OneEuro {
  constructor(minCutoff, beta, dCutoff = 1) { Object.assign(this, {minCutoff, beta, dCutoff}); this.reset(); }
  reset(v = null, t = 0) { this.x = v; this.dx = 0; this.t = t; }
  // t em ms; unit = quantos px valem 1 na velocidade
  next(v, t, unit = 1) {
    if (this.x === null) { this.reset(v, t); return v; }
    const dt = Math.max(1e-3, (t - this.t) / 1000); this.t = t;
    this.dx += alpha(this.dCutoff, dt) * ((v - this.x) / dt / unit - this.dx);
    this.x += alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (v - this.x);
    return this.x;
  }
}
export class OneEuro2 {
  constructor(...a) { this.fx = new OneEuro(...a); this.fy = new OneEuro(...a); }
  reset(p, t) { this.fx.reset(p ? p.x : null, t); this.fy.reset(p ? p.y : null, t); }
  next(p, t, unit) { return {x: this.fx.next(p.x, t, unit), y: this.fy.next(p.y, t, unit)}; }
}
