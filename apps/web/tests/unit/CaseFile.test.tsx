import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CaseFilePage from '@/app/ops/cases/[caseId]/page'

/** Support's case file: uploads (with download), the analysis as the family
 *  reads it (Part A first, Part B folded), and the released report PDF. */

vi.mock('next/navigation', () => ({ useParams: () => ({ caseId: 'c_1' }), usePathname: () => '/ops/cases/c_1' }))
const session = vi.hoisted(() => ({ role: 'SUPPORT' }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { role: session.role } }, status: 'authenticated' }) }))

const FILE = {
  case: { id: 'c_1', title: 'Case review', label: 'Travis County · 2020', ref: 'ABC001', status: 'READY', lane: 'TRIAL', subsequentWrit: false, ocrHalt: false, delayOurs: true, expectedReadyAt: '2026-09-10T00:00:00Z', createdAt: '2026-08-27T19:52:00Z', customerEmail: 'j@x.com', customerName: 'J. Whitfield', subjectName: 'Juan Pérez', variant: 'family', matterVehicle: null },
  meter: { billable: 412, duplicatesIgnored: 18 },
  documents: [
    { id: 'd_1', filename: 'RR_Vol1_VoirDire.pdf', receivedAt: '2026-08-27T19:52:00Z', pages: 142, billablePages: 142, ocrProvider: 'pdf-text', minOcrConfidence: 1, recognized: true, classificationConfirmed: true, quarantined: false, downloadable: true },
    { id: 'd_2', filename: 'invoice_copy.pdf', receivedAt: '2026-08-28T08:11:00Z', pages: 0, billablePages: 0, ocrProvider: null, minOcrConfidence: null, recognized: false, classificationConfirmed: false, quarantined: true, downloadable: false },
  ],
  runs: [{
    id: 'r_1', runNo: 1, startedAt: '2026-08-30T11:27:00Z', completedAt: '2026-08-30T13:00:00Z', screensDone: ['brady', 'iac'],
    findings: [{ id: 'f_1', category: 'brady', severity: 'dispositive', confidence: 0.82, adjudication: 'agree', provenance: 'ai', partAText: 'A lab report the defense never received.', partBText: 'Brady/Bagley materiality analysis.', citations: [{ volume: 'RR2', page: 116, line: null, excerpt: 'withheld pending the DPS supplemental report' }] }],
  }],
  reports: [{ id: 'rep_1', versionNo: 1, templateVersion: 'AB-v1', renderedAt: '2026-09-05T10:00:00Z', approvedByEmail: 'marcus@snotnoselegal.com', findingsCount: 1 }],
  shareLinks: [],
  notes: [{ id: 'n_1', channel: 'phone', body: 'Family asked for an update.', authorEmail: 'dana@snotnoselegal.com', createdAt: '2026-09-06T14:02:00Z' }],
  requests: { open: [{ id: 'q_0', type: 'CASE_DELETE', reason: 'customer_request', note: 'Family asked us to remove everything.', amountCents: null, requestedByEmail: 'dana@snotnoselegal.com', decision: null, decidedByEmail: null, decisionNote: null, createdAt: '2026-09-07T09:00:00Z', decidedAt: null }], decided: [{ id: 'q_1', type: 'REFUND', reason: 'unreadable_record', note: null, amountCents: null, requestedByEmail: 'dana@snotnoselegal.com', decision: 'DECLINED', decidedByEmail: 'robbie@snotnoselegal.com', decisionNote: 'Ask the clerk first.', createdAt: '2026-09-05T10:00:00Z', decidedAt: '2026-09-05T12:00:00Z' }] },
}
let PIPELINE: Record<string, unknown> = { status: 'READY', running: false, alive: false, analysisJob: 'none', docJobs: 0, undigitized: 0, lastEvent: null }
const calls: string[] = []

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url)
    calls.push(`${init?.method ?? 'GET'} ${u}`)
    const body = u.endsWith('/file') ? FILE
      : u.endsWith('/pipeline') ? PIPELINE
      : u.endsWith('/report/republish') ? { ok: true, fromVersion: 1, toVersion: 2, templateVersion: 'AB-v2', notes: ['x'], emailed: true }
      : u.endsWith('/resume') ? { ok: true, analysisEnqueued: true, redigitized: 0, undigitized: 0, priorJobState: 'failed' }
      : u.endsWith('/eval/ledgers') ? [{ name: 'gary', caseTitle: 'San Jacinto CR13893', mustFind: 5 }]
      : u.includes('/eval?ledger=') ? { ledger: { name: 'gary', caseTitle: 'San Jacinto CR13893', provenance: 'signed' }, run: { id: 'r_1', runNo: 1, completedAt: '2026-08-30T13:00:00Z', model: 'claude-fable-5-1', promptSet: 'v2', promptHash: 'abc123def456', findings: 9 }, card: { mustFindTotal: 5, recall: 0.8, precision: null, found: [{ id: 'a', by: ['x1'] }, { id: 'b', by: ['x2'] }, { id: 'c', by: ['x3'] }, { id: 'd', by: ['x4'] }], missed: [{ id: 'cell-site-unqualified', note: 'Unqualified cell-site testimony' }] }, pass: false }
      : u.endsWith('/reanalyze') ? { ok: true, runNo: 2, priorJobState: 'completed' }
      : u.endsWith('/timeline') ? [{ id: 'e1', type: 'report.rendered', actor: 'marcus', createdAt: '2026-09-05T10:00:00Z' }]
      : u.endsWith('/download') ? { url: 'https://s3.example/signed', filename: 'RR_Vol1_VoirDire.pdf' }
      : u.endsWith('/contact') ? { id: 'n_2' }
      : u.endsWith('/requests') ? { id: 'q_2' }
      : u.endsWith('/decide') ? { ok: true, decision: 'APPROVED' }
      : { ok: true }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})

