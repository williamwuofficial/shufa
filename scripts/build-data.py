"""Builds everything in public/data and public/fonts from data/ plus the downloaded originals.
Usage: python build-data.py <downloads dir> [data] [fonts]     needs fonttools, brotli, pypinyin, opencc-python-reimplemented
The outputs are committed, so this only has to run when the library or a font changes. Sources are listed in public/CREDITS.txt."""
import sys, json, re, gzip, os, glob, unicodedata
from concurrent.futures import ProcessPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DL = sys.argv[1]; WHAT = sys.argv[2:] or ['data', 'fonts', 'samples', 'taiwan']  # or face ids, e.g. "xing cao"
OUT = ROOT + '/public/data'; FONTS = ROOT + '/public/fonts'
os.makedirs(OUT, exist_ok=True); os.makedirs(FONTS, exist_ok=True); os.makedirs(OUT + '/strokes', exist_ok=True)
han = lambda c: '\u3400' <= c <= '\u9fff' or '\U00020000' <= c <= '\U0003ffff'
def dump(path, o): open(path, 'w').write(json.dumps(o, ensure_ascii=False, separators=(',', ':')))

def library():
    from pypinyin import pinyin, Style
    ov = []
    for l in open(ROOT + '/data/pinyin-overrides.txt'):
        w, p = l.strip().split(' ', 1); ov.append((w, p.split())); assert len(w) == len(p.split()), l
    used = set(); out = []
    for l in open(ROOT + '/data/library.txt'):
        l = l.rstrip('\n')
        if not l.strip(): continue
        if l.startswith('# '):
            f = [x.strip() for x in l[2:].split('|')]
            out.append(dict(id=f[0], cat=f[1], zh=f[2], en=f[3], author=f[4], authorEn=f[5], era=f[6], note=f[8] if len(f) > 8 else '', lines=[])); continue
        t, en = l.split(' | ', 1)
        h = ''.join(c for c in t if han(c)); p = []
        for run in re.split(r'[^\u3400-\u9fff]+', t):
            if run: p += [x[0] for x in pinyin(run, style=Style.TONE)]
        assert len(p) == len(h), t
        p = [{'zi': 'zǐ', 'bú': 'bù'}.get(x, x) for x in p]
        for w, r in ov:
            for m in re.finditer('(?=' + w + ')', h): p[m.start():m.start() + len(w)] = r; used.add(w)
        out[-1]['lines'].append([t, ' '.join(p), en])
    assert not [w for w, _ in ov if w not in used], [w for w, _ in ov if w not in used]
    return out

TONES = {'a': 'āáǎàa', 'e': 'ēéěèe', 'i': 'īíǐìi', 'o': 'ōóǒòo', 'u': 'ūúǔùu', 'ü': 'ǖǘǚǜü'}
def mark(s):
    def one(m):
        w, t = m.group(1).replace('u:', 'ü').replace('v', 'ü'), int(m.group(2)) - 1
        lo = w.lower()
        i = lo.find('a') if 'a' in lo else lo.find('e') if 'e' in lo else lo.find('ou') if 'ou' in lo else max((lo.rfind(v) for v in 'iouü'), default=-1)
        if i < 0: return w
        r = TONES[lo[i]][t]; return w[:i] + (r.upper() if w[i].isupper() else r) + w[i + 1:]
    return re.sub(r'([A-Za-zü:]+)([1-5])', one, s)

