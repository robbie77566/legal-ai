/**
 * Site closure (docs/operations/site_closure.md) — live Postgres.
 * With SITE_CLOSED=1 every route that starts new business answers 410 before
 * auth; everything an existing customer or the staff console needs still works.
 */
process.env.NEXTAUTH_SECRET = 'test-secret-at-least-32-characters!!';
process.env.STRIPE_SECRET_KEY = '';

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { fastify } from '../src/index';
import prisma from '@hg/database';
import { encodeSessionToken } from '@hg/auth';
import { isClosedRoute, CLOSED_MESSAGE } from '../src/services/closure';
import { sendPendingAppealReminders } from '../src/routes/eligibility';
import { __setEmailProviderForTests, type EmailMessage } from '@hg/email';

const run = `closure_${Date.now()}`;
const sent: EmailMessage[] = [];
let tenantId: string;
let clientCookie: string;
let adminCookie: string;
let caseId: string;

beforeAll(async () => {
  __setEmailProviderForTests({ send: async (m) => { sent.push(m); return { delivered: true }; } });
  tenantId = (await prisma.tenant.create({ data: { name: `${run}_T` } })).id;
  const client = await prisma.user.create({ data: { email: `${run}@x.com`, tenantId, role: 'CLIENT' } });
  const admin = await prisma.user.create({ data: { email: `${run}_admin@x.com`, tenantId, role: 'ADMIN' } });
  clientCookie = `next-auth.session-token=${await encodeSessionToken({ userId: client.id, tenantId, role: 'CLIENT' })}`;
  adminCookie = `next-auth.session-token=${await encodeSessionToken({ userId: admin.id, tenantId, role: 'ADMIN' })}`;
  caseId = (await prisma.case.create({ data: { title: 'Case review', tenantId, status: 'AWAITING_DOCS', accessList: { create: { userId: client.id, role: 'ADMIN' } } } })).id;
});

afterEach(() => { delete process.env.SITE_CLOSED; });

afterAll(async () => {
  __setEmailProviderForTests(undefined);
  delete process.env.SITE_CLOSED;
  await prisma.eligibilityLead.deleteMany({ where: { email: { contains: run } } });
  await prisma.caseAccess.deleteMany({ where: { caseId } });
  await prisma.case.deleteMany({ where: { tenantId } });
  await prisma.user.deleteMany({ where: { tenantId } });
  await prisma.tenant.deleteMany({ where: { id: tenantId } });
  await prisma.$disconnect();
});

const NEW_BUSINESS = [
  '/buy/account',
  '/buy/disclosure-ack',
  '/checkout/session',
  '/checkout/promo/validate',
  '/eligibility/draft',
  '/eligibility/draft/tok_abc/source',
  '/eligibility/lead',
  '/cases',
  '/counsel/signup',
  '/counsel/pilot-interest',
  '/counsel/matters',
  '/counsel/matters/c_1/quote/request',
  '/counsel/matters/c_1/quote/accept',
  '/counsel/packs',
  '/counsel/org/invitations',
  '/counsel/org/invitations/tok_abc/accept',
  '/counsel/investigations',
];

describe('the route list', () => {
  it('matches only POSTs that start new business, with or without a trailing slash or query', () => {
    for (const p of NEW_BUSINESS) expect(isClosedRoute('POST', p), p).toBe(true);
    expect(isClosedRoute('POST', '/checkout/session?x=1')).toBe(true);
    expect(isClosedRoute('POST', '/buy/account/')).toBe(true);
    for (const [m, p] of [
      ['GET', '/eligibility/draft/tok_abc'],
      ['GET', '/checkout/fulfillment'],
      ['POST', '/cases/c_1/interview'],
      ['POST', '/cases/c_1/records-complete'],
      ['POST', '/upload/url'],
      ['POST', '/upload/complete'],
      ['POST', '/me/delete-request'],
      ['POST', '/me/password'],
      ['POST', '/cases/c_1/share-link'],
      ['PATCH', '/counsel/matters/c_1'],
      ['POST', '/ops/refunds'],
      ['POST', '/webhooks/stripe'],
      ['POST', '/auth/forgot'],
    ] as const) {
      expect(isClosedRoute(m, p), `${m} ${p}`).toBe(false);
    }
  });
});

describe('closed: no new business', () => {
  it.each(NEW_BUSINESS)('POST %s answers 410 with the closure message, signed out or in', async (url) => {
    process.env.SITE_CLOSED = '1';
    for (const headers of [{}, { cookie: clientCookie }]) {
      const res = await fastify.inject({ method: 'POST', url, headers, payload: {} });
      expect(res.statusCode).toBe(410);
      expect(res.json()).toEqual({ error: CLOSED_MESSAGE, closed: true });
    }
  });

  it('the pending-appeal reminder never goes out — nobody is invited back', async () => {
    const lead = await prisma.eligibilityLead.create({ data: { email: `${run}_lead@x.com`, outcome: 'pending_appeal', remindAt: new Date(Date.now() - 1000) } });
    process.env.SITE_CLOSED = '1';
    sent.length = 0;
    expect(await sendPendingAppealReminders()).toBe(0);
    expect(sent).toHaveLength(0);
    expect((await prisma.eligibilityLead.findUniqueOrThrow({ where: { id: lead.id } })).remindedAt).toBeNull();
    await prisma.eligibilityLead.delete({ where: { id: lead.id } });
  });
});

describe('closed: existing customers and staff keep working', () => {
  it('health, sign-in support, the case, uploads, deletion requests and the staff console are not refused', async () => {
    process.env.SITE_CLOSED = '1';
    expect((await fastify.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
    const asClient = (method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) =>
      fastify.inject({ method, url, headers: { cookie: clientCookie }, ...(payload ? { payload } : {}) });
    expect((await asClient('GET', `/cases/${caseId}`)).statusCode).toBe(200);
    expect((await asClient('GET', '/me')).statusCode).toBe(200);
    for (const [url, payload] of [
      ['/upload/url', { caseId, filename: 'x.pdf', contentType: 'application/pdf', size: 10 }],
      [`/cases/${caseId}/records-complete`, {}],
      ['/me/delete-request', {}],
    ] as const) {
      expect((await asClient('POST', url, payload)).statusCode, url).not.toBe(410);
    }
    const ops = await fastify.inject({ method: 'GET', url: '/ops/queue', headers: { cookie: adminCookie } });
    expect(ops.statusCode).toBe(200);
    expect((await fastify.inject({ method: 'POST', url: '/auth/forgot', payload: { email: `${run}@x.com` } })).statusCode).not.toBe(410);
  });

  it('open again the moment the switch is off', async () => {
    const res = await fastify.inject({ method: 'POST', url: '/eligibility/lead', payload: { email: 'bad' } });
    expect(res.statusCode).toBe(400);
  });
});
