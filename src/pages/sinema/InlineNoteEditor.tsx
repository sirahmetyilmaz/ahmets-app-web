import { useEffect, useRef, useState } from 'react';

const NOTE_AUTOSAVE_DELAY_MS = 1200;

/** Note editor with local state: commits on blur (and after a short typing pause), not on every keystroke. */
export function InlineNoteEditor({ value, placeholder, onCommit, onUnmountCommit }: { value: string; placeholder: string; onCommit: (next: string) => void; onUnmountCommit?: (next: string) => void }) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const valueRef = useRef(value);
  const focusedRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  valueRef.current = value;

  useEffect(() => {
    if (focusedRef.current) return;
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  const commit = () => {
    window.clearTimeout(timerRef.current);
    if (draftRef.current.trim() !== valueRef.current.trim()) onCommitRef.current(draftRef.current);
  };

  const onUnmountCommitRef = useRef(onUnmountCommit);
  onUnmountCommitRef.current = onUnmountCommit;
  // On unmount the parent page may be unmounting too, so its state update would be dropped;
  // the unmount handler writes the pending note straight to storage as well.
  useEffect(() => () => {
    const pendingNote = draftRef.current;
    const changed = pendingNote.trim() !== valueRef.current.trim();
    commit();
    if (changed) onUnmountCommitRef.current?.(pendingNote);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <textarea
      className="editor sn-textarea"
      value={draft}
      placeholder={placeholder}
      aria-label={placeholder}
      onFocus={() => { focusedRef.current = true; }}
      onChange={(event) => {
        draftRef.current = event.target.value;
        setDraft(event.target.value);
        window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(commit, NOTE_AUTOSAVE_DELAY_MS);
      }}
      onBlur={() => {
        focusedRef.current = false;
        commit();
      }}
    />
  );
}
