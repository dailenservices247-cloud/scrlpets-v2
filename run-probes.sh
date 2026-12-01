#!/usr/bin/env bash
# run-probes.sh — executes every supabase/probes/*.probe.sql and reports the result.
#
# The probes test the SQL money layer: RLS, role grants, settlement splits,
# payout/refund queues, notifications, and search privacy invariants.
# Every probe wraps in begin/…/rollback and writes nothing.
#
# Usage:
#   ./run-probes.sh                                      # auto-discovers dev ref from supabase/.temp/project-ref or .env.local
#   PROBE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=... ./run-probes.sh
set -uo pipefail
cd "$(dirname "$0")"

resolve_project_ref() {
  if [[ -n "${PROBE_PROJECT_REF:-}" ]]; then
    printf '%s\n' "$PROBE_PROJECT_REF"
    return
  fi
  if [[ -f "supabase/.temp/project-ref" ]]; then
    tr -d '[:space:]' < "supabase/.temp/project-ref"
    echo ""
    return
  fi
  if [[ -f ".env.local" ]]; then
    sed -n 's|^NEXT_PUBLIC_SUPABASE_URL=https://\([^.]*\)\.supabase\.co.*|\1|p' ".env.local" | head -n 1 | tr -d '[:space:]'
    return
  fi
}

PROJECT_REF="$(resolve_project_ref)"
if [[ -z "${PROJECT_REF:-}" ]]; then
  echo "FAIL  no Supabase target ref resolved."
  echo "      Set PROBE_PROJECT_REF=<ref> or configure NEXT_PUBLIC_SUPABASE_URL in .env.local."
  exit 1
fi

API="https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query"

TOKEN="${SUPABASE_ACCESS_TOKEN:-}"
if [[ -z "${TOKEN:-}" ]] && command -v security >/dev/null 2>&1; then
  PKG_NAME="$(node -p "require('./package.json').name" 2>/dev/null || echo "scrlpets-v2")"
  KEYCHAIN_SVC="${PROBE_KEYCHAIN_SERVICE:-${PKG_NAME}-supabase-token}"
  KEYCHAIN_ACCT="${PROBE_KEYCHAIN_ACCT:-${USER:-}}"
  if [[ -n "$KEYCHAIN_ACCT" ]]; then
    TOKEN=$(security find-generic-password -s "$KEYCHAIN_SVC" -a "$KEYCHAIN_ACCT" -w 2>/dev/null || true)
  fi
  if [[ -z "${TOKEN:-}" ]]; then
    TOKEN=$(security find-generic-password -s "$KEYCHAIN_SVC" -w 2>/dev/null || true)
  fi
fi

if [[ -z "${TOKEN:-}" ]]; then
  echo "FAIL  no Supabase access token (SUPABASE_ACCESS_TOKEN or local keychain)."
  echo "      The probes cannot run, so this refuses to report success."
  exit 1
fi

shopt -s nullglob
PROBES=(supabase/probes/*.probe.sql)
if [[ ${#PROBES[@]} -eq 0 ]]; then
  echo "FAIL  no probes found under supabase/probes/ — expected at least one."
  exit 1
fi

declare -a RESULTS=()
FAILED=0
TOTAL_ASSERTIONS=0

echo "Running ${#PROBES[@]} probes against ${PROJECT_REF}"
echo ""

for file in "${PROBES[@]}"; do
  name=$(basename "$file" .probe.sql)
  t0=$(date +%s)

  sql=$(cat "$file")
  payload=$(node -e 'process.stdout.write(JSON.stringify({query: process.argv[1]}))' -- "$sql")

  response=$(curl -sS -w "\n%{http_code}" -X POST "$API" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary "$payload" 2>&1) || {
    echo "FAIL  $name — curl error: $response"
    RESULTS+=("FAIL  $name — curl error")
    FAILED=1
    continue
  }

  http_code=$(printf '%s\n' "$response" | tail -n1)
  body=$(printf '%s\n' "$response" | sed '$d')
  elapsed=$(( $(date +%s) - t0 ))

  if [[ "$http_code" -lt 200 || "$http_code" -ge 300 ]]; then
    err_msg=$(node -e '
      try { const d = JSON.parse(process.argv[1]); console.log(d.message || d.error || process.argv[1]); }
      catch { console.log(process.argv[1]); }
    ' "$body")
    echo "FAIL  $name  (${elapsed}s) — HTTP $http_code: $err_msg"
    RESULTS+=("FAIL  $name  (${elapsed}s) — $err_msg")
    FAILED=1
    continue
  fi

  parsed=$(node -e '
    const d = JSON.parse(process.argv[1]);
    if (!Array.isArray(d) || d.length === 0) { console.log("NO_ROWS"); process.exit(0); }
    const msgs = d.map(r => (r && typeof r === "object" ? Object.values(r)[0] : r)).filter(Boolean);
    const lines = msgs.flatMap(m => String(m).split(/\r?\n/)).map(s => s.trim()).filter(Boolean);
    if (lines.length === 0) { console.log("EMPTY_MSG"); process.exit(0); }
    console.log("OK:" + lines.length);
  ' "$body") || {
    echo "FAIL  $name  (${elapsed}s) — unexpected response shape: $body"
    RESULTS+=("FAIL  $name  (${elapsed}s) — unparseable response")
    FAILED=1
    continue
  }

  case "$parsed" in
    NO_ROWS|EMPTY_MSG)
      echo "FAIL  $name  (${elapsed}s) — probe returned no assertion output (silent skip blocked)"
      RESULTS+=("FAIL  $name  (${elapsed}s) — returned 0 assertions")
      FAILED=1
      ;;
    OK:*)
      count=${parsed#OK:}
      TOTAL_ASSERTIONS=$(( TOTAL_ASSERTIONS + count ))
      RESULTS+=("PASS  $name  ($count assertions, ${elapsed}s)")
      ;;
  esac
done

echo "===== PROBE SUMMARY ====="
for r in "${RESULTS[@]}"; do
  echo "$r"
done
echo "========================="
echo "${#PROBES[@]} probes, ${TOTAL_ASSERTIONS} assertions, project ${PROJECT_REF}"

if (( FAILED )); then
  echo "RESULT: PROBES FAILED"
  exit 1
fi

echo "RESULT: ALL PROBES PASS"
