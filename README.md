# Recto Web

React + Vite + TypeScript tabanli tek sayfa uygulama. Uygulama statik olarak yayinlanir; gizli anahtar gerektiren servisler Cloudflare Worker uzerinden cagrilir.

## Kurulum

```bash
cd C:\Users\RRR\Desktop\projects\ahmet-web
npm install
```

## Frontend Ortam Degiskenleri

`.env` icine su alanlari koy:

```bash
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_WORKER_BASE_URL=
```

Notlar:

- `VITE_FIREBASE_*` alanlari istemcide gorunebilir; bu normaldir.
- Asil guvenlik Firestore rules ve Worker secret'larindadir.
- `VITE_WORKER_BASE_URL`, deploy ettigin Cloudflare Worker adresi olmalidir.

## Istemcide Koyulmaması Gerekenler

Sunlari `.env` icine koyma:

- `VITE_OPENROUTER_API_KEY`
- `VITE_DEEPL_API_KEY`
- `VITE_WEATHER_API_KEY`
- `VITE_GOOGLE_CALENDAR_API_KEY`
- `VITE_OMDB_API_KEY`
- `VITE_TMDB_API_KEY`

Bu anahtarlar tarayiciya gomulur. Canli ortamda Worker secret olarak tutulmalidir.

## Gelistirme

```bash
npm run dev
```

Yerel adres:

- `http://localhost:4173`

Not:

- `vite.config.ts` icinde sadece yerel gelistirme icin DeepL proxy middleware'i vardir.
- Bu proxy statik hostingte calismaz; production'da Worker kullanilir.
- Kredi karti faiz oranlari production'da varsayilan olarak Worker uzerinden cekilir.

## Build

```bash
npm run build
```

Istersen local kontrol icin:

```bash
npm run preview
```

## Cloudflare Worker

Worker klasoru:

- `cloudflare/`

Worker su endpointleri proxyler:

- `/ai/chat`
- `/deepl/translate`
- `/weather`
- `/calendar/events`
- `/omdb`
- `/tmdb/discover`
- `/card-rates`

Worker artik origin kontrolune ek olarak gecerli bir Firebase oturumu bekler.
Worker ayrica kullanici bazli genel istek siniri, daha siki AI istek siniri ve izin verilen model/token siniri uygular.

Kurulum:

```bash
npm install -g wrangler
wrangler login
cd C:\Users\RRR\Desktop\projects\ahmet-web\cloudflare
wrangler secret put OPENROUTER_API_KEY
wrangler secret put DEEPL_API_KEY
wrangler secret put WEATHER_API_KEY
wrangler secret put GOOGLE_CALENDAR_API_KEY
wrangler secret put OMDB_API_KEY
wrangler secret put TMDB_API_KEY
wrangler secret put TMDB_READ_TOKEN   # opsiyonel, TMDb v4 okuma token'i
wrangler deploy
```

Bu repoda dogrulanmis worker ayari:

- `ALLOWED_ORIGIN = "https://ahmetyilmaz.me"`
- `ALLOWED_ORIGINS = "https://ahmetyilmaz.me,http://localhost:4173,http://127.0.0.1:4173"`
- `FIREBASE_PROJECT_ID = "recto-app"`

Deploy sonrasi olusan Worker adresini ana projedeki `.env` dosyasinda `VITE_WORKER_BASE_URL` olarak kullan.
Yerelde API test edebilmek icin worker tarafinda `localhost:4173` ve `127.0.0.1:4173` originleri izinli olmalidir.

## Canliya Alma

Guncel yayin: site `https://ahmetyilmaz.me/app/` altinda, GitHub'a bagli Cloudflare Worker (`recto-pc`, `wrangler.jsonc`) ile yayinlanir. `main` branch'ine push gelince Cloudflare build alip yayinlar. Bu yuzden `vite.config.ts` icindeki `base: '/app/'` dogrudur; `/` yapilirsa canli sitede dosyalar 404 verir.

API Worker'i (`cloudflare/`, `recto-worker`) bu otomatik yayina dahil degildir; degistiginde `cloudflare/` klasorunden `wrangler deploy` ile ayrica yayinlanir.

Asagidaki Apache / GitHub Actions anlatimi eski yayin yontemidir ve referans icin duruyor.

### Eski Yontem: GitHub Actions + SSH Deploy

Repoda hazir workflow dosyasi vardir:

- `.github/workflows/deploy.yml`

Bu workflow su isi yapar:

