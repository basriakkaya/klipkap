# Klipkap: Kick clip downloader

**English** | [Türkçe](README.tr.md)

Search for a streamer, pick a clip and save it as an MP4 in its original quality. Free, with no sign-up and no ads.

### [Open Klipkap →](https://klipkap.vercel.app/en/)

[![Klipkap: download Kick clips in two clicks](public/og-en.png)](https://klipkap.vercel.app/en/)

## How to download a Kick clip

1. Type a few letters of the streamer's name and pick them from the list. You can also paste a clip or channel link from kick.com.
2. Press **Download MP4** under the clip.

It runs in the browser on desktop and mobile. There is no app or extension to install.

## Features

- **Search by name.** Handles small typos and shows who is live.
- **Original quality.** The video is packed into an MP4 without being compressed again.
- **Bulk download.** Select several clips, or all of the ones shown, and save them together.
- **Sort and filter.** Newest or most viewed, by date range or clip name.
- **Preview.** Watch a clip before saving it.
- **English and Turkish.**

## Privacy

Klipkap has no accounts, cookies, ads or analytics. Videos go straight from Kick to your browser and are converted there. The clip list is requested from Kick through Vercel, which hosts the site, so Kick and Vercel can see those requests. Streamers you viewed recently are stored only on your device.

## How it works

Klipkap is a static site without a backend of its own.

1. Clip lists come from Kick's public web API. Two fixed rewrites in `vercel.json` (`/k/`) relay them, because that API doesn't allow requests from other sites.
2. The browser downloads the HLS segments of the clip directly from Kick.
3. [Mediabunny](https://github.com/Vanilagy/mediabunny) packs them into an MP4 without re-encoding.

A strict Content Security Policy blocks connections to anything other than Kick and the site itself.

## Run it yourself

```sh
git clone https://github.com/basriakkaya/klipkap
cd klipkap
npm install
npm run build
```

Import the repository in Vercel to deploy it; the settings are already in `vercel.json`. If you use your own domain, change `SITE` in `build.mjs`.

You can also open `public/index.html` directly. The rewrites don't run there, so the newest clips may be missing.

| Path | What it holds |
| --- | --- |
| `src/locales.mjs` | Page text and SEO in both languages |
| `src/page.html`, `public/style.css` | Layout and styling |
| `src/kick.js` | Search and clip lists |
| `src/convert.js` | Download and MP4 packing |
| `src/app.js` | Interface |

The HTML pages, `app.js`, `convert.js`, `sitemap.xml` and `robots.txt` in `public/` are build output, so edit `src/` instead.

## Found a problem?

[Open an issue](https://github.com/basriakkaya/klipkap/issues) with the clip or channel link. Kick's API is undocumented and can change without notice. If Klipkap is useful to you, a star helps others find it.

## Credits and disclaimer

Klipkap is independent and not affiliated with Kick. Clips belong to their streamers, so ask before reposting them.

Mediabunny is licensed under MPL-2.0. The Bricolage Grotesque and Onest fonts are under the OFL, with licenses in `public/fonts`.
