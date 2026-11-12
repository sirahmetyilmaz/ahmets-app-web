import { useState } from 'react';
import { Modal } from '../../components/Modal';
import {
  TTS_LIBRARY_MAX_BYTES, TTS_LIBRARY_WARN_BYTES, countWords, formatKilobytes, formatSpeed, getProgressPercent, normalizeSpeed,
  type TtsBookmark, type TtsLibraryItem,
} from './ttsCore';
import { BookmarkIcon } from './TtsIcons';

export type ResolvedBookmark = { bookmark: TtsBookmark; position: number; preview: string; percent: number };

type TtsLibraryPanelProps = {
  items: TtsLibraryItem[];
  writable: boolean;
  sizeBytes: number;
  activeId?: string;
  /** 'linked' = current text is this saved item, 'modified' = opened from it but edited, 'unsaved' = not in the library. */
  saveState: 'linked' | 'modified' | 'unsaved' | 'empty';
  bookmarks: ResolvedBookmark[];
  onSaveCurrent: () => void;
  onSaveAsNew: () => void;
  onOpen: (id: string) => void;
  /** Opens the item (if needed) from the very beginning and forgets its saved position. */
  onRestartItem: (id: string) => void;
  /** Live reading position of the open, linked text. */
  livePosition?: number;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onJumpBookmark: (position: number) => void;
  onDeleteBookmark: (id: string) => void;
};

