# Mini Vault — project memory for Claude Code

> Live since Sprint 0. Keep under 200 lines (guard.sh enforces). Long-form lives in `docs/plan/`.

## What this is

Diecast car collector platform: personal garage (manual / AI scan / CSV), public profiles, marketplace with offers & trades settled **offline**, token economy (Stripe one-time packs) funding AI scans and Pro. Pilot: invited collectors in **UAE + India**. Long-term: collectors' garages become a shared multiverse — we are NOT building that now, only keeping the data model ready (canonical catalogue, event log, domain layer, media rows).

Handover from Varun (design + Phase-1 Next.js/Supabase prototype). Owner/CTO: Sreejith. Solo builder + Claude Code, 1-week sprints.

## Session protocol — do this every session, in this order (D-023)

**Start**

1. Read `docs/plan/PROGRESS.md` (state, active task, blockers, next action).
2. Read `docs/plan/DECISIONS.md` — at least the ID + Decision columns. It is append-only and binding.
3. Read ONLY the task row in `docs/plan/05-sprint-plan.md` and the F-xx section in `04-feature-specs.md` / table section in `03-data-model.md` that the task touches. Do not read whole docs; use grep for the rest.
4. Reply with: task ID, the D-xxx rows this task touches, files you will change, migration yes/no, tests you will add. Wait for "go".

**During**

- One task per session. If a second task is unavoidable, finish and hand off the first (update PROGRESS.md) before starting.
- Before touching anything an accepted D-xxx covers: quote the ID and confirm. Contradicting one = stop, don't work around it.
- At natural checkpoints (migration applied, tests green) update PROGRESS.md **then** compact context; the summary must carry task ID, D-xxx touched, files changed, what's left.
- Reference files by path; never paste whole files into chat. Prefer targeted reads (`grep -n`, line ranges).
- If a spec (04) and Varun's prototype disagree, or a decision is missing → stop, write the question into PROGRESS.md › Blockers, ask.

**End**

1. Update `docs/plan/PROGRESS.md`: task board status, last session, next action, blockers, session log row (keep ≤ 5 rows).
2. If any decision was made, append a row to `docs/plan/DECISIONS.md` (never edit old rows; bump "Next ID").
3. Run `bash docs/plan/tools/guard.sh`; fix or explain failures in the PR.
4. Docs travel in the same PR as the code.
5. On sprint-end sessions: run the release checklist (06 §5), promote to prod, record prod version + date in PROGRESS.md.

## Claude Code project config (`.claude/`)

`/task MV-Sn-nn` runs the Start protocol · `/handoff` runs the End protocol · `/decide <text>` appends a DECISIONS.md row. Hooks: SessionStart prints PROGRESS.md; PreToolUse blocks edits to applied migrations, `theme.ts`, `globals.css`; Stop reminds about hand-off. `settings.json` denies `git merge/rebase/push --force`, pushes to `main`/`staging`, `db push`, `gh pr merge`, `.env` reads — these are Sreejith's actions (D-002, D-039, D-040).

## Read first (reference, not every session)

`05-sprint-plan.md` sprints/tasks · `04-feature-specs.md` rules & AC · `03-data-model.md` schema & migrations · `02-architecture-blueprint.md` ADRs · `06-engineering-standards.md` full contract.

## Stack (D-004)

Next.js 16 (App Router, RSC, Server Actions) · React 19 · TypeScript strict · Tailwind 4 + shadcn/ui **primitives only**, restyled to Varun's 6 theme token sets on `[data-theme]` · Supabase (Postgres+RLS, Auth phone/email OTP, Storage private buckets, Realtime, Edge Functions Deno) · zod · TanStack Query (client lists only) · Vitest · pgTAP · Playwright · Sentry · PostHog · Stripe Checkout · Anthropic vision (Edge Function `ai-scan`). Region ap-south-1 / Vercel bom1 (D-005).

## Non-negotiable rules (each maps to a DECISIONS.md row)

