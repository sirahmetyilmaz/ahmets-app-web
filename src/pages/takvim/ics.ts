import type { CalendarCollectionId, CustomEvent, EventNotification, FixedAnnualEvent } from '../../app/shared';
import {
  type CalendarEventRecord,
  UNTITLED_EVENT_LABEL,
  addCalendarDays,
  buildRecurrenceSummaryFromJson,
  formatCalendarIsoDate,
  getEffectiveEventNotifications,
  getEventStartTimeKey,
  isAllDayEventValue,
  isAllDayNotification,
  isCalendarCollectionId,
  isTimedNotification,
  parseEventTimeRange,
  type EventRecurrenceJson,
} from '../TakvimPageModel';

/*
 * iCalendar (.ics) export/import. The mapping is shared with the mobile app, keep both in sync:
 * floating local DTSTART for timed events, VALUE=DATE (exclusive DTEND) for all-day ones,
 * X-AHMET-COLLECTION / X-AHMET-KIND:fixed / X-AHMET-FIXED-TYPE custom properties.
 */

const CRLF = '\r\n';
const PRODID = '-//Ahmet//Takvim//TR';

// ---------- export ----------

export const escapeIcsText = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

const utf8Length = (value: string) => new TextEncoder().encode(value).length;

/** Folds a content line to at most 75 octets per physical line (CRLF + single space continuation). */
export const foldIcsLine = (line: string) => {
  if (utf8Length(line) <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const char of line) {
    const charBytes = utf8Length(char);
    if (currentBytes + charBytes > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = 74; // the leading space of a continuation line counts as one octet
    }
    current += char;
    currentBytes += charBytes;
  }
  if (current) parts.push(current);
  return parts.join(`${CRLF} `);
};

const compactDate = (isoDate: string) => isoDate.replaceAll('-', '');

const pad2 = (value: number) => String(value).padStart(2, '0');

