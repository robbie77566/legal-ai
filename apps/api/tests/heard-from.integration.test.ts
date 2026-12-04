/**
 * "How did you hear about us?" — live Postgres (heard_about_us_test_plan.md I1–I7).
 * The anonymous tally row, the one-tap answer, the copy onto the case at
 * purchase, the founder's Sources report and its access rules, and retention.
 */
process.env.NEXTAUTH_SECRET = 'test-secret-at-least-32-characters!!';
process.env.STRIPE_SECRET_KEY = '';

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { fastify } from '../src/index';
import prisma from '@hg/database';
import { encodeSessionToken } from '@hg/auth';
import { centralDay, DISCLOSURE_SET_VERSION } from '@hg/case-lifecycle';
import { fulfillCheckoutSession } from '../src/services/payments.service';
import { deleteExpiredEligibilityDrafts } from '../src/routes/eligibility';
import { __setEmailProviderForTests } from '@hg/email';

const run = `heard_${Date.now()}`;
let tenantId: string;
let userId: string;
let clientCookie: string;
let adminCookie: string;
let supportCookie: string;
const sourceIds: string[] = [];

const post = (url: string, payload: Record<string, unknown>, cookie?: string) =>
  fastify.inject({ method: 'POST', url, payload, ...(cookie ? { headers: { cookie } } : {}) });
const get = (url: string, cookie: string) => fastify.inject({ method: 'GET', url, headers: { cookie } });
const FIT = { jurisdiction: 'texas', offenseLevel: 'felony', capital: 'no', custody: 'incarcerated', trialOrPlea: 'trial', appeal: 'decided', priorWrit: 'no', newEvidence: 'no' };

async function newDraft(visit?: Record<string, string>, outcome = 'fit_trial') {
  const res = await post('/eligibility/draft', { answers: FIT, outcome, ...(visit ? { visit } : {}) });
  expect(res.statusCode).toBe(200);
  const token = res.json().token as string;
  const draft = await prisma.eligibilityDraft.findUniqueOrThrow({ where: { token } });
  sourceIds.push(draft.sourceId!);
  return { token, sourceId: draft.sourceId! };
}

beforeAll(async () => {
  __setEmailProviderForTests({ send: async () => ({ delivered: true }) });
  tenantId = (await prisma.tenant.create({ data: { name: `${run}_T` } })).id;
  userId = (await prisma.user.create({ data: { email: `${run}@x.com`, tenantId, role: 'CLIENT' } })).id;
  const admin = await prisma.user.create({ data: { email: `${run}_admin@x.com`, tenantId, role: 'ADMIN' } });
  const support = await prisma.user.create({ data: { email: `${run}_support@x.com`, tenantId, role: 'SUPPORT' } });
  clientCookie = `next-auth.session-token=${await encodeSessionToken({ userId, tenantId, role: 'CLIENT' })}`;
  adminCookie = `next-auth.session-token=${await encodeSessionToken({ userId: admin.id, tenantId, role: 'ADMIN' })}`;
  supportCookie = `next-auth.session-token=${await encodeSessionToken({ userId: support.id, tenantId, role: 'SUPPORT' })}`;
});

afterAll(async () => {
  __setEmailProviderForTests(undefined);
  await prisma.checklistItem.deleteMany({ where: { case: { tenantId } } });
  await prisma.payment.deleteMany({ where: { tenantId } });
  await prisma.disclosureAck.deleteMany({ where: { tenantId } });
  await prisma.caseAccess.deleteMany({ where: { case: { tenantId } } });
  await prisma.case.deleteMany({ where: { tenantId } });
  await prisma.user.deleteMany({ where: { tenantId } });
  await prisma.tenant.deleteMany({ where: { id: tenantId } });
  await prisma.checkSource.deleteMany({ where: { OR: [{ id: { in: sourceIds } }, { outcome: run }] } });
  await prisma.$disconnect();
});

