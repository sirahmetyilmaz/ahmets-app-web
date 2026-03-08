# Release Notes

## March 2026

- Production deployment root domain icin netlestirildi.
- Vite base ayari `/` olarak sabitlendi.
- Apache SPA rewrite akisi kok dizin yayiniyla uyumlu hale getirildi.
- Cloudflare Worker origin kontrolu `https://ahmetyilmaz.me` icin dogrulandi.
- Secret gerektiren servisler frontend yerine Worker uzerinden kullaniliyor.
- Kredi karti faiz oranlari akisi da Worker uzerine tasindi.
- Worker endpointleri origin kontrolune ek olarak Firebase ID token ile korunuyor.
- Ana veri giris alanlarinda taslak kaydetme ve otomatik bulut senkronu aktif.
- Canli yayin sonrasi beyaz ekran sorunu, eski `/app/` build kalintilarinin temizlenmesiyle cozuldu.

## Dikkat Notlari

- `vite.config.ts` icindeki DeepL proxy sadece yerel gelistirme icindir.
- Production ortaminda DeepL, AhmetGPT, hava durumu, Google Calendar, OMDb ve kart faiz oranlari istekleri Worker uzerinden gitmelidir.
- Frontend tarafinda yalnizca `VITE_FIREBASE_*` ve `VITE_WORKER_BASE_URL` tutulmalidir.
- Statik hosting tarafinda CSP ve HSTS basliklari `.htaccess` ile sertlestirildi.