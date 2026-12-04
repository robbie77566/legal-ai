'use client'

/**
 * Sources (story C1, docs/design/heard_about_us_ux.md §7): where families
 * say they heard about us, beside the link they clicked. ADMIN only (the
 * api refuses Support). Counts only — no names, emails or case links.
 */
import { useCallback, useEffect, useState } from 'react'
import { HEARD_FROM_LABELS, centralDay, isHeardFrom } from '@hg/case-lifecycle'
import { apiFetch } from '@/lib/api'

interface Row { source: string; checks: number; fits: number; paid: number }
interface Report {
  from: string; to: string
  totals: { checks: number; answered: number; fits: number; paid: number }
  rows: Row[]
  versusTag: Array<{ heardFrom: string; utmSource: string; checks: number }>
}

const TOO_FEW = 5
const label = (s: string) => (isHeardFrom(s) ? HEARD_FROM_LABELS.en[s] : 'Not answered')
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '—')

function daysBack(days: number): { from: string; to: string } {
  const to = centralDay(new Date())
  const d = new Date(`${to}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - (days - 1))
  return { from: d.toISOString().slice(0, 10), to }
}

export default function OpsSources() {
  const [range, setRange] = useState(() => daysBack(30))
  const [data, setData] = useState<Report | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async (r: { from: string; to: string }) => {
    setError('')
    const res = await apiFetch(`/ops/sources?from=${r.from}&to=${r.to}`)
    const body = await res.json().catch(() => ({}))
    if (res.ok) setData(body as Report)
    else { setData(null); setError((body as { error?: string }).error ?? 'Could not load the report') }
  }, [])
  useEffect(() => { void load(range) }, [load, range])

  const utmCols = data ? [...new Set(data.versusTag.map((v) => v.utmSource))] : []
  const saidRows = data ? [...new Set(data.versusTag.map((v) => v.heardFrom))] : []
  const cell = (h: string, u: string) => data?.versusTag.find((v) => v.heardFrom === h && v.utmSource === u)?.checks ?? 0

  return (
    <div data-testid="ops-sources">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-lg font-bold text-[#D4AF37]">Sources</h1>
          <p className="mt-1 max-w-2xl text-sm text-[#8B949E]">
            Where families say they heard about us. Answers are what people remember: read them as direction, not exact counts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setRange(daysBack(d))} className="rounded border border-[#30363D] px-2 py-1 hover:text-[#D4AF37]" data-testid={`sources-${d}`}>
              {d} days
            </button>
          ))}
          <label className="flex items-center gap-1">from
            <input type="date" value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} className="rounded border border-[#30363D] bg-[#0B0E14] p-1" aria-label="From" />
          </label>
          <label className="flex items-center gap-1">to
            <input type="date" value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} className="rounded border border-[#30363D] bg-[#0B0E14] p-1" aria-label="To" />
          </label>
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-[#F85149]" role="alert">{error}</p>}

      {data && (
        <>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 rounded border border-[#30363D] bg-[#0D1117] p-3 text-sm" data-testid="sources-totals">
            <span>Finished checks <strong>{data.totals.checks}</strong></span>
            <span>Answered <strong>{data.totals.answered}</strong> ({pct(data.totals.answered, data.totals.checks)})</span>
            <span>Fits <strong>{data.totals.fits}</strong></span>
            <span>Paid reviews <strong>{data.totals.paid}</strong></span>
          </div>

          {data.rows.length === 0 ? (
            <p className="mt-4 rounded border border-[#30363D] bg-[#0D1117] p-4 text-sm text-[#8B949E]">No finished checks in these dates.</p>
          ) : (
            <table className="mt-4 w-full border-collapse text-sm" data-testid="sources-table">
              <thead>
                <tr className="border-b border-[#30363D] text-left text-xs uppercase tracking-wider text-[#8B949E]">
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3 text-right">Checks</th>
                  <th className="py-2 pr-3 text-right">Fits</th>
                  <th className="py-2 pr-3 text-right">Paid</th>
                  <th className="py-2 text-right">Paid / checks</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => {
                  const few = r.checks < TOO_FEW
                  return (
                    <tr key={r.source} className={`border-b border-[#161B22] ${few ? 'opacity-50' : ''}`} data-testid={`sources-row-${r.source}`}>
                      <td className="py-2 pr-3">
                        {label(r.source)}
                        {few && <span className="ml-2 text-xs text-[#8B949E]">too few to compare</span>}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">{r.checks}</td>
                      <td className="py-2 pr-3 text-right font-mono">{r.fits}</td>
                      <td className="py-2 pr-3 text-right font-mono">{r.paid}</td>
                      <td className="py-2 text-right font-mono">{pct(r.paid, r.checks)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}

          <h2 className="mt-6 font-serif text-base font-bold text-[#D4AF37]">What they said vs. the link they clicked</h2>
          <p className="mt-1 text-xs text-[#8B949E]">Checks with both an answer and a link tag. Disagreement is normal: a family may see a post, then search for us later.</p>
          {data.versusTag.length === 0 ? (
            <p className="mt-2 text-sm text-[#8B949E]" data-testid="sources-versus-empty">No checks in these dates had both.</p>
          ) : (
            <table className="mt-2 border-collapse text-sm" data-testid="sources-versus">
              <thead>
                <tr className="border-b border-[#30363D] text-left text-xs text-[#8B949E]">
                  <th className="py-2 pr-4">Said \ link tag</th>
                  {utmCols.map((u) => <th key={u} className="py-2 pr-4 text-right font-mono">{u}</th>)}
                </tr>
              </thead>
              <tbody>
                {saidRows.map((h) => (
                  <tr key={h} className="border-b border-[#161B22]">
                    <td className="py-2 pr-4">{label(h)}</td>
                    {utmCols.map((u) => <td key={u} className="py-2 pr-4 text-right font-mono">{cell(h, u) || ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-6 text-xs text-[#8B949E]">
            Dates are Central time. &ldquo;Paid&rdquo; counts reviews bought in these dates, so paid / checks compares the same period, not the same families.
          </p>
        </>
      )}
    </div>
  )
}
