import type { FaceId, Text } from './types';
import { isHan } from './types';

const BASE = import.meta.env.BASE_URL;
/** Files in public/data and public/fonts are cached for good. When one changes, give it a new number in NEWER; DATA_V covers the rest. */
export const DATA_V = 1;
const NEWER: Record<string, number> = { 'data/library.json': 2 };
export const url = (p: string) => `${BASE}${p}?v=${NEWER[p] ?? DATA_V}`;
async function json<T>(p: string): Promise<T> { const r = await fetch(url(p)); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); }

export interface FaceInfo { id: FaceId; zh: string; en: string; about: string }
export const FACES: FaceInfo[] = [
  { id: 'kai', zh: '楷書', en: 'Regular', about: 'Every stroke separate and clear. The place to start.' },
  { id: 'yan', zh: '顏楷', en: 'Regular, Yan style', about: 'Broad and weighty, after Yan Zhenqing (Tang). Good for large characters.' },
  { id: 'xing', zh: '行書', en: 'Running', about: 'Strokes begin to link. The script of the Orchid Pavilion Preface.' },
  { id: 'cao', zh: '草書', en: 'Cursive', about: 'Simplified, fast forms. Learn the shape as a whole, not stroke by stroke.' },
  { id: 'ming', zh: '草韻', en: 'Cursive, Ming models', about: 'Master cursive forms collected in the Ming dictionary 草韻辨體, with woodblock texture.' },
  { id: 'li', zh: '隸書', en: 'Clerical', about: 'Wide and flat with flared endings. The everyday script of the Han dynasty.' },
  { id: 'zhuan', zh: '篆書', en: 'Seal', about: 'Even lines, rounded turns, tall shapes. The oldest style here, still used for seals.' },
];
export const faceInfo = (id: string) => FACES.find((f) => f.id === id) ?? FACES[0];

interface Metrics { cx: number; cy: number; size: number; count: number; bytes: number; cov: string }
let metrics: Record<string, Metrics> = {}, variants: Record<string, string> = {};
export let library: Text[] = [];
export const byteSize = (id: string) => metrics[id]?.bytes ?? 0;
export async function init() { [library, metrics, variants] = await Promise.all([json<Text[]>('data/library.json'), json<Record<string, Metrics>>('data/faces.json'), json<Record<string, string>>('data/variants.json')]); }

/** "4e00-5,3" → U+4E00–4E05, U+4E08 */
export function decodeCoverage(s: string): Set<number> {
  const out = new Set<number>(); let last = 0;
  for (const part of s.split(',')) { const [a, n] = part.split('-'), from = last + parseInt(a, 16); last = from + (n ? parseInt(n, 16) : 0); for (let i = from; i <= last; i++) out.add(i); }
  return out;
}
const cover: Record<string, Set<number>> = {};
const has = (f: string, c: string) => (cover[f] ??= decodeCoverage(metrics[f].cov)).has(c.codePointAt(0)!);

export interface Glyph { ch: string; face: FaceId; note: '' | 'variant' | 'fallback' | 'missing' }
/** What to draw for a character: itself, else a variant form in the same style, else regular script. */
export function resolve(face: FaceId, ch: string): Glyph {
  const alt = (f: string) => [...(variants[ch] ?? '')].find((v) => has(f, v));
  if (has(face, ch)) return { ch, face, note: '' };
  const v = alt(face); if (v) return { ch: v, face, note: 'variant' };
  if (has('kai', ch)) return { ch, face: 'kai', note: 'fallback' };
  const k = alt('kai'); return k ? { ch: k, face: 'kai', note: 'fallback' } : { ch, face: 'kai', note: 'missing' };
}

const loading: Record<string, Promise<void>> = {};
export const isLoaded = (f: string) => ready.has(f);
const ready = new Set<string>();
export function loadFace(f: string): Promise<void> {
  return (loading[f] ??= new FontFace(`sf-${f}`, `url(${url(`fonts/${f}.woff2`)})`).load().then((x) => { document.fonts.add(x); ready.add(f); }, (e) => { delete loading[f]; throw e; }));
}
/** Loads the style, plus regular script when the text needs it for missing characters. */
export async function loadFor(face: FaceId, chars: string[]) {
  const need = new Set(chars.map((c) => resolve(face, c).face)); need.add(face);
  await Promise.all([...need].map(loadFace));
}

export function drawGlyph(ctx: CanvasRenderingContext2D, face: FaceId, ch: string, x: number, y: number, cell: number, outline: boolean) {
  const g = resolve(face, ch), m = metrics[g.face], size = (cell * 0.82) / m.size;
  const px = x + cell / 2 - m.cx * size, py = y + cell / 2 + m.cy * size;
  ctx.font = `${size}px "sf-${g.face}"`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  if (!outline) { ctx.fillText(g.ch, px, py); return; }
  ctx.lineWidth = Math.max(2, cell * 0.011); ctx.lineJoin = 'round'; ctx.strokeText(g.ch, px, py);
  ctx.globalCompositeOperation = 'destination-out'; ctx.fillText(g.ch, px, py); ctx.globalCompositeOperation = 'source-over';
}

