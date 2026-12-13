import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';

import { useAuth } from '../authContext';
import {
  createManagedLocalSnapshot,
  createRestorableBackup,
  fetchRestorableBackups,
  fetchRestorableBackupSnapshot,
  getStorageKeyLabel,
  hasSnapshotData,
  restoreSnapshotToCloud,
  validateStorageSnapshot,
  writeManagedLocalSnapshot,
  clearManagedLocalSnapshot,
  compareStorageSnapshots,
  type RestorableBackupSummary,
  type SnapshotComparison,
  type StorageSnapshot,
  type SyncDecisionEntry,
} from '../cloudSync';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';

type RestorePreview = {
  title: string;
  reason: string;
  snapshot: StorageSnapshot;
  comparison: SnapshotComparison;
};

const COUNT_LABELS: [string, string][] = [
  ['@Sinema:list', 'Sinema'],
  ['@Kitaplik:books', 'Kitaplık'],
  ['@Games:list', 'Oyunlar'],
  ['@HomeScreen:weeklyChecklist', 'Kontrol listesi'],
  ['@TakvimScreen:customEvents', 'Takvim'],
  ['@AhmetApp:notesArray', 'Notlar'],
  ['@CeviriScreen:learnedWords', 'Kelimeler'],
  ['@AhmetGPT:chats', 'Sohbetler'],
  ['@Archive:items', 'Arşiv'],
];

// ---------------------------------------------------------------------------------------------
// Backup reason labels — ONE table, identical in the mobile app (app/tools/yedekler.tsx).
// Covers every reason code written by either app's sync engine; unknown codes show the raw code.
// ---------------------------------------------------------------------------------------------
const BACKUP_REASON_LABELS: Record<string, [string, string]> = {
  'manual-local-backup': ['Manuel yedek', 'Manual backup'],
  'manual-restore': ['Manuel geri yükleme', 'Manual restore'],
  backup: ['Yedek', 'Backup'],
  'pre-upload': ['Buluta yükleme öncesi otomatik yedek', 'Automatic backup before upload'],
  'pre-cloud-hydration-local': ['Buluttan veri almadan önce cihaz yedeği', 'Device backup before cloud download'],
  'pre-hydration-shrink': ['Veri azalmasına karşı koruma yedeği', 'Safety backup against data shrink'],
  'legacy-appData-migration': ['Eski veri düzeninden taşıma yedeği', 'Legacy data migration backup'],
  'storage-set': ['Değişiklik sonrası otomatik yedek', 'Automatic backup after a change'],
  'storage-change': ['Değişiklik sonrası otomatik yedek', 'Automatic backup after a change'],
  'storage-remove': ['Silme sonrası otomatik yedek', 'Automatic backup after a removal'],
  'follow-up': ['Ardışık senkron sırasında otomatik yedek', 'Automatic backup during a follow-up sync'],
  'post-hydration': ['Buluttan veri aldıktan sonra otomatik yedek', 'Automatic backup after cloud download'],
  'visibility-hidden': ['Sekme arka plana alınırken otomatik yedek', 'Automatic backup when the tab was hidden'],
  'app-background-sync': ['Uygulama arka plana alınırken otomatik yedek', 'Automatic backup when the app went to background'],
  'logout-flush': ['Çıkış yapmadan önce otomatik yedek', 'Automatic backup before signing out'],
  'logout-sync': ['Çıkış yapmadan önce otomatik yedek', 'Automatic backup before signing out'],
  'initial-seed': ['İlk senkron yedeği', 'Initial sync backup'],
  'initial-seed-after-user-change': ['Hesap değişikliği sonrası ilk senkron yedeği', 'Initial sync backup after account change'],
  'seed-from-guest-local': ['Misafir verisiyle ilk senkron yedeği', 'Initial sync backup from guest data'],
  'pending-local-sync': ['Bekleyen değişiklikler senkronlanırken otomatik yedek', 'Automatic backup while syncing pending changes'],
  'merge-local-with-cloud': ['Cihaz ve bulut birleştirilirken otomatik yedek', 'Automatic backup while merging device and cloud'],
  'merge-guest-local-with-cloud': ['Misafir verisi bulutla birleştirilirken otomatik yedek', 'Automatic backup while merging guest data with cloud'],
  'transaction-pre-write': ['Yazma öncesi otomatik yedek', 'Automatic backup before a write'],
};
const PRE_RESTORE_LABEL: [string, string] = ['Geri yüklemeden önce alınan bulut yedeği', 'Cloud backup taken before a restore'];
const DEVICE_SAFETY_LABEL: [string, string] = ['Geri yüklemeden önce alınan cihaz güvenlik yedeği', 'Device safety backup taken before a restore'];
const RESTORE_LABEL: [string, string] = ['Yedekten geri yükleme', 'Restore from backup'];
const IMPORT_LABEL: [string, string] = ['Dosyadan içe aktarma', 'Import from file'];

