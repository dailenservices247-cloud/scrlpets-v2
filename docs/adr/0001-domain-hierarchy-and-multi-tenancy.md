# ADR 0001 — Domain Hierarchy and Multi-Tenancy

**Status:** Accepted  
**Date:** 2026-11-24

## Context
Scrlpets serves individual pet parents, breeders, kennels, rescues, merch merchants, service providers, and USDA-class animal transporters within one shared application. Earlier prototypes occasionally mixed user identity with business accounts or hardcoded single-tenant fixtures.

## Decision
1. Enforce one strict entity hierarchy across database triggers, server actions, and UI components:
   `Actor (Profile)` -> `Represented Entity (Person or Brand)` -> `Subject (Creature, Litter, Service, Product, Brand)` -> `Content Intent` -> `Next Action`.
2. Every marketplace listing, litter, stud/service workflow, transport dispatch card, and group spotlight must be 100% multi-tenant and parameterized by authenticated database rows. Zero hardcoded breeder, animal, or kennel names may appear in production source files.
3. Only platform governance, verification review, moderation resolution, dispute arbitration, and account deletion queues belong in `/admin`, strictly gated by `platform_roles`.

## Consequences
- Solo operators with zero brands can still manage animals, litters, services, and orders, while multi-member organizations collaborate via role-checked `brand_memberships`.
- Attribution and subject existence are enforced at the Postgres trigger/RLS boundary so UI shortcuts cannot create orphaned or misattributed records.
