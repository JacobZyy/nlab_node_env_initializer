#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
WORKSPACE_ROOT=$(CDPATH= cd -- "$ROOT/../.." && pwd)
VERSION=$(sed -n 's/^version = "\([^"]*\)"$/\1/p' "$ROOT/Cargo.toml" | head -n 1)
PLATFORM=${1:-}

if [ -z "$VERSION" ]; then
  printf '%s\n' 'cannot read package version from Cargo.toml' >&2
  exit 1
fi

if [ -z "$PLATFORM" ]; then
  case "$(uname -s)/$(uname -m)" in
    Darwin/arm64) PLATFORM=darwin-arm64 ;;
    Darwin/x86_64) PLATFORM=darwin-x86_64 ;;
    Linux/aarch64) PLATFORM=linux-arm64 ;;
    Linux/x86_64) PLATFORM=linux-x86_64 ;;
    *) printf '%s\n' "unsupported release platform: $(uname -s)/$(uname -m)" >&2; exit 1 ;;
  esac
fi

case "$PLATFORM" in
  darwin-arm64) RUST_TARGET=aarch64-apple-darwin ;;
  darwin-x86_64) RUST_TARGET=x86_64-apple-darwin ;;
  linux-arm64) RUST_TARGET=aarch64-unknown-linux-gnu ;;
  linux-x86_64) RUST_TARGET=x86_64-unknown-linux-gnu ;;
  *) printf '%s\n' "unsupported release platform label: $PLATFORM" >&2; exit 1 ;;
esac

cargo build --manifest-path "$ROOT/Cargo.toml" --release --target "$RUST_TARGET"
DEST="$WORKSPACE_ROOT/release/$VERSION"
mkdir -p "$DEST"
ARCHIVE="nlab-node-env-init-$PLATFORM.tar.gz"
ARCHIVE_TMP="$DEST/.$ARCHIVE.tmp.$$"
TAR_TMP="$DEST/.$ARCHIVE.tar.tmp.$$"
CHECKSUM_TMP="$DEST/.$ARCHIVE.sha256.tmp.$$"
trap 'rm -f "$ARCHIVE_TMP" "$TAR_TMP" "$CHECKSUM_TMP"' EXIT HUP INT TERM

tar -cf "$TAR_TMP" -C "$WORKSPACE_ROOT/target/$RUST_TARGET/release" nlab-node-env-init
gzip -n -c "$TAR_TMP" > "$ARCHIVE_TMP"
rm -f "$TAR_TMP"
mv "$ARCHIVE_TMP" "$DEST/$ARCHIVE"

if command -v shasum >/dev/null 2>&1; then
  HASH=$(shasum -a 256 "$DEST/$ARCHIVE" | awk '{print $1}')
else
  HASH=$(sha256sum "$DEST/$ARCHIVE" | awk '{print $1}')
fi

printf '%s  %s\n' "$HASH" "$ARCHIVE" > "$CHECKSUM_TMP"
mv "$CHECKSUM_TMP" "$DEST/$ARCHIVE.sha256"
trap - EXIT HUP INT TERM

printf '%s\n' "packaged $PLATFORM: $DEST/$ARCHIVE"
