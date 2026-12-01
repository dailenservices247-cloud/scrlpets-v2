# Scrlpets v2 — Environment & Deployment Configuration Reference

> Public-safe deployment reference. Project-specific IDs, credentials, Keychain items, and operator runbooks live strictly in the private Vault (`AI Hub/Ops/`). Never commit `.env*.local` or live secrets.

## Required Environment Variables

Configure these in local `.env.local` (gitignored) and Vercel project environments (keeping Preview / Dev strictly isolated from Production):

| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Server | Supabase project URL (`https://<project-ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client & Server | Public Supabase anon key (RLS enforced) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server / Webhooks only | Elevated Supabase service-role key (never exposed to browser) |
| `NEXT_PUBLIC_SITE_URL` | Server & Canonical SEO | Canonical origin (`https://scrlpets.com` in prod, `http://localhost:3000` locally) |
| `STRIPE_SECRET_KEY` | Server / Checkout / Cron | Stripe restricted/secret key (`rk_test_*` in dev/preview, `rk_live_*` in prod) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Client | Matching Stripe publishable key |
| `STRIPE_WEBHOOK_SECRET` | `/api/webhooks/stripe` | Webhook signing secret (`whsec_*`) |
| `STRIPE_IDENTITY_WEBHOOK_SECRET` | `/api/webhooks/stripe-identity` | Dedicated Identity webhook secret (`whsec_*`) |
| `TRANSPORT_WEBHOOK_SECRET` | `/api/webhooks/transport` | HMAC/bearer secret (`>= 32` chars; endpoint fails closed `503` if unset) |
| `CARRIER_WEBHOOK_SECRET` | `/api/webhooks/carrier` | HMAC-SHA256 carrier tracking webhook secret (`503` if unset) |
| `CRON_SECRET` | `/api/cron/tick` | Bearer secret protecting scheduled reconciliation jobs |
| `OAUTH_STATE_SECRET` | OAuth state + token AEAD | Dedicated signing & AES-256-GCM encryption secret (required in prod) |
| `SYNDICATION_SECRET` | Legacy webhook fallback | Outbound syndication signing secret |
| `RESEND_API_KEY` | Transactional emails | Resend API token |

## Running SQL Money-Layer Probes

```bash
# Auto-discovers <dev-project-ref> from linked supabase/.temp/project-ref or .env.local
# and reads SUPABASE_ACCESS_TOKEN (or macOS Keychain via $PROBE_KEYCHAIN_SERVICE).
./run-probes.sh

# Explicit override for CI or clean environments:
PROBE_PROJECT_REF=<dev-project-ref> SUPABASE_ACCESS_TOKEN=... ./run-probes.sh
```

## Pre-Release Verification

```bash
./ship-verify.sh         # tsc -> eslint -> vitest -> run-probes.sh -> playwright -> next build
./ship-verify.sh --prod  # verifies live CSP, HSTS, sitemap (/u/ & fixture leak checks), and home render
```