const formatUtcStamp = (date: Date) =>
  `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;

const formatLocalDateTime = (isoDate: string, time: string) => `${compactDate(isoDate)}T${time.replace(':', '')}00`;

/** Signed duration [-]P[nD][T[nH][nM]]; 0 -> PT0M. */
export const formatIcsDuration = (minutes: number) => {
  const sign = minutes < 0 ? '-' : '';
  let rest = Math.abs(Math.round(minutes));
  if (rest === 0) return 'PT0M';
  const days = Math.floor(rest / 1440);
  rest -= days * 1440;
  const hours = Math.floor(rest / 60);
  const mins = rest - hours * 60;
  let value = `${sign}P`;
  if (days) value += `${days}D`;
  if (hours || mins) {
    value += 'T';
    if (hours) value += `${hours}H`;
    if (mins) value += `${mins}M`;
  }
  return value;
};

const getTimedRange = (event: CustomEvent) => {
  const range = parseEventTimeRange(event.time || '');
  const start = getEventStartTimeKey(event);
  const end = range?.end || (event.endTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(event.endTime) ? event.endTime : '');
  return { start, end };
};

const addMinutesToLocal = (isoDate: string, time: string, minutes: number) => {
  const [hour, minute] = time.split(':').map(Number);
  const date = new Date(`${isoDate}T12:00:00`);
  date.setHours(hour || 0, (minute || 0) + minutes, 0, 0);
  return { isoDate: formatCalendarIsoDate(date), time: `${pad2(date.getHours())}:${pad2(date.getMinutes())}` };
};

/**
 * UNTIL must have the same value type as DTSTART (RFC 5545 3.3.10): a DATE for all-day events and a
 * floating local date-time for timed ones (DTSTART is floating). The stored value is "<date>T235900Z",
 * where only the date matters (the series ends on that day inclusive).
 */
const formatRRuleUntil = (until: string, allDay: boolean) => {
  const dateMatch = until.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!dateMatch) return until;
  const compact = `${dateMatch[1]}${dateMatch[2]}${dateMatch[3]}`;
  return allDay ? compact : `${compact}T235900`;
};

const buildRRuleValue = (json: EventRecurrenceJson, allDay: boolean) => {
  const parts = [`FREQ=${json.freq}`];
  if (json.interval && json.interval > 1) parts.push(`INTERVAL=${json.interval}`);
  if (json.byDay?.length) parts.push(`BYDAY=${json.byDay.join(',')}`);
  if (typeof json.bySetPos === 'number') parts.push(`BYSETPOS=${json.bySetPos}`);
  if (typeof json.byMonth === 'number') parts.push(`BYMONTH=${json.byMonth}`);
  if (typeof json.byMonthDay === 'number') parts.push(`BYMONTHDAY=${json.byMonthDay}`);
  if (json.until) parts.push(`UNTIL=${formatRRuleUntil(json.until, allDay)}`);
  else if (typeof json.count === 'number') parts.push(`COUNT=${json.count}`);
  return parts.join(';');
};

const notificationToTriggerMinutes = (notification: EventNotification, allDay: boolean) => {
  if (allDay) {
    if (!isAllDayNotification(notification)) return null;
    const [hour, minute] = (notification.atTime || '09:00').split(':').map(Number);
    return -Math.max(0, notification.daysBefore) * 1440 + ((hour || 0) * 60 + (minute || 0));
  }
  if (!isTimedNotification(notification)) return null;
  return notification.offsetMinutes;
};

const buildCustomEventLines = (event: CustomEvent, stamp: string) => {
  const lines: string[] = ['BEGIN:VEVENT'];
  // Events without a usable start time ("Saat belirtilmedi") are exported as all-day.
  const allDay = isAllDayEventValue(event.time, event.allDay) || !getEventStartTimeKey(event);
  const title = String(event.title || '').trim() || UNTITLED_EVENT_LABEL;
  const collectionId: CalendarCollectionId = isCalendarCollectionId(event.collectionId) ? event.collectionId : 'personal';
  lines.push(`UID:${event.id}@ahmet-takvim`);
  lines.push(`DTSTAMP:${stamp}`);
  lines.push(`SUMMARY:${escapeIcsText(title)}`);
  if (event.description?.trim()) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  lines.push(`CATEGORIES:${collectionId}`);
  lines.push(`X-AHMET-COLLECTION:${collectionId}`);

  let startTime = '';
  if (allDay) {
    const lastDay = event.endDate && event.endDate > event.date ? event.endDate : event.date;
    lines.push(`DTSTART;VALUE=DATE:${compactDate(event.date)}`);
    lines.push(`DTEND;VALUE=DATE:${compactDate(addCalendarDays(lastDay, 1))}`);
  } else {
    const range = getTimedRange(event);
    startTime = range.start || '09:00';
    lines.push(`DTSTART:${formatLocalDateTime(event.date, startTime)}`);
    const endDate = event.endDate && event.endDate > event.date ? event.endDate : event.date;
    if (range.end && (endDate > event.date || range.end > startTime)) {
      lines.push(`DTEND:${formatLocalDateTime(endDate, range.end)}`);
    } else {
      const end = addMinutesToLocal(event.date, startTime, 60);
      lines.push(`DTEND:${formatLocalDateTime(end.isoDate, end.time)}`);
    }
  }

  const json = event.recurrence?.json;
  if (json) {
    lines.push(`RRULE:${buildRRuleValue(json, allDay)}`);
    const exdates = event.recurrence?.exdates || [];
    if (exdates.length) {
      lines.push(allDay
        ? `EXDATE;VALUE=DATE:${exdates.map(compactDate).join(',')}`
        : `EXDATE:${exdates.map((isoDate) => formatLocalDateTime(isoDate, startTime)).join(',')}`);
    }
  }

  getEffectiveEventNotifications(event).forEach((notification) => {
    const minutes = notificationToTriggerMinutes(notification, allDay);
    if (minutes === null) return;
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeIcsText(title)}`, `TRIGGER:${formatIcsDuration(minutes)}`, 'END:VALARM');
  });

  lines.push('END:VEVENT');
  return lines;
};

const buildFixedEventLines = (event: FixedAnnualEvent, stamp: string) => {
  const month = String(event.month || '01').padStart(2, '0');
  const day = String(event.day || '01').padStart(2, '0');
  const start = `2000-${month}-${day}`;
  const lines = [
    'BEGIN:VEVENT',
    `UID:${event.id}@ahmet-takvim-fixed`,
    `DTSTAMP:${stamp}`,
    `SUMMARY:${escapeIcsText(String(event.title || ''))}`,
  ];
  if (event.description?.trim()) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  lines.push(
    `DTSTART;VALUE=DATE:${compactDate(start)}`,
    `DTEND;VALUE=DATE:${compactDate(addCalendarDays(start, 1))}`,
    'RRULE:FREQ=YEARLY',
    'X-AHMET-KIND:fixed',
    `X-AHMET-FIXED-TYPE:${event.type === 'birthday' || event.type === 'myBirthday' ? event.type : 'other'}`,
    'END:VEVENT'
  );
  return lines;
};

