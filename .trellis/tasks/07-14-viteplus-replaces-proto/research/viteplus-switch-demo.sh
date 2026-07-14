#!/usr/bin/env bash

set -euo pipefail

TASK_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
FIXTURES_DIR="$TASK_DIR/research/fixtures"
DEMO_ROOT=${DEMO_ROOT:-/tmp/nlab-vp-capability-demo}
VP_VERSION=${VP_VERSION:-0.2.4}
VP_HOME=${VP_HOME:-$DEMO_ROOT/home/.vite-plus}
VP_NODE_DIST_MIRROR=${VP_NODE_DIST_MIRROR:-https://npmmirror.com/mirrors/node}
NPM_CONFIG_REGISTRY=${NPM_CONFIG_REGISTRY:-https://registry.npmjs.org}

export HOME="$DEMO_ROOT/home"
export VP_HOME
export VP_NODE_DIST_MIRROR
export NPM_CONFIG_REGISTRY
export CI=true
export PATH="$VP_HOME/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

mkdir -p "$HOME"

if [[ ! -x "$VP_HOME/bin/vp" ]]; then
  installer="$DEMO_ROOT/install-vite-plus.sh"
  curl --fail --silent --show-error --location https://vite.plus --output "$installer"
  VP_VERSION="$VP_VERSION" VP_NODE_MANAGER=yes bash "$installer"
fi

vp env setup --refresh >/dev/null
vp env default 24.15.0 >/dev/null
vp install -g pnpm@latest --node 24.15.0 >/dev/null

assert_equal() {
  local label=$1
  local expected=$2
  local actual=$3
  if [[ "$actual" != "$expected" ]]; then
    printf 'FAIL %s: expected %s, got %s\n' "$label" "$expected" "$actual" >&2
    exit 1
  fi
  printf 'PASS %s: %s\n' "$label" "$actual"
}

bootstrap_node14_x64_on_apple_silicon() {
  if [[ $(uname -s) != Darwin || $(uname -m) != arm64 ]]; then
    return
  fi

  local node14_runtime="$VP_HOME/js_runtime/node/14.21.3/bin/node"
  if [[ -x "$node14_runtime" ]] && [[ $("$node14_runtime" -p process.arch) == x64 ]]; then
    return
  fi

  local bootstrap_root="$DEMO_ROOT/vp-x64-bootstrap"
  local registry=${NPM_CONFIG_REGISTRY%/}
  local package_url=${VP_X64_CLI_URL:-"$registry/@voidzero-dev/vite-plus-cli-darwin-x64/-/vite-plus-cli-darwin-x64-$VP_VERSION.tgz"}

  rm -rf "$bootstrap_root"
  mkdir -p "$bootstrap_root/package" "$bootstrap_root/shim"
  curl --fail --silent --show-error --location "$package_url" --output "$bootstrap_root/vp-x64.tgz"
  tar -xzf "$bootstrap_root/vp-x64.tgz" -C "$bootstrap_root/package" --strip-components=1
  cp "$bootstrap_root/package/vp" "$bootstrap_root/shim/node"
  chmod +x "$bootstrap_root/shim/node"

  (
    cd "$FIXTURES_DIR/node14-pnpm7"
    PATH="$bootstrap_root/shim:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
      arch -x86_64 "$bootstrap_root/shim/node" --version >/dev/null
  )

  assert_equal "node14 bootstrap arch" x64 "$("$node14_runtime" -p process.arch)"
}

check_context() {
  local fixture=$1
  local expected_node=$2
  local expected_pnpm=$3
  local node_version pnpm_version node_path pnpm_path

  node_version=$(cd "$FIXTURES_DIR/$fixture" && node --version)
  pnpm_version=$(cd "$FIXTURES_DIR/$fixture" && pnpm --version)
  node_path=$(cd "$FIXTURES_DIR/$fixture" && command -v node)
  pnpm_path=$(cd "$FIXTURES_DIR/$fixture" && command -v pnpm)

  assert_equal "$fixture node" "v$expected_node" "$node_version"
  assert_equal "$fixture pnpm" "$expected_pnpm" "$pnpm_version"
  assert_equal "$fixture node shim" "$VP_HOME/bin/node" "$node_path"
  assert_equal "$fixture pnpm shim" "$VP_HOME/bin/pnpm" "$pnpm_path"
}

bootstrap_node14_x64_on_apple_silicon

latest_pnpm=$(cd "$FIXTURES_DIR/node24-latest-pnpm" && pnpm --version)

check_context node14-pnpm7 14.21.3 7.4.1
check_context node16-pnpm7 16.19.0 7.4.1
check_context node24-pnpm10 24.15.0 10.12.4
check_context node14-pnpm7 14.21.3 7.4.1
check_context node24-latest-pnpm 24.15.0 "$latest_pnpm"

if [[ $(uname -s) == Darwin && $(uname -m) == arm64 ]]; then
  assert_equal "node14 runtime arch" x64 "$("$VP_HOME/js_runtime/node/14.21.3/bin/node" -p process.arch)"
  assert_equal "node16 runtime arch" arm64 "$("$VP_HOME/js_runtime/node/16.19.0/bin/node" -p process.arch)"
  assert_equal "node24 runtime arch" arm64 "$("$VP_HOME/js_runtime/node/24.15.0/bin/node" -p process.arch)"
fi

printf 'PASS round-trip latest pnpm: %s\n' "$latest_pnpm"
printf 'DEMO_ROOT=%s\n' "$DEMO_ROOT"
