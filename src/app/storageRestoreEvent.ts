import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Storage-level writes made outside the live page instance (an undo whose toast outlived the page,
 * a note flushed while a page instance was being replaced on a cloud-sync remount, …).
 *
 * The writer saves to localStorage first and then calls `notifyStorageRestored(keys)`. The live
 * page uses `useStorageRestoreListener(keys, reload)` and reloads its state from storage, so its
 * next save never overwrites what was just written.
 *
 * A per-key version counter also covers the remount race: the new page instance reads storage
 * during render, the old instance flushes during its unmount (after that read). The listener is
 * attached in a layout effect (before the old instance's passive cleanups run) and the version is
 * re-checked after mount, so the new instance always picks the write up.
 */
export const STORAGE_RESTORED_EVENT = 'app:storage-restored';

type StorageRestoredDetail = { keys: string[] };

const versions = new Map<string, number>();

const versionSum = (keys: readonly string[]) => keys.reduce((sum, key) => sum + (versions.get(key) || 0), 0);

export const notifyStorageRestored = (keys: string | readonly string[]) => {
  const list = typeof keys === 'string' ? [keys] : [...keys];
  list.forEach((key) => versions.set(key, (versions.get(key) || 0) + 1));
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<StorageRestoredDetail>(STORAGE_RESTORED_EVENT, { detail: { keys: list } }));
};

/** Calls `reload` whenever one of `keys` was written via `notifyStorageRestored` (also for writes that raced the mount). */
export function useStorageRestoreListener(keys: readonly string[], reload: (changedKeys: string[]) => void) {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const keysId = keys.join('\u0000');
  const keysRef = useRef(keys);
  keysRef.current = keys;
  // Version seen by the state this instance was initialised with (captured on the first render).
  const seenVersionRef = useRef<number | null>(null);
  if (seenVersionRef.current === null) seenVersionRef.current = versionSum(keys);

  const runIfChanged = () => {
    const current = versionSum(keysRef.current);
    if (current === seenVersionRef.current) return;
    seenVersionRef.current = current;
    reloadRef.current([...keysRef.current]);
  };

  useLayoutEffect(() => {
    const handler = (event: Event) => {
      const changed = (event as CustomEvent<StorageRestoredDetail>).detail?.keys || [];
      if (!changed.some((key) => keysRef.current.includes(key))) return;
      seenVersionRef.current = versionSum(keysRef.current);
      reloadRef.current(changed.filter((key) => keysRef.current.includes(key)));
    };
    window.addEventListener(STORAGE_RESTORED_EVENT, handler);
    runIfChanged();
    return () => window.removeEventListener(STORAGE_RESTORED_EVENT, handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keysId]);

  // Passive mount effects run after the replaced instance's passive cleanups: catch anything missed.
  useEffect(() => {
    runIfChanged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keysId]);
}
