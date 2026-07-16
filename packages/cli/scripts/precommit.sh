#!/bin/sh
set -eu

CLI_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
REPO_ROOT=$(CDPATH= cd -- "$CLI_ROOT/../.." && pwd)

OUTPUT=$(sh "$CLI_ROOT/scripts/package-release.sh")
VERSION=$(sed -n 's/^version = "\([^"]*\)"$/\1/p' "$CLI_ROOT/Cargo.toml" | head -n 1)

case "$(uname -s)/$(uname -m)" in
  Darwin/arm64) PLATFORM=darwin-arm64 ;;
  Darwin/x86_64) PLATFORM=darwin-x86_64 ;;
  Linux/aarch64) PLATFORM=linux-arm64 ;;
  Linux/x86_64) PLATFORM=linux-x86_64 ;;
  *) printf '%s\n' "unsupported release platform: $(uname -s)/$(uname -m)" >&2; exit 1 ;;
esac

ARCHIVE="packages/cli/artifacts/$VERSION/nlab-node-env-init-$PLATFORM.tar.gz"
git -C "$REPO_ROOT" add -- "$ARCHIVE" "$ARCHIVE.sha256"
printf '%s\n' "$OUTPUT"
printf '%s\n' "staged $ARCHIVE and $ARCHIVE.sha256"
