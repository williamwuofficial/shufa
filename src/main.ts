import './style.css';
import samples from './samples.json';
import * as D from './data';
import { pieceRows } from './layout';
import { renderPanel } from './panel';
import { renderPiece } from './piece';
import { Sheet, type Slot } from './sheet';
import * as S from './store';
import { settings, saveSettings } from './store';
import { hanOf, isHan, type Cells, type FaceId, type Piece, type Text } from './types';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Attrs = Record<string, unknown>;
export function h(tag: string, a: Attrs = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (v !== undefined && v !== false && v !== null) e.setAttribute(k, String(v));
  }
  for (const k of kids) if (k) e.append(k);
  return e;
}
const faceSvg = (id: string) => { const s = h('span'); s.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${(samples as Record<string, string>)[id]}"/></svg>`; return s.firstChild!; };
let toastT = 0;
function toast(m: string) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.remove('on'), 2600); }

/* ---------- state ---------- */
let custom: Text[] = [];
let text!: Text, chars: string[] = [], lineOf: number[] = [], pinyin: string[] = [];
let cells: Cells = {}, sheetId = '', drill = false, first = 0, loadNo = 0;
const face = () => settings.face as FaceId;
const sheet = new Sheet($('sheet'));
const findText = (id: string) => D.library.find((t) => t.id === id) ?? custom.find((t) => t.id === id);
const titleOf = (t: Text) => t.zh || t.en;

/* ---------- saving ---------- */
let dirty = 0, saving = Promise.resolve();
function flush(): Promise<void> {
  if (!dirty) return saving;
  clearTimeout(dirty); dirty = 0;
  const row = { id: sheetId, textId: text.id, face: face(), cells, updated: Date.now() };
  return (saving = saving.then(() => (Object.keys(row.cells).length ? S.put('sheets', row) : S.del('sheets', row.id))).catch((e) => { console.error(e); toast('Could not save your writing on this device.'); }));
}
function touched() { clearTimeout(dirty); dirty = window.setTimeout(flush, 500); }
document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); else void stayAwake(); });
addEventListener('pagehide', () => void flush());

/* ---------- opening a text ---------- */
async function openText(id: string, f: FaceId = face()) {
  await flush();
  const no = ++loadNo, t = findText(id) ?? D.library[0];
  const list = t.lines.flatMap((l) => hanOf(l[0]));
  const wait = $('wait'), timer = window.setTimeout(() => { wait.textContent = `Loading ${D.faceInfo(f).zh} (${(D.byteSize(f) / 1e6).toFixed(0)} MB, first time only)…`; wait.hidden = false; }, 150);
  let saved;
  try {
    [saved] = await Promise.all([S.get('sheets', `${t.id}|${f}`).catch(() => undefined), D.loadFor(f, list)]);
  } catch (e) {
    console.error(e); if (no === loadNo) toast('This style is not on the device yet. Connect to the internet once to download it.'); return;
  } finally { clearTimeout(timer); if (no === loadNo) wait.hidden = true; }
  if (no !== loadNo) return;
  text = t; chars = list; lineOf = t.lines.flatMap((l, i) => hanOf(l[0]).map(() => i)); pinyin = t.lines.flatMap((l) => l[1].split(' ').filter(Boolean));
  cells = saved?.cells ?? {}; sheetId = `${t.id}|${f}`;
  settings.textId = t.id; settings.face = f; saveSettings();
  first = Math.min(settings.pos[t.id] ?? 0, Math.max(0, chars.length - 1)); sheet.current = 0;
  const info = D.faceInfo(f);
  $('t-zh').textContent = titleOf(t); $('t-en').textContent = t.zh ? t.en : ''; $('f-zh').textContent = info.zh; $('f-en').textContent = info.en;
  $('face-path').setAttribute('d', (samples as Record<string, string>)[f]);
  draw(first); keepForOffline();
}

