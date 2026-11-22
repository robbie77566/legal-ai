import type { Metadata } from 'next'

const SHARE_TITLE = 'See what’s really in a Texas court record, usually within two hours'
const SHARE_DESCRIPTION =
  'Every page read, every finding quoted word for word with page and line. $299, one price. Free 2-minute check. Not a law firm, not legal advice.'

/** The page Facebook posts link to (utm-tagged); same neutral share copy as the site (layout.tsx). */
export const metadata: Metadata = {
  title: 'Texas Court Record Review, $299, Usually Ready in 2 Hours | Snot Nose Legal',
  description:
    'We read every page of your loved one’s Texas court record and show what’s in it, word for word, usually within 2 hours. $299, one price. Start with a free two-minute check. Not a law firm.',
  openGraph: { type: 'website', siteName: 'Snot Nose Legal', locale: 'en_US', url: '/review', title: SHARE_TITLE, description: SHARE_DESCRIPTION },
  twitter: { card: 'summary_large_image', title: SHARE_TITLE, description: SHARE_DESCRIPTION },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
