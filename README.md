# Ahmet's App — Web

Günlük hayatı tek yerde toplayan kişisel asistan uygulaması Ahmet's App'in web sürümü. Takvim, notlar, yapay zekâ sohbeti, çeviri ve onlarca küçük araç tek bir hesapta birleşir; veriler [mobil uygulama](https://github.com/sirahmetyilmaz/ahmets-app-mobile) ile gerçek zamanlı senkronlanır.

**Canlı:** https://ahmetyilmaz.me/app/

## Özellikler

- **Takvim ve hatırlatıcılar:** etkinlikler, özel günler, Google Calendar entegrasyonu
- **Not defteri ve çizim alanı**
- **AhmetGPT:** birden fazla model sağlayıcısı (OpenRouter, Gemini, Groq) üzerinden yapay zekâ sohbeti, model kotası dolunca otomatik yedek modele geçiş
- **Çeviri:** DeepL tabanlı metin çevirisi
- **Sinema ve kitaplık:** TMDb / OMDb ile film arama, izleme ve okuma listeleri
- **Finans araçları:** kredi kartı asgari ödeme ve gecikme faizi, taksitli nakit avans, borç hesaplayıcı, altın/döviz, yatırım takibi
- **Günlük araçlar:** alışkanlık takibi, alışveriş listesi, tarifler, seyahat planı, hediye listesi, not ortalaması, çekiliş, metin analizi
- **Yedekleme:** otomatik bulut yedekleri, kayıt bazlı sürüm geçmişi, JSON dışa/içe aktarma

## Teknolojiler

| Katman | Teknoloji |
| --- | --- |
| Arayüz | React, TypeScript, Vite |
| Kimlik doğrulama ve veri | Firebase Authentication, Cloud Firestore |
| API katmanı | Cloudflare Workers |
| Yayın | Cloudflare (GitHub'a push ile otomatik build) |

## Mimari

```
Tarayıcı (React SPA)
   │  Firebase ID token
   ├──────────────► Cloud Firestore   (users/{uid}/... — yalnızca sahibi erişir)
   │
   └──────────────► Cloudflare Worker (cloudflare/)
                       ├─ Firebase oturumunu doğrular
                       ├─ kullanıcı bazlı + global istek sınırı uygular
                       └─ AI, DeepL, hava durumu, takvim, TMDb/OMDb, kart faiz oranları
```

Üçüncü parti servislerin gizli anahtarları hiçbir zaman istemciye girmez; yalnızca Worker secret olarak tutulur. İstemcideki `VITE_FIREBASE_*` değerleri Firebase'in tasarımı gereği herkese açıktır; asıl güvenlik Firestore kuralları ve Worker doğrulamasındadır.

### Veri ve senkronizasyon

- Her araç kendi Firestore koleksiyonuna yazar (`users/{uid}/calendar/*`, `users/{uid}/notes/*` …).
- Bekleyen yerel değişiklik yoksa bulut doğru kaynak kabul edilir; başka cihazda silinen kayıt eski cihazdan geri gelmez.
- Bekleyen yerel değişiklik buluta ulaşmadan çıkış tamamlanmaz.
- Buluta yazmadan önce mevcut durum geri yüklenebilir yedeğe alınır (en sık 30 dakikada bir, son 30 yedek saklanır).
- Geri yükleme bölüm sayısı ve içerik bütünlüğü doğrulanarak yapılır.

## Yerelde çalıştırma

```bash
npm install
npm run dev   # http://localhost:4173
```

Kök dizinde bir `.env` dosyası oluşturup şu alanları doldur:

```bash
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_WORKER_BASE_URL=
```

Üretim derlemesi:

```bash
npm run build
npm run preview
```

### Worker

```bash
cd cloudflare
wrangler secret put OPENROUTER_API_KEY
wrangler secret put DEEPL_API_KEY
wrangler secret put WEATHER_API_KEY
wrangler secret put GOOGLE_CALENDAR_API_KEY
wrangler secret put OMDB_API_KEY
wrangler secret put TMDB_API_KEY
wrangler deploy
```

Site `main` branch'ine push ile otomatik yayınlanır (`base: '/app/'`). Worker bu akışa dahil değildir, `cloudflare/` klasöründen ayrıca `wrangler deploy` ile yayınlanır.

## Lisans

Bu depo portfolyo amacıyla herkese açıktır. Tüm hakları saklıdır; kod izin alınmadan kopyalanamaz veya dağıtılamaz.
