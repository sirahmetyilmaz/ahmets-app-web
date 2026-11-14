/*
 * Sinema page model (web). Pure helpers: TMDb genre maps, discover/search/details requests,
 * JSON + text import/export and device-local UI prefs.
 * Keep the data rules in sync with the mobile app (recto components/screens/sinema/cinemaModel.ts).
 */
import {
  OMDB_API_URL,
  TMDB_DISCOVER_API_URL,
  WORKER_BASE_URL,
  applyCinemaStatusChange,
  fetchWithWorkerAuth,
  normalizeCinemaCategory,
  normalizeCinemaItem,
  normalizeDurationByCategory,
  normalizeUrl,
} from '../../app/shared';
import type { CinemaItem } from '../../app/shared';

export type CinemaStatus = CinemaItem['status'];
export type CinemaCategory = CinemaItem['category'];
export const CINEMA_STATUSES: CinemaStatus[] = ['İzleyeceğim', 'İzliyorum', 'İzledim'];

/* ---------------- TMDb genres (official TMDb ids) ---------------- */

export const TMDB_MOVIE_GENRE_IDS: Record<string, number> = {
  Action: 28, Adventure: 12, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99, Drama: 18,
  Family: 10751, Fantasy: 14, History: 36, Horror: 27, Music: 10402, Mystery: 9648,
  Romance: 10749, 'Sci-Fi': 878, Thriller: 53, War: 10752, Western: 37,
};

/** TMDb TV has combined genres and no Horror/Thriller/Romance/Music/History ids. */
export const TMDB_TV_GENRE_IDS: Record<string, number> = {
  Action: 10759, Adventure: 10759, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99,
  Drama: 18, Family: 10751, Fantasy: 10765, Mystery: 9648, 'Sci-Fi': 10765, War: 10768, Western: 37,
};

const TMDB_MOVIE_GENRE_NAMES: Record<number, string[]> = {
  28: ['Action'], 12: ['Adventure'], 16: ['Animation'], 35: ['Comedy'], 80: ['Crime'], 99: ['Documentary'],
  18: ['Drama'], 10751: ['Family'], 14: ['Fantasy'], 36: ['History'], 27: ['Horror'], 10402: ['Music'],
  9648: ['Mystery'], 10749: ['Romance'], 878: ['Sci-Fi'], 10770: ['TV Movie'], 53: ['Thriller'], 10752: ['War'], 37: ['Western'],
};

const TMDB_TV_GENRE_NAMES: Record<number, string[]> = {
  10759: ['Action', 'Adventure'], 16: ['Animation'], 35: ['Comedy'], 80: ['Crime'], 99: ['Documentary'], 18: ['Drama'],
  10751: ['Family'], 10762: ['Kids'], 9648: ['Mystery'], 10763: ['News'], 10764: ['Reality'], 10765: ['Sci-Fi', 'Fantasy'],
  10766: ['Soap'], 10767: ['Talk'], 10768: ['War', 'Politics'], 37: ['Western'],
};

