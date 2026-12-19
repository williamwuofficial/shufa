import { StrokePainter, hits, paintStroke } from './brush';
import { drawGlyph } from './data';
import { cellAt, hitCell, layout, type Layout } from './layout';
import { saveSettings, settings } from './store';
import type { Cells, FaceId, Stroke } from './types';

export interface Slot { key: string; ch: string; index: number }
type Edit = { add: [string, Stroke][]; del: [string, Stroke][] };
export const INK = { rice: '#16130f', red: '#14100c', stele: '#f1ede2' } as const;
export const MODEL = { rice: '#c8321f', red: '#f6d98a', stele: '#e2a33c' } as const;

/** The writing surface: paper + grid, model overlay, finished ink and the live stroke, each on its own canvas. */
export class Sheet {
  layout!: Layout; slots: Slot[] = []; cells: Cells = {}; erasing = false; current = 0;
  onWrite: (slot: number) => void = () => {}; onSelect: (slot: number) => void = () => {}; onTouchIgnored: () => void = () => {};
  private face: FaceId = 'kai'; private comparing = false;
  private c: Record<'paper' | 'model' | 'ink' | 'live', HTMLCanvasElement>; private x: Record<string, CanvasRenderingContext2D> = {};
  private undoStack: Edit[] = []; private redoStack: Edit[] = [];
  private active: { id: number; type: string; slot: number; s: Stroke; b: StrokePainter; last: number; ox: number; oy: number; speed: number; lx: number; ly: number; vx: number; vy: number; raw: boolean } | null = null;
  private rub: { id: number; edit: Edit } | null = null;
  // Live ink: settled ink collects on `wet`; each frame copies only the changed area to `live` and adds a tail up to the pen.
  private wet = document.createElement('canvas'); private base = document.createElement('canvas'); private mix = document.createElement('canvas'); private fast = settings.fastInk;
  private dirty: [number, number, number, number] | null = null; private tailBox: [number, number, number, number] | null = null; private frame = 0;
  private rect = { left: 0, top: 0 }; private d = 1;
  private w = 0; private h = 0; private cursor: HTMLElement;

  constructor(private root: HTMLElement) {
    const mk = (n: string) => { const c = document.createElement('canvas'); c.className = n; root.append(c); return c; };
    this.c = { paper: mk('paper'), model: mk('model'), ink: mk('ink'), live: mk('live') };
    this.cursor = document.createElement('div'); this.cursor.className = 'tip'; root.append(this.cursor);
    // A see-through desynchronized canvas turns solid black on the Galaxy Tab S10 Ultra. Fast ink therefore uses an
    // opaque one that shows the whole sheet itself, with the other layers hidden and copied in from `base`.
    for (const k of ['paper', 'model', 'ink'] as const) this.x[k] = this.c[k].getContext('2d')!;
    this.x.live = this.c.live.getContext('2d', this.fast ? { alpha: false, desynchronized: true } : undefined)!;
    this.x.wet = this.wet.getContext('2d')!; this.x.base = this.base.getContext('2d', { alpha: false })!;
    this.x.mix = this.mix.getContext('2d', { alpha: false })!;
    root.classList.toggle('fast', this.fast);
    root.addEventListener('pointerdown', this.down); root.addEventListener('pointermove', this.move);
    root.addEventListener('pointerrawupdate', this.raw as EventListener); // pen samples as they arrive, not once per frame
    root.addEventListener('pointerup', this.up); root.addEventListener('pointercancel', this.cancel);
    root.addEventListener('pointerleave', () => { this.cursor.style.opacity = '0'; });
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    // Chrome on Android can still start a scroll or text selection from a pen unless touchstart is cancelled.
    root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  }

