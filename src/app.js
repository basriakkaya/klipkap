import { parseInput, getClip, getClips, searchChannels, rememberChannel, fold, kickImage, request, UserError } from './kick.js';
import { t, locale } from './i18n.js';

/* MP4 dönüştürücü büyük olduğu için ancak klipler görününce yüklenir. */
globalThis.klipkap = { request, UserError, t };
const CONVERTER = new URL(document.currentScript.dataset.converter, document.currentScript.src).href;
const policy = globalThis.trustedTypes?.createPolicy('klipkap', { createScriptURL: () => CONVERTER });
let converter;
const loadConverter = () => converter ??= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = policy ? policy.createScriptURL('') : CONVERTER;
  s.onload = () => ok(globalThis.klipkap.clipToMp4);
  s.onerror = () => { converter = null; s.remove(); no(new UserError(t('offline'))); };
  document.head.append(s);
});

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null));
  return n;
};
const icon = id => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', `#i-${id}`);
  s.setAttribute('aria-hidden', 'true');
  s.append(u);
  return s;
};

const state = { slug: null, cursor: null, clips: new Map(), selected: new Set(), run: null, view: null };
const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
const nf = new Intl.NumberFormat(locale);
const df = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const messageOf = e => e instanceof UserError ? e.message : t('unexpected');

/* ---------- indirme kuyruğu ---------- */
const jobs = new Map();       // id -> {status, progress, ctrl, promise}
const cache = new Map();      // son 3 hazır video
const waiting = [];
const views = new Map();      // id -> Set(güncelleyici)
let active = 0;

const slot = () => new Promise(ok => { waiting.push(ok); pump(); });
function pump() { while (active < 2 && waiting.length) { active++; waiting.shift()(); } }
function setJob(id, patch) {
  jobs.set(id, { ...(jobs.get(id) || {}), ...patch });
  views.get(id)?.forEach(f => f(jobs.get(id)));
}

function prepare(clip) {
  if (cache.has(clip.id)) return Promise.resolve(cache.get(clip.id));
  const cur = jobs.get(clip.id);
  if (cur?.promise) return cur.promise;
  const ctrl = new AbortController();
  const promise = (async () => {
    await slot();
    try {
      ctrl.signal.throwIfAborted();
      setJob(clip.id, { status: 'busy', progress: 0 });
      const clipToMp4 = await loadConverter();
      const file = await clipToMp4(clip, { signal: ctrl.signal, onProgress: progress => setJob(clip.id, { progress }) });
      cache.set(clip.id, file);
      if (cache.size > 3) cache.delete(cache.keys().next().value);
      setJob(clip.id, { status: 'ready', promise: null, size: file.blob.size });
      return file;
    } catch (e) {
      setJob(clip.id, ctrl.signal.aborted ? { status: 'idle', promise: null } : { status: 'error', error: messageOf(e), promise: null });
      if (!ctrl.signal.aborted && !(e instanceof UserError)) console.error(e);
      throw e;
    } finally { active--; pump(); }
  })();
  promise.catch(() => {});
  setJob(clip.id, { status: 'queued', progress: 0, ctrl, promise });
  return promise;
}

function fileName(clip, ext) {
  const clean = s => (s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, ' ').replace(/\s+/g, ' ').trim();
  const title = [...clean(clip.title)].slice(0, 80).join('').replace(/[. ]+$/, '') || t('file');
  return `${clean(clip.channel?.slug) || 'kick'} - ${title} (${clip.id.slice(-5)}).${ext}`;
}

async function download(clip) {
  try {
    const { blob, ext } = await prepare(clip);
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: fileName(clip, ext) });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setJob(clip.id, { status: 'saved' });
    if (ext === 'ts') toast(t('ts'));
  } catch { /* durum düğmede gösteriliyor */ }
}

