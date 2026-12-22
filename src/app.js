import { parseInput, getClip, getClips, kickImage, UserError } from './kick.js';
import { t, locale } from './i18n.js';
import { clipToMp4 } from './convert.js';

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
  else { $('sort').value = 'date'; $('time').value = 'all'; $('filter').value = ''; await openChannel(target.slug); }
}

async function openClip(id) {
  const run = begin();
  reset(); status(t('gettingClip'));
  try {
    const clip = await getClip(id, run.signal);
    if (state.run !== run) return;
    state.clips.set(clip.id, clip);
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

// Adres çubuğundaki # kısmı sunucuya gönderilmez; paylaşılan link yine çalışır.
function go(raw) {
  $('link').value = raw.trim();
  let hash = '';
  try { const hit = parseInput(raw); hash = `#${hit.type === 'clip' ? hit.id : hit.slug}`; } catch { /* open() hatayı gösterir */ }
  if (hash && hash !== location.hash) history.pushState(null, '', hash);
  open(raw);
}
function fromHash() {
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)); } catch { /* bozuk adres */ }
  if (!h) { state.run?.abort(); reset(); status(''); return; }
  $('link').value = h.startsWith('clip_') ? h : `kick.com/${h}/clips`;
  open(h);
}

$('form').addEventListener('submit', e => { e.preventDefault(); go($('link').value); });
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
