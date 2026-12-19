import { describe, expect, it } from 'vitest';
import library from '../public/data/library.json';
import faces from '../public/data/faces.json';
import chars from '../public/data/chars.json';
import { hits, spread } from '../src/brush';
import { decodeCoverage, segment, splitLines } from '../src/data';
import { cellAt, hitCell, layout, pieceRows } from '../src/layout';
import { hanOf } from '../src/types';
import { taiwan } from '../src/taiwan';
import { zhuyin } from '../src/zhuyin';

describe('library', () => {
  it('has one pinyin syllable per character and a translation for every line', () => {
    for (const t of library) for (const [zh, py, en] of t.lines as [string, string, string][]) { expect(py.split(' ').length, `${t.id} ${zh}`).toBe(hanOf(zh).length); expect(en, zh).toBeTruthy(); }
  });
  it('has unique ids', () => expect(new Set(library.map((t) => t.id)).size).toBe(library.length));
  it('contains the whole Thousand Character Classic', () => {
    const c = library.find((t) => t.id === 'qianziwen')!.lines.flatMap((l) => hanOf(l[0] as string)); expect(c.length).toBe(1000); expect(new Set(c).size).toBeGreaterThan(985);
  });
  it('contains the 260 characters of the Heart Sutra', () => expect(library.find((t) => t.id === 'xinjing')!.lines.flatMap((l) => hanOf(l[0] as string)).length).toBe(260));
});
describe('dictionary', () => {
  const c = chars as unknown as Record<string, [[string, string][], ...string[]]>;
  it('defines every library character', () => { for (const ch of new Set(library.flatMap((t) => t.lines.flatMap((l) => hanOf(l[0] as string))))) expect(c[ch]?.[0][0]?.[1], ch).toBeTruthy(); });
  it('puts the everyday meaning first', () => { expect(c['年'][0][0][1]).toMatch(/^year/); expect(c['和'][0].map((r) => r[0])).toContain('hé'); expect(c['行'][0].map((r) => r[0])).toEqual(expect.arrayContaining(['xíng', 'háng'])); });
});
describe('styles', () => {
  it('decodes coverage to the counted number of characters', () => { for (const [id, f] of Object.entries(faces)) expect(decodeCoverage(f.cov).size, id).toBe(f.count); });
  it('regular script covers the library except one rare surname', () => {
    const kai = decodeCoverage(faces.kai.cov), miss = new Set(library.flatMap((t) => t.lines.flatMap((l) => hanOf(l[0] as string))).filter((c) => !kai.has(c.codePointAt(0)!))); expect([...miss]).toEqual(['嵇']);
  });
});
describe('zhuyin', () => {
  it('converts the awkward syllables', () => {
    const t: Record<string, string> = { zhī: 'ㄓ', shì: 'ㄕˋ', rì: 'ㄖˋ', sì: 'ㄙˋ', yī: 'ㄧ', wǔ: 'ㄨˇ', yú: 'ㄩˊ', yuè: 'ㄩㄝˋ', yuán: 'ㄩㄢˊ', yún: 'ㄩㄣˊ', yǒng: 'ㄩㄥˇ', xiōng: 'ㄒㄩㄥ', yǒu: 'ㄧㄡˇ', jiǔ: 'ㄐㄧㄡˇ', yìng: 'ㄧㄥˋ', xuán: 'ㄒㄩㄢˊ', jūn: 'ㄐㄩㄣ', nǚ: 'ㄋㄩˇ', lüè: 'ㄌㄩㄝˋ', lǜ: 'ㄌㄩˋ', wēng: 'ㄨㄥ', wèi: 'ㄨㄟˋ', guī: 'ㄍㄨㄟ', hūn: 'ㄏㄨㄣ', zhuàng: 'ㄓㄨㄤˋ', dào: 'ㄉㄠˋ', bō: 'ㄅㄛ', ér: 'ㄦˊ', è: 'ㄜˋ', yě: 'ㄧㄝˇ', yán: 'ㄧㄢˊ', de: '˙ㄉㄜ', 'Lǎo zǐ': 'ㄌㄠˇ ㄗˇ', '–': '–' };
    for (const [p, z] of Object.entries(t)) expect(zhuyin(p), p).toBe(z);
  });
  it('converts every reading in the library', () => { for (const t of library) for (const l of t.lines) expect(zhuyin(l[1] as string), l[0]).toMatch(/^[ㄅ-ㄩˊˇˋ˙ ]+$/); });
  it('converts every dictionary reading except interjections (hng), unknowns (xx) and unit characters (兙 shíkè)', () => {
    const odd = new Set(Object.values(chars as unknown as Record<string, [[string, string][]]>).flatMap((c) => c[0].map((r) => r[0])).filter((p) => /[a-zü]/i.test(zhuyin(p)))); expect([...odd].filter((p) => !/..(kè|wǎ|mǐ)$/.test(p) && !/^(h?[mn]+g?|xx)$/i.test(p.normalize('NFD').replace(/\p{M}/gu, '')))).toEqual([]);
  });
});
describe('Taiwan readings', () => {
  const tw = (w: string, p: string) => taiwan([...w], p.split(' ')).join(' ');
  it('changes readings that differ', () => { expect(tw('休息', 'xiū xi')).toBe('xiū xi'); expect(tw('氣息', 'qì xī')).toBe('qì xí'); expect(tw('危', 'wēi')).toBe('wéi'); expect(tw('星期', 'xīng qī')).toBe('xīng qí'); expect(tw('垃圾', 'lā jī')).toBe('lè sè'); });
  it('leaves other readings of the same character alone', () => { expect(tw('千載', 'qiān zǎi')).toBe('qiān zǎi'); expect(tw('玩', 'wán')).toBe('wán'); expect(tw('和', 'hé')).toBe('hé'); expect(tw('長', 'cháng')).toBe('cháng'); expect(tw('曲水', 'qū shuǐ')).toBe('qū shuǐ'); expect(tw('強行者', 'qiáng xíng zhě')).toBe('qiáng xíng zhě'); });
});
describe('layout', () => {
  it('maps every cell centre back to its own number', () => {
    for (const beside of [false, true]) for (const rows of [1, 2, 3, 5, 6, 7]) { const l = layout(970, 760, rows, beside); for (let i = 0; i < l.per; i++) { const [x, y] = cellAt(l, i); expect(hitCell(l, x + l.cell / 2, y + l.cell / 2)).toBe(i); } }
  });
  it('writes the first column on the right', () => { const l = layout(970, 760, 2, false); expect(cellAt(l, 0)[0]).toBeGreaterThan(cellAt(l, 2)[0]); });
  it('gives even verses one column each', () => { expect(pieceRows(['牀前明月光', '疑是地上霜'], 10)).toBe(5); expect(pieceRows([], 4)).toBe(4); });
});
describe('brush and text', () => {
  it('gets wider with pressure', () => { expect(spread(0)).toBeLessThan(spread(0.5)); expect(spread(1)).toBeCloseTo(1); });
  it('erases only what it touches', () => { const s = { w: 0.1, dry: false, p: [0.1, 0.5, 0.5, 0, 0.9, 0.5, 0.5, 10] }; expect(hits(s, 0.5, 0.52, 0.03)).toBe(true); expect(hits(s, 0.5, 0.8, 0.03)).toBe(false); });
  it('splits words by longest match', () => expect(segment('明月幾時有？', (w) => ['明月', '幾時'].includes(w))).toEqual(['明月', '幾時', '有']));
  it('splits pasted text into lines', () => expect(splitLines('你好，世界。再見！\nabc\n好')).toEqual(['你好，世界。', '再見！', '好']));
});