describe('case file', () => {
  it('shows uploads with page counts, the quarantined file without a download, and the family-facing analysis', async () => {
    render(<CaseFilePage />)
    expect(await screen.findByTestId('case-title')).toHaveTextContent('Travis County · 2020')
    expect(screen.getByTestId('case-ref')).toHaveTextContent('ABC001')
    expect(screen.getByTestId('case-subject')).toHaveTextContent('Record of Juan Pérez')
    expect(screen.getByTestId('case-meta')).toHaveTextContent('Account: J. Whitfield · j@x.com')
    const files = screen.getByTestId('files')
    expect(files).toHaveTextContent(/412 billable pages/)
    expect(files).toHaveTextContent(/RR_Vol1_VoirDire\.pdf/)
    expect(files).toHaveTextContent(/QUARANTINED/)
    expect(files).toHaveTextContent(/not downloadable/)
    expect(screen.queryByTestId('download-d_2')).toBeNull()

    const analysis = screen.getByTestId('analysis')
    expect(analysis).toHaveTextContent(/evidence the State may not have turned over/) // screen in plain language
    expect(screen.getByTestId('part-a')).toHaveTextContent('A lab report the defense never received.')
    expect(analysis).toHaveTextContent(/STRONG SIGNAL/)
    expect(analysis).toHaveTextContent(/RR2 p\. 116/)
    expect(analysis).toHaveTextContent(/For the lawyer \(Part B\)/)

    const deliverables = screen.getByTestId('deliverables')
    expect(deliverables).toHaveTextContent(/Report v1 — current/)
    expect(deliverables).toHaveTextContent(/approved by marcus@snotnoselegal.com/)
    expect(screen.getByTestId('report-pdf-1')).toHaveAttribute('href', 'http://localhost:3001/ops/cases/c_1/report/pdf?version=1')
    expect(screen.getByTestId('timeline')).toHaveTextContent(/report rendered/)
  })

  it('download asks the staff route for a signed link; Support sees no Refund door', async () => {
    render(<CaseFilePage />)
    fireEvent.click(await screen.findByTestId('download-d_1'))
    await waitFor(() => expect(calls).toContain('GET http://localhost:3001/ops/cases/c_1/documents/d_1/download'))
    expect(screen.queryByRole('link', { name: /Refund/ })).toBeNull()
  })

  it('contact log: shows past notes with the decision history, and posts a new note', async () => {
    render(<CaseFilePage />)
    const log = await screen.findByTestId('contact-log')
    expect(log).toHaveTextContent(/Family asked for an update\./)
    expect(log).toHaveTextContent(/PHONE/)
    expect(screen.getByTestId('requests')).toHaveTextContent(/WAITING ON AN ADMIN.*Case deletion/)
    expect(screen.getByTestId('requests')).toHaveTextContent(/DECLINED.*Refund.*Ask the clerk first\./)
    expect(screen.queryByTestId('approve-q_0')).toBeNull() // Support never decides
    fireEvent.change(screen.getByLabelText('Contact channel'), { target: { value: 'email' } })
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Sent the clerk instructions.' } })
    fireEvent.click(screen.getByTestId('add-note'))
    await waitFor(() => expect(calls).toContain('POST http://localhost:3001/ops/cases/c_1/contact'))
    expect(await screen.findByTestId('notice')).toHaveTextContent(/Note added/)
  })

  it('Support asks an admin: the request form posts type, reason, and note', async () => {
    render(<CaseFilePage />)
    fireEvent.click(await screen.findByTestId('request-refund'))
    const form = screen.getByTestId('request-form')
    expect(form).toHaveTextContent(/Refunds need an Admin/)
    expect(screen.getByTestId('request-send')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Request reason'), { target: { value: 'unreadable_record' } })
    fireEvent.change(screen.getByLabelText('Request note'), { target: { value: '3 of 9 scans unusable' } })
    fireEvent.click(screen.getByTestId('request-send'))
    await waitFor(() => expect(calls).toContain('POST http://localhost:3001/ops/cases/c_1/requests'))
    expect(await screen.findByTestId('notice')).toHaveTextContent(/Refund request sent/)
  })

  it('an Admin on the same page gets the Refund door', async () => {
    session.role = 'ADMIN'
    render(<CaseFilePage />)
    await screen.findByTestId('case-title')
    expect(screen.getByRole('link', { name: /Refund/ })).toHaveAttribute('href', '/ops/money?case=c_1')
    expect(screen.queryByTestId('request-refund')).toBeNull()
    // …and decides the pending support request right on the case file.
    const reqs = screen.getByTestId('requests')
    expect(reqs).toHaveTextContent(/NEEDS YOUR DECISION.*Case deletion/)
    vi.stubGlobal('confirm', vi.fn(() => true))
    fireEvent.click(screen.getByTestId('approve-q_0'))
    await waitFor(() => expect(calls).toContain('POST http://localhost:3001/ops/requests/q_0/decide'))
    session.role = 'SUPPORT'
  })
})


describe('case file — live pipeline card (2026-09-09)', () => {
  it('running + alive: green card with the job state and last activity; no card when not running', async () => {
    PIPELINE = { status: 'ANALYZING', running: true, alive: true, analysisJob: 'active', docJobs: 0, undigitized: 0, lastEvent: { type: 'screen.completed', at: new Date(Date.now() - 4 * 60_000).toISOString() } }
    const runningFile = { ...FILE, case: { ...FILE.case, status: 'ANALYZING' } }
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url)
      const body = u.endsWith('/file') ? runningFile : u.endsWith('/pipeline') ? PIPELINE : u.endsWith('/timeline') ? [] : { ok: true }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    render(<CaseFilePage />)
    const card = await screen.findByTestId('pipeline-card')
    await waitFor(() => expect(card).toHaveAttribute('data-alive', 'true'))
    expect(card).toHaveTextContent(/Running/)
    expect(card).toHaveTextContent(/analysis job active/)
    expect(screen.getByTestId('pipeline-last')).toHaveTextContent(/Last activity 4 minutes ago: finished one of the checks/)
  })

  it('running but dead: red "Stuck — no live job", and Resume reports its result inside the card', async () => {
    PIPELINE = { status: 'ANALYZING', running: true, alive: false, analysisJob: 'failed', docJobs: 0, undigitized: 0, failedReason: 'Error: No digitized text to analyze', attemptsMade: 2, lastEvent: { type: 'stage.entered', at: new Date(Date.now() - 12 * 3600_000).toISOString() } }
    const runningFile = { ...FILE, case: { ...FILE.case, status: 'ANALYZING' } }
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url); calls.push(`${init?.method ?? 'GET'} ${u}`)
      const body = u.endsWith('/file') ? runningFile : u.endsWith('/pipeline') ? PIPELINE : u.endsWith('/timeline') ? []
        : u.endsWith('/resume') ? { ok: true, analysisEnqueued: true, redigitized: 0, undigitized: 0, priorJobState: 'failed' } : { ok: true }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    render(<CaseFilePage />)
    const card = await screen.findByTestId('pipeline-card')
    await waitFor(() => expect(card).toHaveAttribute('data-alive', 'false'))
    expect(card).toHaveTextContent(/Stuck — no live job/)
    expect(screen.getByTestId('pipeline-last')).toHaveTextContent(/12 hours ago/)
    expect(screen.getByTestId('pipeline-failed-reason')).toHaveTextContent(/after 2 attempt\(s\): Error: No digitized text to analyze/)
    fireEvent.click(screen.getByTestId('resume-pipeline'))
    const result = await screen.findByTestId('resume-result')
    await waitFor(() => expect(result).toHaveTextContent(/analysis re-queued \(previous job: failed\)/))
    expect(card).toContainElement(result)
    expect(calls.some((c) => c === 'POST http://localhost:3001/ops/cases/c_1/resume')).toBe(true)
  })

  it('a delivered case shows no pipeline card', async () => {
    render(<CaseFilePage />)
    await screen.findByTestId('case-title')
    expect(screen.queryByTestId('pipeline-card')).toBeNull()
  })

  it('ADMIN can republish the report on the current template; the result names the version and the email (PO, 2026-09-12)', async () => {
    session.role = 'ADMIN'
    vi.stubGlobal('confirm', vi.fn(() => true))
    render(<CaseFilePage />)
    fireEvent.click(await screen.findByTestId('republish-report'))
    await waitFor(() => expect(calls).toContain('POST http://localhost:3001/ops/cases/c_1/report/republish'))
    expect(await screen.findByTestId('republish-result')).toHaveTextContent('Released v2 (template AB-v2) from v1. The family was emailed what changed.')
    session.role = 'SUPPORT'
  })

  it('SUPPORT does not see the republish control', async () => {
    session.role = 'SUPPORT'
    render(<CaseFilePage />)
    await screen.findByTestId('case-title')
    expect(screen.queryByTestId('republish-report')).toBeNull()
  })
})

