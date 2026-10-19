import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { findBlockIndex, type TextBlock } from './ttsCore';
import { LocateIcon } from './TtsIcons';

type BlockProps = {
  block: TextBlock;
  /** Start offset of the highlighted word when it is inside this block, otherwise -1. */
  highlightStart: number;
  /** 'read' = fully before the current position, 'current' = contains it, 'unread' = after it. */
  phase: 'read' | 'current' | 'unread';
  /** Comma separated bookmark offsets inside this block (string keeps memo comparisons cheap). */
  marks: string;
  live: boolean;
};

const ReaderBlock = memo(function ReaderBlock({ block, highlightStart, phase, marks, live }: BlockProps) {
  if (!block.segments.length) return <span className="tts-line tts-line-empty">{'\n'}</span>;
  const markSet = marks ? new Set(marks.split(',').map(Number)) : null;
  return (
    <span className={`tts-line is-${phase}`}>
      {block.segments.map((segment) => {
        if (!segment.isWord) return segment.text;
        const isCurrent = highlightStart >= segment.start && highlightStart < segment.end;
        const isRead = phase === 'current' && highlightStart >= 0 && segment.end <= highlightStart;
        const className = [
          'tts-word',
          isCurrent ? (live ? 'is-current' : 'is-cursor') : '',
          isRead ? 'is-read' : '',
          markSet?.has(segment.start) ? 'has-mark' : '',
        ].filter(Boolean).join(' ');
        return (
          <span key={segment.start} data-pos={segment.start} className={className}>
            {segment.text}
          </span>
        );
      })}
      {'\n'}
    </span>
  );
});

type TtsReaderProps = {
  text: string;
  blocks: TextBlock[];
  /** Highlighted word start (live reading) or the resume cursor; -1 for none. */
  highlightStart: number;
  /** True while audio is playing: the highlight follows the voice. */
  live: boolean;
  bookmarkPositions: number[];
  onWordActivate: (position: number) => void;
};

export function TtsReader({ text, blocks, highlightStart, live, bookmarkPositions, onWordActivate }: TtsReaderProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [following, setFollowing] = useState(true);
  const currentBlockIndex = highlightStart >= 0 ? findBlockIndex(blocks, highlightStart) : -1;

  const marksByBlock = useMemo(() => {
    const map = new Map<number, number[]>();
    bookmarkPositions.forEach((position) => {
      const index = findBlockIndex(blocks, position);
      const block = blocks[index];
      const segment = block?.segments.find((item) => item.isWord && item.end > position);
      if (!segment) return;
      const list = map.get(index) || [];
      list.push(segment.start);
      map.set(index, list);
    });
    return map;
  }, [blocks, bookmarkPositions]);

  useEffect(() => {
    if (live) setFollowing(true);
  }, [live]);

  // Keep the current word in the middle band of the panel (manual offset math: scrollIntoView would also scroll the page).
  useEffect(() => {
    if (!following || highlightStart < 0) return;
    const container = containerRef.current;
    if (!container) return;
    const word = container.querySelector<HTMLElement>('.tts-word.is-current, .tts-word.is-cursor');
    if (!word) return;
    const containerRect = container.getBoundingClientRect();
    const wordRect = word.getBoundingClientRect();
    const relativeTop = wordRect.top - containerRect.top;
    const height = container.clientHeight;
    if (relativeTop > height * 0.2 && relativeTop < height * 0.7) return;
    const target = container.scrollTop + relativeTop - height * 0.35;
    container.scrollTo({ top: Math.max(0, target), behavior: live ? 'smooth' : 'auto' });
  }, [following, highlightStart, live]);

  const stopFollowing = () => {
    if (live) setFollowing(false);
  };

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim()) return; // user is selecting text to copy
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-pos]');
    if (!target) return;
    const position = Number(target.dataset.pos);
    if (Number.isFinite(position)) onWordActivate(position);
  };

  return (
    <div className="tts-reader-wrap">
      <div
        ref={containerRef}
        className="tts-reader"
        onClick={handleClick}
        onWheel={stopFollowing}
        onTouchMove={stopFollowing}
        aria-label="Okuma görünümü. Bir kelimeye tıklayınca okuma oradan başlar."
      >
        {text ? (
          <p className="tts-reader-text">
            {blocks.map((block, index) => (
              <ReaderBlock
                key={block.start}
                block={block}
                highlightStart={index === currentBlockIndex ? highlightStart : -1}
                phase={currentBlockIndex < 0 ? 'unread' : index < currentBlockIndex ? 'read' : index === currentBlockIndex ? 'current' : 'unread'}
                marks={(marksByBlock.get(index) || []).join(',')}
                live={live}
              />
            ))}
          </p>
        ) : (
          <p className="tts-reader-placeholder">Metin burada görünecek.</p>
        )}
      </div>
      {!following && live ? (
        <button type="button" className="tts-follow-btn" onClick={() => setFollowing(true)}>
          <LocateIcon className="tts-btn-icon" />
          Okunan yere git
        </button>
      ) : null}
    </div>
  );
}
