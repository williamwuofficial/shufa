import * as D from './data';
import type { FaceId, Text } from './types';
import { hanOf, isHan } from './types';
import { h } from './main';
import { settings } from './store';
import { taiwan } from './taiwan';
import { zhuyin } from './zhuyin';

/** Readings for these characters in the chosen standard. */
const local = (ch: string[], py: string[]) => (settings.region === 'tw' ? taiwan(ch, py) : py);
const localWord = (w: string, py: string) => { const p = py.split(' '), c = [...w]; return p.length === c.length ? local(c, p).join(' ') : py; };

/** A reading the way the user wants to see it. */
const say = (py: string) => (settings.reading === 'pinyin' ? py : settings.reading === 'zhuyin' ? zhuyin(py) : `${py} ${zhuyin(py)}`);

export interface View { text: Text; line: number; lineStart: number; index: number; ch: string; py: string; face: FaceId; pinyin: string[]; go: (i: number) => void }
let turn = 0;
export async function renderPanel(root: HTMLElement, v: View) {
  const me = ++turn, [raw, , en] = v.text.lines[v.line];
  const cs = hanOf(raw), here = local(cs, v.pinyin.slice(v.lineStart, v.lineStart + cs.length)), reading = (n: number) => here[n - v.lineStart] ?? '';
  let i = v.lineStart; const line = h('div', { class: 'line', lang: 'zh-Hant' });
  for (const c of raw) {
    if (!isHan(c)) { if (c.trim()) line.append(h('span', {}, c)); continue; }
    const n = i++; line.append(h('button', { 'aria-current': n === v.index && 'true', onclick: () => v.go(n) }, ...(settings.reading === 'both' ? [h('small', {}, reading(n))] : []), h('small', { class: settings.reading !== 'pinyin' && 'zy' }, settings.reading === 'pinyin' ? reading(n) : zhuyin(reading(n))), h('b', {}, c)));
  }
  const charBox = h('div'), words = h('div'), g = D.resolve(v.face, v.ch), name = D.faceInfo(v.face).zh;
  const ctx = [v.text.author && `${v.text.author} ${v.text.authorEn}`, v.text.era].filter(Boolean).join(', ');
  root.replaceChildren(line, ...(en ? [h('p', { class: 'trans' }, en)] : []), charBox, words,
    ...(v.text.note || ctx ? [h('h3', {}, 'About this text'), h('p', { class: 'ctx' }, [ctx && `${ctx}.`, v.text.note].filter(Boolean).join(' '))] : []));
  root.scrollTop = 0;
  const [info, sd, gl] = await Promise.all([D.lookup(v.ch, v.py).catch(() => null), D.strokeData(v.ch).catch(() => undefined), D.gloss(raw).catch(() => null)]);
  if (me !== turn) return;

  const pic = h('canvas', { width: 248, height: 248, role: 'img', 'aria-label': `${v.ch} in ${name}` }) as HTMLCanvasElement, c = pic.getContext('2d')!;
  c.fillStyle = '#1b1a17'; D.drawGlyph(c, v.face, v.ch, 0, 0, 248, false);
  const own = info?.readings[0], rest = info?.readings.slice(1) ?? [];
  const charName = /^[A-ZĀÁǍÀĒÉĚÈŌÓǑÒ]/;
  charBox.append(h('div', { class: 'char' }, pic, h('div', {}, h('div', { class: 'py' }, say(!own?.[0] || own[0] === v.py ? reading(v.index) : localWord(v.ch, own[0]))),
    h('ul', { class: 'defs' }, h('li', {}, own ? tidy(own[1]) : 'No dictionary entry.'), ...rest.filter((r) => !charName.test(r[0]) && !(own && !own[1].startsWith('simplified') && r[1].startsWith('simplified form'))).slice(0, 3).map((r) => h('li', { class: 'more' }, `${say(localWord(v.ch, r[0]))}: ${tidy(r[1])}`))))));
  if (g.note === 'variant') charBox.append(h('p', { class: 'warn' }, `This ${name} model uses the variant form ${g.ch}.`));
  if (g.note === 'fallback') charBox.append(h('p', { class: 'warn' }, `${v.ch} is not in the ${name} model set, so the overlay shows 楷書.`));
  if (g.note === 'missing') charBox.append(h('p', { class: 'warn' }, `There is no model for ${v.ch}.`));
  if (info && (info.origin || info.radical)) charBox.append(h('h3', {}, 'How it is built'), h('p', { class: 'ctx' }, [info.origin, info.radical && `Radical: ${info.radical}.`].filter(Boolean).join(' ')));
  if (sd) charBox.append(h('h3', {}, 'Stroke order'), strokes(sd.d, sd.ch === v.ch ? '' : `Shown for the form ${sd.ch}. `, v.face));
  if (gl?.length) {
    words.append(h('h3', {}, 'Word by word'), h('ul', { class: 'words' }, ...gl.map((w) => h('li', {}, h('b', { lang: 'zh-Hant' }, w.w), h('i', {}, say([...w.w].length === 1 ? here[cs.indexOf(w.w)] ?? localWord(w.w, w.py) : localWord(w.w, w.py))), tidy(w.en, 110)))));
    if (!v.text.id.startsWith('my-')) words.append(h('p', { class: 'ctx' }, 'Dictionary meanings are modern. In older texts, trust the translation above.'));
    else words.append(h('p', { class: 'ctx' }, 'Readings and meanings come from the dictionary automatically and can pick the wrong reading.'));
  }
}
function tidy(s: string, max = 170) {
  const parts = s.split('; ').filter((x) => !/^(CL:|classifier for |also pr\.|Taiwan pr\.|see )/.test(x)); let out = '';
  for (const p of parts.length ? parts : s.split('; ')) { if (out && out.length + p.length > max) break; out += (out ? '; ' : '') + p; }
  return settings.reading === 'pinyin' ? out : out.replace(/\[([^\]]+)\]/g, (_, p: string) => `[${say(p)}]`);
}

