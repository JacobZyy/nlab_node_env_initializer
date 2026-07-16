#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib.sh"

assert_safe_home
confirm_destructive
snapshot_environment
reset_vite_plus
log "完成；快照：$LATEST_SNAPSHOT"
