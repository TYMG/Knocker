#!/usr/bin/env bash
# Rehearse a busy league night against the live site: test teams log in, refresh, check in,
# join lines and post scores with photos, then a report of speed and errors.
#   ./scripts/league.sh demo          first: test teams sharing one PIN
#   ./scripts/loadtest.sh             then: 12 teams (24 phones) for 20 minutes
#   ./scripts/loadtest.sh --teams 20 --minutes 30
# Asks for the demo password, your admin password, the test teams' PIN and an authenticator
# code. Run it on a league night date. Details at the top of apps/split-flip-island/api/scripts/loadtest.ts.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/apps/split-flip-island/api"
[ -d node_modules ] || npm install
exec npx tsx scripts/loadtest.ts "$@"
