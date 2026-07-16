#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
PORT=${1:-8443}
CERT_DIR="$ROOT/.local-release"
CERT="$CERT_DIR/localhost.crt"
KEY="$CERT_DIR/localhost.key"
STATIC_ROOT="$ROOT/dist/static"

if [ ! -f "$STATIC_ROOT/index.html" ]; then
  printf '%s\n' 'dist missing; run corepack pnpm@10.12.4 build first' >&2
  exit 1
fi

mkdir -p "$CERT_DIR"
if [ ! -f "$CERT" ] || [ ! -f "$KEY" ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 7 \
    -keyout "$KEY" -out "$CERT" -subj '/CN=localhost' \
    -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
fi

exec python3 "$ROOT/packages/docs/scripts/serve-release.py" \
  --directory "$STATIC_ROOT" --port "$PORT" --cert "$CERT" --key "$KEY"
