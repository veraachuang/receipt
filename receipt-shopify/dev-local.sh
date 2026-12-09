#!/bin/sh
# Runs the app without `shopify app dev` (for a store the CLI won't attach to).
# Needs .env: SHOPIFY_API_KEY, SHOPIFY_API_SECRET, SCOPES, SHOPIFY_APP_URL (the public tunnel), RECEIPT_URL, RECEIPT_KEY.
# Port 3457 must match shopify.web.toml and the tunnel.
cd "$(dirname "$0")"
set -a; . ./.env; set +a
export PORT=3457
npx prisma generate >/dev/null && npx prisma migrate deploy && exec npm exec react-router dev -- --port 3457 --host 127.0.0.1
