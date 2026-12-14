# Ahmet's App — Web

Takvim, notlar, film ve kitap listeleri, yapay zekâ sohbeti, çeviri ve 27 küçük aracı tek hesapta toplayan kişisel asistan uygulamasının web sürümü. Veriler [mobil uygulama](https://github.com/sirahmetyilmaz/ahmets-app-mobile) ile senkron çalışır: telefonda eklenen bir film ya da takvim etkinliği bilgisayarda da görünür.

**Canlı:** [ahmetyilmaz.me/app](https://ahmetyilmaz.me/app/)

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)
![Cloudflare](https://img.shields.io/badge/Cloudflare-Pages%20%2B%20Workers-F38020?logo=cloudflare&logoColor=white)

<table>
  <tr>
    <td><img src="docs/screenshots/web-takvim.png" alt="Takvim" width="420"></td>
    <td><img src="docs/screenshots/web-sinema.png" alt="Sinema" width="420"></td>
  </tr>
  <tr>
    <td align="center">Takvim: ay, hafta, gün ve yaklaşan etkinlikler</td>
    <td align="center">Sinema: izleme listesi, istatistikler, TMDb/OMDb verisi</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/web-kitaplik.png" alt="Kitaplık" width="420"></td>
    <td><img src="docs/screenshots/web-oyunlar.png" alt="Oyunlar" width="420"></td>
  </tr>
  <tr>
    <td align="center">Kitaplık: okuma listesi, kategoriler, kapak arama</td>
    <td align="center">Oyunlar: liste, istatistikler, yakında çıkacaklar</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/web-oyunlar-steam.png" alt="Steam hesapları" width="420"></td>
    <td><img src="docs/screenshots/web-oyunlar-ne-oynasam.png" alt="Ne oynasam?" width="420"></td>
  </tr>
  <tr>
    <td align="center">Steam: birden fazla hesap, saat ve istek listesi aktarımı</td>
    <td align="center">Ne oynasam: süre ve platforma göre öneri</td>
  </tr>
</table>

Aynı hesap telefonda ([mobil repo](https://github.com/sirahmetyilmaz/ahmets-app-mobile)):

<table>
  <tr>
    <td><img src="docs/screenshots/mobil-anasayfa.png" alt="Ana sayfa" width="240"></td>
    <td><img src="docs/screenshots/mobil-takvim.png" alt="Takvim" width="240"></td>
    <td><img src="docs/screenshots/mobil-sinema.png" alt="Sinema" width="240"></td>
  </tr>
  <tr>
    <td align="center">Ana sayfa ve günün odağı</td>
    <td align="center">Takvim ve özel günler</td>
    <td align="center">Sinema listesi ve istatistikler</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/mobil-ceviri.png" alt="Çeviri" width="240"></td>
    <td><img src="docs/screenshots/mobil-ahmetgpt.png" alt="AhmetGPT" width="240"></td>
    <td><img src="docs/screenshots/mobil-oyunlar.png" alt="Oyunlar" width="240"></td>
  </tr>
  <tr>
    <td align="center">Çevrimdışı İngilizce-Türkçe sözlük</td>
    <td align="center">AhmetGPT: çoklu model sohbet</td>
    <td align="center">Oyunlar ve istatistikler</td>
  </tr>
</table>

## Neler var?

| Alan | Araçlar |
| --- | --- |
| **Günlük** | Ana sayfa özeti, checklist ve "bugünün odağı", takvim (ay/hafta/gün/yaklaşanlar, özel günler, Google Calendar tatilleri), not defteri, hatırlatıcılar |
| **Yaşam** | Su ve ilaç takibi, alışkanlıklar, tarifler, alışveriş listesi, seyahat planı, doğum günleri ve hediyeler |
| **Medya** | Oyunlar (IGDB verisi, Backloggd içe aktarma, birden fazla Steam hesabından oynama süresi ve istek listesi, "ne oynasam?"), sinema (film ve dizi listesi, "bu akşam ne izlesem?"), kitaplık, çekiliş |
| **Dil** | AhmetGPT (Gemini, Groq ve OpenRouter modelleriyle sohbet), İngilizce-Türkçe çeviri ve kelime kartları, metin okuma (TTS), metin analizi |
| **Finans** | Bütçe, abonelik ve fatura takibi; kredi kartı asgari ödeme ve gecikme faizi; taksitli nakit avans; borç hesaplayıcı; yatırım hesaplayıcı; altın ve döviz portföyü; borsa (BIST ve ABD hisseleri: piyasa özeti, takip listesi, grafikler, portföy ve kâr/zarar); not ortalaması |
| **Veri** | Otomatik bulut yedekleri, kayıt bazlı sürüm geçmişi, JSON dışa/içe aktarma, arşiv |

Arayüz klavyeyle de kullanılabilir: `Ctrl K` ile araç arama, takvimde ok tuşlarıyla gezinme, `N` ile yeni etkinlik.

## Mimari

```
Tarayıcı (React SPA)                       Telefon (Expo / React Native)
        │                                              │
        ├────────── Firebase Auth (ID token) ──────────┤
        │                                              │
        ├────────► Cloud Firestore ◄───────────────────┤   users/{uid}/...  yalnızca sahibi erişir
        │                                              │
        └────────► Cloudflare Worker ◄─────────────────┘
                     ├─ Firebase oturumunu doğrular
                     ├─ kullanıcı bazlı ve genel istek sınırı
                     └─ Gemini · Groq · OpenRouter · DeepL · TMDb · OMDb
                        hava durumu · Google Calendar · kur ve kart faiz oranları
```

- **Gizli anahtar istemcide yok.** Üçüncü parti servislerin hepsi Worker üzerinden çağrılır, anahtarlar yalnızca Worker secret olarak tutulur. İstemcideki Firebase ayarları Firebase'in tasarımı gereği herkese açıktır; asıl koruma Firestore kuralları ve Worker doğrulamasındadır.
- **Kota koruması.** Worker her isteği Firebase ID token ile doğrular, kullanıcı başına ve tüm kullanıcılar için ayrı istek sınırı uygular. AI tarafında izin verilen modeller ve token sınırı sunucuda belirlenir; bir modelin ücretsiz kotası dolunca sıradaki modele geçilir.
- **Tek veri düzeni, iki istemci.** Web ve mobil aynı Firestore koleksiyonlarını kullanır; her araç kendi koleksiyonuna yazar (`users/{uid}/calendar/*`, `users/{uid}/notes/*` …).

### Senkron ve veri güvenliği

Uygulama günlük kullanımda olduğu için veri kaybına karşı birkaç katman var:

- Bir cihaz yalnızca kendisinde değişen bölümleri buluta yazar; eski kopyası olan bir cihaz başka cihazdaki değişiklikleri ezemez.
- İki cihaz aynı listeyi aynı anda değiştirirse listeler birleştirilir, üzerine yazılan bulut değeri sürüm geçmişine kaydedilir.
- Bekleyen yerel değişiklik buluta ulaşmadan çıkış yapılmaz. Bekleyen değişiklik yoksa bulut doğru kaynak kabul edilir; başka cihazda silinen kayıt eski cihazdan geri gelmez.
- Buluta yazmadan önce mevcut durum geri yüklenebilir yedeğe alınır. Tam yedekler ve kayıt sürümleri son 30 kayıtla sınırlıdır.
- Geri yükleme öncesinde eklenecek, değişecek ve silinecek kayıtlar önizlenir; yedek, bölüm sayısı ve içerik bütünlüğü doğrulanarak uygulanır.

## Teknolojiler

| Katman | Teknoloji |
| --- | --- |
| Arayüz | React 19, TypeScript, Vite 7 |
| Kimlik doğrulama ve veri | Firebase Authentication, Cloud Firestore |
| API katmanı | Cloudflare Workers (`cloudflare/`) |
| Yayın | Cloudflare Pages, `main` branch'ine push ile otomatik build |

## Proje yapısı

```
src/
  pages/        her araç kendi klasöründe (takvim, sinema, kitaplik, money, chat, ...)
  components/   ortak arayüz bileşenleri, korumalı yönlendirme
  cloudSync.ts  Firestore senkronu, çakışma birleştirme, yedekleme
  auth.tsx      giriş, kayıt, e-posta doğrulama, hesap silme
cloudflare/
  src/worker.js API proxy'si: kimlik doğrulama, istek sınırı, servis çağrıları
firestore.rules Firestore güvenlik kuralları
```

## Yerelde çalıştırma

```bash
npm install
npm run dev        # http://localhost:4173/app/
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
npx wrangler secret put GEMINI_API_KEY -c wrangler.toml   # diğer servis anahtarları da aynı şekilde
npx wrangler deploy -c wrangler.toml
```

## Lisans

Bu depo portfolyo amacıyla herkese açıktır. Tüm hakları saklıdır; kod izin alınmadan kopyalanamaz veya dağıtılamaz.