  /** `n` characters on offer: a short text gets larger cells instead of empty ones. */
  measure(n = Infinity): Layout {
    const r = this.root.getBoundingClientRect(); this.w = Math.floor(r.width); this.h = Math.floor(r.height);
    return (this.layout = layout(Math.max(80, this.w), Math.max(80, this.h), Math.min(settings.rows, n), settings.overlay === 'beside', n));
  }
  show(slots: Slot[], cells: Cells, face: FaceId, keepUndo = false) {
    this.abandon(); this.slots = slots; this.cells = cells; this.face = face;
    if (!keepUndo) { this.undoStack = []; this.redoStack = []; }
    const d = (this.d = Math.min(3, window.devicePixelRatio || 1));
    for (const k of ['paper', 'model', 'ink', 'live', 'wet', 'base', 'mix'] as const) {
      const c = k === 'wet' || k === 'base' || k === 'mix' ? this[k] : this.c[k], W = Math.round(this.w * d), H = Math.round(this.h * d);
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      this.x[k].setTransform(d, 0, 0, d, 0, 0);
    }
    this.drawPaper(false); this.drawModel(false); this.drawInk();
  }
  /** Fast ink: flatten paper, model and finished ink into one opaque picture. */
  private rebase() {
    if (!this.w) return;
    if (this.fast) {
      const b = this.x.base; b.globalAlpha = 1; b.fillStyle = '#2c3835'; b.fillRect(0, 0, this.w, this.h);
      const put = (k: 'paper' | 'model' | 'ink') => { b.globalAlpha = k === 'model' ? this.modelAlpha() : 1; this.copy(b, this.c[k]); };
      put('paper'); if (!this.comparing) put('model'); put('ink'); if (this.comparing) put('model'); b.globalAlpha = 1;
    }
    if (this.fast) this.copy(this.x.live, this.base); else this.wipe('live');
  }
  /** Copies whole device pixels one to one. Scaled or fractional edges would leave pale seams in the ink. */
  private copy(to: CanvasRenderingContext2D, from: HTMLCanvasElement, x = 0, y = 0, w = from.width, h = from.height) {
    to.setTransform(1, 0, 0, 1, 0, 0); to.drawImage(from, x, y, w, h, x, y, w, h); to.setTransform(this.d, 0, 0, this.d, 0, 0);
  }
  private modelAlpha() { const o = settings.overlay; return this.comparing || o === 'beside' ? 1 : Math.min(1, settings.strength + (o === 'outline' ? 0.3 : 0)); }
  private wipe(k: string) { this.x[k].clearRect(0, 0, this.w, this.h); }