export const DISCOVER_GENRES = ['Tümü', 'Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Music', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller', 'War', 'Western'];

export const getTmdbGenreNames = (mediaType: 'movie' | 'tv', ids: unknown): string[] => {
  if (!Array.isArray(ids)) return [];
  const map = mediaType === 'tv' ? TMDB_TV_GENRE_NAMES : TMDB_MOVIE_GENRE_NAMES;
  return Array.from(new Set(ids.flatMap((id) => map[Number(id)] || [])));
};

export const splitGenres = (genre?: string) => (genre || '').split(',').map((token) => token.trim()).filter(Boolean);

/* ---------------- Suggestions (OMDb search + TMDb discover) ---------------- */

export type CinemaSuggestion = {
  key: string;
  source: 'omdb' | 'tmdb';
  title: string;
  year?: string;
  poster?: string;
  category: CinemaCategory;
  genre?: string;
  imdbRating?: string;
  tmdbRating?: string;
  score?: number;
  yearSort?: number;
  imdbId?: string;
  tmdbId?: number;
  tmdbType?: 'movie' | 'tv';
};

export type DiscoverSort = 'relevance' | 'trending' | 'scoreDesc' | 'scoreAsc' | 'yearDesc' | 'yearAsc' | 'title';
export const DISCOVER_SORT_LABELS: Record<DiscoverSort, string> = {
  relevance: 'Popüler',
  trending: 'Bu hafta gündemde',
  scoreDesc: 'TMDb puanı yüksek',
  scoreAsc: 'TMDb puanı düşük',
  yearDesc: 'Yeni çıkanlar',
  yearAsc: 'Eskiler',
  title: 'Ada göre',
};

export type DiscoverFilters = {
  type: 'Tümü' | CinemaCategory;
  genre: string;
  sort: DiscoverSort;
  minScore: string;
  yearFrom: string;
  yearTo: string;
};

export const DEFAULT_DISCOVER_FILTERS: DiscoverFilters = { type: 'Tümü', genre: 'Tümü', sort: 'relevance', minScore: '', yearFrom: '', yearTo: '' };

const yearOf = (value?: string) => Number(String(value || '').match(/\d{4}/)?.[0] || 0);

export const sortSuggestions = (rows: CinemaSuggestion[], sort: DiscoverSort) => {
  const next = [...rows];
  if (sort === 'scoreDesc') next.sort((a, b) => (b.score || 0) - (a.score || 0));
  else if (sort === 'scoreAsc') next.sort((a, b) => (a.score || 0) - (b.score || 0));
  else if (sort === 'yearDesc') next.sort((a, b) => (b.yearSort || 0) - (a.yearSort || 0));
  else if (sort === 'yearAsc') next.sort((a, b) => (a.yearSort || 0) - (b.yearSort || 0));
  else if (sort === 'title') next.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
  return next;
};

export class CinemaServiceError extends Error {
  kind: 'config' | 'not-deployed' | 'not-found' | 'auth' | 'network' | 'server';
  constructor(kind: CinemaServiceError['kind'], message: string) {
    super(message);
    this.kind = kind;
    this.name = 'CinemaServiceError';
  }
}

const readJson = async (response: Response) => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const requestWorkerJson = async (url: string) => {
  let response: Response;
  try {
    response = await fetchWithWorkerAuth(url);
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'WorkerAuthRequiredError') {
      throw new CinemaServiceError('auth', 'Bu özellik için hesabınla giriş yapmalısın.');
    }
    throw new CinemaServiceError('network', 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.');
  }
  const payload = await readJson(response);
  if (response.status === 404 && payload?.message === 'Not found') {
    throw new CinemaServiceError('not-deployed', 'Bu özellik sunucuda henüz etkin değil (Worker güncellemesi bekleniyor). Daha sonra tekrar dene.');
  }
  if (response.status === 404) throw new CinemaServiceError('not-found', String(payload?.message || 'Kayıt bulunamadı.'));
  if (response.status === 401 || response.status === 403) throw new CinemaServiceError('auth', 'Oturum doğrulanamadı. Çıkış yapıp yeniden giriş yapmayı dene.');
  if (!response.ok) throw new CinemaServiceError('server', String(payload?.message || `İstek başarısız (${response.status}).`));
  return payload;
};

/** OMDb title search (fast: no per-row detail calls; details are fetched when a row is picked). */
export const searchOmdb = async (query: string, category: 'Tümü' | CinemaCategory = 'Tümü'): Promise<CinemaSuggestion[]> => {
  if (!OMDB_API_URL) throw new CinemaServiceError('config', 'Film arama bu yayında kapalı (Worker adresi tanımlı değil).');
  const payload = await requestWorkerJson(`${OMDB_API_URL}?${new URLSearchParams({ s: query }).toString()}`);
  const rows = Array.isArray(payload?.Search) ? payload.Search : [];
  const seen = new Set<string>();
  return rows
    .map((row: { imdbID?: string; Title?: string; Year?: string; Poster?: string; Type?: string }) => ({
      key: `omdb-${row.imdbID}`,
      source: 'omdb' as const,
      imdbId: typeof row.imdbID === 'string' ? row.imdbID : undefined,
      title: String(row.Title || ''),
      year: row.Year,
      poster: normalizeUrl(row.Poster),
      category: (row.Type === 'series' ? 'Dizi' : 'Film') as CinemaCategory,
      yearSort: yearOf(row.Year),
    }))
    .filter((row: CinemaSuggestion) => {
      if (!row.title || !row.imdbId || seen.has(row.imdbId)) return false;
      seen.add(row.imdbId);
      return category === 'Tümü' || row.category === category;
    })
    .slice(0, 12);
};

export type OmdbDetailFill = Partial<Pick<CinemaItem, 'year' | 'duration' | 'genre' | 'imdbRating' | 'coverUrl' | 'imdbId'>>;

export const fetchOmdbDetail = async (imdbId: string, category: CinemaCategory): Promise<OmdbDetailFill> => {
  if (!OMDB_API_URL) return {};
  const detail = await requestWorkerJson(`${OMDB_API_URL}?${new URLSearchParams({ i: imdbId }).toString()}`);
  if (!detail || detail.Response === 'False') return {};
  const text = (value: unknown) => (typeof value === 'string' && value.trim() && value !== 'N/A' ? value.trim() : undefined);
  const fill: OmdbDetailFill = { imdbId };
  if (text(detail.Year)) fill.year = text(detail.Year);
  if (text(detail.Genre)) fill.genre = text(detail.Genre);
  if (text(detail.imdbRating)) fill.imdbRating = text(detail.imdbRating);
  const poster = normalizeUrl(text(detail.Poster));
  if (poster) fill.coverUrl = poster;
  if (category === 'Dizi') {
    if (text(detail.totalSeasons)) fill.duration = normalizeDurationByCategory(text(detail.totalSeasons), 'Dizi');
  } else if (text(detail.Runtime)) {
    fill.duration = normalizeDurationByCategory(text(detail.Runtime), 'Film');
  }
  return fill;
};

type TmdbRow = { id?: number; title?: string; name?: string; original_title?: string; original_name?: string; release_date?: string; first_air_date?: string; poster_path?: string; vote_average?: number; genre_ids?: number[] };

export const loadDiscoverSuggestions = async (filters: DiscoverFilters): Promise<{ rows: CinemaSuggestion[]; note?: string }> => {
  if (!TMDB_DISCOVER_API_URL) throw new CinemaServiceError('config', 'Keşfet için TMDb servisi tanımlı değil.');
  const useTrending = filters.sort === 'trending';
  const requestedTypes: Array<'movie' | 'tv'> = filters.type === 'Tümü' ? ['movie', 'tv'] : [filters.type === 'Dizi' ? 'tv' : 'movie'];
  const hasGenre = filters.genre !== 'Tümü';
  // A genre TMDb does not have for a media type would return unfiltered rows; skip that type instead.
  const mediaTypes = useTrending || !hasGenre
    ? requestedTypes
    : requestedTypes.filter((mediaType) => Boolean((mediaType === 'tv' ? TMDB_TV_GENRE_IDS : TMDB_MOVIE_GENRE_IDS)[filters.genre]));
  if (mediaTypes.length === 0) {
    return { rows: [], note: `TMDb'de “${filters.genre}” türü ${filters.type === 'Dizi' ? 'diziler' : 'bu format'} için yok. Başka bir tür seç.` };
  }
  const minScore = Number(filters.minScore.replace(',', '.'));
  const yearFrom = /^\d{4}$/.test(filters.yearFrom.trim()) ? filters.yearFrom.trim() : '';
  const yearTo = /^\d{4}$/.test(filters.yearTo.trim()) ? filters.yearTo.trim() : '';
  const sortParam = (mediaType: 'movie' | 'tv') => {
    const map: Record<DiscoverSort, string> = {
      relevance: 'popularity.desc',
      trending: 'popularity.desc',
      scoreDesc: 'vote_average.desc',
      scoreAsc: 'vote_average.asc',
      yearDesc: mediaType === 'tv' ? 'first_air_date.desc' : 'primary_release_date.desc',
      yearAsc: mediaType === 'tv' ? 'first_air_date.asc' : 'primary_release_date.asc',
      title: mediaType === 'tv' ? 'name.asc' : 'title.asc',
    };
    return map[filters.sort];
  };
  const buildParams = (mediaType: 'movie' | 'tv', page: number) => {
    const params = new URLSearchParams({
      mediaType,
      language: 'en-US',
      sortBy: sortParam(mediaType),
      minVotes: filters.sort === 'yearDesc' || yearFrom ? '40' : mediaType === 'tv' ? '100' : '300',
      page: String(page),
    });
    if (useTrending) params.set('mode', 'trending');
    const genreId = (mediaType === 'tv' ? TMDB_TV_GENRE_IDS : TMDB_MOVIE_GENRE_IDS)[filters.genre];
    if (hasGenre && genreId) params.set('genreId', String(genreId));
    if (Number.isFinite(minScore) && minScore > 0) params.set('minVote', String(minScore));
    if (yearFrom) params.set('yearFrom', yearFrom);
    if (yearTo) params.set('yearTo', yearTo);
    return params;
  };
  const responses = await Promise.all(mediaTypes.flatMap((mediaType) => [1, 2].map(async (page) => {
    const payload = await requestWorkerJson(`${TMDB_DISCOVER_API_URL}?${buildParams(mediaType, page).toString()}`);
    return { mediaType, rows: (Array.isArray(payload?.results) ? payload.results : []) as TmdbRow[] };
  })));
  const mapped = responses.flatMap(({ mediaType, rows }) => rows.map((row): CinemaSuggestion => {
    const yearValue = String(row.release_date || row.first_air_date || '').slice(0, 4);
    return {
      key: `tmdb-${mediaType}-${row.id}`,
      source: 'tmdb',
      tmdbId: typeof row.id === 'number' ? row.id : undefined,
      tmdbType: mediaType,
      title: String(row.title || row.name || row.original_title || row.original_name || ''),
      year: yearValue || undefined,
      poster: row.poster_path ? `https://image.tmdb.org/t/p/w342${row.poster_path}` : undefined,
      category: mediaType === 'tv' ? 'Dizi' : 'Film',
      genre: getTmdbGenreNames(mediaType, row.genre_ids).join(', ') || undefined,
      // TMDb vote is shown on the suggestion only; it is never written into imdbRating.
      tmdbRating: typeof row.vote_average === 'number' ? row.vote_average.toFixed(1) : undefined,
      score: typeof row.vote_average === 'number' ? row.vote_average : 0,
      yearSort: Number(yearValue || 0),
    };
  })).filter((item) => {
    if (!item.title || !item.tmdbId) return false;
    if (!useTrending) return true;
    // The trending endpoint ignores filters, so apply them here.
    if (hasGenre && !splitGenres(item.genre).includes(filters.genre)) return false;
    if (Number.isFinite(minScore) && minScore > 0 && (item.score || 0) < minScore) return false;
    if (yearFrom && (item.yearSort || 0) < Number(yearFrom)) return false;
    if (yearTo && (item.yearSort || 0) > Number(yearTo)) return false;
    return true;
  });
  const deduped = Array.from(new Map(mapped.map((item) => [item.key, item])).values());
  const rows = (filters.sort === 'relevance' || filters.sort === 'trending' ? deduped : sortSuggestions(deduped, filters.sort)).slice(0, 40);
  return { rows };
};

/* ---------------- TMDb details (worker /tmdb/details, /tmdb/search) ---------------- */

const TMDB_BASE_URL = TMDB_DISCOVER_API_URL
  ? TMDB_DISCOVER_API_URL.replace(/\/discover\/?$/, '')
  : (WORKER_BASE_URL ? `${WORKER_BASE_URL}/tmdb` : '');

export type CinemaProvider = { name: string; logoUrl?: string };
export type CinemaTmdbDetails = {
  tmdbId: number;
  tmdbType: 'movie' | 'tv';
  imdbId?: string;
  title: string;
  originalTitle?: string;
  year?: string;
  tagline?: string;
  overview?: string;
  overviewLanguage?: 'tr' | 'en';
  runtime?: number;
  seasons?: number;
  episodes?: number;
  seasonEpisodes?: Array<{ season: number; episodes: number }>;
  episodeRuntime?: number;
  genres: string[];
  cast: Array<{ id?: number; name: string; character?: string; profileUrl?: string }>;
  /** Films: directors; series: creators. Empty until the worker is deployed with this field. */
  directors: Array<{ id?: number; name: string; profileUrl?: string }>;
  posterUrl?: string;
  backdropUrl?: string;
  voteAverage?: number;
  voteCount?: number;
  providers: { region: string; link?: string; flatrate: CinemaProvider[]; rent: CinemaProvider[]; buy: CinemaProvider[] };
};

export const fetchTmdbDetails = async (target: { tmdbId?: number; tmdbType?: 'movie' | 'tv'; imdbId?: string }): Promise<CinemaTmdbDetails> => {
  if (!TMDB_BASE_URL) throw new CinemaServiceError('config', 'TMDb servisi bu yayında tanımlı değil.');
  const params = new URLSearchParams();
  if (target.tmdbId && target.tmdbType) {
    params.set('id', String(target.tmdbId));
    params.set('type', target.tmdbType);
  } else if (target.imdbId && /^tt\d{5,12}$/.test(target.imdbId)) {
    params.set('imdbId', target.imdbId);
    if (target.tmdbType) params.set('type', target.tmdbType);
  } else {
    throw new CinemaServiceError('not-found', 'Bu kayıt henüz TMDb ile eşleştirilmedi.');
  }
  const payload = await requestWorkerJson(`${TMDB_BASE_URL}/details?${params.toString()}`);
  if (!payload || typeof payload.tmdbId !== 'number') throw new CinemaServiceError('server', 'TMDb yanıtı anlaşılamadı.');
  return {
    ...payload,
    genres: Array.isArray(payload.genres) ? payload.genres : [],
    cast: Array.isArray(payload.cast) ? payload.cast : [],
    directors: Array.isArray(payload.directors) ? payload.directors : [],
    providers: {
      region: String(payload.providers?.region || 'TR'),
      link: payload.providers?.link,
      flatrate: Array.isArray(payload.providers?.flatrate) ? payload.providers.flatrate : [],
      rent: Array.isArray(payload.providers?.rent) ? payload.providers.rent : [],
      buy: Array.isArray(payload.providers?.buy) ? payload.providers.buy : [],
    },
  } as CinemaTmdbDetails;
};

// ---------- Person filmography (director / actor panel) ----------

export type CinemaPersonRole = 'director' | 'cast';

export type CinemaPersonCredit = {
  tmdbId: number;
  tmdbType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year?: string;
  posterUrl?: string;
  voteAverage?: number;
  /** Character names (actors) or job (directors), at most 3. */
  roles: string[];
};

export type CinemaPersonCredits = {
  person: { id: number; name: string; profileUrl?: string; knownFor?: string };
  role: CinemaPersonRole;
  /** Most popular first. */
  credits: CinemaPersonCredit[];
};

export const fetchTmdbPerson = async (personId: number, role: CinemaPersonRole): Promise<CinemaPersonCredits> => {
  if (!TMDB_BASE_URL) throw new CinemaServiceError('config', 'TMDb servisi bu yayında tanımlı değil.');
  if (!Number.isInteger(personId) || personId <= 0) throw new CinemaServiceError('not-found', 'Kişi bulunamadı.');
  const params = new URLSearchParams({ id: String(personId), role });
  const payload = await requestWorkerJson(`${TMDB_BASE_URL}/person?${params.toString()}`);
  if (!payload || typeof payload.person?.id !== 'number') throw new CinemaServiceError('server', 'TMDb yanıtı anlaşılamadı.');
  return {
    person: payload.person,
    role: payload.role === 'director' ? 'director' : 'cast',
    credits: Array.isArray(payload.credits) ? payload.credits.filter((credit: CinemaPersonCredit) => credit && typeof credit.tmdbId === 'number' && credit.title) : [],
  };
};

const foldTitle = (value: string | undefined) => (value || '')
  .toLocaleLowerCase('tr-TR')
  .normalize('NFKD')
  .replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9ğüşıöç]+/g, ' ')
  .trim();

