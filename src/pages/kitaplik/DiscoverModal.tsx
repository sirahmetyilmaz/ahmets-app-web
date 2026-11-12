import { useCallback, useEffect, useRef, useState } from 'react';
import { ToolIcon } from '../../app/shared';
import { HorizontalScroller } from '../../components/HorizontalScroller';
import { Modal } from '../../components/Modal';
import { BOOK_CATEGORY_PRESETS, DISCOVER_SUBJECTS, bookIdentityKey, searchGoogleBooks, searchOpenLibrary, type BookSuggestion, type CoverLanguage } from './bookCore';

type DiscoverModalProps = {
  initialSubject: string;
  coverLanguage: CoverLanguage;
  libraryKeys: Set<string>;
  onCoverLanguageChange: (value: CoverLanguage) => void;
  onSubjectChange: (subject: string) => void;
  onAdd: (item: BookSuggestion, subject: string) => void;
  onEditAndAdd: (item: BookSuggestion, subject: string) => void;
  onClose: () => void;
};

export function DiscoverModal({ initialSubject, coverLanguage, libraryKeys, onCoverLanguageChange, onSubjectChange, onAdd, onEditAndAdd, onClose }: DiscoverModalProps) {
  const [subject, setSubject] = useState(DISCOVER_SUBJECTS[initialSubject] ? initialSubject : BOOK_CATEGORY_PRESETS[0]);
  const [offset, setOffset] = useState(0);
  const [results, setResults] = useState<BookSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async (nextSubject: string, nextOffset: number, language: CoverLanguage) => {
    const mapping = DISCOVER_SUBJECTS[nextSubject];
    if (!mapping) return;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setStatus('');
    try {
      // Each source gets its own subject spelling, so run them as two searches and merge.
      const [google, openLibrary] = await Promise.allSettled([
        searchGoogleBooks({ subject: mapping.google, language, offset: nextOffset, signal: controller.signal }),
        searchOpenLibrary({ subject: mapping.openLibrary, language, offset: nextOffset, signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      const rows = [...(google.status === 'fulfilled' ? google.value : []), ...(openLibrary.status === 'fulfilled' ? openLibrary.value : [])];
      const seen = new Set<string>();
      const unique = rows.filter((row) => {
        const key = bookIdentityKey(row.title, row.author);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).sort((a, b) => Number(Boolean(b.coverUrl)) - Number(Boolean(a.coverUrl)));
      setResults(unique);
      if (google.status === 'rejected' && openLibrary.status === 'rejected') setStatus('Öneriler alınamadı (bağlantı?). Biraz sonra tekrar deneyin.');
      else if (!unique.length) setStatus('Bu konu için sonuç bulunamadı.');
    } finally {
      if (requestRef.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(subject, offset, coverLanguage);
  }, [coverLanguage, load, offset, subject]);
  useEffect(() => () => requestRef.current?.abort(), []);

  return (
    <Modal
      open
      title="Keşfet"
      onClose={onClose}
      className="kt-form-modal kt-discover-modal"
      actions={<button type="button" className="secondary-btn" onClick={onClose}>Kapat</button>}
    >
      <div className="kt-form">
        <p className="kt-help">Bir konu seçin; Google Books ve Open Library’den öneriler gelir. “Ekle” kitabı Okuyacağım listesine koyar.</p>
        <HorizontalScroller className="kt-chip-scroll" role="group" aria-label="Konu">
          {BOOK_CATEGORY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={subject === preset ? 'kt-chip active' : 'kt-chip'}
              aria-pressed={subject === preset}
              onClick={() => { setSubject(preset); setOffset(0); onSubjectChange(preset); }}
            >
              {preset}
            </button>
          ))}
        </HorizontalScroller>
        <div className="kt-bulk-row">
          <select className="text-input kt-lang-select" value={coverLanguage} onChange={(event) => onCoverLanguageChange(event.target.value as CoverLanguage)} aria-label="Sonuç dili">
            <option value="all">Tüm diller</option>
            <option value="tur">Türkçe</option>
            <option value="eng">İngilizce</option>
          </select>
          <button type="button" className="secondary-btn" onClick={() => setOffset((current) => (current >= 60 ? 0 : current + 20))} disabled={loading}>Başka öneriler</button>
          {loading ? <span className="kt-help" role="status">Yükleniyor…</span> : null}
        </div>
        {status ? <p className="kt-help" role="status">{status}</p> : null}
        <div className="kt-discover-list" role="list" aria-label="Öneriler">
          {results.map((item) => {
            const inLibrary = libraryKeys.has(bookIdentityKey(item.title, item.author));
            return (
              <div key={item.id} className="kt-discover-item" role="listitem">
                {item.coverUrl ? <img src={item.coverUrl} alt="" className="kt-discover-cover" loading="lazy" decoding="async" /> : <span className="kt-discover-cover kt-cover-fallback" aria-hidden="true"><ToolIcon name="books" className="tool-icon" /></span>}
                <div className="kt-discover-body">
                  <strong>{item.title}</strong>
                  <span className="kt-help">{[item.author, item.year, item.pageCount ? `${item.pageCount} s.` : ''].filter(Boolean).join(' • ') || item.source}</span>
                  <div className="kt-discover-actions">
                    {inLibrary ? (
                      <span className="kt-meta-chip">Listede ✓</span>
                    ) : (
                      <>
                        <button type="button" className="primary-btn kt-btn-sm" onClick={() => onAdd(item, subject)}>+ Ekle</button>
                        <button type="button" className="secondary-btn kt-btn-sm" onClick={() => onEditAndAdd(item, subject)}>Düzenleyip ekle</button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
