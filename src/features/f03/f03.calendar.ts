import { storeToday } from './f03.presentation';
import type { SalesPeriod } from './f03.validation';

export type SalesShortcut = 'last7' | 'last30' | 'lastMonth';

// Operate on calendar dates in UTC, after resolving the Store's date. Browser
// timezone and daylight-saving offsets must not change the inclusive range.
export function salesPeriod(shortcut: SalesShortcut = 'last30', now = new Date()): SalesPeriod {
  const today = storeToday(now);
  const start = new Date(today + 'T00:00:00Z');
  const end = new Date(start);
  if (shortcut === 'lastMonth') {
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - 1);
    end.setUTCDate(0);
  } else start.setUTCDate(start.getUTCDate() - (shortcut === 'last7' ? 6 : 29));
  return { rangeStart: start.toISOString().slice(0, 10), rangeEnd: end.toISOString().slice(0, 10), asOfDate: today };
}

export function currentAnalysisDate(dates: SalesPeriod, now = new Date()): SalesPeriod {
  return { ...dates, asOfDate: storeToday(now) };
}

export function nextStoreMidnight(now = new Date()): number {
  // Asia/Ho_Chi_Minh is UTC+07 with no daylight-saving transitions.
  const next = new Date(storeToday(now) + 'T17:00:00Z');
  return Math.max(1, next.getTime() - now.getTime());
}
