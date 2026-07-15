#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib.sh"

VP_HOME="${VP_HOME:-$HOME/.vite-plus}"
FIXTURES="$STATE_ROOT/fixtures"
export VP_HOME PATH="$VP_HOME/bin:$PATH"

assert_path() {
  local command_name="$1"
  local expected="$2"
  local actual
  actual="$(command -v "$command_name" || true)"
  [ "$actual" = "$expected" ] || die "$command_name 路径错误：${actual:-missing}；期望 $expected"
}

fixture_node_version() {
  local fixture="$1"
  (cd "$FIXTURES/$fixture" && "$VP_HOME/bin/node" --version) | sed 's/^v//'
}

fixture_pnpm_version() {
  local fixture="$1"
  (cd "$FIXTURES/$fixture" && "$VP_HOME/bin/pnpm" --version)
}

check_fixture() {
  local fixture="$1"
  local expected_node="$2"
  local expected_pnpm="$3"
  local actual_node actual_pnpm
  actual_node="$(fixture_node_version "$fixture")"
  actual_pnpm="$(fixture_pnpm_version "$fixture")"
  [ "$actual_node" = "$expected_node" ] \
    || die "$fixture Node=$actual_node；期望 $expected_node"
  [ "$actual_pnpm" = "$expected_pnpm" ] \
    || die "$fixture pnpm=$actual_pnpm；期望 $expected_pnpm"
}

assert_path vp "$VP_HOME/bin/vp"
assert_path node "$VP_HOME/bin/node"
assert_path pnpm "$VP_HOME/bin/pnpm"
assert_path nrm "$VP_HOME/bin/nrm"
[ -x "$VP_HOME/bin/vp" ] || die "Vite+ 不可执行：$VP_HOME/bin/vp"
[ -d "$HOME/.proto" ] || die 'legacy .proto 目录丢失'

proto_init_found=0
for rcfile in "$HOME/.zshrc" "$HOME/.config/fish/config.fish"; do
  if [ -f "$rcfile" ] && grep -q 'nlab-node-env-init proto' "$rcfile"; then
    proto_init_found=1
  fi
done
[ "$proto_init_found" = 1 ] || die 'legacy proto shell 初始化丢失'

[ -f "$FIXTURES/nvmrc-migration/.node-version" ] || die 'nvmrc-migration 尚未生成 .node-version；请从该 fixture 执行产品 CLI'
[ "$(sed 's/^v//' "$FIXTURES/nvmrc-migration/.node-version")" = "$NODE_14" ] \
  || die 'nvmrc-migration .node-version 不匹配'

default_pnpm="$(fixture_pnpm_version node24-default)"
printf '%s\n' "$default_pnpm" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' \
  || die "node24-default pnpm 不是 exact SemVer：$default_pnpm"

check_fixture node14 "$NODE_14" "$PNPM_14"
check_fixture node16 "$NODE_16" "$PNPM_16"
check_fixture node20 "$NODE_20" "$PNPM_20"
check_fixture node22 "$NODE_22" "$PNPM_22"
check_fixture node24 "$NODE_24" "$PNPM_24"
check_fixture node14 "$NODE_14" "$PNPM_14"
check_fixture node24-default "$NODE_24" "$default_pnpm"

if [ "$(uname -s)-$(uname -m)" = 'Darwin-arm64' ]; then
  for fixture in node14 node16 node20 node22 node24; do
    architecture="$(cd "$FIXTURES/$fixture" && "$VP_HOME/bin/node" -p 'process.arch')"
    expected='arm64'
    [ "$fixture" != 'node14' ] || expected='x64'
    [ "$architecture" = "$expected" ] \
      || die "$fixture process.arch=$architecture；期望 $expected"
  done
fi

"$VP_HOME/bin/nrm" --version >/dev/null
log "Vite+ 真机验证通过；default pnpm=$default_pnpm"
