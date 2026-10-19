import { useEffect, useMemo, useRef, useState } from 'react';
import { KITAPLIK_DRAFT_KEY, loadJson, saveJson } from '../../app/shared';
import { Modal } from '../../components/Modal';
import { BOOK_STATUSES, parseBooksJson, parseBulkBookText, type BookStatus } from './bookCore';
import { statusClassName } from './BookCard';

type BulkImportModalProps = {
  onClose: () => void;
  /** Imports the text (lines or JSON); returns an error message or null on success. */
  onImport: (text: string, defaultStatus: BookStatus) => string | null;
};

/**
 * Pasted bulk text can be very large, so it is kept device-local only (never in the synced
 * @Kitaplik:draft, which would upload the whole text on every keystroke).
 */
const BULK_DRAFT_LOCAL_KEY = '@KitaplikLocal:bulkDraft';

/** Older builds kept the text in the synced draft: move it to the device-local key once. */
const readDraftBulk = () => {
  let local: string | null = null;
  try {
    local = localStorage.getItem(BULK_DRAFT_LOCAL_KEY);
  } catch {
    local = null;
  }
  const draft = loadJson<Record<string, unknown>>(KITAPLIK_DRAFT_KEY, {});
  const isDraftObject = Boolean(draft) && typeof draft === 'object' && !Array.isArray(draft);
  const legacy = isDraftObject && typeof draft.bulkInput === 'string' ? draft.bulkInput : '';
  if (isDraftObject && 'bulkInput' in draft) {
    try {
      if (legacy && !local) localStorage.setItem(BULK_DRAFT_LOCAL_KEY, legacy);
      const rest = { ...draft };
      delete rest.bulkInput;
      saveJson(KITAPLIK_DRAFT_KEY, rest);
    } catch {
      // Keep the legacy copy if it cannot be moved.
    }
  }
  return local || legacy;
};

const writeDraftBulk = (bulkInput: string) => {
  try {
    if (bulkInput) localStorage.setItem(BULK_DRAFT_LOCAL_KEY, bulkInput);
    else localStorage.removeItem(BULK_DRAFT_LOCAL_KEY);
  } catch {
    // Too large for local storage: the text simply is not kept across reloads.
  }
};

export function BulkImportModal({ onClose, onImport }: BulkImportModalProps) {
  const [text, setText] = useState(readDraftBulk);
  const [defaultStatus, setDefaultStatus] = useState<BookStatus>('Okuyacağım');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { writeDraftBulk(text); }, [text]);

  const preview = useMemo(() => {
    if (!text.trim()) return '';
    const json = parseBooksJson(text);
    if (json) return `JSON yedeği: ${json.length} kitap (id ile birleştirilir, kopya oluşmaz).`;
    if (/^\s*[[{]/.test(text)) return 'JSON okunamadı — dosyanın tamamını yapıştırdığınızdan emin olun.';
    const { items, skippedLines } = parseBulkBookText(text);
    return `${items.length} kitap satırı algılandı${skippedLines ? `, ${skippedLines} satır okunamadı` : ''}.`;
  }, [text]);

  const isJson = useMemo(() => parseBooksJson(text) !== null, [text]);

  const submit = () => {
    const result = onImport(text, defaultStatus);
    if (result) {
      setError(result);
      return;
    }
    setText('');
    writeDraftBulk('');
    onClose();
  };

  return (
    <Modal
      open
      title="Toplu içe aktar"
      onClose={onClose}
      disableBackdropClose
      className="kt-form-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn" onClick={submit} disabled={!text.trim()}>İçe aktar</button>
        </>
      )}
    >
      <div className="kt-form">
        <p className="kt-help">
          Her satıra bir kitap: <code>Kitap | Yazar | Kategori | Yayınevi | Durum | KapakURL | Not</code>.
          Mobil uygulamanın <code>Kitap | Yazar | Tür | Yayınevi | URL</code> biçimi ve dışa aktarılan JSON yedeği de kabul edilir.
          Boş alanları atlayabilir ya da “-” yazabilirsiniz.
        </p>
        <textarea
          className="text-input kt-textarea kt-bulk-textarea"
          value={text}
          onChange={(event) => { setError(''); setText(event.target.value); }}
          placeholder={'Simyacı | Paulo Coelho | Roman & Edebiyat | Can | Okudum\nNutuk | Mustafa Kemal Atatürk | Tarih & Arşiv'}
          aria-label="İçe aktarılacak kitaplar"
        />
        <div className="kt-bulk-row">
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.json,.csv,text/plain,application/json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              void file.text().then((content) => { setError(''); setText(content); }).catch(() => setError('Dosya okunamadı.'));
            }}
          />
          <button type="button" className="secondary-btn" onClick={() => fileRef.current?.click()}>Dosyadan yükle (.txt / .json)</button>
          {preview ? <span className="kt-help" role="status">{preview}</span> : null}
        </div>
        {!isJson ? (
          <div className="kt-field">
            <span className="kt-field-label">Durumu yazılmayan satırlar</span>
            <div className="kt-segmented" role="group" aria-label="Varsayılan durum">
              {BOOK_STATUSES.map((status) => (
                <button key={status} type="button" className={defaultStatus === status ? `kt-seg-btn active ${statusClassName(status)}` : 'kt-seg-btn'} aria-pressed={defaultStatus === status} onClick={() => setDefaultStatus(status)}>
                  {status}
                </button>
              ))}
            </div>
            <p className="kt-help">“Okudum” olarak aktarılan kitaplara bitiş tarihi uydurulmaz (yıllık hedefe sayılmaları için tarihi sonra ekleyebilirsiniz).</p>
          </div>
        ) : null}
        {error ? <p className="kt-form-error" role="alert">{error}</p> : null}
      </div>
    </Modal>
  );
}
