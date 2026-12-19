import type { Stroke } from './types';

/** Half-width of the brush mark for a pressure, as a share of the full brush width. A soft tip spreads slowly, then fast. */
export const spread = (p: number) => 0.07 + 0.93 * Math.pow(Math.min(1, Math.max(0, p)), 1.25);

// Cheap repeatable noise, so a saved stroke always redraws exactly as it was written.
const rand = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const BRISTLES = 15;

/** Draws one stroke incrementally. Feed it points in cell units; it paints in pixels at (ox, oy) with `cell` pixels per unit. */
export class StrokePainter {
  private sx = 0; private sy = 0; private mx = 0; private my = 0;
  private r = 0; private n = 0; private dist = 0; private speed = 0; private seed = 0;
  private nx = 0; private ny = 1;
  // Where the tip of the hairs lies. It lands pointing up and left, then is dragged behind the belly of the brush,
  // which gives strokes a pointed start and an angle at sharp turns.
  private tx = 0; private ty = 0;
  constructor(private ctx: CanvasRenderingContext2D, private w: number, private dry: boolean, private ox: number, private oy: number, private cell: number) {}

  add(x: number, y: number, p: number, dt: number) {
    const target = (this.w / 2) * spread(p);
    if (this.n === 0) {
      this.sx = this.mx = x; this.sy = this.my = y; this.seed = Math.round((x * 31 + y * 17) * 1000);
      this.r = target; this.n = 1; this.tx = x - 0.01; this.ty = y - 0.008; this.dot(x, y, this.r); this.tip(x, y, this.r); return;
    }
    const step = Math.hypot(x - this.sx, y - this.sy);
    if (step < 0.0012 && Math.abs(target - this.r) < 0.0005) return;
    // The tip trails the hand a little: this smooths jitter and gives turns their roundness.
    const px = this.sx, py = this.sy, pr = this.r;
    this.sx += (x - this.sx) * 0.62; this.sy += (y - this.sy) * 0.62;
    this.r += (target - this.r) * 0.45;
    const d = Math.hypot(this.sx - px, this.sy - py);
    this.speed += ((d / Math.max(dt, 4)) * 1000 - this.speed) * 0.25;
    this.dist += d;
    const mx = (px + this.sx) / 2, my = (py + this.sy) / 2;
    this.curve(this.mx, this.my, px, py, mx, my, pr, this.r);
    this.mx = mx; this.my = my; this.n++;
  }

  /** Where settled ink ends; the next piece starts here. */
  get settled(): [number, number] { return [this.mx, this.my]; }

  end() { if (this.n > 1) this.curve(this.mx, this.my, this.sx, this.sy, this.sx, this.sy, this.r, this.r); }

  /** Draws from the settled ink to where the pen is now, on another canvas and without changing this stroke. */
  tail(ctx: CanvasRenderingContext2D, x: number, y: number) {
    if (!this.n) return;
    const t: StrokePainter = Object.assign(Object.create(StrokePainter.prototype), this); t.ctx = ctx;
    t.curve(t.mx, t.my, t.sx, t.sy, x, y, t.r, t.r);
  }

  private dot(x: number, y: number, r: number) {
    const c = this.ctx; c.beginPath(); c.arc(this.ox + x * this.cell, this.oy + y * this.cell, Math.max(0.4, r * this.cell), 0, 7); c.fill();
  }

  private tip(x: number, y: number, r: number) {
    const dx = this.tx - x, dy = this.ty - y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, c = this.ctx, S = this.cell;
    this.tx = x + ux * r * 1.35; this.ty = y + uy * r * 1.35;
    if (r * S < 1) return;
    // Tangents from the tip to the round belly: sin(a) = 1 / 1.35
    const co = 0.741, si = 0.672, px = (k: number) => this.ox + (x + r * (ux * co - k * uy * si)) * S, py = (k: number) => this.oy + (y + r * (uy * co + k * ux * si)) * S;
    c.beginPath(); c.moveTo(this.ox + this.tx * S, this.oy + this.ty * S); c.lineTo(px(1), py(1)); c.lineTo(px(-1), py(-1)); c.fill();
  }

  /** 飛白: ink runs short when the brush moves fast and has travelled far. 0 = wet, 1 = almost bare. */
  private dryness() {
    if (!this.dry) return 0;
    return Math.min(0.75, Math.max(0, (this.speed - 4.5) * 0.12 + Math.max(0, this.dist - 2) * 0.1));
  }

  private curve(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, r0: number, r1: number) {
    const len = Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
    const k = Math.max(1, Math.min(40, Math.ceil(len / Math.max(0.004, Math.min(r0, r1) * 0.35))));
    const c = this.ctx, S = this.cell, dry = this.dryness();
    let ax = x0, ay = y0;
    for (let i = 1; i <= k; i++) {
      const t = i / k, u = 1 - t;
      const bx = u * u * x0 + 2 * u * t * cx + t * t * x1, by = u * u * y0 + 2 * u * t * cy + t * t * y1;
      const r = r0 + (r1 - r0) * t, dx = bx - ax, dy = by - ay, dl = Math.hypot(dx, dy);
      if (dl > 1e-6) { this.nx += (-dy / dl - this.nx) * 0.5; this.ny += (dx / dl - this.ny) * 0.5; }
      if (dry < 0.06) {
        c.lineCap = 'round'; c.lineWidth = Math.max(0.8, 2 * r * S);
        c.beginPath(); c.moveTo(this.ox + ax * S, this.oy + ay * S); c.lineTo(this.ox + bx * S, this.oy + by * S); c.stroke(); this.tip(bx, by, r);
      } else {
        const l = Math.hypot(this.nx, this.ny) || 1, ux = this.nx / l, uy = this.ny / l;
        c.lineCap = 'round'; c.lineWidth = Math.max(0.6, (2.5 * r * S) / BRISTLES);
        c.beginPath();
        for (let j = 0; j < BRISTLES; j++) {
          const o = (j / (BRISTLES - 1)) * 2 - 1;
          const hold = 0.65 * rand(this.seed + j * 7.3) + 0.35 * rand(this.seed + j * 3.1 + Math.floor(this.dist * 14));
          if (hold < dry * (0.75 + 0.35 * Math.abs(o))) continue;
          const q = o * r * 0.94;
          c.moveTo(this.ox + (ax + ux * q) * S, this.oy + (ay + uy * q) * S); c.lineTo(this.ox + (bx + ux * q) * S, this.oy + (by + uy * q) * S);
        }
        c.stroke();
      }
      ax = bx; ay = by;
    }
  }
}

export function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, ox: number, oy: number, cell: number) {
  const b = new StrokePainter(ctx, s.w, s.dry, ox, oy, cell);
  for (let i = 0; i < s.p.length; i += 4) b.add(s.p[i], s.p[i + 1], s.p[i + 2], s.p[i + 3]);
  b.end();
}

/** Does a circle touch the stroke? Used by the eraser. */
export function hits(s: Stroke, x: number, y: number, r: number) {
  const R = r + s.w * 0.25;
  for (let i = 0; i < s.p.length; i += 4) {
    const ax = s.p[i], ay = s.p[i + 1], j = i + 4 < s.p.length ? i + 4 : i, dx = s.p[j] - ax, dy = s.p[j + 1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < R) return true;
  }
  return false;
}
