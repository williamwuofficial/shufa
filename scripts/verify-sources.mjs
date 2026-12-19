// Checks every line of data/library.txt that names a Wikisource page against that page.
// Usage: node scripts/verify-sources.mjs   (caches pages in .cache/sources)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
const CACHE = new URL('../.cache/sources/', import.meta.url);
mkdirSync(CACHE, { recursive: true });
// Orthographic variants that editions use interchangeably.
const VARIANTS = '岡崗 廻迴 藍籃 瀲澰 灩艷 與与 僊仙 舉擧 屬属 萬万 隨随 況况 陵凌 灩灧 難难 客客 慮虑 牀床 爲為 眾衆 說説 真眞 掛挂 煙烟 鐘鍾 采採 群羣 修脩 弦絃 閒間 間閒 迹跡 託托 俛俯 凋彫 稿稾 藁稾 淨净 并並 濛蒙 糸絲 游遊 鄰隣 氷冰 敘叙 敍叙 絜潔 沈沉 床牀 強强 內内 寔實 溫温 歎嘆 卻却 箋牋 宴讌 于於 後后 回迴 樽尊 荅答 厎砥 栖棲 唯惟 嶽岳 巖岩 猨猿 翫玩 鑑鑒 慼戚 早蚤 祇祗 飢饑 升陞 逎乃 迺乃 毀毁 飖颻 颻飖 笋筍 蘊藴 黃黄 教敎 絕絶 兩両 產産 凉涼 崑崐 薑姜 礙碍 舉擧 曈瞳 晝昼 抹抺 卽即 俠夾 裏裡 妝粧 辭辤 辨辯 亡逃 吳吴 歲嵗 陰隂 於扵 嶺岭 懷懐 靜静 將将 隨随 呂吕 隨隨 珍珎 果菓 邇迩 鳳鳯 蓋盖 克剋 競竸 映暎 操撡 彩綵 綿緜 敕勑 疏䟽 牆墻 牆𡓜 餐飡 糧粮 圓員 筍笋 蓑簑 不不 祗只 只祇 興興 顰嚬 亨享 烹亨 凋雕 咒呪 薩薩 覺覚 淵渊 曠旷 臥卧 皋睾 睾皐 尊罇 遙遥 髮髪 鬢鬓 鬚須 蘆芦 稅税 悅悦 盡尽 壹一 凌淩 恥耻 贊讚 沒没 戶户 錄録 虛虚 鄉鄕 污汙 缾瓶 槩概 青靑 鹹醎 黜絀 馮憑 遍徧 剋尅 癡痴'.split(' ');
const parent = {};
const find = (c) => { while (parent[c]) c = parent[c]; return c; };
for (const p of VARIANTS) { const [a, b] = [...p].map(find); if (a !== b) parent[a] = b; }
const norm = (s) => [...s].filter((c) => /\p{Script=Han}/u.test(c)).map(find).join('');
const fromHtml = (s) => s.replace(/<(style|script|sup)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '');
// {{參|樹|note}} is the text 樹 with an editor's note. Wiki markup → list of allowed-character sets; {{另|樹|竹}} means "樹, or 竹 in another edition".
function tokens(s) {
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '').replace(/\{\{\*\|[^{}]*\}\}/g, '')
    .replace(/\{\{參\|([^|{}]*)\|[^{}]*\}\}/g, '$1')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  const out = [];
  for (const m of s.matchAll(/\{\{另2?\|([^|{}]*)\|([^{}]*)\}\}|(\p{Script=Han})/gu)) {
    if (m[3]) out.push(new Set([find(m[3])]));
    else if ([...m[1]].length === 1) out.push(new Set([...norm(m[1] + m[2])]));
    else for (const c of norm(m[1])) out.push(new Set([c]));
  }
  return out;
}
const has = (tk, ph) => { const n = [...ph]; for (let i = 0; i + n.length <= tk.length; i++) if (n.every((c, j) => tk[i + j].has(c))) return true; return false; };
async function get(title, action) {
  const f = new URL(action + '-' + encodeURIComponent(title).replaceAll('%', '_') + '.txt', CACHE);
  if (existsSync(f)) return readFileSync(f, 'utf8');
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://zh.wikisource.org/w/index.php?action=${action}&title=` + encodeURIComponent(title), { headers: { 'user-agent': 'shufa-verify/1.0' }, signal: AbortSignal.timeout(20000) });
    if (r.status === 429) { await new Promise((k) => setTimeout(k, 1500 * (i + 1))); continue; }
    const t = r.ok ? await r.text() : '';
    if (t) writeFileSync(f, t);
    return t;
  }
  return '';
}
function nearest(hay, ph) {
  const h = [...hay], n = [...ph].length, want = new Set(ph); let best = 0, at = 0;
  for (let i = 0; i + n <= h.length; i++) { let k = 0; for (let j = 0; j < n; j++) if (want.has(h[i + j])) k++; if (k > best) { best = k; at = i; } }
  return best * 2 >= n ? h.slice(Math.max(0, at - 2), at + n + 3).join('') : '(nothing similar)';
}
const texts = [];
for (const l of readFileSync(new URL('../data/library.txt', import.meta.url), 'utf8').split('\n')) {
  if (!l.trim()) continue;
  if (l.startsWith('# ')) { const p = l.slice(2).split('|').map((x) => x.trim()); texts.push({ id: p[0], src: p[7], lines: [] }); }
  else texts.at(-1).lines.push(l.split(' | ')[0]);
}
// Well-known readings kept although the cited page prints another one. Each has a reason.
const ACCEPTED = { 兩岸猿聲啼不住: 'page prints 啼不盡 with 住 as the other reading; 住 is the version everyone learns',
  謂之聖人: 'page prints the simplified form 圣 here', 至樂性餘: 'page prints 余, the simplified form of 餘',
  明鏡亦非臺: 'page prints 台, the simplified form of 臺, here but 臺 in the verse it answers', 佛道無上誓願成: 'page prints 無上佛道誓願成; this is the order chanted everywhere',
  菩薩布施: 'page prints 佈施, a later form of 布施', 布施供養福無邊: 'as above', 於念念中: 'page prints 唸唸, a typing slip for 念念' };
let bad = 0, ok = 0;
const work = texts.filter((t) => t.src).map((t) => async () => {
  const pages = await Promise.all(t.src.split(',').flatMap((p) => [get(p, 'raw'), get(p, 'render')]));
  const raw = pages.filter((_, i) => i % 2 === 0).join('\n'), html = pages.filter((_, i) => i % 2).join('\n');
  if (!html) { console.log('NO PAGE', t.id, t.src); bad++; return; }
  const hay = norm(fromHtml(html)), tk = tokens(raw);
  for (const line of t.lines) for (const ph of line.split(/[，。；：！？「」、]/).filter(Boolean)) {
    if (hay.includes(norm(ph)) || has(tk, norm(ph)) || ACCEPTED[ph]) ok++; else { bad++; console.log('DIFF', t.id, ph, '| source:', nearest(hay, norm(ph))); }
  }
});
await Promise.all([0, 1, 2, 3].map(async () => { while (work.length) await work.shift()(); }));
console.log(`${ok} phrases verified, ${bad} problems`);
process.exitCode = bad ? 1 : 0;
