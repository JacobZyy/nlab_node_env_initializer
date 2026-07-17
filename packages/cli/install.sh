#!/bin/sh
set -eu

INSTALL_DIR=${NLAB_INSTALL_DIR:-"$HOME/.local/bin"}
BIN_NAME=nlab-node-env-init
VERSION=${NLAB_VERSION:-2.0.2}

PROJECT_ROOT=
case "$0" in
  *install.sh)
    if [ -f "$0" ]; then
      PROJECT_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
    fi
    ;;
esac

if [ -n "$PROJECT_ROOT" ] && [ -f "$PROJECT_ROOT/Cargo.toml" ] && [ "${NLAB_FORCE_RELEASE:-}" != 1 ]; then
  WORKSPACE_ROOT=$(CDPATH= cd -- "$PROJECT_ROOT/../.." && pwd)
  cargo build --release --manifest-path "$PROJECT_ROOT/Cargo.toml"
  mkdir -p "$INSTALL_DIR"
  install -m 755 "$WORKSPACE_ROOT/target/release/$BIN_NAME" "$INSTALL_DIR/$BIN_NAME"
  printf '%s\n' "installed $BIN_NAME to $INSTALL_DIR/$BIN_NAME"
  exit 0
fi

: "${NLAB_RELEASE_BASE_URL:?set NLAB_RELEASE_BASE_URL, for example https://gitlab.zhuanspirit.com/zz-n-lab/nlab_node_env_initializer/-/raw/master/release}"

case "$(uname -s)/$(uname -m)" in
  Darwin/arm64) PLATFORM=darwin-arm64 ;;
  Darwin/x86_64) PLATFORM=darwin-x86_64 ;;
  Linux/aarch64) PLATFORM=linux-arm64 ;;
  Linux/x86_64) PLATFORM=linux-x86_64 ;;
  *) printf '%s\n' "unsupported platform: $(uname -s)/$(uname -m)" >&2; exit 1 ;;
esac

ARCHIVE="$BIN_NAME-$PLATFORM.tar.gz"
WORK_DIR=$(mktemp -d "${TMPDIR:-/tmp}/nlab-node-env-init.XXXXXX")
trap 'rm -rf "$WORK_DIR"' EXIT HUP INT TERM

download() {
  output=$1
  url=$2
  if [ -n "${NLAB_INSTALL_CA_CERT:-}" ]; then
    curl --cacert "$NLAB_INSTALL_CA_CERT" --fail --location --retry 3 --output "$output" "$url"
  else
    curl --fail --location --retry 3 --output "$output" "$url"
  fi
}

download "$WORK_DIR/$ARCHIVE" "$NLAB_RELEASE_BASE_URL/$VERSION/$ARCHIVE"
download "$WORK_DIR/$ARCHIVE.sha256" "$NLAB_RELEASE_BASE_URL/$VERSION/$ARCHIVE.sha256"

if command -v shasum >/dev/null 2>&1; then
  (cd "$WORK_DIR" && shasum -a 256 -c "$ARCHIVE.sha256")
elif command -v sha256sum >/dev/null 2>&1; then
  (cd "$WORK_DIR" && sha256sum -c "$ARCHIVE.sha256")
else
  printf '%s\n' 'need shasum or sha256sum to verify release archive' >&2
  exit 1
fi

tar -xzf "$WORK_DIR/$ARCHIVE" -C "$WORK_DIR"
mkdir -p "$INSTALL_DIR"
install -m 755 "$WORK_DIR/$BIN_NAME" "$INSTALL_DIR/$BIN_NAME"
printf '%s\n' "installed $BIN_NAME to $INSTALL_DIR/$BIN_NAME"