/** Shows the page that contains character `at` and marks it. */
function draw(at: number, keepUndo = false) {
  const l = sheet.measure(drill ? Infinity : chars.length); let slots: Slot[];
  if (drill) {
    first = at; slots = Array.from({ length: l.per }, (_, i) => ({ key: i ? `${at}.${i}` : `${at}`, ch: chars[at], index: at })); sheet.current = Math.min(sheet.current, l.per - 1);
  } else {
    first = Math.floor(at / l.per) * l.per; slots = chars.slice(first, first + l.per).map((ch, i) => ({ key: `${first + i}`, ch, index: first + i })); sheet.current = at - first;
  }
  settings.pos[text.id] = at; saveSettings();
  sheet.show(slots, cells, face(), keepUndo); refresh(); panel();
}
const at = () => sheet.slots[sheet.current]?.index ?? 0;
function refresh() {
  const n = chars.length, per = sheet.layout.per, last = drill ? first + 1 >= n : first + per >= n;
  $('where').textContent = drill ? `Character ${first + 1} of ${n}` : n > per ? `Characters ${first + 1}–${Math.min(n, first + per)} of ${n}` : `${n} character${n > 1 ? 's' : ''}`;
  $<HTMLButtonElement>('prev').disabled = first <= 0; $<HTMLButtonElement>('next').disabled = last;
  $<HTMLButtonElement>('undo').disabled = !sheet.canUndo; $<HTMLButtonElement>('redo').disabled = !sheet.canRedo;
  $('rub').setAttribute('aria-pressed', String(sheet.erasing)); $('drill').setAttribute('aria-pressed', String(drill));
  for (const b of $('overlay').children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.v === settings.overlay));
  for (const b of $('rows').children) b.setAttribute('aria-checked', String(+(b as HTMLElement).dataset.v! === settings.rows));
  $('strength-row').hidden = settings.overlay === 'none' || settings.overlay === 'beside';
  $('main').classList.toggle('no-panel', !settings.panel); $('main').classList.toggle('flip', settings.hand === 'left'); $('toggle-panel').setAttribute('aria-pressed', String(settings.panel));
}
let panelT = 0, panelKey = '';
function panel(soon = false) {
  clearTimeout(panelT);
  // Wait until the hand rests, so looking things up never competes with the ink.
  panelT = window.setTimeout(() => {
    if (!settings.panel) return;
    const i = at(), key = `${sheetId}|${i}|${settings.reading}|${settings.region}`; if (key === panelKey) return; panelKey = key;
    void renderPanel($('panel'), { text, line: lineOf[i], lineStart: lineOf.indexOf(lineOf[i]), index: i, ch: chars[i], py: pinyin[i], face: face(), pinyin, go: (n) => draw(n) });
  }, soon ? 350 : 0);
}
sheet.onSelect = () => { settings.pos[text.id] = at(); panel(true); };
sheet.onWrite = () => { touched(); refresh(); };
let told = false;
sheet.onTouchIgnored = () => { if (!told) { told = true; toast('Pen mode: touches on the paper are ignored. Change this in Settings.'); } };

