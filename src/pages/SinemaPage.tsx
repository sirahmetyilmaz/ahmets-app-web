import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SINEMA_LIST_KEY,
  applyCinemaStatusChange,
  cinemaDatesDropped,
  copyText,
  downloadTextFile,
  loadJson,
  nextCinemaStatus,
  normalizeCinemaItem,
  parseDurationToMinutes,
  ToolIcon,
} from '../app/shared';
import type { CinemaItem } from '../app/shared';
import { appendArchiveItems, createArchiveItem, loadArchiveItems, saveArchiveItems } from '../archive';
import { isStoredArrayUnreadable, mutateStoredArray, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { CinemaCard, type CinemaCardActions } from './sinema/CinemaCard';
import { CinemaDetailsModal } from './sinema/CinemaDetailsModal';
import { CinemaDiscoverPanel } from './sinema/CinemaDiscoverPanel';
import { CinemaEntryModal } from './sinema/CinemaEntryModal';
import { CinemaImportModal } from './sinema/CinemaImportModal';
import { OverflowMenu } from './sinema/OverflowMenu';
import { TonightPicker } from './sinema/TonightPickerModal';
import {
  CINEMA_SORT_LABELS,
  CINEMA_STATUSES,
  applyCinemaProgress,
  buildCinemaJsonExport,
  formatCinemaProgress,
  CINEMA_PROGRESS_MAX_EPISODE,
  CINEMA_PROGRESS_MAX_SEASON,
  advanceEpisodeProgress,
  fetchTmdbDetails,
  normalizeProgressNumber,
  readCinemaProgress,
  seasonEpisodesFromDetails,
  type CinemaProgress,
  buildCinemaTextExport,
  dateInputToTimestamp,
  loadCinemaUiPrefs,
  saveCinemaUiPrefs,
  sortCinemaItems,
  splitGenres,
  timestampToDateInput,
  type CinemaMergeResult,
  type CinemaSort,
  type CinemaSuggestion,
  type CinemaUiPrefs,
  type CinemaPersonCredit,
} from './sinema/cinemaModel';

const MEDIA_PAGE_SIZE = 40;

const formatTotalMinutes = (totalMinutes: number) => {
  if (totalMinutes <= 0) return '0 dk';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes} dk`;
  return `${hours.toLocaleString('tr-TR')} sa${minutes ? ` ${minutes} dk` : ''}`;
};

const loadStoredItems = () => {
  const stored = loadJson<unknown>(SINEMA_LIST_KEY, []);
  return (Array.isArray(stored) ? stored : [])
    .map((entry, index) => normalizeCinemaItem(entry as Partial<CinemaItem>, index))
    .filter((item): item is CinemaItem => item !== null);
};

/**
 * For undo actions that outlive the page: edit the stored list directly (raw entries are kept
 * as-is), then tell the live page instance (if any) to reload. Never writes over unreadable data.
 */
const mutateStoredList = (mutate: (list: Partial<CinemaItem>[]) => Partial<CinemaItem>[], notify = true) => {
  const ok = mutateStoredArray<Partial<CinemaItem>>(SINEMA_LIST_KEY, mutate);
  if (ok && notify) notifyStorageRestored(SINEMA_LIST_KEY);
  return ok;
};

/** Id a stored entry gets after normalizing (legacy entries without id get a deterministic one). */
const storedCinemaId = (entry: Partial<CinemaItem>, index: number) => normalizeCinemaItem(entry, index)?.id;

type DateModalState = { itemId: string; mode: 'start' | 'finish'; value: string; error: string } | null;
type EntryState = { open: boolean; editing: CinemaItem | null; prefill: Partial<CinemaItem> | null };

export function SinemaPage() {
  const [items, setItems] = useState<CinemaItem[]>(loadStoredItems);
  const [prefs, setPrefs] = useState<CinemaUiPrefs>(loadCinemaUiPrefs);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(MEDIA_PAGE_SIZE);
  const [entry, setEntry] = useState<EntryState>({ open: false, editing: null, prefill: null });
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [tonightOpen, setTonightOpen] = useState(false);
  const [dateModal, setDateModal] = useState<DateModalState>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; confirmLabel: string; onConfirm: () => void } | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const mountedRef = useRef(true);
  const { showToast } = useToast();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The list is only written after a user change, never just because the page was opened
  // (StrictMode-safe: compared with the last saved JSON), and never over unreadable data.
  const [listUnreadable] = useState(() => isStoredArrayUnreadable(SINEMA_LIST_KEY));
  const markItemsSaved = usePersistOnChange(SINEMA_LIST_KEY, items, listUnreadable);

  // A write made outside this page instance (late undo, note flushed by a replaced instance): reload.
  useStorageRestoreListener([SINEMA_LIST_KEY], () => {
    const next = loadStoredItems();
    markItemsSaved(next);
    setItems(next);
  });

  useEffect(() => {
    saveCinemaUiPrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    setVisibleCount(MEDIA_PAGE_SIZE);
  }, [search, prefs.statusFilter, prefs.categoryFilter, prefs.genreFilter, prefs.sortBy, prefs.favoritesOnly]);

  const updatePrefs = (patch: Partial<CinemaUiPrefs>) => setPrefs((current) => ({ ...current, ...patch }));

  /* ---------------- Derived data ---------------- */

  const genreOptions = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((item) => splitGenres(item.genre).forEach((token) => counts.set(token, (counts.get(token) || 0) + 1)));
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'));
  }, [items]);

  const matchesSearch = useCallback((item: CinemaItem) => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    if (!q) return true;
    return [item.title, item.year, item.genre, item.duration, item.imdbRating, item.note].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q);
  }, [search]);

  const matchesNonStatus = useCallback((item: CinemaItem) => {
    if (prefs.categoryFilter !== 'Tümü' && item.category !== prefs.categoryFilter) return false;
    if (prefs.genreFilter !== 'Tümü' && !splitGenres(item.genre).some((token) => token.toLocaleLowerCase('tr-TR') === prefs.genreFilter.toLocaleLowerCase('tr-TR'))) return false;
    if (prefs.favoritesOnly && !item.isFavorite) return false;
    return matchesSearch(item);
  }, [matchesSearch, prefs.categoryFilter, prefs.favoritesOnly, prefs.genreFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { Tümü: 0, 'İzleyeceğim': 0, 'İzliyorum': 0, 'İzledim': 0 };
    items.forEach((item) => {
      if (!matchesNonStatus(item)) return;
      counts['Tümü'] += 1;
      counts[item.status] = (counts[item.status] || 0) + 1;
    });
    return counts;
  }, [items, matchesNonStatus]);

  const filtered = useMemo(() => sortCinemaItems(
    items.filter((item) => (prefs.statusFilter === 'Tümü' || item.status === prefs.statusFilter) && matchesNonStatus(item)),
    prefs.sortBy,
  ), [items, matchesNonStatus, prefs.sortBy, prefs.statusFilter]);
  const visibleItems = filtered.slice(0, visibleCount);
  const filtersActive = prefs.statusFilter !== 'Tümü' || prefs.categoryFilter !== 'Tümü' || prefs.genreFilter !== 'Tümü' || prefs.favoritesOnly || Boolean(search.trim());

  const stats = useMemo(() => {
    const now = new Date();
    const byStatus: Record<CinemaItem['status'], number> = { 'İzleyeceğim': 0, 'İzliyorum': 0, 'İzledim': 0 };
    let watchedThisYear = 0;
    let watchedThisMonth = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    let filmMinutes = 0;
    items.forEach((item) => {
      byStatus[item.status] = (byStatus[item.status] || 0) + 1;
      if (item.status === 'İzledim' && item.finishedAt) {
        const finished = new Date(item.finishedAt);
        if (finished.getFullYear() === now.getFullYear()) {
          watchedThisYear += 1;
          if (finished.getMonth() === now.getMonth()) watchedThisMonth += 1;
        }
      }
      if (typeof item.personalRating === 'number') {
        ratingSum += item.personalRating;
        ratingCount += 1;
      }
      if (item.category === 'Film' && item.status === 'İzledim') filmMinutes += parseDurationToMinutes(item.duration) || 0;
    });
    return {
      byStatus,
      watchedThisYear,
      watchedThisMonth,
      averageRating: ratingCount ? (ratingSum / ratingCount).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) : null,
      ratingCount,
      filmMinutes,
      topGenres: genreOptions.slice(0, 3).map(([name]) => name),
    };
  }, [genreOptions, items]);

  /* ---------------- Mutations ---------------- */

  const patchItem = useCallback((id: string, patch: Partial<CinemaItem>) => {
    setItems((prev) => prev.map((item) => (item.id === id ? normalizeCinemaItem({ ...item, ...patch }) || item : item)));
  }, []);

  /** Restores selected fields of a snapshot, in state or (when the page is gone) in storage. */
  const restoreFields = useCallback((snapshot: CinemaItem, fields: Array<keyof CinemaItem>) => {
    const pick = (target: Partial<CinemaItem>) => {
      const next: Record<string, unknown> = { ...target };
      fields.forEach((field) => { next[field] = snapshot[field]; });
      return next as Partial<CinemaItem>;
    };
    if (!mountedRef.current) {
      mutateStoredList((list) => list.map((entry, index) => (storedCinemaId(entry, index) === snapshot.id ? pick(entry) : entry)));
      return;
    }
    setItems((prev) => prev.map((item) => (item.id === snapshot.id ? normalizeCinemaItem(pick(item)) || item : item)));
  }, []);

  const setStatus = useCallback((item: CinemaItem, status: CinemaItem['status']) => {
    const current = itemsRef.current.find((entry) => entry.id === item.id);
    if (!current || current.status === status) return;
    const next = applyCinemaStatusChange(current, status);
    setItems((prev) => prev.map((entry) => (entry.id === current.id ? next : entry)));
    if (cinemaDatesDropped(current, next)) {
      showToast({
        message: `“${current.title}”: durum ${status}; tarihler temizlendi.`,
        action: { label: 'Geri al', onAction: () => restoreFields(current, ['status', 'startedAt', 'finishedAt']) },
      });
    }
  }, [restoreFields, showToast]);

  /** Series episode progress (undefined clears it). "İzleyeceğim" → "İzliyorum" when progress starts. */
  const setProgress = useCallback((item: CinemaItem, progress: CinemaProgress | undefined, message?: string) => {
    const current = itemsRef.current.find((entry) => entry.id === item.id);
    if (!current) return;
    const next = applyCinemaProgress(current, progress);
    if (next === current) return;
    setItems((prev) => prev.map((entry) => (entry.id === current.id ? next : entry)));
    const statusNote = next.status !== current.status ? ` Durum: ${next.status}.` : '';
    if (message || statusNote) {
      showToast({
        message: `${message || `“${current.title}”: bölüm ilerlemesi kaydedildi.`}${statusNote}`,
        tone: 'success',
        action: { label: 'Geri al', onAction: () => restoreFields(current, ['progress' as keyof CinemaItem, 'status', 'startedAt', 'finishedAt']) },
      });
    }
  }, [restoreFields, showToast]);

  const advancingRef = useRef(false);
  const advanceEpisode = useCallback(async (item: CinemaItem) => {
    if (advancingRef.current) return;
    const current = itemsRef.current.find((entry) => entry.id === item.id);
    if (!current) return;
    let fetched: Partial<CinemaProgress> = {};
    const hasTmdb = Boolean((current.tmdbId && current.tmdbType) || (current.imdbId && /^tt\d{5,12}$/.test(current.imdbId)));
    if (!readCinemaProgress(current)?.seasonEpisodes && current.category === 'Dizi' && current.tmdbType !== 'movie' && hasTmdb) {
      advancingRef.current = true;
      try {
        const details = await fetchTmdbDetails({ tmdbId: current.tmdbId, tmdbType: current.tmdbType, imdbId: current.imdbId });
        if (details.tmdbType === 'tv') {
          const totalSeasons = normalizeProgressNumber(details.seasons, CINEMA_PROGRESS_MAX_SEASON);
          const totalEpisodes = normalizeProgressNumber(details.episodes, CINEMA_PROGRESS_MAX_EPISODE);
          const seasonEpisodes = seasonEpisodesFromDetails(details);
          fetched = {
            ...(totalSeasons ? { totalSeasons } : {}),
            ...(totalEpisodes ? { totalEpisodes } : {}),
            ...(seasonEpisodes ? { seasonEpisodes } : {}),
          };
        }
      } catch {
        // Counts are optional; fall back to a plain +1.
      } finally {
        advancingRef.current = false;
      }
    }
    const latest = itemsRef.current.find((entry) => entry.id === item.id);
    if (!latest) return;
    const stored = readCinemaProgress(latest);
    const result = advanceEpisodeProgress(stored ? { ...stored, ...fetched } : undefined);
    if (result.kind === 'limit') {
      showToast({ message: 'Bölüm numarası üst sınıra ulaştı.', tone: 'error' });
      return;
    }
    if (result.kind === 'finished') {
      showToast({
        message: 'Dizinin son bölümünü izledin.',
        tone: 'success',
        action: { label: 'İzledim yap', onAction: () => setStatus(latest, 'İzledim') },
      });
      return;
    }
    const next = stored ? result.progress : { ...result.progress, ...fetched };
    setProgress(latest, next, `“${latest.title}”: ${formatCinemaProgress(next)} izlendi.`);
  }, [setProgress, setStatus, showToast]);

  const removeArchiveEntries = (archiveIds: string[]) => {
    if (archiveIds.length === 0) return;
    const ids = new Set(archiveIds);
    try {
      const current = loadArchiveItems();
      if (Array.isArray(current)) saveArchiveItems(current.filter((archiveEntry) => !ids.has(archiveEntry.id)));
    } catch {
      // A leftover archive copy is harmless; the item is back in the list either way.
    }
  };

  /** Deletes items (moving them to the archive) and offers "Geri al" that restores them in place. */
  const deleteItemsWithUndo = useCallback((targetIds: Set<string>, message: string) => {
    const removed = itemsRef.current
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => targetIds.has(item.id));
    if (removed.length === 0) return;
    const archiveEntries = removed.map(({ item }) => createArchiveItem({
      source: 'cinema',
      reason: 'deleted',
      title: item.title,
      description: `${item.category}${item.year ? ` • ${item.year}` : ''}`,
      originalId: item.id,
      payload: item,
    }));
    appendArchiveItems(...archiveEntries);
    setItems((prev) => prev.filter((item) => !targetIds.has(item.id)));
    setDetailsId((current) => (current && targetIds.has(current) ? null : current));
    showToast({
      message,
      action: {
        label: 'Geri al',
        onAction: () => {
          const restoreInto = <T extends { id?: string }>(list: T[]) => {
            const existingIds = new Set(list.map((item) => item.id));
            const next = [...list];
            removed.forEach(({ item, index }) => {
              if (existingIds.has(item.id)) return;
              next.splice(Math.min(index, next.length), 0, item as unknown as T);
            });
            return next;
          };
          if (!mountedRef.current) {
            // The toast outlived the page: restore into storage (the live page reloads) and keep the archive copy.
            if (!mutateStoredList((list) => restoreInto(list))) {
              showToast({ message: 'Liste okunamadı; silinenler Arşiv’de duruyor.', tone: 'error' });
            }
            return;
          }
          setItems((prev) => restoreInto(prev));
          removeArchiveEntries(archiveEntries.map((archiveEntry) => archiveEntry.id));
        },
      },
    });
  }, [showToast]);

  // Note flushed while its editor unmounts. If this page instance is gone afterwards (e.g. replaced
  // on a sync remount), the live instance — which read storage before this write — reloads.
  const persistNoteToStorage = useCallback((id: string, note: string) => {
    let wrote = false;
    mutateStoredList((list) => list.map((stored, index) => {
      if (storedCinemaId(stored, index) !== id) return stored;
      wrote = true;
      return normalizeCinemaItem({ ...stored, note }, index) || stored;
    }), false);
    if (!wrote) return;
    window.setTimeout(() => {
      if (!mountedRef.current) notifyStorageRestored(SINEMA_LIST_KEY);
    }, 0);
  }, []);

  const clearDates = useCallback((item: CinemaItem) => {
    const current = itemsRef.current.find((entry) => entry.id === item.id);
    if (!current || (!current.startedAt && !current.finishedAt)) return;
    setItems((prev) => prev.map((entry) => (entry.id === current.id ? { ...entry, startedAt: undefined, finishedAt: undefined } : entry)));
    showToast({
      message: `“${current.title}”: tarihler temizlendi.`,
      action: { label: 'Geri al', onAction: () => restoreFields(current, ['startedAt', 'finishedAt']) },
    });
  }, [restoreFields, showToast]);

  const openDateModal = useCallback((item: CinemaItem, mode: 'start' | 'finish') => {
    const value = mode === 'start' ? item.startedAt : item.finishedAt;
    setDateModal({ itemId: item.id, mode, value: timestampToDateInput(value || Date.now()), error: '' });
  }, []);

  const applyDate = () => {
    if (!dateModal) return;
    const current = itemsRef.current.find((item) => item.id === dateModal.itemId);
    if (!current) {
      setDateModal(null);
      return;
    }
    const original = dateModal.mode === 'start' ? current.startedAt : current.finishedAt;
    const picked = dateInputToTimestamp(dateModal.value, original);
    if (!picked) {
      setDateModal({ ...dateModal, error: 'Geçerli bir tarih seç.' });
      return;
    }
    const sameDay = (a: number, b: number) => timestampToDateInput(a) === timestampToDateInput(b);
    if (dateModal.mode === 'start' && current.finishedAt && picked > current.finishedAt && !sameDay(picked, current.finishedAt)) {
      setDateModal({ ...dateModal, error: `Başlama tarihi bitiş tarihinden (${timestampToDateInput(current.finishedAt)}) sonra olamaz.` });
      return;
    }
    if (dateModal.mode === 'finish' && current.startedAt && picked < current.startedAt && !sameDay(picked, current.startedAt)) {
      setDateModal({ ...dateModal, error: `Bitiş tarihi başlama tarihinden (${timestampToDateInput(current.startedAt)}) önce olamaz.` });
      return;
    }
    const next: CinemaItem = dateModal.mode === 'start'
      ? { ...current, startedAt: picked, status: current.status === 'İzleyeceğim' ? 'İzliyorum' : current.status }
      : { ...current, finishedAt: picked, status: 'İzledim' };
    setItems((prev) => prev.map((item) => (item.id === current.id ? next : item)));
    setDateModal(null);
  };

  const removeDateFromModal = () => {
    if (!dateModal) return;
    const current = itemsRef.current.find((item) => item.id === dateModal.itemId);
    setDateModal(null);
    if (!current) return;
    const field = dateModal.mode === 'start' ? 'startedAt' : 'finishedAt';
    if (!current[field]) return;
    setItems((prev) => prev.map((item) => (item.id === current.id ? { ...item, [field]: undefined } : item)));
    showToast({
      message: dateModal.mode === 'start' ? 'Başlama tarihi kaldırıldı.' : 'Bitiş tarihi kaldırıldı.',
      action: { label: 'Geri al', onAction: () => restoreFields(current, [field]) },
    });
  };

  const handleEntrySubmit = (submitted: CinemaItem, previous: CinemaItem | null) => {
    const latest = previous ? itemsRef.current.find((item) => item.id === previous.id) : undefined;
    if (previous && latest) {
      // 3-way merge: fields the form did not touch keep any change saved meanwhile (e.g. a note
      // committed from the detail sheet, or a TMDb match), so nothing is silently overwritten.
      const merged: Record<string, unknown> = { ...submitted };
      const keys = new Set([...Object.keys(previous), ...Object.keys(latest)]);
      keys.forEach((key) => {
        const field = key as keyof CinemaItem;
        if (submitted[field] === previous[field] && latest[field] !== previous[field]) merged[key] = latest[field];
      });
      const next = normalizeCinemaItem(merged as Partial<CinemaItem>) || submitted;
      setItems((prev) => prev.map((item) => (item.id === previous.id ? next : item)));
      if (cinemaDatesDropped(latest, next)) {
        showToast({
          message: 'Kayıt güncellendi; durum değiştiği için bazı tarihler temizlendi.',
          action: { label: 'Geri al', onAction: () => restoreFields(latest, Object.keys({ ...latest, ...next }) as Array<keyof CinemaItem>) },
        });
      } else {
        showToast({ message: 'Kayıt güncellendi.', tone: 'success' });
      }
    } else {
      setItems((prev) => [submitted, ...prev]);
      showToast({ message: `“${submitted.title}” eklendi.`, tone: 'success', action: { label: 'Aç', onAction: () => { if (mountedRef.current) setDetailsId(submitted.id); } } });
    }
    setEntry({ open: false, editing: null, prefill: null });
  };

  const handleImportApply = (result: CinemaMergeResult) => {
    const previousById = new Map(itemsRef.current.map((item) => [item.id, item]));
    const addedIds = new Set(result.next.filter((item) => !previousById.has(item.id)).map((item) => item.id));
    const enrichedPrevious = result.next
      .filter((item) => previousById.has(item.id) && previousById.get(item.id) !== item)
      .map((item) => previousById.get(item.id) as CinemaItem);
    setItems(result.next);
    setImportOpen(false);
    showToast({
      message: `${result.added} kayıt eklendi${result.enriched ? `, ${result.enriched} kayıt tamamlandı` : ''}.`,
      tone: 'success',
      action: {
        label: 'Geri al',
        onAction: () => {
          const enrichedById = new Map(enrichedPrevious.map((item) => [item.id, item]));
          const undo = <T extends Partial<CinemaItem>>(list: T[]) => list
            .filter((item) => !addedIds.has(String(item?.id)))
            .map((item) => (enrichedById.get(String(item?.id)) as unknown as T) || item);
          if (!mountedRef.current) {
            mutateStoredList((list) => undo(list));
            return;
          }
          setItems((prev) => undo(prev));
        },
      },
    });
  };

  const exportJson = () => {
    downloadTextFile(`sinema-yedek-${timestampToDateInput(Date.now())}.json`, buildCinemaJsonExport(itemsRef.current));
    showToast({ message: `${itemsRef.current.length} kaydın tam yedeği (.json) indirildi.`, tone: 'success' });
  };

  const exportText = async (mode: 'download' | 'copy') => {
    const payload = buildCinemaTextExport(filtered);
    if (mode === 'copy') {
      try {
        await copyText(payload);
        showToast({ message: `${filtered.length} kayıt metin listesi olarak kopyalandı. (Puan, tarih ve favori bilgisi içermez; tam yedek için JSON kullan.)`, tone: 'success' });
      } catch {
        showToast({ message: 'Panoya kopyalanamadı; “Metin listesi indir”i dene.', tone: 'error' });
      }
      return;
    }
    downloadTextFile(`sinema-metin-listesi-${timestampToDateInput(Date.now())}.txt`, payload);
    showToast({ message: `${filtered.length} kayıt metin listesi (.txt) olarak indirildi. Puan, tarih ve favori içermez; tam yedek için JSON kullan.`, tone: 'info' });
  };

  const confirmDeleteFiltered = () => {
    if (filtered.length === 0) return;
    const targetIds = new Set(filtered.map((item) => item.id));
    setConfirmState({
      title: 'Filtredekileri sil',
      message: `Filtrede görünen ${targetIds.size} kayıt silinecek ve arşive taşınacak.`,
      confirmLabel: `${targetIds.size} kaydı sil`,
      onConfirm: () => deleteItemsWithUndo(targetIds, `${targetIds.size} kayıt silindi.`),
    });
  };

  const confirmDeleteAll = () => {
    if (items.length === 0) return;
    const targetIds = new Set(items.map((item) => item.id));
    setConfirmState({
      title: 'Tümünü sil',
      message: `Listedeki ${targetIds.size} kaydın tamamı silinecek ve arşive taşınacak.`,
      confirmLabel: 'Tümünü sil',
      onConfirm: () => {
        deleteItemsWithUndo(targetIds, `${targetIds.size} kayıt silindi.`);
        updatePrefs({ statusFilter: 'Tümü', categoryFilter: 'Tümü', genreFilter: 'Tümü', favoritesOnly: false });
        setSearch('');
      },
    });
  };

  const resetFilters = () => {
    updatePrefs({ statusFilter: 'Tümü', categoryFilter: 'Tümü', genreFilter: 'Tümü', favoritesOnly: false });
    setSearch('');
  };

  const findExisting = useCallback((suggestion: CinemaSuggestion) => itemsRef.current.find((item) => (
    (suggestion.tmdbId && item.tmdbId === suggestion.tmdbId && item.tmdbType === suggestion.tmdbType)
    || (suggestion.imdbId && item.imdbId === suggestion.imdbId)
    || (item.category === suggestion.category
      && item.title.toLocaleLowerCase('tr-TR') === suggestion.title.toLocaleLowerCase('tr-TR')
      && (!suggestion.year || !item.year || item.year.slice(0, 4) === suggestion.year.slice(0, 4)))
  )), []);

  const pickDiscover = (suggestion: CinemaSuggestion) => {
    const existing = findExisting(suggestion);
    if (existing) {
      setDetailsId(existing.id);
      return;
    }
    setEntry({
      open: true,
      editing: null,
      prefill: {
        title: suggestion.title,
        category: suggestion.category,
        year: suggestion.year,
        coverUrl: suggestion.poster,
        genre: suggestion.genre,
        tmdbId: suggestion.tmdbId,
        tmdbType: suggestion.tmdbType,
        imdbId: suggestion.imdbId,
        status: 'İzleyeceğim',
      },
    });
  };

  /** One-tap "+ İzleyeceğim" from a director / actor panel; undoable while the item is untouched. */
  const quickAddCredit = (credit: CinemaPersonCredit) => {
    const category = credit.tmdbType === 'tv' ? 'Dizi' : 'Film';
    const existing = findExisting({ title: credit.title, category, year: credit.year, tmdbId: credit.tmdbId, tmdbType: credit.tmdbType } as CinemaSuggestion);
    if (existing) {
      showToast({ message: `“${existing.title}” zaten listende (${existing.status}).`, tone: 'info' });
      return;
    }
    const now = Date.now();
    const added = normalizeCinemaItem({
      id: `${now}`,
      createdAt: now,
      title: credit.title,
      category,
      year: credit.year,
      coverUrl: credit.posterUrl,
      tmdbId: credit.tmdbId,
      tmdbType: credit.tmdbType,
      status: 'İzleyeceğim',
    });
    if (!added) return;
    setItems((prev) => [added, ...prev]);
    showToast({
      message: `“${added.title}” İzleyeceğim listesine eklendi.`,
      tone: 'success',
      action: {
        label: 'Geri al',
        // Only removes it if nothing was changed on it since (never drops later edits).
        onAction: () => setItems((prev) => prev.filter((entry) => entry.id !== added.id || JSON.stringify(entry) !== JSON.stringify(added))),
      },
    });
  };

  // Stable card actions (cards are memoized); handlers read the latest list through refs.
  const handlersRef = useRef({ setStatus, clearDates, openDateModal, deleteItemsWithUndo, patchItem, advanceEpisode });
  handlersRef.current = { setStatus, clearDates, openDateModal, deleteItemsWithUndo, patchItem, advanceEpisode };
  const cardActions = useMemo<CinemaCardActions>(() => ({
    onOpenDetails: (item) => setDetailsId(item.id),
    onAdvanceEpisode: (item) => handlersRef.current.advanceEpisode(item),
    onEdit: (item) => setEntry({ open: true, editing: item, prefill: null }),
    onCycleStatus: (item) => handlersRef.current.setStatus(item, nextCinemaStatus(item.status)),
    onSetStatus: (item, status) => handlersRef.current.setStatus(item, status),
    onToggleFavorite: (item) => handlersRef.current.patchItem(item.id, { isFavorite: !item.isFavorite }),
    onToggleRevisit: (item) => handlersRef.current.patchItem(item.id, { wouldRevisit: !item.wouldRevisit }),
    onPickDate: (item, mode) => handlersRef.current.openDateModal(item, mode),
    onClearDates: (item) => handlersRef.current.clearDates(item),
    onDelete: (item) => handlersRef.current.deleteItemsWithUndo(new Set([item.id]), `“${item.title}” silindi.`),
  }), []);

  const detailsItem = detailsId ? items.find((item) => item.id === detailsId) || null : null;
  const dateItem = dateModal ? items.find((item) => item.id === dateModal.itemId) : undefined;

  return (
    <section className="sinema-page">
      {listUnreadable ? (
        <div className="card sn-list-card" role="alert">
          <strong>Kayıtlı film/dizi listesi okunamadı.</strong>
          <p className="sn-muted">Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor. Senkronizasyonu bekle ya da Yedekler sayfasından geri yükle.</p>
        </div>
      ) : null}
      <header className="card sn-head">
        <div className="sn-head-text">
          <h2 className="sn-title">{items.length} kayıt</h2>
          <p className="sn-muted">
            {stats.byStatus['İzleyeceğim']} izlenecek · {stats.byStatus['İzliyorum']} izleniyor · {stats.byStatus['İzledim']} izlendi
          </p>
        </div>
        <div className="sn-head-actions">
          <button type="button" className="primary-btn sn-btn" onClick={() => setEntry({ open: true, editing: null, prefill: null })}>+ Ekle</button>
          <button type="button" className={`secondary-btn sn-btn${discoverOpen ? ' is-active' : ''}`} aria-pressed={discoverOpen} onClick={() => setDiscoverOpen((current) => !current)}>Keşfet</button>
          <button type="button" className="secondary-btn sn-btn sn-tonight-btn" onClick={() => setTonightOpen(true)} disabled={items.length === 0} title="Listenden bu akşam için rastgele bir şey seç">
            <ToolIcon name="dice" className="tool-icon" /> Ne izlesem?
          </button>
          <OverflowMenu
            label="Diğer işlemler"
            items={[
              { label: 'İçe aktar (metin / JSON)…', onSelect: () => setImportOpen(true) },
              { label: 'JSON yedeği indir (tüm alanlar)', onSelect: exportJson, disabled: items.length === 0, separated: true },
              { label: 'Metin listesi indir (filtredekiler)', onSelect: () => void exportText('download'), disabled: filtered.length === 0 },
              { label: 'Metin listesini kopyala', onSelect: () => void exportText('copy'), disabled: filtered.length === 0 },
              { label: `Filtredekileri sil (${filtered.length})`, onSelect: confirmDeleteFiltered, disabled: filtered.length === 0 || !filtersActive, tone: 'danger', separated: true },
              { label: 'Tümünü sil', onSelect: confirmDeleteAll, disabled: items.length === 0, tone: 'danger' },
            ]}
          />
        </div>
      </header>

      <div className="sn-stats" aria-label="Sinema istatistikleri">
        <div className="sn-stat">
          <span>Bu yıl izlenen</span>
          <strong>{stats.watchedThisYear}</strong>
          <small>Bu ay: {stats.watchedThisMonth}</small>
        </div>
        <div className="sn-stat">
          <span>Ortalama puanım</span>
          <strong>{stats.averageRating ?? '–'}</strong>
          <small>{stats.ratingCount} puanlı kayıt</small>
        </div>
        <div className="sn-stat">
          <span>İzlenen film süresi</span>
          <strong>{formatTotalMinutes(stats.filmMinutes)}</strong>
          <small>“İzledim” filmler</small>
        </div>
        <div className="sn-stat">
          <span>En çok türler</span>
          <strong className="sn-stat-text">{stats.topGenres.length ? stats.topGenres.join(', ') : '–'}</strong>
          <small>Tüm kayıtlar</small>
        </div>
      </div>

      {discoverOpen ? (
        <CinemaDiscoverPanel
          initial={{ type: prefs.categoryFilter, genre: prefs.genreFilter }}
          isInList={(suggestion) => Boolean(findExisting(suggestion))}
          onPick={pickDiscover}
          onClose={() => setDiscoverOpen(false)}
        />
      ) : null}

      <div className="card sn-list-card">
        <div className="sn-toolbar">
          <input className="text-input sn-input sn-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Listede ara (ad, tür, yıl, not)…" aria-label="Sinema listesinde ara" />
          <select className="text-input sn-input sn-select" value={prefs.categoryFilter} onChange={(event) => updatePrefs({ categoryFilter: event.target.value as CinemaUiPrefs['categoryFilter'] })} aria-label="Format">
            <option value="Tümü">Film + Dizi</option>
            <option value="Film">Film</option>
            <option value="Dizi">Dizi</option>
          </select>
          <select className="text-input sn-input sn-select" value={prefs.genreFilter} onChange={(event) => updatePrefs({ genreFilter: event.target.value })} aria-label="Tür">
            <option value="Tümü">Tüm türler</option>
            {prefs.genreFilter !== 'Tümü' && !genreOptions.some(([name]) => name === prefs.genreFilter) ? <option value={prefs.genreFilter}>{prefs.genreFilter}</option> : null}
            {genreOptions.map(([name, count]) => <option key={name} value={name}>{name} ({count})</option>)}
          </select>
          <select className="text-input sn-input sn-select" value={prefs.sortBy} onChange={(event) => updatePrefs({ sortBy: event.target.value as CinemaSort })} aria-label="Sıralama">
            {(Object.keys(CINEMA_SORT_LABELS) as CinemaSort[]).map((sort) => <option key={sort} value={sort}>{CINEMA_SORT_LABELS[sort]}</option>)}
          </select>
          <div className="sn-seg sn-view-toggle" role="group" aria-label="Görünüm">
            <button type="button" className={prefs.view === 'list' ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={prefs.view === 'list'} onClick={() => updatePrefs({ view: 'list' })} title="Liste görünümü">☰ Liste</button>
            <button type="button" className={prefs.view === 'grid' ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={prefs.view === 'grid'} onClick={() => updatePrefs({ view: 'grid' })} title="Afiş görünümü">▦ Afiş</button>
          </div>
        </div>
        <div className="sn-status-row">
          <div className="sn-seg sn-status-filter" role="group" aria-label="Durum filtresi">
            {(['Tümü', ...CINEMA_STATUSES] as const).map((status) => (
              <button key={status} type="button" className={prefs.statusFilter === status ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={prefs.statusFilter === status} onClick={() => updatePrefs({ statusFilter: status })}>
                {status} <span className="sn-count">{statusCounts[status] || 0}</span>
              </button>
            ))}
          </div>
          <button type="button" className={prefs.favoritesOnly ? 'sn-toggle active' : 'sn-toggle'} aria-pressed={prefs.favoritesOnly} onClick={() => updatePrefs({ favoritesOnly: !prefs.favoritesOnly })}>♥ Favoriler</button>
          {filtersActive ? <button type="button" className="sn-link-btn" onClick={resetFilters}>Filtreleri temizle</button> : null}
        </div>

        {items.length === 0 ? (
          <div className="sn-empty">
            <strong>Listen boş.</strong>
            <span className="sn-muted">İzlediğin ya da izlemek istediğin bir film/dizi ekleyerek başla.</span>
            <div className="sn-empty-actions">
              <button type="button" className="primary-btn sn-btn" onClick={() => setEntry({ open: true, editing: null, prefill: null })}>+ Ekle</button>
              <button type="button" className="secondary-btn sn-btn" onClick={() => setImportOpen(true)}>İçe aktar</button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="sn-empty">
            <span className="sn-muted">Bu filtrelerle kayıt yok.</span>
            <button type="button" className="secondary-btn sn-btn" onClick={resetFilters}>Filtreleri temizle</button>
          </div>
        ) : (
          <div className={prefs.view === 'grid' ? 'sn-grid' : 'sn-list'}>
            {visibleItems.map((item) => <CinemaCard key={item.id} item={item} view={prefs.view} actions={cardActions} />)}
          </div>
        )}
        {filtered.length > visibleItems.length ? (
          <button type="button" className="secondary-btn sn-btn sn-load-more" onClick={() => setVisibleCount((current) => current + MEDIA_PAGE_SIZE)}>
            Daha fazla göster ({filtered.length - visibleItems.length} kayıt kaldı)
          </button>
        ) : null}
      </div>

      <CinemaEntryModal
        open={entry.open}
        editing={entry.editing}
        prefill={entry.prefill}
        items={items}
        onClose={() => setEntry({ open: false, editing: null, prefill: null })}
        onSubmit={handleEntrySubmit}
      />

      {detailsItem && !entry.open ? (
        <CinemaDetailsModal
          item={detailsItem}
          onClose={() => setDetailsId(null)}
          onPatch={(id, patch, message) => {
            patchItem(id, patch);
            if (message) showToast({ message, tone: 'success' });
          }}
          onNoteUnmountCommit={persistNoteToStorage}
          onEdit={(item) => setEntry({ open: true, editing: itemsRef.current.find((entryItem) => entryItem.id === item.id) || item, prefill: null })}
          onCycleStatus={(item) => setStatus(item, nextCinemaStatus(item.status))}
          onSetProgress={setProgress}
          allItems={items}
          onOpenItem={(item) => setDetailsId(item.id)}
          onQuickAdd={quickAddCredit}
        />
      ) : null}

      <TonightPicker
        open={tonightOpen}
        items={items}
        onClose={() => setTonightOpen(false)}
        onStart={(item) => {
          setStatus(item, 'İzliyorum');
          showToast({ message: `“${item.title}” izleniyor olarak işaretlendi. İyi seyirler!`, tone: 'success' });
        }}
        onOpenDetails={(item) => setDetailsId(item.id)}
      />

      <CinemaImportModal open={importOpen} items={items} onClose={() => setImportOpen(false)} onApply={handleImportApply} />

      <Modal
        open={dateModal !== null}
        title={dateModal?.mode === 'start' ? 'Başlama tarihi' : 'Bitiş tarihi'}
        onClose={() => setDateModal(null)}
        className="sn-modal"
        actions={(
          <>
            {dateItem && (dateModal?.mode === 'start' ? dateItem.startedAt : dateItem.finishedAt) ? (
              <button type="button" className="sn-ghost-btn sn-btn danger" onClick={removeDateFromModal}>Tarihi kaldır</button>
            ) : null}
            <button type="button" className="secondary-btn sn-btn" onClick={() => setDateModal(null)}>Vazgeç</button>
            <button type="button" className="primary-btn sn-btn" onClick={applyDate}>Kaydet</button>
          </>
        )}
      >
        <div className="sn-form">
          {dateItem ? <div className="sn-muted">{dateItem.title}</div> : null}
          <input
            className="text-input sn-input"
            type="date"
            value={dateModal?.value || ''}
            min={dateModal?.mode === 'finish' && dateItem?.startedAt ? timestampToDateInput(dateItem.startedAt) : undefined}
            max={dateModal?.mode === 'start' && dateItem?.finishedAt ? timestampToDateInput(dateItem.finishedAt) : undefined}
            onChange={(event) => setDateModal((current) => (current ? { ...current, value: event.target.value, error: '' } : current))}
            aria-label={dateModal?.mode === 'start' ? 'Başlama tarihi' : 'Bitiş tarihi'}
          />
          <span className="sn-hint">{dateModal?.mode === 'start' ? 'Kaydedince durum “İzleyeceğim” ise “İzliyorum” olur.' : 'Kaydedince durum “İzledim” olur.'}</span>
          {dateModal?.error ? <div className="sn-error" role="alert">{dateModal.error}</div> : null}
        </div>
      </Modal>

      <Modal
        open={confirmState !== null}
        title={confirmState?.title || ''}
        onClose={() => setConfirmState(null)}
        className="sn-modal"
        actions={(
          <>
            <button type="button" className="secondary-btn sn-btn" onClick={() => setConfirmState(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn sn-btn"
              onClick={() => {
                const action = confirmState?.onConfirm;
                setConfirmState(null);
                action?.();
              }}
            >
              {confirmState?.confirmLabel || 'Sil'}
            </button>
          </>
        )}
      >
        <p className="sn-muted">{confirmState?.message} Silinenler Arşiv’den geri alınabilir.</p>
      </Modal>
    </section>
  );
}
