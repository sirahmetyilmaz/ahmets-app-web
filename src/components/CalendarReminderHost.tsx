import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../authContext';
import { TAKVIM_EXTERNAL_CHANGE_EVENT } from '../pages/takvim/events';

const POLL_INTERVAL_MS = 30000;
const START_DELAY_MS = 1500;
const IGNORED_STORAGE_KEYS = new Set([
  '@TakvimScreen:draft',
  '@TakvimScreen:uiPrefs',
  '@TakvimScreen:notificationLog',
  '@TakvimScreen:firedReminders',
]);

type ReminderEngine = typeof import('../pages/takvim/reminderEngine');

/**
 * Fires Takvim browser reminders while the app is open on ANY page (mounted once in ProtectedLayout).
 * Never asks for notification permission itself; the Takvim page keeps the "Bildirim izni ver" control.
 * The engine (rrule etc.) is loaded lazily so the main bundle stays small. Renders nothing.
 */
export function CalendarReminderHost() {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const tickRef = useRef<() => void>(() => undefined);
  const { dataChange } = useAuth();

  useEffect(() => {
    let cancelled = false;
    let engine: ReminderEngine | null = null;
    let intervalId: number | undefined;

    const tick = () => {
      if (!engine || cancelled) return;
      try {
        engine.runCalendarReminderTick((isoDate) => navigateRef.current(`/takvim?date=${isoDate}`));
      } catch (error) {
        console.warn('Takvim hatırlatmaları kontrol edilemedi.', error);
      }
    };
    tickRef.current = tick;

    const startTimer = window.setTimeout(() => {
      import('../pages/takvim/reminderEngine')
        .then((module) => {
          if (cancelled) return;
          engine = module;
          tick();
          intervalId = window.setInterval(tick, POLL_INTERVAL_MS);
        })
        .catch((error) => console.warn('Takvim hatırlatma modülü yüklenemedi.', error));
    }, START_DELAY_MS);

    const handleStorage = (event: StorageEvent) => {
      // Draft typing, view prefs and the fired-reminder log (written by the tick itself in other tabs)
      // never change which reminders are due.
      if (event.key && IGNORED_STORAGE_KEYS.has(event.key)) return;
      if (!event.key || event.key.startsWith('@TakvimScreen:')) tick();
    };
    const handleWake = () => tick();
    window.addEventListener('storage', handleStorage);
    window.addEventListener(TAKVIM_EXTERNAL_CHANGE_EVENT, handleWake);
    window.addEventListener('focus', handleWake);
    document.addEventListener('visibilitychange', handleWake);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      if (intervalId !== undefined) window.clearInterval(intervalId);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(TAKVIM_EXTERNAL_CHANGE_EVENT, handleWake);
      window.removeEventListener('focus', handleWake);
      document.removeEventListener('visibilitychange', handleWake);
      tickRef.current = () => undefined;
    };
  }, []);

  // Newer cloud data (another device) can add or change reminders: re-check right away.
  useEffect(() => {
    if (dataChange.version) tickRef.current();
  }, [dataChange.version]);

  return null;
}
