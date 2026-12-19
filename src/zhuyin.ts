const INITIAL: Record<string, string> = { zh: 'ㄓ', ch: 'ㄔ', sh: 'ㄕ', b: 'ㄅ', p: 'ㄆ', m: 'ㄇ', f: 'ㄈ', d: 'ㄉ', t: 'ㄊ', n: 'ㄋ', l: 'ㄌ', g: 'ㄍ', k: 'ㄎ', h: 'ㄏ', j: 'ㄐ', q: 'ㄑ', x: 'ㄒ', r: 'ㄖ', z: 'ㄗ', c: 'ㄘ', s: 'ㄙ' };
const FINAL: Record<string, string> = { a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', ê: 'ㄝ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ', ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ', ang: 'ㄤ', eng: 'ㄥ', er: 'ㄦ', ong: 'ㄨㄥ',
  i: 'ㄧ', ia: 'ㄧㄚ', io: 'ㄧㄛ', ie: 'ㄧㄝ', iai: 'ㄧㄞ', iao: 'ㄧㄠ', iu: 'ㄧㄡ', iou: 'ㄧㄡ', ian: 'ㄧㄢ', in: 'ㄧㄣ', iang: 'ㄧㄤ', ing: 'ㄧㄥ', iong: 'ㄩㄥ',
  u: 'ㄨ', ua: 'ㄨㄚ', uo: 'ㄨㄛ', uai: 'ㄨㄞ', ui: 'ㄨㄟ', uei: 'ㄨㄟ', uan: 'ㄨㄢ', un: 'ㄨㄣ', uen: 'ㄨㄣ', uang: 'ㄨㄤ', ueng: 'ㄨㄥ', ü: 'ㄩ', üe: 'ㄩㄝ', üan: 'ㄩㄢ', ün: 'ㄩㄣ' };
const MARK: Record<string, string> = { '\u0301': 'ˊ', '\u030c': 'ˇ', '\u0300': 'ˋ' };
/** One pinyin syllable with tone mark → zhuyin. Anything that is not pinyin comes back unchanged. */
function syllable(py: string): string {
  let tone = '˙'; // no mark in pinyin = neutral tone, written in front
  const s = py.toLowerCase().normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, (m) => { tone = MARK[m] ?? ''; return ''; }).normalize('NFC');
  const done = (z: string) => (tone === '˙' ? tone + z : z + tone);
  if (s === 'r') return 'ㄦ˙'; // the -r ending
  if (/^([zcs]h?|r)i$/.test(s)) return done(INITIAL[s.slice(0, -1)]);
  const m = s.match(/^([zcs]h|[bpmfdtnlgkhjqxrzcs])?(.+)$/); if (!m) return py;
  let f = m[2];
  if (!m[1]) f = f === 'yong' ? 'iong' : f.replace(/^yu/, 'ü').replace(/^yi/, 'i').replace(/^y/, 'i').replace(/^wu/, 'u').replace(/^w/, 'u');
  else if ('jqx'.includes(m[1])) f = f.replace(/^u/, 'ü');
  return FINAL[f] ? done((m[1] ? INITIAL[m[1]] : '') + FINAL[f]) : py;
}
export const zhuyin = (py: string) => py.split(' ').map(syllable).join(' ');
