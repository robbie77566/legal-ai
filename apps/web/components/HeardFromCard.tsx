'use client'

import { useEffect, useRef, useState } from 'react'
import { HEARD_FROM_CODES, type HeardFrom } from '@hg/case-lifecycle'
import { apiFetch } from '@/lib/api'
import { captureAb } from '@/lib/ab'
import { useContent } from '@/lib/i18n'
import { HEARD_FROM_CONTENT, rememberHeard } from '@/lib/content/heard-from'

/**
 * "How did you hear about us?" on the free check's result screen
 * (docs/design/heard_about_us_ux.md §3, stories A1–A3). Quiet, below the
 * next steps, one tap or Skip. A failed save still says thank you — the
 * family never sees an error for something optional.
 */
export default function HeardFromCard({ token, outcome, onSkip }: { token: string; outcome: string; onSkip?: () => void }) {
  const copy = useContent(HEARD_FROM_CONTENT)
  const [state, setState] = useState<'asking' | 'saving' | 'done' | 'gone'>('asking')
  const thanksRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (state === 'done') thanksRef.current?.focus()
  }, [state])

  if (state === 'gone') return null

  const answer = (code: HeardFrom) => {
    if (state !== 'asking') return
    setState('saving')
    rememberHeard('answered')
    captureAb('snl.check.source_answered', { heardFrom: code, outcome })
    void apiFetch(`/eligibility/draft/${encodeURIComponent(token)}/source`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heardFrom: code }),
    })
      .catch(() => {})
      .finally(() => setState('done'))
  }

  const skip = () => {
    rememberHeard('skipped')
    captureAb('snl.check.source_skipped', { outcome })
    setState('gone')
    onSkip?.()
  }

  return (
    <section
      aria-labelledby="heard-title"
      data-testid="heard-card"
      className="mt-6 rounded-xl border border-db-line bg-db-surface p-4 motion-safe:animate-[dbFadeIn_150ms_ease-out]"
    >
      <div aria-live="polite">
        {state === 'done' ? (
          <p ref={thanksRef} tabIndex={-1} className="text-sm font-semibold outline-none" data-testid="heard-thanks">
            {copy.thanks}
          </p>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <h2 id="heard-title" className="text-[15px] font-semibold leading-snug">
                {copy.title}
              </h2>
              <button type="button" onClick={skip} className="shrink-0 text-[13px] text-db-muted underline" data-testid="heard-skip">
                {copy.skip}
              </button>
            </div>
            <p className="mt-1 text-[13px] text-db-muted">{copy.helper}</p>
            {/* Two columns at every width (UX §3, R1): nine choices in five rows on a 360px phone, "Somewhere else" spans the last. */}
            <div role="group" aria-labelledby="heard-title" className="mt-3 grid grid-cols-2 gap-2">
              {HEARD_FROM_CODES.map((code) => (
                <button
                  key={code}
                  type="button"
                  disabled={state === 'saving'}
                  onClick={() => answer(code)}
                  data-testid={`heard-${code}`}
                  className={`min-h-[44px] rounded-xl border border-db-line px-3 py-2 text-left text-sm leading-snug hover:border-db-accent focus:border-db-accent focus:outline-none focus:ring-2 focus:ring-db-accent disabled:opacity-60 ${code === 'other' ? 'col-span-2' : ''}`}
                >
                  {copy.labels[code]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <style>{`@keyframes dbFadeIn { from { opacity: 0 } to { opacity: 1 } }`}</style>
    </section>
  )
}
