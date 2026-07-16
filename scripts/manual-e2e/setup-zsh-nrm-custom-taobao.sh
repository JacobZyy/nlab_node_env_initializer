#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib.sh"

require_command zsh
begin_case zsh-nrm-custom-taobao
prepare_fnm_maximal zsh
add_custom_taobao_conflict
print_inventory
enter_shell zsh