describe('eval gate from the console (2026-09-27)', () => {
  it('ADMIN scores the latest run against a ledger and can re-run a finished case; SUPPORT sees neither', async () => {
    session.role = 'SUPPORT'
    render(<CaseFilePage />)
    await screen.findByTestId('case-title')
    expect(screen.queryByTestId('eval-card')).toBeNull()

    session.role = 'ADMIN'
    render(<CaseFilePage />)
    const card = await screen.findByTestId('eval-card')
    await waitFor(() => expect(screen.getByTestId('eval-ledger')).toHaveTextContent(/gary — San Jacinto CR13893 \(5 canaries\)/))
    fireEvent.click(screen.getByTestId('eval-score'))
    const result = await screen.findByTestId('eval-result')
    expect(result).toHaveAttribute('data-pass', 'false')
    expect(result).toHaveTextContent('EVAL RED · recall 80% (4/5)')
    expect(result).toHaveTextContent(/Run 1 · claude-fable-5-1 · prompt set v2 \(abc123de\) · 9 findings/)
    expect(result).toHaveTextContent('MISSED cell-site-unqualified — Unqualified cell-site testimony')
    expect(calls.some((c) => c === 'GET http://localhost:3001/ops/cases/c_1/eval?ledger=gary')).toBe(true)

    // READY case, not running → the re-run button; confirm, then the queued run number.
    vi.stubGlobal('confirm', vi.fn(() => true))
    fireEvent.click(screen.getByTestId('eval-reanalyze'))
    await waitFor(() => expect(screen.getByTestId('eval-notice')).toHaveTextContent(/Run 2 queued/))
    expect(calls.some((c) => c === 'POST http://localhost:3001/ops/cases/c_1/reanalyze')).toBe(true)
    expect(card).toContainElement(screen.getByTestId('eval-notice'))
  })
})

