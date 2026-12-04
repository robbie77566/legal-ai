# "How did you hear about us?" — test plan

Status: implemented and passing 2026-12-04 · Design: [`../design/heard_about_us_ux.md`](../design/heard_about_us_ux.md), [`../specifications/heard_about_us_engineering.md`](../specifications/heard_about_us_engineering.md)

Every story's acceptance criteria map to at least one automated test. Business rules are tested at the lowest level that can see them: pure functions in unit tests, data and access rules against live Postgres, and layout, focus and real-browser behaviour in Playwright with the API mocked, so the same spec runs in CI and against staging without writing staging data.

## Test inventory

| ID | Level | File | What it proves | Story |
| --- | --- | --- | --- | --- |
| U1 | unit | `packages/case-lifecycle/tests/heard-from.test.ts` | The code list is exactly the nine codes, in order (additive-only guard). Every code has an EN and an ES label. `isHeardFrom` rejects other strings, case variants, free text and non-strings. | D1, A3 |
| U2 | unit | same | `centralDay` returns the Chicago civil date across the UTC midnight boundary and both DST changes. | B1, C1 |
| U3 | unit | `apps/web/tests/unit/HeardFromCard.test.tsx` | Nine tiles in order with 44px minimum targets. One tap posts `{heardFrom}` to the token's URL, says "Thank you.", moves focus there and stores `snl_heard=answered`. | A1 |
| U4 | unit | same | Skip hides the card, stores `skipped`, posts nothing and calls `onSkip`. | A2 |
| U5 | unit | same | A failed save still says thank you, with no error text. Pills are disabled while saving, so a double tap posts once. | A2 |
| U6 | unit | same | Spanish locale shows the Spanish title, labels and thanks; the posted code is unchanged. | A3 |
| U7 | unit | same | The analytics event carries only `heardFrom` and `outcome` (plus path and utm). With GPC on, nothing is sent to PostHog. | B1, D1 |
| U8 | unit | `apps/web/tests/unit/HeardFromCheck.test.tsx` | Finishing the check posts the draft with `visit`. The card appears after the outcome and after the "Continue" link in document order. It does not appear when this browser has answered or skipped. A resumed check shows the card with the stored token. | A1, A2, B1 |
| U9 | unit | `apps/web/tests/unit/HeardFromBuy.test.tsx` | The account step shows the optional select when unanswered and hides it when answered. The chosen code and `visit` go to `/checkout/session`. Empty sends no `heardFrom`. | A4 |
| U10 | unit | `apps/web/tests/unit/OpsSources.test.tsx` | Totals and answer rate, rows with labels, "too few to compare" under 5, the said-vs-tag cross-tab, the empty state, the API error and the range presets. | C1 |
| U11 | unit | `apps/web/tests/unit/CaseFile.test.tsx` (extended) | The case file meta line reads "heard: A Facebook group", or "not answered" when null. | C2 |
| U12 | unit | `apps/web/tests/unit/HeardFromGuardrail.test.ts` | Eligibility routing, case setup, reports, email, the family report page and the case page never mention `heardFrom` / `HEARD_FROM`. | D1 |
| U13 | unit | `apps/web/tests/unit/I18n.test.tsx` (extended) | EN/ES structural parity of `HEARD_FROM_CONTENT`. | A3 |
| I1 | integration (Postgres) | `apps/api/tests/heard-from.integration.test.ts` | `POST /eligibility/draft` writes a tally row (Central day, outcome, capped utm, no token or answers) and links it from the draft. An over-long utm is dropped, not stored. | B1 |
| I2 | integration | same | `POST /eligibility/draft/:token/source`: 200 sets the row and overwrites on a second answer. 400 for an unknown code or free text. 404 for an unknown or expired token. | A1, B1, D1 |
| I3 | integration | same | Fulfilment copies the check's answer and tag to the case and deletes the draft. The account-step answer fills in when the check was unanswered (and updates the row). The check's answer wins over the account step. An invalid metadata code or an over-long tag is dropped. Without a draft, the metadata is used. | B2, A4 |
| I4 | integration | same | `/checkout/session` accepts `heardFrom` and `visit` (an unknown code is ignored, not a 400). | A4 |
| I5 | integration | same | `/ops/sources`: ADMIN gets correct totals, fits, paid (REVIEW payments only, no matters), not-answered last, and the cross-tab. SUPPORT and CLIENT get 403. Bad, reversed and over-366-day ranges get 400. | C1 |
| I6 | integration | same | The draft sweep deletes tally rows older than 14 months and keeps newer ones. | B1 |
| I7 | integration | same | The staff case file returns `heardFrom`. | C2 |
| E1 | e2e (Playwright, API mocked) | `apps/web/tests/e2e/heard-from.spec.ts` | On a 360px phone: complete the check and the card appears below the result; no horizontal scroll; every tile is at least 44px tall and the nine fit in two columns (no taller than 320px); a tap posts the code and focus lands on "Thank you."; a reload with a new check shows no card. | A1, A2 |
| E2 | e2e | same | `?lang=es` shows the Spanish card and posts the same code. | A3 |

## Not automated, and why

- **`/me/export` `heardAboutUs`.** The export needs stored S3 objects and returns 404 without documents. The change is one mapped field, covered by the type check. Check it once by hand on staging.
- **Stripe metadata on a real paid session.** Stripe is not configured in CI. The free-promo path and `fulfillCheckoutSession` cover the same metadata handling.
- **Analytics arrival in PostHog.** Third-party receipt is not asserted. U7 asserts what is sent.

## Manual checks on staging (after deploy)

1. On a phone, take the free check: the card sits under the result and does not push the button.
2. Tap a choice. In `/ops/sources` (last 7 days) the count rises by one.
3. Take the check again in the same browser: no card.
4. In a private window with `?utm_source=facebook&utm_content=p1`, finish and answer "A Facebook group": the cross-tab shows it.