function downloadButton(clip, big) {
  const label = el('span');
  const b = el('button', { type: 'button', className: big ? 'dl dl-big' : 'dl' }, icon('down'), label);
  const paint = (j = {}) => {
    const pct = Math.floor((j.progress || 0) * 100);
    b.dataset.status = j.status || 'idle';
    b.style.setProperty('--p', j.status === 'busy' ? j.progress : 0);
    label.textContent =
      j.status === 'queued' ? t('queued') :
      j.status === 'busy' ? t('busy', pct) :
      j.status === 'saved' ? t('saved') :
      j.status === 'error' ? t('retry') :
      j.status === 'ready' && j.size ? t('dlSize', Math.max(1, Math.round(j.size / 1048576))) : t('dl');
    b.title = j.status === 'error' ? j.error : '';
    if (note) note.textContent = j.status === 'error' ? j.error : '';
  };
  const note = el('p', { className: 'dl-note' });
  note.setAttribute('role', 'status');
  b.addEventListener('click', () => {
    const j = jobs.get(clip.id);
    if (j?.promise) j.ctrl.abort(new DOMException('iptal', 'AbortError'));
    else download(clip);
  });
  if (!views.has(clip.id)) views.set(clip.id, new Set());
  views.get(clip.id).add(paint);
  paint(jobs.get(clip.id));
  return { node: el('div', { className: 'dl-wrap' }, b, note), off: () => views.get(clip.id)?.delete(paint) };
}

