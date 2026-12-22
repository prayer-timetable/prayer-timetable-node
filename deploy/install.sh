#!/usr/bin/env bash
# Installs Prayer Timetable on Raspberry Pi OS (Desktop) or another Debian-like
# Linux box with Chromium:
#   - checks Node.js >= 20
#   - installs the npm package globally from this checkout (building if needed)
#   - creates the prayer system user + /var/lib/prayer-timetable data directory
#   - installs and enables the systemd service
#   - installs the Chromium kiosk autostart
#
# Usage: sudo ./deploy/install.sh
# Optional environment:
#   ADMIN_PASSWORD='...'   set the /admin password now
#   PORT=3000              HTTP port (default 3000)
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo ./deploy/install.sh" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PORT="${PORT:-3000}"
DATA_DIR="/var/lib/prayer-timetable"
SERVICE_NAME="prayer-timetable"
KIOSK_BIN="/usr/local/bin/prayer-timetable-kiosk"
DESKTOP_FILE="/etc/xdg/autostart/prayer-timetable-kiosk.desktop"

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Missing required command: $1" >&2
    exit 1
  }
}

need_cmd node
need_cmd npm
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Node.js >= 20 is required (found $(node -v))." >&2
  echo "Install Node 20+ (for example from https://nodejs.org or NodeSource) and re-run." >&2
  exit 1
fi

if ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1; then
  echo "Warning: no Chromium binary found. Install chromium/chromium-browser before the kiosk can start." >&2
fi

echo "==> Installing Prayer Timetable from $ROOT"
if [ ! -f "$ROOT/dist/cli.js" ] || [ ! -f "$ROOT/dist/public/index.html" ]; then
  echo "==> Building (npm ci && npm run build)"
  (cd "$ROOT" && npm ci && npm run build)
fi
PACK_DIR="$(mktemp -d)"
trap 'rm -rf "$PACK_DIR"' EXIT
TARBALL="$(cd "$ROOT" && npm pack --pack-destination "$PACK_DIR" --silent | tail -n 1)"
npm install -g --prefix /usr/local "$PACK_DIR/$TARBALL"
rm -rf "$PACK_DIR"
trap - EXIT

echo "==> Creating system user and data directory"
if ! id -u prayer >/dev/null 2>&1; then
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin prayer
fi
install -d -o prayer -g prayer -m 750 "$DATA_DIR"

echo "==> Installing systemd service"
sed "s/--port 3000/--port $PORT/" "$SCRIPT_DIR/prayer-timetable.service" \
  > "/etc/systemd/system/${SERVICE_NAME}.service"
systemctl daemon-reload
systemctl enable "${SERVICE_NAME}.service"

if [ -n "${ADMIN_PASSWORD:-}" ]; then
  /usr/local/bin/prayer-timetable --data-dir "$DATA_DIR" --set-password "$ADMIN_PASSWORD"
elif [ ! -f "$DATA_DIR/auth.json" ]; then
  echo "==> No admin password configured yet."
  echo "    Set one now: sudo prayer-timetable --data-dir $DATA_DIR --set-password 'your-password'"
  echo "    (or the server will generate one on first start and log it in journalctl -u prayer-timetable)"
fi

echo "==> Installing Chromium kiosk autostart"
install -m 755 "$SCRIPT_DIR/kiosk.sh" "$KIOSK_BIN"
mkdir -p "$(dirname "$DESKTOP_FILE")"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Prayer Timetable Kiosk
Comment=Full-screen prayer timetable display
Exec=env KIOSK_URL=http://127.0.0.1:${PORT}/ ${KIOSK_BIN}
Terminal=false
X-GNOME-Autostart-enabled=true
EOF

systemctl restart "${SERVICE_NAME}.service"
sleep 1

IP_ADDR="$(hostname -I 2>/dev/null | awk '{print $1}')"
IP_ADDR="${IP_ADDR:-$(hostname)}"
echo
echo "Prayer Timetable installed."
echo "  Kiosk:  http://${IP_ADDR}:${PORT}/"
echo "  Admin:  http://${IP_ADDR}:${PORT}/admin"
echo "  Data:   ${DATA_DIR}"
echo "  Service: systemctl status ${SERVICE_NAME}"
echo "  Logs:    journalctl -u ${SERVICE_NAME} -f"
echo
echo "The kiosk starts automatically on the next desktop login. To start it now:"
echo "  ${KIOSK_BIN} &"
echo
echo "If you have not set an admin password yet, see the generated password in:"
echo "  journalctl -u ${SERVICE_NAME} | grep -i password"
