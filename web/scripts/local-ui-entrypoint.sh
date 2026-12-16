#!/bin/sh
set -eu

if [ -n "${NODE_OPTIONS:-}" ]; then
  printf '%s\n' 'local UI acceptance: BLOCKED: NODE_OPTIONS is not accepted for the browser runner' >&2
  exit 2
fi

exec node scripts/e2e.mjs "$@"
