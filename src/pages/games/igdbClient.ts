import { WORKER_BASE_URL, fetchWithWorkerAuth } from '../../app/shared';
import { normalizeIgdbGame, normalizeSteamGames, type IgdbGame, type SteamGame } from './gamesCore';

// IGDB and Steam are reached only through the Worker (/igdb/*, /steam/games); the keys stay there.

export class GamesServiceError extends Error {
  kind: 'config' | 'not-deployed' | 'auth' | 'network' | 'server';
  constructor(kind: GamesServiceError['kind'], message: string) {
    super(message);
    this.kind = kind;
    this.name = 'GamesServiceError';
  }
}

const IGDB_BASE_URL = WORKER_BASE_URL ? `${WORKER_BASE_URL}/igdb` : '';
const STEAM_URL = WORKER_BASE_URL ? `${WORKER_BASE_URL}/steam/games` : '';

export const isIgdbConfigured = () => Boolean(IGDB_BASE_URL);

type Payload = { games?: unknown; schema?: number; platforms?: unknown; message?: string; code?: string; steamId?: string; ownedCount?: number } | null;

const requestWorker = async (url: string, signal?: AbortSignal): Promise<Payload> => {
  let response: Response;
  try {
    response = await fetchWithWorkerAuth(url, { signal });
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error;
    if ((error as { name?: string } | null)?.name === 'WorkerAuthRequiredError') {
      throw new GamesServiceError('auth', 'Bunun için hesabınla giriş yapmalısın.');
    }
    throw new GamesServiceError('network', 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.');
  }
  const payload = await response.json().catch(() => null) as Payload;
  if (response.status === 404 && payload?.message === 'Not found') {
    throw new GamesServiceError('not-deployed', 'Bu özellik sunucuda henüz etkin değil (Worker güncellemesi bekleniyor).');
  }
  if (response.status === 403 && (payload?.code === 'email_not_verified' || payload?.code === 'steam_private')) {
    throw new GamesServiceError('auth', String(payload.message || 'Bu özellik için e-posta adresini doğrulaman gerekiyor.'));
  }
  if (response.status === 401 || response.status === 403) {
    throw new GamesServiceError('auth', 'Oturum doğrulanamadı. Çıkış yapıp yeniden giriş yapmayı dene.');
  }
  if (response.status === 429) throw new GamesServiceError('server', String(payload?.message || 'Çok fazla istek gönderildi. Biraz bekleyip tekrar dene.'));
  if (response.status === 500 && payload?.message === 'IGDB anahtarları eksik.') {
    throw new GamesServiceError('not-deployed', 'Oyun arama için sunucuya IGDB anahtarları henüz eklenmedi.');
  }
  if (response.status === 500 && payload?.message === 'Steam anahtarı eksik.') {
    throw new GamesServiceError('not-deployed', 'Steam için sunucuya Steam API anahtarı henüz eklenmedi.');
  }
  if (!response.ok) throw new GamesServiceError('server', String(payload?.message || `İstek başarısız (${response.status}).`));
  return payload;
};

const requireIgdb = () => {
  if (!IGDB_BASE_URL) throw new GamesServiceError('config', 'Oyun arama bu yayında kapalı (Worker adresi tanımlı değil).');
};

const toGames = (payload: Payload) => (Array.isArray(payload?.games) ? payload.games : [])
  .map(normalizeIgdbGame)
  .filter((game): game is IgdbGame => game !== null);

export const searchIgdbGames = async (query: string, signal?: AbortSignal) => {
  requireIgdb();
  return toGames(await requestWorker(`${IGDB_BASE_URL}/search?${new URLSearchParams({ q: query.trim() }).toString()}`, signal));
};

/**
 * Up to 50 ids + slugs in one call (the Worker's limit). `complete` = the Worker already sends release
 * dates and time to beat (schema 2); only then are games marked as synced.
 */
export const lookupIgdbGames = async (target: { ids?: number[]; slugs?: string[] }, signal?: AbortSignal) => {
  requireIgdb();
  const params = new URLSearchParams();
  if (target.ids?.length) params.set('ids', target.ids.join(','));
  if (target.slugs?.length) params.set('slugs', target.slugs.join(','));
  const payload = await requestWorker(`${IGDB_BASE_URL}/lookup?${params.toString()}`, signal);
  return { games: toGames(payload), complete: (payload?.schema || 0) >= 2 };
};

/** IGDB platform id → short name ("PC", "PS5"), up to 50 ids. */
export const lookupIgdbPlatforms = async (ids: number[], signal?: AbortSignal) => {
  requireIgdb();
  const payload = await requestWorker(`${IGDB_BASE_URL}/platforms?ids=${ids.join(',')}`, signal);
  const names = new Map<number, string>();
  (Array.isArray(payload?.platforms) ? payload.platforms : []).forEach((entry: unknown) => {
    const row = entry as { id?: unknown; name?: unknown } | null;
    if (typeof row?.id === 'number' && typeof row.name === 'string' && row.name.trim()) names.set(row.id, row.name.trim().slice(0, 60));
  });
  return names;
};

/** Played games of a public Steam profile (link, SteamID64 or custom URL name). */
export const fetchSteamGames = async (profile: string, signal?: AbortSignal): Promise<{ steamId: string; ownedCount: number; games: SteamGame[] }> => {
  if (!STEAM_URL) throw new GamesServiceError('config', 'Steam bağlantısı bu yayında kapalı (Worker adresi tanımlı değil).');
  const payload = await requestWorker(`${STEAM_URL}?${new URLSearchParams({ profile: profile.trim() }).toString()}`, signal);
  return {
    steamId: String(payload?.steamId || ''),
    ownedCount: typeof payload?.ownedCount === 'number' ? payload.ownedCount : 0,
    games: normalizeSteamGames(payload?.games),
  };
};
