'use client'

import { usePathname } from 'next/navigation'
import { siteClosed } from '@/lib/closure'
import { useContent } from '@/lib/i18n'
import { CLOSED_CONTENT } from '@/lib/content/closed'

/**
 * One line at the top of every family and professional page while the site
 * is closed (docs/operations/site_closure.md). Not on /closed itself, which
 * says it in full. `staff` is the ops console's version.
 */
export default function ClosureBanner({ staff = false }: { staff?: boolean }) {
  const path = usePathname() ?? ''
  const t = useContent(CLOSED_CONTENT)
  if (!siteClosed() || path === '/closed') return null
  return (
    <div
      role="status"
      data-testid="closure-banner"
      className={staff ? 'border-b border-[#D29922] bg-[#2D2208] px-6 py-2 text-sm text-[#D29922]' : 'border-b border-db-line bg-db-accent-soft px-5 py-3 text-center text-sm'}
    >
      {staff
        ? 'Closed mode is on: the site refuses new checks, accounts, purchases, matters and invitations. Existing customers can still sign in, upload for paid reviews and download.'
        : t.banner}
    </div>
  )
}
