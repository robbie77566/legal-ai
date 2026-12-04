import Stripe from 'stripe';
import prisma, { withTenant, appendCaseEvent, Prisma } from '@hg/database';
import { factsFromCheckAnswers, vehicleForCustody } from '@hg/case-lifecycle';
import { isCounselSessionKind } from './quote.service';

/**
 * Commerce core (ENG-5, landing spec §3, system design §7).
 *
 * Two-level idempotency:
 *  1. `PaymentEvent` ledger — one row per Stripe event id; a replayed webhook
 *     is a no-op.
 *  2. `Payment.stripeId` unique — reconciliation can re-drive a session that
 *     the webhook missed without double-creating anything.
 *
 * Account exists BEFORE checkout (W-3); the CASE is created here, on
 * payment success, transactionally — a crash between charge and case
 * self-heals via reconciliation, never via support.
 */

export const PRICES_CENTS = {
  review: Number(process.env.PRICE_REVIEW_CENTS ?? 29900),
  overage: Number(process.env.PRICE_OVERAGE_CENTS ?? 4900),
  rerun: Number(process.env.PRICE_RERUN_CENTS ?? 9900),
} as const;

export type PurchaseKind = keyof typeof PRICES_CENTS;

let stripeSingleton: Stripe | null | undefined;
/** Tests only: inject a fake client (or null to simulate 'unconfigured'). */
export function __setStripeForTests(s: Stripe | null | undefined) {
  stripeSingleton = s;
}
export function getStripe(): Stripe | null {
  if (stripeSingleton !== undefined) return stripeSingleton;
  const key = process.env.STRIPE_SECRET_KEY;
  stripeSingleton = key ? new Stripe(key) : null;
  return stripeSingleton;
}

const custodyOf = (answers: Record<string, unknown>) =>
  factsFromCheckAnswers(answers).custody;

/** Maps an S0 outcome to the case's lane/vehicle/mode (workflow §S0). */
export function caseSetupFromOutcome(
  outcome: string,
  answers: Record<string, unknown>
): { lane: 'TRIAL' | 'PLEA' | null; vehicle: string | null; subsequentWrit: boolean } {
  switch (outcome) {
    case 'fit_trial':
      return { lane: 'TRIAL', vehicle: vehicleForCustody(custodyOf(answers)), subsequentWrit: false };
    case 'fit_plea':
      return { lane: 'PLEA', vehicle: vehicleForCustody(custodyOf(answers)), subsequentWrit: false };
    case 'prior_writ_warned': {
      const lane = answers['trialOrPlea'] === 'plea' ? 'PLEA' : answers['trialOrPlea'] === 'trial' ? 'TRIAL' : null;
      return { lane, vehicle: vehicleForCustody(custodyOf(answers)), subsequentWrit: true };
    }
    default:
      // Defensive: non-fit outcomes shouldn't reach purchase (S0 routing).
      return { lane: null, vehicle: null, subsequentWrit: false };
  }
}

interface CheckoutMetadata {
  userId: string;
  tenantId: string;
  kind: PurchaseKind | 'counsel_review' | 'counsel_pack'; // counsel kinds are dispatched to quote.service
  draftToken?: string;
  caseId?: string; // overage/rerun target
  promoCode?: string; // attribution + paid-path redemption (promo_codes.md)
  /** Overage only: how many 2,500-page blocks this session bought (Stripe metadata is strings). */
  blocks?: string;
  /** "How did you hear about us?" from the account step (A4) and the visit's link tag. */
  heardFrom?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
}

/**
 * Where the family heard about us, for the new case (heard_about_us_engineering.md §3):
 * the free check's answer wins, the account step's fills in; the link tag
 * comes from the check's visit when it had one. Metadata is re-validated —
 * an unknown code or an over-long tag is dropped, never stored.
 */
