import { CUSTOM_EVENTS_KEY, getTodayDateKey, loadJson } from '../../app/shared';
import type { CustomEvent, EventNotification } from '../../app/shared';
import {
  NOTIFICATION_LOOKAHEAD_CAP_DAYS,
  addCalendarDays,
  buildEventNotificationBody,
  getBrowserNotificationPermissionState,
  getEffectiveEventNotifications,
  getEventNotificationLeadDays,
  getEventNotificationTriggerDate,
  getRecurringOccurrenceDatesBetween,
  isTimedNotification,
  normalizeCustomEventForWeb,
  pruneCalendarNotificationLog,
  readCalendarNotificationLog,
  writeCalendarNotificationLog,
} from '../TakvimPageModel';

/*
 * App-wide browser reminders (loaded lazily by CalendarReminderHost). Reads events straight from
 * localStorage on every tick, so it never works on a stale copy. Dedupe key = eventId|occurrence|offset|triggerTime,
 * checked in memory (StrictMode / remounts), sessionStorage (reloads) and the localStorage log (other tabs).
 */

const SESSION_FIRED_KEY = '@TakvimScreen:firedReminders';
const DUE_WINDOW_MS = 5 * 60 * 1000;
const LOOK_BACK_DAYS = 2;
const SESSION_LIMIT = 500;

const firedInMemory = new Set<string>();

const readSessionFired = () => {
  try {
    const raw = sessionStorage.getItem(SESSION_FIRED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []);
  } catch {
    return new Set<string>();
  }
};

const writeSessionFired = (values: Set<string>) => {
  try {
    sessionStorage.setItem(SESSION_FIRED_KEY, JSON.stringify(Array.from(values).slice(-SESSION_LIMIT)));
  } catch {
    // ignore
  }
};

const getNotificationOffsetKey = (notification: EventNotification) =>
  isTimedNotification(notification)
    ? `m${notification.offsetMinutes}`
    : `d${notification.daysBefore}@${notification.atTime}`;

/**
 * The trigger time is part of the key: when an event is moved to another time (same id, same
 * occurrence date, same offset) its reminder is due again and must not be skipped as "already fired".
 */
export const buildReminderDedupeKey = (eventId: string, occurrenceDate: string, notification: EventNotification, triggerTime: number) =>
  `${eventId}|${occurrenceDate}|${getNotificationOffsetKey(notification)}|${triggerTime}`;

const readEvents = (): CustomEvent[] => {
  const value = loadJson<unknown>(CUSTOM_EVENTS_KEY, []);
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    try {
      const event = normalizeCustomEventForWeb(item as CustomEvent);
      return event.id && /^\d{4}-\d{2}-\d{2}$/.test(event.date || '') ? [event] : [];
    } catch {
      return [];
    }
  });
};

const showBrowserNotification = (title: string, body: string, tag: string, onClick: () => void) => {
  try {
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      onClick();
      notification.close();
    };
    return true;
  } catch (error) {
    // e.g. mobile browsers that only allow ServiceWorker notifications.
    console.warn('Takvim bildirimi gösterilemedi.', error);
    return false;
  }
};

export const runCalendarReminderTick = (onOpenDate: (isoDate: string) => void) => {
  if (getBrowserNotificationPermissionState() !== 'granted') return;
  const now = Date.now();
  const dueWindowStart = now - DUE_WINDOW_MS;
  const today = getTodayDateKey();
  const rangeStart = addCalendarDays(today, -LOOK_BACK_DAYS);
  const previousLog = readCalendarNotificationLog();
  const log = pruneCalendarNotificationLog(previousLog, now);
  let logChanged = Object.keys(log).length !== Object.keys(previousLog).length;
  const sessionFired = readSessionFired();
  let sessionChanged = false;

  readEvents().forEach((event) => {
    const notifications = getEffectiveEventNotifications(event);
    if (!notifications.length) return;
    const maxLeadDays = Math.min(
      NOTIFICATION_LOOKAHEAD_CAP_DAYS,
      notifications.reduce((max, notification) => Math.max(max, getEventNotificationLeadDays(notification)), 0) + 2
    );
    const rangeEnd = addCalendarDays(today, maxLeadDays);
    let occurrenceDates: string[] = [];
    try {
      occurrenceDates = event.recurrence?.json
        ? getRecurringOccurrenceDatesBetween(event, rangeStart, rangeEnd)
        : event.date >= rangeStart && event.date <= rangeEnd ? [event.date] : [];
    } catch {
      occurrenceDates = [];
    }

    occurrenceDates.forEach((occurrenceDate) => {
      notifications.forEach((notification) => {
        const triggerDate = getEventNotificationTriggerDate(event, occurrenceDate, notification);
        if (!triggerDate) return;
        const triggerTime = triggerDate.getTime();
        if (triggerTime < dueWindowStart || triggerTime > now) return;
        const key = buildReminderDedupeKey(event.id, occurrenceDate, notification, triggerTime);
        if (firedInMemory.has(key) || sessionFired.has(key) || log[key]) return;
        firedInMemory.add(key);
        sessionFired.add(key);
        sessionChanged = true;
        log[key] = now;
        logChanged = true;
        const body = buildEventNotificationBody(event, occurrenceDate);
        showBrowserNotification(event.title, event.description ? `${body}\n${event.description}` : body, key, () => onOpenDate(occurrenceDate));
      });
    });
  });

  if (sessionChanged) writeSessionFired(sessionFired);
  if (logChanged) {
    try {
      writeCalendarNotificationLog(log);
    } catch {
      // ignore (quota / private mode)
    }
  }
};
