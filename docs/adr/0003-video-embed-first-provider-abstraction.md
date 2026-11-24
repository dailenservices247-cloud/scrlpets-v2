# ADR 0003 — Video Embed-First and Provider Abstraction

**Status:** Accepted  
**Date:** 2026-11-24

## Context
`/watch` currently queries only `subtype = 'reel'` and relies on Supabase Storage (50 MB object limit, no adaptive bitrate HLS, no live RTMP/WebRTC ingest). Long-form widescreen videos (`subtype = 'long_video'`) and live broadcasts require full discovery, theater playback, and creator channel organization without locking the codebase to a single media vendor or immediate transcoding spend.

## Decision
1. Introduce an explicit `media_provider` abstraction (`"supabase" | "embed" | "cloudflare_stream"`) and normalized media metadata (`external_video_url`, `thumbnail_url`, `duration_seconds`) for long-form videos and `live_streams`.
2. Ship `/watch` with unified discovery tabs (**All**, **Reels**, **Long Videos**, **Live Now & Scheduled**, **Channels**) powered initially by **Supabase Storage short clips** plus **safe external embeds** (YouTube, Twitch, Vimeo, TikTok, Instagram, Facebook under CSP allowlists).
3. Keep native resumable multi-GB VOD and RTMP/WebRTC ingest (Cloudflare Stream) as a drop-in provider implementation behind the same `media_provider` contract, activated via configuration without schema or UI rewrites.

## Consequences
- Creators can immediately publish 16:9 tutorials, kennel walkthroughs, and live streams on `/watch`, `/u/[username]`, and `/b/[slug]` with zero per-minute hosting overhead.
- Upgrading to native transcoding and live ingest requires adding only the provider adapter and upload/ingest token endpoint.
