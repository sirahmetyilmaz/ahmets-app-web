import { useEffect, useRef } from 'react';
import { TTS_SPEED_OPTIONS, formatSpeed } from './ttsCore';
import { BookmarkIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, RestartIcon, StopIcon, VoiceIcon } from './TtsIcons';
import type { WebSpeechStatus } from './useWebSpeech';

type TtsPlayerBarProps = {
  status: WebSpeechStatus;
  disabled: boolean;
  progressPercent: number;
  canResume: boolean;
  speed: number;
  voiceLabel: string;
  statusText: string;
  errorText: string;
  onPlayPause: () => void;
  onStop: () => void;
  onRestart: () => void;
  onPrevSentence: () => void;
  onNextSentence: () => void;
  onSeekPercent: (percent: number) => void;
  onSpeedChange: (speed: number) => void;
  onOpenVoices: () => void;
  onAddBookmark: () => void;
};

export function TtsPlayerBar(props: TtsPlayerBarProps) {
  const {
    status, disabled, progressPercent, canResume, speed, voiceLabel, statusText, errorText,
    onPlayPause, onStop, onRestart, onPrevSentence, onNextSentence, onSeekPercent, onSpeedChange, onOpenVoices, onAddBookmark,
  } = props;
  const isActive = status === 'speaking' || status === 'starting';
  const speedRowRef = useRef<HTMLDivElement | null>(null);

  // Keep the selected speed chip visible in the horizontally scrolling row.
  useEffect(() => {
    const row = speedRowRef.current;
    const active = row?.querySelector<HTMLElement>('.tts-speed-chip.active');
    if (!row || !active) return;
    const left = active.offsetLeft - row.clientWidth / 2 + active.clientWidth / 2;
    row.scrollTo({ left: Math.max(0, left) });
  }, [speed]);

  const playLabel = isActive ? 'Duraklat' : canResume ? 'Devam et' : 'Oku';

  return (
    <div className="tts-player" role="region" aria-label="Oynatıcı">
      <div className="tts-player-progress-row">
        <input
          type="range"
          className="tts-seek"
          min={0}
          max={100}
          step={1}
          value={progressPercent}
          disabled={disabled}
          aria-label="Okuma konumu"
          aria-valuetext={`%${progressPercent}`}
          onChange={(event) => onSeekPercent(Number(event.target.value))}
          style={{ ['--tts-progress' as string]: `${progressPercent}%` }}
        />
        <span className="tts-percent">%{progressPercent}</span>
      </div>
      <div className="tts-player-main">
        <div className="tts-transport">
          <button type="button" className="tts-ctrl" onClick={onPrevSentence} disabled={disabled} aria-label="Önceki cümle" title="Önceki cümle">
            <PrevIcon />
          </button>
          <button
            type="button"
            className="tts-ctrl tts-ctrl-main"
            onClick={onPlayPause}
            disabled={disabled}
            aria-label={playLabel}
            title={playLabel}
          >
            {isActive ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button type="button" className="tts-ctrl" onClick={onNextSentence} disabled={disabled} aria-label="Sonraki cümle" title="Sonraki cümle">
            <NextIcon />
          </button>
          <button
            type="button"
            className="tts-ctrl"
            onClick={onStop}
            disabled={disabled || status === 'idle'}
            aria-label="Durdur (konum korunur)"
            title="Durdur (konum korunur)"
          >
            <StopIcon />
          </button>
          <button type="button" className="tts-ctrl" onClick={onRestart} disabled={disabled || (!canResume && !isActive)} aria-label="Başa dön" title="Başa dön">
            <RestartIcon />
          </button>
          <button type="button" className="tts-ctrl" onClick={onAddBookmark} disabled={disabled} aria-label="Yer imi ekle" title="Yer imi ekle">
            <BookmarkIcon />
          </button>
        </div>
        <button type="button" className="tts-voice-btn" onClick={onOpenVoices} title="Ses seçimi">
          <VoiceIcon className="tts-btn-icon" />
          <span className="tts-voice-label">{voiceLabel}</span>
        </button>
      </div>
      <div className="tts-speed-row" ref={speedRowRef} role="radiogroup" aria-label="Okuma hızı">
        {TTS_SPEED_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={option === speed}
            className={option === speed ? 'tts-speed-chip active' : 'tts-speed-chip'}
            onClick={() => onSpeedChange(option)}
          >
            {formatSpeed(option)}
          </button>
        ))}
      </div>
      {errorText ? <div className="tts-player-error" role="alert">{errorText}</div> : null}
      {!errorText && statusText ? <div className="tts-player-status" aria-live="polite">{statusText}</div> : null}
    </div>
  );
}