/* ---------- kartlar ---------- */
function thumb(clip) {
  const img = el('img', { src: kickImage(clip.thumbnail_url), alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
  img.addEventListener('error', () => img.remove());
  const b = el('button', { type: 'button', className: 'thumb' }, img, el('span', { className: 'play' }, icon('play')), el('span', { className: 'dur', textContent: clock(clip.duration || 0) }));
  b.setAttribute('aria-label', t('preview', clip.title || t('untitled')));
  b.addEventListener('click', () => preview(clip));
  return b;
}
const meta = clip => {
  const d = new Date(clip.created_at);
  return t('views', nf.format(clip.view_count ?? clip.views ?? 0), isNaN(d) ? '' : df.format(d));
};

function card(clip) {
  const box = el('input', { type: 'checkbox', checked: state.selected.has(clip.id) });
  box.setAttribute('aria-label', t('pick', clip.title || t('untitled')));
  box.addEventListener('change', () => { box.checked ? state.selected.add(clip.id) : state.selected.delete(clip.id); syncSelection(); });
  const li = el('li', { className: 'card' }, thumb(clip), el('label', { className: 'pick' }, box),
    el('h3', { textContent: clip.title?.trim() || t('untitled'), title: clip.title || '' }),
    el('p', { className: 'meta', textContent: meta(clip) }), downloadButton(clip).node);
  li.dataset.id = clip.id;
  return li;
}

function syncSelection() {
  const n = state.selected.size;
  $('tray').hidden = !n;
  $('trayCount').textContent = t('selected', n);
  document.querySelectorAll('.card').forEach(c => {
    const on = state.selected.has(c.dataset.id);
    c.classList.toggle('on', on);
    c.querySelector('.pick input').checked = on;
  });
  const visible = [...document.querySelectorAll('.card:not([hidden])')];
  $('all').textContent = visible.length && visible.every(c => state.selected.has(c.dataset.id)) ? t('unselectAll') : t('selectAll');
}

function applyFilter() {
  const q = $('filter').value.trim().toLocaleLowerCase(locale);
  let shown = 0;
  document.querySelectorAll('.card').forEach(c => {
    const hit = !q || (state.clips.get(c.dataset.id)?.title || '').toLocaleLowerCase(locale).includes(q);
    c.hidden = !hit; if (hit) shown++;
  });
  $('empty').hidden = shown > 0 || !state.clips.size;
  $('empty').textContent = state.cursor ? t('noMatchMore') : t('noMatch');
  $('all').disabled = !shown;
  syncSelection();
}

/* ---------- önizleme ---------- */
let playerOff = null, playerUrl = null, playing = null;
async function preview(clip) {
  const dlg = $('player'), v = $('video');
  playerOff?.();
  playing = clip.id;
  $('playerTitle').textContent = clip.title?.trim() || t('untitled');
  v.poster = kickImage(clip.thumbnail_url);
  const { node, off } = downloadButton(clip, true);
  const paint = j => { $('playerState').textContent = j?.status === 'busy' ? t('preparing', Math.floor(j.progress * 100)) : j?.status === 'queued' ? t('waiting') : j?.status === 'error' ? j.error : ''; };
  views.get(clip.id).add(paint);
  playerOff = () => { off(); views.get(clip.id)?.delete(paint); };
  $('playerDl').replaceChildren(node);
  if (!dlg.open) dlg.showModal();
  try {
    const p = prepare(clip);
    paint(jobs.get(clip.id));
    const { blob } = await p;
    paint();
    if (playing !== clip.id || !dlg.open) return;
    playerUrl = URL.createObjectURL(blob);
    v.src = playerUrl;
    v.play().catch(() => {});
  } catch { /* durum satırında */ }
}
$('player').addEventListener('close', () => {
  playerOff?.(); playerOff = null; playing = null;
  const v = $('video'); v.pause(); v.removeAttribute('src'); v.load();
  if (playerUrl) URL.revokeObjectURL(playerUrl);
  playerUrl = null;
});
$('player').addEventListener('click', e => { if (e.target === $('player')) $('player').close(); });
$('closePlayer').addEventListener('click', () => $('player').close());

/* ---------- arama ---------- */
function status(msg, kind = '') { $('status').textContent = msg; $('status').dataset.kind = kind; }
let toastTimer;
function toast(msg) { $('toast').textContent = msg; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000); }

function begin() {
  state.run?.abort();
  state.run = new AbortController();
  $('bar').dataset.loading = '1';
  return state.run;
}
function reset() {
  state.clips.clear(); state.selected.clear(); state.cursor = null;
  for (const [id, j] of jobs) if (!j.promise) { views.delete(id); }
  $('grid').replaceChildren(); $('single').replaceChildren(); $('empty').hidden = true;
  $('results').hidden = $('channel').hidden = $('single').hidden = true;
  syncSelection();
}

async function open(raw) {
  let target;
  try { target = parseInput(raw); } catch (e) { begin().abort(); delete $('bar').dataset.loading; status(messageOf(e), 'error'); $('link').focus(); return; }
  if (target.type === 'clip') await openClip(target.id);
  else if (target.type === 'name') await openName(target.query);
  else { $('sort').value = 'date'; $('time').value = 'all'; $('filter').value = ''; await openChannel(target.slug); }
}

async function openClip(id) {
  const run = begin();
  reset(); status(t('gettingClip'));
  try {
    const clip = await getClip(id, run.signal);
    if (state.run !== run) return;
    state.clips.set(clip.id, clip);
    loadConverter().catch(() => {});
    const more = el('button', { type: 'button', className: 'plain', textContent: t('allOf', clip.channel?.username || '') });
    more.addEventListener('click', () => go(`kick.com/${clip.channel.slug}/clips`));
    $('single').replaceChildren(thumb(clip), el('div', { className: 'single-text' },
      el('h2', { textContent: clip.title?.trim() || t('untitled') }),
      el('p', { className: 'meta', textContent: `${clip.channel?.username || ''}, ${meta(clip)}` }),
      downloadButton(clip, true).node, clip.channel?.slug ? more : null));
    $('results').hidden = $('single').hidden = false;
    status(t('foundClip'), 'ok');
    prepare(clip); // düğmeye basılana kadar dosya hazır olsun
    reveal();
  } catch (e) { fail(e, run); } finally { if (state.run === run) delete $('bar').dataset.loading; }
}

async function openChannel(slug, more = false) {
  const run = begin();
  if (!more) { reset(); state.slug = slug; status(t('gettingClips')); }
  $('more').disabled = true;
  try {
    const page = await getClips(slug, { sort: $('sort').value, time: $('time').value, cursor: more ? state.cursor : null }, run.signal);
    if (state.run !== run) return;
    state.slug = page.slug; state.cursor = page.cursor;
    const fresh = page.clips.filter(c => !state.clips.has(c.id));
    fresh.forEach(c => state.clips.set(c.id, c));
    $('grid').append(...fresh.map(card));
    const ch = page.clips[0]?.channel;
    if (ch && !more) { rememberChannel(ch); saveRecent(ch); loadConverter().catch(() => {}); }
    if (ch) { $('chName').textContent = ch.username; $('chPic').src = kickImage(ch.profile_picture); $('chPic').hidden = !ch.profile_picture; }
    else if (!more) { $('chName').textContent = page.slug; $('chPic').hidden = true; }
    $('chCount').textContent = t('loaded', state.clips.size, !!state.cursor);
    $('results').hidden = $('channel').hidden = false;
    $('more').hidden = !state.cursor;
    if (!state.clips.size) status(t('noClips'), 'error');
    else if (!more) { status(t('foundClips'), 'ok'); reveal(); }
    applyFilter();
  } catch (e) { fail(e, run, more); } finally { if (state.run === run) { delete $('bar').dataset.loading; $('more').disabled = false; } }
}

function fail(e, run, keep) {
  if (run.signal.aborted) return;
  if (!(e instanceof UserError)) console.error(e);
  keep ? toast(messageOf(e)) : status(messageOf(e), 'error');
}
function reveal() {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('results').scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}

/* ---------- isimle arama ---------- */
const RECENT = 'klipkap.recent';
let shown = [], cursorAt = -1, typing = null, typeTimer;

// Son bakılanlar yalnızca bu cihazda tutulur, hiçbir yere gönderilmez.
function readRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) || '[]');
    return (Array.isArray(list) ? list : []).filter(c => Number.isInteger(c?.id) && /^[\w-]+$/.test(c.slug || '')).slice(0, 6)
      .map(c => ({ id: c.id, slug: c.slug, name: String(c.name || c.slug), pic: kickImage(c.pic) }));
  } catch { return []; }
}
function saveRecent(ch) {
  const me = { id: ch.id, slug: ch.slug, name: ch.username, pic: ch.profile_picture };
  try { localStorage.setItem(RECENT, JSON.stringify([me, ...readRecent().filter(c => c.id !== ch.id)].slice(0, 6))); } catch { /* gizli sekme */ }
}