const formatDate = (timestamp: number) => {
  try {
    return new Date(timestamp).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
};

export function TtsLibraryPanel(props: TtsLibraryPanelProps) {
  const { items, writable, sizeBytes, activeId, saveState, bookmarks, onSaveCurrent, onSaveAsNew, onOpen, onRestartItem, livePosition, onRename, onDelete, onJumpBookmark, onDeleteBookmark } = props;
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const sortedItems = [...items].sort((left, right) => right.updatedAt - left.updatedAt);
  const sizeTone = sizeBytes >= TTS_LIBRARY_WARN_BYTES ? 'warn' : '';

  const submitRename = () => {
    if (renameId && renameValue.trim()) onRename(renameId, renameValue.trim().slice(0, 120));
    setRenameId(null);
  };

  return (
    <div className="tts-side">
      <section className="card home-card tts-library-card" aria-labelledby="tts-library-title">
        <div className="home-card-head">
          <h2 className="home-card-title" id="tts-library-title">Kayıtlı metinler</h2>
          <span className={`tts-size-chip ${sizeTone}`} title="Senkron belge sınırı yaklaşık 900 KB">
            {formatKilobytes(sizeBytes)} / ~{formatKilobytes(TTS_LIBRARY_MAX_BYTES)}
          </span>
        </div>
        {!writable ? (
          <div className="warning">Kayıtlı metinler okunamadı. Veriyi korumak için kütüphanede değişiklik yapılmıyor.</div>
        ) : null}
        {sizeTone ? <p className="home-help-text tts-warn-text">Kütüphane büyüdü. Senkron sorunsuz kalsın diye eski metinleri silmeyi düşünün.</p> : null}
        <div className="home-form-actions">
          {saveState === 'linked' ? <span className="tts-saved-chip">Bu metin kayıtlı</span> : null}
          {saveState === 'modified' ? (
            <>
              <button type="button" className="primary-btn home-btn slim" onClick={onSaveCurrent} disabled={!writable}>Değişiklikleri kaydet</button>
              <button type="button" className="secondary-btn home-btn slim" onClick={onSaveAsNew} disabled={!writable}>Yeni olarak kaydet</button>
            </>
          ) : null}
          {saveState === 'unsaved' ? (
            <button type="button" className="primary-btn home-btn slim" onClick={onSaveAsNew} disabled={!writable}>Bu metni kaydet</button>
          ) : null}
        </div>
        {sortedItems.length ? (
          <ul className="tts-library-list">
            {sortedItems.map((item) => {
              const isActive = item.id === activeId;
              const isOpenLinked = isActive && saveState === 'linked';
              // The open text's live position is newer than the stored one (stored on pause/stop/switch).
              const itemPosition = isOpenLinked && livePosition !== undefined ? livePosition : (item.lastPosition || 0);
              const percent = getProgressPercent(itemPosition, item.text.length);
              const hasResume = itemPosition > 0 && itemPosition < item.text.length;
              const itemSpeed = typeof item.speed === 'number' && Number.isFinite(item.speed) ? formatSpeed(normalizeSpeed(item.speed)) : '';
              return (
                <li key={item.id} className={isActive ? 'tts-library-item active' : 'tts-library-item'}>
                  <button
                    type="button"
                    className="tts-library-open"
                    onClick={() => onOpen(item.id)}
                    disabled={isOpenLinked}
                    title={hasResume && !isOpenLinked ? 'Kaldığın yerden devam et' : undefined}
                  >
                    <strong>{item.title}</strong>
                    {hasResume ? <span className="tts-resume-chip">%{percent} · kaldığın yer</span> : null}
                    <small>
                      {countWords(item.text)} kelime{hasResume ? '' : ` · %${percent}`}{itemSpeed ? ` · ${itemSpeed}` : ''} · {formatDate(item.updatedAt)}
                      {isActive ? ' · açık' : ''}
                    </small>
                    <span className="tts-mini-progress" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
                  </button>
                  <div className="tts-library-actions">
                    {hasResume ? (
                      <button type="button" className="home-text-btn" onClick={() => onRestartItem(item.id)}>Baştan başla</button>
                    ) : null}
                    <button
                      type="button"
                      className="home-text-btn"
                      onClick={() => {
                        setRenameId(item.id);
                        setRenameValue(item.title);
                      }}
                      disabled={!writable}
                    >
                      Adlandır
                    </button>
                    <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(item.id)} disabled={!writable}>Sil</button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="home-empty-line">Henüz kayıtlı metin yok. Okuduğun metni kaydedersen kaldığın yer de saklanır.</p>
        )}
      </section>

      <section className="card home-card tts-bookmarks-card" aria-labelledby="tts-bookmarks-title">
        <div className="home-card-head">
          <h2 className="home-card-title" id="tts-bookmarks-title">
            <BookmarkIcon className="tts-btn-icon" />
            Yer imleri
          </h2>
          {bookmarks.length ? <span className="home-count-badge">{bookmarks.length}</span> : null}
        </div>
        {bookmarks.length ? (
          <ul className="tts-bookmark-list">
            {bookmarks.map((entry) => (
              <li key={entry.bookmark.id} className="tts-bookmark-item">
                <button type="button" className="tts-bookmark-jump" onClick={() => onJumpBookmark(entry.position)}>
                  <span className="tts-bookmark-percent">%{entry.percent}</span>
                  <span className="tts-bookmark-preview">{entry.preview}</span>
                </button>
                <button
                  type="button"
                  className="home-icon-btn subtle-danger"
                  onClick={() => onDeleteBookmark(entry.bookmark.id)}
                  aria-label="Yer imini sil"
                  title="Yer imini sil"
                  disabled={!writable}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="home-help-text">Oynatıcıdaki yer imi düğmesiyle o anki konumu işaretle; buradan tek tıkla dön.</p>
        )}
      </section>

      <Modal
        open={renameId !== null}
        onClose={() => setRenameId(null)}
        title="Metni adlandır"
        actions={(
          <>
            <button type="button" className="secondary-btn" onClick={() => setRenameId(null)}>Vazgeç</button>
            <button type="button" className="primary-btn" onClick={submitRename} disabled={!renameValue.trim()}>Kaydet</button>
          </>
        )}
      >
        <input
          className="text-input"
          value={renameValue}
          maxLength={120}
          aria-label="Metin adı"
          onChange={(event) => setRenameValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submitRename();
          }}
        />
      </Modal>
    </div>
  );
}
