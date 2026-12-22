# Klipkap

**Site: https://klipkap.vercel.app** ([English](https://klipkap.vercel.app/en/))

![Klipkap](public/og-tr.png)

Yayıncının adını yazıp seç ya da Kick linkini yapıştır, klipleri orijinal kalitede MP4 olarak indir. Sunucu, veritabanı, çerez ve ziyaretçi sayacı yok; indirme ve MP4 paketleme tarayıcıda olur. Son bakılan yayıncılar yalnızca cihazda (localStorage) tutulur.

## Yerelde çalıştırma

`public/index.html` dosyasını aç. Kodu değiştirmek için:

```sh
npm install
npm run build
```

- `src/locales.mjs`: sayfa metinleri ve SEO (Türkçe, İngilizce)
- `src/page.html`, `public/style.css`: sayfa yapısı ve görünüm
- `src/kick.js`: Kick bağlantısı, `src/convert.js`: indirme ve MP4 paketleme
- `public/index.html`, `public/en/index.html`, `public/app.js`, `public/convert.js`, `sitemap.xml` ve `robots.txt` derleme çıktısıdır, elle değiştirme

## Güvenlik

`vercel.json` içindeki kurallar sayfanın Kick dışında bir yere bağlanmasını engeller. Klip listesi, `vercel.json` içindeki iki sabit yönlendirmeyle (`/k/`) Kick'in yeni API'sinden okunur, çünkü o API tarayıcıdan doğrudan erişime kapalı ve yeni klipler yalnızca orada. Yerelde açınca eski API kullanılır, en yeni klipler görünmeyebilir. Videolar her zaman doğrudan Kick'ten iner. Ayrıca kod, yalnızca `https://*.kick.com` adreslerinden dosya indirir.

## English

Search for a streamer or paste a Kick link and download clips as MP4 in original quality. Everything runs in the browser: no server, cookies or analytics. Run `npm install && npm run build` after editing `src/`.

## Notlar

Kick ile resmi bir bağlantısı yoktur. Kick'in belgelenmemiş herkese açık API'sini kullanır. Kliplerin hakları yayıncılara aittir.

MP4 paketleme: [Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0). Yazı tipleri: Bricolage Grotesque ve Onest (OFL, lisanslar `public/fonts` içinde).
