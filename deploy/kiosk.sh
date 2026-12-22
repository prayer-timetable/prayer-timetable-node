#!/usr/bin/env bash
# Starts Chromium in kiosk mode against the local Prayer Timetable server.
# Installed as /usr/local/bin/prayer-timetable-kiosk by deploy/install.sh.
set -euo pipefail

URL="${KIOSK_URL:-http://127.0.0.1:3000/}"
HEALTH_URL="${KIOSK_HEALTH_URL:-http://127.0.0.1:3000/api/health}"

find_browser() {
  if [ -n "${CHROMIUM_BIN:-}" ]; then
    echo "$CHROMIUM_BIN"
    return
  fi
  for candidate in chromium chromium-browser google-chrome google-chrome-stable; do
    if command -v "$candidate" >/dev/null 2>&1; then
      command -v "$candidate"
      return
    fi
  done
}

BROWSER="$(find_browser || true)"
if [ -z "$BROWSER" ]; then
  echo "prayer-timetable-kiosk: no Chromium browser found (install chromium or chromium-browser)" >&2
  exit 1
fi

# Wait for the local server to come up (up to ~60 s), so the browser does not
# show an error page during boot.
for _ in $(seq 1 60); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
      break
    fi
  elif command -v wget >/dev/null 2>&1; then
    if wget -q -T 2 -O /dev/null "$HEALTH_URL" >/dev/null 2>&1; then
      break
    fi
  else
    break
  fi
  sleep 1
done

# Disable X11 screen blanking / DPMS when an X session is present.
if command -v xset >/dev/null 2>&1; then
  xset s off >/dev/null 2>&1 || true
  xset -dpms >/dev/null 2>&1 || true
  xset s noblank >/dev/null 2>&1 || true
fi

# Hide the cursor when idle, if unclutter is installed.
if command -v unclutter >/dev/null 2>&1; then
  unclutter -idle 0.5 -root >/dev/null 2>&1 &
fi

PROFILE_DIR="${HOME:-/tmp}/.config/prayer-timetable-kiosk"
mkdir -p "$PROFILE_DIR"

exec "$BROWSER" \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --disable-translate \
  --disable-features=Translate \
  --autoplay-policy=no-user-gesture-required \
  --check-for-update-interval=31536000 \
  --password-store=basic \
  --user-data-dir="$PROFILE_DIR" \
  "$URL"
