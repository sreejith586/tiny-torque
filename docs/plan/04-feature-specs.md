# 04 — Feature Specifications (pilot scope)

> Status: DRAFT v1 — 2026-09-27. Each feature: purpose · rules · acceptance criteria (AC, testable) · events emitted · flags · out of scope. Screen behaviour follows Varun's prototype unless a rule below overrides it. **UX fidelity (D-027):** every user-facing screen reuses the prototype's layouts, components and flows; 'sheet', 'chips', 'carousel', 'toggle row' below refer to the prototype's existing patterns, not new ones. The admin console (F-16) is internal and exempt from prototype fidelity but uses the same tokens and plain tables/forms — no dashboards beyond simple number tiles. IDs (F-xx) are referenced by backlog tasks in `05-sprint-plan.md` / `backlog.csv`.

---

## F-01 Identity & onboarding

**Rules**

- Login screen: country picker (AE, IN prominent; full E.164 list behind "other"), phone input, "Use email instead" toggle. OTP 6 digits, 10-min validity, resend after 30 s, max 5 sends/hour/number (Supabase rate limits + our own counter).
- First login → onboarding = the prototype's **single "Set up your profile" form** (D-027/D-041), extended with: invite code field (shown only while `invite_only` flag on), handle (auto-suggested from display name, editable, uniqueness checked on blur via server action, inline error), country (native `<select>`, prefilled from dial code / email default AE) replacing the free-text location, city (native `<datalist>` from a static per-country list, free text allowed). Existing fields stay: display name, account type (collector/shop), store name for shop. No steps, no progress bar, no avatar (media arrives in S2; avatar only if the prototype profile gets one via a D-row). Tutorial (S8) is skippable. ✅ MV-S8-06 — 4-step tour over `/garage` until `tutorial_dismissed_at` is stamped; garage empty state points at scan / manual / import.
- Profile edit uses PATCH semantics (never nulls untouched fields — fixes current upsert bug).
- Account deletion: anonymise PII, soft-delete items/listings, keep ledger rows (finance) with user pseudonymised.
  **AC**
- Given an IN number with valid DLT template, OTP arrives < 30 s in staging test; given SMS fails, email OTP path completes sign-in.
- Handle collision shows inline error before submit; profile URL `/u/{handle}` resolves after onboarding.
- `mobile` is never present in any API response to another user (RLS test).
  **Events** `user.signed_up`, `user.onboarded`, `profile.updated`, `user.deleted`
  **Flags** `invite_only`, `email_otp`

## F-02 Garage (My Garage)

**Rules**

- Fields: brand*, model, variant, series, scale, colour, condition (enum: mint/near-mint/good/played/damaged), packaging (enum: carded/blister/loose/boxed), rarity (enum: common/uncommon/rare/super-rare/treasure-hunt/chase), qty, price paid + currency, source, notes, photos, public toggle, favourite.
- Photo limit = entitlement: free 1, Pro 8. Free users adding more see paywall inline (not blocking the save of the first).
- Server-side search (tsvector) + filters (brand, rarity, condition, public, favourite, for sale) + sort (newest, brand, qty, price paid, value) with cursor pagination (24/page). Grid/list toggle persisted per device. **S11-06 (D-116):** the garage opens in a **gallery view** — one car large on a lit pedestal (the AI gallery shot when it has one, F-03b, with an "AI enhanced" / "Original upload" toggle), name + count, prev/next and a thumbnail strip that pulls the next page as the collector nears the end; the view button cycles gallery → grid → list, persisted per device.
- Duplicate warning: same `catalog_model_id` OR (brand ilike + model ilike + variant ilike); non-blocking; offers "increase qty instead".
- Soft delete with 30-day undo from Settings › Trash (stretch: undo toast only).
- Stats: total items, total qty, duplicates, estimated value (Σ price paid; later catalogue value), top brands (top 5 by qty), badges earned.
- JSON export (all items + media URLs) and restore (import JSON from Mini Vault only; CSV import is F-04).
  **AC**
- Adding item with 1 photo on free plan succeeds; adding 2nd photo shows paywall; Pro adds 8.
- Search "skyline" returns items with model/series containing it across 500-item garage in < 300 ms p95 (index test).
- Deleting an item that backs an active listing prompts: "Remove listing too?" — never leaves an orphan active listing.
  **Events** `item.created/updated/deleted/restored`, `item.made_public/private`, `item.favorited`

## F-03 AI photo scan (single + group)

**Rules**

- Entry points: "Scan" tab in add flow (single-car → prefills form) and `/garage/scan` (group photo → review list). Both call Edge Function `ai-scan` with `kind`.
- Client downsizes image to ≤ 1600 px longest side, JPEG q0.82, ≤ 400 KB before upload to `item-media` (status `uploading`); function receives `media_id`, fetches from Storage (never base64 in request body — fixes payload/size issue), calls Anthropic with **tool_use structured output** (schema = candidate array) so no fence-stripping is needed.
- Quota: free 10 scans/30-day rolling; Pro unlimited (soft cap 300/day for abuse); scan pack grants +25. Group scan = 1 scan regardless of cars found. Check quota **before** calling the model; return 402-style error with paywall payload.
- Each candidate: brand, model, variant, series, scale, colour, packaging guess, confidence, notes, `catalog_match {model_id, score}` (fuzzy match against verified catalogue by trigram; ≥ 0.85 auto-link, 0.6–0.85 suggest, < 0.6 none).
- Review UI: edit any field, toggle include, confidence badge, "add N to garage". On accept, unknown brand/model upserted to catalogue as `proposed`.
- Log every job to `ai_scan_jobs` with token usage and cost.
- Retry once on 5xx/parse failure; surface a friendly error with "add manually" fallback.
  **AC**
