import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/Modal';
import { SINEMA_DRAFT_KEY, loadJson, saveJson } from '../../app/shared';
import type { CinemaItem } from '../../app/shared';
import { CINEMA_TEXT_FORMAT_HINT, mergeCinemaImport, parseCinemaJson, parseCinemaTextLines, type CinemaMergeResult } from './cinemaModel';

type ImportMode = 'text' | 'json';

const readBulkDraft = () => {
  const draft = loadJson<Record<string, unknown>>(SINEMA_DRAFT_KEY, {});
  return draft && typeof draft === 'object' && typeof draft.bulkInput === 'string' ? draft.bulkInput : '';
};

const writeBulkDraft = (value: string) => {
  const draft = loadJson<Record<string, unknown>>(SINEMA_DRAFT_KEY, {});
  saveJson(SINEMA_DRAFT_KEY, { ...(draft && typeof draft === 'object' && !Array.isArray(draft) ? draft : {}), bulkInput: value });
};

export function CinemaImportModal({ open, items, onClose, onApply }: {
  open: boolean;
  items: CinemaItem[];
  onClose: () => void;
  onApply: (result: CinemaMergeResult) => void;
}) {
  const [mode, setMode] = useState<ImportMode>('text');
  const [text, setText] = useState('');
  const [json, setJson] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');

  useEffect(() => {
    if (!open) return;
    setText(readBulkDraft());
    setJson('');
    setFileName('');
    setFileError('');
  }, [open]);

  const preview = useMemo(() => {
    if (mode === 'text') {
      if (!text.trim()) return null;
      const parsed = parseCinemaTextLines(text);
      return { ...mergeCinemaImport(items, parsed.items), skipped: parsed.skipped, invalid: false };
    }
    if (!json.trim()) return null;
    const parsed = parseCinemaJson(json);
    if (!parsed) return { next: items, added: 0, enriched: 0, unchanged: 0, skipped: 0, invalid: true };
    return { ...mergeCinemaImport(items, parsed.items), skipped: parsed.skipped, invalid: false };
  }, [items, json, mode, text]);

  const canApply = Boolean(preview && !preview.invalid && (preview.added > 0 || preview.enriched > 0));

  return (
    <Modal
      open={open}
      title="İçe aktar"
      onClose={onClose}
      disableBackdropClose
      className="sn-modal sn-import-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn sn-btn" onClick={onClose}>Vazgeç</button>
          <button
            type="button"
            className="primary-btn sn-btn"
            disabled={!canApply}
            onClick={() => {
              if (!preview || preview.invalid) return;
              if (mode === 'text') writeBulkDraft('');
              onApply(preview);
            }}
          >
            {preview && !preview.invalid ? `İçe aktar (${preview.added} yeni${preview.enriched ? `, ${preview.enriched} tamamlanacak` : ''})` : 'İçe aktar'}
          </button>
        </>
      )}
    >
      <div className="sn-form">
        <div className="sn-seg" role="group" aria-label="İçe aktarma türü">
          <button type="button" className={mode === 'text' ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={mode === 'text'} onClick={() => setMode('text')}>Metin listesi</button>
          <button type="button" className={mode === 'json' ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={mode === 'json'} onClick={() => setMode('json')}>JSON yedeği</button>
        </div>
        {mode === 'text' ? (
          <label className="sn-field">
            <span className="sn-label">Her satıra bir kayıt</span>
            <textarea
              className="editor sn-textarea sn-textarea-tall"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                writeBulkDraft(event.target.value);
              }}
              placeholder={`${CINEMA_TEXT_FORMAT_HINT}\nInterstellar | Film | 2014 | 2h 49min | Sci-Fi | 8.7 | İzledim\nDark | Dizi | 2017–2020 | 3 sezon | Thriller | 8.7 | İzliyorum`}
            />
            <span className="sn-hint">Biçim: {CINEMA_TEXT_FORMAT_HINT}. Yalnızca ad zorunlu; “-” boş sayılır.</span>
          </label>
        ) : (
          <>
            <label className="sn-field">
              <span className="sn-label">JSON dosyası</span>
              <input
                className="text-input sn-input"
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  setFileError('');
                  if (!file) return;
                  if (file.size > 10 * 1024 * 1024) {
                    setFileError('Dosya çok büyük (en fazla 10 MB).');
                    return;
                  }
                  setFileName(file.name);
                  file.text().then(setJson).catch(() => setFileError('Dosya okunamadı.'));
                }}
              />
              {fileName ? <span className="sn-hint">Seçilen: {fileName}</span> : null}
            </label>
            <label className="sn-field">
              <span className="sn-label">…veya JSON metnini yapıştır</span>
              <textarea className="editor sn-textarea sn-textarea-tall" value={json} onChange={(event) => setJson(event.target.value)} placeholder='{"format":"ahmet-sinema","items":[...]}' spellCheck={false} />
            </label>
          </>
        )}
        {fileError ? <div className="sn-error" role="alert">{fileError}</div> : null}
        {preview ? (
          preview.invalid ? (
            <div className="sn-error" role="status">Bu bir Sinema JSON yedeği değil. “Dışa aktar → JSON” ile alınan dosyayı kullan.</div>
          ) : (
            <div className="sn-info" role="status">
              <strong>{preview.added}</strong> yeni kayıt eklenecek
              {preview.enriched ? <>, <strong>{preview.enriched}</strong> mevcut kaydın boş alanları doldurulacak</> : null}
              {preview.unchanged ? <>, {preview.unchanged} kayıt zaten var (dokunulmayacak)</> : null}
              {preview.skipped ? <>, {preview.skipped} satır/öğe okunamadı</> : null}.
              <div className="sn-dim">Mevcut kayıtlar asla silinmez veya üzerine yazılmaz. İçe aktarmayı “Geri al” ile geri alabilirsin.</div>
            </div>
          )
        ) : null}
      </div>
    </Modal>
  );
}
