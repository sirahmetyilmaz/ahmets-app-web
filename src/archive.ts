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

export const buildDynamicArchiveItems = () => {
  const now = Date.now();
  const todayKey = new Date().toISOString().slice(0, 10);
  const countdowns = loadJson<CountdownItem[]>(COUNTDOWNS_ARRAY_KEY, []);
  const checklist = loadJson<WeeklyChecklistItem[]>(WEEKLY_CHECKLIST_KEY, []);
  const notesTrash = loadJson<DeletedNoteItem[]>(NOTES_TRASH_KEY, []);
  const books = loadJson<BookItem[]>(KITAPLIK_BOOKS_KEY, []);
  const cinemaItems = loadJson<CinemaItem[]>(SINEMA_LIST_KEY, []);
  const customEvents = loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, []);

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
      date: item.targetDate.slice(0, 10),
      archivedAt: new Date(item.targetDate).getTime(),
      originalId: item.id,
      payload: item,
    } satisfies ArchiveItem));

  const trashedNotes = notesTrash.map((item) => ({
    id: `dynamic-note-trash-${item.id}`,
    source: 'note',
    reason: 'trash',
    title: item.note.title || 'Başlıksız Not',
    description: item.note.content,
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