- Free user at 10/10 sees paywall without a model call (assert no `ai_scan_jobs` row with status ≠ `failed_quota`).
- Group photo of 6 cars returns ≥ 5 candidates in staging fixture set; accepted candidates create rows with `catalog_model_id` when match ≥ 0.85.
- Cost per scan logged; monthly cost view in admin.
  **Events** `scan.requested`, `scan.completed`, `scan.accepted` (count)
  **S11 (2026-11-13, D-113):** `/garage/scan` now goes through `ai-scan` (quota, kill switch, cost log); `scan.completed` + `scan.accepted` are logged and `accepted_count` is set; quota / switched-off show a plain message (paywall wiring waits for token purchases); `scan-photo` retired. Still open: the single-car "Scan" tab in the add flow, `scan.requested`, proposing unknown brands to the catalogue on accept.
  **Flags** `ai_scan` (kill switch), `ai_scan_group`
  **F-03b — AI gallery shot (S11-06, 2026-12-16, D-116):** after the scan review is saved, every saved car gets an AI-enhanced "gallery shot" made from the scan photo by the `ai-enhance` Edge Function (Gemini Flash image model, `GEMINI_IMAGE_MODEL` secret switches to Pro): the same car — body, paint, livery, numbers, wheels, card art — on a dark reflective pedestal under a warm spotlight, no hands or clutter. Stored as media kind `item_render` (`<uid>/<item>/renders/<media>.<ext>` in `item-media`, public exactly when the item is), never replacing the collector's photos; one row per attempt in `ai_render_jobs` (model, tokens, cost, latency; the trigger logs `render.completed` / `render.failed`, the function `render.requested`). Cost guard: 3 renders per car and 60 per collector per rolling day (429 `render_limit`). The item page offers "Create / Redo AI gallery shot" to the owner. Where a render exists it is the main picture (`heroMedia()`): gallery view, cards, item page, public profile — always labelled "AI enhanced" with the original one tap away; listings keep using the real photos. **Flag** `ai_enhance` (OFF; dark → the garage shows the collector's own photos only). Admin: `/admin/scan-jobs` lists the last 50 renders and the month's image cost. Open: a Flash-vs-Pro bake-off on real Majorette/Hot Wheels cards (owner), proposing renders for manual adds, a background queue if the sequential post-scan loop proves too slow.

## F-04 CSV / spreadsheet import

**Rules**

- Download template (xlsx + csv) with the F-02 columns and an example row; upload csv/xlsx (papaparse / SheetJS client-side); map columns if headers differ; preview table with per-row validation (zod) and error highlighting; commit inserts in batches of 100 via server action; report created/skipped.
- Duplicate rows (same brand+model+variant within file or vs garage) flagged, user chooses skip/increase qty/add anyway.
- No photos via CSV (optional `photo_url` column deferred).
  **AC** 500-row file imports in < 20 s with progress; a row with invalid `qty` blocks only that row.
  **Events** `import.completed {rows}` · **Flags** `csv_import`

## F-05 Catalogue (internal in H1)

**Rules** Admin screen lists `proposed` models grouped by brand with occurrence count; actions: verify, merge into existing (re-points items/listings via `merged_into_id`), edit, reject. Seed script loads a starter list of brands (Hot Wheels, Matchbox, Tomica, Majorette, Mini GT, Tarmac Works, Kyosho, AUTOart, Maisto, Bburago, Greenlight, M2, Johnny Lightning, Inno64, Pop Race, Kaido House, Hot Wheels Premium/RLC as series) and ~200 common castings (CSV maintained by Varun).
**AC** Merging two models updates all referencing rows in one transaction; item free-text is untouched.

## F-06 Marketplace — listings & browse

**Rules**

- Publish from item detail: choose sale/trade/both, price + currency (from profile country, editable), min offer (default = price; "open to offers" sets min offer < price), qty, description; requires ≥ 1 photo; listing inherits item's media (references, not copies) and `catalog_model_id`.
- Active listing limit = entitlement (free 2, +slots, Pro unlimited). Attempt beyond limit → paywall (buy slot with tokens or go Pro).
- Browse `/market`: default filter country = mine; filters brand, type (sale/trade), condition, seller type, price range, "favourites", search; sort newest / price asc-desc / most offers (stretch "Trending"); cursor pagination; card carousel through photos; listing detail with seller card (avatar, handle, rating, country, member since), share link (OG image from first photo).
- Listing expires after 60 days (renewable one tap); `view_count` incremented via debounced RPC.
- Public (anon) can browse and view listings; interacting requires sign-in.
  **AC** Free user with 2 active listings gets paywall on 3rd; buying a slot immediately allows it (no reload). Anon user sees active listings; `mobile` never in payload.
  **Events** `listing.published/updated/renewed/expired/removed/sold`, `listing.viewed` (sampled)
  **Flags** `marketplace_publish`

## F-07 Wishlist & favourites

Wishlist entry: brand/model free text or catalogue pick, max price, notify toggle. Favourite listings (heart) → "Favourites" filter. Stretch: nightly match → notification.
**AC** Wishlist private (RLS test); favourite count on listing updates via trigger.

## F-08 Deals — offers, buy now, trades

**Rules** (state machine in `domain/deals`; enforced by RPC `transition_offer`)

```
pending ─accept→ accepted ─complete(seller marks sold)→ completed
   │        └decline→ declined            └cancel(either)→ cancelled
   ├withdraw(buyer)→ withdrawn
   └72h→ expired
```

- Cash offer allowed only if `open_to_offers`; amount ≥ min offer, ≤ 3× price (sanity). Buy Now creates an `accepted` offer directly at price (skips pending) and reserves listing.
- Trade proposal: pick 1–3 of your **public** items (optionally + cash top-up); seller sees item cards.
- One pending offer per buyer per listing; rate limits (≤ 5/h, ≤ 20/day); blocked users cannot offer.
- Accept → listing `reserved`, other pending offers auto-declined with reason, chat opens (F-09). Seller may "release" (cancel) → listing back to `active`.
- Seller inbox `/offers`: tabs Received / Sent, grouped by listing, badges for pending. Notifications for every transition (F-12).
- Mark sold → `completed`, listing `sold`, review window opens for buyer (F-10). Seller can also mark sold "outside app" (no offer) — allowed, no review.
  **AC** Two buyers accept race: second accept fails with clear error (row lock in RPC). Rate-limit test: 6th offer in an hour rejected. Trade proposal with a private item rejected server-side.
  **Events** `offer.created/accepted/declined/withdrawn/expired/completed/cancelled`
  **Flags** `offers` (kill switch)

## F-09 Deal chat

Thread per accepted offer; Realtime subscription; text only (≤ 2000 chars), clean-language check; read receipts basic (`read_at`); thread stays readable after completion; blocked → cannot send. Push/email notification on new message when the other side is offline (email via Resend, stretch).
**AC** Message appears on other client < 1 s in staging; sending on a `declined` offer rejected by RLS.

