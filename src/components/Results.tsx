import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ensureAudio, playAdhan, playPing, stopAdhan, unlockAdhan, vibrateNow, vibratePrayer } from "../lib/notify";
import type { AlertSound } from "../lib/api";

const MonthPanel = lazy(() => import("./MonthPanel"));
// Qibla dial is heavy (72 ticks + needle + compass) and static per location —
// memoize so the 1s countdown tick doesn't re-render it 60x/minute.
const MemoQibla = memo(lazy(() => import("./Qibla")));
import {
  PRAYER_ORDER,
  SALAH_ORDER,
  getStatus,
  countdown,
  parseHM,
  formatHM,
  zonedNowMs,
  zonedPrayerMs,
  qiblaBearing,
  loadCacheTime,
  formatCacheAge,
  loadAlertsEnabled,
  saveAlertsEnabled,
} from "../lib/api";
import { useNow } from "../hooks/useNow";
import LocationBar from "./LocationBar";
import NextPrayer from "./NextPrayer";
import IslamicCountdown from "./IslamicCountdown";
import FastingCard from "./FastingCard";
import { getRamadanRange } from "../lib/islamicEvents";
import PrayerCard, { type CardStatus } from "./PrayerCard";
import type { LocationInfo, PrayerData } from "../lib/types";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface Props {
  data: PrayerData;
  tomorrow?: PrayerData | null;
  location: LocationInfo;
  h12: boolean;
  school: number;
  alertSound: AlertSound;
  reminderMinutes: number;
  hijriOffset: number;
  offline?: boolean;
  refreshing?: boolean;
  onAlertError?: (msg: string) => void;
}

