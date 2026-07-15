#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="${NLAB_E2E_IMAGE:-oven/bun:1.3.14-debian}"

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo 'Docker daemon unavailable; Docker E2E requires a running daemon' >&2
  exit 1
fi

HOST_PROXY="${NLAB_E2E_PROXY:-${HTTPS_PROXY:-${HTTP_PROXY:-${ALL_PROXY:-}}}}"
CONTAINER_PROXY="$HOST_PROXY"
CONTAINER_PROXY="${CONTAINER_PROXY//127.0.0.1/host.docker.internal}"
CONTAINER_PROXY="${CONTAINER_PROXY//localhost/host.docker.internal}"
DOCKER_NETWORK_ARGS=(--add-host host.docker.internal:host-gateway)
if [ -n "$CONTAINER_PROXY" ]; then
  DOCKER_NETWORK_ARGS+=(
    -e "HTTP_PROXY=$CONTAINER_PROXY"
    -e "HTTPS_PROXY=$CONTAINER_PROXY"
    -e "ALL_PROXY=$CONTAINER_PROXY"
    -e "http_proxy=$CONTAINER_PROXY"
    -e "https_proxy=$CONTAINER_PROXY"
    -e "all_proxy=$CONTAINER_PROXY"
  )
fi
if [ -n "${NO_PROXY:-}" ]; then
  DOCKER_NETWORK_ARGS+=(-e "NO_PROXY=$NO_PROXY" -e "no_proxy=$NO_PROXY")
fi
if [ "${NLAB_E2E_PUBLIC_REGISTRY_DIAGNOSTIC:-0}" = 1 ]; then
  DOCKER_NETWORK_ARGS+=(-e NLAB_E2E_PUBLIC_REGISTRY_DIAGNOSTIC=1)
fi

docker run --rm -i -v "$ROOT:/workspace:ro" "$IMAGE" bash <<'CONTAINER'
# FIXTURE_BEGIN
set -euo pipefail
HOME="${NLAB_E2E_HOME:-/tmp/nlab-home}"
FAKE=/tmp/nlab-fake-bin
NLAB_CLI="${NLAB_CLI:-/workspace/src/index.ts}"
NLAB_BUN_BIN="${NLAB_BUN_BIN:-$(command -v bun)}"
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
  "$NLAB_BUN_BIN" "$NLAB_CLI" --non-interactive --mode conservative --nrm-provider node --yes
  first_hash=$(hash_file "$rc")
  "$NLAB_BUN_BIN" "$NLAB_CLI" --non-interactive --mode conservative --nrm-provider node --yes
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
"$NLAB_BUN_BIN" "$NLAB_CLI" bun >/tmp/old.out 2>/tmp/old.err
old_code=$?
set -e
test "$old_code" = 2
test ! -e /tmp/network-called

rc="$HOME/.config/fish/config.fish"
before=$(hash_file "$rc")
set +e
"$NLAB_BUN_BIN" "$NLAB_CLI" --non-interactive --mode conservative --nrm-provider node --yes >/tmp/network.out 2>/tmp/network.err
network_code=$?
set -e
after=$(hash_file "$rc")
test "$network_code" = 3
test "$before" = "$after"
echo 'isolated E2E passed: bash/zsh/fish, rerun, old-route rejection, network zero-mutation'
# FIXTURE_END
CONTAINER

docker run --rm -i \
  "${DOCKER_NETWORK_ARGS[@]}" \
  -v "$ROOT:/workspace:ro" \
  "$IMAGE" bash <<'AGGRESSIVE_CONTAINER'
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
apt-get update >/dev/null
apt-get install -y --no-install-recommends ca-certificates curl libatomic1 openssl xz-utils tar >/dev/null
HOST_BUN="$(command -v bun)"

assert_equal() {
  local actual=$1 expected=$2 label=$3
  if [ "$actual" != "$expected" ]; then
    printf 'assertion failed: %s actual=%s expected=%s\n' "$label" "$actual" "$expected" >&2
    exit 1
  fi
}

