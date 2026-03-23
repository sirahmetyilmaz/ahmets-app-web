import fs from 'node:fs';
import path from 'node:path';

import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, doc, getDoc, getFirestore, serverTimestamp, writeBatch } from 'firebase/firestore';

const CLOUD_SYNC_DESCRIPTORS = [
  { key: '@HomeScreen:goal', collectionId: 'home', docId: 'goal' },
  { key: '@HomeScreen:weeklyChecklist', collectionId: 'home', docId: 'weeklyChecklist' },
  { key: '@HomeScreen:countdownsArray', collectionId: 'home', docId: 'countdowns' },
  { key: '@HomeScreen:draft', collectionId: 'home', docId: 'draft' },
  { key: '@TakvimScreen:customEvents', collectionId: 'calendar', docId: 'customEvents' },
  { key: '@TakvimScreen:fixedAnnualEvents', collectionId: 'calendar', docId: 'fixedAnnualEvents' },
  { key: '@TakvimScreen:draft', collectionId: 'calendar', docId: 'draft' },
  { key: '@Settings:birthday', collectionId: 'settings', docId: 'birthday' },
  { key: '@CeviriScreen:learnedWords', collectionId: 'translation', docId: 'learnedWords' },
  { key: '@CeviriScreen:recentSearches', collectionId: 'translation', docId: 'recentSearches' },
  { key: '@AhmetGPT:chats', collectionId: 'chat', docId: 'sessions' },
  { key: '@AhmetGPT:currentChatId', collectionId: 'chat', docId: 'currentSession' },
  { key: '@TtsScreen:text', collectionId: 'tts', docId: 'text' },
  { key: '@TtsScreen:settings', collectionId: 'tts', docId: 'settings' },
  { key: '@AhmetApp:notesArray', collectionId: 'notes', docId: 'items' },
  { key: '@AhmetApp:notesTrash', collectionId: 'notes', docId: 'trash' },
  { key: '@Kitaplik:books', collectionId: 'library', docId: 'books' },
  { key: '@Kitaplik:draft', collectionId: 'library', docId: 'draft' },
  { key: '@OrtalamaApp:vizeYuzde', collectionId: 'average', docId: 'vizeYuzde' },
  { key: '@OrtalamaApp:finalYuzde', collectionId: 'average', docId: 'finalYuzde' },
  { key: '@OrtalamaApp:passingAverage', collectionId: 'average', docId: 'passingAverage' },
  { key: '@OrtalamaApp:minFinalGrade', collectionId: 'average', docId: 'minFinalGrade' },
  { key: '@MetinAnaliz:text', collectionId: 'analysis', docId: 'text' },
  { key: '@Cekilis:state', collectionId: 'draw', docId: 'state' },
  { key: '@Sinema:list', collectionId: 'cinema', docId: 'items' },
  { key: '@Sinema:draft', collectionId: 'cinema', docId: 'draft' },
  { key: '@Finance:krediKartiAsgariDraft', collectionId: 'finance', docId: 'creditCardMinimumDraft' },
  { key: '@Finance:krediKartiGecikmeDraft', collectionId: 'finance', docId: 'creditCardDelayDraft' },
  { key: '@Finance:taksitliNakitAvansDraft', collectionId: 'finance', docId: 'cashAdvanceDraft' },
];

const readEnvFile = () => {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return {};
  return fs.readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .filter((line) => !line.trim().startsWith('#'))
    .reduce((acc, line) => {
      const separatorIndex = line.indexOf('=');
      if (separatorIndex === -1) return acc;
      const key = line.slice(0, separatorIndex).trim();
      const value = line.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/g, '');
      acc[key] = value;
      return acc;
    }, {});
};

const getArgValue = (flag) => {
  const index = process.argv.findIndex((arg) => arg === flag);
  if (index === -1) return '';
  return process.argv[index + 1] || '';
};

const envFile = readEnvFile();
const env = { ...envFile, ...process.env };

const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (env.VITE_FIREBASE_APP_ID || '').trim(),
};

const email = (getArgValue('--email') || env.MIGRATION_EMAIL || env.FIREBASE_MIGRATION_EMAIL || '').trim();
const password = (getArgValue('--password') || env.MIGRATION_PASSWORD || env.FIREBASE_MIGRATION_PASSWORD || '').trim();

if (!Object.values(firebaseConfig).every(Boolean)) {
  console.error('Firebase yapılandırması eksik. .env içindeki VITE_FIREBASE_* alanlarını doldur.');
  process.exit(1);
}

if (!email || !password) {
  console.error('Kullanım: node scripts/migrate-appdata-to-collections.mjs --email <mail> --password <şifre>');
  process.exit(1);
}

const run = async () => {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);

  const credential = await signInWithEmailAndPassword(auth, email, password);
  const uid = credential.user.uid;
  const legacyRef = doc(db, 'users', uid, 'appData', 'main');
  const legacySnap = await getDoc(legacyRef);

  if (!legacySnap.exists()) {
    console.log('Eski appData/main kaydı bulunamadı, taşınacak veri yok.');
    return;
  }

  const legacyData = legacySnap.data()?.data;
  if (!legacyData || typeof legacyData !== 'object') {
    console.log('appData/main içinde taşınabilir veri bulunamadı.');
    return;
  }

  const batch = writeBatch(db);
  let migratedCount = 0;

  for (const descriptor of CLOUD_SYNC_DESCRIPTORS) {
    const value = legacyData[descriptor.key];
    if (typeof value !== 'string') continue;
    batch.set(
      doc(db, 'users', uid, descriptor.collectionId, descriptor.docId),
      {
        key: descriptor.key,
        value,
        migratedFrom: 'appData/main',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    migratedCount += 1;
  }

  batch.set(
    doc(db, 'users', uid, 'appMeta', 'migrationStatus'),
    {
      migratedAt: serverTimestamp(),
      migratedBy: 'scripts/migrate-appdata-to-collections.mjs',
      migratedCount,
      sourcePath: `users/${uid}/appData/main`,
      schemaVersion: 2,
    },
    { merge: true }
  );

  batch.set(
    doc(db, 'users', uid, 'appMeta', 'legacyAppDataBackup'),
    {
      data: legacyData,
      migratedAt: serverTimestamp(),
      sourcePath: `users/${uid}/appData/main`,
    },
    { merge: true }
  );

  batch.set(
    doc(collection(db, 'users', uid, 'appMeta', 'snapshotHistory')),
    {
      data: legacyData,
      structuredData: Object.fromEntries(
        Object.entries(legacyData).map(([key, value]) => {
          try {
            return [key, JSON.parse(value)];
          } catch {
            return [key, value];
          }
        })
      ),
      reason: 'legacy-appData-migration',
      schemaVersion: 2,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      sourcePath: `users/${uid}/appData/main`,
    }
  );

  await batch.commit();
  console.log(`Migrasyon tamamlandı. Kullanıcı: ${uid}, taşınan kayıt sayısı: ${migratedCount}`);
  console.log('Yeni yapıyı kontrol etmek için Firebase altında users/{uid} koleksiyonlarını inceleyebilirsin.');
};

run().catch((error) => {
  console.error('Migrasyon başarısız oldu.');
  console.error(error);
  process.exit(1);
});
