import { useEffect, useState } from 'react';

import { useAuth } from '../auth';
import {
  createManagedLocalSnapshot,
  createRestorableBackup,
  fetchRestorableBackups,
  fetchRestorableBackupSnapshot,
  hasSnapshotData,
  restoreSnapshotToCloud,
  writeManagedLocalSnapshot,
  clearManagedLocalSnapshot,
  type RestorableBackupSummary,
} from '../cloudSync';

const COUNT_LABELS: Array<[string, string]> = [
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
  anchor.download = `recto-yedek-${backupId}.json`;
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
  const { user, syncNow } = useAuth();
  const [backups, setBackups] = useState<RestorableBackupSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');

  const loadBackups = async () => {
    if (!user) return;
    setLoading(true);
    try {
      setBackups(await fetchRestorableBackups(user.uid));
      setStatus('');
    } catch {
      setStatus('Yedekler okunamadi.');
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
    } catch {
      setStatus('Manuel yedek olusturulamadi.');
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
    } catch {
      setStatus('Yedek indirilemedi.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async (backup: RestorableBackupSummary) => {
    if (!user) return;
    const confirmed = window.confirm(`${backup.createdAtLabel} tarihli yedek geri yuklenecek. Mevcut durum once yedeklenecek. Devam edilsin mi?`);
    if (!confirmed) return;

    setLoading(true);
    try {
      const snapshot = await fetchRestorableBackupSnapshot(user.uid, backup.id);
      await restoreSnapshotToCloud(user.uid, snapshot, `restore-${backup.id}`);
      clearManagedLocalSnapshot();
      writeManagedLocalSnapshot(snapshot);
      await syncNow();
      await loadBackups();
      setStatus('Yedek geri yuklendi.');
    } catch {
      setStatus('Yedek geri yuklenemedi.');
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
            <button className="secondary-btn" type="button" onClick={() => void loadBackups()} disabled={loading}>Yenile</button>
            <button className="primary-btn" type="button" onClick={() => void handleManualBackup()} disabled={loading}>Manuel Yedek Al</button>
          </div>
        </div>
        {status ? <p className="muted">{status}</p> : null}
      </div>

      <div className="backup-grid">
        {backups.map((backup) => (
          <div className="card backup-card" key={backup.id}>
            <div className="backup-card-head">
              <div>
                <strong>{backup.createdAtLabel}</strong>
                <div className="muted">{backup.reason}</div>
              </div>
              <span className="chip">{formatBytes(backup.approxBytes)}</span>
            </div>
            <div className="backup-count-grid">
              <div><span>Anahtar</span><strong>{backup.keyCount}</strong></div>
              {COUNT_LABELS.map(([key, label]) => (
                <div key={key}><span>{label}</span><strong>{backup.counts[key] ?? 0}</strong></div>
              ))}
            </div>
            <div className="card-actions">
              <button className="secondary-btn" type="button" onClick={() => void handleDownload(backup)} disabled={loading}>Indir</button>
              <button className="primary-btn" type="button" onClick={() => void handleRestore(backup)} disabled={loading}>Geri Yukle</button>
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
