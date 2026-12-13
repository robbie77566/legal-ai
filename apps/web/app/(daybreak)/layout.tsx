import type { Metadata, Viewport } from 'next'
import { Source_Serif_4, Public_Sans, IBM_Plex_Mono, Permanent_Marker } from 'next/font/google'
import { BRAND } from '@hg/case-lifecycle'
import './daybreak.css'
import PaletteExperiment from '../../components/ab/PaletteExperiment'
import SiteFooter from '../../components/SiteFooter'
import { LangProvider } from '../../lib/i18n'
import ClosureBanner from '../../components/ClosureBanner'
import { siteClosed } from '../../lib/closure'

/**
 * Daybreak — the consumer surface (mvp_ui_design_spec.md). Light, warm, calm,
 * mobile-first. Nothing here is inherited from Industrial Authority except
 * brand DNA (gold accent, serif gravitas, semantic system).
 */
const serif = Source_Serif_4({ subsets: ['latin'], variable: '--font-db-serif' })
const sans = Public_Sans({ subsets: ['latin'], variable: '--font-db-sans' })
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '600'], variable: '--font-db-mono' })
// The lockup's marker script (the logo's "Snot Nose"), used only by BrandLogo's fallback.
const marker = Permanent_Marker({ subsets: ['latin'], weight: '400', variable: '--font-db-marker' })

/**
 * What search results and link previews show (2026-11-22): plain words a
 * family would search for, the two-hour turnaround and the price. The
 * Open Graph copy is neutral about the reader's situation on purpose:
 * boosted Facebook link posts carry it, and Meta refuses ads that imply a
 * criminal record. The image is ./opengraph-image.png
 * (docs/design/share_card). metadataBase makes its URL absolute per
 * environment (NEXTAUTH_URL is set on both blueprints at build time).
 */
const SITE_TITLE = `Texas Court Record Review for Families | ${BRAND.name}`
const SITE_DESCRIPTION =
  'We read every page of your loved one’s Texas court record and show what’s in it, word for word. Usually ready within 2 hours. $299. Free 2-minute check. Not a law firm.'
const SHARE_TITLE = 'See what’s really in a Texas court record, usually within two hours'
const SHARE_DESCRIPTION =
  'Every page read, every finding quoted word for word with page and line. $299, one price. Free 2-minute check. Not a law firm, not legal advice.'

// Closed (docs/operations/site_closure.md): search results and link previews
// stop selling a review that can no longer be bought.
const CLOSED_TITLE = `${BRAND.name} has closed`
const CLOSED_DESCRIPTION = `${BRAND.name} is no longer taking new reviews. Existing customers can sign in to download their reports.`
const closed = siteClosed()

export const metadata: Metadata = closed ? {
  metadataBase: new URL(process.env.NEXTAUTH_URL ?? BRAND.url),
  title: CLOSED_TITLE,
  description: CLOSED_DESCRIPTION,
  robots: { index: false, follow: false },
  openGraph: { type: 'website', siteName: BRAND.name, title: CLOSED_TITLE, description: CLOSED_DESCRIPTION },
  twitter: { card: 'summary_large_image', title: CLOSED_TITLE, description: CLOSED_DESCRIPTION },
} : {
  metadataBase: new URL(process.env.NEXTAUTH_URL ?? BRAND.url),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: BRAND.name,
    locale: 'en_US',
    alternateLocale: ['es_US'],
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
  },
  twitter: { card: 'summary_large_image', title: SHARE_TITLE, description: SHARE_DESCRIPTION },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover', // safe-area insets for the sticky mobile CTA
}

export default function DaybreakLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`daybreak font-db-sans ${serif.variable} ${sans.variable} ${mono.variable} ${marker.variable}`}>
      <LangProvider>
        <ClosureBanner />
        <PaletteExperiment />
        {children}
        <SiteFooter />
      </LangProvider>
    </div>
  )
}
