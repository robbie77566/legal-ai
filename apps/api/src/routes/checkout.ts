import { FastifyInstance } from 'fastify';
import crypto from 'crypto';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import prisma, { withTenant } from '@hg/database';
import { DISCLOSURE_SET_VERSION, HEARD_FROM_CODES } from '@hg/case-lifecycle';
import { VisitSchema, utmColumns, type Visit } from './eligibility';
import { fulfillCheckoutSession, getStripe, PRICES_CENTS, type PurchaseKind } from '../services/payments.service';

/**
 * The S1 purchase flow, API side (landing spec §3 W-3/W-4, auth design §12.2):
 *  1. POST /buy/account (anon)  — the ONLY self-registration surface: creates
 *     a CLIENT user + single-member tenant in one transaction. Every other
 *     role stays invite-only.
 *  2. POST /checkout/session (auth, CLIENT) — Stripe Checkout hosted page;
 *     the Case is created by the webhook on payment success, never here.
 */

const AccountSchema = z.object({
  email: z.string().email().max(254),
  // Mirrors the auth spec: ≥12 chars, uppercase, number-or-symbol.
  password: z
    .string()
    .min(12)
    .max(200)
    .regex(/[A-Z]/, 'Must contain an uppercase letter')
    .regex(/[0-9!@#$%^&*()_+\-=[\]{}|;':",.<>/?]/, 'Must contain a number or symbol'),
  name: z.string().max(100).optional(),
});

const SessionSchema = z.object({
  kind: z.enum(['review', 'overage', 'rerun']).default('review'),
  promoCode: z.string().max(32).optional(), // review purchases only (promo_codes.md)
  draftToken: z.string().max(64).optional(),
  caseId: z.string().max(64).optional(), // overage/rerun target
  // Overage only (K1): how many 2,500-page blocks the record needs — the
  // documents page sends the count the 402 named, so the family buys the
  // whole shortfall in one purchase. Never a fraction, never zero.
  blocks: z.number().int().min(1).max(100).optional(),
  // "How did you hear about us?" from the account step (story A4), and the
  // visit's link tag — both optional, both copied onto the case at
  // fulfilment. An unknown choice is dropped, never refused: it is optional.
  heardFrom: z.enum(HEARD_FROM_CODES).optional().catch(undefined),
  visit: VisitSchema,
});

/** Stripe metadata for the heard-from answer and the link tag (strings, ≤ 60 chars). */
function sourceMetadata(heardFrom: string | undefined, visit: Visit): Record<string, string> {
  const utm = utmColumns(visit);
  return Object.fromEntries(
    Object.entries({ heardFrom, ...utm }).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].length > 0)
  );
}