describe('I1 — the finished check writes an anonymous tally row', () => {
  it('stores the Central day, the outcome and the link tag — and nothing that names anyone', async () => {
    const { sourceId } = await newDraft({ utm_source: 'facebook', utm_medium: 'group', utm_campaign: 'nov_posts', utm_content: 'g1' });
    const row = await prisma.checkSource.findUniqueOrThrow({ where: { id: sourceId } });
    expect(row.day.toISOString().slice(0, 10)).toBe(centralDay(new Date()));
    expect(row).toMatchObject({ outcome: 'fit_trial', heardFrom: null, utmSource: 'facebook', utmMedium: 'group', utmCampaign: 'nov_posts', utmContent: 'g1' });
    expect(Object.keys(row).sort()).toEqual(['day', 'heardFrom', 'id', 'outcome', 'utmCampaign', 'utmContent', 'utmMedium', 'utmSource']);
  });

  it('a draft without a tag still gets a row; an over-long tag is dropped, not stored', async () => {
    const plain = await newDraft();
    expect(await prisma.checkSource.findUniqueOrThrow({ where: { id: plain.sourceId } })).toMatchObject({ utmSource: null, utmContent: null });
    const long = await newDraft({ utm_source: 'x'.repeat(61) });
    expect((await prisma.checkSource.findUniqueOrThrow({ where: { id: long.sourceId } })).utmSource).toBeNull();
  });
});

describe('I2 — one tap answers the question', () => {
  it('sets the answer, and a second answer overwrites the first (counted once)', async () => {
    const { token, sourceId } = await newDraft();
    expect((await post(`/eligibility/draft/${token}/source`, { heardFrom: 'facebook' })).statusCode).toBe(200);
    expect((await prisma.checkSource.findUniqueOrThrow({ where: { id: sourceId } })).heardFrom).toBe('facebook');
    expect((await post(`/eligibility/draft/${token}/source`, { heardFrom: 'facebook_group' })).json()).toEqual({ ok: true });
    expect((await prisma.checkSource.findUniqueOrThrow({ where: { id: sourceId } })).heardFrom).toBe('facebook_group');
  });

  it('refuses free text and unknown codes with 400, unknown and expired drafts with 404', async () => {
    const { token, sourceId } = await newDraft();
    for (const bad of [{ heardFrom: 'My cousin Joe' }, { heardFrom: 'FACEBOOK' }, {}, { heardFrom: 3 }]) {
      expect((await post(`/eligibility/draft/${token}/source`, bad)).statusCode).toBe(400);
    }
    expect((await prisma.checkSource.findUniqueOrThrow({ where: { id: sourceId } })).heardFrom).toBeNull();
    expect((await post(`/eligibility/draft/nope_${run}/source`, { heardFrom: 'search' })).statusCode).toBe(404);
    await prisma.eligibilityDraft.update({ where: { token }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await post(`/eligibility/draft/${token}/source`, { heardFrom: 'search' })).statusCode).toBe(404);
  });
});