describe('case file header — who the record is about (2026-11-01)', () => {
  it('reads "Record of — (not given yet)" muted when the family has not named the person; the account line stays', async () => {
    const unnamed = { ...FILE, case: { ...FILE.case, subjectName: null } }
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => ({ ok: true, status: 200, json: async () => (String(url).endsWith('/file') ? unnamed : String(url).endsWith('/pipeline') ? PIPELINE : String(url).endsWith('/timeline') ? [] : { ok: true }) }) as Response))
    render(<CaseFilePage />)
    const subject = await screen.findByTestId('case-subject')
    expect(subject).toHaveTextContent('Record of — (not given yet)')
    expect(subject.className).toMatch(/8B949E/)
    expect(screen.getByTestId('case-meta')).toHaveTextContent('Account: J. Whitfield · j@x.com')
  })

  it('a counsel matter reads its client by initials only — never the placeholder, never a name', async () => {
    const counsel = { ...FILE, case: { ...FILE.case, subjectName: null, variant: 'counsel', matterVehicle: '11.07' }, matter: { clientInitials: 'gw' } }
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => ({ ok: true, status: 200, json: async () => (String(url).endsWith('/file') ? counsel : String(url).endsWith('/pipeline') ? PIPELINE : String(url).endsWith('/timeline') ? [] : { ok: true }) }) as Response))
    render(<CaseFilePage />)
    const subject = await screen.findByTestId('case-subject')
    expect(subject).toHaveTextContent('Client: GW (initials only)')
    expect(subject).not.toHaveTextContent(/not given/)
  })
})

