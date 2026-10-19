import { CUSTOM_EVENTS_KEY, FIXED_ANNUAL_EVENTS_KEY, loadJson, saveJson } from '../../app/shared';
import type { CustomEvent, FixedAnnualEvent } from '../../app/shared';
import { transactManagedJsonValue } from '../../cloudSync';
import { firebaseEnabled } from '../../firebase';
import { normalizeCustomEventForWeb } from '../TakvimPageModel';
import { TAKVIM_EXTERNAL_CHANGE_EVENT } from './events';

export { TAKVIM_EXTERNAL_CHANGE_EVENT };

const notifyExternalChange = () => {
  try {
    window.dispatchEvent(new Event(TAKVIM_EXTERNAL_CHANGE_EVENT));
  } catch {
    // ignore
  }
};

const readArray = <T,>(key: string): T[] => {
  const value = loadJson<unknown>(key, []);
  return Array.isArray(value) ? (value as T[]) : [];
};

/**
 * Page-independent write of the custom events list: Firestore transaction when signed in (same path
 * as the page), otherwise localStorage. Always mirrors the result into localStorage.
 */
export const persistCustomEventsStandalone = async (
  uid: string | null | undefined,
  updater: (events: CustomEvent[]) => CustomEvent[]
) => {
  let nextEvents: CustomEvent[];
  if (uid && firebaseEnabled) {
    nextEvents = await transactManagedJsonValue<CustomEvent[]>(
      uid,
      '@TakvimScreen:customEvents',
      readArray<CustomEvent>(CUSTOM_EVENTS_KEY),
      // Canonical shape in the cloud as well (identical to the mobile normalizer).
      (current) => updater((Array.isArray(current) ? current : []).map(normalizeCustomEventForWeb)).map(normalizeCustomEventForWeb)
    );
  } else {
    nextEvents = updater(readArray<CustomEvent>(CUSTOM_EVENTS_KEY));
  }
  saveJson(CUSTOM_EVENTS_KEY, nextEvents.map(normalizeCustomEventForWeb));
  notifyExternalChange();
  return nextEvents;
};

export const persistFixedAnnualEventsStandalone = async (
  uid: string | null | undefined,
  updater: (events: FixedAnnualEvent[]) => FixedAnnualEvent[]
) => {
  let nextEvents: FixedAnnualEvent[];
  if (uid && firebaseEnabled) {
    nextEvents = await transactManagedJsonValue<FixedAnnualEvent[]>(
      uid,
      '@TakvimScreen:fixedAnnualEvents',
      readArray<FixedAnnualEvent>(FIXED_ANNUAL_EVENTS_KEY),
      (current) => updater(Array.isArray(current) ? current : [])
    );
  } else {
    nextEvents = updater(readArray<FixedAnnualEvent>(FIXED_ANNUAL_EVENTS_KEY));
  }
  saveJson(FIXED_ANNUAL_EVENTS_KEY, nextEvents);
  notifyExternalChange();
  return nextEvents;
};