export const buildIcsCalendar = (customEvents: CustomEvent[], fixedEvents: FixedAnnualEvent[], now = new Date()) => {
  const stamp = formatUtcStamp(now);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${PRODID}`, 'CALSCALE:GREGORIAN'];
  customEvents.forEach((event) => {
    if (!event?.id || !/^\d{4}-\d{2}-\d{2}$/.test(event.date || '')) return;
    lines.push(...buildCustomEventLines(event, stamp));
  });
  fixedEvents.forEach((event) => {
    if (!event?.id) return;
    lines.push(...buildFixedEventLines(event, stamp));
  });
  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join(CRLF)}${CRLF}`;
};

// ---------- import ----------

type IcsProperty = { name: string; params: Record<string, string>; value: string };

export type ParsedIcsCustomEvent = Omit<CalendarEventRecord, 'id'>;
export type ParsedIcsFixedEvent = Omit<FixedAnnualEvent, 'id'>;

export type ParsedIcsCalendar = {
  customEvents: ParsedIcsCustomEvent[];
  fixedEvents: ParsedIcsFixedEvent[];
  /** VEVENTs that could not be read (no usable DTSTART). */
  invalidCount: number;
};

export const unescapeIcsText = (value: string) =>
  value.replace(/\\([\\;,nN])/g, (_, char: string) => (char === 'n' || char === 'N' ? '\n' : char));

const splitUnquoted = (value: string, separator: string) => {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  for (const char of value) {
    if (char === '"') quoted = !quoted;
    if (char === separator && !quoted) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
};

const parseIcsProperty = (line: string): IcsProperty | null => {
  let quoted = false;
  let colonIndex = -1;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') quoted = !quoted;
    if (char === ':' && !quoted) {
      colonIndex = index;
      break;
    }
  }
  if (colonIndex <= 0) return null;
  const head = line.slice(0, colonIndex);
  const value = line.slice(colonIndex + 1);
  const [rawName, ...rawParams] = splitUnquoted(head, ';');
  const params: Record<string, string> = {};
  rawParams.forEach((param) => {
    const equalsIndex = param.indexOf('=');
    if (equalsIndex <= 0) return;
    params[param.slice(0, equalsIndex).trim().toUpperCase()] = param.slice(equalsIndex + 1).replace(/^"|"$/g, '').trim();
  });
  return { name: rawName.trim().toUpperCase(), params, value };
};

type IcsDateValue = { isoDate: string; time?: string };

/** VALUE=DATE / 8 digits -> date; trailing Z -> UTC converted to local; TZID/floating -> wall clock. */
const parseIcsDateValue = (property: IcsProperty | undefined): IcsDateValue | null => {
  if (!property) return null;
  const raw = property.value.trim();
  const dateOnly = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly || property.params.VALUE === 'DATE') {
    const match = raw.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!match) return null;
    return { isoDate: `${match[1]}-${match[2]}-${match[3]}` };
  }
  const match = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, utc] = match;
  if (utc) {
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second || 0)));
    if (Number.isNaN(date.getTime())) return null;
    return { isoDate: formatCalendarIsoDate(date), time: `${pad2(date.getHours())}:${pad2(date.getMinutes())}` };
  }
  return { isoDate: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
};

const isRealIsoDate = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  return date.getFullYear() === year && date.getMonth() === (month || 1) - 1 && date.getDate() === day;
};

/** [-]P[nW][nD][T[nH][nM][nS]] -> signed minutes. */
export const parseIcsDurationMinutes = (value: string) => {
  const match = value.trim().toUpperCase().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!match) return null;
  const [, sign, weeks, days, hours, minutes, seconds] = match;
  const total = Number(weeks || 0) * 10080 + Number(days || 0) * 1440 + Number(hours || 0) * 60 + Number(minutes || 0) + Math.round(Number(seconds || 0) / 60);
  return sign === '-' ? -total : total;
};

const WEEKDAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

