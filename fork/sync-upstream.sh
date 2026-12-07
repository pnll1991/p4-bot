#!/usr/bin/env bash
# Brings the latest T3 Code into this fork: rebases the fork's commits onto upstream/main,
# regenerates the files that always conflict, and runs the checks. Safe to rerun; on any
# failure in non-interactive mode any in-progress rebase is aborted cleanly (backup branch: <branch>-before-sync).
set -euo pipefail

non_interactive=false
if [ "${T3_NONINTERACTIVE:-0}" = "1" ] || [ "${1:-}" = "--non-interactive" ] || [ ! -t 0 ]; then
  non_interactive=true
fi

repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo"
[ -f "$HOME/.config/vite-plus/env" ] && . "$HOME/.config/vite-plus/env"
command -v vp >/dev/null 2>&1 || PATH="$repo/node_modules/.bin:$PATH"
export PATH

if ! git config user.name >/dev/null 2>&1; then
  GIT_AUTHOR_NAME="$(git log -1 --format='%an')"
  GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME"
  export GIT_AUTHOR_NAME GIT_COMMITTER_NAME
fi
if ! git config user.email >/dev/null 2>&1; then
  GIT_AUTHOR_EMAIL="$(git log -1 --format='%ae')"
  GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
  export GIT_AUTHOR_EMAIL GIT_COMMITTER_EMAIL
fi

rebasing() { [ -d "$(git rev-parse --git-path rebase-merge)" ] || [ -d "$(git rev-parse --git-path rebase-apply)" ]; }

cleanup_on_exit() {
  local rc=$?
  if [ "$rc" -ne 0 ] && [ "$non_interactive" = true ] && rebasing; then
    echo "Non-interactive sync failed mid-rebase; running git rebase --abort." >&2
    git rebase --abort || true
  fi
}
trap cleanup_on_exit EXIT

if rebasing; then
  if [ "$non_interactive" = true ]; then
    echo "Cleaning up previous unfinished rebase via git rebase --abort." >&2
    git rebase --abort
  else
    echo "A git rebase is already in progress. Finish it or run 'git rebase --abort' first." >&2
    exit 1
  fi
fi

branch="$(git symbolic-ref --quiet --short HEAD || true)"
if [ -z "$branch" ] || [ "$branch" = "HEAD" ]; then
  echo "Refusing to sync from detached HEAD." >&2
  exit 1
fi
backup="$branch-before-sync"
generated=(
  apps/web/src/routeTree.gen.ts
  'apps/web/src/i18n/translations/*.json'
  'apps/mobile/src/i18n/translations/*.json'
)

if [ -n "$(git status --porcelain)" ]; then
  echo "Commit or stash your changes first." >&2
  exit 1
fi

git config rerere.enabled true
git config rerere.autoupdate true
git fetch upstream main
already=false
git merge-base --is-ancestor upstream/main HEAD && already=true
# Generated files are rebuilt below, so during the rebase they always take upstream's version.
resolve_generated() {
  local file
  for file in $(git diff --name-only --diff-filter=U); do
    case "$file" in
      apps/web/src/routeTree.gen.ts | apps/web/src/i18n/translations/*.json | apps/mobile/src/i18n/translations/*.json | apps/server/src/provider/agentContextBudget.json)
        git checkout --ours -- "$file" && git add "$file" ;;
    esac
  done
}

if [ "$already" = false ]; then
  git branch -f "$backup" HEAD
  git rebase upstream/main || true
fi
max_rebase_steps=500
step_count=0
while rebasing; do
  step_count=$((step_count + 1))
  if [ "$step_count" -gt "$max_rebase_steps" ]; then
    echo "Rebase exceeded $max_rebase_steps steps; aborting." >&2
    git rebase --abort || true
    exit 1
  fi
  resolve_generated
  if [ -n "$(git diff --name-only --diff-filter=U)" ]; then
    echo
    echo "These files conflict with T3 Code's changes and need a person (or an agent):" >&2
    git diff --name-only --diff-filter=U >&2
    if [ "$non_interactive" = true ]; then
      echo "Aborting rebase in non-interactive mode (branch returns to $backup)." >&2
      git rebase --abort || true
    else
      echo "Resolve them, 'git add' them and run 'git rebase --continue', then run this script again." >&2
      echo "To give up: git rebase --abort   (the branch returns to $backup)" >&2
    fi
    exit 1
  fi
  # A commit that only touched generated files is empty after taking upstream's version.
  if git diff --cached --quiet; then
    if ! git rebase --skip; then
      if rebasing && [ -z "$(git diff --name-only --diff-filter=U)" ]; then
        echo "git rebase --skip did not advance; aborting." >&2
        [ "$non_interactive" = true ] && { git rebase --abort || true; }
        exit 1
      fi
    fi
  else
    if ! GIT_EDITOR=true git rebase --continue; then
      if rebasing && [ -z "$(git diff --name-only --diff-filter=U)" ]; then
        echo "git rebase --continue failed without merge conflicts; aborting." >&2
        [ "$non_interactive" = true ] && { git rebase --abort || true; }
        exit 1
      fi
    fi
  fi
done

if command -v pnpm >/dev/null 2>&1 || [ -x "$HOME/.local/share/vite-plus/bin/vp" ]; then
  vp i
else
  npx --yes pnpm@12.14.0 install --frozen-lockfile
fi

node fork/regenerate-routes.mjs "$repo/apps/web"
for app in web mobile; do
  (cd "apps/$app" && vp run i18n:generate)
  node fork/i18n-overlay.mjs apply "$app"
done
node fork/update-agent-budget.mjs
vp fmt "${generated[@]}" apps/server/src/provider/agentContextBudget.json >/dev/null

if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -q --no-verify -m "chore(fork): regenerate routes, translations and agent budget for $(git rev-parse --short upstream/main)"
fi

echo "Running the checks..."
if ! vp run check:changed; then
  echo "The fork no longer passes its checks on top of the new T3 Code." >&2
  if [ "$non_interactive" = true ] && [ "$already" = false ]; then
    echo "Non-interactive sync check failed; resetting branch back to $backup." >&2
    git reset --hard "$backup"
  else
    echo "Fix it here, or go back with: git reset --hard $backup" >&2
  fi
  exit 1
fi
echo "Up to date with T3 Code $(git rev-parse --short upstream/main) and passing. Before this sync: $backup."