/* Dictionary */
/** [[pinyin, meaning][], short meaning, radical, decomposition, origin] */
type CharRow = [[string, string][], string, string, string, string];
let chars: Promise<Record<string, CharRow>> | undefined;
const loadChars = () => (chars ??= json<Record<string, CharRow>>('data/chars.json').catch((e) => { chars = undefined; throw e; }));
export interface CharInfo { readings: [string, string][]; radical: string; parts: string; origin: string }
export async function lookup(ch: string, reading?: string): Promise<CharInfo | undefined> {
  const cs = await loadChars(), r = cs[ch]; if (!r) return;
  const readings = r[0].filter((x) => x[1]).map((x) => [x[0], follow(cs, x[1])] as [string, string]);
  if (!readings.length && r[1]) readings.push([reading ?? '', r[1]]);
  // The reading used in this text goes first.
  if (reading) readings.sort((a, b) => +(b[0] === reading) - +(a[0] === reading));
  return { readings, radical: r[2], parts: r[3], origin: r[4] };
}
export async function firstReading(ch: string) { return (await loadChars())[ch]?.[0][0]?.[0] ?? ''; }

export interface Word { w: string; py: string; en: string }
interface Words { trad: Map<string, Word>; simp: Map<string, string> }
let words: Promise<Words> | undefined;
export const loadWords = () => (words ??= fetch(url('data/words.txt')).then((r) => { if (!r.ok) throw new Error('words'); return r.text(); }).then((t) => {
  const trad = new Map<string, Word>(), simp = new Map<string, string>();
  for (const l of t.split('\n')) {
    const [w, s, py, en] = l.split('\t'), old = trad.get(w);
    if (old) { if (/^[A-Z]/.test(old.py) && !/^[A-Z]/.test(py)) { old.py = py; old.en = `${en}; ${old.en}`; } else old.en += `; ${en}`; } else trad.set(w, { w, py, en });
    if (!simp.has(s)) simp.set(s, w);
  }
  return { trad, simp };
}).catch((e) => { words = undefined; throw e; }));

const VARIANT = /^(?:old |archaic )?variant of (.)(?:\[[^\]]*\])?$/u;
/** "variant of 床" alone says little, so add what 床 means. */
const follow = (cs: Record<string, CharRow>, d: string) => { const m = d.match(VARIANT), x = m && cs[m[1]]?.[0][0]?.[1]; return x && !VARIANT.test(x) ? `variant of ${m[1]}; ${x}` : d; };
const charGloss = (cs: Record<string, CharRow>, w: string) => { const r = cs[w]; return follow(cs, r?.[0][0]?.[1] || r?.[1] || ''); };
/** Longest-match split of a line into dictionary words; single characters fill the gaps. */
export function segment(line: string, known: (w: string) => boolean): string[] {
  const out: string[] = [];
  for (const run of line.split(/[^\p{Script=Han}]+/u)) {
    const c = [...run];
    for (let i = 0; i < c.length;) { let n = Math.min(8, c.length - i); while (n > 1 && !known(c.slice(i, i + n).join(''))) n--; out.push(c.slice(i, i + n).join('')); i += n; }
  }
  return out.filter(Boolean);
}
export async function gloss(line: string): Promise<Word[]> {
  const { trad } = await loadWords(), cs = await loadChars();
  return segment(line, (w) => trad.has(w)).map((w) => trad.get(w) ?? { w, py: cs[w]?.[0][0]?.[0] ?? '', en: charGloss(cs, w) });
}
export async function toTraditional(s: string) {
  const { simp } = await loadWords(), cs = await loadChars();
  return s.replace(/\p{Script=Han}+/gu, (run) => segment(run, (w) => simp.has(w)).map((w) => {
    if ([...w].length > 1) return simp.get(w)!;
    const m = cs[w]?.[0][0]?.[1].match(/^simplified form of (.);/u); return m ? m[1] : w;
  }).join(''));
}

type StrokeData = [string[], [number, number][][]];
const shards: Record<number, Promise<Record<string, StrokeData>>> = {};
export async function strokeData(ch: string): Promise<{ ch: string; d: StrokeData } | undefined> {
  const of = (c: string) => { const k = c.codePointAt(0)! % 128; return (shards[k] ??= json<Record<string, StrokeData>>(`data/strokes/${k}.json`).catch((e) => { delete shards[k]; throw e; })).then((s) => s[c]); };
  const own = await of(ch); if (own) return { ch, d: own };
  for (const v of variants[ch] ?? '') { const d = await of(v); if (d) return { ch: v, d }; }
}

/** Splits the user's own text into lines at line breaks and sentence marks, with automatic pinyin. */
export function splitLines(s: string): string[] {
  return s.split('\n').flatMap((l) => l.match(/[^。！？；!?;]+[。！？；!?;」』”]*/gu) ?? []).map((l) => l.trim()).filter((l) => [...l].some(isHan));
}
export const allFiles = () => ['data/library.json', 'data/faces.json', 'data/variants.json', 'data/chars.json', 'data/words.txt', ...FACES.map((f) => `fonts/${f.id}.woff2`), ...Array.from({ length: 128 }, (_, i) => `data/strokes/${i}.json`)];