const formatBackupReason = (reason: string, language: 'tr' | 'en' = 'tr'): string => {
  const pick = (pair: [string, string]) => (language === 'en' ? pair[1] : pair[0]);
  const code = (reason || '').trim();
  if (!code) return pick(BACKUP_REASON_LABELS.backup);
  if (BACKUP_REASON_LABELS[code]) return pick(BACKUP_REASON_LABELS[code]);
  const inner = (base: string) => {
    if (BACKUP_REASON_LABELS[base]) return pick(BACKUP_REASON_LABELS[base]);
    if (base.startsWith('restore-')) return pick(RESTORE_LABEL);
    if (base.startsWith('external-import')) return pick(IMPORT_LABEL);
    return base;
  };
  if (code.endsWith('-pre-restore')) return `${pick(PRE_RESTORE_LABEL)} (${inner(code.slice(0, -'-pre-restore'.length))})`;
  if (code.endsWith('-device-safety')) return `${pick(DEVICE_SAFETY_LABEL)} (${inner(code.slice(0, -'-device-safety'.length))})`;
  if (code.startsWith('restore-')) return pick(RESTORE_LABEL);
  if (code.startsWith('external-import')) return pick(IMPORT_LABEL);
  return code;
};

/** Same rule as the sync engine's retention: these are kept separately from automatic backups. */
const isProtectedBackup = (reason: string) =>
  reason.includes('manual') || reason.includes('restore') || reason.includes('migration') || reason.includes('import');

/** Backup ids start with the UTC creation time (yyyyMMddHHmmss-xxxxxx). */
const getBackupDate = (backup: RestorableBackupSummary) => {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/.exec(backup.id);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6])));
  return Number.isNaN(date.getTime()) ? null : date;
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

const getDayLabel = (date: Date | null) => {
  if (!date) return 'Tarihi bilinmeyen';
  const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (days === 0) return 'Bugün';
  if (days === 1) return 'Dün';
  return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
};

const getDaysAgoLabel = (date: Date) => {
  const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (days <= 0) return 'bugün';
  if (days === 1) return 'dün';
  return `${days} gün önce`;
};

const formatSnapshotStamp = () => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
};

