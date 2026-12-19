import data from './taiwan.json';

const { chars, words } = data as unknown as { chars: Record<string, Record<string, string>>; words: Record<string, [string, string]> };
const recase = (was: string, now: string) => (was !== was.toLowerCase() ? now[0].toUpperCase() + now.slice(1) : now);
/** Mainland readings of a run of characters → the Taiwan standard, where the dictionary notes a difference. */
export function taiwan(ch: string[], py: string[]): string[] {
  const out = py.map((p, i) => { const t = chars[ch[i]]?.[p.toLowerCase()]; return t ? recase(p, t) : p; });
  for (let i = 0; i < ch.length; i++) for (let n = Math.min(8, ch.length - i); n > 1; n--) {
    const w = words[ch.slice(i, i + n).join('')]; // only when it is read as that word here
    if (w && w[0] === py.slice(i, i + n).join(' ').toLowerCase()) { w[1].split(' ').forEach((t, k) => { out[i + k] = recase(py[i + k], t); }); i += n - 1; break; }
  }
  return out;
}
