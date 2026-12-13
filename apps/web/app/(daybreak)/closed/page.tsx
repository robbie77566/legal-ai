'use client'

import Link from 'next/link'
import { useContext } from 'react'
import { SessionContext } from 'next-auth/react'
import { BRAND, LRIS_URL } from '@hg/case-lifecycle'
import { useContent, LangSwitch } from '@/lib/i18n'
import { CLOSED_CONTENT } from '@/lib/content/closed'
import BrandLogo from '@/components/daybreak/BrandLogo'

/**
 * The closure notice (docs/operations/site_closure.md). Where every selling
 * page lands once NEXT_PUBLIC_SITE_CLOSED=1. A signed-in customer gets a
 * door straight to their reviews (or matters); everyone else gets sign-in.
 */
export default function ClosedPage() {
  const t = useContent(CLOSED_CONTENT)
  const session = useContext(SessionContext)
  const user = session?.data?.user as { role?: string; accountKind?: string } | undefined
  const door = !user
    ? { href: '/auth/signin', label: t.signIn }
    : user.accountKind === 'PROFESSIONAL'
      ? { href: '/counsel', label: t.counsel }
      : user.role && user.role !== 'CLIENT'
        ? { href: '/go', label: t.reviews }
        : { href: '/cases', label: t.reviews }

  return (
    <>
      <nav className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-5 py-5">
        <BrandLogo size="nav" href={null} />
        <LangSwitch />
      </nav>
      <main className="mx-auto max-w-2xl px-5 py-6" data-testid="closed-page">
        <h1 className="font-db-serif text-3xl font-semibold leading-tight">{t.title}</h1>
        <p className="mt-4 text-lg">{t.lead}</p>

        <section className="mt-8 rounded-xl border border-db-line bg-db-surface p-5" aria-labelledby="closed-have">
          <h2 id="closed-have" className="font-db-serif text-xl font-semibold">{t.haveTitle}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            {t.have.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <Link
            href={door.href}
            className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-db-accent px-5 py-3 font-semibold text-db-surface"
            data-testid="closed-door"
          >
            {door.label}
          </Link>
        </section>

        <section className="mt-8" aria-labelledby="closed-contact">
          <h2 id="closed-contact" className="font-db-serif text-xl font-semibold">{t.contactTitle}</h2>
          <p className="mt-2">
            {t.contact}{' '}
            <a className="underline" href={`mailto:${BRAND.email}`}>{BRAND.email}</a>.
          </p>
        </section>

        <section className="mt-8" aria-labelledby="closed-elsewhere">
          <h2 id="closed-elsewhere" className="font-db-serif text-xl font-semibold">{t.elsewhereTitle}</h2>
          <p className="mt-2">{t.elsewhere}</p>
          <p className="mt-2">
            <a className="underline" href={LRIS_URL} rel="noopener noreferrer">{t.lris}</a>
          </p>
        </section>
      </main>
    </>
  )
}