const parseRRule = (value: string, startIsoDate: string): EventRecurrenceJson | null => {
  const parts = new Map<string, string>();
  value.split(';').forEach((part) => {
    const equalsIndex = part.indexOf('=');
    if (equalsIndex <= 0) return;
    parts.set(part.slice(0, equalsIndex).trim().toUpperCase(), part.slice(equalsIndex + 1).trim().toUpperCase());
  });
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  const json: EventRecurrenceJson = { freq };
  const firstInt = (key: string) => {
    const raw = parts.get(key);
    if (!raw) return undefined;
    const number = Number.parseInt(raw.split(',')[0], 10);
    return Number.isFinite(number) ? number : undefined;
  };
  const interval = firstInt('INTERVAL');
  if (interval && interval > 1) json.interval = interval;
  const byDayRaw = parts.get('BYDAY');
  if (byDayRaw) {
    const values = byDayRaw.split(',').map((item) => item.trim()).filter(Boolean);
    const prefixed = values.length === 1 ? values[0].match(/^([+-]?\d{1,2})([A-Z]{2})$/) : null;
    // "2SU" / "-1FR": nth weekday of the month (MONTHLY, or YEARLY within BYMONTH) -> BYSETPOS.
    if ((freq === 'MONTHLY' || freq === 'YEARLY') && prefixed && WEEKDAY_CODES.includes(prefixed[2])) {
      json.byDay = [prefixed[2]];
      json.bySetPos = Number.parseInt(prefixed[1], 10);
    } else {
      const codes = values
        .map((item) => item.replace(/^[+-]?\d+/, ''))
        .filter((code) => WEEKDAY_CODES.includes(code));
      if (codes.length) json.byDay = Array.from(new Set(codes));
    }
  }
  const bySetPos = firstInt('BYSETPOS');
  if (typeof bySetPos === 'number' && bySetPos !== 0) json.bySetPos = bySetPos;
  const byMonth = firstInt('BYMONTH');
  if (typeof byMonth === 'number' && byMonth >= 1 && byMonth <= 12) json.byMonth = byMonth;
  const byMonthDay = firstInt('BYMONTHDAY');
  if (typeof byMonthDay === 'number' && byMonthDay !== 0 && Math.abs(byMonthDay) <= 31) json.byMonthDay = byMonthDay;
  const until = parts.get('UNTIL');
  // A UTC UNTIL (e.g. 20260103T220000Z) is converted to the local date first (here 2026-01-04).
  const untilValue = until ? parseIcsDateValue({ name: 'UNTIL', params: {}, value: until }) : null;
  const untilDate = untilValue?.isoDate.replaceAll('-', '') || until?.match(/^(\d{8})/)?.[1];
  if (untilDate) {
    json.until = `${untilDate}T235900Z`;
  } else {
    const count = firstInt('COUNT');
    if (typeof count === 'number' && count > 0) json.count = count;
  }
  // Same shape as the mobile import: a YEARLY weekday rule without BYMONTH stays in the start month.
  if (freq === 'YEARLY' && json.byDay?.length && typeof json.byMonth !== 'number' && typeof json.byMonthDay !== 'number') {
    const startMonth = Number(startIsoDate.slice(5, 7));
    if (startMonth >= 1 && startMonth <= 12) json.byMonth = startMonth;
  }
  return json;
};

const parseExdateValues = (property: IcsProperty) =>
  property.value.split(',').flatMap((item) => {
    const parsed = parseIcsDateValue({ ...property, value: item.trim() });
    if (parsed) return [parsed.isoDate];
    const match = item.trim().match(/^(\d{4})(\d{2})(\d{2})/);
    return match ? [`${match[1]}-${match[2]}-${match[3]}`] : [];
  });

const clampMinuteOfDay = (minutes: number) => Math.min(1439, Math.max(0, Math.round(minutes)));

const triggerToNotification = (minutes: number, allDay: boolean): EventNotification => {
  if (!allDay) return { type: 'notification', offsetMinutes: minutes };
  const daysBefore = Math.max(0, Math.ceil(-minutes / 1440));
  const minuteOfDay = clampMinuteOfDay(minutes + daysBefore * 1440);
  return { type: 'notification', daysBefore, atTime: `${pad2(Math.floor(minuteOfDay / 60))}:${pad2(minuteOfDay % 60)}` };
};

type RawVEvent = { props: IcsProperty[]; alarms: IcsProperty[][] };

const getProp = (event: RawVEvent, name: string) => event.props.find((property) => property.name === name);

const resolveCollectionId = (event: RawVEvent): CalendarCollectionId => {
  const explicit = getProp(event, 'X-AHMET-COLLECTION')?.value.trim().toLowerCase();
  if (isCalendarCollectionId(explicit)) return explicit;
  const categories = event.props
    .filter((property) => property.name === 'CATEGORIES')
    .flatMap((property) => splitUnquoted(property.value, ',').map((item) => unescapeIcsText(item).trim().toLowerCase()));
  const match = categories.find((category) => isCalendarCollectionId(category));
  return isCalendarCollectionId(match) ? match : 'personal';
};

