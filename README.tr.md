# Klipkap: Kick klip indirme aracı

[English](README.md) | **Türkçe**

Yayıncıyı adıyla ara, klibi seç ve orijinal kalitesiyle MP4 olarak kaydet. Ücretsiz, üyelik ve reklam yok.

### [Klipkap'ı aç →](https://klipkap.vercel.app)

[![Klipkap: Kick kliplerini iki tıkla indir](public/og-tr.png)](https://klipkap.vercel.app)

## Kick klibi nasıl indirilir?

1. Yayıncının adının birkaç harfini yaz ve listeden seç. kick.com'dan klip ya da kanal linki yapıştırman da olur.
2. Klibin altındaki **MP4 indir** düğmesine bas.

Bilgisayarda ve telefonda tarayıcıdan çalışır. Program ya da eklenti kurman gerekmez.

## Özellikler

- **İsimle arama.** Küçük yazım hatalarını tolere eder, kimin yayında olduğunu gösterir.
- **Orijinal kalite.** Video yeniden sıkıştırılmadan MP4 dosyasına paketlenir.
- **Toplu indirme.** Birkaç klibi ya da ekrandakilerin hepsini seçip birlikte kaydet.
- **Sıralama ve filtre.** En yeni ya da en çok izlenen, tarihe veya klip adına göre.
- **Önizleme.** Klibi indirmeden önce izle.
- **Türkçe ve İngilizce.**

## Gizlilik

Klipkap'ta üyelik, çerez, reklam ve ziyaretçi sayacı yok. Videolar Kick'ten doğrudan tarayıcına gelir ve orada dönüştürülür. Klip listesi Kick'ten, sitenin barındırıldığı Vercel üzerinden istenir; bu istekleri Kick ve Vercel görebilir. Son baktığın yayıncılar yalnızca senin cihazında durur.

## Nasıl çalışıyor?

Klipkap, kendi sunucusu olmayan statik bir sitedir.

1. Klip listeleri Kick'in herkese açık web API'sinden gelir. Bu API başka sitelerden gelen isteklere izin vermediği için liste, `vercel.json` içindeki iki sabit yönlendirmeden (`/k/`) geçer.
2. Tarayıcı, klibin HLS parçalarını doğrudan Kick'ten indirir.
3. [Mediabunny](https://github.com/Vanilagy/mediabunny) parçaları yeniden kodlamadan MP4'e paketler.

Sıkı bir içerik güvenlik politikası (CSP), sayfanın Kick ve sitenin kendisi dışında bir yere bağlanmasını engeller.

## Kendin çalıştır

```sh
git clone https://github.com/basriakkaya/klipkap
cd klipkap
npm install
npm run build
```

Yayınlamak için depoyu Vercel'de içe aktar, ayarlar `vercel.json` içinde hazır. Kendi alan adını kullanacaksan `build.mjs` içindeki `SITE` değerini değiştir.

`public/index.html` dosyasını doğrudan da açabilirsin. Yönlendirmeler orada çalışmadığı için en yeni klipler eksik olabilir.

| Yol | İçinde ne var |
| --- | --- |
| `src/locales.mjs` | İki dilde sayfa metinleri ve SEO |
| `src/page.html`, `public/style.css` | Sayfa yapısı ve görünüm |
| `src/kick.js` | Arama ve klip listeleri |
| `src/convert.js` | İndirme ve MP4 paketleme |
| `src/app.js` | Arayüz |

`public/` içindeki HTML sayfaları, `app.js`, `convert.js`, `sitemap.xml` ve `robots.txt` derleme çıktısıdır. Değişikliği `src/` içinde yap.

## Sorun mu var?

Klip ya da kanal linkiyle birlikte [bir issue aç](https://github.com/basriakkaya/klipkap/issues). Kick'in API'si belgelenmemiştir ve haber verilmeden değişebilir. Klipkap işine yaradıysa yıldız vermen başkalarının da bulmasını kolaylaştırır.

## Emeği geçenler ve uyarı

Klipkap bağımsızdır, Kick ile resmi bir bağlantısı yoktur. Klipler yayıncılara aittir, başka yerde paylaşmadan önce izin al.

Mediabunny MPL-2.0 lisanslıdır. Bricolage Grotesque ve Onest yazı tipleri OFL lisanslıdır, lisansları `public/fonts` içindedir.