/* ---------- toolbar ---------- */
const on = (id: string, f: (e: Event) => void, ev = 'click') => $(id).addEventListener(ev, f);
on('undo', () => sheet.undo()); on('redo', () => sheet.redo());
on('rub', () => { sheet.erasing = !sheet.erasing; refresh(); });
on('clear', () => { sheet.clear(); toast('Page cleared. Undo brings it back.'); });
on('prev', () => { void flush(); draw(Math.max(0, drill ? first - 1 : first - sheet.layout.per)); });
on('next', () => { void flush(); draw(Math.min(chars.length - 1, drill ? first + 1 : first + sheet.layout.per)); });
on('drill', () => { const i = at(); drill = !drill; sheet.current = 0; draw(i); });
on('toggle-panel', () => { settings.panel = !settings.panel; saveSettings(); refresh(); panelKey = ''; });
for (const b of $('overlay').children) b.addEventListener('click', () => { const i = at(); settings.overlay = (b as HTMLElement).dataset.v as typeof settings.overlay; draw(i, true); });
for (const n of [1, 2, 3, 4, 5, 6, 7]) $('rows').append(h('button', { role: 'radio', 'data-v': n, onclick: () => { const i = at(); settings.rows = n; draw(i, true); } }, String(n)));
const strength = $<HTMLInputElement>('strength'), width = $<HTMLInputElement>('width');
strength.value = String(settings.strength); width.value = String(settings.width);
strength.addEventListener('input', () => { settings.strength = +strength.value; sheet.drawModel(); saveSettings(); });
width.addEventListener('input', () => { settings.width = +width.value; saveSettings(); });
const cmp = $('compare');
cmp.addEventListener('pointerdown', (e) => { cmp.setPointerCapture(e.pointerId); sheet.compare(true); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) cmp.addEventListener(ev, () => sheet.compare(false));
cmp.addEventListener('contextmenu', (e) => e.preventDefault());
cmp.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') sheet.compare(true); }); cmp.addEventListener('keyup', () => sheet.compare(false));
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).closest?.('input,textarea,dialog')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) sheet.redo(); else sheet.undo(); }
});
let sizeT = 0; new ResizeObserver(() => { clearTimeout(sizeT); sizeT = window.setTimeout(() => { if (text) draw(at(), true); }, 60); }).observe($('sheet'));

/* ---------- dialogs ---------- */
const dlg = $<HTMLDialogElement>('dlg'), body = $('dlg-body');
function dialog(title: string, ...kids: (Node | false)[]) {
  body.replaceChildren(h('div', { class: 'head' }, h('h2', {}, title), h('button', { onclick: () => dlg.close() }, 'Close')), ...kids.filter((k): k is Node => !!k));
  if (!dlg.open) dlg.showModal(); body.scrollTop = 0;
}
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

const CATS: [string, string][] = [['basics', 'First strokes'], ['phrases', 'Blessings and mottos'], ['poems', 'Poems'], ['calligraphy', 'Copybook classics 碑帖名篇'], ['daoist', 'Daoist scriptures 道經'], ['buddhist', 'Buddhist scriptures 佛經'], ['classics', 'Philosophy and primers'], ['prose', 'Prose']];
async function libraryDialog(filter = '') {
  const done = new Map<string, number>();
  for (const s of await S.all('sheets').catch(() => [])) if (s.face === face()) done.set(s.textId, Object.keys(s.cells).filter((k) => !k.includes('.')).length);
  const card = (t: Text) => {
    const n = t.lines.reduce((a, l) => a + hanOf(l[0]).length, 0), d = done.get(t.id) ?? 0;
    return h('button', { class: t.id === text.id && 'here', onclick: () => { dlg.close(); drill = false; void openText(t.id); } },
      h('b', { lang: 'zh-Hant' }, t.zh || t.en), t.zh && h('span', {}, t.en), h('small', {}, [t.author && `${t.authorEn}, ${t.era}`, `${n} character${n === 1 ? '' : 's'}`].filter(Boolean).join(' · ')), d > 0 && h('small', { class: 'done' }, `${d} of ${n} written in ${D.faceInfo(face()).zh}`));
  };
  const list = h('div');
  const fill = (q: string) => {
    const s = q.trim().toLowerCase(), ok = (t: Text) => !s || [t.zh, t.en, t.author, t.authorEn, ...t.lines.map((l) => l[0])].join(' ').toLowerCase().includes(s);
    const mine = custom.filter(ok), groups = CATS.map(([k, name]) => [name, D.library.filter((t) => t.cat === k && ok(t))] as const).filter(([, l]) => l.length);
    list.replaceChildren(...(mine.length ? [h('h3', {}, 'My texts'), h('div', { class: 'grid' }, ...mine.map(card))] : []), ...groups.flatMap(([n, l]) => [h('h3', {}, n), h('div', { class: 'grid' }, ...l.map(card))]),
      ...(!mine.length && !groups.length ? [h('p', {}, 'Nothing matches. Use “Write my own text” to practise any text you like.')] : []));
  };
  const box = h('input', { type: 'text', placeholder: 'Search title, author or a phrase', value: filter, 'aria-label': 'Search', oninput: (e: Event) => fill((e.target as HTMLInputElement).value) });
  dialog('Choose a text', h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => ownDialog() }, 'Write my own text'), custom.some((t) => t.id === text.id) && h('button', { onclick: () => ownDialog(text) }, 'Edit current text')), box, list);
  fill(filter);
}

