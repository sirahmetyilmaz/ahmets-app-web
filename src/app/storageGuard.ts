import { useCallback, useEffect, useRef } from 'react';

/**
 * True when something is stored under `key` but it cannot be read as an array (invalid JSON or
 * another shape). Such data must never be overwritten automatically: it may be recoverable.
 */
export const isStoredArrayUnreadable = (key: string) => {
  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return true;
  }
  if (!raw) return false;
  try {
    return !Array.isArray(JSON.parse(raw));
  } catch {
    return true;
  }
};

/**
 * Edits a stored array in place (for writes made outside the live page). Returns false — and
 * writes nothing — when the stored value exists but is not a readable array.
 */
export const mutateStoredArray = <T,>(key: string, mutate: (list: T[]) => T[]) => {
  if (isStoredArrayUnreadable(key)) return false;
  let list: T[] = [];
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    list = Array.isArray(parsed) ? parsed : [];
  } catch {
    return false;
  }
  const next = mutate(list);
  const json = JSON.stringify(next);
  // Nothing changed, or nothing to store where nothing was stored: never create / rewrite the key.
  if (json === raw || (!raw && next.length === 0)) return true;
  localStorage.setItem(key, json);
  return true;
};

/**
 * Saves `value` under `key` only when it differs from what this hook last saved (or from the
 * initial value), so merely opening a page never writes. StrictMode-safe (no one-shot flag).
 * While `blocked` is true nothing is written (e.g. the stored data could not be read).
 * `markSaved(value)` records a value that is already in storage (after a reload from storage).
 * `initiallyDirty`: write the initial value once (e.g. the normalizer repaired the stored copy).
 */
export function usePersistOnChange(key: string, value: unknown, blocked = false, initiallyDirty = false) {
  const lastSavedRef = useRef<string | null>(null);
  if (lastSavedRef.current === null) lastSavedRef.current = initiallyDirty ? '' : JSON.stringify(value);

  useEffect(() => {
    if (blocked) return;
    const json = JSON.stringify(value);
    if (json === lastSavedRef.current) return;
    localStorage.setItem(key, json);
    lastSavedRef.current = json;
  }, [blocked, key, value]);

  return useCallback((saved: unknown) => {
    lastSavedRef.current = JSON.stringify(saved);
  }, []);
}