  drawPaper(flush = true) {
    const c = this.x.paper, l = this.layout, k = l.beside ? 2 : 1; this.wipe('paper');
    const tone = { rice: ['#f7f2e6', '#c8321f'], red: ['#b3261b', '#f3cf7a'], stele: ['#1d1c1a', '#a39c8c'] }[settings.paper];
    const m = 10; c.fillStyle = tone[0]; c.fillRect(l.x - m, l.y - m, l.cell * l.cols * k + m * 2, l.cell * l.rows + m * 2);
    c.strokeStyle = tone[1];
    const line = (x0: number, y0: number, x1: number, y1: number, a: number, w: number, dash: number[] = []) => { c.globalAlpha = a; c.lineWidth = w; c.setLineDash(dash); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
    if (settings.grid !== 'none') for (let col = 0; col < l.cols * k; col++) for (let row = 0; row < l.rows; row++) {
      const x = l.x + col * l.cell, y = l.y + row * l.cell, s = l.cell, d = [s * 0.025, s * 0.02];
      c.globalAlpha = 0.55; c.lineWidth = 1.2; c.setLineDash([]); c.strokeRect(x, y, s, s);
      if (settings.grid === 'mi') { line(x, y, x + s, y + s, 0.3, 1, d); line(x + s, y, x, y + s, 0.3, 1, d); }
      if (settings.grid === 'mi' || settings.grid === 'tian') { line(x + s / 2, y, x + s / 2, y + s, 0.36, 1, d); line(x, y + s / 2, x + s, y + s / 2, 0.36, 1, d); }
      if (settings.grid === 'jiu') for (const t of [1 / 3, 2 / 3]) { line(x + s * t, y, x + s * t, y + s, 0.34, 1, d); line(x, y + s * t, x + s, y + s * t, 0.34, 1, d); }
    }
    c.setLineDash([]);
    if (this.slots[this.current] && this.slots.length > 1) { const [x, y] = cellAt(l, this.current); c.globalAlpha = 0.9; c.lineWidth = 2.5; c.strokeRect(x + 1, y + 1, l.cell - 2, l.cell - 2); }
    c.globalAlpha = 1; if (flush) this.rebase();
  }
  drawModel(flush = true) { this.paintModel(); if (flush) this.rebase(); }
  private paintModel() {
    const c = this.x.model, l = this.layout, o = settings.overlay; this.wipe('model');
    const el = this.c.model; el.classList.toggle('over', this.comparing);
    el.style.opacity = String(this.modelAlpha());
    if (o === 'none' && !this.comparing) return;
    c.fillStyle = c.strokeStyle = o === 'beside' && !this.comparing ? INK[settings.paper] : MODEL[settings.paper];
    this.slots.forEach((s, i) => {
      const [x, y] = cellAt(l, i);
      if (o === 'beside') { c.fillStyle = INK[settings.paper]; drawGlyph(c, this.face, s.ch, x + l.cell, y, l.cell, false); c.strokeStyle = MODEL[settings.paper]; }
      if (this.comparing) drawGlyph(c, this.face, s.ch, x, y, l.cell, true);
      else if (o !== 'beside') drawGlyph(c, this.face, s.ch, x, y, l.cell, o === 'outline');
    });
  }
  /** While held: the model's outline on top of the ink. */
  compare(on: boolean) { if (this.comparing !== on) { this.comparing = on; this.drawModel(); } }

  drawInk() {
    const c = this.x.ink; this.wipe('ink'); c.fillStyle = c.strokeStyle = INK[settings.paper];
    this.slots.forEach((s, i) => { const [x, y] = cellAt(this.layout, i); for (const k of this.cells[s.key] ?? []) paintStroke(c, k, x, y, this.layout.cell); });
    this.rebase();
  }

  // The position is measured once per touch: asking the browser for every sample would force a layout each time.
  private local(e: PointerEvent): [number, number] { const r = this.rect; return [e.clientX - r.left, e.clientY - r.top]; }
  private allowed(e: PointerEvent) {
    if (e.pointerType !== 'touch') return true;
    return settings.fingers === 'always' || (settings.fingers === 'auto' && !settings.penSeen);
  }
  private isEraser = (e: PointerEvent) => this.erasing || (e.pointerType === 'pen' && (e.buttons & 34) !== 0) || (e.pointerType === 'mouse' && (e.buttons & 2) !== 0);
  private pressure(e: PointerEvent, speed: number) {
    // Mice and fingers report no useful pressure: slow = heavy, fast = light, like a resting brush.
    const p = e.pointerType === 'pen' ? e.pressure : 0.75 - Math.min(0.5, speed * 0.11);
    return Math.pow(Math.min(1, p), settings.feel);
  }

  private down = (e: PointerEvent) => {
    this.rect = this.root.getBoundingClientRect();
    if (e.pointerType === 'pen' && !settings.penSeen) { settings.penSeen = true; saveSettings(); }
    if (!this.allowed(e)) { this.onTouchIgnored(); return; }
    if (this.active) { if (e.pointerType === 'pen' && this.active.type === 'touch') this.abandon(); else return; }
    if (this.rub) return;
    e.preventDefault();
    const [x, y] = this.local(e);
    try { this.root.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (this.isEraser(e)) { this.rub = { id: e.pointerId, edit: { add: [], del: [] } }; this.erase(x, y); return; }
    const i = hitCell(this.layout, x, y); if (i < 0 || !this.slots[i]) return;
    const [ox, oy] = cellAt(this.layout, i), l = this.x.wet, s: Stroke = { w: settings.width, dry: settings.dry, p: [] };
    this.wipe('wet'); for (const c of [l, this.x.live, this.x.mix]) c.fillStyle = c.strokeStyle = INK[settings.paper];
    this.cursor.style.opacity = '0';
    this.active = { id: e.pointerId, type: e.pointerType, slot: i, s, b: new StrokePainter(l, s.w, s.dry, ox, oy, this.layout.cell), last: e.timeStamp, ox, oy, speed: 0, lx: 0, ly: 0, vx: 0, vy: 0, raw: false };
    if (i !== this.current) { this.current = i; this.drawPaper(); this.onSelect(i); }
    this.point(e); this.present();
  };
  private point(e: PointerEvent) {
    const a = this.active!, C = this.layout.cell, [px, py] = this.local(e);
    const x = (px - a.ox) / C, y = (py - a.oy) / C, dt = Math.max(0, e.timeStamp - a.last), first = !a.s.p.length;
    if (!first) a.speed += (Math.hypot(x - a.lx, y - a.ly) / Math.max(4, dt) * 1000 - a.speed) * 0.2;
    if (!first && dt > 0) { const k = Math.min(1, dt / 12); a.vx += ((x - a.lx) / dt - a.vx) * k; a.vy += ((y - a.ly) / dt - a.vy) * k; }
    a.last = e.timeStamp; a.lx = x; a.ly = y;
    this.feed(x, y, first && e.pointerType !== 'pen' ? 0.25 : this.pressure(e, a.speed), dt);
  }
  private feed(x: number, y: number, p: number, dt: number) {
    const a = this.active!, r = (v: number, k: number) => Math.round(v * k) / k, q = [r(x, 1e4), r(y, 1e4), r(p, 1e3), r(dt, 10)];
    if (a.s.p.length) this.mark(...a.b.settled);
    a.s.p.push(...q); this.mark(q[0], q[1]); a.b.add(q[0], q[1], q[2], q[3]); // draw the rounded values, so a redraw is identical
  }
  private static join(a: [number, number, number, number] | null, b: [number, number, number, number]): [number, number, number, number] {
    return a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b;
  }
  private box(x: number, y: number): [number, number, number, number] {
    const a = this.active!, C = this.layout.cell, m = a.s.w * C * 0.8 + 4, px = a.ox + x * C, py = a.oy + y * C; return [px - m, py - m, px + m, py + m];
  }
  private mark(x: number, y: number) { this.dirty = Sheet.join(this.dirty, this.box(x, y)); }
  /** Copies the changed area to the screen and draws a short tail to where the pen should be by the time it is shown. */
  private present = () => {
    cancelAnimationFrame(this.frame); this.frame = 0;
    const a = this.active; if (!a) return;
    const ahead = this.fast ? 6 : 14, far = 0.12, dx = a.vx * ahead, dy = a.vy * ahead, k = Math.min(1, far / (Math.hypot(dx, dy) || 1));
    const tx = a.lx + dx * k, ty = a.ly + dy * k;
    const tail = Sheet.join(Sheet.join(this.box(...a.b.settled), this.box(a.lx, a.ly)), this.box(tx, ty));
    let b = Sheet.join(this.dirty, tail); if (this.tailBox) b = Sheet.join(b, this.tailBox); this.dirty = null; this.tailBox = tail;
    const d = this.d, l = this.x.live, x = Math.max(0, Math.floor(b[0] * d)), y = Math.max(0, Math.floor(b[1] * d)), w = Math.min(this.wet.width, Math.ceil(b[2] * d)) - x, h = Math.min(this.wet.height, Math.ceil(b[3] * d)) - y;
    if (w <= 0 || h <= 0) return;
    if (this.fast) { // this canvas can reach the screen at any moment, so it must never hold a half-drawn step: mix off screen, copy once
      const m = this.x.mix; this.copy(m, this.base, x, y, w, h); this.copy(m, this.wet, x, y, w, h); a.b.tail(m, tx, ty); this.copy(l, this.mix, x, y, w, h);
    } else {
      l.setTransform(1, 0, 0, 1, 0, 0); l.clearRect(x, y, w, h); this.copy(l, this.wet, x, y, w, h); a.b.tail(l, tx, ty);
    }
  };
  private samples(e: PointerEvent) {
    const got = e.getCoalescedEvents?.() ?? []; for (const c of got.length ? got : [e]) this.point(c);
    if (this.fast) this.present(); else if (!this.frame) this.frame = requestAnimationFrame(this.present);
  }
  private raw = (e: PointerEvent) => { const a = this.active; if (a?.id === e.pointerId) { a.raw = true; this.samples(e); } };
  private move = (e: PointerEvent) => {
    if (this.active) { if (this.active.id === e.pointerId && !this.active.raw) this.samples(e); return; }
    if (!this.rub) this.rect = this.root.getBoundingClientRect();
    const [x, y] = this.local(e);
    if (e.pointerType !== 'touch') {
      const d = this.layout.cell * (this.isEraser(e) ? 0.12 : settings.width), t = this.cursor.style;
      t.opacity = '1'; t.width = t.height = `${d}px`; t.transform = `translate(${x - d / 2}px,${y - d / 2}px)`;
      this.cursor.classList.toggle('rub', this.isEraser(e));
    }
    const got = e.getCoalescedEvents?.() ?? [], list = got.length ? got : [e];
    if (this.rub?.id === e.pointerId) { for (const c of list) this.erase(...this.local(c)); return; }
  };
  private up = (e: PointerEvent) => {
    if (this.rub?.id === e.pointerId) { const d = this.rub.edit; this.rub = null; if (d.del.length) this.push(d, this.current); return; }
    const a = this.active; if (a?.id !== e.pointerId) return;
    if (a.type !== 'pen' && a.s.p.length > 8) { // lift a mouse or finger stroke to a point
      const p = a.s.p, n = p.length, dx = p[n - 4] - p[n - 8], dy = p[n - 3] - p[n - 7], p0 = p[n - 2];
      for (let i = 1; i <= 4; i++) this.feed(p[n - 4] + dx * 0.3 * i, p[n - 3] + dy * 0.3 * i, p0 * (1 - i / 4), 8);
    }
    this.active = null;
    const [k, c] = [this.slots[a.slot].key, this.x.ink]; (this.cells[k] ??= []).push(a.s);
    c.fillStyle = c.strokeStyle = INK[settings.paper]; paintStroke(c, a.s, a.ox, a.oy, this.layout.cell); this.settle();
    this.push({ add: [[k, a.s]], del: [] }, a.slot);
  };
  private cancel = (e: PointerEvent) => { if (this.active?.id === e.pointerId) this.abandon(); if (this.rub?.id === e.pointerId) this.up(e); };
  private abandon() { const was = this.active; this.active = null; if (was) this.settle(); }
  private settle() { cancelAnimationFrame(this.frame); this.frame = 0; this.dirty = this.tailBox = null; this.rebase(); }

  private erase(x: number, y: number) {
    const C = this.layout.cell; let hit = false;
    this.slots.forEach((s, i) => {
      const [ox, oy] = cellAt(this.layout, i), u = (x - ox) / C, v = (y - oy) / C; if (u < -1 || v < -1 || u > 2 || v > 2) return;
      const list = this.cells[s.key]; if (!list) return;
      const keep = list.filter((k) => { const h = hits(k, u, v, 0.05); if (h) this.rub!.edit.del.push([s.key, k]); return !h; });
      if (keep.length !== list.length) { hit = true; this.set(s.key, keep); }
    });
    if (hit) this.drawInk();
  }
  private set(key: string, list: Stroke[]) { if (list.length) this.cells[key] = list; else delete this.cells[key]; }
  private push(d: Edit, slot: number) { this.undoStack.push(d); this.redoStack = []; this.onWrite(slot); }
  clear() {
    const d: Edit = { add: [], del: this.slots.flatMap((s) => (this.cells[s.key] ?? []).map((k) => [s.key, k] as [string, Stroke])) };
    if (!d.del.length) return; this.slots.forEach((s) => delete this.cells[s.key]); this.drawInk(); this.push(d, this.current);
  }
  get canUndo() { return this.undoStack.length > 0; } get canRedo() { return this.redoStack.length > 0; }
  undo() { this.swap(this.undoStack, this.redoStack, false); } redo() { this.swap(this.redoStack, this.undoStack, true); }
  private swap(from: Edit[], to: Edit[], forward: boolean) {
    const d = from.pop(); if (!d || this.active) { if (d) from.push(d); return; }
    const [out, back] = forward ? [d.del, d.add] : [d.add, d.del];
    for (const [k, s] of out) this.set(k, (this.cells[k] ?? []).filter((x) => x !== s));
    for (const [k, s] of back) (this.cells[k] ??= []).push(s);
    to.push(d); this.drawInk(); this.onWrite(this.current);
  }
  select(i: number) { this.current = i; this.drawPaper(); }
}
