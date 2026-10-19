import {
  ARCHIVE_ITEMS_KEY,
  COUNTDOWNS_ARRAY_KEY,
  CUSTOM_EVENTS_KEY,
  KITAPLIK_BOOKS_KEY,
  NOTES_TRASH_KEY,
  SINEMA_LIST_KEY,
  WEEKLY_CHECKLIST_KEY,
  loadJson,
  saveJson,
  type ArchiveItem,
  type ArchiveReason,
  type ArchiveSource,
  type BookItem,
  type CountdownItem,
  type CustomEvent,
  type DeletedNoteItem,
  type CinemaItem,
  type WeeklyChecklistItem,
} from './app/shared';

const ARCHIVE_LIMIT = 1000;

export const loadArchiveItems = () => loadJson<ArchiveItem[]>(ARCHIVE_ITEMS_KEY, []);

export const saveArchiveItems = (items: ArchiveItem[]) => {
  const normalized = [...items].sort((a, b) => b.archivedAt - a.archivedAt).slice(0, ARCHIVE_LIMIT);
  saveJson(ARCHIVE_ITEMS_KEY, normalized);
};

export const appendArchiveItems = (...items: ArchiveItem[]) => {
  if (items.length === 0) return;
  const current = loadArchiveItems();
  const merged = [...items, ...current];
  const unique = Array.from(new Map(merged.map((item) => [item.id, item])).values());
  saveArchiveItems(unique);
};