def data():
    lib = library(); dump(OUT + '/library.json', lib)
    chars, words, s2t = {}, [], {}
    for l in gzip.open(DL + '/cedict_1_0_ts_utf-8_mdbg.txt.gz', 'rt', encoding='utf8'):
        m = re.match(r'(\S+) (\S+) \[(.*?)\] /(.*)/\s*$', l)
        if not m or l[0] == '#': continue
        t, s, p, d = m.groups()
        d = re.sub(r'\[([^\]]+)\]', lambda x: '[' + mark(x.group(1)) + ']', d.replace('/', '; '))
        d = re.sub(r'(\S+?)\|(\S+?)(?=[\[\s,;)]|$)', r'\1', d)
        if not all(han(c) for c in t): continue
        for k in {t, s}:
            if len(k) == 1: chars.setdefault(k, [[], '', '', '', ''])[0].append([mark(p), d if k == t else f'simplified form of {t}; ' + d])
        if 1 < len(t) <= 8 and not (p[0].isupper() and re.match(r'see |abbr\. ', d)): words.append((t, s, mark(p), d))
        if t != s: s2t.setdefault(s, t)
    for l in open(DL + '/dictionary.txt'):
        o = json.loads(l); c = o['character']
        if not han(c): continue
        e = o.get('etymology') or {}
        x = chars.setdefault(c, [[], '', '', '', ''])
        if not x[0]: x[0] = [[p, o.get('definition', '')] for p in o['pinyin'][:1]]
        x[1] = o.get('definition', ''); x[2] = o['radical']; x[3] = '' if '？' in o['decomposition'] else o['decomposition']
        ty = e.get('type', '')
        if ty == 'pictophonetic' and e.get('semantic') and e.get('phonetic'): x[4] = f"{e['semantic']} gives the meaning{' (' + e['hint'] + ')' if e.get('hint') else ''}; {e['phonetic']} gives the sound."
        elif e.get('hint'): x[4] = ('Pictograph: ' if ty == 'pictographic' else 'Idea: ') + e['hint'] + '.'
    for c, py, d in [('磻', 'pán', '(name) Panxi 磻溪, the stream where Lü Shang fished'), ('俶', 'chù', 'to begin (classical)'), ('凊', 'qìng', 'cool; to cool (classical)'), ('罣', 'guà', 'hindrance; to be caught on; variant of 掛'), ('寔', 'shí', 'truly; this (classical); variant of 實'), ('曈', 'tóng', 'glow of the rising sun'), ('絃', 'xián', 'string of a musical instrument; variant of 弦')]:
        x = chars.setdefault(c, [[], '', '', '', ''])
        if not any(r[1] for r in x[0]): x[0] = [[py, d]]
    for x in chars.values(): x[0].sort(key=lambda r: 4 * r[0][:1].isupper() + 2 * r[1].startswith('simplified form of') + bool(re.match(r'(old |archaic |erhua )?variant of|see |used in ', r[1])))  # ordinary meanings first, names last
    dump(OUT + '/chars.json', chars)
    open(OUT + '/words.txt', 'w').write('\n'.join('\t'.join(w) for w in words))
    shards = {}
    for l in open(DL + '/graphics.txt'):
        o = json.loads(l)
        if han(o['character']): shards.setdefault(ord(o['character']) % 128, {})[o['character']] = [o['strokes'], o['medians']]
    for k, v in shards.items(): dump(f'{OUT}/strokes/{k}.json', v)
    cm = common(); dump(OUT + '/variants.json', {k: ''.join(dict.fromkeys(x for x in w if len(x) == 1)) for k, w in variants().items() if k in cm and w})
    need = {c for t in lib for l in t['lines'] for c in l[0] if han(c)}
    print('library', len(lib), 'texts', sum(len(t['lines']) for t in lib), 'lines', len(need), 'distinct chars; no definition:', ''.join(c for c in need if c not in chars), '| no strokes:', ''.join(sorted(c for c in need if c not in {k for v in shards.values() for k in v})))

