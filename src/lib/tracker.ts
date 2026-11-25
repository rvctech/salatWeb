// Prayer tracker — daily check-offs persisted in localStorage.
// No account, no network: one key per local day.

import { getZonedParts } from "./time";

export const TRACKED_PRAYERS = [
  "Fajr",
  "Dhuhr",
  "Asr",
  "Maghrib",
  "Isha",
] as const;

export type TrackedPrayer = (typeof TRACKED_PRAYERS)[number];

export type DayRecord = Record<TrackedPrayer, boolean>;

const PREFIX = "salat.track.";

export function dayStr(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Day key in the prayer location's timezone (device-local when no tz). */
export function dayStrInZone(tz: string | undefined, now = new Date()): string {
  if (!tz) return dayStr(now);
  const p = getZonedParts(tz, now);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Shift a YYYY-MM-DD key without any local-DST ambiguity. */
export function shiftDayKey(key: string, delta: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

const EMPTY: DayRecord = {
  Fajr: false,
  Dhuhr: false,
  Asr: false,
  Maghrib: false,
  Isha: false,
};

export function loadDay(key = dayStr()): DayRecord {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<DayRecord>;
    return { ...EMPTY, ...parsed };
  } catch {
    return { ...EMPTY };
  }
}

export function saveDay(key: string, record: DayRecord): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(record));
  } catch {
    /* ignore */
  }
}

export function togglePrayer(key: string, prayer: TrackedPrayer): DayRecord {
  const current = loadDay(key);
  const next = { ...current, [prayer]: !current[prayer] };
  saveDay(key, next);
  return next;
}

export function dayCount(record: DayRecord): number {
  return TRACKED_PRAYERS.filter((p) => record[p]).length;
}

export function isComplete(record: DayRecord): boolean {
  return TRACKED_PRAYERS.every((p) => record[p]);
}

export interface WeekDay {
  key: string;
  label: string;
  done: number;
  complete: boolean;
  isToday: boolean;
}

/** Last 7 days ending at `todayKey`, for the week strip. */
export function loadWeek(todayKey = dayStr()): WeekDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const key = shiftDayKey(todayKey, i - 6);
    const record = loadDay(key);
    const d = new Date(`${key}T12:00:00Z`);
    return {
      key,
      label: d.toLocaleDateString(undefined, {
        weekday: "narrow",
        timeZone: "UTC",
      }),
      done: dayCount(record),
      complete: isComplete(record),
      isToday: i === 6,
    };
  });
}

/** Consecutive complete days. If today isn't complete yet, count from yesterday. */
export function currentStreak(todayKey = dayStr()): number {
  let streak = 0;
  let key = isComplete(loadDay(todayKey))
    ? todayKey
    : shiftDayKey(todayKey, -1);
  for (;;) {
    if (!isComplete(loadDay(key))) break;
    streak++;
    key = shiftDayKey(key, -1);
    if (streak > 3650) break; // sanity cap
  }
  return streak;
}
