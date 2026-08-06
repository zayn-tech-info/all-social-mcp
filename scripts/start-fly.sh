#!/usr/bin/env bash
# Start SocialMCP API + worker on Fly.io (shared SQLite volume).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export SOCIALMCP_ROOT="${SOCIALMCP_ROOT:-$ROOT}"
export NODE_ENV="${NODE_ENV:-production}"
export PORT="${PORT:-8080}"
export DATABASE_URL="${DATABASE_URL:-file:/data/socialmcp.db}"

if [[ ! -d /data ]]; then
  echo "[socialmcp] warning: /data is missing — mount a Fly volume there for durable SQLite" >&2
fi

mkdir -p "$(dirname "${DATABASE_URL#file:}")" 2>/dev/null || true

echo "[socialmcp] migrating database (${DATABASE_URL})..." >&2
pnpm --filter @socialmcp/database migrate

echo "[socialmcp] starting worker..." >&2
node apps/worker/dist/index.js &
WORKER_PID=$!

shutdown() {
  echo "[socialmcp] shutting down..." >&2
  kill "$WORKER_PID" 2>/dev/null || true
  wait "$WORKER_PID" 2>/dev/null || true
}
trap shutdown EXIT INT TERM

echo "[socialmcp] starting api on port ${PORT}..." >&2
exec node apps/api/dist/index.js
