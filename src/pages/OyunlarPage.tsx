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
  GAME_LENGTH_FILTERS,
  GAME_PLAYED_TYPES,
  GAME_SORT_MODES,
  GAME_STATUSES,
  applyGameStatus,
  applyIgdbLookup,
  applyIgdbMatch,
  applyPlatformNames,
  applyPlayedType,
  applySteamMatches,
  backloggdUrl,
  buildGamesJsonExport,
  computeGameStats,
  countGamesMissingCover,
  createGameId,
  findSameGame,
  formatGameHours,
  formatRatingStars,
  formatReleaseCountdown,
  formatReleaseLabel,
  formatTtb,
  gameFromIgdb,
  gameFromSteam,
  gameMatchesSearch,
  gameStateLabel,
  gameTtbHours,
  isUpcomingGame,
  listUpcomingGames,
  matchSteamGames,
  mergeImportedGames,
  normalizeGame,
  normalizeGameHours,
  normalizeGameRating,
  normalizeGames,
  parseGamesImport,
  parseGamesUiPrefs,
  pickCandidates,
  pickerPlatforms,
  pickGamesToSync,
  pickPlatformIdsToResolve,
  pickRandomGame,
  sortGames,
  statusLabel,
  steamHours,
  steamMatchesToUpdate,
  steamTitle,
  type GameItem,
  type GameLengthFilter,
  type GamePlayedType,
  type GameSortMode,
  type GameStatus,
  type GamesImportResult,
  type GamesUiPrefs,
  type IgdbGame,
  type SteamGame,
  type SteamMatch,
} from './games/gamesCore';
import { GamesServiceError, fetchSteamGames, isIgdbConfigured, lookupIgdbGames, lookupIgdbPlatforms, searchIgdbGames } from './games/igdbClient';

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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [steamOpen, setSteamOpen] = useState(false);
  const [syncing, setSyncing] = useState<{ done: number; total: number } | null>(null);
  const mountedRef = useRef(true);
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const syncAbortRef = useRef<AbortController | null>(null);
  const syncAgainRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      syncAbortRef.current?.abort();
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
  const missingCovers = useMemo(() => countGamesMissingCover(games), [games]);
  const upcoming = useMemo(() => listUpcomingGames(games), [games]);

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

  const toggleFavorite = (game: GameItem) => {
    setGames((current) => current.map((item) => {
      if (item.id !== game.id) return item;
      const next: GameItem = { ...item, updatedAt: Date.now() };
      if (item.isFavorite) delete next.isFavorite;
      else next.isFavorite = true;
      return next;
    }));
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

  /**
   * Refreshes IGDB data (cover, release date, time to beat) for games that are due (see pickGamesToSync;
   * `manual` also retries missing covers), then names the platforms imported from Backloggd.
   * Runs by itself when the page opens; only the manual run reports "nothing new".
   */
  const syncFromIgdb = async (manual: boolean) => {
    if (!isIgdbConfigured() || unreadable) return;
    if (syncAbortRef.current) {
      syncAgainRef.current = true;
      return;
    }
    const now = Date.now();
    const due = new Set(pickGamesToSync(gamesRef.current, now).map((game) => game.id));
    const targets = gamesRef.current.filter((game) => due.has(game.id) || (manual && !game.coverUrl && (game.igdbId || game.slug)));
    if (!targets.length && !pickPlatformIdsToResolve(gamesRef.current).length) {
      if (manual) showToast({ message: 'Güncellenecek yeni IGDB bilgisi yok.' });
      return;
    }
    const controller = new AbortController();
    syncAbortRef.current = controller;
    setSyncing({ done: 0, total: targets.length });
    let changedTotal = 0;
    let platformsSet = 0;
    let failed: unknown = null;
    try {
      for (let offset = 0; offset < targets.length; offset += 50) {
        const batch = targets.slice(offset, offset + 50);
        const { games: results, complete } = await lookupIgdbGames({
          ids: batch.filter((game) => game.igdbId).map((game) => game.igdbId as number),
          slugs: batch.filter((game) => !game.igdbId && game.slug).map((game) => game.slug as string),
        }, controller.signal);
        if (!mountedRef.current) return;
        // An older Worker (no release dates / time to beat yet) must not mark games as done for a month.
        const queried = complete ? new Set(batch.map((game) => game.id)) : undefined;
        const stamp = Date.now();
        const { next, changed } = applyIgdbLookup(gamesRef.current, results, queried, stamp);
        changedTotal += changed;
        gamesRef.current = next;
        setGames((current) => applyIgdbLookup(current, results, queried, stamp).next);
        setSyncing({ done: Math.min(targets.length, offset + 50), total: targets.length });
      }
      // After the games got their IGDB platform lists, so a resolved name can be checked against them.
      const platformIds = pickPlatformIdsToResolve(gamesRef.current);
      if (platformIds.length) {
        const names = await lookupIgdbPlatforms(platformIds, controller.signal);
        if (!mountedRef.current) return;
        const result = applyPlatformNames(gamesRef.current, names, platformIds);
        platformsSet = result.changed;
        gamesRef.current = result.next;
        setGames((current) => applyPlatformNames(current, names, platformIds).next);
      }
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== 'AbortError') failed = error;
    } finally {
      syncAbortRef.current = null;
      if (mountedRef.current) {
        setSyncing(null);
        const parts = [changedTotal ? `${changedTotal} oyunun bilgisi` : '', platformsSet ? `${platformsSet} oyunun platformu` : ''].filter(Boolean);
        if (failed) {
          if (manual) showToast({ message: `IGDB bilgileri alınamadı: ${serviceMessage(failed)}`, tone: 'error' });
        } else if (manual || parts.length) {
          showToast({ message: parts.length ? `${parts.join(' ve ')} IGDB’den güncellendi.` : 'IGDB’de yeni bilgi bulunamadı.', tone: parts.length ? 'success' : undefined });
        }
        if (syncAgainRef.current && !failed) {
          syncAgainRef.current = false;
          void syncFromIgdb(false);
        }
      }
    }
  };

  // Quiet refresh shortly after opening the page (new games, upcoming release dates, monthly time-to-beat update).
  useEffect(() => {
    const timer = window.setTimeout(() => void syncFromIgdb(false), 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, []);

  const runImport = (result: GamesImportResult) => {
    const merge = mergeImportedGames(games, result.items, result.format === 'own');
    gamesRef.current = merge.next;
    setGames(merge.next);
    setImportOpen(false);
    const parts = [`${merge.added} oyun eklendi`, merge.merged ? `${merge.merged} oyunun eksikleri dolduruldu` : '', merge.skipped ? `${merge.skipped} kayıt zaten vardı` : ''].filter(Boolean);
    showToast({ message: `${parts.join(', ')}.`, tone: 'success', durationMs: 7000 });
    if (merge.added || merge.merged) void syncFromIgdb(false);
  };

  const applySteam = (matches: SteamMatch[], additions: SteamGame[]) => {
    const now = Date.now();
    const { next: updated, changed } = applySteamMatches(gamesRef.current, matches);
    const fresh = additions.map((steam, index) => gameFromSteam(steam, now - index)).filter((game) => !findSameGame(updated, game));
    const next = [...fresh, ...updated];
    gamesRef.current = next;
    setGames(next);
    setSteamOpen(false);
    const parts = [changed ? `${changed} oyunun saati güncellendi` : '', fresh.length ? `${fresh.length} oyun eklendi` : ''].filter(Boolean);
    showToast({ message: parts.length ? `Steam: ${parts.join(', ')}.` : 'Steam: değişecek bir şey yok.', tone: parts.length ? 'success' : undefined });
    if (fresh.some((game) => game.igdbId)) void syncFromIgdb(false);
  };

  const startPlaying = (game: GameItem) => {
    setPickerOpen(false);
    quickStatus(game, 'playing');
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
        <Kpi label="Sırada" value={String(stats.byStatus.backlog)} sub={`${stats.byStatus.wishlist} oyun istek listesinde${stats.backlogTtb ? ` · bitirmesi ~${stats.backlogTtb.toLocaleString('tr-TR')} sa` : ''}`} />
        <Kpi label="Ortalama puanım" value={stats.averageRating ? `${stats.averageRating.toLocaleString('tr-TR')} ★` : '--'} sub={stats.ratingCount ? `${stats.ratingCount} puanlı oyun${stats.hours ? ` · ${formatGameHours(stats.hours)}` : ''}` : 'Henüz puan yok'} />
      </div>

      {upcoming.length ? (
        <FinanceCard title="Yakında çıkacaklar" icon="game">
          <ul className="oy-upcoming">
            {upcoming.map((game) => {
              const countdown = formatReleaseCountdown(game);
              return (
                <li key={game.id}>
                  <button type="button" className="oy-upcoming-item" onClick={() => setDialog({ mode: 'edit', game })} disabled={unreadable}>
                    <GameCover game={game} size="thumb" />
                    <span className="oy-result-body">
                      <strong>{game.title}</strong>
                      <small>{formatReleaseLabel(game)}{countdown ? <b className="oy-countdown"> · {countdown}</b> : null}</small>
                      <small>{statusLabel(game.status)}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </FinanceCard>
      ) : null}

      <FinanceCard
        title="Oyunlarım"
        icon="game"
        actions={(
          <>
            <button type="button" className="secondary-btn home-btn slim" onClick={() => setImportOpen(true)} disabled={unreadable}>İçe aktar</button>
            <button type="button" className="secondary-btn home-btn slim" onClick={exportJson} disabled={!games.length}>Dışa aktar</button>
            <button type="button" className="secondary-btn home-btn slim" onClick={() => setSteamOpen(true)} disabled={unreadable}>Steam</button>
            <button type="button" className="secondary-btn home-btn slim" onClick={() => setPickerOpen(true)} disabled={!stats.byStatus.backlog && !stats.byStatus.wishlist}>🎲 Ne oynasam?</button>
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

        {syncing && syncing.total > 0 ? (
          <div className="oy-banner" role="status">
            <span>IGDB’den kapak, çıkış tarihi ve bitirme süreleri alınıyor… {syncing.done}/{syncing.total}</span>
          </div>
        ) : missingCovers > 0 && isIgdbConfigured() ? (
          <div className="oy-banner">
            <span>{missingCovers} oyunun kapağı eksik.</span>
            <button type="button" className="home-text-btn" onClick={() => void syncFromIgdb(true)} disabled={Boolean(syncing) || unreadable}>IGDB’den tamamla</button>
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
              <GameCard key={game.id} game={game} disabled={unreadable} onOpen={() => setDialog({ mode: 'edit', game })} onStatus={(status) => quickStatus(game, status)} onFavorite={() => toggleFavorite(game)} />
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
      {pickerOpen ? <PickerDialog games={games} onClose={() => setPickerOpen(false)} onStart={startPlaying} onOpen={(game) => { setPickerOpen(false); setDialog({ mode: 'edit', game }); }} /> : null}
      {steamOpen ? (
        <SteamDialog
          games={games}
          profile={prefs.steamProfile || ''}
          onProfile={(steamProfile) => updatePrefs({ steamProfile })}
          onClose={() => setSteamOpen(false)}
          onApply={applySteam}
        />
      ) : null}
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

function GameCard({ game, disabled, onOpen, onStatus, onFavorite }: {
  game: GameItem;
  disabled: boolean;
  onOpen: () => void;
  onStatus: (status: GameStatus) => void;
  onFavorite: () => void;
}) {
  const meta = [game.year ? String(game.year) : '', game.platform || ''].filter(Boolean).join(' · ');
  const upcoming = isUpcomingGame(game);
  const countdown = upcoming ? formatReleaseCountdown(game) : '';
  const ttb = gameTtbHours(game);
  const extra = upcoming
    ? `Çıkış: ${formatReleaseLabel(game)}${countdown ? ` · ${countdown}` : ''}`
    : game.status === 'played'
      ? (game.hours ? `${formatGameHours(game.hours)} oynadın` : '')
      : (ttb ? `Bitirme ${formatTtb(ttb)}${game.hours ? ` · ${formatGameHours(game.hours)} oynadın` : ''}` : '');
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
          {extra ? <small className={upcoming ? 'oy-extra oy-extra-upcoming' : 'oy-extra'}>{extra}</small> : null}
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
        <button
          type="button"
          className="oy-quick-btn oy-quick-fav"
          aria-pressed={Boolean(game.isFavorite)}
          title={game.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          aria-label={game.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          onClick={onFavorite}
          disabled={disabled}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill={game.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" />
          </svg>
        </button>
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
                    {gameTtbHours(game) ? <small>Bitirme {formatTtb(gameTtbHours(game))}</small> : null}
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
            <GameFacts game={draft} />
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

/** Release date and IGDB time to beat, read-only (kept fresh by the IGDB sync). */
function GameFacts({ game }: { game: GameItem }) {
  const release = formatReleaseLabel(game);
  const countdown = isUpcomingGame(game) ? formatReleaseCountdown(game) : '';
  const ttb = game.ttb;
  const ttbText = ttb
    ? [ttb.hastily ? `Hikâye ${formatTtb(ttb.hastily)}` : '', ttb.normally ? `Yan görevlerle ${formatTtb(ttb.normally)}` : '', ttb.completely ? `%100 ${formatTtb(ttb.completely)}` : ''].filter(Boolean).join(' · ')
    : '';
  if (!release && !ttbText) return null;
  return (
    <dl className="oy-facts">
      {release ? (
        <>
          <dt>Çıkış</dt>
          <dd>{release}{countdown ? ` · ${countdown}` : ''}</dd>
        </>
      ) : null}
      {ttbText ? (
        <>
          <dt>Bitirme süresi</dt>
          <dd>{ttbText}</dd>
        </>
      ) : null}
    </dl>
  );
}

type PickerState = { includeWishlist: boolean; length: GameLengthFilter; platform: string };

/** "Ne oynasam?": a random backlog game (optionally released wishlist games) within the filters. */
function PickerDialog({ games, onClose, onStart, onOpen }: {
  games: GameItem[];
  onClose: () => void;
  onStart: (game: GameItem) => void;
  onOpen: (game: GameItem) => void;
}) {
  const [filters, setFilters] = useState<PickerState>({ includeWishlist: false, length: 'any', platform: '' });
  const toPick = (state: PickerState) => ({ includeWishlist: state.includeWishlist, length: state.length, platform: state.platform || undefined });
  const platforms = useMemo(() => pickerPlatforms(games), [games]);
  const candidates = useMemo(() => pickCandidates(games, toPick(filters)), [games, filters]);
  const [pickedId, setPickedId] = useState<string | undefined>(() => pickRandomGame(pickCandidates(games, toPick(filters)))?.id);
  const picked = candidates.find((game) => game.id === pickedId);

  const update = (patch: Partial<PickerState>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    const nextCandidates = pickCandidates(games, toPick(next));
    if (!nextCandidates.some((game) => game.id === pickedId)) setPickedId(pickRandomGame(nextCandidates)?.id);
  };

  const ttb = picked ? gameTtbHours(picked) : undefined;

  return (
    <Modal
      open
      title="Ne oynasam?"
      onClose={onClose}
      className="oy-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Kapat</button>
          <button type="button" className="secondary-btn home-btn" onClick={() => setPickedId(pickRandomGame(candidates, pickedId)?.id)} disabled={candidates.length < 2}>🎲 Başka öner</button>
          <button type="button" className="primary-btn home-btn" onClick={() => picked && onStart(picked)} disabled={!picked}>Oynamaya başla</button>
        </>
      )}
    >
      <div className="oy-picker">
        <div className="home-pill-row" role="radiogroup" aria-label="Süre">
          {GAME_LENGTH_FILTERS.map((item) => (
            <button key={item.id} type="button" role="radio" aria-checked={filters.length === item.id} className={`home-pill${filters.length === item.id ? ' active' : ''}`} onClick={() => update({ length: item.id })}>{item.label}</button>
          ))}
        </div>
        <div className="oy-toolbar">
          <select className="text-input home-input" value={filters.platform} onChange={(event) => update({ platform: event.target.value })} aria-label="Platform">
            <option value="">Tüm platformlar</option>
            {platforms.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <label className="oy-check">
            <input type="checkbox" checked={filters.includeWishlist} onChange={(event) => update({ includeWishlist: event.target.checked })} />
            <span>İstek listesini de kat</span>
          </label>
        </div>
        <p className="finance-muted">{candidates.length ? `${candidates.length} oyun arasından seçildi.` : ''}</p>

        {picked ? (
          <div className="oy-picked">
            <GameCover game={picked} />
            <div className="oy-picked-body">
              <strong className="oy-picked-title">{picked.title}</strong>
              <small className="finance-muted">{[picked.year ? String(picked.year) : '', (picked.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</small>
              {ttb ? <span className="oy-extra">Bitirme {formatTtb(ttb)}</span> : <span className="finance-muted">Bitirme süresi bilinmiyor</span>}
              {picked.platform || picked.platforms?.length ? <small className="finance-muted">{picked.platform || (picked.platforms || []).slice(0, 5).join(', ')}</small> : null}
              {picked.summary ? <p className="finance-muted oy-picked-summary">{picked.summary}</p> : null}
              <button type="button" className="home-text-btn" onClick={() => onOpen(picked)}>Ayrıntılar</button>
            </div>
          </div>
        ) : (
          <Note>
            Bu filtrelere uyan oyun yok.
            {filters.length !== 'any' ? ' Süre filtresi yalnızca IGDB’de bitirme süresi olan oyunlarda çalışır.' : ''}
          </Note>
        )}
      </div>
    </Modal>
  );
}

/** Steam play time: matches the profile's played games to the list, raises hours, optionally adds the rest. */
function SteamDialog({ games, profile, onProfile, onClose, onApply }: {
  games: GameItem[];
  profile: string;
  onProfile: (profile: string) => void;
  onClose: () => void;
  onApply: (matches: SteamMatch[], additions: SteamGame[]) => void;
}) {
  const [input, setInput] = useState(profile);
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const [data, setData] = useState<{ ownedCount: number; games: SteamGame[] } | null>(null);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const result = useMemo(() => (data ? matchSteamGames(games, data.games) : null), [games, data]);
  const updates = result ? steamMatchesToUpdate(result.matches) : [];
  const addable = result ? result.unmatched.filter((game) => game.minutes >= 60) : [];

  const run = async () => {
    if (!input.trim()) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState('loading');
    setError('');
    try {
      const response = await fetchSteamGames(input, controller.signal);
      onProfile(input.trim());
      setData(response);
      setSelected(new Set());
      setState('done');
    } catch (reason) {
      if ((reason as { name?: string } | null)?.name === 'AbortError') return;
      setError(reason instanceof GamesServiceError ? reason.message : 'Steam’e bağlanılamadı. Biraz sonra tekrar dene.');
      setState('error');
    }
  };

  const toggle = (appId: number) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(appId)) next.delete(appId);
    else next.add(appId);
    return next;
  });

  const applyLabel = [updates.length ? `${updates.length} oyunun saatini güncelle` : '', selected.size ? `${selected.size} oyun ekle` : ''].filter(Boolean).join(', ') || 'Uygula';

  return (
    <Modal
      open
      title="Steam oynama saatleri"
      onClose={onClose}
      className="oy-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Kapat</button>
          <button
            type="button"
            className="primary-btn home-btn"
            onClick={() => result && onApply(result.matches, addable.filter((game) => selected.has(game.appId)))}
            disabled={!result || (!updates.length && !selected.size)}
          >
            {applyLabel}
          </button>
        </>
      )}
    >
      <div className="oy-steam">
        <p className="finance-muted">
          Steam’de oynadığın oyunların saatlerini listendeki oyunlara yazar (saat hiçbir zaman düşürülmez). Listende olmayanları istersen “Oynadım” olarak ekler.
        </p>
        <form className="oy-toolbar" onSubmit={(event) => { event.preventDefault(); void run(); }}>
          <input
            className="text-input home-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Steam profil linkin (steamcommunity.com/id/…) ya da SteamID"
            aria-label="Steam profil linki"
            maxLength={200}
          />
          <button type="submit" className="secondary-btn home-btn slim" disabled={state === 'loading' || !input.trim()}>{state === 'loading' ? 'Getiriliyor…' : 'Getir'}</button>
        </form>
        <small className="finance-muted">Steam’de Profil → Profili düzenle → Gizlilik ayarları → “Oyun ayrıntıları” <b>Herkese açık</b> olmalı.</small>
        {state === 'error' ? <Note tone="bad">{error}</Note> : null}

        {result && data ? (
          <>
            <Note>
              {data.games.length} oynanmış Steam oyunu bulundu (kütüphanende {data.ownedCount} oyun var). {result.matches.length} tanesi listende;
              {updates.length ? ` ${updates.length} tanesinin saati artacak.` : ' saatleri zaten güncel.'}
            </Note>
            {updates.length ? (
              <ul className="oy-steam-list">
                {updates.slice(0, 12).map((match) => (
                  <li key={match.gameId}>
                    <span>{match.title}</span>
                    <small>{match.currentHours ? formatGameHours(match.currentHours) : '—'} → {formatGameHours(match.hours)}</small>
                  </li>
                ))}
                {updates.length > 12 ? <li className="finance-muted">… ve {updates.length - 12} oyun daha</li> : null}
              </ul>
            ) : null}
            {addable.length ? (
              <div className="oy-steam-add">
                <div className="oy-steam-add-head">
                  <strong>Listende olmayan, 1 saatten fazla oynadıkların ({addable.length})</strong>
                  <button type="button" className="home-text-btn" onClick={() => setSelected(selected.size === addable.length ? new Set() : new Set(addable.map((game) => game.appId)))}>
                    {selected.size === addable.length ? 'Seçimi kaldır' : 'Tümünü seç'}
                  </button>
                </div>
                <ul className="oy-steam-list">
                  {addable.map((game) => (
                    <li key={game.appId}>
                      <label className="oy-check">
                        <input type="checkbox" checked={selected.has(game.appId)} onChange={() => toggle(game.appId)} />
                        <span>{steamTitle(game.name)}</span>
                      </label>
                      <small>{formatGameHours(steamHours(game.minutes))}</small>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
