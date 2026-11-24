# ADR 0005 — Mobile Hybrid Shell and App Store Compliance

**Status:** Accepted  
**Date:** 2026-11-24

## Context
`scrlpets-v2` already includes Capacitor v8 scaffolding (`capacitor.config.ts`, `ios/`, `android/`) pointed at `https://scrlpets.com`. App store review guidelines reject thin WebView wrappers lacking native utility (Apple Guideline 4.2), enforce strict in-app purchase rules on digital goods (Apple Guideline 3.1.1 vs 3.1.3(e)), and mandate self-serve in-app account deletion (Apple Guideline 5.1.1(v)).

## Decision
1. **PWA First, Native Bridges Built-In:** Treat the responsive web app + installable PWA manifest as the immediate mobile distribution channel while equipping the Capacitor shell with real native capabilities: push notifications (APNs/FCM token registration), native camera/media picker, haptic feedback, native OS share sheet, and Universal Links / Android App Links.
2. **Commerce Billing Boundary:** Keep physical animals, physical supplies/merch, grooming/boarding/training appointments, and animal transport on Stripe Connect inside the app (physical goods and real-world services). Keep digital subscriptions, creator tips, and promotional boosts billed exclusively via web flows rather than inside native iOS binary IAP flows unless Apple StoreKit is explicitly integrated later.
3. **Self-Serve Account Deletion:** Upgrade account deletion so eligible accounts (no open held-payment orders) execute immediate PII/auth purge or immediate automated sign-out/lock + deletion pipeline without waiting for manual admin review.

## Consequences
- One shared Next.js + Capacitor codebase ships to Web, PWA, Android (Google Play), and iOS (Apple App Store) without maintaining three separate frontends.
- Native device bridges remain safe progressive enhancements on desktop browsers.
