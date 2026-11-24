# ADR 0004 — Navigation Consolidation and 3-Mode Design System

**Status:** Accepted  
**Date:** 2026-11-24

## Context
Incremental feature additions created navigation duplication (desktop `SideNav`, `RightRail`, and `/menu` repeating identical static links while omitting `/watch`), split operator workspaces (`/hub`, `/breeder-os`, `/brand-os`), an orphaned `/discover` hub, split creation entry points (`/compose` vs `/market/offer`), a fixed `448px` tablet `BottomNav` mismatch, and drift from locked typography and 3-mode theme preferences.

## Decision
1. **Consolidated Information Architecture:**
   - `/watch` joins primary navigation across `BottomNav` / `SideNav` / `Menu`.
   - `/brand-os` becomes the single Creator & Business Studio (`/hub` and `/breeder-os` permanently redirect there).
   - `/discover` permanently redirects to `/search`, which hosts trending topics alongside location/facet filters.
   - `/compose` serves as the unified Create Hub routing to Posts, Reels, Long Videos, Go Live, Animal Listings, Products, and Services.
   - Desktop `RightRail` renders live contextual signals (Live Now streams, trending topics, active order/booking reminders) rather than repeating `SideNav` links.
2. **Modern Menu, Settings & All-Screen Responsiveness:**
   - Upgrade `/menu` and `/settings` to modern interactive patterns (2-column shortcut tiles, collapsible sections, searchable desktop settings panes, live status chips, instant toggles).
   - Remove the `448px` tablet lock on `BottomNav` across `448px–1023px`, widen `/market` and `/watch` into multi-column desktop grids, add route-level `loading.tsx` / `<Suspense>` streaming skeletons, and migrate product/feed imagery to `next/image`.
3. **Typography & 3-Mode Palette:**
   - Restore **Geist Sans** (UI/body), **Geist Mono** (eyebrows/metadata), and **Instrument Serif** (identity headings) alongside a persisted 3-mode theme selector (**Matte Gray** `#3a3b3d` default, **Dark**, **Light**) with WCAG 2.1 AA contrast compliance in all three modes.

## Consequences
- Every user reaches creation, video, marketplace, and studio tools in 1–2 predictable taps across `320px` phones, tablets, laptops, and ultrawide displays.
- Existing legacy paths (`/hub`, `/breeder-os`, `/discover`, `/shop`, `/adopt`, `/services`) remain safe redirects so existing bookmarks never 404.
