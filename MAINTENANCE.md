# Maintenance Guide

## Temel Akis

1. Frontend degisikligini bitir.
2. `npm run build` ile lokal dogrulama yap.
3. Gerekirse Worker'i `cloudflare/` altindan yeniden deploy et.
4. Degisikligi `main` branch'ine push et.
5. GitHub Actions deploy log'unu kontrol et.
6. Canli sitede giris, not kaydetme, senkron ve Worker kullanan ekranlari hizli kontrol et.

## Ne Zaman Worker Deploy Edilir

- `cloudflare/src/worker.js` degistiyse
- yeni secret eklendiyse veya secret yenilendiyse
- `cloudflare/wrangler.toml` degistiyse
- Worker auth akisi veya Firebase project ayari degistiyse

Komutlar:

```bash
cd c:\Users\RRR\Desktop\recto-pc\cloudflare
wrangler deploy
```

## Frontend Deploy Kontrolu

- `VITE_WORKER_BASE_URL` dogru Worker adresini gostermeli.
- Hosting kokunde `index.html`, `.htaccess`, `assets/` ve statik dosyalar bulunmali.
- Eski build dosyalari karismasin diye kok dizinde stale `assets/` kalintisi birakilmamali.
- Worker endpointleri artik Firebase oturumu istedigi icin login sonrasi test edilmelidir.

## GitHub Actions Deploy Kurulumu

- Workflow dosyasi: `.github/workflows/deploy.yml`
- Tetikleme: `main` branch'ine push veya manuel `workflow_dispatch`
- Build, GitHub runner uzerinde alinir; server'a lokal makineden dosya suruklemen gerekmez.
- Hedef klasor deploy sirasinda temizlendigi icin ayni klasorde baska uygulama barindirma.

Gerekli GitHub Secrets:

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

Server tarafinda beklenti:

- SSH ile baglanabilen bir kullanici
- `DEPLOY_TARGET_DIR` altina yazma yetkisi
- Standart `cp`, `find`, `mkdir`, `rm` komutlari

Ilk kurulumdan sonra normal deploy akisi `git push` olur.

## Hizli Smoke Test

- Ana sayfa aciliyor mu
- Firebase ile giris/cikis calisiyor mu
- Notlar veya ana veri alanlari yenileme sonrasi geri geliyor mu
- Ceviri, AhmetGPT, hava durumu ve kart faiz oranlari veri donebiliyor mu
- Router icinde sayfa yenileme beyaz ekrana dusmuyor mu

## Sorun Oldugunda Ilk Bakilacaklar

- Worker origin ayari `https://ahmetyilmaz.me` ile uyumlu mu
- Hosting tarafinda eski `index.html` veya eski `assets/*` dosyalari kaldi mi
- `.env` icinde yanlis veya bos `VITE_WORKER_BASE_URL` var mi
- Firebase `Authorized domains` listesi dogru mu