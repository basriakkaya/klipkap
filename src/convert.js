// HLS parçalarını indirir ve yeniden sıkıştırmadan MP4'e paketler. Hepsi bellekte, tarayıcıda.
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, MPEG_TS, MP4 } from 'mediabunny';

// Ayrı dosya: ilk ihtiyaçta yüklenir. Ortak parçalar app.js'ten gelir, iki kez indirilmez.
const { request, UserError, t } = globalThis.klipkap;

function parsePlaylist(text, base) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const variants = [], parts = [];
  let range = null, bandwidth = null, lastEnd = 0, lastUrl = '';
  const push = (url, r) => {
    if (!r) { parts.push({ url }); return; }
    const start = r.offset ?? (url === lastUrl ? lastEnd : 0);
    const end = start + r.length;
    const prev = parts.at(-1);
    if (prev && prev.url === url && prev.end === start) prev.end = end; // bitişik aralıkları tek istekte topla
    else parts.push({ url, start, end });
    lastUrl = url; lastEnd = end;
  };
  const toRange = s => { const [l, o] = s.split('@'); return { length: +l, offset: o === undefined ? undefined : +o }; };
  for (const l of lines) {
    if (l.startsWith('#EXT-X-STREAM-INF')) bandwidth = +(l.match(/[:,]BANDWIDTH=(\d+)/)?.[1] || 0);
    else if (l.startsWith('#EXT-X-BYTERANGE:')) range = toRange(l.slice(17));
    else if (l.startsWith('#EXT-X-MAP')) {
      const uri = l.match(/URI="([^"]+)"/)?.[1], br = l.match(/BYTERANGE="([^"]+)"/)?.[1];
      if (uri) push(new URL(uri, base).href, br && { offset: 0, ...toRange(br) });
    } else if (l[0] !== '#') {
      const url = new URL(l, base).href;
      if (bandwidth !== null) { variants.push({ url, bandwidth }); bandwidth = null; }
      else { push(url, range); range = null; }
    }
  }
  return { variants, parts };
}

async function readBody(res, onBytes) {
  if (!res.body) { const b = await res.arrayBuffer(); onBytes(b.byteLength); return [b]; }
  const out = [], reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out.push(value); onBytes(value.byteLength);
  }
}

async function fetchPart(p, signal, onBytes) {
  for (let i = 1; ; i++) {
    let got = 0;
    try {
      const headers = p.end ? { Range: `bytes=${p.start}-${p.end - 1}` } : undefined;
      const res = await request(p.url, { signal, headers });
      const blob = new Blob(await readBody(res, n => { got += n; onBytes(n); }));
      const cut = p.end && res.status === 200 ? blob.slice(p.start, p.end) : blob;
      if (p.end && cut.size !== p.end - p.start) throw new Error('eksik parça');
      return cut;
    } catch (e) {
      onBytes(-got);
      if (signal?.aborted || e instanceof UserError) throw e;
      if (i >= 3) throw new UserError(t('cut'));
    }
  }
}

globalThis.klipkap.clipToMp4 = clipToMp4;
async function clipToMp4(clip, { signal, onProgress = () => {} } = {}) {
  let url = clip.video_url || clip.clip_url;
  if (!url) throw new UserError(t('noVideo'));
  if (!/\.m3u8(\?|$)/.test(url)) {
    const res = await request(url, { signal });
    const total = +res.headers.get('content-length') || 0;
    let n = 0;
    return { blob: new Blob(await readBody(res, b => { n += b; if (total) onProgress(n / total); }), { type: 'video/mp4' }), ext: 'mp4' };
  }

  let list = parsePlaylist(await (await request(url, { signal })).text(), url);
  if (list.variants.length) {
    url = list.variants.sort((a, b) => b.bandwidth - a.bandwidth)[0].url; // en yüksek kalite
    list = parsePlaylist(await (await request(url, { signal })).text(), url);
  }
  const { parts } = list;
  if (!parts.length) throw new UserError(t('emptyVideo'));

  const known = parts.every(p => p.end);
  const total = known ? parts.reduce((s, p) => s + p.end - p.start, 0) : 0;
  let bytes = 0, finished = 0;
  const report = () => onProgress(Math.min(0.95, 0.95 * (known ? bytes / total : finished / parts.length)));
  const blobs = new Array(parts.length);
  let at = 0;
  const lane = async () => {
    while (at < parts.length) {
      const i = at++;
      blobs[i] = await fetchPart(parts[i], signal, n => { bytes += n; report(); });
      finished++; report();
    }
  };
  await Promise.all([lane(), lane(), lane()]);
  signal?.throwIfAborted();

  const source = new Blob(blobs);
  try {
    const input = new Input({ source: new BlobSource(source), formats: [MPEG_TS, MP4] });
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({ input, output, showWarnings: false });
    if (!conversion.isValid || conversion.discardedTracks.length) throw new Error('paketlenemedi');
    conversion.onProgress = p => onProgress(0.95 + 0.05 * p);
    await conversion.execute();
    onProgress(1);
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
  } catch (e) {
    console.warn('MP4 paketleme başarısız, ham kayıt veriliyor', e);
    return { blob: new Blob([source], { type: 'video/mp2t' }), ext: 'ts' };
  }
}
