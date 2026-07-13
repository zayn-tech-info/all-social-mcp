#!/usr/bin/env bash
# Ensure Node 22 is first on PATH, then exec the given command.
# Usage (from repo root):
#   pnpm dev:api
#   ./scripts/with-node22.sh node -v
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REQUIRED_MAJOR=22

is_node22() {
  local bin="$1"
  [[ -x "$bin" ]] || return 1
  local ver
  ver="$("$bin" -p "process.versions.node" 2>/dev/null || true)"
  [[ "$ver" == ${REQUIRED_MAJOR}.* ]]
}

resolve_node22_bin_dir() {
  local candidates=()

  if [[ -n "${SOCIALMCP_NODE22_BIN:-}" ]]; then
    candidates+=("${SOCIALMCP_NODE22_BIN}")
  fi

  # Codex Desktop bundled runtime (common on this machine).
  candidates+=(
    "${HOME}/apps/codex-desktop-linux/codex-app/resources/node-runtime/bin"
    "/home/zayntechinfo/apps/codex-desktop-linux/codex-app/resources/node-runtime/bin"
  )

  # Already-correct node on PATH.
  if command -v node >/dev/null 2>&1; then
    candidates+=("$(dirname "$(command -v node)")")
  fi

  # fnm / nvm / mise common layouts (best-effort).
  if [[ -d "${HOME}/.fnm/node-versions" ]]; then
    local latest
    latest="$(ls -d "${HOME}/.fnm/node-versions"/v22*/installation/bin 2>/dev/null | sort -V | tail -1 || true)"
    [[ -n "$latest" ]] && candidates+=("$latest")
  fi
  if [[ -d "${HOME}/.nvm/versions/node" ]]; then
    local latest
    latest="$(ls -d "${HOME}/.nvm/versions/node"/v22*/bin 2>/dev/null | sort -V | tail -1 || true)"
    [[ -n "$latest" ]] && candidates+=("$latest")
  fi

  local dir
  for dir in "${candidates[@]}"; do
    [[ -n "$dir" ]] || continue
    if is_node22 "${dir}/node"; then
      printf '%s\n' "$dir"
      return 0
    fi
  done

  return 1
}

NODE22_BIN_DIR="$(resolve_node22_bin_dir || true)"
if [[ -z "${NODE22_BIN_DIR}" ]]; then
  cat >&2 <<EOF
[socialmcp] Node ${REQUIRED_MAJOR} is required (better-sqlite3 fails on Node 26+).

Set one of:
  export SOCIALMCP_NODE22_BIN="/path/to/node22/bin"
  # or install Node 22 via nvm/fnm/mise and ensure \`node -v\` is v22.x

Codex Desktop runtime (if installed):
  export SOCIALMCP_NODE22_BIN="${HOME}/apps/codex-desktop-linux/codex-app/resources/node-runtime/bin"
EOF
  exit 1
fi

export PATH="${NODE22_BIN_DIR}:${PATH}"

# Help nested tools find the repo root consistently.
export SOCIALMCP_ROOT="${ROOT}"

if [[ "${1:-}" == "-v" || "${1:-}" == "--print" ]]; then
  echo "[socialmcp] using $(command -v node) ($(node -v))"
  exit 0
fi

if [[ "$#" -eq 0 ]]; then
  echo "[socialmcp] using $(command -v node) ($(node -v))"
  echo "usage: $0 <command> [args...]"
  exit 1
fi

exec "$@"