const convertVEvent = (event: RawVEvent): { custom?: ParsedIcsCustomEvent; fixed?: ParsedIcsFixedEvent } | null => {
  const start = parseIcsDateValue(getProp(event, 'DTSTART'));
  if (!start) return null;
  const summary = unescapeIcsText(getProp(event, 'SUMMARY')?.value || '').trim();
  const descriptionRaw = getProp(event, 'DESCRIPTION')?.value;
  const description = descriptionRaw ? unescapeIcsText(descriptionRaw).trim() : '';

  if (getProp(event, 'X-AHMET-KIND')?.value.trim().toLowerCase() === 'fixed') {
    const typeRaw = getProp(event, 'X-AHMET-FIXED-TYPE')?.value.trim();
    const type: FixedAnnualEvent['type'] = typeRaw === 'birthday' || typeRaw === 'myBirthday' ? typeRaw : 'other';
    // Month/day only; Feb 29 is valid for a fixed date (validated against a leap year).
    if (!isRealIsoDate(`2000-${start.isoDate.slice(5, 10)}`)) return null;
    return {
      fixed: {
        title: summary,
        description: description || undefined,
        month: start.isoDate.slice(5, 7),
        day: start.isoDate.slice(8, 10),
        type,
      },
    };
  }
  if (!isRealIsoDate(start.isoDate)) return null;

  const allDay = !start.time;
  const custom: ParsedIcsCustomEvent = {
    date: start.isoDate,
    title: summary || UNTITLED_EVENT_LABEL,
    description: description || undefined,
    allDay,
    // All-day events store no time (canonical shape shared with the mobile app).
    time: allDay ? undefined : start.time,
    collectionId: resolveCollectionId(event),
    isImportant: false,
  };

  const endProperty = getProp(event, 'DTEND');
  const end = parseIcsDateValue(endProperty);
  const durationMinutes = parseIcsDurationMinutes(getProp(event, 'DURATION')?.value || '');
  if (allDay) {
    let lastDay: string | null = null;
    if (end && isRealIsoDate(end.isoDate)) lastDay = addCalendarDays(end.isoDate, -1);
    else if (durationMinutes && durationMinutes > 1440) lastDay = addCalendarDays(start.isoDate, Math.ceil(durationMinutes / 1440) - 1);
    if (lastDay && lastDay > start.isoDate) custom.endDate = lastDay;
  } else if (start.time) {
    let endTime: string | undefined;
    if (end?.time && end.isoDate === start.isoDate && end.time > start.time) endTime = end.time;
    else if (!end && durationMinutes && durationMinutes > 0) {
      const [hour, minute] = start.time.split(':').map(Number);
      const total = (hour || 0) * 60 + (minute || 0) + durationMinutes;
      if (total < 1440) endTime = `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
    }
    if (endTime) {
      custom.time = `${start.time}-${endTime}`;
      custom.endTime = endTime;
    }
  }

  const rruleProperty = getProp(event, 'RRULE');
  const json = rruleProperty ? parseRRule(rruleProperty.value, start.isoDate) : null;
  if (json) {
    const exdates = event.props
      .filter((property) => property.name === 'EXDATE')
      .flatMap(parseExdateValues)
      .filter(isRealIsoDate);
    custom.recurrence = buildRecurrenceSummaryFromJson(start.isoDate, json, exdates);
    // DTEND of a recurring VEVENT is the length of every occurrence, not the series end.
    if (custom.endDate && custom.endDate > custom.date) custom.endDateIsSpan = true;
  }

  const notifications: EventNotification[] = [];
  event.alarms.forEach((alarm) => {
    const trigger = alarm.find((property) => property.name === 'TRIGGER');
    if (!trigger) return;
    if ((trigger.params.VALUE || '').toUpperCase() === 'DATE-TIME') return;
    if ((trigger.params.RELATED || '').toUpperCase() === 'END') return;
    const minutes = parseIcsDurationMinutes(trigger.value);
    if (minutes === null) return;
    notifications.push(triggerToNotification(minutes, allDay));
  });
  custom.notifications = notifications;
  return { custom };
};

export const parseIcsCalendar = (text: string): ParsedIcsCalendar => {
  const unfolded = text.replace(/^﻿/, '').replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n|\r/);
  const stack: string[] = [];
  const events: RawVEvent[] = [];
  let currentEvent: RawVEvent | null = null;
  let currentAlarm: IcsProperty[] | null = null;

  lines.forEach((line) => {
    if (!line.trim()) return;
    const property = parseIcsProperty(line);
    if (!property) return;
    if (property.name === 'BEGIN') {
      const component = property.value.trim().toUpperCase();
      stack.push(component);
      if (component === 'VEVENT' && stack.length === 2 && stack[0] === 'VCALENDAR') currentEvent = { props: [], alarms: [] };
      else if (component === 'VEVENT' && stack.length === 1) currentEvent = { props: [], alarms: [] };
      else if (component === 'VALARM' && currentEvent && stack[stack.length - 2] === 'VEVENT') currentAlarm = [];
      return;
    }
    if (property.name === 'END') {
      const component = stack.pop();
      if (component === 'VALARM' && currentEvent && currentAlarm) {
        currentEvent.alarms.push(currentAlarm);
        currentAlarm = null;
      } else if (component === 'VEVENT' && currentEvent) {
        events.push(currentEvent);
        currentEvent = null;
      }
      return;
    }
    const top = stack[stack.length - 1];
    if (top === 'VALARM' && currentAlarm) currentAlarm.push(property);
    else if (top === 'VEVENT' && currentEvent) currentEvent.props.push(property);
  });

  const result: ParsedIcsCalendar = { customEvents: [], fixedEvents: [], invalidCount: 0 };
  events.forEach((event) => {
    const converted = convertVEvent(event);
    if (!converted) {
      result.invalidCount += 1;
      return;
    }
    if (converted.custom) result.customEvents.push(converted.custom);
    if (converted.fixed) result.fixedEvents.push(converted.fixed);
  });
  return result;
};

// ---------- duplicate detection ----------

const normalizeTitleKey = (title: string) => title.trim().toLocaleLowerCase('tr-TR');

export const getCustomEventDuplicateKey = (event: Pick<CustomEvent, 'title' | 'date' | 'time' | 'allDay'>) =>
  `${normalizeTitleKey(String(event.title || ''))}|${event.date}|${getEventStartTimeKey(event as CustomEvent)}`;

export const getFixedEventDuplicateKey = (event: Pick<FixedAnnualEvent, 'title' | 'month' | 'day'>) =>
  `${normalizeTitleKey(String(event.title || ''))}|${String(event.month).padStart(2, '0')}|${String(event.day).padStart(2, '0')}`;

export type IcsImportPlan = {
  customEvents: CustomEvent[];
  fixedEvents: FixedAnnualEvent[];
  duplicateCount: number;
  fixedDuplicateCount: number;
  skippedCount: number;
};

/**
 * Builds the rows to write: new ids, duplicates (same trimmed case-insensitive title + date + start time,
 * '' for all-day) removed against the existing lists AND within the file. Only one 'myBirthday' is kept;
 * extra ones become 'birthday' (or are skipped when they have no title).
 */
export const planIcsImport = (
  parsed: ParsedIcsCalendar,
  existingCustom: CustomEvent[],
  existingFixed: FixedAnnualEvent[],
  now = Date.now()
): IcsImportPlan => {
  const customKeys = new Set(existingCustom.map(getCustomEventDuplicateKey));
  const fixedKeys = new Set(existingFixed.map(getFixedEventDuplicateKey));
  let hasMyBirthday = existingFixed.some((event) => event.type === 'myBirthday');
  const plan: IcsImportPlan = { customEvents: [], fixedEvents: [], duplicateCount: 0, fixedDuplicateCount: 0, skippedCount: parsed.invalidCount };

  parsed.customEvents.forEach((event, index) => {
    const key = getCustomEventDuplicateKey(event);
    if (customKeys.has(key)) {
      plan.duplicateCount += 1;
      return;
    }
    customKeys.add(key);
    plan.customEvents.push({ ...event, id: `event-${now}-${index}` });
  });

  parsed.fixedEvents.forEach((event, index) => {
    let type = event.type || 'other';
    if (type === 'myBirthday' && hasMyBirthday) {
      if (!event.title.trim()) {
        plan.skippedCount += 1;
        return;
      }
      type = 'birthday';
    }
    if (type !== 'myBirthday' && !event.title.trim()) {
      plan.skippedCount += 1;
      return;
    }
    const key = getFixedEventDuplicateKey(event);
    if (fixedKeys.has(key)) {
      plan.fixedDuplicateCount += 1;
      return;
    }
    fixedKeys.add(key);
    if (type === 'myBirthday') hasMyBirthday = true;
    plan.fixedEvents.push({ ...event, type, id: `fixed-${now}-${index}` });
  });

  return plan;
};
