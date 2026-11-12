import { useCallback, useEffect, useState } from 'react';
import { tools, type ToolDefinition } from './app/shared';
import { useStorageRestoreListener } from './app/storageRestoreEvent';

/**
 * Quick access (favourite + recently used tools).
 *
 * - '@Settings:quickAccess' is synced: { favorites: string[], tabs?: string[], ...unknown }.
 *   `tabs` belongs to the mobile bottom bar and is only carried along. Unknown fields and unknown/removed
 *   tool ids are kept in storage, they are just not shown. Nothing is ever written on mere open.
 * - '@QuickAccess:recent' is device-local only (not synced): the last 30 distinct tools opened (JSON array of slugs, most recent first; older 6-entry lists stay valid).
 * - Tool ids are shared with the mobile app: the route path without the leading slash.
 */
export const QUICK_ACCESS_KEY = '@Settings:quickAccess';
export const RECENT_TOOLS_KEY = '@QuickAccess:recent';
export const RECENT_TOOLS_LIMIT = 30;
const QUICK_ACCESS_EVENT = 'app:quick-access-changed';

export type QuickAccessState = { favorites: string[]; tabs?: string[]; [key: string]: unknown };

export const toolSlug = (path: string) => path.replace(/^\/+/, '');

/** Tools that can be pinned (everything except the home page itself). */
export const quickTools: ToolDefinition[] = tools.filter((tool) => tool.path !== '/home');
const toolBySlug = new Map(quickTools.map((tool) => [toolSlug(tool.path), tool]));

export const getToolBySlug = (slug: string) => toolBySlug.get(slug);
export const getToolSlugForPath = (pathname: string) => {
  const slug = toolSlug(pathname);
  return toolBySlug.has(slug) ? slug : null;
};

const cleanSlugList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  value.forEach((item) => {
    if (typeof item !== 'string' || !item || seen.has(item)) return;
    seen.add(item);
    out.push(item);
  });
  return out;
};

/** Reads the raw stored object. `readable: false` means something unreadable is stored: never overwrite it. */
const readRaw = (): { raw: Record<string, unknown>; readable: boolean } => {
  let text: string | null = null;
  try {
    text = localStorage.getItem(QUICK_ACCESS_KEY);
  } catch {
    return { raw: {}, readable: false };
  }
  if (!text) return { raw: {}, readable: true };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { raw: parsed as Record<string, unknown>, readable: true };
  } catch {
    // fall through
  }
  return { raw: {}, readable: false };
};

export const loadQuickAccess = (): QuickAccessState => {
  const { raw } = readRaw();
  return { ...raw, favorites: cleanSlugList(raw.favorites) };
};

const emitChange = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(QUICK_ACCESS_EVENT));
};

const writeFavorites = (favorites: string[]) => {
  const { raw, readable } = readRaw();
  if (!readable) return false;
  try {
    localStorage.setItem(QUICK_ACCESS_KEY, JSON.stringify({ ...raw, favorites }));
  } catch {
    return false;
  }
  emitChange();
  return true;
};

export const toggleFavoriteSlug = (slug: string) => {
  const current = loadQuickAccess().favorites;
  return writeFavorites(current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug]);
};

/** Moves a visible favourite one step among the visible ones; hidden (unknown) ids keep their slots. */
export const moveFavoriteSlug = (slug: string, direction: -1 | 1) => {
  const current = loadQuickAccess().favorites;
  const index = current.indexOf(slug);
  if (index < 0) return false;
  let target = index + direction;
  while (target >= 0 && target < current.length && !toolBySlug.has(current[target])) target += direction;
  if (target < 0 || target >= current.length) return false;
  const next = [...current];
  [next[index], next[target]] = [next[target], next[index]];
  return writeFavorites(next);
};

const loadRecentSlugs = (): string[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_TOOLS_KEY) || '[]') as unknown;
    return cleanSlugList(parsed).slice(0, RECENT_TOOLS_LIMIT);
  } catch {
    return [];
  }
};

/** Device-local: called when a tool route is opened. */
export const recordRecentTool = (pathname: string) => {
  const slug = getToolSlugForPath(pathname);
  if (!slug) return;
  const current = loadRecentSlugs();
  if (current[0] === slug) return;
  const next = [slug, ...current.filter((item) => item !== slug)].slice(0, RECENT_TOOLS_LIMIT);
  try {
    localStorage.setItem(RECENT_TOOLS_KEY, JSON.stringify(next));
  } catch {
    return;
  }
  emitChange();
};

export function useQuickAccess() {
  const [state, setState] = useState<QuickAccessState>(() => loadQuickAccess());
  const [recentSlugs, setRecentSlugs] = useState<string[]>(() => loadRecentSlugs());

  const refresh = useCallback(() => {
    setState(loadQuickAccess());
    setRecentSlugs(loadRecentSlugs());
  }, []);

  useStorageRestoreListener([QUICK_ACCESS_KEY], refresh);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === QUICK_ACCESS_KEY || event.key === RECENT_TOOLS_KEY) refresh();
    };
    window.addEventListener(QUICK_ACCESS_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(QUICK_ACCESS_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);

  const favoriteTools = state.favorites.map((slug) => toolBySlug.get(slug)).filter((tool): tool is ToolDefinition => Boolean(tool));
  const favoriteSet = new Set(state.favorites);

  return { favoriteTools, favoriteSet, recentSlugs };
}
