import { describe, it, expect } from "vitest";
import { getNextIslamicEvent, getRamadanRange } from "../islamicEvents";

describe("Islamic occasions", () => {
  it("resolves the next event in the bundled calendar", () => {
    const next = getNextIslamicEvent(new Date("2026-11-25T12:00:00Z"));
    expect(next?.event.key).toBe("ramadan");
    expect(next?.event.date).toBe("2027-02-08");
  });

  it("has an Eid after the late-2030 Ramadan so the range still resolves", () => {
    const range = getRamadanRange(undefined, new Date("2031-01-10T12:00:00Z"));
    expect(range?.startISO).toBe("2030-12-26");
    expect(range?.endISO).toBe("2031-01-24");
  });

  it("uses the prayer location's timezone for the Ramadan day", () => {
    const d = new Date("2030-12-25T22:00:00Z");
    expect(getRamadanRange("Asia/Riyadh", d)?.startISO).toBe("2030-12-26");
    expect(getRamadanRange("Etc/UTC", d)).toBeNull();
  });
});
