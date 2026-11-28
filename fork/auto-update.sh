#!/usr/bin/env bash
# Weekly job (systemd timer t3-bots-update): sync with the latest T3 Code and, only if every check
# passes, redeploy. On any failure the running app stays as it was and a desktop notification says
# why. Log: $T3_BOTS_HOME/update.log
set -uo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
data="${T3_BOTS_HOME:-$HOME/.t3-bots}"
log="$data/update.log"
mkdir -p "$data"
notify() { command -v notify-send >/dev/null && notify-send -a "T3 Code bots" "$1" "$2" || true; }

{
  echo "=== $(date -Is)"
  if "$repo/fork/sync-upstream.sh" && "$repo/fork/deploy.sh"; then
    echo "updated"
    # Keep the fork's branch on GitHub current; the lease refuses if someone else pushed to it.
    branch="$(git -C "$repo" rev-parse --abbrev-ref HEAD)"
    git -C "$repo" push --force-with-lease origin "$branch" || echo "push skipped"
    exit_code=0
  else
    exit_code=1
  fi
} >"$log" 2>&1

if [ "$exit_code" -eq 0 ]; then
  notify "T3 Code with bots updated" "Now on T3 Code $(git -C "$repo" rev-parse --short upstream/main)."
else
  notify "T3 Code with bots needs a hand" "The weekly update stopped; the app keeps running the previous version. See $log"
fi
exit "$exit_code"
