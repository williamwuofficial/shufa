import type { Piece, Sheet, Text } from './types';

// Everything the user makes lives in IndexedDB on this device. Nothing is uploaded.
const STORES = ['sheets', 'pieces', 'texts'] as const;
type Name = (typeof STORES)[number];
type Row = { sheets: Sheet; pieces: Piece; texts: Text };
let db: Promise<IDBDatabase> | undefined;
const open = () => (db ??= new Promise((ok, no) => {
  const r = indexedDB.open('shufa', 1);
  r.onupgradeneeded = () => STORES.forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}));
async function run<T>(s: Name, mode: IDBTransactionMode, f: (o: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await open();
  return new Promise((ok, no) => { const t = d.transaction(s, mode), r = f(t.objectStore(s)); t.oncomplete = () => ok(r.result as T); t.onerror = t.onabort = () => no(t.error); });
}
export const get = <N extends Name>(s: N, id: string) => run<Row[N] | undefined>(s, 'readonly', (o) => o.get(id));
export const all = <N extends Name>(s: N) => run<Row[N][]>(s, 'readonly', (o) => o.getAll());
export const put = <N extends Name>(s: N, v: Row[N]) => run<void>(s, 'readwrite', (o) => o.put(v));
export const del = (s: Name, id: string) => run<void>(s, 'readwrite', (o) => o.delete(id));

export interface Settings {
  face: string; textId: string; rows: number; overlay: 'trace' | 'outline' | 'beside' | 'none'; strength: number;
  grid: 'mi' | 'tian' | 'jiu' | 'box' | 'none'; width: number; feel: number; dry: boolean; paper: 'rice' | 'red' | 'stele';
  fingers: 'auto' | 'never' | 'always'; penSeen: boolean; panel: boolean; hand: 'right' | 'left'; fastInk: boolean; awake: boolean; reading: 'pinyin' | 'zhuyin' | 'both'; region: 'cn' | 'tw'; seal: string;
  pos: Record<string, number>;
}
export const DEFAULTS: Settings = {
  face: 'kai', textId: 'yong', rows: 2, overlay: 'trace', strength: 0.45, grid: 'mi', width: 0.16, feel: 1, dry: true, paper: 'rice',
  fingers: 'auto', penSeen: false, panel: true, hand: 'right', fastInk: false, awake: true, reading: 'pinyin', region: 'cn', seal: '', pos: {},
};
const KEY = 'shufa.settings';
export const settings: Settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* unreadable: start from defaults */ }
let cleared = false;
export function saveSettings() { if (cleared) return; try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage blocked */ } }

/** Deletes all writing, pieces, own texts and settings. Nothing is saved after this until the page is loaded again. */
export async function clearAll() {
  await Promise.all(STORES.map((s) => run<void>(s, 'readwrite', (o) => o.clear())));
  cleared = true; localStorage.removeItem(KEY);
}

export async function backup() {
  const [sheets, pieces, texts] = await Promise.all([all('sheets'), all('pieces'), all('texts')]);
  return JSON.stringify({ app: 'shufa', version: 1, settings, sheets, pieces, texts });
}
/** Adds a backup to what is here. A sheet that exists in both keeps the newer one. */
export async function restore(json: string) {
  const b = JSON.parse(json);
  if (b?.app !== 'shufa' || ![b.sheets, b.pieces, b.texts].every(Array.isArray)) throw new Error('This is not a 書法 backup file.');
  const ok = (r: { id?: unknown }) => typeof r?.id === 'string';
  for (const s of (b.sheets as Sheet[]).filter(ok)) { const mine = await get('sheets', s.id); if (!mine || mine.updated < s.updated) await put('sheets', s); }
  for (const p of (b.pieces as Piece[]).filter(ok)) await put('pieces', p);
  for (const t of (b.texts as Text[]).filter(ok)) await put('texts', t);
}
