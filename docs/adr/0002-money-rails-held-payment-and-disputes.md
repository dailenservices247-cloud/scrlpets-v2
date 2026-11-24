# ADR 0002 — Money Rails, Held Payment, and Dispute Safety

**Status:** Accepted  
**Date:** 2026-11-24

## Context
Live animal reservations, pet services, transport dispatch, and physical supplies require clear custody proof, inspection windows, and predictable fee settlement without exposing sensitive addresses or creating parallel payment paths.

## Decision
1. **Single Authoritative Order State Machine:** `orders` and append-only `order_events` govern all platform payments (separate charges and transfers, never implicit `transfer_data`). `service_bookings` and multi-item merch orders settle through the same `orders` core rather than inventing a parallel money engine.
2. **Database Kill Switch:** `platform_flags.payments_enabled` gates order creation and financial transitions inside `security definer` Postgres functions, not merely in UI components.
3. **Protected Addresses & Handover:** Pickup and delivery addresses/phones on `orders` are revoked from client `SELECT` and revealed to the assigned driver only after payment capture (`funds_held`). Release requires buyer handover code verification plus inspection window expiration or buyer acceptance.
4. **Per-Endpoint Webhooks & Chargebacks:** Each Stripe webhook route requires its own signing secret (`STRIPE_WEBHOOK_SECRET` vs `STRIPE_IDENTITY_WEBHOOK_SECRET`), rejects test-mode events when `VERCEL_ENV === "production"`, and must handle `charge.dispute.created` by freezing unreversed payout transfers pending admin review.
5. **Copy Compliance:** User-facing UI, emails, and public documentation always use **"Held Payment"** or **"Buyer Protection"** (never `"escrow"`).

## Consequences
- Every money-layer invariant remains verifiable via deterministic SQL probes (`./run-probes.sh`).
- Chargebacks cannot silently pay out while a card dispute is open.