describe('I3 — the answer and the tag follow the family onto the case', () => {
  const fulfil = async (n: number, meta: Record<string, string> = {}) => {
    const out = await fulfillCheckoutSession({ id: `cs_${run}_${n}`, amount_total: 29900, metadata: { userId, tenantId, kind: 'review', ...meta } });
    return prisma.case.findUniqueOrThrow({ where: { id: out.caseId! } });
  };

  it("copies the check's answer and tag, then deletes the draft", async () => {
    const { token } = await newDraft({ utm_source: 'facebook', utm_content: 'p3' });
    await post(`/eligibility/draft/${token}/source`, { heardFrom: 'facebook' });
    const kase = await fulfil(1, { draftToken: token });
    expect(kase).toMatchObject({ heardFrom: 'facebook', utmSource: 'facebook', utmContent: 'p3', utmMedium: null });
    expect(await prisma.eligibilityDraft.findUnique({ where: { token } })).toBeNull();
  });

  it("the account step's answer fills in an unanswered check — on the case and on the check's row", async () => {
    const { token, sourceId } = await newDraft();
    const kase = await fulfil(2, { draftToken: token, heardFrom: 'lawyer', utmSource: 'google' });
    expect(kase).toMatchObject({ heardFrom: 'lawyer', utmSource: 'google' });
    expect((await prisma.checkSource.findUniqueOrThrow({ where: { id: sourceId } })).heardFrom).toBe('lawyer');
  });

  it("the check's answer wins over the account step's", async () => {
    const { token, sourceId } = await newDraft({ utm_source: 'facebook' });
    await post(`/eligibility/draft/${token}/source`, { heardFrom: 'facebook_group' });
    const kase = await fulfil(3, { draftToken: token, heardFrom: 'news', utmSource: 'google' });
    expect(kase).toMatchObject({ heardFrom: 'facebook_group', utmSource: 'facebook' });
    expect((await prisma.checkSource.findUniqueOrThrow({ where: { id: sourceId } })).heardFrom).toBe('facebook_group');
  });

  it('without a draft, the metadata is used — but an unknown code or an over-long tag is dropped', async () => {
    expect(await fulfil(4, { heardFrom: 'search', utmSource: 'facebook' })).toMatchObject({ heardFrom: 'search', utmSource: 'facebook' });
    expect(await fulfil(5, { heardFrom: 'my cousin', utmSource: 'y'.repeat(61) })).toMatchObject({ heardFrom: null, utmSource: null });
    expect(await fulfil(6)).toMatchObject({ heardFrom: null, utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null });
  });
});

describe('I4 — checkout accepts the optional answer', () => {
  it('an unknown code is ignored, never a 400; a valid one passes through to the payment step', async () => {
    const bogus = await post('/checkout/session', { kind: 'review', heardFrom: 'bogus', visit: { utm_source: 'facebook' } }, clientCookie);
    expect(bogus.statusCode).toBe(409); // got past parsing; stopped at the disclosure gate
    await prisma.disclosureAck.create({ data: { userId, tenantId, disclosureSetVersion: DISCLOSURE_SET_VERSION, ip: '127.0.0.1' } });
    const ok = await post('/checkout/session', { kind: 'review', heardFrom: 'lawyer', visit: { utm_source: 'facebook' } }, clientCookie);
    expect(ok.statusCode).toBe(503); // payments are off in tests — nothing was charged
  });
});