1. `main` branch'ine push gelince calisir.
2. GitHub uzerinde `npm ci` ve `npm run build` calistirir.
3. Olusan `dist/` ciktisini SSH ile server'a yollar.
4. Hedef klasordeki eski site dosyalarini temizler.
5. Yeni build'i hosting kokune kopyalar.

Ilk kurulum icin GitHub repository `Settings > Secrets and variables > Actions` altina su secret'lari ekle:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_WORKER_BASE_URL`
- `DEPLOY_HOST`
- `DEPLOY_PORT`
- `DEPLOY_USERNAME`
- `DEPLOY_SSH_KEY`
- `DEPLOY_TARGET_DIR`

Notlar:

- `DEPLOY_SSH_KEY`, server'a baglanabilen private key olmalidir.
- `DEPLOY_TARGET_DIR`, sitenin yayinlandigi klasor olmalidir.
- Workflow hedef klasoru temizledigi icin bu klasor sadece bu siteye ayrilmis olmalidir.
- `VITE_*` alanlari istemci bundle'ina girdigi icin gizli sayilmaz; yine de merkezi yonetim kolayligi icin GitHub Secrets icinde tutulabilir.

Hostingde sonuc su yapida olmali:

- `index.html`
- `.htaccess`
- `recto-logo.png`
- `assets/`

Apache tabanli hosting icin SPA rewrite dosyasi `public/.htaccess` icinden gelir.

### Ilk Kurulum Sirasi

1. Worker'i deploy et.
2. Ana projede `.env` icine dogru `VITE_WORKER_BASE_URL` yazip lokal test yap.
3. Bu klasoru private GitHub repo olarak olustur.
4. Yukaridaki GitHub Secrets alanlarini doldur.
5. `main` branch'ine push at.
6. GitHub Actions log'unda deploy'un bittigini kontrol et.
7. Canli sitede giris yapip Worker kullanan ekranlari hizli test et.

### Manuel Yedek Yontem

GitHub Actions hazir degilse gecici olarak hala sunu yapabilirsin:

1. `npm run build`
2. `dist/` klasorunun kendisini degil, icindeki dosyalari hosting kokune yukle

Ama kalici akista hedef bu manuel adimi tamamen birakmaktir.

## Firebase

Firebase Authentication icinde kullandigin domain `Authorized domains` listesinde olmalidir.

Beklenen Firestore kural yapisi:

```txt
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;

      match /{document=**} {
        allow read, write: if request.auth != null && request.auth.uid == userId;
      }
    }
  }
}
```

## Firestore Veri Duzeni

Aktif veri artik tek bir buyuk dokumanda tutulmaz. Her arac kendi koleksiyonunda sade bir dokumana yazar:

- `users/{uid}/home/*`
- `users/{uid}/calendar/*`
- `users/{uid}/cinema/items`
- `users/{uid}/library/books`
- `users/{uid}/notes/*`
- `users/{uid}/draw/state`
- `users/{uid}/chat/*`

Yedekleme icin iki alan kullanilir:

- `users/{uid}/backups/{backupId}/items/*`: tam geri yuklenebilir yedekler
- `users/{uid}/keyVersions/{key}/versions/*`: her yazim oncesi eski tekil kayit versiyonlari

`users/{uid}/appData/main` ve `users/{uid}/appMeta/snapshotBackup` eski sistemden kalan kurtarma kaynaklari olarak okunabilir, ancak yeni yedeklerin ana yeri degildir.

## Senkron Mantigi

- Giris sonrasi buluttaki aktif veri yerel tarafa cekilir.
- Bekleyen yerel degisiklik yoksa bulut dogru kaynak kabul edilir; bulutta silinen veri eski cihazdan geri getirilmez.
- Bekleyen yerel degisiklik buluta ulasmadan cikis tamamlanmaz.
- Buluta yazmadan once mevcut bulut hali geri yuklenebilir yedege alinir; otomatik tam yedekler 30 dakikadan sik olusmaz.
- Tekil kayit versiyonlari ayni anahtar icin 10 dakikadan sik yazilmaz.
- Tam yedekler ve tekil versiyonlar son 30 kayitla sinirli tutulur.
- Yeni tam yedekler bolum sayisi ve icerik butunlugu dogrulanarak geri yuklenir; JSON dosyasindan geri alma desteklenir.
- Degisiklikler debounce edilerek otomatik senkronlanir.

## Dogrulama

Bu repo icin temel dogrulama komutu:

```bash
npm run build
```