export async function caseSourceFor(
  draft: { sourceId: string | null } | null,
  meta: Partial<CheckoutMetadata>
): Promise<{ heardFrom: string | null; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; utmContent: string | null }> {
  const { isHeardFrom } = await import('@hg/case-lifecycle');
  const row = draft?.sourceId ? await prisma.checkSource.findUnique({ where: { id: draft.sourceId } }) : null;
  const tag = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 60 ? v : null);
  const metaHeard = isHeardFrom(meta.heardFrom) ? meta.heardFrom : null;
  // An unanswered check that the buyer answered at the account step: count
  // it on the check's row too, so the check-level report sees it.
  if (row && !row.heardFrom && metaHeard) {
    await prisma.checkSource.update({ where: { id: row.id }, data: { heardFrom: metaHeard } }).catch(() => {});
  }
  const rowHasTag = Boolean(row && (row.utmSource || row.utmMedium || row.utmCampaign || row.utmContent));
  return {
    heardFrom: (isHeardFrom(row?.heardFrom) ? row!.heardFrom : null) ?? metaHeard,
    utmSource: rowHasTag ? row!.utmSource : tag(meta.utmSource),
    utmMedium: rowHasTag ? row!.utmMedium : tag(meta.utmMedium),
    utmCampaign: rowHasTag ? row!.utmCampaign : tag(meta.utmCampaign),
    utmContent: rowHasTag ? row!.utmContent : tag(meta.utmContent),
  };
}

/**
 * How many overage blocks a session bought. Stripe metadata values are
 * strings; a session without the field (pre-K1) bought exactly one block,
 * which is what the single-quantity line item charged.
 */
