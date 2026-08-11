#!/usr/bin/env bash
# Start SocialMCP on Fly.io: migrate → MCP HTTP (loopback) → worker → API (public, proxies /mcp).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export SOCIALMCP_ROOT="${SOCIALMCP_ROOT:-$ROOT}"
export NODE_ENV="${NODE_ENV:-production}"
export PORT="${PORT:-8080}"
export DATABASE_URL="${DATABASE_URL:-file:/data/socialmcp.db}"
export MCP_HTTP_PORT="${MCP_HTTP_PORT:-3334}"

if [[ ! -d /data ]]; then
  echo "[socialmcp] warning: /data is missing — mount a Fly volume there for durable SQLite" >&2
fi

mkdir -p "$(dirname "${DATABASE_URL#file:}")" 2>/dev/null || true

echo "[socialmcp] migrating database (${DATABASE_URL})..." >&2
pnpm --filter @socialmcp/database migrate

echo "[socialmcp] starting MCP HTTP on 127.0.0.1:${MCP_HTTP_PORT}..." >&2
node apps/mcp-server/dist/http.js &
MCP_PID=$!

echo "[socialmcp] starting worker (supervised)..." >&2
(
  while true; do
    node apps/worker/dist/index.js
    code=$?
    echo "[socialmcp] worker exited with ${code}; restarting in 2s..." >&2
    sleep 2
  done
) &
WORKER_SUPERVISOR_PID=$!

shutdown() {
  echo "[socialmcp] shutting down..." >&2
  kill "$WORKER_SUPERVISOR_PID" "$MCP_PID" 2>/dev/null || true
  # Best-effort: stop any leftover worker child
  pkill -P "$WORKER_SUPERVISOR_PID" 2>/dev/null || true
  wait "$WORKER_SUPERVISOR_PID" 2>/dev/null || true
  wait "$MCP_PID" 2>/dev/null || true
}
trap shutdown EXIT INT TERM

# Brief wait so loopback MCP is accepting before API is public.
for _ in $(seq 1 25); do
  if (echo >/dev/tcp/127.0.0.1/"${MCP_HTTP_PORT}") >/dev/null 2>&1; then
    break
  fi
  sleep 0.2
done

echo "[socialmcp] starting api on port ${PORT} (proxies /mcp → 127.0.0.1:${MCP_HTTP_PORT})..." >&2
exec node apps/api/dist/index.js
