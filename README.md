# Salat Times 🕌

A beautiful, fully-functional prayer-times web app with live next-prayer countdown, Hijri date, Qibla direction, monthly timetable, prayer alerts, 99 Names of Allah, prayer tracker, dhikr counter, Islamic occasion countdowns, 5 themes, and offline PWA support.

Built with React + Vite + Tailwind.

![React 19](https://img.shields.io/badge/react-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB)
![Vite 7](https://img.shields.io/badge/vite-%23646CFF.svg?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/tailwindcss-%2338BDF8.svg?style=for-the-badge&logo=tailwind-css&logoColor=white)

## ✨ Features

- **📍 Location** — browser geolocation **or** worldwide city search (OpenStreetMap/Nominatim) with debounced autocomplete, recent searches, popular cities, and keyboard navigation. Last location remembered.
- **⏱️ Live countdown** — timezone-aware next-prayer countdown with progress bar, plus a live tab title (`12:04:33 until Maghrib`).
- **🗓️ Timetable** — Today/Tomorrow tabs plus a full **month view** (per-day times, Hijri range, today highlighted). List rows with English + Arabic names and `NEXT` / `NOW` / `SOON` status.
- **🌙 Hijri & Gregorian dates**, live local clock, adjustable Hijri offset (±5 days).
- **🧭 Qibla compass** — gold-arc dial, ornate needle, bearing in degrees + cardinal, distance to Makkah, live device-orientation mode with green success ring, haptic buzz-on-align toggle, and `Qibla ° / You °` readout.
- **🔔 Prayer alerts** — fires at prayer time with a soft synth **ping** (offline-safe) or the bundled **Adhan** (ping fallback), plus a vibration buzz on supported devices. Optional 10/15/30-minute pre-prayer ping. Sound/vibration work even if OS notifications are denied; keep the tab open (missed alerts fire on return from a hidden tab). Test buttons in Settings.
- **🌙 Islamic occasions** — offline countdown card to the next Ramadan, Eid al-Fitr, Day of Arafah, or Eid al-Adha (bundled Umm al-Qura dates 2026–2032; moon sighting may shift ±1 day). In Ramadan, a fasting card shows Suhoor-end/Iftar times and fast length.
- **✅ Prayer tracker** — check off the 5 daily prayers on-device, with a streak counter and last-7-days strip. Rolls over correctly at midnight using the prayer location's timezone. No account, works without location. In Ramadan, a fasting tracker logs kept/missed fasts for the month.
- **📿 Dhikr counter** — 6 adhkar presets with adjustable targets (33 up to 10,000+ custom), per-dhikr saved counts, daily total, over-target counting, completion chime + haptic buzz.
- **🤲 Dua library** — 15 authentic daily duas (morning, evening, after prayer, daily life) with Arabic, transliteration, translation, and source; offline search + occasion filters.
- **✨ 99 Names of Allah** — Asma ul Husna with Arabic, transliteration, and meaning; name-of-the-day, offline search, collapsible grid.
- **🎨 9 themes** — Teal Night, Light, Midnight Blue, Desert Sand, Royal Purple, Emerald Dawn, Ocean Blue, Rose Gold, Frost. Each is gold-accented and persisted with the rest of your settings in `localStorage`.
- **⚙️ Settings** — 11 calculation methods, Asr school (Shafi/Hanafi), 12/24-hour format, alert sound + reminder, Hijri adjustment.
- **📴 Offline-first** — service-worker precache (including self-hosted fonts), 24h Aladhan API + month cache, stale-cache banner with age, installable PWA with generated icons.

## 🛠️ Tech

- React 19 + TypeScript
- Vite 7 + vite-plugin-pwa (Workbox)
- Tailwind CSS v4
- Zero-dependency inline SVG icons (Material glyph paths, inlined) + two custom glyphs (Kaaba, Qibla)
- [Aladhan API](https://aladhan.com) for prayer times & Hijri dates
- [OpenStreetMap Nominatim](https://nominatim.org) for geocoding
- Self-hosted fonts: Amiri, Plus Jakarta Sans, Space Grotesk (SIL Open Font License), bundled in `src/assets/fonts`
- Adhan alert recording: "The Adhan - Muslim Call to Prayer" by Atcovi (Aaqib Azeez), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), via Wikimedia Commons — self-hosted in `public/adhan.mp3`

## 🚀 Getting started

```bash
# install dependencies
npm install

# start the dev server
npm run dev

# typecheck + lint + tests
npm run typecheck && npm run lint && npm test -- --run

# build for production (PWA output in dist/)
npm run build

# regenerate PWA icons (runs automatically before build)
npm run generate-icons
```

## 📁 Project structure

```
src/
├── App.tsx                  # entry — state, location, sticky header, section tabs, panels
├── lib/
│   ├── api.ts               # Aladhan/Nominatim calls, settings, themes
│   ├── time.ts              # timezone/countdown/status math
│   ├── hijri.ts             # Hijri adjustment
│   ├── qibla.ts             # bearing + distance math
│   ├── notify.ts            # synth ping/celebration + Adhan stream
│   ├── islamicEvents.ts     # bundled Ramadan/Eid dates + next-event countdown
│   ├── duas.ts              # dua library content (offline)
│   ├── fasting.ts           # Ramadan fasting-log storage
│   ├── names.ts             # 99 Names data (offline)
│   ├── tracker.ts           # prayer-tracker storage + timezone-safe day keys
│   ├── storage.ts           # localStorage (location, settings, cache, recents)
│   └── types.ts
├── assets/fonts/            # self-hosted woff2 fonts (offline PWA)
├── hooks/useNow.ts          # ticking clock
└── components/
    ├── Background.tsx       # animated islamic-pattern backdrop
    ├── LocationBar.tsx      # location, clock & dates (display-only)
    ├── NextPrayer.tsx       # countdown hero
    ├── IslamicCountdown.tsx # next Ramadan/Eid countdown card
    ├── FastingCard.tsx      # Ramadan Suhoor/Iftar times (Ramadan only)
    ├── FastingTracker.tsx   # kept/missed fasts log (Ramadan only)
    ├── PrayerCard.tsx       # prayer timetable row
    ├── MonthPanel.tsx       # monthly timetable modal
    ├── Qibla.tsx            # compass dial + live orientation
    ├── NamesSection.tsx     # 99 Names grid + search + name of the day
    ├── PrayerTracker.tsx    # daily check-offs, streak, week strip
    ├── DhikrCounter.tsx     # tap counter with custom targets
    ├── DuaLibrary.tsx       # duas with search + occasion filters
    ├── SearchPanel.tsx      # city search modal
    ├── SettingsPanel.tsx    # calculation/appearance/alerts modal
    ├── Welcome.tsx          # first-run screen
    ├── ErrorView.tsx        # error screen
    ├── Toast.tsx
    ├── Modal.tsx
    └── Icons.tsx            # Material UI icon layer + custom glyphs
```

---

بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
