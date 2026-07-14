#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
UPLOADS_DIR="$ROOT_DIR/public/uploads"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/hb-agent-uploads.XXXXXX")"
MOVED_UPLOADS="$TMP_DIR/uploads"
WRAPPER_BIN="$TMP_DIR/bin"

restore_uploads() {
  if [ -d "$MOVED_UPLOADS" ] && [ ! -e "$UPLOADS_DIR" ]; then
    mkdir -p "$(dirname "$UPLOADS_DIR")"
    mv "$MOVED_UPLOADS" "$UPLOADS_DIR"
  fi
  rm -rf "$TMP_DIR"
}

trap restore_uploads EXIT

rm -rf "$ROOT_DIR/.open-next"

if [ -d "$UPLOADS_DIR" ]; then
  mv "$UPLOADS_DIR" "$MOVED_UPLOADS"
fi

cd "$ROOT_DIR"
export CI="${CI:-true}"
REAL_PNPM="$(command -v pnpm || true)"
mkdir -p "$WRAPPER_BIN"
cat > "$WRAPPER_BIN/pnpm" <<EOF
#!/usr/bin/env bash
set -euo pipefail

if [ "\$#" -eq 1 ] && [ "\$1" = "build" ]; then
  exec "$ROOT_DIR/node_modules/.bin/next" build
fi

if [ -n "$REAL_PNPM" ]; then
  exec "$REAL_PNPM" "\$@"
fi

echo "pnpm is required for this command" >&2
exit 127
EOF
chmod +x "$WRAPPER_BIN/pnpm"

PATH="$WRAPPER_BIN:$PATH" "$ROOT_DIR/node_modules/.bin/opennextjs-cloudflare" build