def taiwan():
    # Readings that differ in Taiwan, from the dictionary's own "Taiwan pr." notes. A note in brackets covers one meaning only, so it is left out.
    cs = json.load(open(OUT + '/chars.json')); note = re.compile(r'Taiwan pr\. \[([^\]]+)\]')
    sylls = {p.lower() for r in cs.values() for p, _ in r[0]} | {'shóu', 'dun', 'gu', 'tou', 'liang', 'liu', 'lu', 'bu', 'hang', 'lā'}
    SKIP = set('載玩')  # the note covers one meaning only: 千載 stays zǎi, to play stays wán
    ch = {}
    for c, r in cs.items():
        for p, d in r[0]:
            # 曲 is also the simplified form of 麴: a note there says nothing about 曲 itself
            if d.startswith('simplified form of') and any(not e.startswith('simplified form of') for _, e in r[0]): continue
            for seg in d.split('; '):
                m = note.fullmatch(seg)
                if m and p == p.lower() and c not in SKIP and ' ' not in m[1]: ch.setdefault(c, {})[p] = m[1].lower()
    def splits(s, n):
        if not n: return [] if s else [[]]
        return [[s[:k]] + r for k in range(1, min(6, len(s)) + 1) if s[:k] in sylls for r in splits(s[k:], n - 1)]
    bare = lambda x: ''.join(c for c in unicodedata.normalize('NFD', x) if not unicodedata.combining(c))
    def split(s, like):  # the cut closest to the mainland syllables: è rán, not èr án
        return max(splits(s, len(like)), key=lambda r: sum(bare(a) == bare(b) for a, b in zip(r, like)), default=None)
    words = {}
    for l in open(OUT + '/words.txt'):
        t, s, p, d = l.rstrip('\n').split('\t')
        for seg in d.split('; '):
            m = note.fullmatch(seg)
            if m and t != '強行':  # 強行者有志 is qiáng
                r = split(re.sub(r"[ ']", '', m[1].lower()), p.split(' ')) if len(p.split(' ')) == len(t) else None
                if r: words[t] = [p.lower(), ' '.join(r)]
                else: print('no split', t, m[1])
    dump(ROOT + '/src/taiwan.json', dict(chars=ch, words=words)); print('taiwan', len(ch), 'chars', len(words), 'words')

# id, source file, how: copy = original file untouched, full = repackaged, alias = missing traditional forms borrow the variant glyph
FACES = [
    ('kai', 'f/bakudai-m.woff2', 'copy'), ('yan', 'wang/wt064.ttf', 'full'),
    ('xing', 'km/fonts-kouzan-mouhitsu-20170411/kouzan-mouhitsu-gyosho.ttf', 'alias'),
    ('cao', 'km/fonts-kouzan-mouhitsu-20170411/KouzanBrushFontSousyo.ttf', 'alias'),
    ('ming', 'grass/Rhyme-Grass-G.ttf', 'subset'), ('li', 'reisho/aoyagireisyosimo_ttf_2_01.ttf', 'alias'), ('zhuan', 'seal/chongxi_seal.otf', 'full')]
def common():
    s = {c for t in library() for l in t['lines'] for c in l[0] if han(c)}
    for hi in range(0xA4, 0xC7):
        for lo in [*range(0x40, 0x7F), *range(0xA1, 0xFF)]:
            try: s.add(bytes([hi, lo]).decode('big5'))
            except UnicodeDecodeError: pass
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            try: s.add(bytes([hi, lo]).decode('gb2312'))
            except UnicodeDecodeError: pass
    return {c for c in s if len(c) == 1 and han(c)}
def variants():
    import opencc, re as _re
    d = os.path.dirname(opencc.__file__) + '/dictionary/'; v = {}
    for f in ('JPVariants', 'TWVariants', 'HKVariants'):
        for l in open(f'{d}{f}.txt'):
            a, b = l.rstrip('\n').split('\t'); g = [a, *b.split()]
            for x in g: v.setdefault(x, []).extend(y for y in g if y != x)
    src = open(ROOT + '/scripts/verify-sources.mjs').read()
    for p in _re.search(r"VARIANTS = '([^']*)'", src).group(1).split():
        a, b = p; v.setdefault(a, []).append(b); v.setdefault(b, []).append(a)
    for a, b in '俱倶 娛娯 喻喩 囊嚢 顛顚 牋箋'.split(): v.setdefault(a, []).append(b); v.setdefault(b, []).append(a)
    # Pairs that match when comparing editions but are different characters to write.
    for a, b in '俠夾 沪濾 絀黜 灩艷 亡逃 烹享 烹亨 亨享 祗只 衹只 早蚤 后後 于於 克剋 清凊 實寔 掛罣 弁辨 弁辯 弁瓣 弁辦 芸藝 欠缺 余餘 予豫'.split():
        for x, y in ((a, b), (b, a)):
            if y in v.get(x, []): v[x] = [z for z in v[x] if z != y]
    return v
