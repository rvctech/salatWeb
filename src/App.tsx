import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import Background from "./components/Background";
import { LogoIcon, GearIcon, SearchIcon, LocateIcon, ClockIcon, CheckIcon, DhikrIcon, HeartIcon, SparkleIcon } from "./components/Icons";
import {
  fetchTimings,
  fetchMonthTimings,
  getGeolocation,
  reverseGeocode,
  loadLocation,
  saveLocation,
  loadSettings,
  saveSettings,
  loadCachedData,
  saveCachedData,
  type Settings,
} from "./lib/api";
import type { LocationInfo, PrayerData } from "./lib/types";

import Results from "./components/Results";
import Welcome from "./components/Welcome";
import ErrorView from "./components/ErrorView";
import Toast from "./components/Toast";
import NamesSection from "./components/NamesSection";
import PrayerTracker from "./components/PrayerTracker";
import DhikrCounter from "./components/DhikrCounter";
import DuaLibrary from "./components/DuaLibrary";
import FastingTracker from "./components/FastingTracker";
import { getRamadanRange } from "./lib/islamicEvents";

type Section = "times" | "names" | "tracker" | "dhikr" | "duas";

const SECTION_HASH: Record<Section, string> = {
  times: "#",
  names: "#names",
  tracker: "#tracker",
  dhikr: "#dhikr",
  duas: "#duas",
};

function sectionFromHash(): Section {
  const h = typeof window !== "undefined" ? window.location.hash : "";
  if (h === "#names") return "names";
  if (h === "#tracker") return "tracker";
  if (h === "#dhikr") return "dhikr";
  if (h === "#duas") return "duas";
  return "times";
}

