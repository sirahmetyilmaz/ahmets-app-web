import { CEKILIS_STATE_KEY, loadJson, saveJson, type CekilisPersistedState } from '../../app/shared';

/**
 * Persisted @Cekilis:state as used by the new page. Every addition is optional so older app
 * versions (web and mobile) keep reading the document; unknown keys are preserved because the
 * state is always updated with `{ ...prev, ... }`.
 */
export type CekilisHistoryItem = NonNullable<CekilisPersistedState['history']>[number] & {
  /** User-given name for a saved draw. */
  label?: string;
};

export type CekilisState = Omit<CekilisPersistedState, 'history'> & {
  history?: CekilisHistoryItem[];
  /** Hidden link from an imported title (normalized name key) to its @Sinema:list item id. */
  cinemaLinks?: Record<string, string>;
  /** Structured description of the current result (winners/backups hold the names). */
  lastDrawId?: string;
  lastDrawMode?: 'normal' | 'wheel';
  lastDrawAt?: number;
};

export const CEKILIS_DEFAULT_STATE: CekilisState = {
  drawMode: 'normal',
  entries: '',
  winnerCount: '1',
  backupCount: '0',
  winners: [],
  backups: [],
  wheelResult: null,
  duplicateMode: 'weighted',
  history: [],
};

const stringArray = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** {...defaults, ...saved} with light type guards; every other saved field passes through. */
export const normalizeCekilisState = (saved: unknown): CekilisState => {
  const base = saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Partial<CekilisState>) : {};
  const merged = { ...CEKILIS_DEFAULT_STATE, ...base } as CekilisState;
  return {
    ...merged,
    drawMode: merged.drawMode === 'wheel' ? 'wheel' : 'normal',
    entries: typeof merged.entries === 'string' ? merged.entries : '',
    winnerCount: typeof merged.winnerCount === 'string' ? merged.winnerCount : String(merged.winnerCount ?? '1'),
    backupCount: typeof merged.backupCount === 'string' ? merged.backupCount : String(merged.backupCount ?? '0'),
    winners: stringArray(merged.winners),
    backups: stringArray(merged.backups),
    wheelResult: typeof merged.wheelResult === 'string' ? merged.wheelResult : null,
    duplicateMode: merged.duplicateMode === 'unique' ? 'unique' : 'weighted',
    // Items pass through unchanged (malformed ones are only skipped when rendering).
    history: Array.isArray(merged.history) ? merged.history : [],
    cinemaLinks: merged.cinemaLinks && typeof merged.cinemaLinks === 'object' && !Array.isArray(merged.cinemaLinks) ? merged.cinemaLinks : undefined,
  };
};

export const loadCekilisState = () => normalizeCekilisState(loadJson<unknown>(CEKILIS_STATE_KEY, null));

/** True when a stored state exists but is not a readable object: it must never be overwritten. */
export const isCekilisStateUnreadable = () => {
  let raw: string | null;
  try {
    raw = localStorage.getItem(CEKILIS_STATE_KEY);
  } catch {
    return true;
  }
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
  } catch {
    return true;
  }
};

type Updater = (prev: CekilisState) => CekilisState;

let liveSetState: ((updater: Updater) => void) | null = null;
let spinActive = false;
const afterSpinQueue: Updater[] = [];

/** The mounted page registers its setState; returns the unregister function. */
export const registerCekilisLiveState = (setter: (updater: Updater) => void) => {
  liveSetState = setter;
  return () => {
    if (liveSetState === setter) liveSetState = null;
  };
};

const applyToStorage = (updater: Updater) => {
  if (isCekilisStateUnreadable()) return;
  try {
    saveJson(CEKILIS_STATE_KEY, updater(loadCekilisState()));
  } catch {
    // Best effort: storage may be full or unavailable.
  }
};

/**
 * Updates the state from places that may outlive the page (toast "Geri al" actions): uses the
 * mounted page when there is one, otherwise patches localStorage directly. While the wheel
 * spins, the update waits until the spin ends so the wheel never changes under the pointer.
 */
export const updateCekilisState = (updater: Updater) => {
  if (spinActive && liveSetState) {
    afterSpinQueue.push(updater);
    return;
  }
  if (liveSetState) liveSetState(updater);
  else applyToStorage(updater);
};

export const setCekilisSpinActive = (active: boolean) => {
  spinActive = active;
  if (active) return;
  const queued = afterSpinQueue.splice(0, afterSpinQueue.length);
  queued.forEach((updater) => {
    if (liveSetState) liveSetState(updater);
    else applyToStorage(updater);
  });
};
