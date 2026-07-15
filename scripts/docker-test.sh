#!/usr/bin/env bash
# Run the TypeScript source in a persistent Bun container.
# First run installs OS/project dependencies; later runs reuse container and volumes.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
CONTAINER="${NLAB_DOCKER_TEST_CONTAINER:-nlab-bun-test}"
IMAGE="${NLAB_DOCKER_TEST_IMAGE:-oven/bun:1-debian}"
HOME_VOLUME="${NLAB_DOCKER_TEST_HOME_VOLUME:-nlab-test-home}"
MODULES_VOLUME="${NLAB_DOCKER_TEST_MODULES_VOLUME:-nlab-src-node-modules}"
DEFAULT_PROXY="${NLAB_DOCKER_TEST_PROXY-http://host.docker.internal:7890}"
HTTP_PROXY_VALUE="${NLAB_DOCKER_TEST_HTTP_PROXY-$DEFAULT_PROXY}"
HTTPS_PROXY_VALUE="${NLAB_DOCKER_TEST_HTTPS_PROXY-$HTTP_PROXY_VALUE}"

if ! command -v docker >/dev/null 2>&1; then
  echo 'docker not found' >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo 'Docker daemon unavailable' >&2
  exit 1
fi

if ! docker container inspect "$CONTAINER" >/dev/null 2>&1; then
  docker run -d \
    --name "$CONTAINER" \
    --user root \
    -v "$ROOT:/workspace:ro" \
    -v "$MODULES_VOLUME:/workspace/node_modules" \
    -v "$HOME_VOLUME:/tmp/nlab-home" \
    -w /workspace \
    -e HOME=/tmp/nlab-home \
    -e SHELL=/bin/bash \
    -e HTTP_PROXY="$HTTP_PROXY_VALUE" \
    -e HTTPS_PROXY="$HTTPS_PROXY_VALUE" \
    "$IMAGE" \
    sleep infinity >/dev/null
elif [ "$(docker container inspect --format '{{.State.Running}}' "$CONTAINER")" != 'true' ]; then
  docker start "$CONTAINER" >/dev/null
fi

TTY_ARGS=(-i)
if [ -t 0 ] && [ -t 1 ]; then
  TTY_ARGS=(-it)
fi

docker exec "${TTY_ARGS[@]}" \
  -e HTTP_PROXY="$HTTP_PROXY_VALUE" \
  -e HTTPS_PROXY="$HTTPS_PROXY_VALUE" \
  "$CONTAINER" \
  bash -lc '
    set -euo pipefail

    if ! command -v curl >/dev/null 2>&1 ||
       ! command -v unzip >/dev/null 2>&1 ||
       ! command -v xz >/dev/null 2>&1 ||
       ! command -v git >/dev/null 2>&1 ||
       [ ! -e /etc/ssl/certs/ca-certificates.crt ]; then
      apt-get update
      DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        curl ca-certificates unzip xz-utils git
      rm -rf /var/lib/apt/lists/*
    fi

    dependency_hash="$(sha256sum package.json pnpm-lock.yaml | sha256sum | awk '\''{ print $1 }'\'')"
    stamp_file=node_modules/.nlab-docker-test-deps-hash
    if [ ! -f "$stamp_file" ] || [ "$(cat "$stamp_file")" != "$dependency_hash" ]; then
      bun install --no-save --registry=https://registry.npmmirror.com/
      printf "%s\\n" "$dependency_hash" > "$stamp_file"
    fi

    [ ! -f "$HOME/.bashrc" ] || source "$HOME/.bashrc"
    exec bun src/index.ts "$@"
  ' bash "$@"
