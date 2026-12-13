/**
 * Site closure (docs/operations/site_closure.md, 2026-12-13). With
 * NEXT_PUBLIC_SITE_CLOSED=1 (baked in at build time) the site takes no new
 * business: the pages that sell, sign people up or start a check send the
 * visitor to /closed, and the buttons that buy or open new work are hidden.
 * Existing customers keep sign-in, their reviews, uploads for reviews already
 * paid for, report and document downloads, their account and the legal pages.
 * The API is the real gate (apps/api/src/services/closure.ts).
 */
export function siteClosed(): boolean {
  return process.env.NEXT_PUBLIC_SITE_CLOSED === '1'
}

/** Pages that exist to sell, sign up or start new work. Exact paths, or a prefix ending in '/'. */
const CLOSED_PAGES = [
  '/',
  '/review',
  '/check',
  '/buy',
  '/buy/',
  '/pricing',
  '/how-it-works',
  '/how-to-get-documents',
  '/sample-report',
  '/faq',
  '/about',
  '/learn',
  '/learn/',
  '/for-counsel',
  '/for-counsel/',
  '/for-investigators',
  '/for-offices',
  '/for-offices/',
  '/counsel/join',
  '/counsel/matters/new',
]

/** True when a closed site sends this page to /closed. Pure, unit-tested. */
export function isClosedPage(path: string): boolean {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path
  return CLOSED_PAGES.some((c) => (c.endsWith('/') && c !== '/' ? p.startsWith(c) : p === c))
}
