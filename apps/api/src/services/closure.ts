import type { FastifyInstance } from 'fastify';

/**
 * Site closure (docs/operations/site_closure.md, 2026-12-13). With
 * SITE_CLOSED=1 the service takes no new business: no free checks, no new
 * accounts, no purchases, no new matters, quotes, packs, invitations or
 * Record Desk requests. Everything an existing customer already has keeps
 * working — sign-in, their cases, uploads and reports for reviews already
 * paid for, downloads, exports, deletion requests, share links — and the
 * staff console keeps working for refunds and records.
 *
 * Read per request (not at import) so the switch is an env change plus a
 * restart, and tests can flip it. The API is the real gate; the web hides
 * the doors (apps/web/lib/closure.ts).
 */
export function siteClosed(): boolean {
  return process.env.SITE_CLOSED === '1';
}

export const CLOSED_MESSAGE =
  'Snot Nose Legal has closed and is not taking new reviews, accounts or purchases. If you already have a review, sign in to download your report and documents.';

/** POST routes that start new business. Anchored, query string stripped. */
export const CLOSED_ROUTES: RegExp[] = [
  /^\/buy\/account$/,
  /^\/buy\/disclosure-ack$/,
  /^\/checkout\/session$/,
  /^\/checkout\/promo\/validate$/,
  /^\/eligibility\/draft$/,
  /^\/eligibility\/draft\/[^/]+\/source$/,
  /^\/eligibility\/lead$/,
  /^\/cases$/,
  /^\/counsel\/signup$/,
  /^\/counsel\/pilot-interest$/,
  /^\/counsel\/matters$/,
  /^\/counsel\/matters\/[^/]+\/quote\/(request|accept)$/,
  /^\/counsel\/packs$/,
  /^\/counsel\/org\/invitations$/,
  /^\/counsel\/org\/invitations\/[^/]+\/accept$/,
  /^\/counsel\/investigations$/,
];

export function isClosedRoute(method: string, url: string): boolean {
  if (method !== 'POST') return false;
  const path = url.split('?')[0].replace(/\/+$/, '') || '/';
  return CLOSED_ROUTES.some((re) => re.test(path));
}

/** Registered before auth, so an anonymous visitor gets the plain answer, not a 401. */
export function registerClosure(fastify: FastifyInstance): void {
  fastify.addHook('onRequest', async (request, reply) => {
    if (!siteClosed() || !isClosedRoute(request.method, request.url)) return;
    return reply.status(410).send({ error: CLOSED_MESSAGE, closed: true });
  });
}