## F-10 Reviews & seller rating

Buyer reviews seller once per completed offer (1–5 + ≤ 500 chars); rating aggregate on `public_profiles`; seller may reply (stretch). Review visible on seller profile and listing seller card.
**AC** Second review on same offer rejected (unique). Aggregate updates within the same transaction.

## F-11 Tokens, Pro & entitlements

**Rules**

- Packs (seeded, prices TBD): small / large. Purchase → Stripe Checkout (hosted) → webhook credits ledger (idempotent on `event.id`) → success page polls balance.
- Spend options (prices in tokens, TBD): extra listing slot (permanent), scan pack (+25, 30 days), Pro 30 days (unlimited listings, 8 photos, unlimited scans, flair stretch). All via `spend_tokens` RPC; insufficient balance → paywall with "buy tokens".
- Entitlements module is the single source: `can(user, 'add_photo', {count})`, `can(user, 'publish_listing')`, `can(user, 'scan')`, `photoLimit(user)`, `listingSlots(user)`, `scanQuota(user)`.
- Admin can grant tokens (`admin_adjust`) with a note; every ledger row is visible to the user in Settings › Tokens history.
- Refunds handled in Stripe dashboard → webhook `charge.refunded` → negative ledger row; entitlements already consumed are not clawed back (policy stated in T&Cs).
  **AC** Webhook replay does not double-credit (idempotency test). Balance shown = Σ ledger (property test). Paywall appears in all 3 gates (photo, listing, scan). Stripe test-mode E2E passes in CI.
  **Events** `tokens.purchased/spent/refunded/adjusted`, `pro.activated/expired`
  **Flags** `token_purchase` (kill switch), `pro_purchase`

## F-12 Notifications (in-app)

Bell with unread count (Realtime on `notifications`); list with mark-read; types per 03 §2.20. Email digests deferred.
**AC** Offer received → seller notification row within the same event-consumer transaction.

## F-13 Gamification (lite)