export default async function checkoutRoutes(fastify: FastifyInstance) {
  const accountLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  fastify.post('/buy/account', accountLimit, async (request, reply) => {
    const parsed = AccountSchema.parse(request.body);
    const { password, name } = parsed;
    // Store lowercase + trimmed and check duplicates case-insensitively
    // (2026-09-05): a phone-capitalized email created an account that an
    // exact-match sign-in could never find.
    const email = parsed.email.trim().toLowerCase();

    const existing = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (existing) {
      // Enumeration-safe: same shape as success; the sign-in path is where
      // an existing owner proceeds.
      return { ok: true };
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: { name: name ? `${name} (family)` : email },
      });
      return tx.user.create({
        data: { email, name: name ?? '', passwordHash, role: 'CLIENT', tenantId: tenant.id },
      });
    });

    const { notifyAdminNewAccount } = await import('../services/account-notice.service');
    notifyAdminNewAccount({ userId: user.id, kind: 'family', name: user.name, email: user.email, createdAt: user.createdAt });

    return { ok: true };
  });

  /**
   * W-2: the disclosure review screen posts the explicit acknowledgment
   * BEFORE payment. The full set version + timestamp + IP/UA is archived
   * per §11a.2 (24 mo, survives case deletion) — the E-6 dispute packet.
   */
  // G-B5: has this family already acknowledged the CURRENT disclosure set?
  // The buy page collapses the cards for them; the per-purchase ack is still
  // required (counsel: one acknowledgment per purchase).
  fastify.get('/buy/disclosure-ack', async (request) => {
    const { userId, tenantId } = request.auth;
    const prior = await withTenant(tenantId, (tx) =>
      tx.disclosureAck.findFirst({
        where: { userId, disclosureSetVersion: DISCLOSURE_SET_VERSION },
        orderBy: { ackAt: 'desc' },
        select: { ackAt: true },
      })
    );
    return { version: DISCLOSURE_SET_VERSION, ackedAt: prior?.ackAt ?? null };
  });

  fastify.post('/buy/disclosure-ack', async (request, reply) => {
    const { userId, tenantId, role } = request.auth;
    if (role !== 'CLIENT') {
      return reply.status(403).send({ error: 'Consumer purchases only' });
    }
    const { disclosureSetVersion } = z
      .object({ disclosureSetVersion: z.literal(DISCLOSURE_SET_VERSION) })
      .parse(request.body);

    await withTenant(tenantId, (tx) =>
      tx.disclosureAck.create({
        data: {
          userId,
          tenantId,
          disclosureSetVersion,
          ip: request.ip,
          userAgent:
            typeof request.headers['user-agent'] === 'string'
              ? request.headers['user-agent'].slice(0, 256)
              : null,
        },
      })
    );

    return { ok: true, disclosureSetVersion };
  });

  // Promo validation for the buy page: applied-state preview before any
  // payment step. Generic failure only (promo_codes.md §1.2, §4.5).
  fastify.post('/checkout/promo/validate', {
    // Public (see plugins/auth PUBLIC_PATHS) so the field works before the
    // account step — so it is enumeration-throttled harder than the global
    // limit: a guesser gets 10 tries a minute, a real customer needs two.
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    // Signed out at this point in the flow is the NORMAL case: the code field
    // sits on the disclosure step, the account is created after it.
    const auth = request.auth as typeof request.auth | undefined;
    if (auth && auth.role !== 'CLIENT') return reply.status(403).send({ error: 'Consumer purchases only' });
    const { code } = z.object({ code: z.string().max(32) }).parse(request.body);
    const { checkPromo, checkPromoCode, normalizeCode } = await import('../services/promo.service');
    // With an account we can also apply the once-per-account rule now, rather
    // than letting the customer discover it at the payment step.
    const check = auth ? await checkPromo(code, auth.userId) : await checkPromoCode(code);
    if (!check.valid) {
      request.log.info({ code, reason: check.reason }, 'promo validate rejected');
      // One exception to the generic message (promo_codes.md §4.5): a code
      // THIS account already redeemed. The user already knows the code, so
      // nothing is revealed — and "isn't valid" sent a real customer in
      // circles (SNOT99, 2026-09-12).
      if (check.reason === 'already_used_by_user') {
        return reply.status(400).send({ error: 'This account already used that code — each code works once per account. Use a different code, or ask us for one.', reason: 'already_used' });
      }
      return reply.status(400).send({ error: "That code isn't valid" });
    }
    const newTotal = Math.max(PRICES_CENTS.review - (check.amountOffCents ?? 0), 0);
    return { code: normalizeCode(code), amountOffCents: check.amountOffCents, newTotalCents: newTotal };
  });

  // Post-checkout landing (customer_journey_ux_review G-B3): which case did
  // THIS session create? Polled by /buy/success until the webhook or the
  // reconciliation sweep has fulfilled it. Owner-only.
  fastify.get('/checkout/fulfillment', async (request, reply) => {
    const { session_id } = request.query as { session_id?: string };
    if (!session_id) return reply.status(400).send({ error: 'session_id required' });
    const payment = await prisma.payment.findUnique({ where: { stripeId: session_id } });
    if (payment && payment.userId === request.auth.userId && payment.caseId) {
      const items = await prisma.checklistItem.count({ where: { caseId: payment.caseId } });
      return { caseId: payment.caseId, kind: payment.kind.toLowerCase(), interviewNeeded: items === 0 };
    }
    // Self-heal (2026-09-12): a family sat on "Setting up your case…" for an
    // hour because no webhook endpoint existed in Stripe and the hourly
    // sweep had been reset by every deploy. The success page's own poll now
    // asks Stripe directly: paid, this buyer's session → fulfill it here.
    // Same idempotent path as the webhook and the sweep.
    const stripe = getStripe();
    if (!payment && stripe && /^cs_/.test(session_id)) {
      try {
        const s = await stripe.checkout.sessions.retrieve(session_id);
        if (s.payment_status === 'paid' && s.metadata?.userId === request.auth.userId) {
          const healed = await fulfillCheckoutSession({
            id: s.id,
            amount_total: s.amount_total,
            metadata: (s.metadata ?? null) as Parameters<typeof fulfillCheckoutSession>[0]['metadata'],
            payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null,
          });
          if (healed.caseId) {
            request.log.warn({ sessionId: session_id, skipped: healed.skipped }, 'fulfillment healed from the success page — the webhook did not land');
            return { caseId: healed.caseId, kind: String(s.metadata?.kind ?? 'review'), healed: true, interviewNeeded: healed.interviewNeeded !== false };
          }
        }
      } catch (e) {
        request.log.warn({ err: e, sessionId: session_id }, 'success-page self-heal could not reach Stripe');
      }
    }
    return reply.status(404).send({ pending: true });
  });

  fastify.post('/checkout/session', async (request, reply) => {
    const { userId, tenantId, role } = request.auth;
    if (role !== 'CLIENT') {
      return reply.status(403).send({ error: 'Consumer purchases only' });
    }

    const { kind, draftToken, caseId, promoCode, blocks: blocksRaw, heardFrom, visit } = SessionSchema.parse(request.body);
    const source = kind === 'review' ? sourceMetadata(heardFrom, visit) : {};
    // An overage attaches to an existing case — fulfilment would skip a
    // session without one, so refuse it before any money moves.
    if (kind === 'overage' && !caseId) {
      return reply.status(400).send({ error: 'An overage purchase needs the case it is for' });
    }
    const blocks = kind === 'overage' ? blocksRaw ?? 1 : 1;

    // No pay button without the acknowledged disclosure set (W-2). Checked
    // before Stripe config so the contract holds in every environment.
    if (kind === 'review') {
      const ack = await withTenant(tenantId, (tx) =>
        tx.disclosureAck.findFirst({
          where: { userId, disclosureSetVersion: DISCLOSURE_SET_VERSION },
        })
      );
      if (!ack) {
        return reply
          .status(409)
          .send({ error: 'Disclosures must be acknowledged before purchase' });
      }
    }

    // Promo (review only): validate; a full-price code takes the FREE path
    // through the same fulfillment machinery — no Stripe at all.
    let amountCents = PRICES_CENTS[kind as PurchaseKind];
    let appliedPromo: string | undefined;
    if (promoCode && kind === 'review') {
      const { checkPromo, redeemPromo, normalizeCode } = await import('../services/promo.service');
      const check = await checkPromo(promoCode, userId);
      if (!check.valid) {
        request.log.info({ code: promoCode, reason: check.reason }, 'promo rejected');
        return reply.status(400).send({ error: "That code isn't valid" });
      }
      appliedPromo = normalizeCode(promoCode);
      amountCents = Math.max(PRICES_CENTS.review - (check.amountOffCents ?? 0), 0);

      if (amountCents === 0) {
        // Atomic redemption BEFORE fulfillment: two racers for the last
        // slot cannot both create a free case.
        if (!(await redeemPromo(appliedPromo))) {
          return reply.status(400).send({ error: "That code isn't valid" });
        }
        const { fulfillCheckoutSession } = await import('../services/payments.service');
        const synthetic = {
          id: `promo_${appliedPromo}_${crypto.randomUUID()}`,
          amount_total: 0,
          metadata: {
            userId, tenantId, kind: 'review' as const,
            ...(draftToken ? { draftToken } : {}),
            promoCode: appliedPromo,
            ...source,
          },
        };
        const result = await fulfillCheckoutSession(synthetic);
        if (!result.caseId) return reply.status(500).send({ error: 'Could not start your review' });
        const { capture } = await import('../services/analytics.service');
        capture('snl.promo_applied', tenantId, { code: appliedPromo, free: true });
        const origin = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',')[0];
        return { free: true, caseId: result.caseId, interviewNeeded: result.interviewNeeded !== false, url: `${origin}/case/${result.caseId}/${result.interviewNeeded === false ? 'documents' : 'interview'}` };
      }
    }

    const stripe = getStripe();
    if (!stripe) {
      return reply.status(503).send({ error: 'Payments are not configured' });
    }
    const origin = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',')[0];

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [
        {
          quantity: blocks,
          price_data: {
            currency: 'usd',
            unit_amount: amountCents,
            product_data: {
              // Managed Payments/Stripe Tax require a product tax code.
              // 'General - Services' pending the accountant's TX
              // data-processing determination (M7 gate item).
              tax_code: process.env.STRIPE_TAX_CODE ?? 'txcd_20030000',
              name:
                kind === 'review'
                  ? 'Snot Nose Legal case review — up to 5,000 pages, all six checks, quality-checked'
                  : kind === 'overage'
                    ? 'Additional pages (+2,500)'
                    : 'Re-run with new documents',
            },
          },
        },
      ],
      // A re-run or an overage lands back on ITS case, not the first-purchase
      // success page: the documents page re-reads the meter and the family
      // marks the records complete from where they left off (K1).
      success_url:
        kind === 'rerun' && caseId
          ? `${origin}/case/${caseId}/documents?rerun=1`
          : kind === 'overage' && caseId
            ? `${origin}/case/${caseId}/documents?overage=1`
            : `${origin}/buy/success?session_id={CHECKOUT_SESSION_ID}`,
      // Cancelling a re-run or an overage returns to ITS case too (the
      // family was never on the buy page); a first purchase returns to /buy.
      cancel_url: (kind === 'rerun' || kind === 'overage') && caseId ? `${origin}/case/${caseId}/documents?canceled=1` : `${origin}/buy?canceled=1`,
      // Managed Payments (Stripe as merchant of record) is default-on for new
      // accounts but its eligible-category list excludes this product; we are
      // the merchant of record by design — our disclosures, our dispute
      // evidence (E-6), our Stripe Tax configuration.
      ...({ managed_payments: { enabled: false } } as object),
      // Stripe Tax (PO decision: collect correctly from the first charge;
      // remittance/registration follow the accountant's determination) and
      // dashboard-managed payment methods (incl. Affirm/Klarna installments,
      // W-6: Stripe-native only, never a custom ledger).
      ...(process.env.STRIPE_AUTOMATIC_TAX === '1' ? { automatic_tax: { enabled: true } } : {}),
      metadata: {
        userId,
        tenantId,
        kind,
        ...(draftToken ? { draftToken } : {}),
        ...(caseId ? { caseId } : {}),
        ...(kind === 'overage' ? { blocks: String(blocks) } : {}),
        ...(appliedPromo ? { promoCode: appliedPromo } : {}),
        ...source,
      },
    });

    return { url: session.url };
  });
}
