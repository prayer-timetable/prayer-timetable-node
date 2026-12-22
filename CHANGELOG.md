# Changelog

## 1.0.1

- Stretched the arch background to fill its container: full width in portrait
  and the full second (right) half in landscape (`preserveAspectRatio="none"`
  on the arch SVGs), with the soft arch layers restored in the Flutter-like
  order and colour.
- Updated README screenshots.

## 1.0.0

Complete rewrite as a TypeScript + Express web app and Chromium kiosk,
published as **`prayer-timetable@1.0.0`** and moved to
[`prayer-timetable/prayer-timetable-node`](https://github.com/prayer-timetable/prayer-timetable-node).

### Added

- Raspberry Pi deployment kit: systemd service (`deploy/prayer-timetable.service`),
  Chromium kiosk launcher (`deploy/kiosk.sh`) and installer
  (`deploy/install.sh`), with a full guide in `docs/RASPBERRY_PI.md`.
- 28 bundled Irish city timetables with automatic normal/leap-year selection
  (`prayer-timetable-lib@^4.0.0`, matching `prayer_timetable_dart` 2.3.3).
- Kiosk UI matching the `prayer-times-ireland` Flutter deployment:
  - portrait (1080×1920) and landscape (1920×1080) layouts with theme-coloured
    arch/pattern ornaments and Lato/Noto fonts
  - 13 themes (Default, Olive, Classic, Dusk, Dawn, Pastel, Lime, Lilac, Sunny,
    Gray, Midnight, Maroon, Dzemat) with Bosnian Default → Dzemat
  - English, Bosnian and Arabic translations plus extra Arabic/Urdu/Bengali
    overlay lines
  - jamaah methods `afterthis`, `fixed` and `beforenext`; join Dhuhr+Asr and
    Maghrib+Isha; Jumu'ah 1/2 replacing Dhuhr on Friday; Hijri offset
  - overlays: mobile-phones-off during prayer/Jumu'ah, 60-second pre-prayer
    countdown, power-save black screen after Isha until before Fajr
- LAN admin at `/admin` with Basic Auth (scrypt password hash), theme swatches,
  organisation name, logo upload/remove, layout/orientation, online sync,
  password change and device/version info.
- Server-Sent Events (`/api/events`) so kiosk windows update live after admin
  changes or online sync.
- Online settings sync with Local/Lucan/ICCI/IFI presets or custom URL, hourly
  refresh and manual **Fetch now**; camelCase + legacy lowercase keys and
  `{ settings: … }`/flat payloads.
- Atomic JSON persistence (`config.json`, `auth.json`, logo) in `--data-dir`.
- API: `/api/health`, `/api/state`, `/api/cities`, `/api/logo`, `/api/events`,
  admin endpoints and legacy read-only `/api`, `/api/:month`, `/api/:month/:day`,
  `/api/:month/:day/:prayer`.
- Programmatic `createApp()` export and CLI (`prayer-timetable`) with
  `--port`, `--host`, `--data-dir`, `--set-password`, `--version`.
- Tests: settings parser, display/overlay/power-save rules, Express API +
  auth/sync/logo/SSE integration, 28-city data and DST checks, plus a dist/CLI
  smoke test; GitHub Actions CI and npm trusted-publishing release workflow.

### Changed

- **Breaking:** Pug server-rendered pages (`/timetable`, `/simple`, `/view`,
  `/mobile`, `/admin`) are replaced by a single client app served at `/`,
  `/mobile` and `/admin`; `/view` redirects to `/admin`.
- **Breaking:** old `config/settings.json` structure is replaced by the
  prayer-timetable settings model (`hijriOffset`, `jamaahPerPrayer`,
  `jamaahMethods`, `jamaahOffsets`, `joinDhuhr`, `joinMaghrib`,
  `jummuah1Enabled`, `jummuah2Enabled`, …) stored in the data directory. The
  old `moment`/`moment-hijri` timetables for Dublin/Rotterdam are replaced by 28
  Irish city tables; Rotterdam is no longer bundled.
- **Breaking:** admin authentication uses Node's built-in `crypto.scrypt` and
  `auth.json`; the old `bcrypt` 1.x dependency and default `admin` hash in
  source are gone. No password is hardcoded: use `--set-password` or keep the
  generated password logged on first start.
- **Breaking:** `/update` (`git pull`) and `/reboot` (`sudo reboot`) admin
  endpoints are removed, along with `shelljs`, `pm2` config and the old
  `ecosystem.config.js`.
- **Breaking:** `/api` now serves the bundled city table from the server's
  configured city instead of a static public file; CORS/proxy assumptions from
  the old Express app should be re-checked.
- **Breaking:** Node.js >= 20 is required; the old package claimed Node >= 7.
- Frontend is TypeScript + Vite (no jQuery/UIKit/Neon/Redux), bundled into
  `dist/public`; server is TypeScript + Express 5 bundled with tsup.

### Removed

- `pug`, `moment`, `moment-timezone`, `moment-hijri`, `jquery`, `bcrypt@1`,
  `http-auth`, `express-validator`, `reload`, `watch`, `ava`, Babel/Neon files.
- Public jQuery/UIKit/font assets from `public/`; only the theme fonts, logo and
  pattern/arch SVGs are shipped.

### Migration tips from 0.4.x

- Keep the old `config/settings.json` as reference and configure the equivalent
  fields in `/admin` → **Prayer**; or serve the equivalent JSON from the
  **Online** tab (legacy lowercase keys are accepted).
- Re-upload your organisation logo under **Display & Theme**.
- Set an admin password with `prayer-timetable --data-dir <dir> --set-password <pw>`.
- On a Pi using the old Express/pm2 setup, remove the pm2 process and use
  `deploy/install.sh` (systemd + Chromium kiosk).
