# Site closure (closed mode)

**Founder decision, 2026-12-13:** revenue is not covering costs, so Snot Nose Legal stops taking new business. This runbook covers the switch that closes the site, what it does and does not do, and how to reopen.

## The switch

Two environment variables, always changed together:

| Service | Variable | Closed | Open |
|---|---|---|---|
| api, api-staging | `SITE_CLOSED` | `1` | unset or `0` |
| web, web-staging | `NEXT_PUBLIC_SITE_CLOSED` | `1` | unset or `0` |

Both are declared in `render.yaml` (production) and `render.staging.yaml` (staging). Staging closes when this lands on `main`. **Production closes when `production` is fast-forwarded to a commit that has them**, because Render syncs `render.yaml` from that branch.

- The api reads `SITE_CLOSED` on every request, so a change takes effect when the service restarts.
- The web bakes `NEXT_PUBLIC_SITE_CLOSED` in at build time, so changing it needs a web redeploy. Render redeploys automatically when the blueprint changes the value.

To close or reopen without a code change, set the value in the Render dashboard on both services and choose *Save, rebuild and deploy*. The next blueprint sync puts back whatever `render.yaml` says, so update the file as well.

## What a visitor sees

- **Selling pages redirect to `/closed`** (HTTP 307 from `apps/web/middleware.ts`, using the list in `apps/web/lib/closure.ts`). The list covers `/`, `/review`, `/check`, `/buy/*`, `/pricing`, `/how-it-works`, `/how-to-get-documents`, `/sample-report`, `/faq`, `/about`, `/learn/*`, `/for-counsel/*`, `/for-offices/*`, `/for-investigators`, `/counsel/join` and `/counsel/matters/new`.
- **`/closed`** explains that the site has closed and tells someone who already has a review what still works. It gives one button: sign in, or your reviews / your matters / the staff console if already signed in. It also shows the contact email and the State Bar of Texas Lawyer Referral & Information Service. English and Spanish. It does not promise a refund amount or a deletion date, because those are founder decisions that have not been made.
- **A banner** (`components/ClosureBanner.tsx`) appears on every other family, sign-in and counsel page. The ops console shows a staff version that says what closed mode refuses.
- **Search and link previews** show "Snot Nose Legal has closed", and the family pages are marked `noindex`.
- **Hidden buttons.** These are no longer shown:
  - in the brand nav: the marketing links and "Check my case free" / "Start another review"
  - in the footer: the Pricing, About, FAQ and For counsel links
  - in the professional nav: "Open an account"
  - on the account page: "Start another review"
  - on the contact page: the call to action that starts a check
  - on the report page: the $99 re-run button
  - on the documents page: the re-run card
  - on the counsel home page: "Open a matter"
- **The documents page overage card** still shows the page count, but in place of the buy button it says that more pages can no longer be sold and asks the customer to email us.

## What the api refuses

`apps/api/src/services/closure.ts` adds an `onRequest` hook. It answers **410** `{ error, closed: true }` to these POST routes, whether or not the caller is signed in:

- **Free check:** `/eligibility/draft`, `/eligibility/draft/:token/source`, `/eligibility/lead`
- **Accounts and purchases:** `/buy/account`, `/buy/disclosure-ack`, `/checkout/session`, `/checkout/promo/validate`, `/cases`
- **Counsel and Record Desk:** `/counsel/signup`, `/counsel/pilot-interest`, `/counsel/matters`, `/counsel/matters/:id/quote/request|accept`, `/counsel/packs`, `/counsel/org/invitations`, `/counsel/org/invitations/:id/accept`, `/counsel/investigations`

Closed mode also stops the reminder emails for pending appeals (`sendPendingAppealReminders`). The api is the real gate, and the web changes are there so nobody reaches a refusal.

## What keeps working

- Sign-in, password reset and email confirmation.
- Existing cases and uploads for reviews that were already paid for. The pipeline keeps running and reports are still delivered.
- Report and document downloads, the attorney packet, share links, the account export (`your-reviews.json`) and deletion requests.
- Stripe webhooks. A checkout that was opened before the switch still completes and creates its case.
- The whole staff console, including Money for refunds, holds and the Record Desk queue.

## Founder checklist (not done by the switch)

1. **Stop paid traffic.** Turn off the Facebook boosts and ads and unpin the posts, so nobody pays to reach `/closed`.
2. **In-flight paid cases.** Decide whether each customer whose review is not delivered gets the report or a refund. Issue refunds from `/ops/money`. The closed page tells these customers to email us.
3. **Data retention.** Set a deletion date for customer records and tell customers before it. Until then, accounts stay open so families can download their records. Do not promise a date on the site until one is chosen.
4. **Running costs.** Once the in-flight cases are delivered or refunded, consider scaling down the worker and analysis spend. Keep web, api and the database up for as long as customers need their downloads.
5. **Stripe.** Leave the account open until refunds and any disputes are settled.

## Reopening

Remove both variables (or set `0`) in both blueprints. Then remove `EXPECT_SITE_CLOSED` and `E2E_API_URL` from `.github/workflows/staging-e2e.yml`, so the open-site smoke tests run again on staging. Nothing else changes, because closed mode adds no data or migrations.

## Tests

- **API:** `apps/api/tests/closure.integration.test.ts` checks the route list, the 410s signed in and out, the skipped reminder, that existing-customer and staff routes stay open, and that turning the switch off reopens the routes.
- **Web units:** `apps/web/tests/unit/SiteClosure.test.tsx` covers the page list, the closed page doors in EN and ES, the banner, the nav, the footer and the professional nav. Closed-mode cases were also added to `DocumentsOverage`, `DocumentsRerun`, `ReportVersions`, `LawyerGates` and `YourReviews`. `RouteAccess` checks which paths need a session.
- **E2E:** `apps/web/tests/e2e/closed.spec.ts` runs when `EXPECT_SITE_CLOSED` is set, which the staging run sets. The open-site specs skip in that case.