/**
 * Splits a person's credits into the ones already in the user's list (with the stored item) and the
 * rest. Matching: TMDb id + type first (exact); items without a TMDb id fall back to the same
 * category + title (or original title) + year. Read-only: nothing is written.
 */
export const matchPersonCredits = (credits: CinemaPersonCredit[], items: CinemaItem[]) => {
  const byTmdb = new Map<string, CinemaItem>();
  items.forEach((item) => {
    if (item.tmdbId && item.tmdbType) byTmdb.set(`${item.tmdbType}:${item.tmdbId}`, item);
  });
  const unmatched = items.filter((item) => !item.tmdbId);
  const usedIds = new Set<string>();
  const inList: Array<{ credit: CinemaPersonCredit; item: CinemaItem }> = [];
  const others: CinemaPersonCredit[] = [];
  credits.forEach((credit) => {
    let item = byTmdb.get(`${credit.tmdbType}:${credit.tmdbId}`);
    if (!item) {
      const category = credit.tmdbType === 'tv' ? 'Dizi' : 'Film';
      const titles = [foldTitle(credit.title), foldTitle(credit.originalTitle)].filter(Boolean);
      item = unmatched.find((candidate) => (
        !usedIds.has(candidate.id)
        && candidate.category === category
        && titles.includes(foldTitle(candidate.title))
        && (!candidate.year || !credit.year || candidate.year.slice(0, 4) === credit.year)
      ));
    }
    if (item && !usedIds.has(item.id)) {
      usedIds.add(item.id);
      inList.push({ credit, item });
    } else if (!item) {
      others.push(credit);
    }
  });
  return { inList, others };
};

