/** All dates the user sees are in India time (IST, UTC+5:30, no daylight saving). */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Today's date in India as YYYY-MM-DD. */
export function todayIST(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** True for a real calendar date in YYYY-MM-DD form (rejects 2027-02-30). */
export function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** YYYY-MM-DD (exact day) or YYYY-MM (month only). */
export function isWeddingDate(s: string): boolean {
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return true;
  return isRealDate(s);
}

/** Whole days from today (IST) to an exact date. Negative once it has passed. Null for month-only dates. */
export function daysUntil(date: string | null, now = Date.now()): number | null {
  if (!date || !isRealDate(date)) return null;
  const a = Date.parse(`${todayIST(now)}T00:00:00Z`);
  const b = Date.parse(`${date}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** A wedding date may not be in the past (a month-only date may be this month). */
export function isPastWeddingDate(date: string, now = Date.now()): boolean {
  const today = todayIST(now);
  if (date.length === 7) return date < today.slice(0, 7);
  return date < today;
}
