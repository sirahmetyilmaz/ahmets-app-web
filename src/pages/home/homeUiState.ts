import type { Dispatch, SetStateAction } from 'react';
import type { CountdownItem, WeeklyChecklistItem } from '../../app/shared';

/**
 * Web-only Anasayfa UI preferences. Deliberately NOT in SYNC_STORAGE_KEYS: nothing here is
 * synced or read by the mobile app, so its shape can change freely. Every read/write is guarded.
 */
export const HOME_UI_KEY = '@WebUi:home';

/** Sections that can be collapsed on phones (the header strip and the Bugün card cannot). */
export type HomeSectionId = 'daily' | 'weather' | 'countdowns' | 'events' | 'recommendations';

/** Composer state while an existing checklist item is being edited (survives a remount). */
export type HomeEditingSnapshot = {
  id: string;
  text: string;
  category: string;
  note: string;
  durationPreset: string;
  focusToday: boolean;
};

/** Reroll offset for the daily film / weekly book; only valid for the matching day/week seed. */
export type HomeRerollState = { seed: string; offset: number };

export type HomeUiState = {
  collapsed: Partial<Record<HomeSectionId, boolean>>;
  outingOpen: boolean;
  outingStart: string;
  outingEnd: string;
  movieReroll: HomeRerollState | null;
  bookReroll: HomeRerollState | null;
  editing: HomeEditingSnapshot | null;
};

export const DEFAULT_OUTING_START = '16:00';
export const DEFAULT_OUTING_END = '21:00';

export const createDefaultHomeUiState = (): HomeUiState => ({
  collapsed: {},
  outingOpen: false,
  outingStart: DEFAULT_OUTING_START,
  outingEnd: DEFAULT_OUTING_END,
  movieReroll: null,
  bookReroll: null,
  editing: null,
});

const SECTION_IDS: HomeSectionId[] = ['daily', 'weather', 'countdowns', 'events', 'recommendations'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readTimeText = (value: unknown, fallback: string) =>
  typeof value === 'string' && /^[\d:]{0,5}$/.test(value) ? value : fallback;

const readReroll = (value: unknown): HomeRerollState | null => {
  if (!isRecord(value)) return null;
  if (typeof value.seed !== 'string' || typeof value.offset !== 'number' || !Number.isFinite(value.offset)) return null;
  return { seed: value.seed, offset: Math.max(0, Math.floor(value.offset)) };
};

const readEditing = (value: unknown): HomeEditingSnapshot | null => {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) return null;
  return {
    id: value.id,
    text: typeof value.text === 'string' ? value.text : '',
    category: typeof value.category === 'string' ? value.category : '',
    note: typeof value.note === 'string' ? value.note : '',
    durationPreset: typeof value.durationPreset === 'string' ? value.durationPreset : '',
    focusToday: Boolean(value.focusToday),
  };
};

export const loadHomeUiState = (): HomeUiState => {
  const defaults = createDefaultHomeUiState();
  try {
    const raw = localStorage.getItem(HOME_UI_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return defaults;
    const collapsed: Partial<Record<HomeSectionId, boolean>> = {};
    if (isRecord(parsed.collapsed)) {
      SECTION_IDS.forEach((id) => {
        if (typeof (parsed.collapsed as Record<string, unknown>)[id] === 'boolean') {
          collapsed[id] = (parsed.collapsed as Record<string, boolean>)[id];
        }
      });
    }
    return {
      collapsed,
      outingOpen: Boolean(parsed.outingOpen),
      outingStart: readTimeText(parsed.outingStart, defaults.outingStart),
      outingEnd: readTimeText(parsed.outingEnd, defaults.outingEnd),
      movieReroll: readReroll(parsed.movieReroll),
      bookReroll: readReroll(parsed.bookReroll),
      editing: readEditing(parsed.editing),
    };
  } catch {
    return defaults;
  }
};

export const saveHomeUiState = (state: HomeUiState) => {
  try {
    localStorage.setItem(HOME_UI_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: these are optional UI preferences.
  }
};

/**
 * Undo toasts can outlive the HomePage instance that created them (navigation, or a remount
 * after newer cloud data). The currently mounted instance registers its state setters here, so
 * an undo restores into live state when a Home page is on screen and into storage otherwise.
 */
type LiveHomeSetters = {
  owner: symbol;
  setChecklist: Dispatch<SetStateAction<WeeklyChecklistItem[]>>;
  setCountdowns: Dispatch<SetStateAction<CountdownItem[]>>;
};

let liveHomeSetters: LiveHomeSetters | null = null;

export const registerLiveHomeSetters = (setters: LiveHomeSetters) => {
  liveHomeSetters = setters;
  return () => {
    if (liveHomeSetters?.owner === setters.owner) liveHomeSetters = null;
  };
};

export const getLiveHomeSetters = () => liveHomeSetters;

/** Fired after Anasayfa changes @Sinema:list / @Kitaplik:books so the picks are re-read. */
export const HOME_LIBRARY_CHANGED_EVENT = 'recto:home-library-changed';
