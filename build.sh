#!/usr/bin/env bash
# Vercel build: compute the data, then obfuscate the app code.
set -euo pipefail
.venv/bin/python pipeline/build.py
npx -y javascript-obfuscator@4 site/app.js --output site/app.js \
  --compact true --string-array true --string-array-encoding base64 \
  --string-array-threshold 0.75 --identifier-names-generator hexadecimal \
  --rename-globals false --self-defending false
