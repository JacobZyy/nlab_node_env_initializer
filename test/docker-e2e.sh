#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="${NLAB_E2E_IMAGE:-node:22-bookworm-slim}"
pnpm --dir "$ROOT" build

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Docker daemon unavailable; running the identical fixture under an isolated local HOME" >&2
  awk '/^# FIXTURE_BEGIN$/{copy=1;next}/^# FIXTURE_END$/{copy=0}copy' "$0" | NLAB_CLI="$ROOT/dist/index.mjs" NLAB_NODE_BIN="$(command -v node)" NLAB_E2E_HOME="$(mktemp -d)/home" bash
  exit $?
fi

docker run --rm -i -v "$ROOT/dist:/cli:ro" "$IMAGE" bash <<'CONTAINER'
# FIXTURE_BEGIN
set -euo pipefail
HOME="${NLAB_E2E_HOME:-/tmp/nlab-home}"
FAKE=/tmp/nlab-fake-bin
NLAB_CLI="${NLAB_CLI:-/cli/index.mjs}"
NLAB_NODE_BIN="${NLAB_NODE_BIN:-$(command -v node)}"
export HOME SHELL=/bin/bash PATH="$FAKE:/usr/local/bin:/usr/bin:/bin"
rm -rf "$HOME" "$FAKE"
mkdir -p "$HOME" "$FAKE"

cat >"$FAKE/curl" <<'SH'
#!/bin/sh
printf '\n__NLAB_PROBE__200|https://fixture.invalid/|0.001'
SH
cat >"$FAKE/npm" <<'SH'
#!/bin/sh
if [ "${1:-}" = --version ]; then echo 10.0.0; exit 0; fi
prefix= previous=
for arg in "$@"; do
  if [ "$previous" = --prefix ]; then prefix=$arg; fi
  previous=$arg
done
if [ -n "$prefix" ]; then
  mkdir -p "$prefix/node_modules/pnpm"
  printf '{"packages":{"":{},"node_modules/pnpm":{"version":"1","resolved":"https://fixture.invalid/pnpm.tgz","integrity":"sha512-fixture"}}}\n' >"$prefix/package-lock.json"
fi
SH
cat >"$FAKE/fnm" <<'SH'
#!/bin/sh
if [ "${1:-}" = --version ]; then echo 'fnm 1.39.0'; exit 0; fi
if [ "${1:-}" = list ]; then
  printf '* v14.21.3\n* v16.19.0\n* v20.11.0\n* v22.21.0\n* v24.15.0 default\n'
  exit 0
fi
if [ "${1:-}" = env ]; then echo ':'; exit 0; fi
if [ "${1:-}" = exec ]; then
  version=$3
  shift 4
  command=${1:-}; shift || true
  case "$command $*" in
    'which node') echo "/fixture/node-$version/bin/node" ;;
    'which pnpm') echo "/fixture/node-$version/bin/pnpm" ;;
    'which pnpx') echo "/fixture/node-$version/bin/pnpx" ;;
    'which corepack') exit 1 ;;
    'node --version') echo "v$version" ;;
    'pnpm --version') case "$version" in 14.21.3|16.19.0) echo 7.4.1;; 20.11.0) echo 9.7.0;; *) echo 10.12.4;; esac ;;
    'nrm --version') echo 1.3.1 ;;
    'nrm ls') printf '  zz ----- https://rcnpm.zhuanspirit.com/\n  taobao ----- https://registry.npmmirror.com/\n* custom ----- https://example.invalid/\n' ;;
    *) exit 0 ;;
  esac
