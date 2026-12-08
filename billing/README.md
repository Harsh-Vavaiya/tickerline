# Tickerline Billing Worker (Dodo Payments)

Serverless Cloudflare Worker that connects **Dodo Payments** checkouts and webhooks to Tickerline's **offline Ed25519 license keys (`TL1....`)**, keeping the Chrome extension at zero network requests.

## Security Architecture

- **Standard Webhooks HMAC-SHA256 verification:** `POST /webhooks/dodo` validates `webhook-id`, `webhook-timestamp` (±300s window), and `webhook-signature`, with KV event deduplication (`wh:<id>`).
- **Server-only entitlement mapping:** `PRODUCT_MAP_JSON` maps verified Dodo `product_id` values to `tier`, `seats`, and `days`. Client metadata and query strings cannot escalate tiers.
- **Revocation on refund / chargeback / expiry:** `payment.refunded`, `refund.succeeded`, `dispute.opened`, `dispute.lost`, `subscription.failed`, and `subscription.expired` mark linked orders and subscriptions revoked in KV (while `subscription.cancelled` cancels auto-renewal at period end so already-paid cycles stay active until `subscription.expired`).
- **No spoofable success redirects:** `GET /claim` renders a form and `POST /claim` verifies both KV and Dodo's REST API (`DODO_API_KEY`) plus matching buyer `email`, protected by per-IP rate limiting in KV.
- **Asymmetric offline tokens:** Only `TL_PRIV_KEY` (stored as a Cloudflare secret) can sign `TL1.` keys; the extension only embeds the public SPKI key.

## Setup & Deploy (~5 minutes)

1. **Create Dodo Payments products** in the Dodo Dashboard (Test mode first, then Live):
   - Pro Annual (`$39/yr`), Pro Lifetime (`$49`), Pro Monthly (`$6/mo`), Team (`$39/mo`)
   - Copy each `product_id` (`pdt_...`).
2. **Create Cloudflare KV namespace:**
   ```bash
   cd billing
   npm install
   npx wrangler kv namespace create BILLING_KV
   ```
   Uncomment `[[kv_namespaces]]` in `wrangler.toml` and paste the returned `id`.
3. **Set `PRODUCT_MAP_JSON`** in `billing/wrangler.toml`:
   ```toml
   PRODUCT_MAP_JSON = '{"pdt_PRO_YR":{"tier":"pro","seats":1,"days":365,"label":"Pro Annual","priceLabel":"$39 / year"},"pdt_PRO_LIFE":{"tier":"pro","seats":1,"days":null,"label":"Pro Lifetime","priceLabel":"$49 once"},"pdt_TEAM":{"tier":"team","seats":10,"days":35,"label":"Team (10 seats)","priceLabel":"$39 / mo"}}'
   ```
4. **Upload secrets** (keep `billing/.dev.vars` gitignored; upload via `wrangler`):
   ```bash
   npx wrangler secret put TL_PRIV_KEY        # value from billing/.dev.vars
   npx wrangler secret put DODO_API_KEY       # Dodo Dashboard -> API Keys
   npx wrangler secret put DODO_WEBHOOK_SECRET # whsec_... from Dodo Webhooks
   ```
   Optional email receipt delivery via Resend:
   ```bash
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put EMAIL_FROM         # e.g. "Tickerline <keys@yourdomain.com>"
   ```
5. **Deploy & connect webhook:**
   ```bash
   npx wrangler deploy
   ```
   In Dodo Dashboard -> **Webhooks**, add `https://<your-worker>.workers.dev/webhooks/dodo` for events:
   - `payment.succeeded`, `payment.refunded`, `refund.succeeded`
   - `dispute.opened`, `dispute.lost`
   - `subscription.active`, `subscription.renewed`, `subscription.cancelled`, `subscription.failed`, `subscription.expired`
6. **Enable checkout in the Chrome extension:**
   In `extension/license.js`, set:
   - `CHECKOUT_URL = 'https://<your-worker>.workers.dev'`
   - `PRO_ENFORCED = true`