export type TmdbSearchResult = { tmdbId: number; tmdbType: 'movie' | 'tv'; title: string; originalTitle?: string; year?: string; posterUrl?: string; voteAverage?: number };

export const searchTmdb = async (query: string, category?: CinemaCategory): Promise<TmdbSearchResult[]> => {
  if (!TMDB_BASE_URL) throw new CinemaServiceError('config', 'TMDb servisi bu yayında tanımlı değil.');
  const params = new URLSearchParams({ q: query.slice(0, 100), type: category === 'Dizi' ? 'tv' : category === 'Film' ? 'movie' : 'multi' });
  const payload = await requestWorkerJson(`${TMDB_BASE_URL}/search?${params.toString()}`);
  return Array.isArray(payload?.results) ? payload.results : [];
};

export const formatTmdbLength = (details: CinemaTmdbDetails) => {
  if (details.tmdbType === 'movie') {
    if (!details.runtime) return '';
    const hours = Math.floor(details.runtime / 60);
    const minutes = details.runtime % 60;
    return hours ? `${hours} sa${minutes ? ` ${minutes} dk` : ''}` : `${minutes} dk`;
  }
  return [
    details.seasons ? `${details.seasons} sezon` : '',
    details.episodes ? `${details.episodes} bölüm` : '',
    details.episodeRuntime ? `bölüm ~${details.episodeRuntime} dk` : '',
  ].filter(Boolean).join(' · ');
};

