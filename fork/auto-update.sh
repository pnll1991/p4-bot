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

abort_stale_rebase() {
  if [ -d "$(git -C "$repo" rev-parse --git-path rebase-merge 2>/dev/null)" ] ||
    [ -d "$(git -C "$repo" rev-parse --git-path rebase-apply 2>/dev/null)" ]; then
    echo "Aborting unfinished git rebase..." >&2
    git -C "$repo" rebase --abort || true
  fi
}

{
  echo "=== $(date -Is)"
  if T3_NONINTERACTIVE=1 "$repo/fork/sync-upstream.sh" --non-interactive && "$repo/fork/deploy.sh"; then
    echo "updated"
    # Keep the fork's branch on GitHub current only after verifying a clean, non-detached, rebased state.
    branch="$(git -C "$repo" symbolic-ref --quiet --short HEAD || true)"
    if [ -z "$branch" ] || [ "$branch" = "HEAD" ]; then
      echo "push skipped: HEAD is detached" >&2
    elif [ -d "$(git -C "$repo" rev-parse --git-path rebase-merge)" ] ||
      [ -d "$(git -C "$repo" rev-parse --git-path rebase-apply)" ]; then
      echo "push skipped: rebase still in progress" >&2
    elif [ -n "$(git -C "$repo" status --porcelain)" ]; then
      echo "push skipped: working tree is dirty" >&2
    elif ! git -C "$repo" merge-base --is-ancestor upstream/main HEAD; then
      echo "push skipped: HEAD does not contain upstream/main" >&2
    else
      git -C "$repo" fetch -q origin "$branch" || true
      remote_sha="$(git -C "$repo" rev-parse --verify --quiet "refs/remotes/origin/$branch" || true)"
      local_sha="$(git -C "$repo" rev-parse HEAD)"
      if [ -z "$remote_sha" ]; then
        echo "push skipped: origin/$branch ref not found" >&2
      elif [ "$local_sha" = "$remote_sha" ]; then
        echo "origin/$branch already at $local_sha"
      else
        git -C "$repo" push --force-with-lease="refs/heads/$branch:$remote_sha" origin "$branch" ||
          echo "push skipped"
      fi
    fi
    exit_code=0
  else
    abort_stale_rebase
    exit_code=1
  fi
} >"$log" 2>&1

if [ "$exit_code" -eq 0 ]; then
  notify "T3 Code with bots updated" "Now on T3 Code $(git -C "$repo" rev-parse --short upstream/main)."
else
  notify "T3 Code with bots needs a hand" "The weekly update stopped; the app keeps running the previous version. See $log"
fi
exit "$exit_code"