REGISTRY_MIRROR_PID=''
cleanup_registry_mirror() {
  if [ -n "$REGISTRY_MIRROR_PID" ]; then
    kill "$REGISTRY_MIRROR_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup_registry_mirror EXIT

if [ "${NLAB_E2E_PUBLIC_REGISTRY_DIAGNOSTIC:-0}" = 1 ]; then
  openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout /tmp/nlab-e2e-registry-ca.key \
    -out /tmp/nlab-e2e-registry-ca.crt \
    -days 1 \
    -subj '/CN=nlab E2E diagnostic CA' \
    -addext 'basicConstraints=critical,CA:TRUE' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign' >/dev/null 2>&1
  openssl req -newkey rsa:2048 -nodes \
    -keyout /tmp/nlab-e2e-registry.key \
    -out /tmp/nlab-e2e-registry.csr \
    -subj '/CN=rcnpm.zhuanspirit.com' >/dev/null 2>&1
  printf '%s\n' \
    'subjectAltName=DNS:rcnpm.zhuanspirit.com' \
    'basicConstraints=critical,CA:FALSE' \
    'keyUsage=critical,digitalSignature,keyEncipherment' \
    'extendedKeyUsage=serverAuth' > /tmp/nlab-e2e-registry.ext
  openssl x509 -req \
    -in /tmp/nlab-e2e-registry.csr \
    -CA /tmp/nlab-e2e-registry-ca.crt \
    -CAkey /tmp/nlab-e2e-registry-ca.key \
    -CAcreateserial \
    -out /tmp/nlab-e2e-registry.crt \
    -days 1 \
    -sha256 \
    -extfile /tmp/nlab-e2e-registry.ext >/dev/null 2>&1
  cp /tmp/nlab-e2e-registry-ca.crt /usr/local/share/ca-certificates/nlab-e2e-registry-ca.crt
  update-ca-certificates >/dev/null
  printf '127.0.0.1 rcnpm.zhuanspirit.com\n' >> /etc/hosts
  export NODE_EXTRA_CA_CERTS=/tmp/nlab-e2e-registry-ca.crt
  export NO_PROXY="${NO_PROXY:+$NO_PROXY,}rcnpm.zhuanspirit.com,127.0.0.1,localhost"
  export no_proxy="$NO_PROXY"
  cat > /tmp/nlab-e2e-registry.mjs <<'REGISTRY_MIRROR'
import { readFileSync } from 'node:fs'
import { createServer, request } from 'node:https'

const server = createServer({
  cert: readFileSync('/tmp/nlab-e2e-registry.crt'),
  key: readFileSync('/tmp/nlab-e2e-registry.key')
}, (incoming, outgoing) => {
  const headers = { ...incoming.headers, host: 'registry.npmmirror.com' }
  delete headers.authorization
  const upstream = request({
    headers,
    hostname: 'registry.npmmirror.com',
    method: incoming.method,
    path: incoming.url,
    port: 443
  }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers)
    response.pipe(outgoing)
  })
  upstream.on('error', (error) => {
    outgoing.writeHead(502, { 'content-type': 'text/plain' })
    outgoing.end(error.message)
  })
  incoming.pipe(upstream)
})

server.listen(443, '127.0.0.1')
REGISTRY_MIRROR
  "$HOST_BUN" /tmp/nlab-e2e-registry.mjs >/tmp/nlab-e2e-registry.log 2>&1 &
  REGISTRY_MIRROR_PID=$!
  registry_ready=0
  for _ in $(seq 1 50); do
    if curl --fail --silent --show-error https://rcnpm.zhuanspirit.com/ >/dev/null 2>&1; then
      registry_ready=1
      break
    fi
    sleep 0.2
  done
  if [ "$registry_ready" != 1 ]; then
    cat /tmp/nlab-e2e-registry.log >&2
    exit 1
  fi
  echo 'diagnostic only: rcnpm hostname is backed by registry.npmmirror.com inside this container'
