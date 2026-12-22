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
    return { type: 'channel', slug };
  }
  const name = text.replace(/^@/, '');
  if (/^[\w-]{2,40}$/.test(name)) return { type: 'channel', slug: name.toLowerCase() };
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

export async function getClip(id, signal) {
  try {
    const { clip } = await (await request(`${API}/clips/${encodeURIComponent(id)}`, { signal })).json();
    if (!clip) throw new UserError(t('noClip'));
    return clip;
  } catch (e) {
    if (e.status === 404) throw new UserError(t('noClip'));
    throw e;
  }
}

// Kick bazen boş sayfa + devam imleci döndürüyor; dolu bir sayfa birikene kadar ilerle.
export async function getClips(slug, { sort, time, cursor }, signal) {
  const clips = [];
  let next = cursor;
  for (let i = 0; i < 8; i++) {
    const q = new URLSearchParams({ sort, time });
    if (next) q.set('cursor', next);
    let data;
    try {
      data = await (await request(`${API}/channels/${encodeURIComponent(slug)}/clips?${q}`, { signal })).json();
    } catch (e) {
      if (e.status === 404) {
        // Kullanıcı adındaki alt çizgi, Kick linklerinde tire olur.
        if (!cursor && slug.includes('_')) return getClips(slug.replaceAll('_', '-'), { sort, time, cursor }, signal);
        throw new UserError(t('noChannel', slug));
      }
      throw e;
    }
    clips.push(...(data.clips || []));
    const prev = next;
    next = data.nextCursor || null;
    if (!next || next === prev || clips.length >= 12) break;
  }
  return { clips, cursor: next, slug };
}
