# Environment Variable Reference

**Updated:** 2026-09-01 · Every variable the code reads, where its value comes from (exact path), and which process needs it. Generated from a code sweep, not memory. Secrets are marked 🔑 (belong in Render's env store / local `.env` only — never in git).

## Where env files live (dev)

| File | Read by | Contents |
|---|---|---|
| `/.env` (repo root) | API (dotenv walk-up), scripts | Everything below except web-only |
| `apps/web/.env.local` | Next.js web | `NEXTAUTH_SECRET` (same value as root!), `NEXTAUTH_URL`, `NEXT_PUBLIC_*` — **Next.js cannot see the root `.env`**; missing this file = sign-in fails with `error=Configuration`/`NO_SECRET` |
| `packages/database/.env` | Prisma CLI | **ONLY** `DATABASE_URL` — Prisma auto-loads this file first and first-set wins, so anything else here shadows the root |

In production (Render) there are no files: every value is a service env var (blueprint `render.yaml` wires the non-secrets; `sync: false` entries are pasted in the dashboard).

## Core — API service

| Var | 🔑 | Purpose | Where to get it |
|---|---|---|---|
| `DATABASE_URL` | 🔑 | Owner Postgres connection (migrations, system surfaces) | Dev: compose default. Prod: auto-wired `fromDatabase` in the blueprint; visible at hg-postgres → Info → Internal Connection String |
| `HG_APP_PASSWORD` | 🔑 | Password for the `hg_app` RLS role (`withTenant` derives the app connection from `DATABASE_URL` + this) | You generate (`openssl rand -base64 24`); must equal the password used in the `CREATE ROLE hg_app` SQL |
| `APP_DATABASE_URL` | 🔑 | Optional full override for the hg_app connection | Only if the derived URL is wrong (rare) |
| `REDIS_URL` | 🔑 | BullMQ, SSE pub/sub, rate limiting | Dev: `redis://localhost:6379`. Prod: auto-wired `fromService`; hg-redis → Info |
| `NEXTAUTH_SECRET` | 🔑 | Session-token signing — **identical value on api AND web** or every API call 401s after sign-in | You generate: `openssl rand -base64 32` |
| `PORT` | | HTTP port (default 3001) | Render injects it; never set manually there |
| `NODE_ENV` | | `production` enables prod guards (seed refusal etc.) | Blueprint sets it |
| `WEB_ORIGIN` | | Comma-separated, dual purpose: CORS allowlist (all entries) AND Stripe checkout success/cancel redirect origin (FIRST entry) | Prod: `https://www.snotnoselegal.com` (blueprint sets it). Dev: set it with your browsing host first — unset, redirects default to localhost and a LAN-IP test lands on the wrong host after payment (hit live 2026-09-01) |

## AI & document pipeline — API service

| Var | 🔑 | Purpose | Where to get it |
|---|---|---|---|
| `DOC_CLASSIFIER_MODEL` | | Tier-1 document classifier model (checklist filing) | Default `claude-haiku-4-5-20251001`; falls back to regex heuristics on any failure |
| `NODE_OPTIONS` | | Node heap cap for the api process (`--max-old-space-size=<MB>`) | Every queue worker runs inside the api process; cap the heap below the plan's RAM so it trims itself instead of being OOM-killed mid-document. **Starter 512 MB → `400`; Standard 2 GB → `1536`.** Blueprint sets 1536 (api on Standard since 2026-09-06). |
| `INGESTION_CONCURRENCY` | | Documents digitized at once (per instance) | Default 2 in code; blueprint sets **2** (Standard). On a starter plan use 1. Each document is parsed whole in memory (several × file size). Raise to 2–3 on Standard. Integer 1–16; nonsense is ignored with a warning. |
| `ANALYSIS_CONCURRENCY` | | Analysis runs at once (per instance) | Default 2; blueprint sets **2** (Standard); 1 on starter. |
| `ZIP_CONCURRENCY` | | ZIP archives unpacked at once | Default 1. Leave at 1 unless the plan is generous — an unpack holds the archive in memory. |
| `AUTO_APPROVE` | | `1` releases every run that clears the quality gates (FR-7 verification, screens, grounding ratio, advice lint) to READY + report + email; anything else holds in QA_REVIEW | Blueprints set **1** on api and api-staging (founder decision 2026-11-10: two-hour promise, no human review). `AUTO_APPROVE_MIN_FINDINGS` (1), `AUTO_APPROVE_MAX_DROP_RATIO` (0.5), `AUTO_APPROVE_SPOTCHECK_PERCENT` (10) tune the gates; see runbook. |
| `DOC_CLASSIFIER_USD_FACTOR` | | Price ratio of the classifier model vs the MODEL_USD_* rates, for cost estimates | Production 0.1 (Haiku $1 vs Fable $10); dev/default 0.2 (vs Opus $5) |
| `ANTHROPIC_API_KEY` | 🔑 | Claude analysis engine | console.anthropic.com → API Keys (rotated for prod — dev key transited chat) |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | 🔑 | S3 + Textract | AWS IAM → the least-privilege user (S3 rw on the case-documents bucket for THAT environment + the eval corpus, + Textract Start/Get only). Prod and dev should use different keys, each scoped to its own bucket |
| `AWS_REGION` | | Bucket/Textract region | `us-east-2` |
| `S3_BUCKET` | | Case-documents bucket — **separate per environment** (2026-09-09) | Production: `snl-case-documents-327600375718` (CORS: snotnoselegal.com origins only). Dev: `snl-case-documents-dev-327600375718` (CORS: localhost + LAN). Same settings on both: versioning, AES256, public access blocked, lifecycle (noncurrent 35d, MPU abort 7d, IA at 90d). Never point two environments at one bucket — dev test uploads landed in the production bucket for a week. |
| `EVAL_CORPUS_BUCKET` | | Encrypted reference corpus (seed `--corpus`) | `snl-eval-corpus-327600375718` |
| `S3_ENDPOINT` | | Optional S3-compatible endpoint override | Unset in real AWS |
| `CLAMD_HOST` | | Arms the ENG-4 malware scan (`host` or `host:port`, default port 3310); unset = uploads log "NOT scanned" | Dev: `localhost` with `docker compose --profile scan up -d clamav`. Prod: auto-wired `fromService` (clamav) |
| `ANALYSIS_MODEL` | | Engine. **Deliberately differs by environment (PO 2026-09-11):** production `claude-fable-5-1` (render.yaml); dev/CI/tests `claude-opus-5` (`.env`, code default) — close in quality, half the price for testing | Rates (`MODEL_USD_*`, `DOC_CLASSIFIER_USD_FACTOR`) move with it: 10/50/0.1 for Fable, 5/25/0.2 for Opus |
| `ANALYSIS_ENGINES` | | Comma list → multi-engine union (Advanced tier) | choice; default single |
| `ANALYSIS_FALLBACK_MODEL` | | Engine a refused screen is retried on, once (client-side; server-side fallbacks crashed the stream helper) | Default `claude-opus-5` when the engine is Fable; empty when the engine is already Opus |
| `ANALYSIS_PROMPT_SET` | | `v1` (launch prompts) or `v2` (2026-09-27: preserved-error and identification screens, per-finding preservation / vehicle / harm standard / develop / dependsOn). render.yaml sets `v2` (PO go-ahead 2026-09-27). Code default without the var: `v2`, except `NODE_ENV=production` which falls back to `v1`, so rollback is flipping the one render.yaml value. Prompts are a model change under NFR-1: after any prompt-set change, re-run the Gary case and score it — from the ops console (`/ops/cases/<id>`: *Run the analysis again*, then *Score latest run*; see `docs/evaluation/ledgers/README.md`) or the CLI (`pnpm --filter api exec tsx scripts/eval-run.ts <gary caseId> docs/evaluation/ledgers/gary.json`) | choice |
| `ANALYSIS_SAMPLES` | | Self-consistency passes 1–3 (recall-tuned: 2) | choice |
| `ANALYSIS_BATCH` | | `1` = Message Batches (50% price, live fallback) | choice; validated |
| `ANALYSIS_BATCH_BUDGET_MS` | | Batch stage budget before live fallback (default 4h) | choice |
| `ANALYSIS_BATCH_MAX_RECORD_TOKENS` | | Records above this run live-sequential (default 400k) | measured — see runbook. With the pre-warm below, batch no longer races the cache, so this gate can be raised once a warmed run shows cache reads on every item |
| `ANALYSIS_CACHE_PREWARM` | | `1` (default): before each batch, one 1-token live request writes the record to a **1-hour** cache; batch items carry the same 1h breakpoint and read it. `0` disables | Cost model: Fable $40 → ~$24 per Gary-sized case (model_landscape_2026-09.md §2). The pre-warm is recorded as provider `<model>#prewarm` in CostRecord |
| `MODEL_CACHE_READ_MULT` / `MODEL_CACHE_WRITE_MULT` | | Cache-hit / 5m-write price multipliers vs base input for the COGS estimator | Blueprint sets read 0.025 (Fable 5.1); dev/default 0.1 (Opus/Sonnet). Write default 1.25 |

## Commerce — API service

| Var | 🔑 | Purpose | Where to get it |
|---|---|---|---|
| `SITE_CLOSED` | | **Closed mode (2026-12-13).** `1` makes the api answer 410 `{ closed: true }` to every request that starts new business (free check, account, checkout and promo, counsel sign-up, matters, quotes, packs, invitations, Record Desk requests) and stops the pending-appeal reminder emails. Sign-in, existing cases, uploads for paid reviews, downloads, export, deletion and the staff console are untouched. Read per request | Blueprints set **1** on api and api-staging while the site is closed. Unset or `0` = open. See `docs/operations/site_closure.md` |
| `STRIPE_SECRET_KEY` | 🔑 | Payments (`sk_live_…` in prod) | Stripe Dashboard → Developers → API keys (live mode) |
| `STRIPE_WEBHOOK_SECRET` | 🔑 | Verifies webhook signatures (`whsec_…`, per endpoint) | Create the endpoint first (Dashboard → Webhooks → `https://api.<domain>/webhooks/stripe`) → Signing secret → Reveal |
| `STRIPE_AUTOMATIC_TAX` / `STRIPE_TAX_CODE` | | Stripe Tax flag + product tax code (default `txcd_20030000`) | Set per the TX sales-tax determination |
| `PRICE_REVIEW_CENTS` / `PRICE_OVERAGE_CENTS` / `PRICE_RERUN_CENTS` | | Price overrides (defaults 29900/4900/9900) | PO decisions |
| `STRIPE_PRICE_COUNSEL_SHORT` / `STRIPE_PRICE_COUNSEL_STANDARD` / `STRIPE_PRICE_COUNSEL_EXTENDED` / `STRIPE_PRICE_PACK_SHORT` / `STRIPE_PRICE_PACK_STANDARD` / `STRIPE_PRICE_PACK_EXTENDED` | 🔑 | Stripe Price ids (`price_…`) for the counsel ladder (14900 / 24900 / 34900) and the five-record packs (67050 / 112050 / 157050) — the `PriceBookRow` rows seeded from `packages/case-lifecycle/pricing` (persona rollout plan §4, workstream B). **Optional**: unset, counsel Checkout sends `price_data` with the row's cents, so nothing breaks without them; set them once the Products exist so the Dashboard reports by Price | Stripe Dashboard → Product catalog → the product → Price → API ID (live mode in prod, TEST mode on staging) |

## Observability & comms — API service

| Var | 🔑 | Purpose | Where to get it |
|---|---|---|---|
| `SENTRY_DSN` | | Error capture (unset = off). Ingest-only — a DSN can send events, never read them — so it lives as a plain value in `render.yaml` since 2026-09-09 after blueprint syncs dropped it twice | Sentry → Settings → Projects → project → **Client Keys (DSN)**. To rotate: new key in Sentry, update the blueprint value |
| `POSTHOG_API_KEY` | | snl.* funnel events (`phc_…` project token; write-only, browser-safe) | PostHog → Settings → **Project token & ID** |
| `POSTHOG_HOST` | | Region host (default `https://us.i.posthog.com`; EU accounts must set `eu.`) | PostHog settings header/URL shows region |
| `RESEND_API_KEY` | 🔑 | All transactional email (unset = console transport, loudly) | resend.com → API Keys (+ SPF/DKIM DNS records) |
| `EMAIL_FROM` | | From header (default `Family Case Review <noreply@snotnoselegal.com>`) | choice; domain must be Resend-verified |
| `EMAIL_ALLOWLIST` | | **Staging only.** Comma-separated addresses and/or `@domain` entries; a message to anyone else is dropped and logged. Staging also prefixes every subject with `[staging]` (derived from `WEB_ORIGIN`). Unset in production and dev = no restriction | `render.staging.yaml` value; listed in `scripts/env-drift.cjs` STAGING_ONLY |
| `MODEL_USD_PER_MTOK_IN/OUT`, `MODEL_CACHE_READ/WRITE_MULT`, `TEXTRACT_USD_PER_1K_PAGES` | | Cost-telemetry estimate rates (tokens are truth, dollars estimates) | Current Anthropic/AWS price sheets |
| `EVAL_GATE_TOKEN` | 🔑 | Bearer for the weekly eval gate's machine path (`.github/workflows/eval-gate.yml` → `POST`/`GET /ops/eval/runs` on **api-staging**, workstream J). Opens exactly those two routes as an Ops administrator; the same bearer on any other route is a 401. Unset = the machine path does not exist (the workflow then skips with a notice). Declared on `api` only for blueprint parity — leave it unset in production | You generate: `openssl rand -base64 32`; paste the same value in Render → api-staging → Environment and in GitHub → Settings → Secrets and variables → Actions → `EVAL_GATE_TOKEN` |

## Web service (Next.js)

| Var | 🔑 | Purpose | Where to get it |
|---|---|---|---|
| `NEXTAUTH_SECRET` | 🔑 | **Same value as the api's** | see above |
| `DATABASE_URL` | 🔑 | **Required on web too** — NextAuth's `authorize()` and the session callbacks query Prisma from the Next.js server; missing = every sign-in shows "The service is temporarily unavailable" (`ServiceUnavailable`) | Blueprint auto-wires `fromDatabase`; if the dashboard shows it missing, paste hg-postgres → Info → Internal Connection String |
| `NEXTAUTH_URL` | | Canonical site URL | Prod `https://www.snotnoselegal.com`; dev the address you browse (localhost or LAN) |
| `COOKIE_DOMAIN` | | Session-cookie Domain attribute so www's cookie reaches api.snotnoselegal.com | Prod ONLY: `.snotnoselegal.com` (blueprint sets it). NEVER set in dev — a domain attribute breaks localhost/LAN cookies. Unset = NextAuth default host-only cookie |
| `NEXT_PUBLIC_API_URL` | | Where the browser calls the API | Prod `https://api.snotnoselegal.com`; dev `http://localhost:3001` or the LAN address for device testing |
| `NEXT_PUBLIC_POSTHOG_KEY` / `NEXT_PUBLIC_POSTHOG_HOST` | | Palette A/B + landing events (same `phc_` token as the api's) | as above |
| `NEXT_PUBLIC_SITE_CLOSED` | | Web twin of `SITE_CLOSED`: `1` sends the selling pages to `/closed`, shows the closure banner and hides every buy / new-work button. Baked in at build, so a change redeploys the web | Blueprints set **1** on web and web-staging while the site is closed; always change it together with the api's `SITE_CLOSED` |
| `TWILIO_ACCOUNT_SID` | 🔑 | **Sign-in alerts (2026-10-31, staff_console.md §12).** The admin's first-sign-in SMS is sent from the web process because `authorize()` runs there. Unset = no SMS; attempts are still logged and the body is printed to the web log | Twilio Console → Account Info → Account SID (`AC…`) |
| `TWILIO_AUTH_TOKEN` | 🔑 | Twilio's API secret for the SID above | Twilio Console → Account Info → Auth Token (rotate from the same page) |
| `TWILIO_FROM` | 🔑 | The number the alert is sent from, E.164 | A number purchased in the Twilio Console (Phone Numbers → Buy; ~$1.15/mo), SMS-capable, A2P-registered for US traffic |
| `ADMIN_SMS_TO` | 🔑 | The admin's phone, E.164 — the ONLY recipient the product ever texts. Unset = alerts off, sign-ins still logged. At most 20 alerts per rolling hour per process | The founder's mobile, e.g. `+15125550100`. Same four on `web-staging` (parity); staging prefixes the body with `[staging]` |

## Bootstrap / seed only (never set on services)

| Var | Purpose |
|---|---|
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `SYSTEM_TENANT_NAME` | One-shot admin bootstrap: `DATABASE_URL=<prod> ADMIN_EMAIL=… ADMIN_PASSWORD=… pnpm --filter @hg/database db:seed` |
| `ADMIN_BACKUP_EMAIL` | Optional, same seed run: stores a **verified** backup email on the admin account (the founder running the seed is the verification) — password-reset links can then go to it (your_account.md "Backup email"). Must differ from `ADMIN_EMAIL`. Unset = the backup on the account is left as it is. Seed-only: never on a service, never in a blueprint; the seed logs that it was set without printing the address |

## Legacy (read by parked code, safe to leave unset)

`GEMINI_API_KEY`, `GOOGLE_GENAI_API_KEY`, `OLLAMA_BASE_URL`, `NEO4J_*` — pre-pivot embedding/graph paths; nothing on the product path reads them.

## Staging (added 2026-10-18)

Two Blueprint instances, two files: **snotnoselegal-prod** syncs `render.yaml` from the founder-only `production` branch (`api`, `web`, `hg-postgres`, `hg-redis`, `clamav`); **snotnoselegal-staging** syncs `render.staging.yaml` from `main` on every merge (`api-staging`, `web-staging`, `hg-postgres-staging`, `hg-redis-staging`, `clamav-staging`; set the instance's Blueprint Path to `render.staging.yaml`). `scripts/env-drift.cjs` fails CI when a staging service's variable set differs from its production twin. The variable set is identical to production; the values are a separate secret set (Stripe TEST keys and a test-mode webhook, a separate Anthropic key, staging S3 buckets with their own IAM user, a separate Sentry project, a Resend key used only behind the recipient allowlist). Hosts: `https://staging.snotnoselegal.com` and `https://api.staging.snotnoselegal.com`, with `COOKIE_DOMAIN=.staging.snotnoselegal.com` so staging sessions never share the production cookie jar, and a `NEXTAUTH_SECRET` that differs from production so a staging token never verifies on production. Data: a scrubbed copy of production as the baseline (`pnpm staging:baseline`, runbook → Staging baseline data) while production holds only the founder's test and reference cases; staging-only accounts are added on top. The day a real family is in production the baseline is built from a curated set instead, never from the live database. Secrets the script needs live in `.env.prod` (`STAGING_DATABASE_URL`, optional `STAGING_BASELINE_PASSWORD`, `STAGING_S3_SOURCE_BUCKET`/`STAGING_S3_TARGET_BUCKET`); none of them are service variables. After every merge to `main` the **Staging E2E** workflow (`.github/workflows/staging-e2e.yml`) waits for both staging services to report that commit (`/api/version` on web, `/healthz` on api, both from Render's `RENDER_GIT_COMMIT`) and runs the Playwright suite against `https://staging.snotnoselegal.com`; a red run means the commit is not promotable. Promotion: `git push origin <tag>:production` after the release checklist in `../implementation/persona_rollout_plan.md` §7; rollback is the previous tag.
