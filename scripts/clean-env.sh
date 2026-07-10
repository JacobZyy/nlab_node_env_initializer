#!/usr/bin/env bash
# Clean all tools installed by nlab-node-env-init for re-testing.
# Removes: corepack + pnpm cache, fnm, nrm, bun, and shell marker blocks.
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
NC='\033[0m'

info()  { echo -e "${GREEN}[clean]${NC} $1"; }
warn()  { echo -e "${YELLOW}[warn]${NC} $1"; }
fatal() { echo -e "${RED}[error]${NC} $1"; exit 1; }

# Resolve bun binary path (may not be in PATH yet)
BUN_BIN="${BUN_BIN:-$HOME/.bun/bin/bun}"

# ─── 1. corepack + pnpm cache ───────────────────────────────────────────────
info "Removing corepack (bun -g)..."
"$BUN_BIN" remove -g corepack 2>/dev/null || warn "corepack not found in bun global"

info "Removing corepack pnpm cache..."
rm -rf "$HOME/Library/Caches/node/corepack" 2>/dev/null || true
rm -rf "$HOME/.cache/node/corepack" 2>/dev/null || true

# ─── 2. nrm ──────────────────────────────────────────────────────────────────
info "Removing nrm (bun -g)..."
"$BUN_BIN" remove -g nrm 2>/dev/null || warn "nrm not found in bun global"

info "Removing nrm config (.nrmrc)..."
rm -f "$HOME/.nrmrc"

# ─── 3. fnm ──────────────────────────────────────────────────────────────────
info "Removing fnm..."
if command -v brew &>/dev/null; then
  brew uninstall fnm 2>/dev/null || warn "fnm not in brew"
fi
rm -rf "$HOME/.fnm"
# Also kill fnm multishell symlinks
rm -rf "$HOME/.local/state/fnm_multishells" 2>/dev/null || true

# ─── 4. bun ──────────────────────────────────────────────────────────────────
info "Removing bun..."
"$BUN_BIN" remove -g 2>/dev/null || true  # remove all global packages first
rm -rf "$HOME/.bun"

# ─── 5. Clean shell config marker blocks ─────────────────────────────────────
info "Cleaning nlab-node-env-init marker blocks from shell rcfiles..."

RCFILES=(
  "$HOME/.zshrc"
  "$HOME/.bashrc"
  "$HOME/.config/fish/config.fish"
)

for rcfile in "${RCFILES[@]}"; do
  [ -f "$rcfile" ] || continue
  # Remove marker blocks: from "# >>> nlab-node-env-init" to "# <<< nlab-node-env-init <<<"
  python3 - "$rcfile" <<'PY'
import sys
from pathlib import Path
p = Path(sys.argv[1])
content = p.read_text()
OPEN = '# >>> nlab-node-env-init'
CLOSE = '# <<< nlab-node-env-init <<<'
changed = False
while OPEN in content:
    start = content.index(OPEN)
    end = content.find(CLOSE, start)
    if end == -1:
        break
    end += len(CLOSE)
    # strip surrounding blank lines
    while start > 0 and content[start-1] == '\n':
        start -= 1
    while end < len(content) and content[end] == '\n':
        end += 1
    content = content[:start] + content[end:]
    changed = True
if changed:
    p.write_text(content)
    print(f"  cleaned: {p}")
PY
done

# ─── 6. Clean nvm (if exists, optional) ──────────────────────────────────────
if [ -d "$HOME/.nvm" ]; then
  warn "nvm found at ~/.nvm — remove manually if needed: rm -rf ~/.nvm"
fi

# ─── Done ────────────────────────────────────────────────────────────────────
info "All tools cleaned. Restart terminal or run 'exec $SHELL' to refresh PATH."
info "Verify: which bun fnm corepack nrm pnpm (should all be 'not found')"
