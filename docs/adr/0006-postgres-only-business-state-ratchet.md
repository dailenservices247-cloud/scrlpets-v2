# ADR 0006 — Postgres-Only Business State Ratchet

**Status:** Accepted  
**Date:** 2026-11-24

## Context
During rapid UI iteration, operational features (`LitterGrowthTracker` offspring weigh-ins and `TransportDispatchTimeline` driver welfare logs) stored their records in browser `localStorage` instead of Supabase Postgres. As a result, buyers, breeders, and drivers on different devices could not share live telemetry or growth history, and clearing browser storage erased operational records.

## Decision
1. **Operational Data Lives in Postgres:** Cross-user or multi-device business records (litter puppy profiles and weigh-ins, USDA transport welfare check-ins, shopping carts, and service bookings) must persist in Postgres tables gated by RLS and validated server actions/RPCs.
2. **Automated Ratchet Guard:** `tests/unit/no-localstorage-business-state.test.ts` scans `src/` on every unit test and CI run. It blocks any new `localStorage` or `sessionStorage` usage outside an explicit device-UI preference allowlist (`AnalyticsConsent`, saved login email convenience, watched story IDs, mute toggle) and tracks the two remaining legacy-debt files until Phase 1 migrates and removes them from the allowlist.

## Consequences
- No agent or contributor can silently introduce browser-only persistence for marketplace, breeder, or transport workflows.
- Removing `LitterGrowthTracker.tsx` and `TransportDispatchTimeline.tsx` from the allowlist becomes a mandatory verification step of Phase 1.
