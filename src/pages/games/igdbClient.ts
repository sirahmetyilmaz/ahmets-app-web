import { WORKER_BASE_URL, fetchWithWorkerAuth } from '../../app/shared';
import { normalizeIgdbGame, type IgdbGame } from './gamesCore';

// IGDB is reached only through the Worker (/igdb/search, /igdb/lookup); the Twitch keys stay there.

export class GamesServiceError extends Error {
  kind: 'config' | 'not-deployed' | 'auth' | 'network' | 'server';
  constructor(kind: GamesServiceError['kind'], message: string) {
    super(message);
    this.kind = kind;
    this.name = 'GamesServiceError';
  }
}

const IGDB_BASE_URL = WORKER_BASE_URL ? `${WORKER_BASE_URL}/igdb` : '';

export const isIgdbConfigured = () => Boolean(IGDB_BASE_URL);

const requestGames = async (url: string, signal?: AbortSignal): Promise<IgdbGame[]> => {
  let response: Response;
  try {
    response = await fetchWithWorkerAuth(url, { signal });
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error;
    if ((error as { name?: string } | null)?.name === 'WorkerAuthRequiredError') {
      throw new GamesServiceError('auth', 'Oyun aramak için hesabınla giriş yapmalısın.');
    }
    throw new GamesServiceError('network', 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.');
  }
  const payload = await response.json().catch(() => null) as { games?: unknown; message?: string; code?: string } | null;
  if (response.status === 404 && payload?.message === 'Not found') {
    throw new GamesServiceError('not-deployed', 'Oyun arama sunucuda henüz etkin değil (Worker güncellemesi bekleniyor).');
  }
  if (response.status === 403 && payload?.code === 'email_not_verified') {
    throw new GamesServiceError('auth', String(payload.message || 'Bu özellik için e-posta adresini doğrulaman gerekiyor.'));
  }
  if (response.status === 401 || response.status === 403) {
    throw new GamesServiceError('auth', 'Oturum doğrulanamadı. Çıkış yapıp yeniden giriş yapmayı dene.');
  }
  if (response.status === 429) throw new GamesServiceError('server', String(payload?.message || 'Çok fazla istek gönderildi. Biraz bekleyip tekrar dene.'));
  if (response.status === 500 && payload?.message === 'IGDB anahtarları eksik.') {
    throw new GamesServiceError('not-deployed', 'Oyun arama için sunucuya IGDB anahtarları henüz eklenmedi.');
  }
  if (!response.ok) throw new GamesServiceError('server', String(payload?.message || `İstek başarısız (${response.status}).`));
  const rows = Array.isArray(payload?.games) ? payload.games : [];
  return rows.map(normalizeIgdbGame).filter((game): game is IgdbGame => game !== null);
};

export const searchIgdbGames = async (query: string, signal?: AbortSignal) => {
  if (!IGDB_BASE_URL) throw new GamesServiceError('config', 'Oyun arama bu yayında kapalı (Worker adresi tanımlı değil).');
  return requestGames(`${IGDB_BASE_URL}/search?${new URLSearchParams({ q: query.trim() }).toString()}`, signal);
};

/** Up to 50 ids + slugs in one call (the Worker's limit). */
export const lookupIgdbGames = async (target: { ids?: number[]; slugs?: string[] }, signal?: AbortSignal) => {
  if (!IGDB_BASE_URL) throw new GamesServiceError('config', 'Oyun arama bu yayında kapalı (Worker adresi tanımlı değil).');
  const params = new URLSearchParams();
  if (target.ids?.length) params.set('ids', target.ids.join(','));
  if (target.slugs?.length) params.set('slugs', target.slugs.join(','));
  return requestGames(`${IGDB_BASE_URL}/lookup?${params.toString()}`, signal);
};
