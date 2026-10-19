/**
 * Fired after a Takvim write that did not go through a mounted Takvim page's own state (e.g. a "Geri al"
 * from a toast that outlived the page). A mounted page reloads its lists from localStorage on it, and the
 * app-wide reminder host re-checks due reminders. Kept dependency-free so the main bundle stays small.
 */
export const TAKVIM_EXTERNAL_CHANGE_EVENT = 'takvim:external-change';
