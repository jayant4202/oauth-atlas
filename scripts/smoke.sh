#!/usr/bin/env bash
# Live checks against a deployed OAuth Atlas. Usage: bash scripts/smoke.sh <base-url>
# Read-only except for two requests that the server must refuse (cross-site POST, wrong content type),
# so it is safe to run against production at any time. Never triggers a paid generation run.
# SITE_HOST (optional) adds TLS certificate checks for the custom domain.
set -uo pipefail

BASE="${1:?usage: smoke.sh <base-url>}"
BASE="${BASE%/}"
SITE_HOST="${SITE_HOST:-}"
pass=0
fail=0
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

ok() { pass=$((pass + 1)); echo "  ✓ $1"; }
bad() {
  fail=$((fail + 1))
  echo "  ✗ $1"
  [[ -n "${GITHUB_ACTIONS:-}" ]] && echo "::error title=Smoke test::$1"
}
# fetch <name> <curl args...> → writes headers to $tmp/<name>.h and body to $tmp/<name>.b, echoes status
fetch() {
  local name=$1
  shift
  curl -sS --max-time 20 -D "$tmp/$name.h" -o "$tmp/$name.b" -w '%{http_code}' "$@" 2>/dev/null || echo 000
}
header() { grep -i "^$2:" "$tmp/$1.h" | head -1 | cut -d' ' -f2- | tr -d '\r'; }
expect_status() { [[ "$2" == "$3" ]] && ok "$1 → $3" || bad "$1: expected $3, got $2"; }
expect_header() {
  local v
  v=$(header "$1" "$2")
  [[ "$v" == *"$3"* ]] && ok "$1 $2 contains '$3'" || bad "$1 $2: expected '$3', got '${v:-missing}'"
}

echo "Smoke test: $BASE"

echo "API"
s=$(fetch health "$BASE/api/health")
expect_status "GET /api/health" "$s" 200
grep -q '"ok":true' "$tmp/health.b" && ok "health reports ok" || bad "health body not ok: $(head -c 200 "$tmp/health.b")"
grep -qE '"commit":"[0-9a-f]{7,40}"' "$tmp/health.b" && ok "health reports a build commit" || bad "health has no commit (built outside CI?)"
[[ "$(header health x-trace-id)" =~ ^[0-9a-f]{32}$ ]] && ok "x-trace-id present" || bad "x-trace-id missing or malformed"

s=$(fetch guides "$BASE/api/guides")
expect_status "GET /api/guides" "$s" 200
n=$(grep -o '"slug"' "$tmp/guides.b" | wc -l | tr -d ' ')
[[ "$n" -ge 1 ]] && ok "library lists $n guides" || bad "library is empty"

s=$(fetch guide "$BASE/api/guides/github")
expect_status "GET /api/guides/github" "$s" 200
logo=$(grep -oE '"logo":"/logos/github\.svg\?v=[A-Za-z0-9_-]{10}"' "$tmp/guide.b" | head -1 | cut -d'"' -f4)
if [[ -n "$logo" ]]; then
  s=$(fetch logo "$BASE$logo")
  [[ "$s" == 200 && "$(header logo content-type)" == image/svg+xml* ]] && ok "provider logo served as SVG ($logo)" || bad "provider logo $logo: status $s, type '$(header logo content-type)'"
else
  bad "guide has no bundled logo (PROVIDER_LOGOS off or build without logos?)"
fi
s=$(fetch md "$BASE/g/github.md")
expect_status "GET /g/github.md" "$s" 200
expect_header md content-type "text/markdown"
s=$(fetch cfg "$BASE/api/config")
expect_status "GET /api/config" "$s" 200
grep -qiE 'sk-ant|api_key|secret' "$tmp/cfg.b" && bad "/api/config leaks secret-like fields" || ok "/api/config exposes no secrets"

echo "Errors and abuse handling"
s=$(fetch nf "$BASE/definitely-not-a-page")
expect_status "unknown path" "$s" 404
s=$(fetch g404 "$BASE/api/guides/zz-no-such-app")
expect_status "unknown guide" "$s" 404
s=$(fetch m405 "$BASE/api/generate")
expect_status "GET /api/generate" "$s" 405
expect_header m405 allow "POST"
s=$(fetch xsite -X POST -H "origin: https://evil.example" -H "content-type: application/json" --data '{"query":"x"}' "$BASE/api/generate")
expect_status "cross-site POST /api/generate" "$s" 403
s=$(fetch ctype -X POST -H "content-type: text/plain" --data 'x' "$BASE/api/client-error")
expect_status "wrong content type" "$s" 415

echo "Pages, headers and caching"
s=$(fetch home "$BASE/")
expect_status "GET /" "$s" 200
expect_header home content-security-policy "default-src 'self'"
expect_header home content-security-policy "frame-ancestors 'none'"
csp=$(header home content-security-policy)
[[ "$csp" == *"unsafe-inline"* || "$csp" == *"unsafe-eval"* ]] && bad "CSP allows unsafe-inline/eval" || ok "CSP has no unsafe-inline/eval"
expect_header home strict-transport-security "max-age=63072000"
expect_header home x-content-type-options "nosniff"
expect_header home x-frame-options "DENY"
expect_header home referrer-policy "strict-origin-when-cross-origin"
expect_header home cross-origin-opener-policy "same-origin"
expect_header home cache-control "no-cache"
asset=$(grep -oE '/app\.js\?v=[A-Za-z0-9_-]+' "$tmp/home.b" | head -1)
if [[ -n "$asset" ]]; then
  s=$(fetch asset "$BASE$asset")
  expect_status "GET $asset" "$s" 200
  expect_header asset cache-control "immutable"
else
  bad "index.html doesn't reference a hashed app.js"
fi
s=$(fetch sw "$BASE/sw.js")
expect_status "GET /sw.js" "$s" 200
expect_header sw content-type "javascript"
s=$(fetch manifest "$BASE/manifest.webmanifest")
expect_status "GET /manifest.webmanifest" "$s" 200

if [[ -n "$SITE_HOST" ]]; then
  echo "TLS ($SITE_HOST)"
  end=$(echo | openssl s_client -servername "$SITE_HOST" -connect "$SITE_HOST:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  if [[ -n "$end" ]]; then
    end_s=$(date -d "$end" +%s 2>/dev/null || date -j -f "%b %d %T %Y %Z" "$end" +%s 2>/dev/null || echo 0)
    days=$(((end_s - $(date +%s)) / 86400))
    [[ "$days" -ge 14 ]] && ok "certificate valid for $days more days" || bad "certificate expires in $days days"
  else
    bad "couldn't read the TLS certificate for $SITE_HOST"
  fi
fi

echo
echo "Smoke test: $pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