export function overageBlocksOf(meta: { blocks?: string | number | null } | null | undefined): number {
  const n = Number(meta?.blocks);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * Overage blocks the family has paid for on this case: every SUCCEEDED
 * overage payment, each weighted by the block count its `payment.succeeded`
 * event recorded (one block when the event predates K1). A refunded payment
 * flips to REFUNDED and stops counting, so the allowance follows the money.
 * No new column: the ledger row stays one-per-session so refunds and
 * disputes keep matching by session and payment intent.
 */
export async function purchasedOverageBlocks(
  tx: { payment: { findMany: typeof prisma.payment.findMany }; caseEvent: { findMany: typeof prisma.caseEvent.findMany } },
  caseId: string
): Promise<number> {
  const payments = await tx.payment.findMany({ where: { caseId, kind: 'OVERAGE', status: 'SUCCEEDED' }, select: { stripeId: true } });
  if (payments.length === 0) return 0;
  const events = await tx.caseEvent.findMany({ where: { caseId, type: 'payment.succeeded' }, select: { payload: true } });
  const blocksByPayment = new Map<string, number>();
  for (const e of events) {
    const p = e.payload as { paymentId?: string; kind?: string; blocks?: number } | null;
    if (p?.paymentId && p.kind === 'overage') blocksByPayment.set(p.paymentId, overageBlocksOf(p));
  }
  return payments.reduce((sum, p) => sum + (blocksByPayment.get(p.stripeId) ?? 1), 0);
}

/** Fulfil a completed checkout session. Safe to call more than once. */
export async function fulfillCheckoutSession(session: {
  id: string;
  amount_total: number | null;
  metadata: Partial<CheckoutMetadata> | null;
  payment_intent?: string | { id: string } | null;
}): Promise<{ caseId?: string; skipped?: string; interviewNeeded?: boolean }> {
  const meta = session.metadata ?? {};
  // Counsel sessions (workstream B: `kind: counsel_review | counsel_pack`)
  // belong to quote.service; everything below this line is the family path,
  // unchanged. Dispatching here means the webhook, the hourly sweep and the
  // success-page self-heal all heal counsel purchases the same way.
  if (isCounselSessionKind(meta.kind)) {
    const { fulfillCounselSession } = await import('./quote.service');
    const out = await fulfillCounselSession({ ...session, metadata: session.metadata as Record<string, string | undefined> | null });
    return { caseId: out.caseId, skipped: out.skipped };
  }
  const { userId, tenantId, kind } = meta;
  if (!userId || !tenantId || !kind) {
    return { skipped: 'missing metadata' };
  }
  // Refunds and disputes are keyed by the payment intent, not the session —
  // store it now so the Money page never needs a Stripe round trip to match.
  const paymentIntentId =
    typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
  const { capture } = await import('./analytics.service');
  capture('snl.purchase_fulfilled', tenantId, { kind });

  // Level-2 idempotency: this session already fulfilled?
  const existing = await prisma.payment.findUnique({ where: { stripeId: session.id } });
  if (existing) return { caseId: existing.caseId ?? undefined, skipped: 'already fulfilled' };

  // Overage and re-run attach to an EXISTING case — they never create one.
  if (kind !== 'review') {
    if (!meta.caseId) return { skipped: 'missing caseId for non-review purchase' };
    const target = await prisma.case.findUnique({ where: { id: meta.caseId } });
    if (!target || target.tenantId !== tenantId) return { skipped: 'unknown case for purchase' };

    await withTenant(tenantId, async (tx) => {
      await tx.payment.create({
        data: {
          stripeId: session.id,
          paymentIntentId,
          caseId: meta.caseId,
          userId,
          tenantId,
          kind: kind.toUpperCase() as 'OVERAGE' | 'RERUN',
          status: 'SUCCEEDED',
          amountCents: session.amount_total ?? PRICES_CENTS[kind],
        },
      });
      if (kind === 'rerun') {
        const runNo = (await tx.analysisRun.count({ where: { caseId: meta.caseId } })) + 1;
        // US-6: a finished case reopens for documents; the facts and the
        // checklist stay, so nothing is asked twice. Mid-pipeline purchases
        // just record the payment — the run in flight will pick up the docs.
        const reopens = target.status === 'READY' || target.status === 'DELIVERED';
        await appendCaseEvent(tx, {
          caseId: meta.caseId!,
          tenantId,
          type: 'rerun.purchased',
          payload: { paymentId: session.id, runNo },
          actor: 'system',
          ...(reopens ? { transition: 'AWAITING_DOCS' as const } : {}),
        });
      } else {
        await appendCaseEvent(tx, {
          caseId: meta.caseId!,
          tenantId,
          type: 'payment.succeeded',
          // The block count rides on the event (K1, payload v2): the ledger
          // row stays one per session; the overage gate sums blocks from here.
          ...(kind === 'overage' ? { version: 2 } : {}),
          payload: { paymentId: session.id, kind, ...(kind === 'overage' ? { blocks: overageBlocksOf(meta) } : {}) },
          actor: 'system',
        });
      }
    });
    if (kind === 'rerun') {
      const buyer = await prisma.user.findUnique({ where: { id: userId } });
      if (buyer?.email) {
        const origin = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',')[0];
        const { sendRerunPurchased } = await import('@hg/email');
        void sendRerunPurchased(buyer.email, { documentsUrl: `${origin}/case/${meta.caseId}/documents` });
      }
    }
    return { caseId: meta.caseId };
  }

  const draft = meta.draftToken
    ? await prisma.eligibilityDraft.findUnique({ where: { token: meta.draftToken } })
    : null;
  const setup = draft
    ? caseSetupFromOutcome(draft.outcome, (draft.answers ?? {}) as Record<string, unknown>)
    : { lane: null, vehicle: null, subsequentWrit: false };

  // Keep what the family told us in the free check — the draft row is
  // deleted below, and nothing should ask these questions again. A repeat
  // buyer's county, year and dates come over from their earlier case
  // (labelled, editable) so the interview has nothing left to ask.
  const { carryOverFacts, interviewNeeded, seedChecklist } = await import('./case-setup.service');
  const draftFacts = draft ? factsFromCheckAnswers((draft.answers ?? {}) as Record<string, unknown>) : {};
  const carried = await carryOverFacts(userId);
  const facts = {
    ...draftFacts,
    ...(carried?.county && !draftFacts.county ? { county: carried.county } : {}),
    ...(carried?.convictionYear && !draftFacts.convictionYear ? { convictionYear: carried.convictionYear } : {}),
    ...(carried?.trialDays != null && draftFacts.trialDays == null ? { trialDays: carried.trialDays } : {}),
    ...(carried?.judgmentDate && !draftFacts.judgmentDate ? { judgmentDate: carried.judgmentDate } : {}),
    ...(carried && (carried.county || carried.convictionYear)
      ? { source: { ...(draftFacts.source ?? {}), carriedFromCaseId: carried.fromCaseId } }
      : {}),
  };
  const needsInterview = interviewNeeded({ lane: setup.lane, facts });
  const heard = await caseSourceFor(draft, meta);

  const caseId = await withTenant(tenantId, async (tx) => {
    const created = await tx.case.create({
      data: {
        title: 'Case review',
        tenantId,
        lane: setup.lane ?? undefined,
        vehicle: setup.vehicle ?? undefined,
        subsequentWrit: setup.subsequentWrit,
        county: facts.county ?? undefined,
        convictionYear: facts.convictionYear ?? undefined,
        facts: Object.keys(facts).length ? (facts as Prisma.InputJsonValue) : undefined,
        ...(facts.judgmentDate ? { deadlineFacts: { judgmentDate: facts.judgmentDate } as Prisma.InputJsonValue } : {}),
        ...heard,
        accessList: { create: { userId, role: 'ADMIN' } },
      },
    });
    if (!needsInterview) {
      const count = await seedChecklist(tx, created, facts.appeal ? facts.appeal !== 'none' : true);
      await appendCaseEvent(tx, { caseId: created.id, tenantId, type: 'interview.completed', payload: { checklistItemCount: count }, actor: 'system' });
    }

    await tx.payment.create({
      data: {
        stripeId: session.id,
        paymentIntentId,
        caseId: created.id,
        userId,
        tenantId,
        kind: kind.toUpperCase() as 'REVIEW' | 'OVERAGE' | 'RERUN',
        status: 'SUCCEEDED',
        amountCents: session.amount_total ?? PRICES_CENTS[kind],
        promoCode: meta.promoCode ?? null,
      },
    });

    await appendCaseEvent(tx, {
      caseId: created.id,
      tenantId,
      type: 'case.created',
      payload: {
        ...(setup.lane ? { lane: setup.lane } : {}),
        ...(setup.vehicle ? { vehicle: setup.vehicle as '11.07' } : {}),
      },
      actor: 'system',
    });
    await appendCaseEvent(tx, {
      caseId: created.id,
      tenantId,
      type: 'payment.succeeded',
      payload: { paymentId: session.id, kind },
      actor: 'system',
      transition: 'AWAITING_DOCS',
    });
    if (setup.subsequentWrit) {
      await appendCaseEvent(tx, {
        caseId: created.id,
        tenantId,
        type: 'hold.set',
        payload: { hold: 'SUBSEQUENT_WRIT_MODE' },
        actor: 'system',
        setHold: 'SUBSEQUENT_WRIT_MODE',
      });
    }

    // E-6: bind this purchaser's disclosure acknowledgments to the case so
    // the dispute packet is one query (OPS-3).
    await tx.disclosureAck.updateMany({
      where: { userId, tenantId, caseId: null },
      data: { caseId: created.id },
    });

    return created.id;
  });

  // Receipt (ENG-9): fire-and-forget — a failed send never fails fulfillment.
  const buyer = await prisma.user.findUnique({ where: { id: userId } });
  if (buyer?.email) {
    const { sendReceipt } = await import('@hg/email');
    const origin = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',')[0];
    void sendReceipt(buyer.email, { amountCents: session.amount_total ?? PRICES_CENTS.review, caseUrl: `${origin}/case/${caseId}` });
  }

  // Promotion complete: the draft is copied, now deleted (ENG-7).
  if (draft) {
    await prisma.eligibilityDraft.delete({ where: { token: draft.token } }).catch(() => {});
  }

  // Paid-with-discount promo: redeem at fulfillment (the free path redeemed
  // before its synthetic session; free sessions carry amount_total 0 and
  // their code was already consumed — skip double-redeeming those).
  if (meta.promoCode && (session.amount_total ?? 0) > 0) {
    const { redeemPromo } = await import('./promo.service');
    await redeemPromo(meta.promoCode);
  }

  return { caseId, interviewNeeded: needsInterview };
}

