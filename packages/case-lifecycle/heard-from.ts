/**
 * "How did you hear about us?" (docs/specifications/heard_about_us_engineering.md).
 *
 * The stored codes are permanent: a choice may be ADDED, never renamed or
 * merged, so past answers keep their meaning (analytics plan §2,
 * additive-only). Labels can be reworded freely. Marketing data only —
 * nothing in eligibility, case setup, the report or any email reads it
 * (guarded by a unit test).
 */
export const HEARD_FROM_CODES = [
  'facebook',
  'facebook_group',
  'search',
  'family_friend',
  'inside',
  'organisation',
  'lawyer',
  'news',
  'other',
] as const

export type HeardFrom = (typeof HEARD_FROM_CODES)[number]

/** Short pill labels (UX §4), shown in this order with "Somewhere else" last. */
export const HEARD_FROM_LABELS: { en: Record<HeardFrom, string>; es: Record<HeardFrom, string> } = {
  en: {
    facebook: 'Facebook post or ad',
    facebook_group: 'A Facebook group',
    search: 'Google or other search',
    family_friend: 'Friend or family',
    inside: 'Someone in prison or jail',
    organisation: 'Support or family group',
    lawyer: 'Lawyer or legal aid',
    news: 'News, radio or podcast',
    other: 'Somewhere else',
  },
  es: {
    facebook: 'Publicación o anuncio de Facebook',
    facebook_group: 'Un grupo de Facebook',
    search: 'Google u otro buscador',
    family_friend: 'Amigo o familiar',
    inside: 'Alguien en prisión o cárcel',
    organisation: 'Grupo de apoyo o de familias',
    lawyer: 'Abogado o asistencia legal',
    news: 'Noticias, radio o podcast',
    other: 'En otro lugar',
  },
}

export function isHeardFrom(v: unknown): v is HeardFrom {
  return typeof v === 'string' && (HEARD_FROM_CODES as readonly string[]).includes(v)
}

/** The America/Chicago civil date of an instant, as 'YYYY-MM-DD'. */
export function centralDay(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}