fi

export HOME=/tmp/nlab-vite-plus-home
export SHELL=/bin/bash
rm -rf "$HOME"
mkdir -p "$HOME/.proto/bin" "$HOME/.proto/tools/node/20.11.0" /tmp/nlab-vite-plus-project
printf 'keep\n' > "$HOME/.proto/sentinel"
printf '[versions]\nnode = "20.11.0"\n' > "$HOME/.proto/.prototools"
cat > "$HOME/.proto/bin/proto" <<'PROTO'
#!/bin/sh
case "${1:-}" in
  --version) printf 'proto 0.52.1\n' ;;
  versions) printf '20.11.0\n' ;;
esac
PROTO
chmod +x "$HOME/.proto/bin/proto"
PROTO_NODE_ARCHIVE=node-v20.11.0-linux-arm64.tar.xz
curl --fail --location --silent --show-error \
  "https://npmmirror.com/mirrors/node/v20.11.0/$PROTO_NODE_ARCHIVE" \
  --output "/tmp/$PROTO_NODE_ARCHIVE"
curl --fail --location --silent --show-error \
  'https://npmmirror.com/mirrors/node/v20.11.0/SHASUMS256.txt' \
  --output /tmp/node-v20.11.0-SHASUMS256.txt
expected_proto_node_sha="$(awk -v file="$PROTO_NODE_ARCHIVE" '$2 == file { print $1 }' /tmp/node-v20.11.0-SHASUMS256.txt)"
actual_proto_node_sha="$(sha256sum "/tmp/$PROTO_NODE_ARCHIVE" | cut -d' ' -f1)"
test -n "$expected_proto_node_sha"
test "$actual_proto_node_sha" = "$expected_proto_node_sha"
tar -xJf "/tmp/$PROTO_NODE_ARCHIVE" --strip-components=1 -C "$HOME/.proto/tools/node/20.11.0"
cat > "$HOME/.bashrc" <<'RC'
# >>> nlab-node-env-init proto >>>
export PROTO_HOME="$HOME/.proto"
export PATH="$PROTO_HOME/shims:$PROTO_HOME/bin:$PATH"
# <<< nlab-node-env-init <<<
RC
PROJECT=/tmp/nlab-vite-plus-project
printf 'v14.21.3\n' > "$PROJECT/.nvmrc"
printf '{"name":"nlab-nvmrc-migration","private":true,"packageManager":"pnpm@7.4.1"}\n' > "$PROJECT/package.json"

(cd "$PROJECT" && "$HOST_BUN" /workspace/src/index.ts \
    --non-interactive \
    --mode aggressive \
    --global-provider vite-plus \
    --keep-old-env \
    --yes)

# shellcheck disable=SC1090
source "$HOME/.bashrc"
vp --version >/dev/null
test -x "$HOME/.vite-plus/bin/vp"
test "$(command -v node)" = "$HOME/.vite-plus/bin/node"
test "$(command -v pnpm)" = "$HOME/.vite-plus/bin/pnpm"
test "$(command -v nrm)" = "$HOME/.vite-plus/bin/nrm"
test -f "$HOME/.proto/sentinel"
test -f "$HOME/.proto/.prototools"
! grep -q 'nlab-node-env-init proto' "$HOME/.bashrc"
! printf '%s\n' "$PATH" | grep -q "$HOME/.proto"
test "$(cat "$PROJECT/.node-version")" = 14.21.3
test "$(cat "$PROJECT/.nvmrc")" = v14.21.3

FIXTURES=/tmp/nlab-vite-plus-fixtures
rm -rf "$FIXTURES"
mkdir -p \
  "$FIXTURES/node14" \
  "$FIXTURES/node16" \
  "$FIXTURES/node20" \
  "$FIXTURES/node22" \
  "$FIXTURES/node24" \
  "$FIXTURES/node24-latest"
