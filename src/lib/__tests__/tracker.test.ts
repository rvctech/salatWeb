import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  currentStreak,
  dayStrInZone,
  loadWeek,
  shiftDayKey,
  togglePrayer,
  isComplete,
  loadDay,
  saveDay,
} from "../tracker";

function makeLocalStorage() {
  const store: Record<string, string> = {};
  return {
    getItem: vi.fn((k: string) => store[k] ?? null),
    setItem: vi.fn((k: string, v: string) => {
      store[k] = v;
    }),
    removeItem: vi.fn((k: string) => {
      delete store[k];
    }),
    clear: vi.fn(() => {
      for (const k of Object.keys(store)) delete store[k];
    }),
    get length() {
      return Object.keys(store).length;
    },
    key: vi.fn((i: number) => Object.keys(store)[i] ?? null),
  };
}

describe("tracker day keys", () => {
  it("uses the prayer location's timezone when provided", () => {
    const d = new Date("2031-01-01T22:30:00Z");
    expect(dayStrInZone("Asia/Riyadh", d)).toBe("2031-01-02");
    expect(dayStrInZone("Pacific/Auckland", d)).toBe("2031-01-02");
  });

  it("shifts keys across month/year and DST boundaries without ambiguity", () => {
    expect(shiftDayKey("2031-01-01", -1)).toBe("2030-12-31");
    expect(shiftDayKey("2031-12-31", 1)).toBe("2032-01-01");
    expect(shiftDayKey("2031-03-08", 1)).toBe("2031-03-09");
  });
});

describe("tracker persistence", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", makeLocalStorage());
  });

  it("toggles a single prayer once", () => {
    const first = togglePrayer("2031-01-02", "Fajr");
    expect(first.Fajr).toBe(true);
    expect(togglePrayer("2031-01-02", "Fajr").Fajr).toBe(false);
  });

  it("week strip ends at the requested day key", () => {
    const week = loadWeek("2031-01-02");
    expect(week).toHaveLength(7);
    expect(week[6].key).toBe("2031-01-02");
    expect(week[6].isToday).toBe(true);
    expect(week[0].key).toBe("2030-12-27");
  });

  it("counts a streak from yesterday while today is still incomplete", () => {
    const all = {
      Fajr: true,
      Dhuhr: true,
      Asr: true,
      Maghrib: true,
      Isha: true,
    };
    saveDay("2030-12-30", all);
    saveDay("2030-12-31", all);
    saveDay("2031-01-01", all);
    expect(isComplete(loadDay("2031-01-02"))).toBe(false);
    expect(currentStreak("2031-01-02")).toBe(3);
  });
});
