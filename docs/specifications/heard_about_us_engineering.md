# "How did you hear about us?" — engineering design

Status: built 2026-12-04 · UX: [`../design/heard_about_us_ux.md`](../design/heard_about_us_ux.md) · Tests: [`../test_automation/heard_about_us_test_plan.md`](../test_automation/heard_about_us_test_plan.md)

The answer is stored at three levels:

- **Anonymous tally row (`CheckSource`).** One per finished check, written when the check's draft is created. It holds the day, the outcome, the link tag and, later, the answer. It is not linked to any person, so it can outlive the 30-day draft and feed the report.
- **Draft pointer.** `EligibilityDraft.sourceId` lets the answer endpoint, which is addressed by the draft token, find its tally row.
- **The case.** At purchase, the answer and the link tag are copied to `Case`. That is how paid reviews are counted by source.

Nothing reads the answer except the ops report, the staff case file and the family's own data export.

## 1. Data model

Migration `20261204000043_heard_from` is additive only.

```prisma
model CheckSource {           // pre-tenant, no RLS (like EligibilityDraft); counts-grade, no PII
  id          String   @id @default(cuid())
  day         DateTime @db.Date      // Central-time civil date of the finished check; no time of day
  outcome     String                 // the S0 outcome enum
  heardFrom   String?                // HEARD_FROM code, null until answered
  utmSource   String?  // ≤60 chars each, as visitSource() caps them
  utmMedium   String?
  utmCampaign String?
  utmContent  String?
  @@index([day])
}
model EligibilityDraft { … sourceId String? }    // pointer to its tally row; gone with the draft
model Case { … heardFrom String?  utmSource String?  utmMedium String?  utmCampaign String?  utmContent String? }
```

Design choices:

- **The tally row has no token, no answers and no timestamp finer than a day.** Joining it back to a person would need the draft (deleted within 30 days or at purchase) or a time-of-day match against `Case.createdAt`, which it does not carry. Retention is 14 months, matching the analytics plan's raw-event rule. The draft sweep deletes older rows.
- **Text columns, not a Postgres enum.** The code list is additive-only. Validation lives in one shared list, `HEARD_FROM_CODES` in `@hg/case-lifecycle`, so a new choice needs no database-type migration.
- **The case columns are covered by the existing `Case` tenant policy.** No new RLS is needed.
- **One check can produce more than one tally row.** A family who goes back and changes an answer posts a new draft. That over-counts finished checks slightly, the same way drafts already do. The report labels the measure "finished checks", meaning results shown.

## 2. Shared code

`packages/case-lifecycle/heard-from.ts`:

```ts
export const HEARD_FROM_CODES = ['facebook','facebook_group','search','family_friend','inside','organisation','lawyer','news','other'] as const
export type HeardFrom = (typeof HEARD_FROM_CODES)[number]
export const HEARD_FROM_LABELS: { en: Record<HeardFrom,string>; es: Record<HeardFrom,string> }
export function isHeardFrom(v: unknown): v is HeardFrom
export function centralDay(d: Date): string       // 'YYYY-MM-DD' in America/Chicago
```

Card copy lives in `apps/web/lib/content/heard-from.ts`, where the existing EN/ES parity tests reach it.

## 3. API

| Route | Auth | Change |
| --- | --- | --- |
| `POST /eligibility/draft` | public, 30/min | Body accepts optional `visit: { utm_source?, utm_medium?, utm_campaign?, utm_content? }`, each up to 60 characters. Creates the `CheckSource` row (day = `centralDay(now)`), then the draft with `sourceId`. |
| `POST /eligibility/draft/:token/source` | public, 30/min | **New.** Body `{ heardFrom }`, zod `enum(HEARD_FROM_CODES)`. Returns 404 if the draft is missing or expired, and 400 for an unknown code. Sets `CheckSource.heardFrom` and returns `{ ok: true }`. Answering again overwrites: the latest answer wins and is counted once. |
| `POST /checkout/session` | CLIENT | Body accepts optional `heardFrom` (same enum) and `visit` (same shape). Copied into Stripe metadata as `heardFrom`, `utmSource`, `utmMedium`, `utmCampaign`, `utmContent`, five keys of up to 60 characters each, well within Stripe's limits. The free-promo synthetic session carries them the same way. |
| `fulfillCheckoutSession` (review) | system | Reads the draft's tally row. `Case.heardFrom = row.heardFrom ?? meta.heardFrom ?? null`. The link tag comes from the row when it has one, otherwise from the metadata. Invalid metadata values are dropped, never trusted. If the draft's row is unanswered and the metadata has an answer, the row is updated too, so the check-level report counts it. |
| `GET /ops/sources?from=YYYY-MM-DD&to=YYYY-MM-DD` | ADMIN | **New.** SUPPORT is denied by adding the path to `SUPPORT_DENIED_READS`. Defaults to the last 30 Central days. The range is limited to 366 days, and a bad date returns 400. See §4. |
| `GET /ops/cases/:id/file` | ADMIN, SUPPORT | `case.heardFrom` is added to the case-file select. |
| `GET /me/export` | CLIENT | `your-reviews.json` gains `heardAboutUs` (the English label or null). It is the family's own answer, so it leaves with them. |
| Draft sweep (every 6 hours) | system | Also deletes `CheckSource` rows with `day` older than 14 months. |

