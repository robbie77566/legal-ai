import { HEARD_FROM_LABELS } from '@hg/case-lifecycle'

/**
 * "How did you hear about us?" card and account-step field
 * (docs/design/heard_about_us_ux.md §4). Optional, one tap, no pressure:
 * the helper states a true reason and promises nothing.
 */
export const HEARD_FROM_CONTENT = {
  en: {
    title: 'One quick question: how did you hear about us?',
    helper: 'Optional. It tells us where to reach more families.',
    skip: 'Skip',
    thanks: 'Thank you.',
    field: 'How did you hear about us? (optional)',
    placeholder: 'Choose one (optional)',
    labels: HEARD_FROM_LABELS.en,
  },
  es: {
    title: 'Una pregunta rápida: ¿cómo supo de nosotros?',
    helper: 'Opcional. Nos ayuda a saber dónde llegar a más familias.',
    skip: 'Omitir',
    thanks: 'Gracias.',
    field: '¿Cómo supo de nosotros? (opcional)',
    placeholder: 'Elija una (opcional)',
    labels: HEARD_FROM_LABELS.es,
  },
}

/** This browser's state for the question (UX §3 "Memory"). */
export const HEARD_KEY = 'snl_heard'

export function heardState(): 'answered' | 'skipped' | null {
  try {
    const v = window.localStorage.getItem(HEARD_KEY)
    return v === 'answered' || v === 'skipped' ? v : null
  } catch {
    return null
  }
}

export function rememberHeard(v: 'answered' | 'skipped'): void {
  try {
    window.localStorage.setItem(HEARD_KEY, v)
  } catch {
    /* private mode: the card may show again, which is fine */
  }
}