/** heard_about_us_test_plan.md U11 — story C2: where the family heard about us, read-only. */
describe('case file header — how they heard about us', () => {
  const withFile = (file: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => ({ ok: true, status: 200, json: async () => (String(url).endsWith('/file') ? file : String(url).endsWith('/pipeline') ? PIPELINE : String(url).endsWith('/timeline') ? [] : { ok: true }) }) as Response))

  it('names the answer on a family case', async () => {
    withFile({ ...FILE, case: { ...FILE.case, heardFrom: 'facebook_group' } })
    render(<CaseFilePage />)
    expect(await screen.findByTestId('case-heard')).toHaveTextContent('heard: A Facebook group')
  })

  it('says "not answered" when there is none, and is absent on a counsel matter', async () => {
    withFile({ ...FILE, case: { ...FILE.case, heardFrom: null } })
    const { unmount } = render(<CaseFilePage />)
    expect(await screen.findByTestId('case-heard')).toHaveTextContent('heard: not answered')
    unmount()
    withFile({ ...FILE, case: { ...FILE.case, variant: 'counsel', matterVehicle: '11.07' }, matter: { clientInitials: 'gw' } })
    render(<CaseFilePage />)
    await screen.findByTestId('case-subject')
    expect(screen.queryByTestId('case-heard')).toBeNull()
  })
})
