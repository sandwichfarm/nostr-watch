#!/bin/bash
# Called as node with an allowlisted environment. No Git, storage or proxy credentials.
set -euo pipefail
cd /web
export PATH="$HOME/.local/bin:$PATH"
if [[ ! -x "$HOME/.local/bin/pnpm" ]] || [[ "$(pnpm --version)" != 11.29.1 ]]; then
  npm install -g --prefix "$HOME/.local" --no-audit --no-fund pnpm@11.29.1
fi
pnpm install --frozen-lockfile --filter '@nostrwatch/web...' --filter '@nostrwatch/napplets...'
cd apps/web
pnpm --filter '@nostrwatch/web^...' build
pnpm --filter @nostrwatch/napplets build
rm -rf dist .cache
pnpm build
node scripts/static-guard.mjs
test -s dist/index.html && test -s dist/404.html && test -s dist/.well-known/nostr.json
