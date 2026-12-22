# Prayer Timetable

A prayer timetable display for masjids and Raspberry Pi, built with Node.js,
TypeScript, Express and a lightweight browser kiosk UI. It mirrors the
[`prayer-times-ireland`](https://gitlab.com/prayer-timetable/prayer-times-ireland)
Flutter deployment: the same 28 Irish city timetables, 13 themes, jamaah/join
rules, Jumu'ah and Hijri handling, overlays and multilingual content, packaged
as a LAN-administered web app with a Chromium kiosk front end.

Published as **`prayer-timetable@1.0.1`** on npm.

![Landscape timetable](docs/images/landscape.png)

| Portrait kiosk                                  | LAN admin                             |
| ----------------------------------------------- | ------------------------------------- |
| ![Portrait timetable](docs/images/portrait.png) | ![Admin panel](docs/images/admin.png) |

## Features

- **Prayer timetable sources** powered by
  [`prayer-timetable-lib`](https://github.com/prayer-timetable/prayer_timetable_ts)
  v4 (the TypeScript port of `prayer_timetable_dart` 2.3.3):
  - bundled timetables for **28 Irish cities**, with leap-year variants selected
    automatically (`year % 4 === 0`, matching Dart/Kotlin)
  - timezone fixed to `Europe/Dublin`; Irish Summer Time applied automatically
- **Jamaah (iqamah)** per prayer: `afterthis`, `fixed` and `beforenext` methods,
  per-prayer enable flags, and joined Dhuhr+Asr / Maghrib+Isha prayers.
- **Jumu'ah 1 & 2** replacing Dhuhr on Friday with configurable times and length,
  plus a Taraweeh time setting.
- **Hijri calendar** (Umm al-Qura, 1356–1500 AH) with `-2..+2` day offset.
- **13 themes** (including dark themes and the Bosnian Dzemat default), custom
  organisation name and logo upload.
- **Portrait (1080×1920) and landscape (1920×1080)** layouts, auto-selected or
  forced from the admin.
- **Languages**: English, Bosnian and Arabic, with optional extra Arabic/Urdu/
  Bengali overlay lines.
- **Overlays**: full-screen mobile-phones-off message during prayer (and
  Jumu'ah), 60-second pre-prayer countdown, and power-save black screen after
  Isha until before Fajr — each with a barely visible settings gear.
- **LAN admin** at `/admin` (HTTP Basic Auth, scrypt-hashed password) with live
  updates pushed to the kiosk through Server-Sent Events.
- **Online settings sync** from a URL (Local, Lucan, ICCI, IFI presets or
  custom), hourly/on-reconnect, accepting flat or `{ settings: ... }` JSON and
  legacy lowercase keys.
- **Read-only timetable API** kept from the old app:
  `/api`, `/api/:month`, `/api/:month/:day`, `/api/:month/:day/:prayer`, plus
  `GET /api/health`, `GET /api/state`, `GET /api/cities`, `GET /api/logo`.
- **Raspberry Pi deployment files**: systemd service, Chromium kiosk script and
  an idempotent installer (`deploy/install.sh`).
- Local storage uses atomic writes (`config.json`, `auth.json`, custom logo) in
  a data directory — nothing is kept in the repo or the npm package.

## Quick start

Requires **Node.js 20+**.

```bash
npm install -g prayer-timetable
prayer-timetable --data-dir ~/.local/share/prayer-timetable --set-password 'choose-a-password'
prayer-timetable --data-dir ~/.local/share/prayer-timetable
```

- Kiosk UI: `http://localhost:3000/`
- Mobile/compact view: `http://localhost:3000/mobile`
- Admin: `http://localhost:3000/admin` (user `admin`)

From a checkout:

```bash
npm install
npm run build
node dist/cli.js --data-dir .data --set-password 'choose-a-password'
node dist/cli.js --data-dir .data
```

CLI options:

```
prayer-timetable [options]

  -p, --port <port>          HTTP port (default: 3000, env PORT)
  -H, --host <host>          Bind address (default: 0.0.0.0, env HOST)
  -d, --data-dir <dir>       Config/logo/auth directory
      --set-password <pw>    Set the /admin password and exit
      --version              Print version and exit
  -h, --help                 Show help
```

Environment variables: `PORT`, `HOST`, `PRAYER_DATA_DIR`,
`PRAYER_ADMIN_PASSWORD` (used on first start if no auth file exists).

If no password is configured, the server generates one on first start and logs
it once (`Generated initial password: …`); change it in `/admin` → **Security**
or with `--set-password`.

## Raspberry Pi

See **[docs/RASPBERRY_PI.md](docs/RASPBERRY_PI.md)** for the full guide. The
short version on Raspberry Pi OS (Desktop):

```bash
sudo ADMIN_PASSWORD='choose-a-password' ./deploy/install.sh
```

This installs the global `prayer-timetable` command, the `prayer-timetable`
systemd service (port 3000), a `prayer` data user and
`/var/lib/prayer-timetable`, and a Chromium kiosk autostart entry. The kiosk
script waits for the local server, disables X11 blanking and starts Chromium in
`--kiosk` mode.

For a Pi **without** a desktop/browser, use the sibling
[`musalla`](https://github.com/prayer-timetable/musalla) Python framebuffer app
instead — it renders directly to `/dev/fb0` with no browser.

## Admin

`/admin` is protected by HTTP Basic Auth (user `admin`). Tabs:

- **Prayer** — jamaah enable/method/hours/minutes per prayer, join prayers,
  Hijri offset, Jumu'ah 1 & 2, Jumu'ah length, Taraweeh time, online-mode lock.
- **Display & Theme** — 13 theme swatches, organisation name, logo upload/remove
  (PNG/JPEG/WebP/SVG ≤ 2 MB), layout orientation, mobile-off overlay, pre-prayer
  countdown, extra overlay languages, power-save mode and timings.
- **Locale & City** — English/Bosnian/Arabic and the 28 city timetables.
- **Online** — online mode, preset/custom URL, fetch now, last sync/status.
- **Security** — change admin password and view device/version/data paths.

Saving pushes the update to every connected kiosk immediately via SSE. When
online mode is on, prayer settings are fetched from the configured URL and the
local prayer fields are locked.

## Online settings format

The endpoint may return either `{ "settings": { ... } }` or a flat object.
CamelCase and legacy lowercase keys are accepted:

```json
{
  "settings": {
    "hijriOffset": 0,
    "jummuahTime": [13, 15],
    "jummuahTime2": [14, 0],
    "jummuahMinutes": 45,
    "taraweehTime": [22, 0],
    "jamaahPerPrayer": [true, false, true, true, true, true],
    "jamaahMethods": ["afterthis", "", "afterthis", "afterthis", "afterthis", "afterthis"],
    "jamaahOffsets": [
      [0, 5],
      [0, 0],
      [0, 5],
      [0, 5],
      [0, 5],
      [0, 5]
    ],
    "joinMaghrib": false,
    "joinDhuhr": false,
    "jummuah1Enabled": false,
    "jummuah2Enabled": false
  }
}
```

Legacy comma strings (`"jamaahmethods": "afterthis,,fixed,..."`,
`"jamaahoffsets": "0:15,,13:0,..."`), `"join": "0"`/`"1"`/`"off"`/`"on"` and
`"hijrioffset"` are also parsed. Preset URLs are defined in
`src/shared/presets.ts` (Local `http://127.0.0.1/`, Lucan
`https://api.ensar.me/api/lucan/`, ICCI `https://islamireland.ie/api/app/`,
IFI `https://islamicfoundation.ie/api/settings/`).

## Programmatic use

```ts
import { createApp } from 'prayer-timetable'

const { app, close } = createApp({
  dataDir: '/var/lib/prayer-timetable',
  adminPassword: 'choose-a-password',
})

app.listen(3000)
```

`createApp` accepts `{ dataDir, now?, fetchImpl?, startTimers?, adminPassword?,
publicDir?, logger? }` and returns `{ app, store, sync, close }`. It is used by
the CLI and tests; the frontend is served from `dist/public`.

## Development

```bash
npm install
npm test            # Vitest: settings, display rules, API/auth/sync/SSE, 28-city checks
npm run typecheck
npm run lint
npm run format:check
npm run build       # tsup server + Vite web -> dist/
npm run test:dist   # smoke test against the built server + CLI + frontend
npm start           # node dist/cli.js (after build)
```

Project layout:

```
src/
  data/             Bundled cities, themes, strings (from prayer-times-ireland)
  shared/           Types, timezone/DST helpers, display/overlay logic, presets
  server/           Express app, store, settings parser, online sync, CLI
  web/              Vite app: kiosk + admin (src/main.ts, admin.ts, style.css)
    public/         Fonts, logo, pattern/arch SVGs
deploy/             systemd unit, kiosk script, installer
docs/               Raspberry Pi guide + screenshots
test/               Vitest suites + distribution smoke test
```

## Related projects

- [`prayer_timetable_ts`](https://github.com/prayer-timetable/prayer_timetable_ts) —
  TypeScript prayer timetable library (used by this app)
- [`prayer_timetable_dart`](https://github.com/prayer-timetable/prayer_timetable_dart) /
  [`prayer_timetable_kotlin`](https://github.com/prayer-timetable/prayer_timetable_kotlin)
- [`musalla`](https://github.com/prayer-timetable/musalla) — framebuffer
  Raspberry Pi display (Python + Pillow, no browser)
- [`prayer-times-ireland`](https://gitlab.com/prayer-timetable/prayer-times-ireland) —
  Flutter desktop/Snap kiosk app

## License

MIT