function strokes([paths, medians]: [string[], [number, number][][]], lead: string, face: FaceId) {
  const NS = 'http://www.w3.org/2000/svg', id = `c${turn}`, svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 1024 1024');
  svg.innerHTML = `<defs>${paths.map((p, i) => `<clipPath id="${id}-${i}"><path d="${p}"/></clipPath>`).join('')}</defs><g transform="translate(0 900) scale(1 -1)">${paths.map((p) => `<path d="${p}" fill="#ddd8ca"/>`).join('')}${medians.map((m, i) => `<path clip-path="url(#${id}-${i})" d="M${m.map((q) => q.join(' ')).join('L')}" fill="none" stroke="#1b1a17" stroke-width="180" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}</g>`;
  const ink = [...svg.querySelectorAll<SVGPathElement>('path[clip-path]')]; let run: Animation[] = [];
  const play = () => {
    run.forEach((a) => a.cancel()); let t = 0;
    run = ink.map((p) => { const L = p.getTotalLength() + 200, d = 180 + L * 0.7; p.style.strokeDasharray = `${L} ${L * 2}`; const a = p.animate([{ strokeDashoffset: L, stroke: '#b3291b' }, { strokeDashoffset: 0, stroke: '#b3291b', offset: 0.9 }, { strokeDashoffset: 0, stroke: '#1b1a17' }], { duration: d, delay: t, fill: 'backwards', easing: 'linear' }); t += d + 130; return a; });
  };
  const note = face === 'kai' || face === 'yan' ? '' : ' This is regular script; other styles join or reorder strokes.';
  return h('div', { class: 'order' }, svg as unknown as HTMLElement, h('div', {}, h('button', { onclick: play }, 'Play'), h('p', { class: 'ctx' }, `${lead}${paths.length} stroke${paths.length > 1 ? 's' : ''}, mainland standard order.${note}`)));
}