/* ---------------- Dates (date-only inputs keep the original time when the day is unchanged) ---------------- */

const pad = (value: number) => String(value).padStart(2, '0');

export const timestampToDateInput = (value?: number) => {
  if (!value) return '';
  const date = new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export const dateInputToTimestamp = (value: string, original?: number) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  if (original && timestampToDateInput(original) === value) return original;
  const [yearValue, month, day] = value.split('-').map(Number);
  const date = new Date(yearValue, month - 1, day, 12, 0, 0, 0);
  return Number.isFinite(date.getTime()) ? date.getTime() : undefined;
};

export const formatCinemaDate = (value?: number) => (value
  ? new Date(value).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })
  : '');

/* ---------------- Import / export ---------------- */

export const CINEMA_EXPORT_FORMAT = 'ahmet-sinema';

export const buildCinemaJsonExport = (items: CinemaItem[]) => JSON.stringify({
  format: CINEMA_EXPORT_FORMAT,
  version: 1,
  exportedAt: new Date().toISOString(),
  count: items.length,
  items,
}, null, 2);

const cleanTextCell = (value?: string) => (value || '').replace(/[\r\n\t]+/g, ' ').replace(/\|/g, '/').replace(/;/g, ',').trim();

/** "Metin listesi": Ad | Film/Dizi | Yıl | Süre | Tür | IMDb | Durum | KapakURL | Not (no header, re-importable). */
export const buildCinemaTextExport = (items: CinemaItem[]) => items
  .map((item) => [item.title, item.category, item.year, item.duration, item.genre, item.imdbRating, item.status, item.coverUrl, item.note].map(cleanTextCell).join(' | '))
  .join('\n');

export const CINEMA_TEXT_FORMAT_HINT = 'Ad | Film/Dizi | Yıl | Süre | Tür | IMDb | Durum | KapakURL | Not';

const HEADER_LINE_PATTERN = /^(satır formatı|line format)\s*:/i;

