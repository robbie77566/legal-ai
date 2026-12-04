/**
 * Funnel analytics (color_research_landing.md §5-6). The palette A/B that
 * lived here is retired — see getPaletteVariant.
 *
 * Capture: PostHog /capture with the public project key; silent no-op
 * without NEXT_PUBLIC_POSTHOG_KEY. distinct_id is the anonymous variant
 * seed — no PII, ever (NFR-3).
 */

export type PaletteVariant = 'amber' | 'harbor'

const SEED_KEY = 'snl_anon_id'

/**
 * The palette experiment is RETIRED (PO decision 2026-09-02): harbor is the
 * theme. Kept as a function so analytics properties and the PDF theming
 * call sites stay stable — it simply always answers 'harbor'.
 */
export function getPaletteVariant(): PaletteVariant {
  return 'harbor'
}

function anonId(): string {
  try {
    let id = window.localStorage.getItem(SEED_KEY)
    if (!id) {
      id = `anon_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
      window.localStorage.setItem(SEED_KEY, id)
    }
    return id
  } catch {
    return 'anon_unknown'
  }
}

const UTM_KEY = 'snl_utm'
const UTM_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const

/**
 * Where this visit came from (2026-11-22, Facebook posts): the utm_* tags
 * on the landing URL, kept for the session so the click on a later page
 * still carries them. First-party only, no pixel; values are cut to 60
 * characters and never hold personal data (we write the links).
 */
export function visitSource(): Record<string, string> {
  try {
    const params = new URLSearchParams(window.location.search)
    const fresh: Record<string, string> = {}
    for (const f of UTM_FIELDS) {
      const v = params.get(f)
      if (v) fresh[f] = v.slice(0, 60)
    }
    if (Object.keys(fresh).length) {
      window.sessionStorage.setItem(UTM_KEY, JSON.stringify(fresh))
      return fresh
    }
    const kept = window.sessionStorage.getItem(UTM_KEY)
    return kept ? (JSON.parse(kept) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

/** Global Privacy Control (analytics plan §2): a browser that sends it gets no analytics at all. */
function gpcOn(): boolean {
  try {
    return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
  } catch {
    return false
  }
}

export function captureAb(event: string, properties: Record<string, string | number | boolean> = {}): void {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!key || gpcOn()) return
  let context: Record<string, string> = {}
  try {
    context = { path: window.location.pathname, ...visitSource() }
  } catch {
    /* no window: nothing to add */
  }
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com'
  try {
    void fetch(`${host}/capture/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: key,
        event,
        distinct_id: anonId(),
        properties: { ...context, ...properties, source: 'web' },
        timestamp: new Date().toISOString(),
      }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* analytics never breaks the page */
  }
}