1. One task → one branch `mv/S{n}-{id}-{slug}` (or the sprint branch when unattended) → one PR titled `[MV-Sn-nn] …` **into `staging`**. Never merge; Sreejith reviews. `main` only changes via a `staging → main` PR merged with a merge commit after the Sunday demo. (D-002, D-020, D-035, D-039)
2. Task ≥ 2 h: short plan in the PR first, wait for "go". (D-020)
3. Order: migration → `pnpm gen:types` → domain schema/types → repo → service + Vitest → UI → Playwright (critical flows) → docs. (D-020)
4. Schema changes ONLY as `supabase/migrations/<YYYYMMDDHHMMSS>_name.sql` (`supabase migration new <name>`). Never edit an applied migration. Destructive changes ship in two releases. (D-006)
5. `@supabase/*` imports only in `src/domain/*/repo.ts` and `src/lib/supabase/*`. Components/routes call `domain/*/service` only. (D-007)
6. zod at every boundary (actions, route handlers, Edge bodies, CSV rows, AI output). (D-013)
7. Entitlements asked ONLY via `domain/entitlements`; DB triggers/RPCs are the backstop. (D-003, D-021)
8. Offer status changes ONLY via RPC `transition_offer`; token balance ONLY via RPC `spend_tokens` / Stripe webhook. (D-021)
9. Every service mutation emits a `domain_events` row; XP/badges/notifications consume events. (D-009)
10. Money, messaging, AI, ranking features sit behind a feature flag. (D-018)
11. User-facing strings via `t()` keys in `src/lib/i18n/en.json`.
12. **UX fidelity (D-027):** Varun's prototype is the visual and interaction reference — 6 themes with the exact `theme.ts` values, same screens, same flows, same copy tone. Build with the existing patterns (cards, sheets, bottom nav, toggles, carousels). Do NOT introduce new complex components (data grids, kanban, command palettes, multi-step wizards beyond what the prototype has, dashboards with charts beyond Top Brands). shadcn = accessible primitives restyled to tokens, nothing more. A screen that deviates needs Sreejith's call logged in DECISIONS.md (D-115: Varun's sign-off is no longer required for anything). **Structure/flow/copy reference = handover commit `fd3b02d`** (`git show fd3b02d:src/app/(auth)/login/page.tsx` etc.). **Visual-detail reference (icons, illustrations/imagery, card styling, elevation/spacing) = `garage-log-147.html`, D-044** — it replaces `fd3b02d` specifically for how things _look_ (real stroke SVG icons per `src/components/icons.tsx`, not emoji; photographic/illustrated card art) on any screen this sprint touches; it does NOT pull that mockup's feature scope forward (its Garage/Profile show XP/levels/badges = F-13/S8, ratings = F-10, a chat assistant — none spec'd for now) — every screen's _feature_ scope still follows the sprint plan. Its onboarding is India-only (no country step); D-001/D-012 still require one, added on top of its step style (D-044). **Motion reference = `garage-log-147.html`, D-045** — button/card press micro-interactions, the OTP-verify spinner, onboarding loader dots, progress-bar fill transition, and the No-Photo car-silhouette placeholder image are ported from it (see `src/components/Loaders.tsx`, `public/car-placeholder.png`), but only for screens that already exist in the app; motion tied to features not yet built (confetti, notifications, ratings, visual search, Pro badges, marketplace ads) stays out, same boundary as D-044. Screens the prototype lacks (e.g. `/u/[handle]`, settings, admin) are composed ONLY from its existing pieces: `panel`, `toggle-row`, `CarCard` grid, `btn-primary/secondary/danger`, `muted`, `field-error`, native `<select>`/`<datalist>`, BottomNav. Prototype forms stay single-page forms; new fields are added to them, never split into steps — **except onboarding (F-01)**: D-042 supersedes this for that screen only, referencing `garage-log-147.html`'s 5-step wizard (account type → name → location → photo(optional) → phone/OTP, progress bar, back button) as the build target for MV-S1-04. **Fidelity is enforced by direct visual review against the prototype, not an automated pixel-diff CI gate (D-056, supersedes D-041's enforcement mechanism only)** — signed-in screens can still be checked against fixture data via `?__visual=1` (`src/lib/visual-fixtures.ts`, never in production). (D-027, D-042, D-044, D-056)
13. Tailwind semantic tokens only (`bg-panel`, `text-cream`, `border-border`…). No hex in components. Check work in all 6 themes at 360px + 1280px. (D-027)
14. `<MediaImage>` for all images; store storage _paths_, never full URLs. (D-010)
15. Never expose `profiles.mobile` or any PII to other users; read others via `public_profiles` view.
16. Stop and report on: failing CI, missing decision, scope beyond the task, spec vs prototype conflict, any D-xxx conflict. (D-023)
17. **Every sprint ends with a production deploy (D-028).** Build so the increment is deployable dark: flag first, feature second. Never leave `main` in a state that cannot be promoted to prod.

## Commands

```
pnpm dev · pnpm build · pnpm lint · pnpm typecheck
pnpm test            # vitest
pnpm test:e2e        # playwright functional smoke (needs BASE_URL)
node scripts/visual-compare-handover.mjs <current-url> <handover-url> out/   # parity proof vs fd3b02d build (see PROGRESS)
pnpm gen:types       # supabase gen types (local stack) → src/types/supabase.ts
DATABASE_URL=… bash scripts/db-validate.sh && DATABASE_URL=…/mv_validate pnpm gen:types:db   # no-Docker path (script adds sslmode=disable)
bash docs/plan/tools/guard.sh        # decision guard (also in CI)
python3 docs/plan/tools/render.py    # regenerate 05-sprint-plan.md + backlog.csv from backlog.json
node scripts/osm-district.mjs --id blr-mgroad --bbox S,W,N,E --origin lat,lon   # drive-map district from OpenStreetMap → public/world/districts/ (D-120)
supabase start | stop | db reset | db diff -f <name> | test db
supabase functions serve ai-scan --env-file supabase/.env.local
```

## Module map

`src/domain/{identity,garage,catalog,ai,marketplace,deals,messaging,tokens,entitlements,gamification,trust,flags,events}` · routes in `src/app/{(auth),garage,market,offers,deals,profile,u/[handle],settings,tokens,admin,api}` · Edge: `supabase/functions/{ai-scan,stripe-webhook,jobs}`.

**Collectors World (H3, parallel track since 2026-10-20, D-066 — ships dark behind `world*` flags):** `src/domain/world` (+ `meetups`, `races`, `clubs`, `quests` as they land) · routes `src/app/world/*` (W02+) and `src/app/api/v1/world/*` (future-client seam) · migrations `*_world_*.sql` · spec `docs/plan/07-collectors-world.md`, plan `08-collectors-world-sprint-plan.md`, **state in `docs/plan/PROGRESS-WORLD.md`** (not PROGRESS.md); legal drafts in `docs/legal/`. Task IDs `MV-Wnn-nn`, same protocol as above.

## Definition of Done (short)

Migration on local+staging with pgTAP · deployable to prod dark behind its flag · service Vitest · UI in 6 themes with loading/empty/error, matching prototype · events emitted · flag if risky · Playwright updated for critical flows · guard.sh + CI green · PROGRESS.md updated · docs touched · reviewed by Sreejith.

## Current sprint

S11 — launch + buffer, fast-tracked to a closed beta. S0–S10 and S11's launch code (invite gate, metered scan) are live on prod (promoted 2026-11-14, #123); the beta now waits on the owner steps. Owner's launch path: `docs/pilot/launch-checklist.md`. Ops docs: `docs/runbook.md`, `docs/release-process.md`, `docs/security-review.md`, `docs/load-test.md`, `docs/pilot/`. See PROGRESS.md.

## Don't

- Don't add H2/H3 features (promoted listings, ranking boosts, 3D, presence) — stretch register only. (D-017)
- Don't paste SQL in the dashboard. Don't write `photos` jsonb after the garage_v2 migration. Don't use service-role key in Next.js.
- Don't refactor outside the task's files. Don't "improve" Varun's UX or invent components. Don't "fix" prototype behaviour without a spec change.
- Don't turn a prototype form into a multi-step wizard, add progress indicators, typeahead/combobox widgets, avatars, charts or animations the prototype doesn't have — **except onboarding**, see D-042, and **except motion already in `garage-log-147.html` for an existing screen**, see D-045. Don't add a UI library (guard.sh lists the banned ones). (D-027, D-041, D-042, D-045)
- Don't rely on chat memory for state — if it isn't in PROGRESS.md or DECISIONS.md, it didn't happen.