export const createArchiveItem = (input: {
  source: ArchiveSource;
  reason: ArchiveReason;
  title: string;
  originalId: string;
  description?: string;
  date?: string;
  endDate?: string;
  time?: string;
  endTime?: string;
  payload?: unknown;
}) => ({
  id: `archive-${input.source}-${input.reason}-${input.originalId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  archivedAt: Date.now(),
  ...input,
}) satisfies ArchiveItem;

export const getArchiveReasonLabel = (reason: ArchiveReason) => {
  if (reason === 'deleted') return 'Silinen';
  if (reason === 'completed') return 'Tamamlanan';
  if (reason === 'expired') return 'Süresi Geçen';
  if (reason === 'trash') return 'Çöp Kutusu';
  return 'Geçmiş';
};

export const getArchiveSourceLabel = (source: ArchiveSource) => {
  if (source === 'goal') return 'Hedef';
  if (source === 'checklist') return 'Checklist';
  if (source === 'countdown') return 'Geri Sayım';
  if (source === 'calendar') return 'Takvim';
  if (source === 'note') return 'Not';
  if (source === 'book') return 'Kitaplık';
  return 'Sinema';
};

/** Where each archive source lives in the app (used by "Kaynağa git"). */
export const ARCHIVE_SOURCE_ROUTES: Record<ArchiveSource, string> = {
  goal: '/home',
  checklist: '/home',
  countdown: '/home',
  calendar: '/takvim',
  note: '/notdefteri',
  book: '/kitaplik',
  cinema: '/sinema',
};

/** Device-local (not synced) auto-cleanup setting for stored archive entries: 0 = off. */
export const ARCHIVE_AUTO_CLEANUP_LOCAL_KEY = '@ArsivLocal:autoCleanupDays';
export const ARCHIVE_AUTO_CLEANUP_OPTIONS = [0, 90, 180] as const;
export type ArchiveAutoCleanupDays = (typeof ARCHIVE_AUTO_CLEANUP_OPTIONS)[number];

export const readArchiveAutoCleanupDays = (): ArchiveAutoCleanupDays => {
  try {
    const value = Number(localStorage.getItem(ARCHIVE_AUTO_CLEANUP_LOCAL_KEY) || 0);
    return value === 90 || value === 180 ? value : 0;
  } catch {
    return 0;
  }
};

export const writeArchiveAutoCleanupDays = (days: ArchiveAutoCleanupDays) => {
  try {
    if (days) localStorage.setItem(ARCHIVE_AUTO_CLEANUP_LOCAL_KEY, String(days));
    else localStorage.removeItem(ARCHIVE_AUTO_CLEANUP_LOCAL_KEY);
  } catch {
    // Optional preference.
  }
};

/**
 * Device-local time of the last automatic cleanup. The archive itself is synced, so a cleanup
 * removes entries on every device; it runs at most once a day (not on every page visit).
 */
const ARCHIVE_AUTO_CLEANUP_LAST_RUN_LOCAL_KEY = '@ArsivLocal:autoCleanupLastRunAt';
const ARCHIVE_AUTO_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const isArchiveAutoCleanupDue = (now = Date.now()) => {
  try {
    const last = Number(localStorage.getItem(ARCHIVE_AUTO_CLEANUP_LAST_RUN_LOCAL_KEY) || 0);
    return !Number.isFinite(last) || last <= 0 || last > now || now - last >= ARCHIVE_AUTO_CLEANUP_INTERVAL_MS;
  } catch {
    return false;
  }
};

export const markArchiveAutoCleanupRan = (now = Date.now()) => {
  try {
    localStorage.setItem(ARCHIVE_AUTO_CLEANUP_LAST_RUN_LOCAL_KEY, String(now));
  } catch {
    // Optional bookkeeping.
  }
};

/** Removes stored entries older than `days`; returns the removed entries (for undo). */
export const pruneStoredArchiveItems = (days: number): ArchiveItem[] => {
  if (!days) return [];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const current = loadArchiveItems();
  if (!Array.isArray(current)) return [];
  const removed = current.filter((item) => typeof item.archivedAt === 'number' && item.archivedAt < cutoff);
  if (!removed.length) return [];
  const removedIds = new Set(removed.map((item) => item.id));
  saveArchiveItems(current.filter((item) => !removedIds.has(item.id)));
  return removed;
};

/** Puts previously removed entries back (re-reads storage first, so nothing newer is lost). */
export const reinsertStoredArchiveItems = (items: ArchiveItem[]) => {
  if (!items.length) return;
  const current = loadArchiveItems();
  const currentIds = new Set((Array.isArray(current) ? current : []).map((item) => item.id));
  saveArchiveItems([...(Array.isArray(current) ? current : []), ...items.filter((item) => !currentIds.has(item.id))]);
};

/** yyyy-MM-dd in the device's local time zone (toISOString would give the UTC date). */
const toLocalDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const NOTE_TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const buildDynamicArchiveItems = () => {
  const now = Date.now();
  const todayKey = toLocalDateKey(new Date());
  const asArray = <T,>(value: T[] | unknown): T[] => (Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object') : []);
  const countdowns = asArray<CountdownItem>(loadJson<unknown>(COUNTDOWNS_ARRAY_KEY, []));
  const checklist = asArray<WeeklyChecklistItem>(loadJson<unknown>(WEEKLY_CHECKLIST_KEY, []));
  // Only notes still inside the 30-day trash window (older ones are purged by Not Defteri).
  const notesTrash = asArray<DeletedNoteItem>(loadJson<unknown>(NOTES_TRASH_KEY, []))
    .filter((item) => item.note && typeof item.note === 'object' && typeof item.deletedAt === 'number' && item.deletedAt + NOTE_TRASH_RETENTION_MS > now);
  const books = asArray<BookItem>(loadJson<unknown>(KITAPLIK_BOOKS_KEY, []));
  const cinemaItems = asArray<CinemaItem>(loadJson<unknown>(SINEMA_LIST_KEY, []));
  const customEvents = asArray<CustomEvent>(loadJson<unknown>(CUSTOM_EVENTS_KEY, []));

  const completedChecklistItems = checklist
    .filter((item) => item.done)
    .map((item) => ({
      id: `dynamic-checklist-completed-${item.id}`,
      source: 'checklist',
      reason: 'completed',
      title: item.text,
      archivedAt: item.completedAt || item.createdAt || now,
      originalId: item.id,
      payload: item,
    } satisfies ArchiveItem));

  const expiredCountdowns = countdowns
    .filter((item) => new Date(item.targetDate).getTime() <= now)
    .map((item) => ({
      id: `dynamic-expired-countdown-${item.id}`,
      source: 'countdown',
      reason: 'expired',
      title: item.title,
      date: toLocalDateKey(new Date(item.targetDate)),
      archivedAt: new Date(item.targetDate).getTime(),
      originalId: item.id,
      payload: item,
    } satisfies ArchiveItem));

  const trashedNotes = notesTrash.map((item) => ({
    id: `dynamic-note-trash-${item.id}`,
    source: 'note',
    reason: 'trash',
    title: item.note.title || 'Başlıksız Not',
    description: typeof item.note.content === 'string' ? item.note.content : undefined,
    archivedAt: item.deletedAt,
    originalId: item.note.id,
    payload: item,
  } satisfies ArchiveItem));

  const completedBooks = books
    .filter((item) => item.status === 'Okudum')
    .map((item) => ({
      id: `dynamic-book-completed-${item.id}`,
      source: 'book',
      reason: 'completed',
      title: item.title,
      description: item.author,
      archivedAt: item.finishedAt || item.startedAt || item.createdAt,
      originalId: item.id,
      payload: item,
    } satisfies ArchiveItem));

  const watchedItems = cinemaItems
    .filter((item) => item.status === 'İzledim')
    .map((item) => ({
      id: `dynamic-cinema-completed-${item.id}`,
      source: 'cinema',
      reason: 'completed',
      title: item.title,
      description: `${item.category}${item.year ? ` • ${item.year}` : ''}`,
      archivedAt: item.finishedAt || item.startedAt || item.createdAt,
      originalId: item.id,
      payload: item,
    } satisfies ArchiveItem));

  const pastEvents = customEvents
    .filter((item) => !item.recurrence)
    .filter((item) => (item.endDate || item.date) < todayKey)
    .map((item) => ({
      id: `dynamic-calendar-past-${item.id}`,
      source: 'calendar',
      reason: 'past',
      title: item.title || 'Başlıksız',
      description: item.description,
      date: item.date,
      endDate: item.endDate,
      time: item.time,
      endTime: item.endTime,
      archivedAt: new Date(`${item.endDate || item.date}T23:59:59`).getTime(),
      originalId: item.id,
      payload: item,
    } satisfies ArchiveItem));

  return [...completedChecklistItems, ...expiredCountdowns, ...trashedNotes, ...completedBooks, ...watchedItems, ...pastEvents].sort((a, b) => b.archivedAt - a.archivedAt);
};