/** Parses text lines; "-" cells (old mobile exports) count as empty and header lines are skipped. */
export const parseCinemaTextLines = (text: string): { items: CinemaItem[]; skipped: number } => {
  let skipped = 0;
  const now = Date.now();
  const items: CinemaItem[] = [];
  text.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) return;
    if (HEADER_LINE_PATTERN.test(line)) return;
    const parts = line.split(/\s*[|\t;]\s*/).map((part) => {
      const trimmed = part.trim();
      return trimmed === '-' ? '' : trimmed;
    });
    const normalized = normalizeCinemaItem({
      id: `${now}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      title: parts[0],
      category: normalizeCinemaCategory(parts[1]),
      year: parts[2],
      duration: parts[3],
      genre: parts[4],
      imdbRating: parts[5],
      status: (parts[6] || 'İzleyeceğim') as CinemaStatus,
      coverUrl: parts[7],
      note: parts.slice(8).join(' | ') || undefined,
      createdAt: now - index,
    });
    if (normalized) items.push(normalized);
    else skipped += 1;
  });
  return { items, skipped };
};

/** Accepts our export object ({ items: [...] }) or a plain array. Returns null when the JSON is not a cinema list. */
export const parseCinemaJson = (text: string): { items: CinemaItem[]; skipped: number } | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : null;
  if (!list) return null;
  let skipped = 0;
  const items: CinemaItem[] = [];
  list.forEach((entry) => {
    const normalized = normalizeCinemaItem(entry as Partial<CinemaItem>);
    if (normalized) items.push(normalized);
    else skipped += 1;
  });
  return { items, skipped };
};

const identityKey = (item: Pick<CinemaItem, 'title' | 'year' | 'category'>) =>
  `${item.title.toLocaleLowerCase('tr-TR')}|${item.year || ''}|${item.category}`;

export type CinemaMergeResult = { next: CinemaItem[]; added: number; enriched: number; unchanged: number };

/**
 * Non-destructive merge: new items are added; an item that already exists (same id, or same
 * title + year + category) is never overwritten — only its empty fields are filled from the import.
 */
export const mergeCinemaImport = (current: CinemaItem[], incoming: CinemaItem[]): CinemaMergeResult => {
  const byId = new Map(current.map((item, index) => [item.id, index]));
  const byKey = new Map(current.map((item, index) => [identityKey(item), index]));
  const next = [...current];
  const addedItems: CinemaItem[] = [];
  const seenIncoming = new Set<string>();
  let enriched = 0;
  let unchanged = 0;
  incoming.forEach((item) => {
    const key = identityKey(item);
    if (seenIncoming.has(item.id) || seenIncoming.has(key)) {
      unchanged += 1;
      return;
    }
    seenIncoming.add(item.id);
    seenIncoming.add(key);
    const index = byId.get(item.id) ?? byKey.get(key);
    if (index === undefined) {
      addedItems.push(item);
      return;
    }
    const existing = next[index];
    const filled: Record<string, unknown> = { ...existing };
    let changed = false;
    Object.entries(item).forEach(([field, value]) => {
      if (field === 'id' || value === undefined || value === null || value === '' || value === false) return;
      const currentValue = filled[field];
      if (currentValue === undefined || currentValue === null || currentValue === '') {
        filled[field] = value;
        changed = true;
      }
    });
    if (changed) {
      next[index] = (normalizeCinemaItem(filled as Partial<CinemaItem>) || existing);
      enriched += 1;
    } else {
      unchanged += 1;
    }
  });
  return { next: [...addedItems, ...next], added: addedItems.length, enriched, unchanged };
};

/* ---------------- Device-local UI prefs (not synced) ---------------- */

export const SINEMA_UI_PREFS_KEY = '@Sinema:uiPrefs';

export type CinemaSort = 'newest' | 'oldest' | 'title' | 'imdbDesc' | 'imdbAsc' | 'yearDesc' | 'yearAsc' | 'personalDesc' | 'personalAsc' | 'favoriteFirst' | 'rewatchFirst' | 'finishedDesc';
export const CINEMA_SORT_LABELS: Record<CinemaSort, string> = {
  newest: 'Eklenme: yeni → eski',
  oldest: 'Eklenme: eski → yeni',
  finishedDesc: 'Son izlenenler',
  personalDesc: 'Benim puanım: yüksek',
  personalAsc: 'Benim puanım: düşük',
  imdbDesc: 'IMDb: yüksek',
  imdbAsc: 'IMDb: düşük',
  yearDesc: 'Yapım yılı: yeni',
  yearAsc: 'Yapım yılı: eski',
  title: 'Ada göre',
  favoriteFirst: 'Favoriler önce',
  rewatchFirst: 'Tekrar izlerim önce',
};

export type CinemaUiPrefs = {
  statusFilter: 'Tümü' | CinemaStatus;
  categoryFilter: 'Tümü' | CinemaCategory;
  genreFilter: string;
  sortBy: CinemaSort;
  view: 'list' | 'grid';
  favoritesOnly: boolean;
};

export const DEFAULT_CINEMA_UI_PREFS: CinemaUiPrefs = { statusFilter: 'Tümü', categoryFilter: 'Tümü', genreFilter: 'Tümü', sortBy: 'newest', view: 'list', favoritesOnly: false };

export const loadCinemaUiPrefs = (): CinemaUiPrefs => {
  try {
    const raw = localStorage.getItem(SINEMA_UI_PREFS_KEY);
    if (!raw) return DEFAULT_CINEMA_UI_PREFS;
    const parsed = JSON.parse(raw) as Partial<CinemaUiPrefs>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_CINEMA_UI_PREFS;
    return {
      statusFilter: parsed.statusFilter === 'Tümü' || CINEMA_STATUSES.includes(parsed.statusFilter as CinemaStatus) ? parsed.statusFilter as CinemaUiPrefs['statusFilter'] : 'Tümü',
      categoryFilter: parsed.categoryFilter === 'Film' || parsed.categoryFilter === 'Dizi' ? parsed.categoryFilter : 'Tümü',
      genreFilter: typeof parsed.genreFilter === 'string' && parsed.genreFilter ? parsed.genreFilter : 'Tümü',
      sortBy: parsed.sortBy && parsed.sortBy in CINEMA_SORT_LABELS ? parsed.sortBy : 'newest',
      view: parsed.view === 'grid' ? 'grid' : 'list',
      favoritesOnly: Boolean(parsed.favoritesOnly),
    };
  } catch {
    return DEFAULT_CINEMA_UI_PREFS;
  }
};

export const saveCinemaUiPrefs = (prefs: CinemaUiPrefs) => {
  try {
    localStorage.setItem(SINEMA_UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Prefs are a convenience only.
  }
};

/* ---------------- List helpers ---------------- */

export const sortCinemaItems = (items: CinemaItem[], sortBy: CinemaSort) => {
  const ratingOf = (item: CinemaItem) => (typeof item.personalRating === 'number' ? item.personalRating : -1);
  const imdbOf = (item: CinemaItem) => {
    const value = Number(String(item.imdbRating || '').replace(',', '.'));
    return Number.isFinite(value) ? value : 0;
  };
  return [...items].sort((a, b) => {
    switch (sortBy) {
      case 'oldest': return a.createdAt - b.createdAt;
      case 'title': return a.title.localeCompare(b.title, 'tr');
      case 'imdbDesc': return imdbOf(b) - imdbOf(a) || b.createdAt - a.createdAt;
      case 'imdbAsc': return imdbOf(a) - imdbOf(b) || b.createdAt - a.createdAt;
      case 'yearDesc': return yearOf(b.year) - yearOf(a.year) || b.createdAt - a.createdAt;
      case 'yearAsc': return yearOf(a.year) - yearOf(b.year) || b.createdAt - a.createdAt;
      case 'personalDesc': return ratingOf(b) - ratingOf(a) || b.createdAt - a.createdAt;
      case 'personalAsc': {
        // Unrated items go last.
        const left = ratingOf(a) < 0 ? 11 : ratingOf(a);
        const right = ratingOf(b) < 0 ? 11 : ratingOf(b);
        return left - right || b.createdAt - a.createdAt;
      }
      case 'favoriteFirst': return Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)) || b.createdAt - a.createdAt;
      case 'rewatchFirst': return Number(Boolean(b.wouldRevisit)) - Number(Boolean(a.wouldRevisit)) || b.createdAt - a.createdAt;
      case 'finishedDesc': return (b.finishedAt || 0) - (a.finishedAt || 0) || b.createdAt - a.createdAt;
      default: return b.createdAt - a.createdAt;
    }
  });
};

export const isDisplayableCover = (url?: string) => Boolean(url && /^https:\/\//i.test(url));

export const formatCinemaRating = (value?: number) => (typeof value === 'number' ? `${Number.isInteger(value) ? value : value.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}` : '');

export const cinemaMetaLine = (item: CinemaItem) => [item.year, item.category, item.duration].filter(Boolean).join(' · ');

/* ---------------- Series episode progress — KEEP IDENTICAL to mobile cinemaModel.ts ---------------- */

/**
 * Optional `progress` on "Dizi" items: the last watched episode `{ season, episode }` plus the
 * series totals from TMDb when known (`totalSeasons`, `totalEpisodes` = all seasons) and the
 * episode count per season (`seasonEpisodes`, index = season - 1, 0 = unknown). It is only
 * read through readCinemaProgress (an invalid stored value counts as "no progress" and is left
 * untouched until the user sets a new one). Writing keeps unknown keys of the stored object.
 */
export const CINEMA_PROGRESS_MAX_SEASON = 99;
export const CINEMA_PROGRESS_MAX_EPISODE = 9999;

export type CinemaProgress = { season: number; episode: number; totalSeasons?: number; totalEpisodes?: number; seasonEpisodes?: number[] };
type CinemaItemWithProgress = CinemaItem & { progress?: unknown };

/** Positive whole number in 1..max (number or digit-only string); otherwise undefined. */
export const normalizeProgressNumber = (value: unknown, max: number): number | undefined => {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d{1,6}\s*$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(numeric) && numeric >= 1 && numeric <= max ? numeric : undefined;
};

/** Valid per-season episode counts (<= 99 whole numbers 0..9999); anything else is undefined. */
const normalizeSeasonEpisodes = (value: unknown): number[] | undefined => {
  if (!Array.isArray(value) || value.length === 0 || value.length > CINEMA_PROGRESS_MAX_SEASON) return undefined;
  if (!value.every((entry) => typeof entry === 'number' && Number.isInteger(entry) && entry >= 0 && entry <= CINEMA_PROGRESS_MAX_EPISODE)) return undefined;
  return value.slice() as number[];
};

export const readCinemaProgress = (item: unknown): CinemaProgress | undefined => {
  if (!item || typeof item !== 'object') return undefined;
  const raw = (item as { progress?: unknown }).progress;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const season = normalizeProgressNumber(source.season, CINEMA_PROGRESS_MAX_SEASON);
  const episode = normalizeProgressNumber(source.episode, CINEMA_PROGRESS_MAX_EPISODE);
  if (!season || !episode) return undefined;
  const totalSeasons = normalizeProgressNumber(source.totalSeasons, CINEMA_PROGRESS_MAX_SEASON);
  const totalEpisodes = normalizeProgressNumber(source.totalEpisodes, CINEMA_PROGRESS_MAX_EPISODE);
  const seasonEpisodes = normalizeSeasonEpisodes(source.seasonEpisodes);
  return {
    season,
    episode,
    ...(totalSeasons ? { totalSeasons } : {}),
    ...(totalEpisodes ? { totalEpisodes } : {}),
    ...(seasonEpisodes ? { seasonEpisodes } : {}),
  };
};

/** Builds `seasonEpisodes` from TMDb details (`[{ season, episodes }]`); undefined when nothing usable. */
export const seasonEpisodesFromDetails = (details: { seasonEpisodes?: unknown } | null | undefined): number[] | undefined => {
  const list = details?.seasonEpisodes;
  if (!Array.isArray(list)) return undefined;
  const counts: number[] = [];
  list.forEach((entry) => {
    const season = normalizeProgressNumber((entry as { season?: unknown } | null)?.season, CINEMA_PROGRESS_MAX_SEASON);
    const episodes = normalizeProgressNumber((entry as { episodes?: unknown } | null)?.episodes, CINEMA_PROGRESS_MAX_EPISODE);
    if (!season || !episodes) return;
    while (counts.length < season) counts.push(0);
    counts[season - 1] = episodes;
  });
  return counts.some((count) => count > 0) ? counts : undefined;
};

/** Known episode count of a season (1-based) or undefined. */
export const knownSeasonEpisodes = (progress: CinemaProgress | undefined, season: number): number | undefined => {
  const count = progress?.seasonEpisodes?.[season - 1];
  return count && count > 0 ? count : undefined;
};

/** Whether a season after `season` exists (false only when it is known not to). */
export const hasNextCinemaSeason = (progress: CinemaProgress | undefined, season = progress?.season ?? 0): boolean => {
  if (!progress || season >= CINEMA_PROGRESS_MAX_SEASON) return false;
  if (progress.totalSeasons) return season < progress.totalSeasons;
  if (progress.seasonEpisodes) return (progress.seasonEpisodes[season] ?? 0) > 0;
  return true;
};

/** "S2 · B5" (episodeLetter "E" for English). */
export const formatCinemaProgress = (progress: CinemaProgress, episodeLetter = 'B') => `S${progress.season} · ${episodeLetter}${progress.episode}`;

export type CinemaAdvance =
  | { kind: 'next'; progress: CinemaProgress }
  | { kind: 'finished' }
  | { kind: 'limit' };

/**
 * "+1 episode". No progress yet -> S1 · B1. If the current season's count is known and the episode
 * is at/after it: next season's first episode when a next season exists, otherwise "finished"
 * (the last episode of the series). Unknown counts -> plain +1. "limit" at the sanity limits.
 */
export const advanceEpisodeProgress = (current?: CinemaProgress): CinemaAdvance => {
  if (!current) return { kind: 'next', progress: { season: 1, episode: 1 } };
  const count = knownSeasonEpisodes(current, current.season);
  if (count && current.episode >= count) {
    if (!hasNextCinemaSeason(current)) return { kind: 'finished' };
    if (current.season >= CINEMA_PROGRESS_MAX_SEASON) return { kind: 'limit' };
    return { kind: 'next', progress: { ...current, season: current.season + 1, episode: 1 } };
  }
  if (current.episode >= CINEMA_PROGRESS_MAX_EPISODE) return { kind: 'limit' };
  return { kind: 'next', progress: { ...current, episode: current.episode + 1 } };
};

/** First episode of the next season. Null without progress, at the sanity limit or when no next season exists. */
export const nextSeasonProgress = (current?: CinemaProgress): CinemaProgress | null => {
  if (!current || !hasNextCinemaSeason(current)) return null;
  return { ...current, season: current.season + 1, episode: 1 };
};

/**
 * Sets the episode progress (undefined clears it). Setting progress on an "İzleyeceğim" item moves
 * it to "İzliyorum" through applyCinemaStatusChange; other statuses are kept. Invalid values are
 * rejected (item returned unchanged).
 */
export const applyCinemaProgress = (item: CinemaItem, progress: CinemaProgress | undefined, now = Date.now()): CinemaItem => {
  const current = item as CinemaItemWithProgress;
  if (!progress) {
    if (current.progress === undefined) return item;
    return { ...current, progress: undefined } as CinemaItem;
  }
  const valid = readCinemaProgress({ progress });
  if (!valid) return item;
  const stored = current.progress && typeof current.progress === 'object' && !Array.isArray(current.progress)
    ? current.progress as Record<string, unknown>
    : {};
  const base = item.status === 'İzleyeceğim' ? applyCinemaStatusChange(item, 'İzliyorum', now) : item;
  return { ...base, progress: { ...stored, ...valid } } as CinemaItem;
};
