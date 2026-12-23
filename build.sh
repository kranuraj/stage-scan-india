#!/usr/bin/env bash
# Vercel build: compute the data, send email alerts if set up, then obfuscate the app code.
set -euo pipefail
export TZ=Asia/Kolkata
# Vercel keeps node_modules between builds, so prices and stock classifications
# live there: a stock Yahoo refuses to serve today keeps its last known prices.
[[ -n "${VERCEL:-}" ]] && export PRICE_CACHE="$PWD/node_modules/.cache/stage-scan"
.venv/bin/python pipeline/build.py
# test builds also try the live price source, which is otherwise only used in market hours
[[ "${VERCEL_ENV:-}" == "preview" ]] && .venv/bin/python pipeline/nse_live.py || true

# Email alerts run on production builds only, when SMTP_HOST is set in the
# Vercel project. Alert state lives in the private Blob store, so a change is
# mailed once even though builds start from a clean machine.
# Not during market hours (Mon-Fri 9:00-15:45), so a half-finished day never
# triggers alerts. GitHub can start the evening run hours late, even after
# midnight, so any other time counts as "after the close".
now=$((10#$(date +%H%M))); market_open=""
[[ $(date +%u) -le 5 && $now -ge 900 && $now -lt 1545 ]] && market_open=1
export SITE_URL="${SITE_URL:-https://stage-scan-india.vercel.app}"
if [[ "${VERCEL_ENV:-}" == "production" && -n "${SMTP_HOST:-}" && -z "$market_open" ]]; then
  if node scripts/alert-store.mjs get; then
    [[ -s data/raw/owner_watchlist.txt ]] && export ALERT_WATCHLIST=data/raw/owner_watchlist.txt
    .venv/bin/python pipeline/alerts.py && node scripts/alert-store.mjs put || echo "alerts failed; the site still deploys"
  fi
fi

npx -y javascript-obfuscator@4 site/app.js --output site/app.js \
  --compact true --string-array true --string-array-encoding base64 \
  --string-array-threshold 0.75 --identifier-names-generator hexadecimal \
  --rename-globals false --self-defending false

# Stamp this build's number on every file address (see vercel.json for the caching rules)
v=$(date +%s)
sed -i -E "s/(name=\"build\" content=\")[^\"]*/\1$v/; s#((src|href)=\"(theme\.js|style\.css|app\.js|vendor/[^\"?]+))\"#\1?v=$v\"#" site/index.html