printf '14.21.3\n' > "$FIXTURES/node14/.node-version"
printf '{"private":true,"packageManager":"pnpm@7.4.1"}\n' > "$FIXTURES/node14/package.json"
printf '16.19.0\n' > "$FIXTURES/node16/.node-version"
printf '{"private":true,"packageManager":"pnpm@7.4.1"}\n' > "$FIXTURES/node16/package.json"
printf '20.11.0\n' > "$FIXTURES/node20/.node-version"
printf '{"private":true,"devEngines":{"packageManager":{"name":"pnpm","version":"9.7.0"}}}\n' > "$FIXTURES/node20/package.json"
printf '22.21.0\n' > "$FIXTURES/node22/.node-version"
printf '{"private":true,"packageManager":"pnpm@10.12.4"}\n' > "$FIXTURES/node22/package.json"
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
check_context node20 20.11.0 9.7.0
check_context node22 22.21.0 10.12.4
check_context node24 24.15.0 10.12.4
check_context node14 14.21.3 7.4.1
check_context node24-latest 24.15.0 "$latest_pnpm"
printf '%s\n' "$latest_pnpm" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'
for fixture in node14 node16 node20 node22 node24; do
  test "$(cd "$FIXTURES/$fixture" && node -p 'process.arch')" = arm64
done

nrm --version >/dev/null
nrm_list="$(nrm ls)"
printf '%s\n' "$nrm_list" | grep -q 'https://rcnpm.zhuanspirit.com/'
printf '%s\n' "$nrm_list" | grep -q 'https://registry.npmmirror.com/'
vp env default 24.15.0
default_before="$($HOST_BUN -e 'const fs = require("node:fs"); console.log(JSON.parse(fs.readFileSync(process.env.HOME + "/.vite-plus/config.json", "utf8")).defaultNodeVersion)')"
test "$default_before" = 24.15.0
if command -v sha256sum >/dev/null 2>&1; then
  rc_before="$(sha256sum "$HOME/.bashrc" | cut -d' ' -f1)"
else
  rc_before="$(shasum -a 256 "$HOME/.bashrc" | cut -d' ' -f1)"
fi

(cd "$PROJECT" && "$HOST_BUN" /workspace/src/index.ts \
    --non-interactive \
    --mode aggressive \
    --global-provider vite-plus \
    --keep-old-env \
    --yes)

if command -v sha256sum >/dev/null 2>&1; then
  rc_after="$(sha256sum "$HOME/.bashrc" | cut -d' ' -f1)"
else
  rc_after="$(shasum -a 256 "$HOME/.bashrc" | cut -d' ' -f1)"
fi
assert_equal "$rc_after" "$rc_before" 'bashrc hash after rerun'
default_after="$($HOST_BUN -e 'const fs = require("node:fs"); console.log(JSON.parse(fs.readFileSync(process.env.HOME + "/.vite-plus/config.json", "utf8")).defaultNodeVersion)')"
assert_equal "$default_after" 24.15.0 'default Node after rerun'
assert_equal "$(command -v node)" "$HOME/.vite-plus/bin/node" 'node shim after rerun'
assert_equal "$(command -v pnpm)" "$HOME/.vite-plus/bin/pnpm" 'pnpm shim after rerun'
assert_equal "$(command -v nrm)" "$HOME/.vite-plus/bin/nrm" 'nrm shim after rerun'
test -f "$HOME/.proto/sentinel" || { echo 'assertion failed: proto sentinel after rerun' >&2; exit 1; }
! grep -q 'nlab-node-env-init proto' "$HOME/.bashrc" || { echo 'assertion failed: proto marker restored after rerun' >&2; exit 1; }
check_context node14 14.21.3 7.4.1
check_context node24-latest 24.15.0 "$latest_pnpm"

echo "real aggressive Vite+ E2E passed: matrix, latest, nvmrc, proto, nrm, rerun; latest pnpm=$latest_pnpm"
AGGRESSIVE_CONTAINER
