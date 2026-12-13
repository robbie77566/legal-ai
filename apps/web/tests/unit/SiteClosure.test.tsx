import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { SessionContext } from 'next-auth/react'
import { LangProvider } from '@/lib/i18n'
import { isClosedPage, siteClosed } from '@/lib/closure'
import { CLOSED_CONTENT } from '@/lib/content/closed'
import ClosedPage from '@/app/(daybreak)/closed/page'
import ClosureBanner from '@/components/ClosureBanner'
import SiteNav from '@/components/site/SiteNav'
import SiteFooter from '@/components/SiteFooter'
import ProfessionalSiteNav from '@/components/professional/ProfessionalSiteNav'

/**
 * Site closure (docs/operations/site_closure.md): the pages that sell or
 * start new work go to /closed, the closed page gives each kind of visitor
 * the right door, and the shared chrome stops pointing at what is gone.
 */
let path = '/'
vi.mock('next/navigation', () => ({ usePathname: () => path, useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/lib/api', () => ({ apiFetch: vi.fn(async () => new Response('{"reviews":[]}', { status: 200 })) }))

const session = (user: Record<string, unknown>) =>
  ({ data: { user, expires: '2027-01-01' }, status: 'authenticated', update: async () => null }) as never

afterEach(() => {
  vi.unstubAllEnvs()
  path = '/'
})

describe('which pages close', () => {
  it.each([
    ['/', true], ['/review', true], ['/check', true], ['/buy', true], ['/buy/success', true],
    ['/pricing', true], ['/how-it-works', true], ['/faq', true], ['/about', true], ['/sample-report', true],
    ['/learn', true], ['/learn/what-is-habeas', true], ['/for-counsel', true], ['/for-counsel/signup', true],
    ['/for-offices', true], ['/for-investigators', true], ['/counsel/join', true], ['/counsel/matters/new', true],
    ['/pricing/', true],
  ])('%s → closed', (p, want) => expect(isClosedPage(p)).toBe(want))

  it.each([
    '/closed', '/auth/signin', '/cases', '/case/abc/report', '/case/abc/documents', '/account', '/account/confirm-email',
    '/counsel', '/counsel/matters/m1', '/ops', '/ops/money', '/go', '/terms', '/privacy', '/refund-policy',
    '/contact', '/disclosures', '/accessibility', '/share/tok', '/checkout', '/learnings', '/buyer',
  ])('%s stays open (existing customers, staff, legal pages)', (p) => expect(isClosedPage(p)).toBe(false))

  it('the switch is off unless the variable is exactly 1', () => {
    expect(siteClosed()).toBe(false)
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', 'true')
    expect(siteClosed()).toBe(false)
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', '1')
    expect(siteClosed()).toBe(true)
  })
})

describe('the closed page', () => {
  it('says it plainly, offers sign-in to a visitor, and the LRIS for help elsewhere', () => {
    render(<LangProvider><ClosedPage /></LangProvider>)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(CLOSED_CONTENT.en.title)
    expect(screen.getByTestId('closed-door')).toHaveAttribute('href', '/auth/signin')
    expect(screen.getByTestId('closed-page')).toHaveTextContent(CLOSED_CONTENT.en.lead)
    expect(screen.getByRole('link', { name: CLOSED_CONTENT.en.lris })).toBeInTheDocument()
  })

  it.each([
    [{ role: 'CLIENT' }, '/cases'],
    [{ role: 'CLIENT', accountKind: 'PROFESSIONAL' }, '/counsel'],
    [{ role: 'ADMIN' }, '/go'],
  ])('a signed-in %o goes to %s', (user, href) => {
    render(<SessionContext.Provider value={session(user)}><LangProvider><ClosedPage /></LangProvider></SessionContext.Provider>)
    expect(screen.getByTestId('closed-door')).toHaveAttribute('href', href)
  })

  it('reads in Spanish', () => {
    render(<LangProvider><ClosedPage /></LangProvider>)
    fireEvent.click(screen.getByRole('button', { name: /español/i }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(CLOSED_CONTENT.es.title)
  })

  it('promises no refund amount or deletion date (the founder decides those)', () => {
    const all = JSON.stringify(CLOSED_CONTENT)
    expect(all).not.toMatch(/\$\d|refund(ed)? in full|within \d+ days|deleted (on|by)/i)
  })
})

describe('the banner', () => {
  it('is absent while the site is open', () => {
    render(<ClosureBanner />)
    expect(screen.queryByTestId('closure-banner')).toBeNull()
  })

  it('announces the closure on every other page, and not on /closed itself', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', '1')
    path = '/cases'
    const { unmount } = render(<ClosureBanner />)
    expect(screen.getByTestId('closure-banner')).toHaveAttribute('role', 'status')
    expect(screen.getByTestId('closure-banner')).toHaveTextContent(CLOSED_CONTENT.en.banner)
    unmount()
    path = '/closed'
    render(<ClosureBanner />)
    expect(screen.queryByTestId('closure-banner')).toBeNull()
  })

  it('staff see what closed mode refuses', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', '1')
    path = '/ops'
    render(<ClosureBanner staff />)
    expect(screen.getByTestId('closure-banner')).toHaveTextContent(/Closed mode is on/)
  })
})

describe('shared chrome while closed', () => {
  it('the brand nav keeps sign-in and language, and drops the marketing links and the check', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', '1')
    render(<SiteNav />)
    expect(screen.getByTestId('nav-signin')).toBeInTheDocument()
    for (const name of ['How it works', 'Learn', 'Pricing', 'About', 'FAQ', 'Check my case free']) {
      expect(screen.queryByRole('link', { name })).toBeNull()
    }
  })

  it('a signed-in family is not offered another review', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', '1')
    render(<SessionContext.Provider value={session({ name: 'Jo Whitfield', email: 'j@x.com' })}><SiteNav /></SessionContext.Provider>)
    expect(screen.getByTestId('nav-name')).toHaveAttribute('href', '/account')
    expect(screen.queryByRole('link', { name: 'Start another review' })).toBeNull()
  })

  it('the open nav is unchanged', () => {
    render(<SiteNav />)
    expect(screen.getByRole('link', { name: 'Check my case free' })).toHaveAttribute('href', '/check')
    expect(screen.getByRole('link', { name: 'Pricing' })).toBeInTheDocument()
  })

  it('the footer keeps contact and the policy pages, and drops pricing and the counsel crossing', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', '1')
    render(<SiteFooter />)
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/contact')
    expect(screen.getByTestId('footer-terms')).toBeInTheDocument()
    expect(screen.getByTestId('footer-refund-policy')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Pricing' })).toBeNull()
    expect(screen.queryByTestId('footer-for-counsel')).toBeNull()
  })

  it('the professional nav offers no new account', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_CLOSED', '1')
    render(<ProfessionalSiteNav />)
    expect(screen.queryByTestId('nav-signup')).toBeNull()
    expect(screen.getByTestId('nav-signin')).toBeInTheDocument()
  })
})
