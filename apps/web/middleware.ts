import { NextResponse, type NextRequest, type NextFetchEvent } from 'next/server';
import { withAuth, type NextRequestWithAuth } from 'next-auth/middleware';
import { isAuthorized, needsAuth } from '@/lib/route-access';
import { isClosedPage, siteClosed } from '@/lib/closure';

/**
 * Route protection + ROLE matrix (auth design §12.4, system design §10.2).
 * The middleware is UX-level gating; the API re-enforces the same matrix per
 * route and is the real gate. The matrix itself lives in lib/route-access.ts
 * (pure, unit-tested row by row):
 *
 *  - /counsel               : PROFESSIONAL accounts only (persona plan A);
 *                             /counsel/join is left out — an invitation is
 *                             accepted signed out (token-verified by the API)
 *  - /qa                    : ADMIN | ATTORNEY
 *  - /ops                   : ADMIN | SUPPORT (the API narrows SUPPORT to reads + unblocking actions)
 *  - /case                  : any authenticated user (CLIENT's home turf)
 *
 * /buy is NOT auth-matched: its entry steps (disclosure review, account
 * creation) are anonymous by design (landing spec §3); its authed API calls
 * gate themselves.
 *
 * Site closure (lib/closure.ts, docs/operations/site_closure.md): with
 * NEXT_PUBLIC_SITE_CLOSED=1 every page that sells, signs people up or starts
 * new work redirects to /closed first. A temporary (307) redirect, so the
 * pages come back if the switch is turned off.
 */
const auth = withAuth({
  callbacks: {
    authorized: ({ token, req }) => isAuthorized(req.nextUrl.pathname, token),
  },
  pages: { signIn: '/auth/signin' },
});

export default function middleware(req: NextRequest, event: NextFetchEvent) {
  const path = req.nextUrl.pathname;
  if (siteClosed() && isClosedPage(path)) {
    return NextResponse.redirect(new URL('/closed', req.url), 307);
  }
  if (needsAuth(path)) return auth(req as NextRequestWithAuth, event);
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/counsel',
    '/counsel/:path*',
    '/qa/:path*',
    '/ops/:path*',
    '/case/:path*',
    '/cases',
    '/account',
    '/account/:path*',
    // Closure redirects (lib/closure.ts CLOSED_PAGES); a no-op while open.
    '/',
    '/review',
    '/check',
    '/buy',
    '/buy/:path*',
    '/pricing',
    '/how-it-works',
    '/how-to-get-documents',
    '/sample-report',
    '/faq',
    '/about',
    '/learn',
    '/learn/:path*',
    '/for-counsel',
    '/for-counsel/:path*',
    '/for-investigators',
    '/for-offices',
    '/for-offices/:path*',
  ],
};
