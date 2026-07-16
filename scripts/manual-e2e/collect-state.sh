#!/usr/bin/env bash
set -u

STATE_ROOT="${NLAB_E2E_STATE_ROOT:-$HOME/.local/state/nlab-node-env-init-manual-e2e}"
FIXTURE_ROOT="$STATE_ROOT/fixture"
PNPM_HOME="$FIXTURE_ROOT/pnpm-home"
VP="$HOME/.vite-plus/bin/vp"
BUN="$HOME/.bun/bin/bun"

section() {
  printf '\n=== %s ===\n' "$1"
}

show_path() {
  local path="$1"
  if [ -e "$path" ] || [ -L "$path" ]; then
    printf 'present  %s\n' "$path"
  else
    printf 'absent   %s\n' "$path"
  fi
}

section 'case'
if [ -f "$FIXTURE_ROOT/case" ]; then
  printf 'case=%s\n' "$(<"$FIXTURE_ROOT/case")"
else
  printf 'case=none\n'
fi
printf 'home=%s\n' "$HOME"

section 'Vite+ runtime and globals'
if [ -x "$VP" ]; then
  "$VP" --version 2>&1 | /usr/bin/sed -n '1p' || true
  "$VP" list -g --json 2>&1 || true
  for tool in node pnpm nrm; do
    candidate="$HOME/.vite-plus/bin/$tool"
    if [ -x "$candidate" ]; then
      printf '%s=' "$tool"
      case "$tool" in
        node | pnpm) (cd "${TMPDIR:-/tmp}" && "$candidate" --version 2>&1) || true ;;
        nrm) (cd "${TMPDIR:-/tmp}" && "$candidate" current 2>&1) || true ;;
      esac
    else
      printf '%s=absent\n' "$tool"
    fi
  done
  if [ -x "$HOME/.vite-plus/bin/npm" ]; then
    printf 'registry='
    (cd "${TMPDIR:-/tmp}" && "$HOME/.vite-plus/bin/npm" config get registry 2>&1) || true
  fi
else
  printf 'vp=absent\n'
fi

section 'legacy managers and roots'
show_path "$HOME/.nvm"
show_path "$HOME/.fnm"
show_path "$HOME/.local/share/fnm"
show_path "$HOME/Library/Application Support/fnm"
show_path "$HOME/.local/state/fnm_multishells"
show_path "$HOME/Library/Caches/fnm_multishells"
if [ -x /opt/homebrew/bin/brew ]; then
  /opt/homebrew/bin/brew list --versions fnm 2>/dev/null || printf 'homebrew-fnm=absent\n'
  /opt/homebrew/bin/brew list --versions nvm 2>/dev/null || printf 'homebrew-nvm=absent\n'
fi

section 'Bun runtime and globals'
if [ -x "$BUN" ]; then
  "$BUN" --version 2>&1 || true
  "$BUN" pm ls -g 2>&1 || true
else
  printf 'bun=absent\n'
fi

section 'PNPM_HOME fixture'
show_path "$PNPM_HOME"
if [ -d "$PNPM_HOME" ]; then
  /usr/bin/find "$PNPM_HOME" -maxdepth 5 \
    -path "$PNPM_HOME/store" -prune -o \
    \( -type f -o -type l \) -print 2>/dev/null \
    | /usr/bin/sort
  [ -d "$PNPM_HOME/store" ] && printf 'preserved  %s\n' "$PNPM_HOME/store"
fi

section 'shell syntax and loaders'
if [ -f "$HOME/.zshrc" ]; then
  /bin/zsh -n "$HOME/.zshrc" 2>&1
  printf 'zsh-syntax=%s\n' "$?"
fi
FISH=''
if [ -x /opt/homebrew/bin/fish ]; then
  FISH=/opt/homebrew/bin/fish
elif command -v fish >/dev/null 2>&1; then
  FISH="$(command -v fish)"
fi
if [ -n "$FISH" ] && [ -f "$HOME/.config/fish/config.fish" ]; then
  "$FISH" -n "$HOME/.config/fish/config.fish" 2>&1
  printf 'fish-syntax=%s\n' "$?"
fi
for file in \
  "$HOME/.zshenv" \
  "$HOME/.zshrc" \
  "$HOME/.zprofile" \
  "$HOME/.bashrc" \
  "$HOME/.bash_profile" \
  "$HOME/.profile" \
  "$HOME/.config/fish/config.fish" \
  "$HOME/.config/fish/conf.d/vite-plus.fish"; do
  [ -f "$file" ] || continue
  count="$(/usr/bin/grep -Ec '(^# >>> nlab-node-env-init vite-plus >>>$|vite-plus/(env|env\.fish))' "$file" 2>/dev/null || true)"
  printf 'vite-loader-lines=%s  %s\n' "$count" "$file"
done

section 'legacy shell and report-only references'
for file in \
  "$HOME/.zshrc" \
  "$HOME/.bash_profile" \
  "$HOME/.profile" \
  "$HOME/.config/fish/config.fish" \
  "$HOME/.config/nlab-node-env-init-fixture/runtime.conf" \
  "$HOME/Library/LaunchAgents/ai.lark-channel-bridge.bot.plist"; do
  [ -f "$file" ] || continue
  printf '%s\n' "-- $file"
  /usr/bin/grep -En 'nvm|fnm|PNPM_HOME|Library/pnpm|nlab-node-env-init vite-plus|PROTO_HOME|BUN_INSTALL' "$file" 2>/dev/null || true
done
