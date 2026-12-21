#!/usr/bin/env bash
# Vercel build: compute the data, send email alerts if set up, then obfuscate the app code.
set -euo pipefail
.venv/bin/python pipeline/build.py

# Email alerts run on production builds only, when SMTP_HOST is set in the
# Vercel project. Alert state lives in the private Blob store, so a change is
# mailed once even though builds start from a clean machine.
# Only the evening build (after 17:00 IST) mails, so intraday refreshes with a
# half-finished week never trigger alerts.
if [[ "${VERCEL_ENV:-}" == "production" && -n "${SMTP_HOST:-}" && "$(TZ=Asia/Kolkata date +%H)" -ge 17 ]]; then
  if node scripts/alert-store.mjs get; then
    [[ -s data/raw/owner_watchlist.txt ]] && export ALERT_WATCHLIST=data/raw/owner_watchlist.txt
    .venv/bin/python pipeline/alerts.py && node scripts/alert-store.mjs put || echo "alerts failed; the site still deploys"
  fi
fi

npx -y javascript-obfuscator@4 site/app.js --output site/app.js \
  --compact true --string-array true --string-array-encoding base64 \
  --string-array-threshold 0.75 --identifier-names-generator hexadecimal \
  --rename-globals false --self-defending false