const SearchPanel = lazy(() => import("./components/SearchPanel"));
const SettingsPanel = lazy(() => import("./components/SettingsPanel"));

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [location, setLocation] = useState<LocationInfo | null>(() =>
    loadLocation(),
  );
  const [data, setData] = useState<PrayerData | null>(() => loadCachedData());
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [panel, setPanel] = useState<"search" | "settings" | null>(null);
  const [locating, setLocating] = useState(false);
  const [tomorrow, setTomorrow] = useState<PrayerData | null>(null);
  const [section, setSection] = useState<Section>(() => sectionFromHash());

  const settingsRef = useRef(settings);
  const didInit = useRef(false);
  const skipSettings = useRef(true);
  const fetchIdRef = useRef(0);

  // Keep ref in sync via effect to avoid writing during render
  useEffect(() => {
    settingsRef.current = settings;
  });

  const loadFor = useCallback(async (loc: LocationInfo, s: Settings) => {
    const id = ++fetchIdRef.current;
    setStatus("loading");
    setError(null);
    try {
      const d = await fetchTimings(loc.lat, loc.lon, s.method, s.school);
      // Ignore stale responses
      if (id !== fetchIdRef.current) return;
      setData(d);
      saveCachedData(d);
      setLocation(loc);
      saveLocation(loc);
      setStatus("idle");
    } catch (e) {
      if (id !== fetchIdRef.current) return;
      // Remember the chosen location even when timings fail, so the
      // auto-retry effect can keep retrying for it (first-run devices
      // have no saved location yet).
      setLocation(loc);
      saveLocation(loc);
      setError(
        e instanceof Error ? e.message : "Failed to load prayer times.",
      );
      setStatus("error");
    }
  }, []);

  const locate = useCallback(
    async (silent = false) => {
      setLocating(true);
      setError(null);
      try {
        const { lat, lon } = await getGeolocation();
        const rev = await reverseGeocode(lat, lon);
        const loc: LocationInfo = {
          lat,
          lon,
          label: rev.label,
          sublabel: rev.sublabel,
          source: "geo",
        };
        await loadFor(loc, settingsRef.current);
        setToast(null);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unable to get location.";
        if (silent) {
          setToast(msg);
          setStatus("idle");
        } else {
          setError(msg);
          setStatus("error");
        }
      } finally {
        setLocating(false);
      }
    },
    [loadFor],
  );

  // On mount: restore saved location or attempt auto-detect once.
  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    const saved = loadLocation();
    if (saved) {
      // location already restored from localStorage in useState
      loadFor(saved, settingsRef.current);
    } else {
      locate(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist settings.
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // If the prayer service is down (e.g. Aladhan 503) and we have a known
  // location but no data, keep retrying quietly instead of dead-ending on
  // the error screen — and retry immediately when connectivity returns.
  useEffect(() => {
    if (status !== "error" || data || !location) return;
    const retry = () => {
      if (!document.hidden) void loadFor(location, settingsRef.current);
    };
    const id = window.setInterval(retry, 15000);
    window.addEventListener("online", retry);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", retry);
    };
  }, [status, data, location, loadFor]);

  // Deep-linkable sections: #names / #tracker / #dhikr, back button works.
  useEffect(() => {
    const sync = () => setSection(sectionFromHash());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function goSection(s: Section) {
    setSection(s);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "auto" });
    try {
      window.history.replaceState(null, "", SECTION_HASH[s]);
    } catch {
      /* ignore */
    }
  }

  // Apply theme to document + sync PWA theme-color.
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.theme);
    const bg = getComputedStyle(document.documentElement)
      .getPropertyValue("--color-body-bg")
      .trim();
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    if (bg) meta.setAttribute("content", bg.split(" ")[0]);
  }, [settings.theme]);

  // Re-fetch when the calculation method / school changes.
  useEffect(() => {
    if (skipSettings.current) {
      skipSettings.current = false;
      return;
    }
    if (location) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      loadFor(location, settings);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.method, settings.school]);

  // Silently prefetch tomorrow's timetable for the Day tabs.
  useEffect(() => {
    if (!location) return;
    const s = settingsRef.current;
    const tmr = new Date(Date.now() + 86400000);
    let cancelled = false;
    fetchTimings(location.lat, location.lon, s.method, s.school, tmr)
      .then((d) => {
        if (!cancelled) setTomorrow(d);
      })
      .catch(() => {
        /* tomorrow tab falls back to today's list */
      });
    return () => {
      cancelled = true;
    };
  }, [location, settings.method, settings.school, data]);

  // Silently prefetch the current month on idle so Month view opens instantly.
  // Deferred + connection-aware: 30 per-day requests share the pool with
  // first-paint calls, so skip on Save-Data/2G and wait longer otherwise.
  // Touch devices (iPad/phones) skip it entirely: the request storm plus
  // repaints locks mobile Safari, and MonthPanel fetches on open instead
  // via the shared in-memory cache.
  useEffect(() => {
    if (!location || !data) return;
    try {
      if (window.matchMedia?.("(hover: none)").matches) return;
    } catch {
      /* unknown — keep prefetch */
    }
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (
      conn?.saveData ||
      conn?.effectiveType === "slow-2g" ||
      conn?.effectiveType === "2g"
    )
      return;
    const s = settingsRef.current;
    const now = new Date();
    const controller = new AbortController();
    const run = () => {
      if (document.visibilityState === "hidden") return;
      fetchMonthTimings(
        location.lat,
        location.lon,
        s.method,
        s.school,
        now.getMonth() + 1,
        now.getFullYear(),
        { signal: controller.signal },
      ).catch(() => {
        /* month view fetches on open instead */
      });
    };
    if (
      typeof requestIdleCallback !== "undefined" &&
      typeof cancelIdleCallback !== "undefined"
    ) {
      const id = requestIdleCallback(run, { timeout: 8000 });
      return () => {
        controller.abort();
        cancelIdleCallback(id);
      };
    }
    const id = setTimeout(run, 8000);
    return () => {
      controller.abort();
      clearTimeout(id);
    };
  }, [location, settings.method, settings.school, data]);

  const selectPlace = useCallback(
    (loc: LocationInfo) => {
      setPanel(null);
      loadFor(loc, settingsRef.current);
    },
    [loadFor],
  );
  const openLocate = useCallback(() => {
    setPanel(null);
    locate(false);
  }, [locate]);

  const hasData = Boolean(data && location);
  const firstLoad = status === "loading" && !data;
  const busy = locating || firstLoad;
  // Ramadan-only fasting tracker. Cheap check per render so a midnight
  // rollover shows/hides it without reload.
  const ramadanRange = getRamadanRange(data?.timezone);

  return (
    <>
      <Background />

      {status === "loading" && (
        <div className="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-gold/10">
          <div className="topbar-fill h-full w-1/4 rounded-full bg-linear-to-r from-transparent via-gold to-transparent" />
        </div>
      )}

      <div className="relative mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4 py-4 pb-[calc(env(safe-area-inset-bottom)+5.5rem)] sm:px-6 sm:py-10 sm:pb-10">
        {/* Bismillah banner — compact on phones so the timetable sits higher */}
        <div className="animate-fadeIn mb-2 flex items-center justify-center gap-4 text-center sm:mb-8">
          <span className="hidden h-px w-12 bg-linear-to-r from-transparent to-gold/50 sm:block sm:w-20" />
          <span className="h-px w-10 bg-linear-to-r from-transparent to-gold/50 sm:hidden" />
          <p
            className="font-arabic text-xl leading-tight text-gold-soft drop-shadow-[0_0_18px_rgba(233,201,127,0.25)] sm:text-3xl"
            dir="rtl"
          >
            بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
          </p>
          <span className="h-px w-10 bg-linear-to-l from-transparent to-gold/50 sm:hidden" />
          <span className="hidden h-px w-12 bg-linear-to-l from-transparent to-gold/50 sm:block sm:w-20" />
        </div>

        {/* Header — sticky for quick access while scrolling */}
        <header className="sticky top-0 z-30 -mx-4 border-b border-[var(--color-glass-border)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xl sm:-mx-6 sm:px-6"
          style={{ background: "color-mix(in srgb, var(--color-body-bg) 82%, transparent)" }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-gold/30 to-gold/5 text-gold ring-1 ring-gold/30">
                <LogoIcon className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <p className="truncate font-display text-[17px] font-bold leading-tight text-cream">
                  Salat Times
                </p>
                <p
                  className="font-arabic text-[13px] leading-none text-gold/70"
                  dir="rtl"
                >
                  مواقيت الصلاة
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                onClick={() => setPanel("search")}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-transparent text-cream/70 transition hover:border-gold/40 hover:bg-gold/10 hover:text-gold"
                aria-label="Search location"
                title="Search location"
              >
                <SearchIcon className="h-5 w-5" />
              </button>
              <button
                onClick={openLocate}
                disabled={locating}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-transparent text-cream/70 transition hover:border-gold/40 hover:bg-gold/10 hover:text-gold disabled:opacity-50"
                aria-label="Use my location"
                title="Use my location"
              >
                {locating ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-cream/30 border-t-gold" />
                ) : (
                  <LocateIcon className="h-5 w-5" />
                )}
              </button>
              <button
                onClick={() => setPanel("settings")}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-transparent text-cream/70 transition hover:border-gold/40 hover:bg-gold/10 hover:text-gold"
                aria-label="Settings"
                title="Settings"
              >
                <GearIcon className="h-5 w-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Top-level sections — separate views so the main page stays focused. */}
        <nav
          aria-label="Sections"
          role="tablist"
          className="mx-auto mt-4 hidden w-full max-w-xl grid-cols-5 gap-1 rounded-2xl border border-[var(--color-glass-border)] bg-[var(--color-glass-bg)] p-1 sm:mt-6 sm:grid"
        >
          {(
            [
              { v: "times", label: "Times" },
              { v: "tracker", label: "Tracker" },
              { v: "dhikr", label: "Dhikr" },
              { v: "duas", label: "Duas" },
              { v: "names", label: "Names" },
            ] as const
          ).map((t) => (
            <button
              key={t.v}
              role="tab"
              aria-selected={section === t.v}
              onClick={() => goSection(t.v)}
              className={`min-h-[44px] truncate rounded-xl px-1 py-2.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                section === t.v
                  ? "bg-gold text-night shadow"
                  : "text-cream/65 hover:text-cream"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <main className="mt-4 flex-1 sm:mt-6">
          {section === "names" ? (
            <NamesSection />
          ) : section === "tracker" ? (
            <div className="space-y-5">
              <PrayerTracker tz={data?.timezone} />
              {ramadanRange && (
                <FastingTracker range={ramadanRange} tz={data?.timezone} />
              )}
            </div>
          ) : section === "dhikr" ? (
            <DhikrCounter />
          ) : section === "duas" ? (
            <DuaLibrary />
          ) : status === "error" && !hasData ? (
            <ErrorView
              message={error ?? "Something went wrong."}
              onRetry={openLocate}
              onSearch={() => setPanel("search")}
              locating={locating}
            />
          ) : !hasData ? (
            <Welcome
              busy={busy}
              hint={toast}
              onLocate={openLocate}
              onSearch={() => setPanel("search")}
            />
          ) : (
            <Results
              data={data!}
              tomorrow={tomorrow}
              location={location!}
              h12={settings.h12}
              school={settings.school}
              alertSound={settings.alertSound}
              reminderMinutes={settings.reminderMinutes}
              hijriOffset={settings.hijriOffset}
              offline={status === "error"}
              refreshing={status === "loading"}
              onAlertError={setToast}
            />
          )}
        </main>

        <footer className="mt-10 border-t border-[var(--color-glass-border)] pt-6 text-center">
          <p className="text-xs text-cream/60">
            Prayer times by the Aladhan API · Places by OpenStreetMap
          </p>
          {hasData && (
            <p className="mt-1.5 text-[11px] text-cream/40">
              Method {data!.method} ·{" "}
              {settings.school === 1 ? "Hanafi" : "Shafi"} Asr ·{" "}
              {settings.h12 ? "12h" : "24h"}
              {settings.hijriOffset !== 0 &&
                ` · Hijri ${settings.hijriOffset > 0 ? "+" : ""}${settings.hijriOffset}d`}
            </p>
          )}
        </footer>

        {/* Mobile bottom navigation — thumb zone, safe-area aware */}
        <nav
          aria-label="Sections"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--color-glass-border)] backdrop-blur-xl sm:hidden"
          style={{
            background: "color-mix(in srgb, var(--color-body-bg) 88%, transparent)",
            paddingBottom: "env(safe-area-inset-bottom)",
          }}
        >
          <div className="mx-auto grid max-w-xl grid-cols-5 px-2">
            {([
              { v: "times", label: "Times", Icon: ClockIcon },
              { v: "tracker", label: "Tracker", Icon: CheckIcon },
              { v: "dhikr", label: "Dhikr", Icon: DhikrIcon },
              { v: "duas", label: "Duas", Icon: HeartIcon },
              { v: "names", label: "Names", Icon: SparkleIcon },
            ] as const).map(({ v, label, Icon }) => (
              <button
                key={v}
                onClick={() => goSection(v)}
                aria-current={section === v ? "page" : undefined}
                className={`flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition active:scale-95 ${section === v ? "text-gold" : "text-cream/60"}`}
              >
                <Icon className="h-5 w-5" />
                {label}
                {section === v && <span aria-hidden="true" className="h-1 w-1 rounded-full bg-gold" />}
              </button>
            ))}
          </div>
        </nav>
      </div>

      <Suspense>
        <SearchPanel
          open={panel === "search"}
          onClose={() => setPanel(null)}
          onSelect={selectPlace}
          onUseLocation={openLocate}
        />
        <SettingsPanel
          open={panel === "settings"}
          onClose={() => setPanel(null)}
          settings={settings}
          onChange={setSettings}
        />
      </Suspense>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