export default function Results({
  data,
  tomorrow,
  location,
  h12,
  school,
  alertSound,
  reminderMinutes,
  hijriOffset,
  offline,
  refreshing,
  onAlertError,
}: Props) {
  const [tab, setTab] = useState<0 | 1>(0);
  const [monthOpen, setMonthOpen] = useState(false);
  const nextRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  const didAutoScroll = useRef(false);
  // Sound/vibration alerts are independent of OS notification permission —
  // the old code silently disabled them whenever notifications were denied.
  const [alertsOn, setAlertsOn] = useState(loadAlertsEnabled);
  const [notificationsBlocked, setNotificationsBlocked] = useState(
    () =>
      typeof Notification !== "undefined" &&
      Notification.permission === "denied",
  );
  const firedRef = useRef(new Set<string>());
  const lastVisibleRef = useRef(0);

  const now = useNow(1000);
  const tz = data.timezone;
  const nowMs = zonedNowMs(tz, now);
  const { next: nextSalah, prev: prevSalah } = getStatus(
    SALAH_ORDER,
    data.timings,
    tz,
    nowMs,
  );
  const { next: nextEvent } = getStatus(PRAYER_ORDER, data.timings, tz, nowMs);
  const remaining = countdown(nextSalah.ms - nowMs);
  const span = Math.max(1, nextSalah.ms - prevSalah.ms);
  const progress = clamp((nowMs - prevSalah.ms) / span, 0, 1);
  const nextFormatted = formatHM(nextSalah.h, nextSalah.m, h12);
  const bearing = qiblaBearing(location.lat, location.lon);

  const isTomorrow = nextSalah.dayOffset > 0;

  // Cache age only changes per minute — don't hit localStorage 60x/minute
  // on the 1s tick. Bucket by minute so this memoizes between ticks.
  const minuteBucket = Math.floor(now / 60000);
  const cacheAge = useMemo(
    () => formatCacheAge(loadCacheTime(), minuteBucket * 60000),
    [minuteBucket],
  );
  const memoizedBearing = useMemo(
    () => bearing,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [location.lat, location.lon],
  );
  // Ramadan-only: Suhoor/Iftar card. Cheap date check, runs per render
  // so a midnight rollover into Ramadan shows up without reload.
  const ramadanRange = getRamadanRange(tz);

  // Live tab title countdown.
  useEffect(() => {
    const pad = (n: number) => String(n).padStart(2, "0");
    document.title = `${pad(remaining.h)}:${pad(remaining.m)}:${pad(remaining.s)} until ${nextSalah.name} · Salat Times`;
    return () => {
      document.title = "Salat Times — Prayer Times, Hijri Date & Qibla";
    };
  }, [remaining.h, remaining.m, remaining.s, nextSalah.name]);

  // Gently bring the NEXT card into view on first paint — but only if it's
  // actually off-screen (block: nearest never yanks visible content).
  useEffect(() => {
    if (didAutoScroll.current) return;
    didAutoScroll.current = true;
    const t = setTimeout(() => {
      nextRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 450);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    saveAlertsEnabled(alertsOn);
  }, [alertsOn]);

  // Sticky mini-countdown appears once the hero scrolls out of view.
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => setHeroVisible(entry.isIntersecting),
      { threshold: 0.12 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Saved alerts survive reload, but iOS still needs one gesture to unlock
  // audio. Prime the element on the user's first tap/key after page load.
  useEffect(() => {
    if (!alertsOn || alertSound !== "adhan") return;
    const unlock = () => {
      unlockAdhan();
      document.removeEventListener("pointerdown", unlock, true);
      document.removeEventListener("keydown", unlock, true);
    };
    document.addEventListener("pointerdown", unlock, true);
    document.addEventListener("keydown", unlock, true);
    return () => {
      document.removeEventListener("pointerdown", unlock, true);
      document.removeEventListener("keydown", unlock, true);
    };
  }, [alertsOn, alertSound]);

  // One alert per prayer, even if the timer and the visibility catch-up
  // both fire (or a stale effect schedules the same time twice).
  const fireAlert = useCallback(
    (
      salah: { ms: number; key: string; name: string },
      formatted: string,
      kind: "alert" | "reminder" = "alert",
    ) => {
      const id = `${salah.ms}:${kind}`;
      if (firedRef.current.has(id)) return;
      firedRef.current.add(id);
      const isReminder = kind === "reminder";
      void (async () => {
        // A reminder is always a gentle ping — the full Adhan is reserved for
        // the actual prayer time.
        const ok = isReminder
          ? await playPing(0.12)
          : alertSound === "adhan"
            ? await playAdhan()
            : await playPing();
        if (isReminder) vibrateNow(80);
        else vibratePrayer();
        if (!ok) {
          onAlertError?.(
            isReminder
              ? `${salah.name} reminder — sound couldn't play. Check volume and silent mode.`
              : `${salah.name} is now — sound couldn't play. Check volume and silent mode.`,
          );
        }
      })();
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        const title = isReminder
          ? `${salah.name} in ${reminderMinutes} minutes`
          : `Time for ${salah.name}`;
        const opts: NotificationOptions = {
          body: isReminder
            ? `${salah.name} at ${formatted} · ${reminderMinutes} min to go`
            : `${salah.name} is now · ${formatted}`,
          tag: `salat-${isReminder ? "reminder" : "alert"}-${salah.key}`,
        };
        // Mobile Safari has no Notification constructor — go via the SW registration.
        void navigator.serviceWorker?.ready
          .then((reg) => reg.showNotification(title, opts))
          .catch(() => {
            try {
              new Notification(title, opts);
            } catch {
              /* no notification surface available */
            }
          });
      }
    },
    [alertSound, onAlertError, reminderMinutes],
  );

  // Prayer alert at exact time: sound + vibration, OS notification if allowed.
  // Page must stay open (in-tab timer, no push). Re-arms per prayer.
  useEffect(() => {
    if (!alertsOn) return;
    const ms = Math.max(0, nextSalah.ms - zonedNowMs(tz, Date.now()));
    if (!Number.isFinite(ms) || ms > 2147483647) return;
    const t = setTimeout(() => fireAlert(nextSalah, nextFormatted), ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertsOn, fireAlert, nextSalah.ms, nextSalah.key, nextSalah.name, nextFormatted, tz]);

  // Optional pre-prayer reminder (ping only). If the page is opened after the
  // reminder moment but before the prayer, fire it right away.
  useEffect(() => {
    if (!alertsOn || reminderMinutes <= 0) return;
    const target = nextSalah.ms - reminderMinutes * 60000;
    const ms = Math.max(0, target - zonedNowMs(tz, Date.now()));
    if (!Number.isFinite(ms) || ms > 2147483647) return;
    const t = setTimeout(
      () => fireAlert(nextSalah, nextFormatted, "reminder"),
      ms,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertsOn, reminderMinutes, fireAlert, nextSalah.ms, nextSalah.key, nextSalah.name, nextFormatted, tz]);

  // Background tabs throttle timers, so a prayer time can pass unnoticed.
  // On returning to the page, fire any alert crossed while hidden.
  useEffect(() => {
    if (!alertsOn) return;
    const checkMissed = () => {
      const epoch = Date.now();
      const from = lastVisibleRef.current || epoch;
      lastVisibleRef.current = epoch;
      if (document.visibilityState !== "visible") return;
      const fromMs = zonedNowMs(tz, from);
      const toMs = zonedNowMs(tz, epoch);
      for (const off of [-1, 0]) {
        for (const p of SALAH_ORDER) {
          const { h, m } = parseHM(data.timings[p.key] ?? "00:00");
          const ms = zonedPrayerMs(tz, h, m, off);
          const formatted = formatHM(h, m, h12);
          if (ms > fromMs && ms <= toMs) {
            fireAlert({ ...p, ms }, formatted);
          }
          const remindAt = ms - reminderMinutes * 60000;
          if (
            reminderMinutes > 0 &&
            remindAt > fromMs &&
            remindAt <= toMs
          ) {
            fireAlert({ ...p, ms }, formatted, "reminder");
          }
        }
      }
    };
    document.addEventListener("visibilitychange", checkMissed);
    return () => document.removeEventListener("visibilitychange", checkMissed);
  }, [alertsOn, reminderMinutes, data.timings, tz, h12, fireAlert]);

  async function enableAlerts() {
    // Keep everything inside the click gesture: iOS Safari only unlocks
    // audio (and vibration) when first triggered by a real user action.
    ensureAudio();
    if (alertSound === "adhan") unlockAdhan();
    const ok =
      alertSound === "adhan" ? await playAdhan() : await playPing(0.12);
    vibratePrayer();
    if (!ok) {
      onAlertError?.("Couldn't play the preview — check volume and silent mode.");
    }
    // Notification permission is optional; don't let a denial (or an
    // unsupported browser) block sound + vibration alerts.
    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      try {
        setNotificationsBlocked(
          (await Notification.requestPermission()) === "denied",
        );
      } catch {
        setNotificationsBlocked(true);
      }
    }
    setAlertsOn(true);
  }

  function disableAlerts() {
    stopAdhan();
    setAlertsOn(false);
  }

  return (
    <div className="space-y-5" aria-busy={refreshing || undefined}>
      {offline && (
        <p
          role="status"
          className="rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-center text-[13px] font-medium text-cream"
        >
          Offline — showing cached times · Updated {cacheAge}
        </p>
      )}
      {/* Hero first on mobile — countdown is the reason the app was opened. */}
      <div ref={heroRef} className="scroll-mt-32">
        <NextPrayer
          key={`${nextSalah.key}-${isTomorrow ? "tmr" : "today"}`}
          next={nextSalah}
          prevName={prevSalah.name}
          formattedTime={nextFormatted}
          remaining={remaining}
          progress={progress}
          isTomorrow={isTomorrow}
          style={{ animationDelay: "20ms" }}
        />
      </div>

      {!heroVisible && (
        <div
          className="animate-fadeIn fixed inset-x-0 z-20"
          style={{ top: "calc(env(safe-area-inset-top) + 65px)" }}
        >
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <button
              onClick={() => heroRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
              aria-label={`${nextSalah.name} in ${remaining.h} hours ${remaining.m} minutes — back to countdown`}
              className="surface-strong relative flex min-h-[44px] w-full items-center justify-between gap-3 overflow-hidden rounded-full border px-4 py-2 text-left shadow-xl backdrop-blur-xl"
            >
              <span className="min-w-0 truncate text-sm font-semibold text-cream">
                {nextSalah.name} <span className="tnum font-normal text-cream/60">· {nextFormatted}</span>
              </span>
              <span className="tnum shrink-0 font-display text-base font-bold text-gold">
                {String(remaining.h).padStart(2, "0")}:{String(remaining.m).padStart(2, "0")}:{String(remaining.s).padStart(2, "0")}
              </span>
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-gold/50" style={{ transform: `scaleX(${progress})`, transformOrigin: "left" }} />
            </button>
          </div>
        </div>
      )}

      {ramadanRange && (
        <FastingCard
          fajr={data.timings.Fajr}
          maghrib={data.timings.Maghrib}
          range={ramadanRange}
          h12={h12}
          tz={tz}
        />
      )}

      <div className="animate-fadeUp space-y-1.5" style={{ animationDelay: "150ms" }}>
        <button
          onClick={() => (alertsOn ? disableAlerts() : void enableAlerts())}
          aria-pressed={alertsOn}
          className={`w-full rounded-2xl border px-4 py-2.5 text-[13px] font-semibold transition active:scale-[0.99] ${
            alertsOn
              ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/20"
              : "border-gold/30 bg-gold/10 text-gold hover:bg-gold/20"
          }`}
        >
          {alertsOn
            ? `Prayer alerts on (${alertSound === "adhan" ? "Adhan" : "ping"}${reminderMinutes ? ` + ${reminderMinutes}m reminder` : ""}) · Turn off`
            : `Enable prayer alerts — ${alertSound === "adhan" ? "Adhan" : "ping"} at ${nextSalah.name} time`}
        </button>
        <p className="px-1 text-center text-[11px] text-cream/50">
          {notificationsBlocked
            ? "Notifications are blocked — sound + vibration still fire while this page is open."
            : "Keep this tab open — alerts play from the page. Vibration needs a supported device."}
        </p>
      </div>

      <section id="sec-times" aria-label="Prayer timetable" style={{ animationDelay: "210ms" }} className="animate-fadeUp scroll-mt-32">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-cream/60">
              Timetable
            </h3>
            <p className="truncate text-xs text-cream/55">{location.label}</p>
          </div>
          <div className="flex items-center gap-2">
            {refreshing && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold text-gold"
              >
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
                Updating…
              </span>
            )}
            <button
              onClick={() => setMonthOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--color-glass-border)] bg-[var(--color-glass-bg)] px-3.5 py-2 text-xs font-semibold text-cream/75 transition hover:border-gold/40 hover:text-gold"
            >
              Month view
            </button>
          </div>
        </div>
        <div
          role="tablist"
          aria-label="Day"
          className="mb-3 grid grid-cols-2 gap-1 rounded-2xl border border-[var(--color-glass-border)] bg-[var(--color-glass-bg)] p-1"
        >
          {(
            [
              { v: 0, label: `Today · ${data.weekday}` },
              { v: 1, label: tomorrow ? `Tomorrow · ${tomorrow.weekday}` : "Tomorrow" },
            ] as const
          ).map((t) => (
            <button
              key={t.v}
              role="tab"
              aria-selected={tab === t.v}
              onClick={() => setTab(t.v)}
              className={`min-h-[44px] truncate rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                tab === t.v
                  ? "bg-gold text-night shadow"
                  : "text-cream/65 hover:text-cream"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 sm:gap-2.5" role="tabpanel">
          {PRAYER_ORDER.map((item, idx) => {
            const src = tab === 1 && tomorrow ? tomorrow.timings : data.timings;
            const { h, m } = parseHM(src[item.key]);
            const time = formatHM(h, m, h12);
            let s: CardStatus = "idle";
            if (tab === 0) {
              if (item.key === nextSalah.key) s = "next";
              else if (item.key === prevSalah.key && item.key !== "Sunrise")
                s = "current";
              else if (item.key === "Sunrise" && nextEvent.key === "Sunrise")
                s = "soon";
            }
            const isNext = tab === 0 && item.key === nextSalah.key;
            return (
              <PrayerCard
                key={item.key}
                ref={isNext ? nextRef : undefined}
                item={item}
                time={time}
                status={s}
                index={idx}
                isTomorrow={tab === 0 && isTomorrow && item.key === nextSalah.key}
              />
            );
          })}
          {tab === 1 && !tomorrow && (
            <p className="rounded-xl bg-[var(--color-glass-bg)] px-3 py-2.5 text-center text-xs text-cream/60">
              Loading tomorrow's times…
            </p>
          )}
        </div>
      </section>

      <LocationBar
        location={location}
        data={data}
        now={now}
        h12={h12}
        hijriOffset={hijriOffset}
        style={{ animationDelay: "240ms" }}
      />

      <IslamicCountdown />

      {/* Below the fold + heavy dial: lazy + memoized so the 1s tick
          never re-renders it. Loads only when scrolled near. */}
      <Suspense
        fallback={
          <div className="rounded-3xl border border-[var(--color-glass-border)] p-5 text-center text-sm text-cream/60">
            Loading Qibla…
          </div>
        }
      >
        <MemoQibla
          bearing={memoizedBearing}
          lat={location.lat}
          lon={location.lon}
          style={{ animationDelay: "300ms" }}
        />
      </Suspense>

      <Suspense fallback={null}>
        {monthOpen && (
          <MonthPanel
            open
            onClose={() => setMonthOpen(false)}
            location={location}
            method={data.method}
            school={school}
            h12={h12}
          />
        )}
      </Suspense>
    </div>
  );
}
