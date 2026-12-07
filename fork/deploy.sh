#!/usr/bin/env bash
# Installs this fork as its own app next to the official T3 Code, which it never touches:
# - code: a separate checkout at $T3_BOTS_APP, so editing or syncing this repo never breaks it
# - data: $T3_BOTS_HOME (default ~/.t3-bots), never ~/.t3
# - runs as the systemd user service t3-bots on http://localhost:$T3_BOTS_PORT
# A foreground `serve` never self-updates, so official releases cannot replace it.
# Usage: fork/deploy.sh [git revision, default HEAD]
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$HOME/.config/vite-plus/env" ] && . "$HOME/.config/vite-plus/env"
command -v vp >/dev/null 2>&1 || PATH="$repo/node_modules/.bin:$PATH"
app="${T3_BOTS_APP:-$HOME/.local/share/t3-bots/app}"
data="${T3_BOTS_HOME:-$HOME/.t3-bots}"
port="${T3_BOTS_PORT:-3790}"
unit="$HOME/.config/systemd/user/t3-bots.service"
rev="$(git -C "$repo" rev-parse "${1:-HEAD}")"

if [ "$data" = "$HOME/.t3" ]; then
  echo "Refusing to use the official T3 Code data folder." >&2
  exit 1
fi

if [ -e "$app/.git" ] && [ "$(git -C "$app" rev-parse HEAD)" = "$rev" ] &&
  [ -f "$app/apps/server/dist/bin.mjs" ] &&
  [ -f "$app/apps/desktop/dist-electron/main.cjs" ] &&
  [ -x "$HOME/.local/bin/t3code-bots" ] &&
  [ -f "$HOME/.local/share/applications/t3code.desktop" ] &&
  systemctl --user -q is-active t3-bots.service; then
  echo "t3-bots already runs $(git -C "$app" log -1 --format=%h) at http://localhost:$port."
  exit 0
fi

if [ -e "$app/.git" ]; then
  git -C "$app" checkout -q --detach "$rev"
else
  git -C "$repo" worktree prune
  mkdir -p "$(dirname "$app")"
  git -C "$repo" worktree add -q --detach "$app" "$rev"
fi

echo "Building $(git -C "$app" log -1 --format='%h %s')..."
if command -v pnpm >/dev/null 2>&1 || [ -x "$HOME/.local/share/vite-plus/bin/vp" ]; then
  (cd "$app" && vp i && vp run --filter @t3tools/desktop build && node apps/desktop/scripts/ensure-electron-runtime.mjs)
else
  (cd "$app" && npx --yes pnpm@12.14.0 install --frozen-lockfile && PATH="$app/node_modules/.bin:$PATH" vp run --filter @t3tools/desktop build && node apps/desktop/scripts/ensure-electron-runtime.mjs)
fi
mkdir -p "$data" "$(dirname "$unit")" "$HOME/.local/bin" "$HOME/.local/share/applications"

node_bin="$(command -v node)"
launcher="$HOME/.local/bin/t3code-bots"
cat > "$launcher" <<LAUNCHER
#!/usr/bin/env bash
# Launches the fork's native Electron Desktop app (with Bots) against $HOME/.t3-bots (same isolated data home as t3-bots.service).
# Official pacman/AUR updates to /opt/t3code-bin never overwrite this launcher or ~/.local/share/applications/t3code.desktop.
set -euo pipefail
export PATH="$PATH"
export T3CODE_HOME="\${T3CODE_HOME:-\${T3_BOTS_HOME:-\$HOME/.t3-bots}}"
unset ELECTRON_RUN_AS_NODE

# Guard against colliding with an already-running official /opt/t3code-bin instance on ~/.t3.
if [ "\$T3CODE_HOME" = "\$HOME/.t3" ]; then
  pid="\$(ss -H -ltnp 'sport = :3773' 2>/dev/null | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -n1 || true)"
  if [ -n "\$pid" ] && [ "\$(readlink -f "/proc/\$pid/exe" 2>/dev/null || true)" = "/opt/t3code-bin/t3code" ]; then
    msg="Close the official T3 Code window first, then open T3 Code again to launch the Bots build."
    command -v notify-send >/dev/null 2>&1 && notify-send -a "T3 Code" "T3 Code (Bots)" "\$msg" || true
    echo "\$msg" >&2
    exit 1
  fi
fi

# One-time safety backup of statev2.sqlite before the first Bots launch against ~/.t3.
db="\$T3CODE_HOME/userdata/statev2.sqlite"
bak="\$T3CODE_HOME/userdata/statev2.sqlite.pre-bots.bak"
if [ -f "\$db" ] && [ ! -f "\$bak" ]; then
  cp -p "\$db" "\$bak"
fi

cd "$app/apps/desktop"
exec "$node_bin" scripts/start-electron.mjs "\$@"
LAUNCHER
chmod +x "$launcher"

cat > "$HOME/.local/share/applications/t3code.desktop" <<DESKTOP
[Desktop Entry]
Name=T3 Code
Comment=Desktop control surface for local coding agents (with Bots)
Exec=$launcher %U
TryExec=$launcher
Terminal=false
Type=Application
Icon=t3code
StartupWMClass=com.t3tools.T3Code
Categories=Development;
MimeType=x-scheme-handler/t3code;
DESKTOP
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true

# Agents (claude, codex, ...) are found through PATH, so the service keeps this shell's PATH.
cat > "$unit" <<UNIT
[Unit]
Description=T3 Code with bots (fork, data in $data)

[Service]
WorkingDirectory=$app/apps/server
Environment=PATH=$PATH
ExecStart=$(command -v node) $app/apps/server/dist/bin.mjs serve --base-dir $data --port $port --no-browser
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
cat > "$HOME/.config/systemd/user/t3-bots-update.service" <<UNIT
[Unit]
Description=Bring the latest T3 Code into the bots fork and redeploy it

[Service]
Type=oneshot
Environment=PATH=$PATH
ExecStart=$repo/fork/auto-update.sh
UNIT
cat > "$HOME/.config/systemd/user/t3-bots-update.timer" <<UNIT
[Unit]
Description=Weekly T3 Code update for the bots fork

[Timer]
OnCalendar=Mon 10:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable -q t3-bots.service
systemctl --user enable -q --now t3-bots-update.timer
systemctl --user restart t3-bots.service

for _ in $(seq 60); do
  curl -fsS -o /dev/null "http://localhost:$port/" && break
  sleep 1
done
if ! curl -fsS -o /dev/null "http://localhost:$port/"; then
  echo "t3-bots did not start; see: journalctl --user -u t3-bots -n 50" >&2
  exit 1
fi
echo "T3 Code with bots is running at http://localhost:$port (data: $data)."
echo "Open this one-time link to sign in a browser:"
(cd "$app/apps/server" && node dist/bin.mjs pair --base-dir "$data" --label "t3-bots" --ttl 1h)
