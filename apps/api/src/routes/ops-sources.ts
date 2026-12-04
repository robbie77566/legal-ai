import { FastifyInstance } from 'fastify';
import prisma from '@hg/database';
import { centralDay, isHeardFrom } from '@hg/case-lifecycle';

/**
 * Where families say they heard about us (story C1,
 * heard_about_us_engineering.md §3.1). ADMIN only — registered inside the ops
 * scope, and /ops/sources is in SUPPORT_DENIED_READS. Counts only: no
 * names, emails, tokens or case links ever leave this route.
 */

const FIT_OUTCOMES = new Set(['fit_trial', 'fit_plea', 'prior_writ_warned']);
const MAX_RANGE_DAYS = 366;
const DEFAULT_DAYS = 30;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type SourceRow = { source: string; checks: number; fits: number; paid: number };

function addDays(civil: string, days: number): string {
  const d = new Date(`${civil}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Resolve the requested Central-date range, or an error message. */
export function sourcesRange(q: { from?: string; to?: string }, now = new Date()): { from: string; to: string } | { error: string } {
  const to = q.to ?? centralDay(now);
  const from = q.from ?? addDays(to, -(DEFAULT_DAYS - 1));
  if (!DATE.test(from) || !DATE.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) {
    return { error: 'Dates must be YYYY-MM-DD' };
  }
  if (from > to) return { error: 'The start date is after the end date' };
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (span > MAX_RANGE_DAYS) return { error: `Pick ${MAX_RANGE_DAYS} days or fewer` };
  return { from, to };
}

export async function sourcesReport(from: string, to: string) {
  const fromDay = new Date(`${from}T00:00:00Z`);
  const toDay = new Date(`${to}T00:00:00Z`);
  const checks = await prisma.checkSource.groupBy({
    by: ['heardFrom', 'outcome'],
    where: { day: { gte: fromDay, lte: toDay } },
    _count: { _all: true },
  });
  const versus = await prisma.checkSource.groupBy({
    by: ['heardFrom', 'utmSource'],
    where: { day: { gte: fromDay, lte: toDay }, heardFrom: { not: null }, utmSource: { not: null } },
    _count: { _all: true },
  });
  // Paid: family review cases (no Matter, a REVIEW payment) created on a
  // Central day in range. Fetch a UTC window one day wider each side, then
  // keep the exact Central days.
  const cases = await prisma.case.findMany({
    where: {
      createdAt: { gte: new Date(fromDay.getTime() - 86_400_000), lt: new Date(toDay.getTime() + 2 * 86_400_000) },
      matter: null,
      status: { not: 'DELETED' },
    },
    select: { id: true, createdAt: true, heardFrom: true },
  });
  const reviewPaid = new Set(
    (
      await prisma.payment.findMany({
        where: { caseId: { in: cases.map((c) => c.id) }, kind: 'REVIEW' },
        select: { caseId: true },
      })
    ).map((p) => p.caseId)
  );
  const paidCases = cases.filter((c) => reviewPaid.has(c.id) && centralDay(c.createdAt) >= from && centralDay(c.createdAt) <= to);

  const key = (h: string | null) => (h && isHeardFrom(h) ? h : 'not_answered');
  const rows = new Map<string, SourceRow>();
  const row = (k: string) => rows.get(k) ?? rows.set(k, { source: k, checks: 0, fits: 0, paid: 0 }).get(k)!;
  for (const g of checks) {
    const r = row(key(g.heardFrom));
    r.checks += g._count._all;
    if (FIT_OUTCOMES.has(g.outcome)) r.fits += g._count._all;
  }
  for (const c of paidCases) row(key(c.heardFrom)).paid += 1;

  const list = [...rows.values()].sort((a, b) =>
    a.source === 'not_answered' ? 1 : b.source === 'not_answered' ? -1 : b.checks - a.checks || b.paid - a.paid || a.source.localeCompare(b.source)
  );
  const totals = list.reduce(
    (t, r) => ({
      checks: t.checks + r.checks,
      answered: t.answered + (r.source === 'not_answered' ? 0 : r.checks),
      fits: t.fits + r.fits,
      paid: t.paid + r.paid,
    }),
    { checks: 0, answered: 0, fits: 0, paid: 0 }
  );
  return {
    from,
    to,
    totals,
    rows: list,
    versusTag: versus
      .map((v) => ({ heardFrom: v.heardFrom as string, utmSource: v.utmSource as string, checks: v._count._all }))
      .sort((a, b) => b.checks - a.checks),
  };
}

export async function opsSourcesRoutes(fastify: FastifyInstance) {
  fastify.get('/sources', async (request, reply) => {
    const range = sourcesRange(request.query as { from?: string; to?: string });
    if ('error' in range) return reply.status(400).send({ error: range.error });
    return sourcesReport(range.from, range.to);
  });
}