describe('I5 — the Sources report', () => {
  // A private, far-future window, its own year per run: no other test (and no
  // leftover from an interrupted run) writes rows on these days.
  const Y = 2200 + (Date.now() % 7000);
  const D = (d: number) => new Date(`${Y}-01-${String(d).padStart(2, '0')}T00:00:00Z`);
  const URL = `/ops/sources?from=${Y}-01-01&to=${Y}-01-10`;

  beforeAll(async () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => ({ day: D(2), outcome: i < 4 ? 'fit_trial' : 'misdemeanor', heardFrom: 'facebook_group', utmSource: i < 3 ? 'facebook' : null })),
      { day: D(3), outcome: 'fit_plea', heardFrom: 'search', utmSource: 'facebook' },
      { day: D(3), outcome: 'prior_writ_warned', heardFrom: 'search', utmSource: null },
      { day: D(4), outcome: 'capital', heardFrom: null, utmSource: 'facebook' },
      { day: D(4), outcome: 'fit_trial', heardFrom: null, utmSource: null },
      { day: D(11), outcome: 'fit_trial', heardFrom: 'facebook_group', utmSource: null }, // outside the window
    ];
    for (const r of rows) sourceIds.push((await prisma.checkSource.create({ data: r })).id);
    // Paid reviews in the window: two from the group, one unanswered. A case
    // with only a re-run payment and a case with no payment do not count.
    const mk = async (heardFrom: string | null, at: Date, kind?: 'REVIEW' | 'RERUN') => {
      const c = await prisma.case.create({ data: { title: 'Case review', tenantId, heardFrom, createdAt: at } });
      if (kind) await prisma.payment.create({ data: { stripeId: `cs_${run}_${c.id}`, caseId: c.id, userId, tenantId, kind, status: 'SUCCEEDED', amountCents: 29900 } });
    };
    await mk('facebook_group', new Date(`${Y}-01-05T18:00:00Z`), 'REVIEW');
    await mk('facebook_group', new Date(`${Y}-01-11T03:00:00Z`), 'REVIEW'); // 9 PM Jan 10 Central — inside
    await mk(null, new Date(`${Y}-01-06T12:00:00Z`), 'REVIEW');
    await mk('search', new Date(`${Y}-01-06T12:00:00Z`), 'RERUN');
    await mk('search', new Date(`${Y}-01-06T12:00:00Z`));
    await mk('facebook_group', new Date(`${Y}-01-11T07:00:00Z`), 'REVIEW'); // 1 AM Jan 11 Central — outside
  });

  it('ADMIN gets totals, fits, paid by source — unanswered last — and the said-vs-tag cross-tab', async () => {
    const res = await get(URL, adminCookie);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.totals).toEqual({ checks: 10, answered: 8, fits: 7, paid: 3 });
    expect(body.rows).toEqual([
      { source: 'facebook_group', checks: 6, fits: 4, paid: 2 },
      { source: 'search', checks: 2, fits: 2, paid: 0 },
      { source: 'not_answered', checks: 2, fits: 1, paid: 1 },
    ]);
    expect(body.versusTag).toEqual([
      { heardFrom: 'facebook_group', utmSource: 'facebook', checks: 3 },
      { heardFrom: 'search', utmSource: 'facebook', checks: 1 },
    ]);
    expect(JSON.stringify(body)).not.toMatch(/@|cs_|token/);
  });

  it('is ADMIN only: SUPPORT and CLIENT are refused', async () => {
    expect((await get(URL, supportCookie)).statusCode).toBe(403);
    expect((await get(URL, clientCookie)).statusCode).toBe(403);
  });

  it('refuses malformed, reversed and over-long ranges', async () => {
    for (const q of [`from=${Y}-1-1&to=${Y}-01-10`, `from=${Y}-01-10&to=${Y}-01-01`, `from=${Y - 2}-01-01&to=${Y}-01-10`, `from=nope&to=${Y}-01-10`]) {
      expect((await get(`/ops/sources?${q}`, adminCookie)).statusCode).toBe(400);
    }
  });

  it('defaults to the last 30 Central days', async () => {
    const body = (await get('/ops/sources', adminCookie)).json();
    expect(body.to).toBe(centralDay(new Date()));
    expect((Date.parse(body.to) - Date.parse(body.from)) / 86_400_000).toBe(29);
  });
});

describe('I6 — retention', () => {
  it('the sweep deletes tally rows older than 14 months and keeps newer ones', async () => {
    const old = await prisma.checkSource.create({ data: { day: new Date('2001-01-01T00:00:00Z'), outcome: run } });
    const recent = await prisma.checkSource.create({ data: { day: new Date(`${centralDay(new Date())}T00:00:00Z`), outcome: run } });
    await deleteExpiredEligibilityDrafts();
    expect(await prisma.checkSource.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await prisma.checkSource.findUnique({ where: { id: recent.id } })).not.toBeNull();
  });
});

describe('I7 — the staff case file', () => {
  it('carries the answer for the header line', async () => {
    const kase = await prisma.case.create({ data: { title: 'Case review', tenantId, heardFrom: 'inside' } });
    const res = await get(`/ops/cases/${kase.id}/file`, supportCookie);
    expect(res.statusCode).toBe(200);
    expect(res.json().case.heardFrom).toBe('inside');
  });
});