function ownDialog(edit?: Text) {
  const name = h('input', { type: 'text', placeholder: 'Name (optional)', 'aria-label': 'Name' }) as HTMLInputElement, area = h('textarea', { placeholder: '在此輸入中文', 'aria-label': 'Chinese text', lang: 'zh-Hant' }) as HTMLTextAreaElement;
  if (edit) { name.value = edit.zh; area.value = edit.lines.map((l) => l[0]).join('\n'); }
  const convert = h('button', { onclick: async () => { try { area.value = await D.toTraditional(area.value); } catch { toast('The dictionary is not on the device yet.'); } } }, 'Convert to Traditional');
  const save = h('button', { class: 'main', onclick: async () => {
    const lines = D.splitLines(area.value); if (!lines.length) { toast('Add some Chinese characters first.'); return; }
    const py = async (l: string) => { const out: string[] = []; for (const w of await D.gloss(l)) { const p = w.py.split(' '), n = [...w.w]; out.push(...(p.length === n.length ? p : await Promise.all(n.map(D.firstReading)))); } return out.map((x) => x || '–').join(' '); };
    try {
      const t: Text = { id: edit?.id ?? `my-${Date.now().toString(36)}`, cat: 'mine', zh: name.value.trim() || hanOf(lines[0]).slice(0, 8).join(''), en: 'My text', author: '', authorEn: '', era: '', note: '', lines: await Promise.all(lines.map(async (l) => [l, await py(l), ''] as [string, string, string])) };
      // Saved ink is tied to character positions, so a changed text starts with a clean sheet.
      if (edit && hanOf(edit.lines.map((l) => l[0]).join('')).join('') !== hanOf(lines.join('')).join('')) {
        const old = (await S.all('sheets')).filter((s) => s.textId === edit.id);
        if (old.length && !confirm('Changing the characters clears what you have written for this text. Pieces in My work are kept. Continue?')) return;
        await flush(); for (const s of old) await S.del('sheets', s.id);
      }
      await S.put('texts', t); custom = await S.all('texts'); dlg.close(); drill = false; void openText(t.id);
    } catch (e) { console.error(e); toast('Could not save this text.'); }
  } }, 'Save and practise');
  const remove = edit && h('button', { class: 'danger', onclick: async () => {
    if (!confirm(`Delete “${edit.zh}” and the practice sheets for it? This cannot be undone.`)) return;
    await flush(); for (const s of await S.all('sheets')) if (s.textId === edit.id) await S.del('sheets', s.id);
    await S.del('texts', edit.id); custom = await S.all('texts'); dlg.close(); void openText('yong');
  } }, 'Delete text');
  dialog(edit ? 'Edit my text' : 'Write my own text', h('p', {}, 'Paste or type any Chinese text. It stays on this device. You get readings and a word-by-word meaning from the built-in dictionary; a full translation is only available for the library texts.'), name, h('div', { class: 'row' }), area, h('div', { class: 'row' }, save, convert, remove || null));
}

