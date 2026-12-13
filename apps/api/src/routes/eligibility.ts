import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import crypto from 'crypto';
import prisma from '@hg/database';
import { HEARD_FROM_CODES, centralDay } from '@hg/case-lifecycle';

/**
 * Anonymous S0 eligibility drafts (ENG-7, workflow S0):
 *  - No account, no case — answers are sensitive facts about a real person,
 *    stored server-side keyed by an opaque token, 30-day TTL then hard delete,
 *    never used for marketing.
 *  - Promotion to a case (at purchase, M2 webhook) copies then deletes.
 *  - Anonymous ⇒ owner connection by design (pre-tenant data, no RLS), with
 *    token-addressed access only and a tight rate limit.
 */

const DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const OUTCOMES = [
  'fit_trial',
  'fit_plea',
  'capital',
  'pending_appeal',
  'discharged',
  'misdemeanor',
  'prior_writ_warned',
  'not_fit_other',
] as const;

/**
 * The visit's link tag (visitSource() in apps/web/lib/ab.ts): utm fields we
 * wrote into our own links, capped at 60 characters. Over-long or unknown
 * keys are dropped, never stored.
 */
export const VisitSchema = z
  .object({
    utm_source: z.string().max(60).optional(),
    utm_medium: z.string().max(60).optional(),
    utm_campaign: z.string().max(60).optional(),
    utm_content: z.string().max(60).optional(),
  })
  .partial()
  .optional()
  .catch(undefined);

export type Visit = z.infer<typeof VisitSchema>;

/** The visit as the four nullable utm columns (CheckSource, Case). */
export function utmColumns(visit: Visit | null | undefined) {
  return {
    utmSource: visit?.utm_source || null,
    utmMedium: visit?.utm_medium || null,
    utmCampaign: visit?.utm_campaign || null,
    utmContent: visit?.utm_content || null,
  };
}

const DraftSchema = z.object({
  // S0 answers are enum/boolean shaped by design — never free text (§11a).
  answers: z.record(z.string().max(64), z.union([z.string().max(64), z.boolean()])),
  outcome: z.enum(OUTCOMES),
  visit: VisitSchema,
});

/** "How did you hear about us?" — the fixed choices only, never free text. */
const SourceSchema = z.object({ heardFrom: z.enum(HEARD_FROM_CODES) });

/** CheckSource rows live 14 months (analytics plan §2: raw events 14 months). */
const SOURCE_RETENTION_MONTHS = 14;

export default async function eligibilityRoutes(fastify: FastifyInstance) {
  const draftLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  fastify.post('/draft', draftLimit, async (request) => {
    const { answers, outcome, visit } = DraftSchema.parse(request.body);
    const token = crypto.randomBytes(24).toString('base64url');

    // The anonymous tally row (heard_about_us_engineering.md §1): the day,
    // the outcome and the link tag — no token, no answers, no time of day.
    const source = await prisma.checkSource.create({
      data: { day: new Date(`${centralDay(new Date())}T00:00:00Z`), outcome, ...utmColumns(visit) },
      select: { id: true },
    });

    await prisma.eligibilityDraft.create({
      data: {
        token,
        answers,
        outcome,
        sourceId: source.id,
        expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
      },
    });

    return { token };
  });

  // "How did you hear about us?" (stories A1/B1): one tap on the result
  // screen. Addressed by the draft token; the answer lands on the tally row.
  // Answering again overwrites — the latest answer counts, once.
  fastify.post('/draft/:token/source', draftLimit, async (request, reply) => {
    const { token } = request.params as { token: string };
    const parsed = SourceSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Unknown choice' });
    const draft = await prisma.eligibilityDraft.findUnique({ where: { token }, select: { sourceId: true, expiresAt: true } });
    if (!draft || draft.expiresAt < new Date() || !draft.sourceId) {
      return reply.status(404).send({ error: 'Draft not found or expired' });
    }
    await prisma.checkSource.updateMany({ where: { id: draft.sourceId }, data: { heardFrom: parsed.data.heardFrom } });
    return { ok: true };
  });

  // G-E1: the pending-appeal outcome is the one not-fit that becomes a fit
  // later. Email only; a confirmation now and one reminder in ~3 months.
  fastify.post('/lead', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const { email, outcome } = z.object({ email: z.string().email().max(254), outcome: z.enum(['pending_appeal']) }).parse(request.body);
    const lead = await createEligibilityLead(email, outcome);
    return { ok: true, remindAt: lead.remindAt };
  });

  fastify.get('/draft/:token', draftLimit, async (request, reply) => {
    const { token } = request.params as { token: string };
    const draft = await prisma.eligibilityDraft.findUnique({ where: { token } });
    if (!draft || draft.expiresAt < new Date()) {
      return reply.status(404).send({ error: 'Draft not found or expired' });
    }
    return { answers: draft.answers, outcome: draft.outcome };
  });
}

const REMIND_MONTHS = 3;

/** G-E1: pending-appeal families leave an email; one reminder ~90 days on. */
export async function createEligibilityLead(email: string, outcome: string) {
  const remindAt = new Date();
  remindAt.setMonth(remindAt.getMonth() + REMIND_MONTHS);
  const lead = await prisma.eligibilityLead.create({ data: { email: email.trim().toLowerCase(), outcome, remindAt } });
  const origin = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',')[0];
  const { sendCheckBackLater } = await import('@hg/email');
  void sendCheckBackLater(lead.email, { checkUrl: `${origin}/check`, months: REMIND_MONTHS });
  return lead;
}

/** Daily sweep: the one reminder, stamped idempotently. */
export async function sendPendingAppealReminders(now = new Date()): Promise<number> {
  // A closed service invites nobody back (services/closure.ts).
  const { siteClosed } = await import('../services/closure');
  if (siteClosed()) return 0;
  const due = await prisma.eligibilityLead.findMany({ where: { remindAt: { lte: now }, remindedAt: null }, take: 200 });
  const origin = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',')[0];
  const { sendPendingAppealReminder } = await import('@hg/email');
  let sent = 0;
  for (const lead of due) {
    await sendPendingAppealReminder(lead.email, { checkUrl: `${origin}/check` });
    await prisma.eligibilityLead.update({ where: { id: lead.id }, data: { remindedAt: now } });
    sent++;
  }
  return sent;
}

/** Hard-delete expired drafts (called at boot + on an interval), and tally rows past 14 months. */
export async function deleteExpiredEligibilityDrafts(now = new Date()): Promise<number> {
  const res = await prisma.eligibilityDraft.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - SOURCE_RETENTION_MONTHS);
  await prisma.checkSource.deleteMany({ where: { day: { lt: cutoff } } });
  return res.count;
}
