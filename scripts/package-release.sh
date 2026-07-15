#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
VERSION=$(sed -n 's/^version = "\([^"]*\)"$/\1/p' "$ROOT/Cargo.toml" | head -n 1)
BASE_URL=${1:?usage: scripts/package-release.sh https://host/nlab-node-env-init/releases [darwin-arm64|darwin-x86_64|linux-arm64|linux-x86_64]}
PLATFORM=${2:-}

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
DEST="$ROOT/release-site/nlab-node-env-init/releases/$VERSION"
mkdir -p "$DEST" "$ROOT/release-site/nlab-node-env-init"
ARCHIVE="nlab-node-env-init-$PLATFORM.tar.gz"
tar -czf "$DEST/$ARCHIVE" -C "$ROOT/target/$RUST_TARGET/release" nlab-node-env-init

if command -v shasum >/dev/null 2>&1; then
  (cd "$DEST" && shasum -a 256 "$ARCHIVE" > "$ARCHIVE.sha256")
else
  (cd "$DEST" && sha256sum "$ARCHIVE" > "$ARCHIVE.sha256")
fi

BASE_URL_ESCAPED=$(printf '%s' "$BASE_URL" | sed 's|[&|]|\\&|g')
sed "s|__NLAB_RELEASE_BASE_URL__|$BASE_URL_ESCAPED|g" "$ROOT/release/install.sh.in" > "$ROOT/release-site/nlab-node-env-init/install.sh"
chmod 755 "$ROOT/release-site/nlab-node-env-init/install.sh"
printf '%s\n' "release site ready: $ROOT/release-site/nlab-node-env-init"
