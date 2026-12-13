import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { loadJson, saveJson } from '../app/shared';
import { isStoredArrayUnreadable, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import {
  BACKLOGGD_EXPORT_SCRIPT,
  GAMES_KEY,
  GAMES_UI_PREFS_KEY,
  GAME_PLAYED_TYPES,
  GAME_SORT_MODES,
  GAME_STATUSES,
  applyGameStatus,
  applyIgdbLookup,
  applyIgdbMatch,
  applyPlayedType,
  backloggdUrl,
  buildGamesJsonExport,
  computeGameStats,
  createGameId,
  findSameGame,
  formatGameHours,
  formatRatingStars,
  gameFromIgdb,
  gameMatchesSearch,
  gameStateLabel,
  mergeImportedGames,
  normalizeGame,
  normalizeGameHours,
  normalizeGameRating,
  normalizeGames,
  parseGamesImport,
  parseGamesUiPrefs,
  pickGamesToEnrich,
  sortGames,
  statusLabel,
  type GameItem,
  type GamePlayedType,
  type GameSortMode,
  type GameStatus,
  type GamesImportResult,
  type GamesUiPrefs,
  type IgdbGame,
} from './games/gamesCore';
import { GamesServiceError, isIgdbConfigured, lookupIgdbGames, searchIgdbGames } from './games/igdbClient';

// '@Games:list' (synced) + '@Games:uiPrefs' (this device). Model + rules: ./games/gamesCore.ts
// (identical copy in the mobile app). IGDB search/covers go through the Worker.

const loadGames = () => normalizeGames(loadJson<unknown>(GAMES_KEY, []));

const PLATFORM_SUGGESTIONS = ['PC', 'PS5', 'PS4', 'Xbox Series X|S', 'Xbox One', 'Switch', 'Steam Deck', 'iOS', 'Android'];

const toDateInput = (value?: number) => {
  if (!value) return '';
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const fromDateInput = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime() : undefined;
};

const serviceMessage = (error: unknown) => (error instanceof GamesServiceError ? error.message : 'Oyunlar aranamadı. Biraz sonra tekrar dene.');

const downloadText = (filename: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

type DialogState = { mode: 'new' | 'edit'; game: GameItem } | null;

export function OyunlarPage() {
  const { showToast } = useToast();
  const [unreadable] = useState(() => isStoredArrayUnreadable(GAMES_KEY));
  const [games, setGames] = useState<GameItem[]>(loadGames);
  const [prefs, setPrefs] = useState<GamesUiPrefs>(() => parseGamesUiPrefs(loadJson<unknown>(GAMES_UI_PREFS_KEY, {})));
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [enriching, setEnriching] = useState<{ done: number; total: number } | null>(null);
  const mountedRef = useRef(true);
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const enrichAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      enrichAbortRef.current?.abort();
    };
  }, []);

  // Only user changes are written (opening the page never syncs) and never over unreadable data.
  const markSaved = usePersistOnChange(GAMES_KEY, games, unreadable);

  useStorageRestoreListener([GAMES_KEY], () => {
    const next = loadGames();
    markSaved(next);
    setGames(next);
  });

  const updatePrefs = (patch: GamesUiPrefs) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      try {
        saveJson(GAMES_UI_PREFS_KEY, next);
      } catch {
        // Device-only convenience; ignore storage errors.
      }
      return next;
    });
  };

  /** Live state while mounted; a late "Geri al" after leaving the page edits storage instead. */
  const applyUpdate = (producer: (current: GameItem[]) => GameItem[]) => {
    if (mountedRef.current) {
      setGames(producer);
      return;
    }
    if (isStoredArrayUnreadable(GAMES_KEY)) return;
    saveJson(GAMES_KEY, producer(loadGames()));
    notifyStorageRestored(GAMES_KEY);
  };

  const statusFilter = prefs.statusFilter || 'all';
  const sortBy = prefs.sortBy || 'newest';
  const stats = useMemo(() => computeGameStats(games), [games]);
  const visible = useMemo(
    () => sortGames(games.filter((game) => (statusFilter === 'all' || game.status === statusFilter) && gameMatchesSearch(game, query)), sortBy),
    [games, statusFilter, sortBy, query],
  );
  const missingCovers = useMemo(() => games.filter((game) => !game.coverUrl && (game.igdbId || game.slug)).length, [games]);

  const saveGame = (game: GameItem, mode: 'new' | 'edit') => {
    const duplicate = mode === 'new' ? findSameGame(games, game) : undefined;
    if (duplicate) {
      showToast({ message: `“${duplicate.title}” zaten listende.`, tone: 'error' });
      setDialog({ mode: 'edit', game: duplicate });
      return;
    }
    setGames((current) => (mode === 'new' ? [game, ...current] : current.map((item) => (item.id === game.id ? game : item))));
    setDialog(null);
    showToast({ message: mode === 'new' ? `“${game.title}” eklendi.` : 'Oyun güncellendi.', tone: 'success' });
  };

  const deleteGame = (game: GameItem) => {
    const index = games.findIndex((item) => item.id === game.id);
    if (index < 0) return;
    setGames((current) => current.filter((item) => item.id !== game.id));
    setDialog(null);
    showToast({
      message: `“${game.title}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () => applyUpdate((current) => {
          if (current.some((item) => item.id === game.id)) return current;
          const next = [...current];
          next.splice(Math.min(index, next.length), 0, game);
          return next;
        }),
      },
    });
  };

  /** One tap on a card: saved at once, with "Geri al" restoring the game exactly as it was. */
  const quickStatus = (game: GameItem, status: GameStatus) => {
    if (game.status === status) return;
    setGames((current) => current.map((item) => (item.id === game.id ? { ...applyGameStatus(item, status), updatedAt: Date.now() } : item)));
    showToast({
      message: `“${game.title}” → ${statusLabel(status)}`,
      tone: 'success',
      action: {
        label: 'Geri al',
        onAction: () => applyUpdate((current) => current.map((item) => (item.id === game.id ? game : item))),
      },
    });
  };

  const pickFromSearch = (igdb: IgdbGame) => {
    const existing = findSameGame(games, { igdbId: igdb.igdbId, slug: igdb.slug, title: igdb.title, year: igdb.year });
    setSearchOpen(false);
    if (existing) {
      showToast({ message: `“${existing.title}” zaten listende; düzenlemek için açıldı.` });
      setDialog({ mode: 'edit', game: existing });
      return;
    }
    setDialog({ mode: 'new', game: gameFromIgdb(igdb, 'backlog') });
  };

  const addManually = (title: string) => {
    setSearchOpen(false);
    setDialog({ mode: 'new', game: { id: createGameId(), title: title.trim(), status: 'backlog', createdAt: Date.now() } });
  };

  /** Fills covers/years/genres from IGDB for games that have an IGDB id or a Backloggd slug (50 per call). */
  const enrichFromIgdb = async (source: GameItem[]) => {
    if (!isIgdbConfigured() || enrichAbortRef.current) return;
    const targets = source.filter((game) => !game.coverUrl && (game.igdbId || game.slug));
    if (!targets.length) return;
    const controller = new AbortController();
    enrichAbortRef.current = controller;
    setEnriching({ done: 0, total: targets.length });
    let changedTotal = 0;
    let failed: unknown = null;
    try {
      for (let offset = 0; offset < targets.length; offset += 50) {
        const batch = pickGamesToEnrich(targets.slice(offset, offset + 50));
        const results = await lookupIgdbGames({
          ids: batch.filter((game) => game.igdbId).map((game) => game.igdbId as number),
          slugs: batch.filter((game) => !game.igdbId && game.slug).map((game) => game.slug as string),
        }, controller.signal);
        if (!mountedRef.current) return;
        const { next, changed } = applyIgdbLookup(gamesRef.current, results);
        if (changed) {
          changedTotal += changed;
          gamesRef.current = next;
          setGames((current) => applyIgdbLookup(current, results).next);
        }
        setEnriching({ done: Math.min(targets.length, offset + 50), total: targets.length });
      }
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== 'AbortError') failed = error;
    } finally {
      enrichAbortRef.current = null;
      if (mountedRef.current) {
        setEnriching(null);
        if (failed) showToast({ message: `Kapaklar tamamlanamadı: ${serviceMessage(failed)}`, tone: 'error' });
        else showToast({ message: changedTotal ? `${changedTotal} oyunun bilgisi IGDB’den tamamlandı.` : 'IGDB’de eşleşen yeni bilgi bulunamadı.', tone: changedTotal ? 'success' : undefined });
      }
    }
  };

  const runImport = (result: GamesImportResult) => {
    const merge = mergeImportedGames(games, result.items, result.format === 'own');
    setGames(merge.next);
    setImportOpen(false);
    const parts = [`${merge.added} oyun eklendi`, merge.merged ? `${merge.merged} oyunun eksikleri dolduruldu` : '', merge.skipped ? `${merge.skipped} kayıt zaten vardı` : ''].filter(Boolean);
    showToast({ message: `${parts.join(', ')}.`, tone: 'success', durationMs: 7000 });
    if (merge.added || merge.merged) void enrichFromIgdb(merge.next);
  };

  const exportJson = () => {
    downloadText(`oyunlar-${toDateInput(Date.now())}.json`, buildGamesJsonExport(games));
  };

  const filterCounts: Record<'all' | GameStatus, number> = { all: games.length, ...stats.byStatus };

  return (
    <section className="finance-page oy-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı oyun listesi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}

      <div className="finance-kpis wide">
        <Kpi label="Oynuyorum" value={String(stats.byStatus.playing)} tone={stats.byStatus.playing ? 'accent' : undefined} sub={stats.byStatus.playing ? 'şu an oynadığın oyun' : 'Şu an oynadığın oyun yok'} />
        <Kpi label="Bu yıl bitirilen" value={String(stats.finishedThisYear)} sub={`toplam ${stats.byStatus.played} oyun oynandı`} />
        <Kpi label="Sırada" value={String(stats.byStatus.backlog)} sub={`${stats.byStatus.wishlist} oyun istek listesinde`} />
        <Kpi label="Ortalama puanım" value={stats.averageRating ? `${stats.averageRating.toLocaleString('tr-TR')} ★` : '--'} sub={stats.ratingCount ? `${stats.ratingCount} puanlı oyun${stats.hours ? ` · ${formatGameHours(stats.hours)}` : ''}` : 'Henüz puan yok'} />
      </div>

      <FinanceCard
        title="Oyunlarım"
        icon="game"
        actions={(
          <>
            <button type="button" className="secondary-btn home-btn slim" onClick={() => setImportOpen(true)} disabled={unreadable}>İçe aktar</button>
            <button type="button" className="secondary-btn home-btn slim" onClick={exportJson} disabled={!games.length}>Dışa aktar</button>
            <button type="button" className="primary-btn home-btn slim" onClick={() => setSearchOpen(true)} disabled={unreadable}>+ Oyun ekle</button>
          </>
        )}
      >
        <div className="oy-toolbar">
          <input className="text-input home-input oy-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Listende ara (ad, platform, tür, not)" aria-label="Listende ara" />
          <select className="text-input home-input oy-sort" value={sortBy} onChange={(event) => updatePrefs({ sortBy: event.target.value as GameSortMode })} aria-label="Sıralama">
            {GAME_SORT_MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
          </select>
        </div>
        <div className="home-pill-row oy-filters" role="tablist" aria-label="Durum">
          {(['all', 'playing', 'backlog', 'wishlist', 'played'] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={statusFilter === id} className={`home-pill${statusFilter === id ? ' active' : ''}`} onClick={() => updatePrefs({ statusFilter: id })}>
              {id === 'all' ? 'Tümü' : statusLabel(id)} <span className="oy-count">{filterCounts[id]}</span>
            </button>
          ))}
        </div>

        {missingCovers > 0 && isIgdbConfigured() ? (
          <div className="oy-banner">
            <span>{enriching ? `IGDB’den bilgiler alınıyor… ${enriching.done}/${enriching.total}` : `${missingCovers} oyunun kapağı ve bilgileri eksik.`}</span>
            <button type="button" className="home-text-btn" onClick={() => void enrichFromIgdb(games)} disabled={Boolean(enriching) || unreadable}>IGDB’den tamamla</button>
          </div>
        ) : null}

        {games.length === 0 ? (
          <div className="home-empty-state">
            <strong>Listende henüz oyun yok</strong>
            <span>IGDB’de arayarak oyun ekle ya da Backloggd listeni içe aktar.</span>
            <div className="finance-line-actions">
              <button type="button" className="primary-btn home-btn" onClick={() => setSearchOpen(true)} disabled={unreadable}>Oyun ekle</button>
              <button type="button" className="secondary-btn home-btn" onClick={() => setImportOpen(true)} disabled={unreadable}>Backloggd’dan içe aktar</button>
            </div>
          </div>
        ) : visible.length === 0 ? (
          <p className="finance-muted">Bu filtreyle eşleşen oyun yok.</p>
        ) : (
          <ul className="oy-grid">
            {visible.map((game) => (
              <GameCard key={game.id} game={game} disabled={unreadable} onOpen={() => setDialog({ mode: 'edit', game })} onStatus={(status) => quickStatus(game, status)} />
            ))}
          </ul>
        )}
      </FinanceCard>

      {searchOpen ? <SearchDialog onClose={() => setSearchOpen(false)} onPick={pickFromSearch} onManual={addManually} /> : null}
      {dialog ? (
        <GameDialog
          key={dialog.game.id}
          mode={dialog.mode}
          initial={dialog.game}
          onClose={() => setDialog(null)}
          onSave={(game) => saveGame(game, dialog.mode)}
          onDelete={dialog.mode === 'edit' ? () => deleteGame(dialog.game) : undefined}
        />
      ) : null}
      {importOpen ? <ImportDialog onClose={() => setImportOpen(false)} onImport={runImport} /> : null}
    </section>
  );
}

function GameCover({ game, size = 'card' }: { game: Pick<GameItem, 'title' | 'coverUrl'>; size?: 'card' | 'thumb' }) {
  const [failed, setFailed] = useState(false);
  if (game.coverUrl && !failed) {
    return <img className={`oy-cover oy-cover-${size}`} src={game.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  const initials = game.title.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toLocaleUpperCase('tr-TR');
  return <span className={`oy-cover oy-cover-${size} oy-cover-empty`} aria-hidden="true">{initials || '?'}</span>;
}

function GameCard({ game, disabled, onOpen, onStatus }: { game: GameItem; disabled: boolean; onOpen: () => void; onStatus: (status: GameStatus) => void }) {
  const meta = [game.year ? String(game.year) : '', game.platform || ''].filter(Boolean).join(' · ');
  return (
    <li className="oy-card">
      <button type="button" className="oy-card-main" onClick={onOpen} disabled={disabled} aria-label={`${game.title} — düzenle`}>
        <GameCover game={game} />
        <span className="oy-card-body">
          <strong className="oy-card-title">
            {game.title}
            {game.isFavorite ? <span className="oy-fav" aria-label="Favori">♥</span> : null}
          </strong>
          {meta ? <small>{meta}</small> : null}
          <span className="oy-card-foot">
            <span className={`oy-status oy-status-${game.status}`}>{gameStateLabel(game)}</span>
            {game.rating ? <span className="oy-stars" aria-label={`${game.rating} yıldız`}>{formatRatingStars(game.rating)}</span> : null}
          </span>
        </span>
      </button>
      <div className="oy-quick" role="group" aria-label={`${game.title}: durumu değiştir`}>
        {QUICK_STATUSES.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`oy-quick-btn oy-quick-${item.id}`}
            aria-pressed={game.status === item.id}
            title={item.label}
            aria-label={item.label}
            onClick={() => onStatus(item.id)}
            disabled={disabled}
          >
            <StatusIcon status={item.id} />
          </button>
        ))}
      </div>
    </li>
  );
}

const QUICK_STATUSES: { id: GameStatus; label: string }[] = [
  { id: 'playing', label: 'Oynuyorum' },
  { id: 'backlog', label: 'Oynayacağım' },
  { id: 'wishlist', label: 'İstek listesi' },
  { id: 'played', label: 'Oynadım' },
];

function StatusIcon({ status }: { status: GameStatus }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {status === 'playing' ? <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /> : null}
      {status === 'backlog' ? <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></> : null}
      {status === 'wishlist' ? <path d="M6.5 4h11v16l-5.5-4-5.5 4z" /> : null}
      {status === 'played' ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : null}
    </svg>
  );
}

function SearchDialog({ onClose, onPick, onManual }: { onClose: () => void; onPick: (game: IgdbGame) => void; onManual: (title: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<IgdbGame[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const configured = isIgdbConfigured();

  useEffect(() => {
    const trimmed = query.trim();
    if (!configured || trimmed.length < 2) {
      setResults([]);
      setState('idle');
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState('loading');
      searchIgdbGames(trimmed, controller.signal)
        .then((rows) => {
          setResults(rows);
          setState('done');
        })
        .catch((reason: unknown) => {
          if ((reason as { name?: string } | null)?.name === 'AbortError') return;
          setError(serviceMessage(reason));
          setState('error');
        });
    }, 400);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, configured]);

  return (
    <Modal open title="Oyun ekle" onClose={onClose} className="oy-modal">
      <div className="oy-search-dialog">
        <input className="text-input home-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Oyun adı (örn. Elden Ring)" aria-label="Oyun ara" autoFocus />
        {!configured ? <Note tone="warn">Oyun arama bu yayında kapalı; oyunu elle ekleyebilirsin.</Note> : null}
        {state === 'loading' ? <p className="finance-muted">Aranıyor…</p> : null}
        {state === 'error' ? <Note tone="bad">{error}</Note> : null}
        {state === 'done' && results.length === 0 ? <p className="finance-muted">IGDB’de sonuç bulunamadı.</p> : null}
        {results.length ? (
          <ul className="oy-results">
            {results.map((game) => (
              <li key={game.igdbId}>
                <button type="button" className="oy-result" onClick={() => onPick(game)}>
                  <GameCover game={game} size="thumb" />
                  <span className="oy-result-body">
                    <strong>{game.title}{game.year ? <span className="oy-year"> ({game.year})</span> : null}</strong>
                    {game.platforms.length ? <small>{game.platforms.slice(0, 6).join(', ')}</small> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="finance-line-actions">
          <button type="button" className="home-text-btn" onClick={() => onManual(query)}>{query.trim() ? `“${query.trim()}” adıyla elle ekle` : 'Elle ekle'}</button>
        </div>
      </div>
    </Modal>
  );
}

function GameDialog({ mode, initial, onClose, onSave, onDelete }: {
  mode: 'new' | 'edit';
  initial: GameItem;
  onClose: () => void;
  onSave: (game: GameItem) => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState<GameItem>(initial);
  const [hours, setHours] = useState(initial.hours ? String(initial.hours).replace('.', ',') : '');
  const [relinkOpen, setRelinkOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const titleError = !draft.title.trim() ? 'Oyunun adını yaz.' : undefined;
  const hoursValue = hours.trim() ? normalizeGameHours(hours) : undefined;
  const hoursError = hours.trim() && hoursValue === undefined ? 'Geçerli bir saat gir (örn. 12,5).' : undefined;
  const dateError = draft.startedAt && draft.finishedAt && draft.finishedAt < draft.startedAt ? 'Bitiş tarihi başlangıçtan önce olamaz.' : undefined;
  const platformOptions = Array.from(new Set([...(draft.platforms || []), ...PLATFORM_SUGGESTIONS]));
  const link = backloggdUrl(draft);

  const patch = (values: Partial<GameItem>) => setDraft((current) => ({ ...current, ...values }));

  const submit = () => {
    setSubmitted(true);
    if (titleError || hoursError || dateError) return;
    const next = normalizeGame({ ...draft, title: draft.title.trim(), hours: hoursValue, updatedAt: mode === 'edit' ? Date.now() : undefined });
    if (next) onSave(next);
  };

  return (
    <Modal
      open
      title={mode === 'new' ? 'Oyunu listeye ekle' : 'Oyunu düzenle'}
      onClose={onClose}
      disableBackdropClose
      className="oy-modal"
      actions={(
        <>
          {onDelete ? <button type="button" className="secondary-btn home-btn danger-text oy-delete" onClick={onDelete}>Sil</button> : null}
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>{mode === 'new' ? 'Ekle' : 'Kaydet'}</button>
        </>
      )}
    >
      <form className="oy-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <div className="oy-form-head">
          <GameCover game={draft} />
          <div className="oy-form-head-body">
            <Field label="Oyun" error={submitted ? titleError : undefined}>
              <input className="text-input home-input" value={draft.title} maxLength={200} onChange={(event) => patch({ title: event.target.value })} />
            </Field>
            <small className="finance-muted">
              {[draft.year ? String(draft.year) : '', (draft.genres || []).join(', ')].filter(Boolean).join(' · ') || 'IGDB ile eşleşmedi'}
            </small>
            <div className="finance-line-actions">
              {isIgdbConfigured() ? (
                <button type="button" className="home-text-btn" onClick={() => setRelinkOpen((open) => !open)}>{draft.igdbId ? 'Başka oyunla eşleştir' : 'IGDB ile eşleştir'}</button>
              ) : null}
              {link ? <a className="home-text-btn" href={link} target="_blank" rel="noopener noreferrer">Backloggd’da aç ↗</a> : null}
            </div>
          </div>
        </div>

        {relinkOpen ? (
          <InlineIgdbSearch
            initialQuery={draft.title}
            onPick={(igdb) => {
              setDraft((current) => applyIgdbMatch({ ...current, title: current.title.trim() ? current.title : igdb.title }, igdb, true));
              setRelinkOpen(false);
            }}
          />
        ) : null}

        <div className="finance-field wide">
          <span className="finance-field-label">Durum</span>
          <div className="home-pill-row" role="radiogroup" aria-label="Durum">
            {GAME_STATUSES.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={draft.status === item.id} className={`home-pill${draft.status === item.id ? ' active' : ''}`} onClick={() => setDraft((current) => applyGameStatus(current, item.id))}>{item.label}</button>
            ))}
          </div>
        </div>

        {draft.status === 'played' ? (
          <div className="finance-field wide">
            <span className="finance-field-label">Nasıl bitti?</span>
            <div className="home-pill-row" role="radiogroup" aria-label="Nasıl bitti">
              {GAME_PLAYED_TYPES.map((item) => (
                <button key={item.id} type="button" role="radio" aria-checked={draft.playedType === item.id} title={item.hint} className={`home-pill${draft.playedType === item.id ? ' active' : ''}`} onClick={() => setDraft((current) => applyPlayedType(current, item.id as GamePlayedType))}>{item.label}</button>
              ))}
            </div>
            <span className="finance-field-hint">{GAME_PLAYED_TYPES.find((item) => item.id === draft.playedType)?.hint}</span>
          </div>
        ) : null}

        <div className="finance-form-grid two">
          <div className="finance-field">
            <span className="finance-field-label">Puanım</span>
            <RatingInput value={draft.rating} onChange={(rating) => patch({ rating })} />
          </div>
          <Field label="Platform (oynadığın)">
            <input className="text-input home-input" list="oy-platforms" value={draft.platform || ''} maxLength={60} onChange={(event) => patch({ platform: event.target.value || undefined })} placeholder="Örn. PC, PS5, Switch" />
            <datalist id="oy-platforms">{platformOptions.map((name) => <option key={name} value={name} />)}</datalist>
          </Field>
          {draft.status === 'playing' || draft.status === 'played' ? (
            <>
              <Field label="Başladığım tarih">
                <input className="text-input home-input" type="date" value={toDateInput(draft.startedAt)} onChange={(event) => patch({ startedAt: fromDateInput(event.target.value) })} />
              </Field>
              {draft.status === 'played' ? (
                <Field label="Bitirdiğim tarih" error={dateError}>
                  <input className="text-input home-input" type="date" value={toDateInput(draft.finishedAt)} onChange={(event) => patch({ finishedAt: fromDateInput(event.target.value) })} />
                </Field>
              ) : null}
            </>
          ) : null}
          <Field label="Oynama süresi (saat)" error={hoursError}>
            <input className="text-input home-input" inputMode="decimal" value={hours} maxLength={8} onChange={(event) => setHours(event.target.value.replace(/[^\d.,]/g, ''))} placeholder="Örn. 42" />
          </Field>
          <label className="finance-field oy-check">
            <input type="checkbox" checked={Boolean(draft.isFavorite)} onChange={(event) => patch({ isFavorite: event.target.checked || undefined })} />
            <span>Favorilerimden</span>
          </label>
          <Field label="Notum / incelemem" wide>
            <textarea className="text-input home-input oy-note" value={draft.note || ''} maxLength={4000} rows={4} onChange={(event) => patch({ note: event.target.value || undefined })} placeholder="Ne düşündün?" />
          </Field>
        </div>
        {draft.summary ? <p className="finance-muted oy-summary">{draft.summary}</p> : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

/** Half-star rating: 0.5–5 as a range, with the stars shown next to it. */
function RatingInput({ value, onChange }: { value?: number; onChange: (value: number | undefined) => void }) {
  return (
    <div className="oy-rating">
      <input
        type="range"
        min={0}
        max={5}
        step={0.5}
        value={value || 0}
        aria-label="Puan (yarım yıldız adımlarla)"
        aria-valuetext={value ? `${value} yıldız` : 'Puan yok'}
        onChange={(event) => onChange(normalizeGameRating(Number(event.target.value)))}
      />
      <span className="oy-stars oy-rating-value">{value ? formatRatingStars(value) : 'Puan yok'}</span>
      {value ? <button type="button" className="home-text-btn" onClick={() => onChange(undefined)}>Temizle</button> : null}
    </div>
  );
}

function InlineIgdbSearch({ initialQuery, onPick }: { initialQuery: string; onPick: (game: IgdbGame) => void }) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<IgdbGame[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const [error, setError] = useState('');

  const run = async () => {
    if (query.trim().length < 2) return;
    setStatus('loading');
    setError('');
    try {
      setResults(await searchIgdbGames(query));
      setStatus('done');
    } catch (reason) {
      setError(serviceMessage(reason));
      setStatus('idle');
    }
  };

  return (
    <div className="oy-inline-search">
      <div className="oy-toolbar">
        <input
          className="text-input home-input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void run();
            }
          }}
          aria-label="IGDB’de ara"
        />
        <button type="button" className="secondary-btn home-btn slim" onClick={() => void run()} disabled={status === 'loading'}>{status === 'loading' ? 'Aranıyor…' : 'Ara'}</button>
      </div>
      {error ? <Note tone="bad">{error}</Note> : null}
      {status === 'done' && !results.length ? <p className="finance-muted">Sonuç yok.</p> : null}
      {results.length ? (
        <ul className="oy-results">
          {results.map((game) => (
            <li key={game.igdbId}>
              <button type="button" className="oy-result" onClick={() => onPick(game)}>
                <GameCover game={game} size="thumb" />
                <span className="oy-result-body">
                  <strong>{game.title}{game.year ? <span className="oy-year"> ({game.year})</span> : null}</strong>
                  {game.platforms.length ? <small>{game.platforms.slice(0, 6).join(', ')}</small> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ImportDialog({ onClose, onImport }: { onClose: () => void; onImport: (result: GamesImportResult) => void }) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [copied, setCopied] = useState(false);
  const { showToast } = useToast();
  const result = useMemo(() => (text.trim() ? parseGamesImport(text) : null), [text]);

  const copyScript = async () => {
    try {
      await navigator.clipboard.writeText(BACKLOGGD_EXPORT_SCRIPT);
      setCopied(true);
    } catch {
      showToast({ message: 'Panoya kopyalanamadı; tarayıcı izin vermedi.', tone: 'error' });
    }
  };
  const counts = useMemo(() => {
    const byStatus: Record<GameStatus, number> = { playing: 0, backlog: 0, wishlist: 0, played: 0 };
    result?.items.forEach((item) => {
      if (item.status) byStatus[item.status] += 1;
    });
    return byStatus;
  }, [result]);

  const readFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFileName(`${file.name} (5 MB’tan büyük, okunmadı)`);
      setText('');
      return;
    }
    setFileName(file.name);
    void file.text().then(setText);
  };

  return (
    <Modal
      open
      title="Oyunları içe aktar"
      onClose={onClose}
      className="oy-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={() => result && onImport(result)} disabled={!result}>
            {result ? `${result.items.length} oyunu içe aktar` : 'İçe aktar'}
          </button>
        </>
      )}
    >
      <div className="oy-import">
        <p className="finance-muted">Backloggd’un kendi dışa aktarma özelliği yok; listeni bilgisayarda, eklenti kurmadan şöyle indirebilirsin:</p>
        <ol className="oy-steps finance-muted">
          <li>
            <button type="button" className="secondary-btn home-btn" onClick={() => void copyScript()}>{copied ? 'Kopyalandı ✓' : 'Betiği kopyala'}</button>
          </li>
          <li>Tarayıcında <a href="https://backloggd.com" target="_blank" rel="noreferrer">backloggd.com</a>’u aç ve hesabına giriş yap.</li>
          <li>F12 → <b>Console</b> sekmesi. Betiği yapıştır, Enter’a bas. (Tarayıcı ilk seferde yapıştırmayı engellerse <code>allow pasting</code> yazıp Enter’a bas, sonra tekrar yapıştır.)</li>
          <li>Bitince bir <b>.json</b> dosyası iner; onu aşağıdan seç. Betik yalnızca okur, Backloggd hesabında hiçbir şeyi değiştirmez.</li>
        </ol>
        <p className="finance-muted">Toolkittd eklentisinin (Firefox) CSV/JSON dosyaları ve bu sayfanın “Dışa aktar” yedeği de buradan yüklenir.</p>
        <label className="secondary-btn home-btn oy-file">
          Dosya seç (.csv, .json)
          <input type="file" accept=".csv,.json,.txt,text/csv,application/json,text/plain" onChange={readFile} hidden />
        </label>
        {fileName ? <small className="finance-muted">{fileName}</small> : null}
        <Field label="ya da içeriği yapıştır" wide>
          <textarea className="text-input home-input oy-note" rows={5} value={text} onChange={(event) => { setText(event.target.value); setFileName(''); }} placeholder={'Title,Status,Rating,Platform\nElden Ring,Completed,9,PC'} />
        </Field>
        {text.trim() && !result ? (
          <Note tone="bad">Bu içerikte oyun bulunamadı. Dosyanın ilk satırında “Title” ya da “Name” sütunu olmalı.</Note>
        ) : null}
        {result ? (
          <Note>
            {result.format === 'own' ? 'Oyunlar yedeği' : result.format === 'backloggd' ? 'Backloggd dosyası' : result.format === 'json' ? 'JSON dosyası' : 'CSV dosyası'}: {result.items.length} oyun
            {' '}({GAME_STATUSES.filter((status) => counts[status.id]).map((status) => `${counts[status.id]} ${status.label.toLocaleLowerCase('tr-TR')}`).join(', ')})
            {result.skipped ? `; ${result.skipped} satır adı olmadığı için atlanacak` : ''}.
            {' '}Listende zaten olan oyunların yalnızca boş alanları doldurulur, hiçbir şey silinmez.
          </Note>
        ) : null}
      </div>
    </Modal>
  );
}
