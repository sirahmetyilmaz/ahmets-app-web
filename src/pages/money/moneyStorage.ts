import { loadJson } from '../../app/shared';
import { normalizeDebtPlanner, type DebtCard, type DebtPlannerState } from '../finance/financeMath';
import { MONEY_DEBT_PLANNER_KEY, MONEY_KEY, methodCardId, normalizeMoney, type MoneyState, type PayMethod } from './moneyCore';

export { MONEY_KEY, MONEY_DEBT_PLANNER_KEY as DEBT_PLANNER_KEY };

/** Something is stored under `key` but it is not a readable JSON object: never overwrite it automatically. */
export function isStoredObjectUnreadable(key: string): boolean {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return true;
  }
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
  } catch {
    return true;
  }
}

export const loadMoney = (): MoneyState => normalizeMoney(loadJson<unknown>(MONEY_KEY, {}));
export const loadPlanner = (): DebtPlannerState => normalizeDebtPlanner(loadJson<unknown>(MONEY_DEBT_PLANNER_KEY, {}));

export function methodLabel(method: PayMethod, cards: DebtCard[]): string {
  if (method === 'bank') return 'Banka';
  const cardId = methodCardId(method);
  if (cardId) {
    const card = cards.find((item) => item.id === cardId);
    return card ? `Kart · ${card.name}` : 'Kart (silinmiş)';
  }
  return 'Nakit';
}