const downloadSnapshot = (fileId: string, snapshot: Record<string, string>) => {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `ahmets-app-yedek-${fileId}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

const formatBytes = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return '0 KB';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
};

/** What a backup contains compared to the next older one (keyCount === changedKeys means "everything"). */
const describeBackupChanges = (backup: RestorableBackupSummary, older: RestorableBackupSummary | undefined) => {
  const changed = backup.changedKeys || [];
  if (changed.length > 0 && changed.length < backup.keyCount) {
    const labels = changed.map(getStorageKeyLabel);
    const shown = labels.slice(0, 3).join(', ');
    return `${shown}${labels.length > 3 ? ` +${labels.length - 3}` : ''} değişti`;
  }
  if (!older) return null;
  const keys = new Set([...Object.keys(backup.counts || {}), ...Object.keys(older.counts || {})]);
  const diffs: string[] = [];
  keys.forEach((key) => {
    const delta = (backup.counts?.[key] ?? 0) - (older.counts?.[key] ?? 0);
    if (delta) diffs.push(`${getStorageKeyLabel(key)} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}`);
  });
  if (!diffs.length) return 'Önceki yedeğe göre kayıt sayıları aynı';
  return `Önceki yedeğe göre: ${diffs.slice(0, 3).join(' · ')}${diffs.length > 3 ? ` +${diffs.length - 3}` : ''}`;
};

type BackupFilter = 'all' | 'protected' | 'automatic';

export function BackupsPage() {
  const { user, syncNow, syncing, getSyncCenterSnapshot, lastSyncAt, pendingSyncCount, isOnline } = useAuth();
  const { showToast } = useToast();
  const [backups, setBackups] = useState<RestorableBackupSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [syncCenterLoading, setSyncCenterLoading] = useState(false);
  const [syncCenter, setSyncCenter] = useState<{ checkedAt: number; entries: SyncDecisionEntry[] } | null>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [confirmRemovalOpen, setConfirmRemovalOpen] = useState(false);
  const [filter, setFilter] = useState<BackupFilter>('all');
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const restorePreviewRef = useRef<HTMLDivElement | null>(null);

  // Bring the restore preview into view when it opens (it renders above the backup list).
  useEffect(() => {
    if (restorePreview) restorePreviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [restorePreview]);

  const getErrorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

  const notifyError = (error: unknown, fallback: string) => showToast({ message: getErrorMessage(error, fallback), tone: 'error' });

  const loadBackups = async () => {
    if (!user) return;
    setLoading(true);
    try {
      setBackups(await fetchRestorableBackups(user.uid));
      setLoadError('');
    } catch (error) {
      setLoadError(getErrorMessage(error, 'Yedekler okunamadı.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBackups();
  }, [user]);

  const handleManualBackup = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const snapshot = createManagedLocalSnapshot();
      if (!hasSnapshotData(snapshot)) {
        showToast({ message: 'Yedeklenecek veri bulunamadı.' });
        return;
      }
      await createRestorableBackup(user.uid, snapshot, 'manual-local-backup');
      await loadBackups();
      showToast({ message: 'Manuel yedek oluşturuldu.', tone: 'success' });
    } catch (error) {
      notifyError(error, 'Manuel yedek oluşturulamadı.');
    } finally {
      setLoading(false);
    }
  };

  /** Exports what is on this device right now; works offline and does not create a cloud backup. */
  const handleExportCurrent = () => {
    try {
      const snapshot = createManagedLocalSnapshot();
      if (!hasSnapshotData(snapshot)) {
        showToast({ message: 'Dışa aktarılacak veri bulunamadı.' });
        return;
      }
      downloadSnapshot(`cihaz-${formatSnapshotStamp()}`, snapshot);
      showToast({ message: 'Bu cihazdaki veriler .json dosyası olarak indirildi.', tone: 'success' });
    } catch (error) {
      notifyError(error, 'Veriler dışa aktarılamadı.');
    }
  };

  const handleDownload = async (backup: RestorableBackupSummary) => {
    if (!user) return;
    setLoading(true);
    try {
      const snapshot = await fetchRestorableBackupSnapshot(user.uid, backup.id);
      downloadSnapshot(backup.id, snapshot);
      showToast({ message: 'Yedek indirildi.', tone: 'success' });
    } catch (error) {
      notifyError(error, 'Yedek indirilemedi.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async (backup: RestorableBackupSummary) => {
    if (!user) return;
    setLoading(true);
    try {
      const snapshot = await fetchRestorableBackupSnapshot(user.uid, backup.id);
      setRestorePreview({
        title: `${backup.createdAtLabel} tarihli yedek`,
        reason: `restore-${backup.id}`,
        snapshot,
        comparison: compareStorageSnapshots(createManagedLocalSnapshot(), snapshot),
      });
    } catch (error) {
      notifyError(error, 'Yedek karşılaştırılamadı.');
    } finally {
      setLoading(false);
    }
  };

  const removedEntries = restorePreview ? restorePreview.comparison.entries.filter((entry) => entry.status === 'removed') : [];

  const confirmRestore = async () => {
    if (!user || !restorePreview) return;
    setConfirmRemovalOpen(false);
    setLoading(true);
    try {
      const currentDeviceSnapshot = createManagedLocalSnapshot();
      if (hasSnapshotData(currentDeviceSnapshot)) {
        await createRestorableBackup(user.uid, currentDeviceSnapshot, `${restorePreview.reason}-device-safety`);
      }
      await restoreSnapshotToCloud(user.uid, restorePreview.snapshot, restorePreview.reason);
      clearManagedLocalSnapshot();
      writeManagedLocalSnapshot(restorePreview.snapshot);
      setRestorePreview(null);
      await syncNow();
      await loadBackups();
      showToast({ message: 'Yedek geri yüklendi. Önceki durumun güvenlik yedeği listede duruyor.', tone: 'success' });
    } catch (error) {
      notifyError(error, 'Yedek geri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  };

  const requestRestore = () => {
    if (!restorePreview) return;
    if (removedEntries.length > 0) {
      setConfirmRemovalOpen(true);
      return;
    }
    void confirmRestore();
  };

  const loadSyncCenter = async () => {
    setSyncCenterLoading(true);
    try {
      setSyncCenter(await getSyncCenterSnapshot());
    } catch (error) {
      notifyError(error, 'Senkron durumu okunamadı.');
    } finally {
      setSyncCenterLoading(false);
    }
  };

  const handleSyncNow = async () => {
    try {
      await syncNow();
      showToast({ message: 'Senkron çalıştırıldı. Güncel durum yukarıdaki etiketlerde.' });
      if (syncCenter) void loadSyncCenter();
    } catch (error) {
      notifyError(error, 'Senkron başarısız oldu.');
    }
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !user) return;

    setLoading(true);
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error("Seçilen dosya geçerli bir Ahmet's App yedeği değil.");
      }
      const snapshot = validateStorageSnapshot(parsed as StorageSnapshot);
      if (!hasSnapshotData(snapshot)) throw new Error('Seçilen yedek boş.');
      setRestorePreview({
        title: file.name,
        reason: `external-import-${Date.now()}`,
        snapshot,
        comparison: compareStorageSnapshots(createManagedLocalSnapshot(), snapshot),
      });
    } catch (error) {
      notifyError(error instanceof SyntaxError ? new Error('Dosya okunamadı: geçerli bir JSON yedeği değil.') : error, 'Yedek dosyası içe aktarılamadı.');
    } finally {
      setLoading(false);
    }
  };

  const lastManualBackup = useMemo(() => backups.find((backup) => backup.reason === 'manual-local-backup'), [backups]);
  const lastManualDate = lastManualBackup ? getBackupDate(lastManualBackup) : null;
  const manualIsOld = lastManualDate ? Date.now() - lastManualDate.getTime() > 14 * 86_400_000 : true;
  const protectedCount = backups.filter((backup) => isProtectedBackup(backup.reason)).length;

  const groups = useMemo(() => {
    const result: { key: string; label: string; items: { backup: RestorableBackupSummary; older?: RestorableBackupSummary }[] }[] = [];
    backups.forEach((backup, index) => {
      const isProtected = isProtectedBackup(backup.reason);
      if (filter === 'protected' && !isProtected) return;
      if (filter === 'automatic' && isProtected) return;
      const date = getBackupDate(backup);
      const key = date ? String(startOfDay(date)) : 'unknown';
      const entry = { backup, older: backups[index + 1] };
      const last = result[result.length - 1];
      if (last && last.key === key) last.items.push(entry);
      else result.push({ key, label: getDayLabel(date), items: [entry] });
    });
    return result;
  }, [backups, filter]);

  const differingEntries = syncCenter ? syncCenter.entries.filter((entry) => entry.decision !== 'same') : [];

  return (
    <section className="backup-page">
      <div className="card backup-hero-card">
        <div className="backup-section-head">
          <div>
            <h3>Veri Güvenliği</h3>
            <p className="muted">Verilerinin geri yüklenebilir tam yedekleri bulutta saklanır. İstediğin zaman manuel yedek alabilir, indirebilir ya da geri yükleyebilirsin.</p>
          </div>
        </div>
        <div className="backup-status-chips">
          <span className={manualIsOld ? 'sync-summary-chip warning' : 'sync-summary-chip ok'}>
            {lastManualDate ? `Son manuel yedek: ${getDaysAgoLabel(lastManualDate)}` : lastManualBackup ? 'Son manuel yedek: tarih bilinmiyor' : 'Henüz manuel yedek yok'}
          </span>
          <span className="sync-summary-chip">{backups.length} yedek · {protectedCount} korunan</span>
        </div>
        <div className="backup-hero-actions">
          <input ref={importInputRef} type="file" accept="application/json,.json,text/plain" hidden onChange={(event) => void handleImport(event)} />
          <button className="primary-btn" type="button" onClick={() => void handleManualBackup()} disabled={loading || !isOnline}>Manuel Yedek Al</button>
          <button className="secondary-btn" type="button" onClick={handleExportCurrent} title="Bu cihazdaki veriyi doğrudan .json olarak indirir (internet gerekmez, bulutta yedek oluşturmaz).">Şimdiki Veriyi Dışa Aktar</button>
          <button className="secondary-btn" type="button" onClick={() => importInputRef.current?.click()} disabled={loading}>Dosyadan Yükle</button>
          <button className="secondary-btn" type="button" onClick={() => void loadBackups()} disabled={loading}>Yenile</button>
        </div>
        {loadError ? <p className="backup-error" role="alert">{loadError}</p> : null}
        <div className="backup-retention-note">
          <strong>Yedekler nasıl saklanır?</strong>
          <p>
            Otomatik yedeklerin en yeni <b>30</b> tanesi, <b>korunan</b> yedeklerin (manuel, geri yükleme öncesi güvenlik ve dosyadan içe aktarma) en yeni <b>20</b> tanesi
            ayrı ayrı tutulur. Sık alınan otomatik yedekler korunan yedeklerini silemez.
          </p>
        </div>
      </div>

      <div className="card sync-center-card">
        <div className="card-title-row backup-section-head">
          <div>
            <h3>Senkron Merkezi</h3>
            <p className="muted">Cihaz ile bulut farklıysa hangi kopyanın korunacağını burada görebilirsiniz.</p>
          </div>
          <div className="backup-sync-actions">
            <button className="secondary-btn" type="button" onClick={() => void loadSyncCenter()} disabled={syncCenterLoading || !isOnline}>
              {syncCenterLoading ? 'Kontrol ediliyor...' : 'Şimdi Kontrol Et'}
            </button>
            <button className="primary-btn" type="button" onClick={() => void handleSyncNow()} disabled={syncing || !isOnline}>
              {syncing ? 'Senkronlanıyor...' : 'Şimdi Senkronla'}
            </button>
          </div>
        </div>
        <div className="sync-center-summary">
          <span className={isOnline ? 'sync-summary-chip ok' : 'sync-summary-chip warning'}>{isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}</span>
          <span className={pendingSyncCount ? 'sync-summary-chip warning' : 'sync-summary-chip ok'}>{pendingSyncCount ? `${pendingSyncCount} bekleyen değişiklik` : 'Bekleyen değişiklik yok'}</span>
          <span className="sync-summary-chip">{lastSyncAt ? `Son senkron: ${new Date(lastSyncAt).toLocaleString('tr-TR')}` : 'Henüz senkron yok'}</span>
        </div>
        {syncCenter ? (
          <>
            <p className="muted">Son kontrol: {new Date(syncCenter.checkedAt).toLocaleString('tr-TR')}</p>
            {differingEntries.length ? (
              <>
                <div className="sync-legend" aria-label="Renk açıklaması">
                  <span className="sync-legend-item device">Cihazdaki kopya korunur (buluta gönderilir)</span>
                  <span className="sync-legend-item cloud">Buluttaki kopya korunur (cihaza alınır)</span>
                </div>
                <div className="sync-decision-list">
                  {differingEntries.map((entry) => (
                    <div className={`sync-decision-row ${entry.decision}`} key={entry.key}>
                      <div>
                        <strong>{entry.label}</strong>
                        <p>{entry.detail}</p>
                      </div>
                      <div className="sync-decision-counts">
                        <span>Cihaz: {entry.deviceCount ?? 'metin'}</span>
                        <span>Bulut: {entry.cloudCount ?? 'metin'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="backup-empty-state">Cihaz ve buluttaki tüm kayıtlar uyumlu.</div>
            )}
            <p className="muted">{syncCenter.entries.filter((entry) => entry.decision === 'same').length} veri bölümü aynı durumda.</p>
          </>
        ) : (
          <p className="muted">"Şimdi Kontrol Et" yalnızca buluttaki verileri okur; kendiliğinden değişiklik yapmaz. "Şimdi Senkronla" bekleyen değişiklikleri hemen gönderir.</p>
        )}
      </div>

      {restorePreview ? (
        <div className="card restore-preview-card" role="region" aria-labelledby="restore-preview-title" ref={restorePreviewRef}>
          <div className="backup-section-head">
            <div>
              <span className="restore-preview-kicker">Geri yükleme ön izlemesi</span>
              <h3 id="restore-preview-title">{restorePreview.title}</h3>
              <p className="muted">Mevcut durum geri yükleme başlamadan önce ayrıca yedeklenecek.</p>
            </div>
            <button className="secondary-btn" type="button" onClick={() => setRestorePreview(null)} disabled={loading}>Kapat</button>
          </div>
          <div className="restore-summary-grid">
            <div><span>Eklenecek</span><strong>{restorePreview.comparison.addedCount}</strong></div>
            <div><span>Değişecek</span><strong>{restorePreview.comparison.changedCount}</strong></div>
            <div className={restorePreview.comparison.removedCount ? 'danger' : ''}><span>Silinecek</span><strong>{restorePreview.comparison.removedCount}</strong></div>
            <div><span>Aynı kalacak</span><strong>{restorePreview.comparison.unchangedCount}</strong></div>
          </div>
          <div className="restore-change-list">
            {restorePreview.comparison.entries.filter((entry) => entry.status !== 'unchanged').map((entry) => (
              <div className={`restore-change-row ${entry.status}`} key={entry.key}>
                <strong>{entry.label}</strong>
                <span>{entry.currentCount ?? 'metin'} → {entry.targetCount ?? 'metin'}</span>
                <span>{entry.status === 'added' ? 'Eklenecek' : entry.status === 'removed' ? 'Silinecek' : 'Değişecek'}</span>
              </div>
            ))}
            {restorePreview.comparison.entries.every((entry) => entry.status === 'unchanged') ? (
              <div className="backup-empty-state">Bu yedek mevcut verilerle tamamen aynı.</div>
            ) : null}
          </div>
          <div className="card-actions restore-preview-actions">
            <button className="secondary-btn" type="button" onClick={() => setRestorePreview(null)} disabled={loading}>Vazgeç</button>
            <button
              className="primary-btn"
              type="button"
              onClick={requestRestore}
              disabled={loading || restorePreview.comparison.entries.every((entry) => entry.status === 'unchanged')}
            >
              {loading ? 'Geri yükleniyor...' : 'Değişiklikleri Uygula'}
            </button>
          </div>
        </div>
      ) : null}

      <div className="backup-list-head">
        <h3>Yedekler</h3>
        <div className="chips-row filter-chip-row" role="group" aria-label="Yedek türü">
          {([['all', 'Tümü'], ['protected', 'Manuel / korunan'], ['automatic', 'Otomatik']] as [BackupFilter, string][]).map(([value, label]) => (
            <button key={value} type="button" className={filter === value ? 'filter-chip active' : 'filter-chip'} aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {groups.map((group) => (
        <div key={group.key} className="backup-day-group">
          <div className="backup-day-head">{group.label} <span>{group.items.length}</span></div>
          <div className="backup-grid">
            {group.items.map(({ backup, older }) => {
              const isProtected = isProtectedBackup(backup.reason);
              const changes = describeBackupChanges(backup, older);
              return (
                <div className={isProtected ? 'card backup-card protected' : 'card backup-card'} key={backup.id}>
                  <div className="backup-card-head">
                    <div>
                      <strong>{backup.createdAtLabel}</strong>
                      <div className="muted" title={backup.reason}>{formatBackupReason(backup.reason)}</div>
                    </div>
                    <div className="backup-card-chips">
                      {isProtected ? <span className="chip backup-protected-chip" title="Otomatik yedekler bu yedeği silemez.">Korunan</span> : <span className="chip">Otomatik</span>}
                      <span className="chip">{formatBytes(backup.approxBytes)}</span>
                      <span className="chip">{backup.hasChecksum ? 'Doğrulamalı' : 'Eski yedek'}</span>
                    </div>
                  </div>
                  {changes ? <p className="backup-changes">{changes}</p> : null}
                  <div className="backup-count-grid">
                    <div><span>Anahtar</span><strong>{backup.keyCount}</strong></div>
                    {COUNT_LABELS.map(([key, label]) => (
                      <div key={key}><span>{label}</span><strong>{backup.counts[key] ?? 0}</strong></div>
                    ))}
                  </div>
                  <div className="card-actions">
                    <button className="secondary-btn" type="button" onClick={() => void handleDownload(backup)} disabled={loading}>İndir</button>
                    <button className="primary-btn" type="button" onClick={() => void handleRestore(backup)} disabled={loading}>Geri Yükle</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {!loading && backups.length === 0 ? (
        <div className="card">
          <h3>Henüz yedek yok</h3>
          <p className="muted">İlk manuel yedeği yukarıdaki "Manuel Yedek Al" düğmesiyle alabilirsin. Otomatik yedekler senkron öncesinde oluşturulur.</p>
        </div>
      ) : null}
      {!loading && backups.length > 0 && groups.length === 0 ? (
        <div className="backup-empty-state">Bu filtrede yedek yok.</div>
      ) : null}

      <details className="card backup-advanced">
        <summary><strong>Gelişmiş</strong> <span className="muted">— bulut veri düzeni (teknik bilgi)</span></summary>
        <h3 style={{ marginTop: 12 }}>Firestore Düzeni</h3>
        <div className="backup-structure-grid">
          <div>
            <strong>Aktif veriler</strong>
            <p className="muted">home, calendar, cinema, library, notes, draw, chat gibi araç koleksiyonları.</p>
          </div>
          <div>
            <strong>Geri yüklenebilir yedekler</strong>
            <p className="muted">backups koleksiyonu tam yedekleri tutar (30 otomatik + 20 korunan); keyVersions her yazım öncesi eski kaydı saklar.</p>
          </div>
          <div>
            <strong>Eski kurtarma izleri</strong>
            <p className="muted">appData/main ve appMeta/snapshotBackup artık ana yedek alanı değil; yalnızca eski kaynak olarak okunur.</p>
          </div>
        </div>
      </details>

      <Modal
        open={confirmRemovalOpen}
        title="Bazı bölümler silinecek"
        onClose={() => setConfirmRemovalOpen(false)}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setConfirmRemovalOpen(false)}>Vazgeç</button>
            <button type="button" className="danger-btn" onClick={() => void confirmRestore()}>Yine de Geri Yükle</button>
          </>
        }
      >
        <p>Bu yedekte olmadığı için şu bölümler cihazdan ve buluttan kaldırılacak:</p>
        <ul className="backup-removed-list">
          {removedEntries.map((entry) => (
            <li key={entry.key}><strong>{entry.label}</strong>{entry.currentCount !== null ? ` (${entry.currentCount} kayıt)` : ''}</li>
          ))}
        </ul>
        <p className="muted">Geri yüklemeden önce mevcut durumun güvenlik yedeği alınır; gerekirse oradan geri dönebilirsin.</p>
      </Modal>
    </section>
  );
}
