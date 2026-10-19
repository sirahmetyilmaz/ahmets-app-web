import { useState } from 'react';
import type { CekilisHistoryItem } from './cekilisState';

type Props = {
  history: CekilisHistoryItem[];
  /** Id of the draw whose wheel is still spinning (hidden until revealed). */
  hiddenId: string | null;
  locked: boolean;
  onRestore: (item: CekilisHistoryItem) => void;
  onToggleSaved: (id: string) => void;
  onRename: (id: string, label: string) => void;
  onDelete: (id: string) => void;
};

const formatDate = (timestamp: number) => {
  try {
    return new Date(timestamp).toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

export function CekilisHistoryList({ history, hiddenId, locked, onRestore, onToggleSaved, onRename, onDelete }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  if (history.length === 0) {
    return <p className="muted ck-empty-line">Henüz çekiliş yapılmadı. Yaptığın çekilişler burada listelenir; önemli olanları kaydedip adlandırabilirsin.</p>;
  }

  const commitRename = (id: string) => {
    onRename(id, draft);
    setEditingId(null);
  };

  return (
    <ul className="ck-history-list">
      {history.map((item) => {
        const winners = Array.isArray(item.winners) ? item.winners : [];
        const backups = Array.isArray(item.backups) ? item.backups : [];
        const hidden = item.id === hiddenId;
        const modeLabel = item.mode === 'wheel' ? 'Çark' : 'Normal';
        const title = item.label?.trim() || (hidden ? 'Çark dönüyor…' : winners.join(', ') || 'Kazanan yok');
        return (
          <li key={item.id} className={item.saved ? 'ck-history-row is-saved' : 'ck-history-row'}>
            <span className={item.mode === 'wheel' ? 'ck-history-mode wheel' : 'ck-history-mode'} aria-hidden="true">
              {item.mode === 'wheel' ? '◎' : '★'}
            </span>
            <div className="ck-history-main">
              {editingId === item.id ? (
                <form
                  className="ck-history-rename"
                  onSubmit={(event) => { event.preventDefault(); commitRename(item.id); }}
                >
                  <input
                    className="text-input home-input"
                    value={draft}
                    maxLength={60}
                    autoFocus
                    aria-label="Çekiliş adı"
                    placeholder="Örn. Cuma film gecesi"
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Escape') setEditingId(null); }}
                  />
                  <button type="submit" className="primary-btn home-btn slim">Kaydet</button>
                  <button type="button" className="secondary-btn home-btn slim" onClick={() => setEditingId(null)}>Vazgeç</button>
                </form>
              ) : (
                <>
                  <strong className="ck-history-title">{title}</strong>
                  <span className="ck-history-meta">
                    {modeLabel} · {formatDate(item.createdAt)} · {item.entryCount ?? 0} kişi
                    {item.label?.trim() && !hidden ? ` · Kazanan: ${winners.join(', ') || '—'}` : ''}
                    {backups.length && !hidden ? ` · Yedek: ${backups.join(', ')}` : ''}
                  </span>
                </>
              )}
            </div>
            {editingId === item.id ? null : (
              <div className="ck-history-actions">
                <button
                  type="button"
                  className="home-btn slim secondary-btn"
                  onClick={() => onRestore(item)}
                  disabled={locked}
                  title="Bu çekilişin katılımcı listesini geri yükle"
                >
                  Listeye al
                </button>
                <button
                  type="button"
                  className={item.saved ? 'home-icon-btn active' : 'home-icon-btn'}
                  onClick={() => onToggleSaved(item.id)}
                  aria-pressed={Boolean(item.saved)}
                  aria-label={item.saved ? 'Kaydı kaldır' : 'Kaydet'}
                  title={item.saved ? 'Kayıtlı (otomatik silinmez)' : 'Kaydet (otomatik silinmez)'}
                >
                  {item.saved ? '★' : '☆'}
                </button>
                <button
                  type="button"
                  className="home-icon-btn"
                  onClick={() => { setDraft(item.label || ''); setEditingId(item.id); }}
                  aria-label="Adlandır"
                  title="Adlandır"
                >
                  ✎
                </button>
                <button
                  type="button"
                  className="home-icon-btn subtle-danger"
                  onClick={() => onDelete(item.id)}
                  aria-label="Geçmişten sil"
                  title="Geçmişten sil"
                >
                  ×
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