### 3.1 `/ops/sources` response

```jsonc
{
  "from": "2026-11-05", "to": "2026-12-04",
  "totals": { "checks": 212, "answered": 141, "fits": 120, "paid": 9 },
  "rows": [ { "source": "facebook_group", "checks": 58, "fits": 31, "paid": 4 }, …, { "source": "not_answered", … } ],
  "versusTag": [ { "heardFrom": "facebook_group", "utmSource": "facebook", "checks": 12 }, … ]
}
```

- Checks and fits are `groupBy(heardFrom, outcome)` over `CheckSource` where `day` is in the range. Fits are `fit_trial`, `fit_plea` and `prior_writ_warned`, the outcomes that offer the buy button.
- Paid counts family review cases (no `Matter`, at least one `REVIEW` payment) whose `createdAt` falls on a Central day in the range, grouped by `Case.heardFrom`. Paid ÷ checks is therefore a same-period ratio, not a cohort conversion. The page says so in a footnote.
- `versusTag` groups `CheckSource` rows that have both an answer and a `utmSource`, by `(heardFrom, utmSource)`.
- Rows are sorted by checks, descending, with `not_answered` last.

## 4. Web

| File | Change |
| --- | --- |
| `apps/web/components/HeardFromCard.tsx` | **New** card (UX §3). Props: `token`, `onDone?`. It owns `localStorage['snl_heard']`, the POST, `captureAb('snl.check.source_answered' \| 'snl.check.source_skipped', { source?, outcome })`, focus moves and the live region. |
| `apps/web/app/(daybreak)/check/page.tsx` | Stores the draft token in state. Sends `visit: visitSource()` with the draft POST. Renders `<HeardFromCard>` under `<OutcomeScreen>` when a token exists and the browser has not answered or skipped. The resume path uses the stored token. |
| `apps/web/app/(daybreak)/buy/page.tsx` | On the account step, an optional `<select>` appears when `snl_heard !== 'answered'`. The value is held in state and sent as `heardFrom` (plus `visit`) on `/checkout/session`. |
| `apps/web/app/ops/sources/page.tsx` | **New** ADMIN page (UX §7). |
| `apps/web/app/ops/layout.tsx` | Nav gains `['/ops/sources', 'Sources']`, which SUPPORT does not see. |
| `apps/web/app/ops/cases/[caseId]/page.tsx` | Meta line shows "· heard: <label>" on family cases. |
| `apps/web/lib/ab.ts` | `captureAb` honours `navigator.globalPrivacyControl`: when it is set, nothing is sent. This applies the analytics plan §2 rule to every first-party event, not only the new ones. |
| `apps/web/app/(daybreak)/privacy/page.tsx` | One sentence under "What we collect". |

## 5. Guardrails (D1)

- `routeEligibility` (`apps/web/lib/eligibility.ts`), `case-setup.service.ts`, `packages/reports/**`, `packages/email/**` and the report and case pages must not mention `heardFrom` or `HEARD_FROM`. A unit test greps for this and fails if they do.
- No free-text field: the API schemas accept only enum codes, and the tally columns are fed only by the enum and the capped utm strings.
- The answer is never sent to the server-side analytics capture with a tenant id. The client event carries the code and the outcome only.
- No email, SMS or job reads `heardFrom`.

## 6. Rollout and rollback

1. Migrate. The change is additive, so the deploy order does not matter: the old web ignores the new fields, and the old API rejects nothing it already accepted.
2. Ship API and web together on `main`. Check staging (UX §3 on a 360px viewport, EN and ES) and run the staging E2E.
3. Promote production when the founder says so.

Rollback: revert the web commit and the card disappears. The columns stay, and nothing else reads them.
