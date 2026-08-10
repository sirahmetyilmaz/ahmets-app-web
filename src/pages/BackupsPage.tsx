import { useEffect, useRef, useState, type ChangeEvent } from 'react';

import { useAuth } from '../authContext';
import {
  createManagedLocalSnapshot,
  createRestorableBackup,
  fetchRestorableBackups,
  fetchRestorableBackupSnapshot,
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

type RestorePreview = {
  title: string;
  reason: string;
  snapshot: StorageSnapshot;
  comparison: SnapshotComparison;
};

const COUNT_LABELS: [string, string][] = [
  ['@Sinema:list', 'Sinema'],
  ['@Kitaplik:books', 'Kitaplik'],
  ['@HomeScreen:weeklyChecklist', 'Checklist'],
  ['@TakvimScreen:customEvents', 'Takvim'],
  ['@AhmetApp:notesArray', 'Notlar'],
  ['@CeviriScreen:learnedWords', 'Kelimeler'],
  ['@AhmetGPT:chats', 'Sohbetler'],
  ['@Archive:items', 'Arsiv'],
];

const downloadSnapshot = (backupId: string, snapshot: Record<string, string>) => {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `ahmets-app-yedek-${backupId}.json`;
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

export function BackupsPage() {
  const { user, syncNow, getSyncCenterSnapshot, lastSyncAt, pendingSyncCount, isOnline } = useAuth();
  const [backups, setBackups] = useState<RestorableBackupSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncCenterLoading, setSyncCenterLoading] = useState(false);
  const [syncCenter, setSyncCenter] = useState<{ checkedAt: number; entries: SyncDecisionEntry[] } | null>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [status, setStatus] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const getErrorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

  const loadBackups = async () => {
    if (!user) return;
    setLoading(true);
    try {
      setBackups(await fetchRestorableBackups(user.uid));
      setStatus('');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Yedekler okunamadı.'));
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
        setStatus('Yedeklenecek veri bulunamadi.');
        return;
      }
      await createRestorableBackup(user.uid, snapshot, 'manual-local-backup');
      await loadBackups();
      setStatus('Manuel yedek olusturuldu.');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Manuel yedek oluşturulamadı.'));
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async (backup: RestorableBackupSummary) => {
    if (!user) return;
    setLoading(true);
    try {
      const snapshot = await fetchRestorableBackupSnapshot(user.uid, backup.id);
      downloadSnapshot(backup.id, snapshot);
      setStatus('Yedek indirildi.');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Yedek indirilemedi.'));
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
      setStatus('Yedek doğrulandı. Geri yüklemeden önce değişiklikleri inceleyin.');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Yedek karşılaştırılamadı.'));
    } finally {
      setLoading(false);
    }
  };

  const confirmRestore = async () => {
    if (!user || !restorePreview) return;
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
      setStatus('Yedek geri yüklendi.');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Yedek geri yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  };

  const loadSyncCenter = async () => {
    setSyncCenterLoading(true);
    try {
      setSyncCenter(await getSyncCenterSnapshot());
      setStatus('Senkron durumu kontrol edildi.');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Senkron durumu okunamadı.'));
    } finally {
      setSyncCenterLoading(false);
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
      setStatus('Dosya yedeği doğrulandı. Geri yüklemeden önce değişiklikleri inceleyin.');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Yedek dosyası içe aktarılamadı.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="backup-page">
      <div className="card">
        <div className="card-title-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3>Veri Guvenligi</h3>
            <p className="muted">Firestore icinde geri yuklenebilir tam yedekler tutulur.</p>
          </div>
          <div className="row wrap">
            <input ref={importInputRef} type="file" accept="application/json,.json" hidden onChange={(event) => void handleImport(event)} />
            <button className="secondary-btn" type="button" onClick={() => void loadBackups()} disabled={loading}>Yenile</button>
            <button className="secondary-btn" type="button" onClick={() => importInputRef.current?.click()} disabled={loading}>Dosyadan Yükle</button>
            <button className="primary-btn" type="button" onClick={() => void handleManualBackup()} disabled={loading}>Manuel Yedek Al</button>
          </div>
        </div>
        {status ? <p className="muted">{status}</p> : null}
      </div>

      <div className="card sync-center-card">
        <div className="card-title-row backup-section-head">
          <div>
            <h3>Senkron Merkezi</h3>
            <p className="muted">Cihaz ile bulut farklıysa hangi kopyanın korunacağını burada görebilirsiniz.</p>
          </div>
          <button className="secondary-btn" type="button" onClick={() => void loadSyncCenter()} disabled={syncCenterLoading || !isOnline}>
            {syncCenterLoading ? 'Kontrol ediliyor...' : 'Şimdi Kontrol Et'}
          </button>
        </div>
        <div className="sync-center-summary">
          <span className={isOnline ? 'sync-summary-chip ok' : 'sync-summary-chip warning'}>{isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}</span>
          <span className={pendingSyncCount ? 'sync-summary-chip warning' : 'sync-summary-chip ok'}>{pendingSyncCount ? `${pendingSyncCount} bekleyen değişiklik` : 'Bekleyen değişiklik yok'}</span>
          <span className="sync-summary-chip">{lastSyncAt ? `Son senkron: ${new Date(lastSyncAt).toLocaleString('tr-TR')}` : 'Henüz senkron yok'}</span>
        </div>
        {syncCenter ? (
          <>
            <p className="muted">Son kontrol: {new Date(syncCenter.checkedAt).toLocaleString('tr-TR')}</p>
            {syncCenter.entries.some((entry) => entry.decision !== 'same') ? (
              <div className="sync-decision-list">
                {syncCenter.entries.filter((entry) => entry.decision !== 'same').map((entry) => (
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
            ) : (
              <div className="backup-empty-state">Cihaz ve buluttaki tüm kayıtlar uyumlu.</div>
            )}
            <p className="muted">{syncCenter.entries.filter((entry) => entry.decision === 'same').length} veri bölümü aynı durumda.</p>
          </>
        ) : (
          <p className="muted">Kontrol yalnızca bu düğmeye bastığınızda Firestore verilerini okur; kendiliğinden değişiklik yapmaz.</p>
        )}
      </div>

      {restorePreview ? (
        <div className="card restore-preview-card" role="dialog" aria-labelledby="restore-preview-title">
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
              onClick={() => void confirmRestore()}
              disabled={loading || restorePreview.comparison.entries.every((entry) => entry.status === 'unchanged')}
            >
              {loading ? 'Geri yükleniyor...' : 'Değişiklikleri Uygula'}
            </button>
          </div>
        </div>
      ) : null}

      <div className="backup-grid">
        {backups.map((backup) => (
          <div className="card backup-card" key={backup.id}>
            <div className="backup-card-head">
              <div>
                <strong>{backup.createdAtLabel}</strong>
                <div className="muted">{backup.reason}</div>
              </div>
              <span className="chip">{formatBytes(backup.approxBytes)}</span>
              <span className="chip">{backup.hasChecksum ? 'Doğrulamalı' : 'Eski yedek'}</span>
            </div>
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
        ))}
        {!loading && backups.length === 0 ? (
          <div className="card">
            <h3>Henuz yedek yok</h3>
            <p className="muted">Ilk manuel yedegi buradan alabilirsin. Otomatik yedekler sync oncesinde olusur.</p>
          </div>
        ) : null}
      </div>

      <div className="card">
        <h3>Firestore Duzeni</h3>
        <div className="backup-structure-grid">
          <div>
            <strong>Aktif veriler</strong>
            <p className="muted">home, calendar, cinema, library, notes, draw, chat gibi arac koleksiyonlari.</p>
          </div>
          <div>
            <strong>Geri yuklenebilir yedekler</strong>
            <p className="muted">backups koleksiyonu tam yedekleri; keyVersions her yazim oncesi eski kaydi tutar.</p>
          </div>
          <div>
            <strong>Eski kurtarma izleri</strong>
            <p className="muted">appData/main ve appMeta/snapshotBackup yeni ana yedek alani degil; sadece eski kaynak olarak okunur.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