function faceDialog() {
  dialog('Choose a style', h('div', { class: 'grid faces' }, ...D.FACES.map((f) => h('button', { class: f.id === face() && 'here', onclick: () => { dlg.close(); void openText(text.id, f.id); } }, faceSvg(f.id),
    h('span', {}, h('b', { lang: 'zh-Hant' }, f.zh), ` ${f.en}`, h('br'), h('small', {}, f.about), h('br'), h('small', {}, D.isLoaded(f.id) ? 'Ready' : `${(D.byteSize(f.id) / 1e6).toFixed(0)} MB on first use`))))));
}

/* ---------- my work ---------- */
async function savePiece() {
  const keys = Object.keys(cells).filter((k) => !k.includes('.') && cells[k].length).map(Number).sort((a, b) => a - b);
  if (!keys.length) { toast(drill ? 'Write in the first box to save this character.' : 'Write something first.'); return; }
  // Mostly finished texts are laid out in full; otherwise just the written part.
  const most = keys.length >= chars.length * 0.6, a = most ? 0 : keys[0], b = most ? chars.length - 1 : keys[keys.length - 1], part = chars.slice(a, b + 1), out: Cells = {};
  for (const k of keys) out[k - a] = structuredClone(cells[k]);
  const whole = part.length === chars.length;
  const p: Piece = { id: `p-${Date.now().toString(36)}`, title: titleOf(text), textId: text.id, face: face(), chars: part.join(''), cells: out, rows: pieceRows(whole ? text.lines.flatMap((l) => l[0].split(/[，。；：！？、]/)).map((s) => hanOf(s).join('')).filter(Boolean) : [], part.length), paper: settings.paper, created: Date.now() };
  try { await S.put('pieces', p); await pieceDialog(p); } catch (e) { console.error(e); toast('Could not save. The device may be out of space.'); }
}
const when = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
async function worksDialog() {
  const list = (await S.all('pieces').catch(() => [])).sort((a, b) => b.created - a.created), wrap = h('div', { class: 'works' });
  dialog('My work', list.length ? wrap : h('p', {}, 'Nothing saved yet. When a page looks good, tap “Save to My work” to keep it here as a finished sheet.'));
  for (const p of list) { if (!dlg.open || !wrap.isConnected) return; wrap.append(h('button', { onclick: () => void pieceDialog(p) }, await renderPiece(p, 420, false), h('b', { lang: 'zh-Hant' }, p.title), h('small', {}, `${D.faceInfo(p.face).zh} · ${when(p.created)}`))); await new Promise((r) => setTimeout(r)); }
}
async function pieceDialog(p: Piece) {
  const file = async () => { const c = await renderPiece(p, 3200), b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')); return new File([b!], `${p.title}-${D.faceInfo(p.face).zh}.png`, { type: 'image/png' }); };
  const test = new File([''], 'a.png', { type: 'image/png' });
  dialog(p.title, h('p', {}, `${D.faceInfo(p.face).zh} · ${when(p.created)}`), h('div', { class: 'full' }, await renderPiece(p, 1500)),
    h('div', { class: 'row' }, h('button', { class: 'main', onclick: async () => download(await file()) }, 'Save as image'),
      !!navigator.canShare?.({ files: [test] }) && h('button', { onclick: async () => { try { await navigator.share({ files: [await file()] }); } catch (e) { if ((e as Error).name !== 'AbortError') toast('Sharing did not work. Try Save as image.'); } } }, 'Share'),
      h('button', { onclick: () => void worksDialog() }, 'All my work'),
      h('button', { class: 'danger', onclick: async () => { if (confirm('Delete this piece? This cannot be undone.')) { await S.del('pieces', p.id); void worksDialog(); } } }, 'Delete')),
    !settings.seal && h('p', {}, h('small', {}, 'Add your name in Settings to stamp finished sheets with a red seal.')));
}
function download(f: File) { const u = URL.createObjectURL(f), a = h('a', { href: u, download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(u), 20000); }

/* ---------- settings ---------- */
function settingsDialog() {
  const pick = <K extends keyof S.Settings>(key: K, opts: [S.Settings[K], string][], after: () => void) => {
    const w = h('div', { class: 'tabs', role: 'radiogroup' });
    const paint = () => w.replaceChildren(...opts.map(([v, n]) => h('button', { role: 'radio', 'aria-checked': settings[key] === v, onclick: () => { settings[key] = v; saveSettings(); paint(); after(); } }, n))); paint(); return w;
  };
  const row = (name: string, el: Node, note = '') => h('div', { class: 'set' }, h('span', {}, name), el, note ? h('small', {}, note) : null);
  const redraw = () => draw(at(), true), none = () => {};
  const feel = h('input', { type: 'range', min: 0.5, max: 1.8, step: 0.05, value: 2.3 - settings.feel, 'aria-label': 'Pressure', oninput: (e: Event) => { settings.feel = 2.3 - +(e.target as HTMLInputElement).value; saveSettings(); } });
  const seal = h('input', { type: 'text', maxlength: 8, value: settings.seal, placeholder: '王大明印', lang: 'zh-Hant', 'aria-label': 'Seal', oninput: (e: Event) => { settings.seal = hanOf((e.target as HTMLInputElement).value).slice(0, 4).join(''); saveSettings(); } });
  const offline = h('button', { class: 'main' }, 'Download everything'), state = h('span'), size = h('p'), input = h('input', { type: 'file', accept: '.json,application/json', hidden: true }) as HTMLInputElement;
  const total = 45 + Math.round(D.FACES.reduce((a, f) => a + D.byteSize(f.id), 0) / 1e6);
  offline.addEventListener('click', () => void downloadAll(offline as HTMLButtonElement, state));
  void cached().then((n) => { state.textContent = n === D.allFiles().length ? 'Everything is on this device.' : `${n} of ${D.allFiles().length} files on this device.`; }).catch(() => {});
  void navigator.storage?.estimate?.().then((e) => { size.textContent = `This app uses about ${((e.usage ?? 0) / 1e6).toFixed(0)} MB on this device.`; });
  input.addEventListener('change', async () => { const f = input.files?.[0]; if (!f) return; try { await flush(); await S.restore(await f.text()); custom = await S.all('texts'); dlg.close(); await openText(text.id); toast('Backup restored.'); } catch (e) { toast(e instanceof SyntaxError ? 'This is not a 書法 backup file.' : (e as Error).message); } });
  dialog('Settings',
    h('h3', {}, 'Paper'),
    row('Paper', pick('paper', [['rice', 'Rice paper'], ['red', 'Red paper'], ['stele', 'Black, white ink']], redraw)),
    row('Grid', pick('grid', [['mi', '米 Star'], ['tian', '田 Cross'], ['jiu', '九 Nine'], ['box', 'Box'], ['none', 'None']], redraw)),
    row('Your seal', seal, 'Up to four characters, stamped in seal script on finished sheets.'),
    h('h3', {}, 'Pen'),
    row('Pressure', feel, 'Right: thick strokes need less force. Left: press harder.'),
    row('Dry brush 飛白', pick('dry', [[true, 'On'], [false, 'Off']], none), 'Fast strokes break up, as when ink runs low. Applies to new strokes.'),
    row('Fingers on the paper', pick('fingers', [['auto', 'Until a pen is used'], ['never', 'Ignore'], ['always', 'Write']], none), 'Ignoring touch lets you rest your hand on the screen.'),
    row('Fastest ink (test)', pick('fastInk', [[true, 'On'], [false, 'Off']], () => { void flush().then(() => location.reload()); }), 'Less lag on some tablets. Turn it off if the paper goes black or flickers. Reloads the app.'),
    h('p', {}, h('small', {}, 'Hold the S Pen button while touching the paper to erase.')),
    h('h3', {}, 'Screen'),
    row('Writing hand', pick('hand', [['right', 'Right'], ['left', 'Left']], redraw), 'Tools and meanings go on the opposite side, clear of your palm.'),
    row('Readings', pick('reading', [['pinyin', 'Pinyin'], ['zhuyin', '注音 Zhuyin'], ['both', 'Both']], redraw), 'Shown above each character and in the dictionary.'),
    row('Pronunciation', pick('region', [['cn', 'Mainland'], ['tw', '臺灣 Taiwan']], redraw), 'Standard Mandarin as taught in each place. For example, 息 is xī (ㄒㄧ) on the mainland and xí (ㄒㄧˊ) in Taiwan.'),
    row('Keep screen on', pick('awake', [[true, 'On'], [false, 'Off']], () => void stayAwake())),
    !!document.documentElement.requestFullscreen && row('Full screen', h('button', { onclick: () => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); } }, 'Switch full screen')),
    h('h3', {}, 'Offline'),
    h('p', {}, `Styles and dictionaries are kept on the device after first use. Download the rest now (about ${total} MB in total) to work without internet.`), h('div', { class: 'row' }, offline, state),
    h('h3', {}, 'Your data'),
    h('p', {}, 'Your writing, texts and settings are stored only in this browser. Nothing is uploaded. Clearing the browser’s site data deletes them, so save a backup now and then.'), size,
    h('div', { class: 'row' }, h('button', { onclick: saveBackup }, 'Save backup'), h('button', { onclick: () => input.click() }, 'Restore backup'), h('button', { class: 'danger', onclick: () => void clearDialog() }, 'Clear all data'), input),
    h('h3', {}, 'Sources'),
    credits());
}
async function saveBackup() { await flush(); download(new File([await S.backup()], `shufa-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' })); }
async function clearDialog() {
  await flush();
  const [sheets, pieces, texts] = await Promise.all([S.all('sheets'), S.all('pieces'), S.all('texts')]).catch(() => [[], [], []]);
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const clear = async (files: boolean) => {
    try {
      clearTimeout(dirty); dirty = 0; await saving; await S.clearAll();
      if (files) { // other apps can share this address, so only this app's own files go
        if ('caches' in window) await Promise.all([caches.delete(DATA_CACHE), caches.delete(APP_CACHE)]);
        const r = await navigator.serviceWorker?.getRegistration(import.meta.env.BASE_URL); if (r && new URL(r.scope).pathname === import.meta.env.BASE_URL) await r.unregister();
      }
      location.reload();
    } catch (e) { console.error(e); toast('Could not clear the data. Close other tabs of this app and try again.'); }
  };
  dialog('Clear all data?', h('p', {}, `This deletes ${n(sheets.length, 'practice sheet', 'practice sheets')}, ${n(pieces.length, 'piece', 'pieces')} in My work, ${n(texts.length, 'text', 'texts')} of your own, and all settings from this device. It cannot be undone.`),
    h('div', { class: 'row' }, h('button', { onclick: saveBackup }, 'Save a backup first'), h('button', { onclick: () => settingsDialog() }, 'Cancel')),
    h('div', { class: 'row' }, h('button', { class: 'danger', onclick: () => void clear(false) }, 'Delete my writing and settings')),
    h('p', {}, h('small', {}, 'Downloaded styles and dictionaries stay, so the app still works offline.')),
    h('div', { class: 'row' }, h('button', { class: 'danger', onclick: () => void clear(true) }, 'Delete everything, including downloads')),
    h('p', {}, h('small', {}, 'Do this while online: the app reloads and downloads what it needs again.')));
}
function credits() {
  const p = h('div'); p.innerHTML = `<p>The models are calligraphy fonts, so each character always looks the same. They are good for learning structure; for brush movement, also study rubbings and ink originals.</p>
  <p>楷書 莫大毛筆 (Bakudai, SIL OFL 1.1) · 顏楷 王漢宗 (GNU GPL v2) · 行書, 草書 衡山毛筆フォント by 青柳衡山 (public domain) · 草韻 from 韻草 by Lingdong Huang (SIL OFL 1.1) · 隸書 青柳隷書しも (free) · 篆書 崇羲篆體, written by 王心怡 (CC BY-ND 3.0 TW).</p>
  <p>Dictionary: CC-CEDICT (CC BY-SA 4.0). Origins and stroke order: Make Me a Hanzi (LGPL; Arphic Public License). Texts checked against Chinese Wikisource; English translations were written for this app.</p>
  <p><a href="${import.meta.env.BASE_URL}CREDITS.txt">Full credits and licences</a></p>`; return p;
}

/* ---------- offline ---------- */
const DATA_CACHE = 'shufa-data', APP_CACHE = 'shufa-app';
const full = (p: string) => new URL(D.url(p), location.href).href;
async function cached() { if (!('caches' in window)) return 0; const have = new Set((await (await caches.open(DATA_CACHE)).keys()).map((k) => k.url)); return D.allFiles().filter((f) => have.has(full(f))).length; }
async function downloadAll(b: HTMLButtonElement, out: HTMLElement) {
  if (!('caches' in window)) { out.textContent = 'Offline use is not available in this browser.'; return; }
  b.disabled = true; void navigator.storage?.persist?.();
  const c = await caches.open(DATA_CACHE), files = D.allFiles(); let n = 0, bad = 0;
  const work = async () => { for (let f = files.shift(); f; f = files.shift()) { try { const u = full(f); if (!(await c.match(u))) { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); if (!(await c.match(u))) await c.put(u, r); } n++; } catch { bad++; } out.textContent = `${n} of ${n + bad + files.length} files`; } };
  await Promise.all([work(), work(), work(), work()]);
  out.textContent = bad ? `${bad} files did not download. Try again.` : 'Everything is on this device.'; b.disabled = false;
}
/** The first visit loads files before the service worker is in charge; store those too. */
let keepT = 0;
function keepForOffline() {
  if (!import.meta.env.PROD || !('caches' in window)) return;
  clearTimeout(keepT); keepT = window.setTimeout(async () => {
    const used = [...new Set(performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.startsWith(location.origin + import.meta.env.BASE_URL)))];
    const d = await caches.open(DATA_CACHE), a = await caches.open(APP_CACHE);
    for (const u of used) { const c = u.includes('?v=') ? d : u.includes('/assets/') ? a : null; if (c && !(await c.match(u))) await c.add(u).catch(() => {}); }
    const assets = [...document.querySelectorAll<HTMLElement>('script[src],link[rel=stylesheet]')].map((e) => (e as HTMLScriptElement).src || (e as HTMLLinkElement).href);
    navigator.serviceWorker?.controller?.postMessage({ type: 'tidy', keep: assets, v: D.DATA_V, data: D.allFiles().map((f) => new URL(D.url(f), location.href).href) });
  }, 2500);
}
let lock: WakeLockSentinel | null = null;
async function stayAwake() { try { if (settings.awake && !document.hidden) lock = (await navigator.wakeLock?.request('screen')) ?? null; else { await lock?.release(); lock = null; } } catch { /* not allowed right now */ } }

on('pick-text', () => void libraryDialog()); on('pick-face', faceDialog); on('open-works', () => void worksDialog()); on('open-settings', settingsDialog); on('save', () => void savePiece());

async function start() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(console.error);
  try { await D.init(); } catch (e) { console.error(e); const w = $('wait'); w.textContent = 'Could not load the library. Check the connection and reload.'; w.hidden = false; return; }
  custom = await S.all('texts').catch(() => { toast('This browser blocks local storage, so your writing will not be kept.'); return []; });
  void D.loadFace('kai').catch(() => {}); // headings use it too
  await openText(settings.textId);
  void stayAwake(); void navigator.storage?.persist?.();
  if (!isHan(chars[0] ?? '')) console.error('empty text');
}
void start();
