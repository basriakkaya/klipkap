import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import locales from './src/locales.mjs';

const SITE = 'https://klipkap.vercel.app';
const LASTMOD = '2026-12-22';
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const page = await readFile('src/page.html', 'utf8');
const alternates = [...Object.entries(locales).map(([l, v]) => [l, SITE + v.path]), ['x-default', `${SITE}/en/`]];

const bundle = name => build({ entryPoints: [`src/${name}.js`], bundle: true, minify: true, format: 'iife', target: 'es2022', legalComments: 'eof', outfile: `public/${name}.js` });
await Promise.all([bundle('app'), bundle('convert')]);
// Dosya değişince adresi de değişir; tarayıcı bu yüzden onları süresiz saklayabilir.
const version = async f => createHash('sha256').update(await readFile(`public/${f}`)).digest('hex').slice(0, 10);
const versions = { appv: await version('app.js'), convv: await version('convert.js'), cssv: await version('style.css') };

for (const [lang, L] of Object.entries(locales)) {
  const url = SITE + L.path;
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', '@id': `${SITE}/#website`, name: 'Klipkap', url: `${SITE}/`, inLanguage: Object.keys(locales) },
    { '@type': 'WebApplication', name: 'Klipkap', alternateName: L.appName, url, description: L.desc, inLanguage: lang, applicationCategory: 'MultimediaApplication', operatingSystem: 'Any', browserRequirements: 'JavaScript', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, image: `${SITE}/og-${lang}.png` },
    { '@type': 'FAQPage', '@id': `${url}#faq`, inLanguage: lang, mainEntity: L.faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ] };
  const head = [
    `<title>${esc(L.title)}</title>`,
    `<meta name="description" content="${esc(L.desc)}">`,
    '<meta name="robots" content="index, follow, max-image-preview:large">',
    `<link rel="canonical" href="${url}">`,
    ...alternates.map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${u}">`),
    '<meta name="theme-color" content="#46e514">', '<meta name="referrer" content="no-referrer">',
    '<meta property="og:type" content="website">', '<meta property="og:site_name" content="Klipkap">',
    `<meta property="og:title" content="${esc(L.title)}">`, `<meta property="og:description" content="${esc(L.desc)}">`,
    `<meta property="og:url" content="${url}">`, `<meta property="og:locale" content="${L.ogLocale}">`,
    `<meta property="og:locale:alternate" content="${locales[L.other].ogLocale}">`,
    `<meta property="og:image" content="${SITE}/og-${lang}.png">`, '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
    `<meta property="og:image:alt" content="${esc(L.h1)}">`, '<meta name="twitter:card" content="summary_large_image">',
    `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
  ].join('\n');
  const faq = L.faqs.map(([q, a]) => `      <details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n');
  const html = page.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (k === 'head') return head;
    if (k === 'faq') return faq;
    if (k === 'lang') return lang;
    if (versions[k]) return versions[k];
    if (typeof L[k] !== 'string') throw new Error(`eksik metin: ${lang}.${k}`);
    return esc(L[k]);
  });
  await mkdir(`public${L.path}`, { recursive: true });
  await writeFile(`public${L.path}index.html`, html);
}

await writeFile('public/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
await writeFile('public/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${Object.values(locales).map(L => `  <url>
    <loc>${SITE}${L.path}</loc>
    <lastmod>${LASTMOD}</lastmod>
${alternates.map(([l, u]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${u}"/>`).join('\n')}
  </url>`).join('\n')}
</urlset>
`);
