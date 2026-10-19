import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/Modal';
import { getLanguageLabel, getVoicesForLanguage, langBase, type TextLanguage, type VoiceOption } from './ttsCore';
import { PlayIcon } from './TtsIcons';

type TtsVoiceModalProps = {
  open: boolean;
  onClose: () => void;
  voices: VoiceOption[];
  /** Explicit choice (undefined = automatic). */
  selectedId?: string;
  /** Voice actually used right now (automatic or explicit). */
  effectiveId?: string;
  textLanguage: TextLanguage;
  previewDisabled: boolean;
  onSelect: (id: string | undefined) => void;
  onPreview: (id: string) => void;
};

export function TtsVoiceModal({ open, onClose, voices, selectedId, effectiveId, textLanguage, previewDisabled, onSelect, onPreview }: TtsVoiceModalProps) {
  const languages = useMemo(() => {
    const counts = new Map<string, number>();
    voices.forEach((voice) => counts.set(langBase(voice.lang), (counts.get(langBase(voice.lang)) || 0) + 1));
    return Array.from(counts.entries()).sort((left, right) => {
      if (left[0] === 'tr') return -1;
      if (right[0] === 'tr') return 1;
      if (left[0] === 'en') return -1;
      if (right[0] === 'en') return 1;
      return getLanguageLabel(left[0]).localeCompare(getLanguageLabel(right[0]), 'tr');
    });
  }, [voices]);

  const initialLanguage = () => {
    const selected = voices.find((voice) => voice.id === (selectedId || effectiveId));
    if (selected) return langBase(selected.lang);
    return textLanguage || 'tr';
  };
  const [language, setLanguage] = useState<string>(initialLanguage);

  useEffect(() => {
    // Only when the dialog opens.
    if (open) setLanguage(initialLanguage());
  }, [open]);

  const visibleVoices = useMemo(
    () => (language === 'all' ? [...voices].sort((left, right) => left.name.localeCompare(right.name, 'tr')) : getVoicesForLanguage(voices, language)),
    [language, voices],
  );

  return (
    <Modal open={open} onClose={onClose} title="Ses seçimi" className="tts-voice-modal">
      <div className="tts-voice-langs" role="tablist" aria-label="Dil">
        {languages.map(([base, count]) => (
          <button
            key={base}
            type="button"
            role="tab"
            aria-selected={language === base}
            className={language === base ? 'home-filter-chip active' : 'home-filter-chip'}
            onClick={() => setLanguage(base)}
          >
            {getLanguageLabel(base)} <span className="home-filter-count">{count}</span>
          </button>
        ))}
        <button
          type="button"
          role="tab"
          aria-selected={language === 'all'}
          className={language === 'all' ? 'home-filter-chip active' : 'home-filter-chip'}
          onClick={() => setLanguage('all')}
        >
          Tümü <span className="home-filter-count">{voices.length}</span>
        </button>
      </div>
      <div className="tts-voice-list" role="radiogroup" aria-label="Sesler">
        <label className={!selectedId ? 'tts-voice-row active' : 'tts-voice-row'}>
          <input type="radio" name="tts-voice" checked={!selectedId} onChange={() => onSelect(undefined)} />
          <span className="tts-voice-text">
            <strong>Otomatik</strong>
            <small>Metnin diline göre en iyi ses (Türkçe metinde Türkçe ses)</small>
          </span>
        </label>
        {visibleVoices.map((voice) => (
          <div key={voice.id} className={selectedId === voice.id ? 'tts-voice-row active' : 'tts-voice-row'}>
            <label className="tts-voice-pick">
              <input type="radio" name="tts-voice" checked={selectedId === voice.id} onChange={() => onSelect(voice.id)} />
              <span className="tts-voice-text">
                <strong>{voice.name}</strong>
                <small>
                  {voice.lang}
                  {voice.local === false ? ' · çevrim içi' : ''}
                  {voice.isDefault ? ' · varsayılan' : ''}
                  {!selectedId && effectiveId === voice.id ? ' · şu an kullanılıyor' : ''}
                </small>
              </span>
            </label>
            <button
              type="button"
              className="home-icon-btn"
              onClick={() => onPreview(voice.id)}
              disabled={previewDisabled}
              aria-label={`${voice.name} sesini dinle`}
              title={previewDisabled ? 'Okuma sürerken önizleme yapılamaz' : 'Dinle'}
            >
              <PlayIcon className="tts-btn-icon" />
            </button>
          </div>
        ))}
        {!visibleVoices.length ? <p className="home-help-text">Bu dilde ses bulunamadı. Cihazınıza ses paketi yükleyebilirsiniz.</p> : null}
      </div>
    </Modal>
  );
}