/**
 * Process one Stripe event, exactly once (level-1 idempotency via the
 * PaymentEvent ledger).
 */
export async function handleStripeEvent(event: {
  id: string;
  type: string;
  data: { object: unknown };
}): Promise<{ handled: boolean; detail?: string }> {
  try {
    await prisma.paymentEvent.create({
      data: { stripeEventId: event.id, type: event.type },
    });
  } catch (e: unknown) {
    if ((e as { code?: string }).code === 'P2002') {
      return { handled: false, detail: 'duplicate event' };
    }
    throw e;
  }

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Parameters<typeof fulfillCheckoutSession>[0];
      const res = await fulfillCheckoutSession(session);
      return { handled: true, detail: res.skipped ?? `case ${res.caseId}` };
    }
    case 'charge.refunded': {
      // Console refunds are already in the ledger when this arrives (level-2:
      // Refund.stripeRefundId is unique). Dashboard refunds and conceded
      // chargebacks are first seen here and recorded under issuer "stripe".
      const { recordStripeRefunds } = await import('./refunds.service');
      const detail = await recordStripeRefunds(event.data.object as Parameters<typeof recordStripeRefunds>[0]);
      return { handled: true, detail };
    }
    case 'charge.dispute.created':
    case 'charge.dispute.closed': {
      const { recordDispute } = await import('./refunds.service');
      const detail = await recordDispute(event.type, event.data.object as Parameters<typeof recordDispute>[1]);
      if (event.type === 'charge.dispute.created') {
        // The 7–21 day evidence window must never be missed silently; the
        // Money page shows it under "Needs a decision" and this stays loud.
        console.warn('[stripe] DISPUTE OPENED — assemble E-6 evidence packet:', event.id);
      }
      return { handled: true, detail };
    }
    default:
      return { handled: true, detail: `ignored ${event.type}` };
  }
}

