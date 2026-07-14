#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib.sh"

if [ "${1:-}" = '--list' ] || [ "${1:-}" = '--help' ] || [ "${1:-}" = '-h' ]; then
  list_scenarios
  exit 0
fi

SCENARIO="${1:-}"
[ -n "$SCENARIO" ] || die '用法：setup-fish.sh <scenario> [--no-shell]；可用 --list 查看场景'
NO_SHELL="${2:-}"
[ "$NO_SHELL" = '' ] || [ "$NO_SHELL" = '--no-shell' ] || die "未知参数：$NO_SHELL"
[ "$#" -le 2 ] || die '参数过多'
prepare_scenario fish "$SCENARIO"

if [ "$NO_SHELL" != '--no-shell' ]; then
  switch_shell fish
fi
