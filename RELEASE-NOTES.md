# Release Notes

## Ekim 2026

- Senkron veri kaybi duzeltildi: cihaz artik sadece kendisinde degisen bolumleri buluta yazar. Onceden eski kopyasi olan bir cihaz, baska cihazda yapilan degisiklikleri (ornegin sinema listesi) ezebiliyordu.
- Iki cihaz ayni listeyi ayni anda degistirirse listeler birlestirilir; ustune yazilan bulut degeri her zaman surum gecmisine kaydedilir. Silme ve kuculme islemlerinde de onceki surum saklanir.
- Buluttan yeni veri gelince acik sayfa kendini yeniler, eski kopya ile duzenleme yapilmaz.
- Firestore kullanimi azaltildi: kayit sirasinda sadece degisen bolum okunur, gereksiz yedek durumu yazimi kaldirildi, otomatik senkron dakikada en fazla bir kez tam okuma yapar.
- Worker: DeepL istek boyutu sinirlandi, Google Calendar proxy'si sadece Turkiye tatil takvimine izin verir.
- AhmetGPT Worker hata mesajlarini gosterir; Ortalama bos alanlari dogrular (yuzde toplaminin 100'u gecmesine bilerek izin verilir).
- Not: Site `https://ahmetyilmaz.me/app/` altinda yayinlandigi icin Vite base ayari `/app/` olarak kalir (asagidaki Mart notu eski yayin yapisina aittir).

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