fi
SH
cat >"$FAKE/nrm" <<'SH'
#!/bin/sh
echo 1.3.1
SH
cat >"$FAKE/zsh" <<'SH'
#!/bin/sh
grep -q 'nlab-node-env-init fnm' "$NLAB_RCFILE"
SH
cat >"$FAKE/fish" <<'SH'
#!/bin/sh
grep -q 'nlab-node-env-init fnm' "$NLAB_RCFILE"
SH
chmod +x "$FAKE"/*

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

run_shell() {
  case "$1" in
    bash) export SHELL=/bin/bash; rc="$HOME/.bashrc" ;;
    zsh) export SHELL="$FAKE/zsh"; rc="$HOME/.zshrc" ;;
    fish) export SHELL="$FAKE/fish"; rc="$HOME/.config/fish/config.fish"; mkdir -p "$(dirname "$rc")" ;;
  esac
  : >"$rc"
  "$NLAB_NODE_BIN" "$NLAB_CLI" --non-interactive --mode conservative --nrm-provider node --yes
  first_hash=$(hash_file "$rc")
  "$NLAB_NODE_BIN" "$NLAB_CLI" --non-interactive --mode conservative --nrm-provider node --yes
  second_hash=$(hash_file "$rc")
  test "$first_hash" = "$second_hash"
  test "$(grep -c 'nlab-node-env-init fnm >>>' "$rc")" = 1
}
run_shell bash
run_shell zsh
run_shell fish

cat >"$FAKE/curl" <<'SH'
#!/bin/sh
touch /tmp/network-called
exit 60
SH
chmod +x "$FAKE/curl"
rm -f /tmp/network-called
set +e
"$NLAB_NODE_BIN" "$NLAB_CLI" bun >/tmp/old.out 2>/tmp/old.err
old_code=$?
set -e
test "$old_code" = 2
test ! -e /tmp/network-called

rc="$HOME/.config/fish/config.fish"
before=$(hash_file "$rc")
set +e
"$NLAB_NODE_BIN" "$NLAB_CLI" --non-interactive --mode conservative --nrm-provider node --yes >/tmp/network.out 2>/tmp/network.err
network_code=$?
set -e
after=$(hash_file "$rc")
test "$network_code" = 3
test "$before" = "$after"
echo 'isolated E2E passed: bash/zsh/fish, rerun, old-route rejection, network zero-mutation'
# FIXTURE_END
CONTAINER

if [ "${NLAB_E2E_AGGRESSIVE:-0}" != 1 ]; then
  echo 'real Vite+ aggressive E2E skipped; run with NLAB_E2E_AGGRESSIVE=1 when zz/npmmirror are reachable'
  exit 0
fi

docker run --rm -i \
  -e HTTP_PROXY="${HTTP_PROXY:-}" \
  -e HTTPS_PROXY="${HTTPS_PROXY:-}" \
  -e ALL_PROXY="${ALL_PROXY:-}" \
  -e NO_PROXY="${NO_PROXY:-}" \
  -v "$ROOT/dist:/cli:ro" \
  "$IMAGE" bash <<'AGGRESSIVE_CONTAINER'
set -euo pipefail

apt-get update >/dev/null
apt-get install -y --no-install-recommends ca-certificates curl xz-utils >/dev/null

export HOME=/tmp/nlab-vite-plus-home
export SHELL=/bin/bash
rm -rf "$HOME"
mkdir -p "$HOME/.proto"
printf 'keep\n' > "$HOME/.proto/sentinel"
cat > "$HOME/.bashrc" <<'RC'
# >>> nlab-node-env-init proto >>>
export PROTO_HOME="$HOME/.proto"
export PATH="$PROTO_HOME/shims:$PROTO_HOME/bin:$PATH"
# <<< nlab-node-env-init <<<
RC

node /cli/index.mjs \
  --non-interactive \
  --mode aggressive \
  --global-provider vite-plus \
  --keep-old-env \
  --yes

# shellcheck disable=SC1090
source "$HOME/.bashrc"
test "$(command -v vp)" = "$HOME/.vite-plus/bin/vp"
test "$(command -v node)" = "$HOME/.vite-plus/bin/node"
test "$(command -v pnpm)" = "$HOME/.vite-plus/bin/pnpm"
test -f "$HOME/.proto/sentinel"
! grep -q 'nlab-node-env-init proto' "$HOME/.bashrc"

FIXTURES=/tmp/nlab-vite-plus-fixtures
rm -rf "$FIXTURES"
mkdir -p "$FIXTURES/node14" "$FIXTURES/node16" "$FIXTURES/node24" "$FIXTURES/node24-latest"
printf '14.21.3\n' > "$FIXTURES/node14/.node-version"
printf '{"private":true,"packageManager":"pnpm@7.4.1"}\n' > "$FIXTURES/node14/package.json"
printf '16.19.0\n' > "$FIXTURES/node16/.node-version"
printf '{"private":true,"packageManager":"pnpm@7.4.1"}\n' > "$FIXTURES/node16/package.json"
printf '24.15.0\n' > "$FIXTURES/node24/.node-version"
printf '{"private":true,"packageManager":"pnpm@10.12.4"}\n' > "$FIXTURES/node24/package.json"
printf '24.15.0\n' > "$FIXTURES/node24-latest/.node-version"
printf '{"private":true}\n' > "$FIXTURES/node24-latest/package.json"

check_context() {
  local fixture=$1 expected_node=$2 expected_pnpm=$3
  test "$(cd "$FIXTURES/$fixture" && node --version)" = "v$expected_node"
  test "$(cd "$FIXTURES/$fixture" && pnpm --version)" = "$expected_pnpm"
  test "$(cd "$FIXTURES/$fixture" && command -v node)" = "$HOME/.vite-plus/bin/node"
  test "$(cd "$FIXTURES/$fixture" && command -v pnpm)" = "$HOME/.vite-plus/bin/pnpm"
}

latest_pnpm=$(cd "$FIXTURES/node24-latest" && pnpm --version)
check_context node14 14.21.3 7.4.1
check_context node16 16.19.0 7.4.1
check_context node24 24.15.0 10.12.4
check_context node14 14.21.3 7.4.1
check_context node24-latest 24.15.0 "$latest_pnpm"
nrm --version >/dev/null

echo "real aggressive Vite+ E2E passed; latest pnpm=$latest_pnpm"
AGGRESSIVE_CONTAINER