function closeList() {
  clearTimeout(typeTimer); typing?.abort();
  shown = []; cursorAt = -1;
  $('suggest').hidden = true;
  $('link').setAttribute('aria-expanded', 'false'); $('link').removeAttribute('aria-activedescendant');
}
function mark(i) {
  cursorAt = i;
  [...$('options').children].forEach((o, n) => o.setAttribute('aria-selected', n === i));
  i >= 0 ? $('link').setAttribute('aria-activedescendant', `opt-${i}`) : $('link').removeAttribute('aria-activedescendant');
}
function pick(c) {
  rememberChannel(c);
  go(`kick.com/${c.slug}/clips`);
  $('link').value = c.name;
  $('link').blur();
}
function showList(list, { recent = false, first = false } = {}) {
  shown = list;
  $('options').replaceChildren(...list.map((c, i) => {
    const img = el('img', { src: c.pic || '', alt: '', width: 44, height: 44, referrerPolicy: 'no-referrer' });
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
    const o = el('li', { id: `opt-${i}` }, img, el('span', { className: 'who', textContent: c.name }),
      el('span', { className: 'fans', textContent: c.followers == null ? '' : t('followers', compact.format(c.followers)) }),
      c.live ? el('span', { className: 'live', textContent: t('live') }) : null);
    o.setAttribute('role', 'option');
    o.addEventListener('pointerdown', e => e.preventDefault()); // kutu odağını kaybetmesin
    o.addEventListener('click', () => pick(c));
    return o;
  }));
  $('recentHead').hidden = !recent;
  $('suggest').hidden = !list.length;
  $('link').setAttribute('aria-expanded', String(!!list.length));
  mark(first && list.length ? 0 : -1);
}
function suggest() {
  clearTimeout(typeTimer); typing?.abort();
  const text = $('link').value.trim();
  if (!text) { const r = readRecent(); r.length ? showList(r, { recent: true }) : closeList(); return; }
  if (/[./:]|^clip_/.test(text) || fold(text).length < 3) { closeList(); return; }
  const run = typing = new AbortController();
  typeTimer = setTimeout(async () => {
    try {
      const list = await searchChannels(text, run.signal);
      if (run.signal.aborted) return;
      showList(list, { first: true });
      status(list.length ? '' : t('noName', text), list.length ? '' : 'error');
    } catch (e) { if (!run.signal.aborted) { closeList(); status(messageOf(e), 'error'); } }
  }, 220);
}
// Listeyi beklemeden Enter'a basıldıysa: tam eşleşme varsa aç, yoksa seçenekleri göster.
async function openName(query) {
  const run = begin();
  if (fold(query).length < 3) { status(t('short'), 'error'); delete $('bar').dataset.loading; return; }
  status(t('searching'));
  try {
    const list = await searchChannels(query, run.signal);
    if (state.run !== run) return;
    const exact = list.find(c => fold(c.name) === fold(query) || c.slug === fold(query));
    delete $('bar').dataset.loading;
    if (exact) { status(''); pick(exact); return; }
    if (!list.length) { status(t('noName', query), 'error'); return; }
    status(t('which')); $('link').focus(); showList(list, { first: true });
  } catch (e) { fail(e, run); } finally { if (state.run === run) delete $('bar').dataset.loading; }
}
$('link').addEventListener('input', () => { if ($('status').dataset.kind === 'error') status(''); suggest(); });
$('link').addEventListener('focus', () => { if (!$('link').value.trim()) suggest(); else $('link').select(); });
$('link').addEventListener('blur', closeList);
$('link').addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeList(); return; }
  if (!shown.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
  e.preventDefault();
  mark((cursorAt + (e.key === 'ArrowDown' ? 1 : -1) + shown.length + (cursorAt < 0 && e.key === 'ArrowUp' ? 1 : 0)) % shown.length);
});
$('forget').addEventListener('pointerdown', e => e.preventDefault());
$('forget').addEventListener('click', () => { try { localStorage.removeItem(RECENT); } catch { /* yok */ } closeList(); });

