import type { CalendarCollectionId } from '../../app/shared';

/** Device-local Takvim preferences (NOT synced, not in syncKeys). */
export const CALENDAR_UI_PREFS_KEY = '@TakvimScreen:uiPrefs';

export type TakvimViewMode = 'month' | 'week' | 'day' | 'agenda';

export type TakvimLayerKey =
  | 'google'
  | 'specialDays'
  | 'specialWeeks'
  | 'fixed'
  | CalendarCollectionId;

export type TakvimUiPrefs = {
  view: TakvimViewMode;
  showWeekNumbers: boolean;
  layers: Record<TakvimLayerKey, boolean>;
};

export const TAKVIM_LAYER_OPTIONS: Array<{ key: TakvimLayerKey; label: string; dotClassName: string }> = [
  { key: 'personal', label: 'Kişisel', dotClassName: 'chip-personal' },
  { key: 'family', label: 'Aile', dotClassName: 'chip-family' },
  { key: 'work', label: 'İş', dotClassName: 'chip-work' },
  { key: 'health', label: 'Sağlık', dotClassName: 'chip-health' },
  { key: 'fixed', label: 'Yıllık sabitler', dotClassName: 'chip-birthday' },
  { key: 'google', label: 'Resmî tatiller', dotClassName: 'chip-google' },
  { key: 'specialDays', label: 'Özel günler', dotClassName: 'chip-special-day' },
  { key: 'specialWeeks', label: 'Özel haftalar', dotClassName: 'chip-special-week' },
];

export const DEFAULT_TAKVIM_UI_PREFS: TakvimUiPrefs = {
  view: 'month',
  showWeekNumbers: false,
  layers: {
    google: true,
    specialDays: true,
    specialWeeks: true,
    fixed: true,
    personal: true,
    family: true,
    work: true,
    health: true,
  },
};

const VIEW_MODES: TakvimViewMode[] = ['month', 'week', 'day', 'agenda'];

export const loadTakvimUiPrefs = (): TakvimUiPrefs => {
  try {
    const raw = localStorage.getItem(CALENDAR_UI_PREFS_KEY);
    if (!raw) return { ...DEFAULT_TAKVIM_UI_PREFS, layers: { ...DEFAULT_TAKVIM_UI_PREFS.layers } };
    const parsed = JSON.parse(raw) as Partial<TakvimUiPrefs> | null;
    const layers = { ...DEFAULT_TAKVIM_UI_PREFS.layers };
    if (parsed && typeof parsed.layers === 'object' && parsed.layers) {
      (Object.keys(layers) as TakvimLayerKey[]).forEach((key) => {
        const value = (parsed.layers as Partial<Record<TakvimLayerKey, unknown>>)[key];
        if (typeof value === 'boolean') layers[key] = value;
      });
    }
    return {
      view: parsed && VIEW_MODES.includes(parsed.view as TakvimViewMode) ? (parsed.view as TakvimViewMode) : DEFAULT_TAKVIM_UI_PREFS.view,
      showWeekNumbers: Boolean(parsed?.showWeekNumbers),
      layers,
    };
  } catch {
    return { ...DEFAULT_TAKVIM_UI_PREFS, layers: { ...DEFAULT_TAKVIM_UI_PREFS.layers } };
  }
};

export const saveTakvimUiPrefs = (prefs: TakvimUiPrefs) => {
  try {
    localStorage.setItem(CALENDAR_UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode / quota: preferences are a convenience only.
  }
};
