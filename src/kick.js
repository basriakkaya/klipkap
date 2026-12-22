import { t } from './i18n.js';
// Kick'in herkese açık uçlarıyla konuşan katman. Çerez gönderilmez, kimlik taşınmaz.
const API = 'https://kick.com/api/v2';
const RESERVED = new Set(['browse', 'categories', 'category', 'following', 'clips', 'video', 'videos', 'search', 'dashboard', 'settings', 'about', 'api', 'community-guidelines', 'terms-of-service', 'privacy-policy']);

export class UserError extends Error {}

export function parseInput(raw) {
  const text = (raw || '').trim();
  if (!text) throw new UserError(t('empty'));
  const clip = text.match(/clip_[0-9A-Za-z]{10,40}/);
  if (clip) return { type: 'clip', id: clip[0] };

  const url = text.match(/(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/([^\s?#]*))?/i);
  if (url) {
    if (!/^(www\.|m\.)?kick\.com$/i.test(url[1])) throw new UserError(t('notKick'));
    const slug = (url[2] || '').split('/')[0].toLowerCase();
    if (!slug || RESERVED.has(slug)) throw new UserError(t('noTarget'));
    if (!/^[\w-]{1,60}$/.test(slug)) throw new UserError(t('unreadable'));
    return { type: 'channel', slug };
  }
  if (/^@?[\p{L}\p{N}_\- ]{2,40}$/u.test(text)) return { type: 'name', query: text };
  throw new UserError(t('unreadable'));
}

const sleep = (ms, signal) => new Promise((ok, no) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
});

// Yalnızca Kick'in kendi adreslerine https ile gidilir; API yanıtı başka bir adres verse bile.
export function assertKick(url) {
  let u;
  try { u = new URL(url); } catch { throw new UserError(t('noVideo')); }
  if (u.protocol !== 'https:' || !/^([a-z0-9-]+\.)*kick\.com$/.test(u.hostname) || u.port || u.username) throw new UserError(t('noVideo'));
  return u.href;
}
export const kickImage = url => { try { return assertKick(url); } catch { return ''; } };

export async function request(url, { signal, headers } = {}, tries = 3) {
  url = assertKick(url);
  for (let i = 1; ; i++) {
    let res;
    try {
      res = await fetch(url, { signal, headers, credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (e) {
      if (signal?.aborted) throw e;
      if (i >= tries) throw new UserError(t('offline'));
      await sleep(600 * i, signal);
      continue;
    }
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && i < tries) { await sleep(1200 * i, signal); continue; }
    if (res.status === 429) throw new UserError(t('tooMany'));
    const err = new UserError(t('refused', res.status));
    err.status = res.status;
    throw err;
  }
}

// Yeni klipler yalnızca Kick'in yeni API'sinde var ve o API başka sitelere CORS izni vermiyor.
// Bu yüzden liste, vercel.json içindeki iki sabit yönlendirmeden geçer. Yerelde ya da
// yönlendirme çalışmazsa eski, doğrudan okunabilen API kullanılır.
const RELAY = location.protocol.startsWith('http') ? new URL('/k/', location.origin).href : null;

const fromNew = c => ({
  id: c.id, title: c.title, duration: c.duration, created_at: c.created_at, channel: c.channel,
  thumbnail_url: c.thumbnail_url, video_url: c.playback_url, view_count: c.views_count,
});

async function relay(path, signal) {
  if (!RELAY) return null;
  try {
    const res = await fetch(RELAY + path, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    return res.ok ? (await res.json()).data ?? null : null;
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

export async function getClip(id, signal) {
  const fresh = await relay(`clips/${encodeURIComponent(id)}/`, signal);
  if (fresh?.playback_url) return fromNew(fresh);
  try {
    const { clip } = await (await request(`${API}/clips/${encodeURIComponent(id)}`, { signal })).json();
    if (!clip) throw new UserError(t('noClip'));
    return clip;
  } catch (e) {
    if (e.status === 404) throw new UserError(t('noClip'));
    throw e;
  }
}

async function getChannel(slug, signal) {
  // Kullanıcı adındaki alt çizgi, Kick linklerinde tire olur.
  for (const s of new Set([slug, slug.replaceAll('_', '-')])) {
    try {
      const { id } = await (await request(`${API}/channels/${encodeURIComponent(s)}/info`, { signal })).json();
      if (Number.isInteger(id)) return { id, slug: s };
    } catch (e) { if (e.status !== 404) throw e; }
  }
  throw new UserError(t('noChannel', slug));
}

const channels = new Map();
export const rememberChannel = ({ id, slug }) => { if (Number.isInteger(id)) channels.set(slug, { id, slug }); };

// İsimle arama. Kick'in kendi açık arama ucu; en az 3 harf ister.
const FOLD = { ı: 'i', ğ: 'g', ü: 'u', ş: 's', ö: 'o', ç: 'c' };
export const fold = s => s.toLocaleLowerCase('tr').replace(/i̇/g, 'i').replace(/[ığüşöç]/g, c => FOLD[c]).replace(/[^a-z0-9_-]/g, '');
const found = new Map();

async function lookup(word, signal) {
  if (found.has(word)) return found.get(word);
  const data = await (await request(`${API.replace('/v2', '')}/search?searched_word=${encodeURIComponent(word)}`, { signal }, 2)).json();
  const list = (data.channels || []).filter(c => Number.isInteger(c.id) && /^[\w-]+$/.test(c.slug || '') && !c.is_banned).map(c => ({
    id: c.id, slug: c.slug, name: c.user?.username || c.slug, live: !!c.isLive, followers: c.followers_count || 0,
    pic: kickImage((c.user?.profilePic || '').replace(/-fullsize\.webp$/, '-thumb.webp')),
  }));
  if (found.size > 80) found.delete(found.keys().next().value);
  found.set(word, list);
  return list;
}

export async function searchChannels(text, signal) {
  const q = fold(text);
  if (q.length < 3) return [];
  // "ad soyad" yazıldıysa kanal adı bitişik de olabilir, alt çizgili de.
  const words = fold(text.trim().replace(/\s+/g, '_'));
  const [joined, spaced] = await Promise.all([lookup(q, signal), words === q ? [] : lookup(words, signal)]);
  let list = [...joined, ...spaced.filter(w => !joined.some(c => c.id === w.id))];
  // Yazım hatasında bilinen bir kanal çıkmaz; sondan iki harf atıp bir kez daha bak.
  if (q.length >= 6 && !list.some(c => c.followers >= 200)) {
    const wider = await lookup(q.slice(0, -2), signal).catch(e => { if (signal?.aborted) throw e; return []; });
    list = [...list, ...wider.filter(w => !list.some(c => c.id === w.id))];
  }
  const bare = s => fold(s).replace(/[_-]/g, '');
  const rank = c => { const n = bare(c.name), k = bare(q); return Math.log10(c.followers + 1) + (n === k ? 3 : n.startsWith(k) ? 1.5 : 0); };
  return [...list].sort((a, b) => rank(b) - rank(a)).slice(0, 6);
}
const recent = new Map();
export async function getClips(slug, { sort, time, cursor }, signal) {
  if (!channels.has(slug)) channels.set(slug, await getChannel(slug, signal));
  const ch = channels.get(slug);
  // İmleç hangi API'den geldiyse devamı da oradan istenir.
  let source = cursor?.source ?? 'new', next = cursor?.value ?? null;
  const clips = [];
  const key = [ch.id, sort, time].join();
  if (!cursor && recent.get(key)?.until > Date.now()) return recent.get(key).page;
  for (let i = 0; i < 8; i++) {
    const q = new URLSearchParams({ sort, time });
    if (next) q.set('cursor', next);
    const prev = next;
    if (source === 'new') {
      if (sort === 'view') q.set('sort', 'views'); // yeni API'deki adı
      const page = await relay(`channels/${ch.id}/clips/?${q}`, signal);
      if (!Array.isArray(page?.clips)) {
        if (cursor) throw new UserError(t('offline'));
        if (clips.length) break;
        source = 'old'; next = null;
        continue;
      }
      clips.push(...page.clips.map(fromNew));
      next = page.cursor || null;
    } else {
      const page = await (await request(`${API}/channels/${encodeURIComponent(ch.slug)}/clips?${q}`, { signal })).json();
      clips.push(...(page.clips || []));
      next = page.nextCursor || null;
    }
    if (!next || next === prev || clips.length >= 12) break;
  }
  const page = { clips, cursor: next && { source, value: next }, slug: ch.slug };
  if (!cursor) recent.set(key, { page, until: Date.now() + 60_000 }); // aynı liste bir dakika içinde yeniden istenmez
  return page;
}