XP rules (code): add item +10 (cap 50/day), first photo on item +5, publish listing +15, complete deal +50 (both sides), receive 5★ review +20, daily first open +5. Levels: 0/100/300/700/1500/3000 XP → tiers "Rookie / Collector / Serious Collector / Curator / Legend / Vault Master" (names from Varun's prototype where they exist; confirm). Five badges per 03 §2.18 with progress. Stats dashboard on profile. Daily quest = stretch.
**AC** XP computed only from `domain_events` (replayable: dropping `xp` and replaying yields same values — test). ✅ MV-S8-02 — `src/domain/gamification/rules.test.ts` ("replay determinism"), `scripts/gamification-replay.ts`, D-079.
**Events** `xp.granted`, `badge.unlocked`

## F-14 Profile & public page

`/u/{handle}`: banner, avatar, name, handle, shop badge, country/city, level/tier, rating, member since, follow button (stretch), tabs: Public collection · Listings · Reviews. Share sheet (Web Share API) with OG image. Settings: edit profile, switch account type, theme (6, per-device), export/backup, tokens history, blocked users, delete account, T&Cs/privacy, feedback/bug report.
**AC** Public page renders for anon with only `public_profiles` fields; private items absent. ✅ MV-S8-04 — `e2e/profile-settings.spec.ts` (public profile v2: tabs, level pill, share; mobile absent), `supabase/tests/0020_gamification.sql` (public_profiles avatar/banner columns). Settings list ✅ MV-S8-05 (`/settings`, D-080). Follow button + follower count ✅ MV-S8-07 (`FollowButton`, `domain/identity` follow/unfollow). Daily quest ✅ MV-S8-07 (`rules.questForDay`, `DailyQuestCard`).

## F-15 Trust & safety

Report (listing/user/message) with reason enum + notes; block user (hides their listings/profile from you and blocks offers/chat both ways); server-side clean-language validation (word list + allowlist for car names like "Shelby Cobra"…) on display name, handle, bio, listing text, messages — reject with friendly message; admin queue: open reports with target preview, actions: dismiss / remove listing / warn / suspend user (sets `profiles.suspended_until`; middleware blocks). Rate limit reports (10/day).
**AC** Suspended user gets a dedicated screen, cannot mutate; blocked pair cannot see each other's listings (RLS/query test).
**Events** `report.created/resolved`, `user.blocked/suspended`

## F-16 Admin mini-console `/admin`

Role-gated. Pages: Overview (users, items, listings, offers, scans, cost this month, token revenue), Reports queue (F-15), Users (search, view, grant tokens, suspend, set admin), Catalogue (F-05), Flags (toggle + audience JSON with validation), Invites (create codes/cohorts), Scan jobs (last 100 with cost). Read-only SQL views feed it; no custom BI.

**AC (S10, 2026-11-12):** [x] Overview — users, items, listings, offers, deals, scans, scan cost / token revenue / SMS estimate this month (`admin_overview()`) · [x] Flags — toggle + validated audience (W01-09) + "Last changed … by" audit line (`updated_by`) · [x] Invites — batches of codes per cohort, seats, expiry, End, per-cohort summary (`/admin/invites`) · [x] Feedback list (`/admin/feedback`) · [x] Pilot KPIs (`/admin/kpis`). Not built: grant tokens / set admin from the Users page (SQL + `admin_adjust_tokens` for now).

## F-17 PWA, performance, a11y

Manifest, icons, install prompt (deferred until 2nd visit), service worker caching app shell + last-viewed garage (read-only offline banner), `next/image` with Supabase transforms, route-level loading states, skeletons; Lighthouse ≥ 90 perf/a11y on mid-tier Android profile; contrast check script over all 6 themes; focus management in dialogs; reduced-motion respect.

**AC (S9, ticked 2026-11-08):** [x] installable (manifest + icons + iOS meta/splash, install prompt from the 2nd visit — `e2e/pwa.spec.ts`) · [x] service worker = app shell + last garage page read-only + offline banner, nothing else cached (D-100) · [x] route-level `loading.tsx` / `error.tsx` + skeletons on every segment, app-wide 404 / global error, retry affordances (D-103) · [x] Supabase image renders for thumbnails (`?w=`) + lazy loading (D-101) · [x] Lighthouse CI in GitHub Actions on the mobile profile (`lighthouse` job): a11y ≥ 0.9 everywhere; perf gate 0.75 (D-104; was 0.8 — measured 0.79–0.81 / 0.84 on the fixture-data pages, ≥ 0.9 elsewhere) — the ≥ 0.9 perf target is checked on staging, D-101 · [x] contrast script over all 6 themes in CI, all AA (D-102) · [x] focus management in dialogs/dropdowns, labels, reduced-motion · [x] axe in Playwright · [x] theme QA matrix artifact every route × 6 themes × 2 widths (D-056 review aid).

## F-18 Analytics & pilot instrumentation

PostHog events mirroring key domain events (client-side identify with `user_id`, country, plan; server-side capture from event consumer for money/scan events); funnels defined for 01 §6 metrics; weekly SQL report (materialised view `pilot_kpis_weekly`).

**AC (S10, 2026-11-12):** [x] `pilot_kpis_weekly` (52 UTC weeks, nightly + on-demand refresh, logged in `job_runs`) read by `/admin/kpis` · [x] client identify (`user_id`, country, plan, account type — no PII) · [x] KPI events mirrored to PostHog from the event log via `claim_analytics_events()` (exactly-once hand-out per collector; replaces "server-side capture from the event consumer" for now — the ledger stays the money truth) · [x] every 01 §6 metric defined in SQL + as a PostHog insight (`docs/pilot/kpi-definitions.md`) · [ ] **owner:** build the insights / dashboard in the PostHog UI · gap: scan accuracy is "accepted ÷ proposed" until edits are recorded.

## F-19 Ops readiness

Runbook (incidents, rollback, restore from PITR, rotating keys), backups verified by restore drill in Sprint 10, status page (Vercel + Supabase status links in-app footer), Sentry alert routing to your email/Slack, cost alerts (Anthropic spend, Supabase usage).

**AC (S9 part, ticked 2026-11-08):** [x] scheduled expiry runs itself — `expire_listings` / `expire_offers` hourly, `purge_trash` + `ensure_event_partitions` daily via pg_cron, logged in `job_runs` (D-099) · [x] delete-account purge of `auth.users` + storage objects (`purge_accounts`, `purge_media`, 7-day grace) · [x] alert on failure = the daily `h1-jobs.yml` run fails on any errored `job_runs` row of either track (GitHub notifies the owner) · [x] `/admin/world/economy` › Job runs shows the H1 jobs. Still open for S10: runbook, PITR restore drill, status links, Sentry alert routing, cost alerts.

**AC (S10 part, 2026-11-12):** [x] runbook — incident severity, rollback, restore procedure, key rotation, contacts (`docs/runbook.md`) · [x] security review with fixes + full RLS matrix in pgTAP (`docs/security-review.md`, `0031_s10_rls_matrix.sql`), CSP + security headers, `pnpm audit` gate · [x] release checklist gating `db push` + rollback rehearsal procedure (`docs/release-process.md`) · [x] status links in-app (Settings › Help and status) · [x] pilot ops kit (`docs/pilot/ops-kit.md`), known-issues page · [ ] **owner:** PITR restore drill run and timed · [ ] **owner:** rollback rehearsal run · [ ] **owner:** Sentry alert rules + cost alerts created in the dashboards (rules listed in the runbook §7).

## Collectors World (H3) — F-20…F-28

> Added by MV-W01-01 (D-066). Source: `07-collectors-world.md` §2 (pillars), §3 (economy), §6 (architecture) and `08-collectors-world-sprint-plan.md`'s feature table. Everything below ships **dark** behind its flag (D-077) and is turned on per cohort/country by flag audience. Common rules for every F-2x: one identity/garage/ledger (D-068), closed-loop credits (D-069), server authority (D-071), 18+ (D-073), design-pack sign-off per screen (D-074), events on every mutation (D-009), blocks enforced everywhere, no PII ever (rule 15).

## F-20 Garage — the space

**Rules**

- A `world_garages` row is created lazily, 1:1 with `profiles`, by `ensure_world_garage()` on first World visit; name defaults to "{display name}'s Garage" (≤ 40 chars, rename costs credits after the first free one).
- **Levels** 1–5 (`world_levels`, seeded; placeholder names Shed → Garage → Showroom → Warehouse → Vault, Varun's call). A level sets display slots, decor slots, visitor cap and host cap. Bought one step at a time via `buy_world_level()`: credits (`spend_garage_level`, placeholder 40/90/180/350) **and** an XP tier gate (`min_xp_level` vs `profiles.level`, F-13) — money alone cannot skip progression. Level 1 is free.
- **Display slots** hold the owner's real `collection_items`; only `is_public` items may be displayed. A **featured car** (`featured_item_id`) renders large on the garage page and in share images. Capacity = the level's `display_slots` + bought **extra slots** (`extra_display_slot` consumable, placeholder 15 credits, capped per level by `world_levels.max_extra_slots`).
- **Layout** is a zod-validated document (`world_garages.layout`, `{version:1, slots:[{slot,itemId}], decor:[{slot,itemId}]}`): slots ≤ level capacity, no duplicate slot or item, cars public + owned, decor owned (`world_inventory`). Saved by a server action; a malformed stored document renders empty rather than erroring.
- **Themes/decor** come from `world_items` (reference, platform art only — no user uploads); placement is layout; ownership is `world_inventory`. The garage's `theme_item_id` must be a `theme` the owner holds (DB guard `theme_not_owned`).
- **Rename**: the first rename is free, later ones cost the `garage_rename` price (placeholder 5) via `rename_world_garage()`; `name` is never written directly.
- **Score** = f(items displayed, rarity mix, decor, kudos, visits, trophies), computed by an event consumer (replayable like XP, W05). `level` and `score` can only change inside the RPCs/consumers (guard trigger, D-071).
- **Marketplace bridge**: a displayed car that is also listed shows the listing badge (W02 UI); the **slot-integrity consumer** (`world_slot_integrity`, 0013a) removes a car from the owner's slots and featured spot on `item.deleted`, `item.made_private` and `offer.completed` (seller side), and gives the buyer a "park it" `system` notification — only when the buyer already has a garage, so nothing surfaces while dark. The consumer only removes; the owner re-places cars.
  **AC**
- Direct `UPDATE world_garages SET level/score` as `authenticated` is rejected (pgTAP); `INSERT` is impossible outside the RPC.
- `buy_world_level()` with XP tier below `min_xp_level` → `xp_level_too_low` before any balance check; with a short balance → `insufficient_balance` and the level/balance are unchanged; at level 5 → `max_level`. Idempotent on user+target level.
- A layout with more slots than the capacity allows, an out-of-range slot, a duplicate, a private car or an un-owned decor item is rejected and nothing is written (Vitest).
- Making a displayed car private, soft- or hard-deleting it, or completing its sale removes it from slots + featured (pgTAP); restoring or re-publishing does not re-place it. Buying an extra slot past the level cap → `slot_cap_reached`; a direct `name` write → rejected; a theme not owned → `theme_not_owned` (pgTAP).
  **Events** `world.garage_created`, `world.garage_updated`, `world.layout_saved`, `world.level_up`, `world.score_updated`
  **Flags** `world` (master; nothing World-facing renders while OFF)

## F-21 Visits & social

**Rules**

- **Open house** modes on the garage: `public` (anyone, anon share links included), `followers` (viewer must follow the owner, reuses `follows`), `invite` (owner-only until `world_invites` lands in W03: expiring share tokens + direct invites by handle). Blocks hide a garage both ways. Enforced in RLS (`world_garages` select policy) and mirrored in the service.
- **Visit** = page view recorded in `world_visits`, one per visitor per garage per day → "recent visitors" (handles only) and counts. **Kudos** = one per visitor per garage per day. **Guestbook** = ≤ 140-char messages, host-moderated (hide), clean-language validator (MV-S6-04 becomes mandatory here). Rate limits as triggers.
- **Built (0013b, W03 backend):** `record_world_visit` / `give_world_kudos` / `post_world_guestbook` / `hide_world_guestbook` / `create_world_invite` / `accept_world_invite` / `revoke_world_invite`; one visibility function (`world_garage_visible`) behind the policies and the RPCs; `visit_count` / `kudos_count` on the garage; `world_open_garages` view; host notifications `world_visit` / `world_kudos` / `world_guestbook` / `world_invite`; clean-language validator (D-085) on guestbook lines and garage names. Invites: share link (token, ≤ 50 uses, ≤ 30 days) or direct by handle (single use, notified); a live invite opens any non-public garage; ≤ 20 live invites per garage.
- **Presence** ("who is here now") is deferred (D-017), later via Realtime Presence behind `world_presence`.
- **Leaderboards** (W11): garage score, race wins, meetup attendance; per country and global, per season; labelled; no paid ranking.
  **AC**
- RLS matrix (pgTAP): anon sees public garages only; a follower sees a followers-only garage, a stranger doesn't; a blocked viewer sees nothing of the blocker and vice versa; admin sees all. `/api/v1/world/garages/{handle}` returns 404 for anything not visible.
- A second visit/kudos the same day is a no-op (unique per day), never an error the user sees.
- Visitor view: a signed-in visitor sees Give kudos / Follow / Report garage / Block and the guestbook composer; anon sees the scene and a sign-in prompt; the owner sees Hide/Unhide per line; a listed car shows "For sale · make an offer" linking to its listing (fixture-harness Playwright, W03).
- pgTAP (0023): anon cannot visit; the owner's own view is not a visit; a blocked or uninvited viewer gets `garage_not_found`; the 6th guestbook line in an hour is rate-limited; a hidden line stays visible to the host only; a used-up, revoked or expired invite no longer opens the garage; the open-garages list hides a blocker's garage from the blocked user; direct inserts/updates are refused.
  **Events** `world.visited`, `world.kudos_given`, `world.guestbook_posted`
  **Flags** `world`, `world_presence`

## F-22 Clubs

**Rules**

- `clubs` (slug, name, owner, join mode open/apply/invite, optional country) with `club_members` roles owner/admin/member and status active/pending/banned. A **clubhouse** page shows members' featured cars + a club feed. Clubs can host meetups and club races; club leagues = season points per club (W09).
- Host/owner eligibility and suspension follow F-28's rules; reports and blocks apply inside clubs.
  **AC** Only members read a non-open club's feed; owner/admin can remove members; a banned member cannot rejoin (pgTAP).
  ✅ MV-W07-02/03/04/06 — `club_feed()` returns nothing to an applicant / outsider of an apply or invite club and the roster of a closed club is unreadable to them, an admin removes a member and nobody removes the owner, a banned member's `join_club` raises `banned_from_club` (and leaving does not clear the ban), roles / ownership transfer only by the owner, direct writes filtered: `supabase/tests/0030_world_best_in_show_clubs.sql` (150 assertions, replicated locally with the CI image); rule mirrors + service boundaries: `src/domain/clubs/{state,service}.test.ts`; screens `/world/clubs`, `/world/clubs/new`, `/world/clubs/[slug]`, club-hosted meetups ("Host as"), recurring club night (draft per occurrence via the `club_nights` job) — D-105 / D-106 proposed; fixture-harness checks in `e2e/world.spec.ts`, the real two-identity flow is `e2e/club-flow.spec.ts` (opt-in, `E2E_ENABLE_CLUBS=1`). **Still open:** club races / leagues (W09), club leaderboard (MV-W07-08 stretch), a banner image.
  **Events** `club.created`, `club.joined`, `club.left`, `club.role_changed`
  **Flags** `world_clubs`

## F-23 Virtual meetups

**Rules**

- A `meetups` row (kind `virtual`) hosted at a garage or clubhouse: title, theme, start/end, capacity (by host garage level `host_cap`), visibility (public/followers/club/invite), showcase (each attendee brings ≤ N public cars), live room (Realtime chat, deal-chat pattern), reactions, best-in-show vote (one per attendee, frozen at end), photo wall (`media` rows), reminders (notifications + Resend).
- Lifecycle only via `transition_meetup(id, action)`: draft → scheduled → live → ended → cancelled (D-021 pattern). **Hosting fee** in credits scaled by capacity (`spend_meetup_host`, placeholder 5/10/20) is a platform fee, refunded on cancel ≥ 24 h before start; attending is free. Co-hosts allowed. Recurring club nights spawn instances via the jobs runner.
  **AC** `rsvp_meetup` past capacity fails; a non-attendee cannot read the room; best-in-show result cannot change after `ended`; cancel < 24 h keeps the fee (pgTAP).
  ✅ MV-W06-01/02/06 — `rsvp_meetup` past capacity → `waitlist` (never a seat), a non-attendee / kicked attendee reads 0 room rows and cannot post, cancel < 24 h keeps the fee while ≥ 24 h refunds it through `credit_tokens`, the room is closed before `live` and after `ended`, lifecycle / fee / moderation only through the RPCs: `supabase/tests/0029_clubs_meetups.sql` (112 assertions, replicated locally with the CI image); state machine + capacity / fee / refund / reminder mirrors: `src/domain/meetups/state.test.ts`; service boundaries: `src/domain/meetups/service.test.ts`; D-098. **Still open (W07):** best-in-show vote + freeze at `ended`, photo wall (`media` rows), attend / host rewards (`earn_attend` / `earn_host`), recurring club nights. Reminders are in-app only until a transactional-mail path exists (D-098 §5).
  ✅ MV-W06-03/04 — `/world/meetups` (upcoming / mine), detail with RSVP + ≤ 3-car showcase picker + host controls, single-page create form (virtual only), live room reusing the deal-thread pieces with reactions, showcase grid and host mute / kick / end (D-096 / D-097 proposed); fixture harness + `e2e/world.spec.ts` checks; the real two-identity flow is `e2e/meetup-flow.spec.ts` (opt-in, `E2E_ENABLE_MEETUPS=1`).
  ✅ MV-W07-01 — best-in-show: one ballot per room member, own car refused, movable while live, and after `ended` neither the RPC nor a direct session can change a ballot or the tally (`voting_closed`); the winner is stamped on the meetup; attendance = 10 min on the server-side room clock; `earn_attend` / `earn_host` paid through `earn_tokens` on `meetup.ended` (per-recipient `world_earn`, 2/day, ≥ 5 attended, replay-safe); photo wall as `media` rows (members only, visibility, 6 each, take-down): pgTAP 0030; mirrors in `src/domain/meetups/state.test.ts`; results card, vote buttons, photo wall — D-106 proposed. **Still open:** reminder emails, local-time labels, an admin "cancel meetup with refund" (F-28 list), image moderation beyond host take-down.
  **Events** `meetup.created`, `meetup.scheduled`, `meetup.started`, `meetup.ended`, `meetup.cancelled`, `meetup.rsvp`, `meetup.best_in_show` (+ W07: `meetup.voted`, `meetup.photo_added`, `meetup.photo_removed`; `meetup.checked_in` also marks virtual attendance) (+ W06: `meetup.updated`, `meetup.invited`, `meetup.showcase_updated`, `meetup.moderated`, `meetup.reminder`)
  **Flags** `world_meetups`

## F-24 In-person meetups

**Rules**

- `meetups` kind `in_person`: city + **approximate** area in the public listing; exact venue (`venue_private`) readable only by confirmed RSVPs and only if the host opts in; date, capacity, RSVP, host rules text, host check-in (confirms attendance → XP/earn). Mandatory safety banner, public-venue recommendation, 18+ only, **no money collection via the platform**, "TinyTorque is not the organiser" disclaimer (D-076).
- Reportable; hosts with upheld reports lose hosting rights (F-28). Opens UAE-first by country audience, India after the IT-Rules/grievance review.
  **AC** `venue_private` is never present in a response to a non-confirmed attendee (RLS test); listing a meetup without the disclaimer acknowledged is impossible from the UI.
  **Events** `meetup.created`, `meetup.rsvp`, `meetup.checked_in`, `meetup.cancelled`
  **Flags** `world_meetups_irl`

## F-25 Racing

**Rules**

- **Stats model** in code (`domain/races/stats.ts`, versioned, `race_stats_versions`): **base stats from the canonical model's real-car specs** (`catalog_models.specs`, formula v1 documented in the file: 0–100 km/h → acceleration, top speed or an aero estimate from power + drag → top speed, weight/drag/drivetrain → handling), falling back per stat to the segment archetype (neutral when unmatched or fantasy), then scale, condition, rarity bonus, owned tunes (≤ 5 %), driver level (≤ 5 %), combined ≤ 10 %, seeded luck. A test asserts the combined paid/level cap (D-075). Only **verified** specs race — a pending proposal counts as `{}`.
- **Catalogue specs (MV-W08-prep, D-008 pattern)**: a member or the AI scan proposes via `propose_catalog_specs(model, specs, source)` (zod `carSpecsSchema` ↔ SQL `catalog_specs_valid`; `{}`/unknown keys/out-of-range rejected; refused once verified), an admin verifies via `verify_catalog_specs` from `/admin/catalogue` (native-input editor, D-027). Specs columns are RPC-only (guard trigger).
- **Formats**: time trial (solo vs ghost), challenge (head-to-head to a handle/club), event (8/16-car bracket at a garage), season league (monthly points).
- **Execution**: `enter_race` RPC (ownership, item public, one entry per user, fee via `spend_tokens` `spend_race_entry` for bracket events only — platform fee); `lock_race` sets the seed; Edge job `run-race` writes `race_results` once (immutable); replay renders from seed + stats version; disputes = re-run the seed.
- **Prizes**: XP, trophy items (earned-only), titles, badge progress, season points. **Never credits.** Free-entry community races may award small earn-budget bonuses (`earn_race_participation`, capped) — the rules engine keeps "paid entry → credit reward" impossible.
  **AC** Re-running a race with the same seed + stats version yields identical results (determinism test); `race_results` has no update/delete policy; a paid-entry race cannot carry a credit reward (test on the rules table).
  **Events** `catalog.specs_proposed`, `catalog.specs_verified`, `race.created`, `race.entered`, `race.locked`, `race.completed`, `race.cancelled`
  **Flags** `world_races`

## F-26 Progression, quests & earning

**Rules**

- Reuses F-13 XP/levels; new XP rules for World actions (visit, kudos given/received, host, attend, race, win, quest).
- **Quests** from a rules table (`quests`: 3 daily + 3 weekly), progress by event consumer (`quest_progress`), rewards = XP + small credits + occasionally an earned-only item. Daily login streak (+1/day, +5 at 7 days).
- **Earn engine**: never a client call. Consumer on `domain_events` calls `earn_tokens(user, reason, amount, key)` (service-role/trigger only) with the **daily ceiling (placeholder 15)** and idempotency (rule + user + period) inside. Earned credits are `source = earned`, expire after 180 days (jobs runner posts `expire_earned` rows), spent FIFO before purchased (D-070). Admin "earn freeze" per user.
- **Seasons** (`seasons`, `season_points`): 6–8 weeks, free pass track, seasonal decor, leaderboard reset, end-of-season trophies. **Achievements**: World badges added to `achievements`.
  **AC** XP, quest progress and season points are replayable from `domain_events` (same values after drop + replay); the daily ceiling is enforced in the RPC (pgTAP); `earn_tokens` is not executable by `authenticated`. ✅ MV-W04-01/02/07 — quest progress + season points replay: `supabase/tests/0026_quests_seasons.sql` (`replay_quest_progress` = consumer rows, no re-credit) and `src/domain/quests/rules.test.ts` (shuffled events → identical rows); ceiling / idempotency / FIFO earned-first / 180-day expiry / `authenticated` denied for `earn_tokens`, `expire_earned_tokens` and `credit_tokens`: pgTAP 0026 (59 assertions), D-089. Daily login +1 and the 7-day +5 ✅ (consumer). ✅ MV-W05-03/04/06 — garage score replay (pgTAP 0027: zero + `world_recompute_all_scores()` = the consumer's number; `src/domain/world/score.test.ts` shuffled events → same score), season track milestones paid once by key + `rollover_season` idempotent (pgTAP 0027; `src/domain/quests/season.test.ts`), admin earn freeze (`admin_set_earn_freeze`, `earn_tokens` → NULL while frozen, pgTAP 0027), World badges seeded (`world_first_visit`, `world_kudos_10`, `world_host`, `world_season_finisher`; received kudos pay the owner via `gamification_events`), `/world/season` page (D-093), D-091. Still open: World XP rules into F-13 (`quest.completed` → XP, MV-W04-03), jobs schedule + T-14 d expiry notice + `rollover_season()` / `world_recompute_all_scores()` schedules (MV-W04-04), `quest.reset` emission (jobs); `world_host` unlocks once W06 emits `meetup.ended`.
  ✅ MV-W04-04 — jobs runner: `run_world_job` dispatcher + pg_cron `world_*` schedules + Edge Function `jobs` (`JOBS_SECRET`); `quest.reset` once per window, T-14 d `tokens.expiring_soon` event + `tokens_expiring` notification once per batch, `expire_earned_tokens` / `rollover_season` / `world_recompute_all_scores` scheduled, idempotent re-runs, `job_runs` log + `/admin/world/economy` "Job runs" (pgTAP 0028, 41 assertions; Deno tests on the pure helpers), D-095 (proposed).
  **Events** `quest.progressed`, `quest.completed`, `quest.reset`, `tokens.earned`, `tokens.expired`, `tokens.expiring_soon`, `season.started`, `season.ended`, `season.milestone_reached`, `season.finished`, `world.score_updated`, `user.earn_frozen`, `user.earn_unfrozen`, `xp.granted`, `badge.unlocked`
  **Flags** `world_earn`

## F-27 Shop & economy surfaces

**Rules**

- `/world/shop`: garage levels, decor, themes, tunes, consumables (Spotlight = 24 h placement on "Open garages", labelled). Prices are data (`world_levels.price`, `world_items.price`, D-070); earned-only items (`price IS NULL`) are visible, never purchasable; `min_level` gates items; season-limited items carry `season_id`.
- `buy_world_item(item_id, key)`: active item, not earned-only, garage level ≥ `min_level`, durable kinds (everything but `consumable`) one-per-user and idempotent on user+item, consumables idempotent on the caller's key; spend via `spend_tokens` (`spend_world_item`) with an `entitlement_grants` receipt of kind `world_item` (levels: `world_level`); inventory row carries `ledger_id`, `durable`, `acquired_via`.
- `/tokens` gains "What credits buy in the World"; `/tokens/history` shows World reasons (labels shipped in W01). `<Paywall>` → `/tokens` when short.
- Refunds/chargebacks per 07 §3.3: negative balance locks spending + banner; durable items revoked only on a second chargeback.
  **AC** earned-only → `earned_only`; inactive → `item_not_found`; below `min_level` → `level_too_low`; second durable purchase → `already_owned`; short balance → `insufficient_balance` with nothing written; each paid purchase emits `world.item_bought` with the price paid (pgTAP). Balance = Σ ledger (property test, F-11) still holds. ✅ MV-W05-01/02 — full catalogue (placeholder data, D-086/D-091) with level-locked, season-limited (`season_closed` outside the window) and earned-only labels; Spotlight 24 h = `spend_spotlight` + `world_inventory.expires_at` + `spotlight_active` + `world_open_garages.spotlight_until`, labelled (pgTAP 0027); decor slots in the editor, placement rule (decor / signage / trophy only → `item_not_placeable`) + `world.item_placed` (`src/domain/world/service.test.ts`); receipts inline + `/tokens/history`; screens D-092 (proposed); harness Playwright `e2e/world.spec.ts`.
  **Events** `world.item_bought`, `world.item_granted`, `world.item_placed`, `world.level_up`, `tokens.spent`
  **Flags** `world_shop` (`world_shop` + `world_earn` = economy freeze)

## F-28 World trust, admin & ops

**Rules**

- Report on every World entity (`reports.target_type` extended), block hides both ways everywhere, host mute/kick/ban in rooms and meetups, clean-language validator on names/titles/guestbook/room messages, platform art only.
- Host eligibility ≥ Level 2 and no upheld report in 90 days; two upheld reports = automatic hosting suspension. Audit trail = `domain_events`.
- `/admin`: World group in the flags editor (toggle + country/cohort audience helpers — W01), World report queues, economy dashboard (07 §3.4 weekly metrics: sinks ÷ sources, earned vs purchased, cap hit rate, breakage), earn freeze, revoke item, re-run race from seed, cancel meetup with refund, cost guards/alerts (Realtime connections, Edge invocations, PostHog volume).
- Runbook entries: "earn exploit", "race ran twice", "meetup room abuse" (06 §5 placeholders).
  **AC** Flag edits are admin-only (RLS) and logged as `flag.updated`; economy dashboard numbers are SQL over the ledger `source`/`reason` columns, no second balance. ✅ MV-W05-05/06 — `/admin/world/economy` (`world_economy_weekly` + `world_economy_summary`, admin/backend only — pgTAP 0027; ratios in `domain/admin` Vitest), earn freeze on `/admin/users` (`admin_set_earn_freeze`, events, `earn_tokens` → NULL), runbook 06 §5 "earn exploit" + weekly review; screens D-094 (proposed).
- Reports with `target_type` `garage` resolve warn/suspend against the owner; `guestbook` reports resolve against the line's author and offer `hide_guestbook`, which hides through the same RPC the host uses (one `world.guestbook_hidden` event) — pgTAP 0024.
- ✅ MV-W07-05 — host / club-owner eligibility (`world_host_ineligible_reason`: F-13 level ≥ 2, no upheld report in 90 days, no suspension), automatic hosting suspension at two upheld reports with `world.host_suspended` + a `hosting_suspended` notification (sent only where the World is on for that collector), admin lift + appeal note, `meetup` / `club` report targets, `/admin/world/hosting` (meetup + club report queues, suspensions table): pgTAP 0030, `src/domain/clubs/state.test.ts`; D-105 §5 / D-106 proposed.
  **Events** `flag.updated`, `report.created`, `report.resolved`, `user.suspended`, `world.host_suspended`, `world.host_reinstated`, `world.host_appeal_noted`
  **Flags** all `world*`

## F-29 Story chapters & the drive map (W13, D-117 / D-118 / D-119)

**Rules**

- A chapter = ordered `quests` rows (`cadence = story`, `chapter`, `step`), one all-time period from the quest epoch; evaluated by `world_story_evaluate` from `domain_events` (same counters and completion path as F-26), live from the consumer on any event a story rule names and on demand from `world_story_sync()` (authenticated, self only, idempotent — the panel / drive page call it on load).
- `rule.filter` (jsonb object) narrows any quest rule to events whose payload contains it. The finale step counts the chapter's own `quest.completed` events (`chapter`, `final:false`) and grants the chapter item (earned-only, `price null`).
- Rewards go through `world_quest_complete` → `earn_tokens` (daily ceiling, D-070), season points, `world_inventory`. No new ledger reason, no second balance.
- Gate: `world_story` AND `world_earn` (both halves: the story pauses under the economy freeze). Chapter n+1 is locked in presentation until n is complete; progress still accrues.
- `/world/drive`: a real OpenStreetMap district on a canvas (D-117 / D-120; `scripts/osm-district.mjs` → `public/world/districts/<id>.json`, fetched, ODbL attribution on the page), every place a real building that deep-links to an existing screen, the same places as plain links under the canvas; a dark feature is not a place. Free driving with building collision and an off-road speed cap; keys / d-pad / tap a building or road to route there (A* on the road graph); Enter opens the place; reduced motion teleports; day / night from the theme. Car position per district in localStorage only.
- Default view = 3D chase camera in raw WebGL (D-121; `gl/*`), same district / physics / places; M toggles the painted map; WebGL failure falls back to the map. Taps hit the ground plane and route the car.
- Heads-up navigation (W16, D-122): the step's place is guided — route line on the road / minimap / map, turn banner with real street names and distances, End; detours re-route after 0.9 s more than 24 m off the line (from a road only), the banner shows the distance off the way meanwhile; arrival clears it. Notables (landmarks, civic kinds, big named buildings, named parks, stations, places) float as labels in view, announce as "Passing …", list as Along the way (side) and Nearby (distance + bearing). Pure `city/nav.ts`.
- Diecast models everywhere (W16-07, D-124): every car is lofted from a shape (`gl/carShapes.ts`) — six generic bodies, twelve signature models picked from the catalogue name (R34, 911, Supra, Mustang, Mini, Beetle, Defender, G-Class, Jimny, Kombi, wedge, F40), bus and auto for traffic; arches, greenhouse with pillars, shaped lamps, wing / rails / spare / bed, turning wheels. Traffic stamps cached `traffic`-detail models within 100 m, boxes beyond. Harness: `?car=<shape>`, `?cam=close|front`.
- Collectors on the road (W16-08, D-124, behind `world_presence`): a Realtime Presence channel per district carries handle / name / car / shape / paint / pose once a second while moving; others appear as their diecast with a name over the roof, in a "Collectors on the road" list (distance + bearing, link to their garage) and as a callout within 28 m ("Rafiq passing on your left · Toyota Supra"). Harness: `?ghost=1` simulates Rafiq's Supra driving the places in a loop. Analytics `world.drive_collector_passed`.
- `/world` gains a "Your story" panel (current chapter, steps, finale, Drive button) while `world_story` is on for the viewer.
  **AC** pgTAP 0035: story rows never in `current_quests()`; sync completes pre-existing steps once (credits, XP, item idempotent); a declined RSVP does not count, a going one does; the finale fires exactly once from the other steps' completions, never its own; a nested consumer fire leaves `mv.earn_rpc` as found; replay keeps story rows and their XP; RLS keeps progress to its owner. Vitest: `buildStory` / `computeStoryProgress` mirror the SQL; the city engine on a toy district — graph nodes shared at junctions, nearest road, A* routing avoids buildings, one-way penalty, collision walls, off-road cap, autopilot reaches a door, civic/garage place assignment is deterministic and never shares a building, trees never stand in a building, traffic stays on roads. Playwright: the story panel on `/world`, the drive page's HUD + places list through the harness; `world-drive` in the theme matrix.
  **Events** `quest.progressed` (+ `chapter`, `step`), `quest.completed` (+ `chapter`, `step`, `final`), `world.item_granted`; client analytics `world.drive_arrived` (kind only), `world.drive_rerouted` (district only).
  **Flags** `world_story`, `world_earn`, `world_shop` / `world_meetups` (which places exist)

## Stretch register (pull in only when a sprint has slack)

Daily quest · Trending sort · Pro profile flair · Follow button + follower counts · Wishlist match notifications · Email notifications via Resend · Seller reply to review · Visual search (camera → candidates → catalogue match → listings) · Undo-toast for delete · Photo URL column in CSV import.