/**
 * Hourly reconciliation (ENG-5): recent completed sessions that never got a
 * webhook are fulfilled here; fulfilled ones are level-2 no-ops.
 */
export interface ReconciliationResult {
  checked: number;
  healed: number;
  ranAt: string;
  trigger: 'schedule' | 'manual';
}

/** Most recent sweep in this process — shown on the Money page. */
export let lastReconciliation: ReconciliationResult | null = null;

export async function reconcilePayments(
  trigger: 'schedule' | 'manual' = 'schedule'
): Promise<{ checked: number; healed: number }> {
  const stripe = getStripe();
  if (!stripe) return { checked: 0, healed: 0 };

  // Sessions expire 24h after creation but can be PAID at any point in that
  // window — the lookback must cover the full session lifetime plus slack,
  // or a payment on an old session slips through unfulfilled.
  const lookback = Math.floor(Date.now() / 1000) - 25 * 60 * 60;
  const sessions = await stripe.checkout.sessions.list({
    created: { gte: lookback },
    limit: 100,
  });

  let healed = 0;
  for (const s of sessions.data) {
    if (s.payment_status !== 'paid') continue;
    const res = await fulfillCheckoutSession({
      id: s.id,
      amount_total: s.amount_total,
      metadata: (s.metadata ?? null) as Partial<CheckoutMetadata> | null,
      payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null,
    });
    if (res.caseId && !res.skipped) healed++;
  }
  lastReconciliation = { checked: sessions.data.length, healed, ranAt: new Date().toISOString(), trigger };
  return { checked: sessions.data.length, healed };
}