def face(a):
    fid, src, how = a
    from fontTools.ttLib import TTFont
    from fontTools.pens.boundsPen import BoundsPen
    from fontTools import subset
    f = TTFont(f'{DL}/{src}'); out = f'{FONTS}/{fid}.woff2'; aliased = ''
    if how == 'subset':
        o = subset.Options(); o.hinting = False; o.layout_features = []; o.name_IDs = [0, 13, 14]; o.notdef_outline = True
        s = subset.Subsetter(o); s.populate(text=''.join(common())); s.subset(f)
        n = f['name']  # OFL reserved font name: a modified version must be renamed
        for i, t in ((1, 'Shufa Ming Cursive'), (2, 'Regular'), (4, 'Shufa Ming Cursive'), (6, 'ShufaMingCursive')): n.setName(t, i, 3, 1, 0x409)
    cm = f.getBestCmap(); gs = f.getGlyphSet(); upm = f['head'].unitsPerEm
    def box(c):
        g = cm.get(ord(c))
        if g is None: return None
        p = BoundsPen(gs); gs[g].draw(p); return p.bounds and (*p.bounds, gs[g].width)
    if how == 'alias':
        v = variants(); add = {}
        for c in common():
            if box(c) is None:
                for x in v.get(c, []):
                    if box(x): add[ord(c)] = cm[ord(x)]; aliased += c; break
        for t in f['cmap'].tables:
            if t.isUnicode() and t.format in (4, 12): t.cmap.update({k: g for k, g in add.items() if k < 0x10000 or t.format == 12})
        cm = f.getBestCmap()
    have = sorted(k for k in cm if han(chr(k)) and box(chr(k)))
    if how == 'copy': open(out, 'wb').write(open(f'{DL}/{src}', 'rb').read())
    else: f.flavor = 'woff2'; f.save(out)
    need = [c for c in sorted({c for t in library() for l in t['lines'] for c in l[0] if han(c)})]
    b = [x for x in map(box, need) if x]; med = lambda l: sorted(l)[len(l) // 2]
    size = [max(x[2] - x[0], x[3] - x[1]) / upm for x in b]
    rng, s, p = [], None, None
    for k in have:
        if p is not None and k == p + 1: p = k; continue
        if s is not None: rng.append((s, p))
        s = p = k
    rng.append((s, p)); cov, last = [], 0
    for a0, b0 in rng: cov.append(f'{a0 - last:x}' + (f'-{b0 - a0:x}' if b0 > a0 else '')); last = b0
    return fid, dict(cx=round(med([(x[0] + x[2]) / 2 / upm for x in b]), 4), cy=round(med([(x[1] + x[3]) / 2 / upm for x in b]), 4), size=round(sorted(size)[int(len(size) * .9)], 4), count=len(have), bytes=os.path.getsize(out), cov=','.join(cov)), ''.join(c for c in need if c not in {chr(k) for k in have}), len(aliased)
def samples():
    # 永 in every style, as small outlines for the style picker (so it needs no font download).
    from fontTools.ttLib import TTFont
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    m = json.load(open(OUT + '/faces.json')); o = {}
    for fid, src, how in FACES:
        f = TTFont(f'{DL}/{src}'); gs = f.getGlyphSet(); k = 100 * .86 / m[fid]['size'] / f['head'].unitsPerEm; u = f['head'].unitsPerEm
        pen = SVGPathPen(gs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')); gs[f.getBestCmap()[ord('永')]].draw(TransformPen(pen, (k, 0, 0, -k, 50 - m[fid]['cx'] * u * k, 50 + m[fid]['cy'] * u * k))); o[fid] = pen.getCommands()
    dump(ROOT + '/src/samples.json', o)
if __name__ == '__main__':
    with ProcessPoolExecutor(6) as ex:
        fs = [ex.submit(face, a) for a in FACES if 'fonts' in WHAT or a[0] in WHAT]
        if 'data' in WHAT: data()
        if 'taiwan' in WHAT: taiwan()
        if 'samples' in WHAT: samples()
        m = json.load(open(OUT + '/faces.json')) if os.path.exists(OUT + '/faces.json') else {}
        for r in fs:
            fid, d, miss, al = r.result(); m[fid] = d; print(fid, {k: v for k, v in d.items() if k != 'cov'}, 'library chars missing:', miss, 'aliased', al)
        if m: dump(OUT + '/faces.json', m)
