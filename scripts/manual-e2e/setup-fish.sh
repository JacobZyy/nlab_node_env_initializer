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
[ -n "$SCENARIO" ] || die '用法：setup-fish.sh <scenario> [--check|--no-shell]；可用 --list 查看场景'
ACTION="${2:-}"
[ "$ACTION" = '' ] || [ "$ACTION" = '--check' ] || [ "$ACTION" = '--no-shell' ] || die "未知参数：$ACTION"
[ "$#" -le 2 ] || die '参数过多'
if [ "$ACTION" = '--check' ]; then
  check_scenario_prerequisites fish "$SCENARIO"
  log "前置检查通过：fish / ${SCENARIO}（未修改 HOME）"
  exit 0
fi
prepare_scenario fish "$SCENARIO"

if [ "$ACTION" != '--no-shell' ]; then
  switch_shell fish
fi
