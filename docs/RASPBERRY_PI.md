# Raspberry Pi deployment

`prayer-timetable` is a local Node.js server plus a Chromium kiosk page. The
server keeps the timetable data, settings, logo and admin password on the Pi;
the kiosk browser connects to it on `127.0.0.1:3000`.

For a Pi **without** a desktop/browser, use the sibling
[`musalla`](https://github.com/prayer-timetable/musalla) Python framebuffer app
instead. This app needs Raspberry Pi OS with Desktop (or any Linux with
Chromium).

## Install on Raspberry Pi OS (Desktop)

You need:

- Raspberry Pi OS with Desktop, 64-bit recommended
- Node.js **20 or newer** (`node -v`)
- Chromium (`chromium` or `chromium-browser`; Raspberry Pi OS ships it)
- Internet access for `npm install` if the checkout is not built yet

From a checkout of this repo:

```bash
sudo ./deploy/install.sh
```

What the installer does:

1. Checks Node.js ≥ 20 and reports if Chromium is missing.
2. Builds the project if `dist/` is missing (`npm ci && npm run build`).
3. Installs the package globally under `/usr/local` (the `prayer-timetable` command).
4. Creates the `prayer` system user and `/var/lib/prayer-timetable` data directory.
5. Installs and enables `/etc/systemd/system/prayer-timetable.service` on port 3000.
6. Installs `/usr/local/bin/prayer-timetable-kiosk` and an XDG autostart entry so
   Chromium opens the timetable full-screen on the next desktop login.

Set the admin password up front (otherwise the server generates one on first
start and writes it to the journal):

```bash
sudo ADMIN_PASSWORD='choose-a-strong-password' ./deploy/install.sh
# or after installation:
sudo prayer-timetable --data-dir /var/lib/prayer-timetable --set-password 'choose-a-strong-password'
```

The installer prints the LAN addresses at the end:

```
Kiosk:  http://<pi-ip>:3000/
Admin:  http://<pi-ip>:3000/admin
```

The admin area uses HTTP Basic Auth with user **admin**.

Start the kiosk immediately without logging out:

```bash
sudo -u <desktop-user> /usr/local/bin/prayer-timetable-kiosk &
```

## Service management

```bash
systemctl status prayer-timetable
journalctl -u prayer-timetable -f
sudo systemctl restart prayer-timetable
```

If you have not configured a password, find the generated one in the logs:

```bash
journalctl -u prayer-timetable | grep -i password
```

Then open `/admin` → **Security** to change it.

## Manual install (without the installer)

```bash
sudo npm install -g prayer-timetable
sudo useradd --system --home-dir /var/lib/prayer-timetable --shell /usr/sbin/nologin prayer || true
sudo install -d -o prayer -g prayer -m 750 /var/lib/prayer-timetable
sudo prayer-timetable --data-dir /var/lib/prayer-timetable --set-password 'choose-a-password'
sudo prayer-timetable --host 0.0.0.0 --port 3000 --data-dir /var/lib/prayer-timetable
```

Copy `deploy/prayer-timetable.service` to `/etc/systemd/system/` and
`deploy/kiosk.sh` to `/usr/local/bin/prayer-timetable-kiosk`, then create
`/etc/xdg/autostart/prayer-timetable-kiosk.desktop` as in `deploy/install.sh`.

## Display and rotation

- Portrait (`1080×1920`) and landscape (`1920×1080`) layouts are chosen from the
  screen shape, or forced in `/admin` → **Display & Theme** → **Layout**.
- Rotate the Pi display the usual Raspberry Pi OS way (`wlr-randr`, `xrandr`, or
  `display_rotate=1`/`3` in `/boot/firmware/config.txt` on older images), or use
  the portrait layout on a landscape screen.
- The kiosk script disables X11 screen blanking/DPMS and hides the cursor with
  `unclutter` when installed (`sudo apt install unclutter`).
- Power save mode in the admin blanks the page after Isha + N minutes until M
  minutes before Fajr. Move the mouse or tap the screen to reveal the settings
  gear; the clock is also available from `/admin`.

## Data directory

`/var/lib/prayer-timetable/` (set with `--data-dir` or `PRAYER_DATA_DIR`) holds:

| File                                   | Purpose                                                        |
| -------------------------------------- | -------------------------------------------------------------- |
| `config.json`                          | Preferences and prayer/jamaah settings (atomic writes, `0600`) |
| `auth.json`                            | Admin username, salt and scrypt hash (`0600`)                  |
| `logo.png` / `.jpg` / `.webp` / `.svg` | Optional uploaded organisation logo                            |

Back up this directory to keep your settings, logo and password. It never lives
in git or the npm package.

## Updating

```bash
# global npm install
sudo npm install -g prayer-timetable@latest
sudo systemctl restart prayer-timetable

# from a checkout
git pull
sudo ./deploy/install.sh
```

The browser refreshes automatically when settings change (Server-Sent Events),
so the kiosk picks up saved admin changes without reloading.

## Network and security

- The server listens on `0.0.0.0:3000` so the LAN can open `/admin`. Restrict
  access with your Pi firewall if the network is untrusted; the kiosk itself
  only needs `127.0.0.1:3000`.
- `/admin` and `/api/admin/*` require Basic Auth (`admin` + scrypt-hashed
  password). `/api/state`, `/api/events`, `/api/logo`, `/api/health` and the
  read-only `/api` timetable routes are public on that port.
- Remote `/update` and `/reboot` endpoints from 0.4.x were removed; update over
  SSH/systemd, not from the LAN admin page.
- Online settings sync fetches a URL from the server; use an `http://` or
  `https://` endpoint you trust. Local/Lucan/ICCI/IFI presets are built in.

## Online settings endpoint

Set **Online mode** on in `/admin` → **Online**, choose a preset or custom URL.
The server fetches the URL at startup, every hour and on reconnect (minimum 59
minutes between automatic fetches, or click **Fetch now**).

The endpoint may return either `{ "settings": { ... } }` or a flat object. Both
camelCase and the legacy lowercase keys are accepted:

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
`"jamaahoffsets": "0:15,,13:0,..."`, `"join": "1"`) are accepted too.

## Troubleshooting

| Symptom                          | Check                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------- |
| Service not running              | `systemctl status prayer-timetable`; `journalctl -u prayer-timetable -n 50`                 |
| Kiosk shows connection error     | `curl http://127.0.0.1:3000/api/health`; kiosk script waits up to 60 s at boot              |
| Forgot admin password            | `sudo prayer-timetable --data-dir /var/lib/prayer-timetable --set-password 'new-password'`  |
| Blank/black screen               | Power save may be active; move the mouse or open `http://<pi>:3000/admin#screen`            |
| Wrong times                      | Check city, jamaah offsets, join settings in `/admin`; timezone is fixed to `Europe/Dublin` |
| Chromium prompt / not fullscreen | Run `/usr/local/bin/prayer-timetable-kiosk` and check `which chromium`                      |