// Adres çubuğundaki # kısmı sunucuya gönderilmez; paylaşılan link yine çalışır.
function go(raw) {
  closeList();
  $('link').value = raw.trim();
  let hash = '';
  try { const hit = parseInput(raw); if (hit.type !== 'name') hash = `#${hit.type === 'clip' ? hit.id : hit.slug}`; } catch { /* open() hatayı gösterir */ }
  if (hash && hash !== location.hash) history.pushState(null, '', hash);
  open(raw);
}
function fromHash() {
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)); } catch { /* bozuk adres */ }
  if (!h) { state.run?.abort(); reset(); status(''); return; }
  const link = h.startsWith('clip_') ? h : `kick.com/${h}/clips`;
  $('link').value = link;
  open(link);
}

$('form').addEventListener('submit', e => { e.preventDefault(); if (cursorAt >= 0) pick(shown[cursorAt]); else go($('link').value); });
document.addEventListener('paste', e => {
  const field = e.target.closest?.('input, textarea');
  if (field && field !== $('link')) return;
  const text = e.clipboardData?.getData('text')?.trim();
  if (!text || !/kick\.com|clip_/i.test(text)) return;
  e.preventDefault(); go(text);
});
if (navigator.clipboard?.readText) {
  $('paste').hidden = false;
  $('paste').addEventListener('click', async () => {
    try { const text = await navigator.clipboard.readText(); if (text.trim()) go(text); else status(t('clipEmpty'), 'error'); }
    catch { $('link').focus(); status(t('clipDenied'), 'error'); }
  });
}
$('again').addEventListener('click', () => { scrollTo({ top: 0, behavior: 'auto' }); $('link').focus(); $('link').select(); });
$('sample').addEventListener('click', () => go('https://kick.com/gamemasterrr/clips'));
$('sort').addEventListener('change', () => openChannel(state.slug));
$('time').addEventListener('change', () => openChannel(state.slug));
$('filter').addEventListener('input', applyFilter);
$('more').addEventListener('click', () => openChannel(state.slug, true));
$('all').addEventListener('click', () => {
  const ids = [...document.querySelectorAll('.card:not([hidden])')].map(c => c.dataset.id);
  const every = ids.every(id => state.selected.has(id));
  ids.forEach(id => every ? state.selected.delete(id) : state.selected.add(id));
  syncSelection();
});
$('trayClear').addEventListener('click', () => { state.selected.clear(); syncSelection(); });
$('trayGo').addEventListener('click', () => {
  const list = [...state.selected].map(id => state.clips.get(id)).filter(Boolean);
  if (list.length > 1) toast(t('multi'));
  state.selected.clear(); syncSelection();
  list.filter(c => !jobs.get(c.id)?.promise).forEach(download);
});
// Dil değişince açık olan kanal ya da klip korunur.
$('langLink').addEventListener('click', e => { e.currentTarget.hash = location.hash; });
addEventListener('popstate', fromHash);
addEventListener('beforeunload', e => { if ([...jobs.values()].some(j => j.promise)) e.preventDefault(); });
if (location.hash) fromHash();
