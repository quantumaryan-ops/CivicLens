// @vitest-environment jsdom
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import meta from '../test/fixtures/meta.json'
import publicReports from '../test/fixtures/publicReports.json'
import publicStats from '../test/fixtures/publicStats.json'
import draftWithDuplicate from '../test/fixtures/draftWithDuplicate.json'
import draftNoAi from '../test/fixtures/draftNoAi.json'
import confirmCreated from '../test/fixtures/confirmCreated.json'
import reportOfficer from '../test/fixtures/reportOfficer.json'
import reportCitizen from '../test/fixtures/reportCitizen.json'
import queue from '../test/fixtures/queue.json'
import officers from '../test/fixtures/officers.json'
import analytics from '../test/fixtures/analytics.json'
import brief from '../test/fixtures/brief.json'

const h = vi.hoisted(() => ({
  auth: { current: null },
  meta: { current: null },
  api: {
    meta: vi.fn(), publicStats: vi.fn(), publicReports: vi.fn(), report: vi.fn(), support: vi.fn(), unsupport: vi.fn(),
    createDraft: vi.fn(), confirm: vi.fn(), mine: vi.fn(),
    officer: { queue: vi.fn(), officers: vi.fn(), action: vi.fn(), analytics: vi.fn(), brief: vi.fn(), latestBrief: vi.fn() },
  },
}))

vi.mock('../lib/api.js', async (orig) => ({ ...(await orig()), api: h.api, fetchImageBlobUrl: vi.fn().mockRejectedValue(new Error('no image')) }))
vi.mock('../lib/auth.jsx', () => ({ useAuth: () => h.auth.current, RequireRole: ({ children }) => children, AuthProvider: ({ children }) => children }))
vi.mock('../lib/meta.jsx', () => ({ useMeta: () => ({ meta: h.meta.current }), MetaProvider: ({ children }) => children }))
vi.mock('../components/Map.jsx', () => ({
  ReportMap: ({ reports }) => <ul data-testid="map">{reports.map((r) => <li key={r.public_id}>{r.public_id}</li>)}</ul>,
  PinPicker: ({ onChange }) => <button type="button" onClick={() => onChange([19.076, 72.8777])}>drop pin</button>,
  HotspotMap: ({ hotspots }) => <div data-testid="hotspot-map">{hotspots.length} hotspots</div>,
  SeverityLegend: () => <div data-testid="legend" />,
}))
// Recharts needs real layout; the charts are verified by the production build, the figures/panels here.
vi.mock('recharts', () => {
  const Box = ({ children }) => <div>{children}</div>
  const Nil = () => null
  return { ResponsiveContainer: Box, AreaChart: Box, BarChart: Box, Area: Nil, Bar: Box, Cell: Nil, CartesianGrid: Nil, Legend: Nil, Tooltip: Nil, XAxis: Nil, YAxis: Nil }
})

import { I18nProvider } from '../i18n/index.jsx'
import Layout from '../components/Layout.jsx'
import Home from './Home.jsx'
import ReportPage from './Report.jsx'
import ReportDetail from './ReportDetail.jsx'
import Queue from './officer/Queue.jsx'
import Insights from './officer/Insights.jsx'
import { Login } from './Auth.jsx'
import { ApiError } from '../lib/api.js'

const citizen = { user: { id: 7, role: 'citizen', full_name: 'Demo Citizen' }, isCitizen: true, isOfficer: false, signOut: vi.fn() }
const officer = { user: { id: 3, role: 'officer', full_name: 'Rahul Deshmukh' }, isCitizen: false, isOfficer: true, signOut: vi.fn() }

function renderAt(path, routes) {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>{routes}</Routes>
      </MemoryRouter>
    </I18nProvider>,
  )
}
const clone = (x) => JSON.parse(JSON.stringify(x))

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  h.auth.current = citizen
  h.meta.current = clone(meta)
  h.api.publicReports.mockResolvedValue(clone(publicReports))
  h.api.publicStats.mockResolvedValue(clone(publicStats))
})

describe('Home', () => {
  it('shows live public data and labels it as demo data', async () => {
    renderAt('/', <Route path="/" element={<Home />} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Report a civic problem')
    await screen.findByText(/open reports ·/)
    expect(screen.getByText(/Everything shown here is demo data/)).toBeInTheDocument()
    expect(screen.getByTestId('map').children.length).toBe(publicReports.items.length)
    expect(screen.getByText('Rule-based priority')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Report an issue' })).toHaveAttribute('href', '/report')
  })

  it('surfaces public API failures and retries the failed requests', async () => {
    h.api.publicReports
      .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Reports unavailable'))
      .mockResolvedValueOnce(clone(publicReports))
    h.api.publicStats
      .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Statistics unavailable'))
      .mockResolvedValueOnce(clone(publicStats))
    renderAt('/', <Route path="/" element={<Home />} />)

    expect(await screen.findByText('Reports unavailable')).toBeInTheDocument()
    expect(await screen.findByText('Statistics unavailable')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Try again' })[0])

    await screen.findByText(/open reports ·/)
    expect(screen.getByTestId('map').children.length).toBe(publicReports.items.length)
  })
})

describe('Layout', () => {
  it('shows the mock-mode banner and switches the whole UI to Hindi and Marathi', async () => {
    h.meta.current.ai.mode = 'mock'
    renderAt('/', <Route element={<Layout />}><Route index element={<p>content</p>} /></Route>)
    expect(await screen.findByRole('link', { name: 'Report an issue' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('MOCK AI MODE')
    await userEvent.click(screen.getByRole('button', { name: 'हिं' }))
    expect(screen.getByRole('status')).toHaveTextContent('मॉक AI मोड')
    expect(screen.getByRole('link', { name: 'समस्या दर्ज करें' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('hi')
    await userEvent.click(screen.getByRole('button', { name: 'मरा' }))
    expect(screen.getByRole('link', { name: 'समस्या नोंदवा' })).toBeInTheDocument()
    expect(localStorage.getItem('civiclens.lang')).toBe('mr')
  })

  describe('Login flow', () => {
    it('submits once, reports failures, and navigates after successful sign-in', async () => {
      let finishSignIn
      const signIn = vi.fn(() => new Promise((resolve) => { finishSignIn = resolve }))
      h.auth.current = { ...citizen, signIn }
      renderAt('/login', <>
        <Route path="/login" element={<Login />} />
        <Route path="/report" element={<p>signed-in destination</p>} />
      </>)

      const user = userEvent.setup()
      await user.type(screen.getByLabelText('Email'), 'citizen@example.com')
      await user.type(screen.getByLabelText('Password'), 'Secret123')
      const submit = screen.getByRole('button', { name: 'Sign in' })
      await user.click(submit)
      expect(submit).toBeDisabled()
      await user.click(submit)
      expect(signIn).toHaveBeenCalledTimes(1)
      expect(signIn).toHaveBeenCalledWith('citizen@example.com', 'Secret123')

      finishSignIn({ role: 'citizen' })
      expect(await screen.findByText('signed-in destination')).toBeInTheDocument()
    })

    it('shows the backend authentication error without logging credentials', async () => {
      const signIn = vi.fn().mockRejectedValue(new Error('Email or password is incorrect.'))
      h.auth.current = { ...citizen, signIn }
      const log = vi.spyOn(console, 'error')
      renderAt('/login', <Route path="/login" element={<Login />} />)

      const user = userEvent.setup()
      await user.type(screen.getByLabelText('Email'), 'citizen@example.com')
      await user.type(screen.getByLabelText('Password'), 'WrongPass123')
      await user.click(screen.getByRole('button', { name: 'Sign in' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.')
      expect(log).not.toHaveBeenCalled()
      log.mockRestore()
    })
  })
})

async function fillReport() {
  const user = userEvent.setup()
  const file = new File([new Uint8Array(2000)], 'pothole.jpg', { type: 'image/jpeg' })
  await user.upload(screen.getByLabelText('Choose photo'), file)
  await user.type(screen.getByLabelText(/Describe it/), 'Deep pothole near the market')
  await user.click(screen.getByRole('button', { name: 'drop pin' }))
  return user
}

describe('Report flow', () => {
  const renderReport = () => renderAt('/report', <><Route path="/report" element={<ReportPage />} /><Route path="/reports/:id" element={<p>detail page</p>} /></>)

  it('keeps the AI button disabled until there is input and a location, then sends everything the API needs', async () => {
    h.api.createDraft.mockResolvedValue(clone(draftWithDuplicate))
    renderReport()
    const analyse = screen.getByRole('button', { name: 'Analyse with AI' })
    expect(analyse).toBeDisabled()
    const user = await fillReport()
    expect(analyse).toBeEnabled()
    await user.click(screen.getByRole('checkbox', { name: 'Hospital' }))
    await user.click(analyse)
    const form = h.api.createDraft.mock.calls[0][0]
    expect(form.get('run_ai')).toBe('true')
    expect(form.get('locale')).toBe('en')
    expect(form.get('lat')).toBe('19.076')
    expect(form.get('note')).toBe('Deep pothole near the market')
    expect(form.get('location_tags')).toBe('hospital')
    expect(form.get('image').name).toBe('pothole.jpg')
  })

  it('shows the AI assessment with its provenance and reasoning, and a pre-selected duplicate', async () => {
    h.api.createDraft.mockResolvedValue(clone(draftWithDuplicate))
    renderReport()
    const user = await fillReport()
    await user.click(screen.getByRole('button', { name: 'Analyse with AI' }))
    const panel = (await screen.findByRole('heading', { name: 'AI assessment' })).closest('section')
    expect(within(panel).getByText(/MOCK AI · not real AI/)).toBeInTheDocument()
    expect(within(panel).getByText(/Mock mode: this assessment comes from keyword rules/)).toBeInTheDocument()
    expect(within(panel).getAllByText(/Why:/)).toHaveLength(2) // one reasoning for the category, one for the severity
    expect(screen.getByText('This may already be reported')).toBeInTheDocument()
    expect(screen.getByText('Likely the same issue')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /CL-2026-00001/ })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Add my support instead' })).toBeInTheDocument()
  })

  it('adds support to the existing report instead of filing a duplicate', async () => {
    h.api.createDraft.mockResolvedValue(clone(draftWithDuplicate))
    h.api.confirm.mockResolvedValue({ result: 'supported', report: clone(reportCitizen) })
    renderReport()
    const user = await fillReport()
    await user.click(screen.getByRole('button', { name: 'Analyse with AI' }))
    await user.click(await screen.findByRole('button', { name: 'Add my support instead' }))
    expect(h.api.confirm).toHaveBeenCalledWith({
      draft_id: draftWithDuplicate.id, decision: 'support_existing', existing_public_id: 'CL-2026-00001',
      category: undefined, confirm_not_civic: undefined,
    })
    expect(await screen.findByText('detail page')).toBeInTheDocument()
  })

  it('files a new report when the user says it is different, recording a category override', async () => {
    h.api.createDraft.mockResolvedValue(clone(draftWithDuplicate))
    h.api.confirm.mockResolvedValue({ result: 'created', report: clone(reportCitizen) })
    renderReport()
    const user = await fillReport()
    await user.click(screen.getByRole('button', { name: 'Analyse with AI' }))
    await user.click(await screen.findByRole('radio', { name: /different issue/ }))
    await user.selectOptions(screen.getByLabelText('Category'), 'garbage_overflow')
    await user.click(screen.getByRole('button', { name: 'File report' }))
    expect(h.api.confirm).toHaveBeenCalledWith(expect.objectContaining({ decision: 'create', category: 'garbage_overflow', existing_public_id: undefined }))
    expect(await screen.findByText('detail page')).toBeInTheDocument()
  })

  it('offers a manual path when the AI service is down and requires a category', async () => {
    h.api.createDraft
      .mockRejectedValueOnce(new ApiError(503, 'ai_unavailable', 'The AI service is busy.', { can_continue_without_ai: true }))
      .mockResolvedValueOnce(clone(draftNoAi))
    h.api.confirm.mockResolvedValue({ result: 'created', report: clone(confirmCreated.report) })
    renderReport()
    const user = await fillReport()
    await user.click(screen.getByRole('button', { name: 'Analyse with AI' }))
    expect(await screen.findByText('The AI service is unavailable')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue without AI' }))
    expect(h.api.createDraft.mock.calls[1][0].get('run_ai')).toBe('false')
    expect(await screen.findByText('No AI assessment', { selector: 'p' })).toBeInTheDocument()
    const submit = screen.getByRole('button', { name: 'File report' })
    expect(submit).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Choose a category'), 'garbage_overflow')
    expect(submit).toBeEnabled()
    await user.click(submit)
    expect(h.api.confirm).toHaveBeenCalledWith(expect.objectContaining({ draft_id: draftNoAi.id, decision: 'create', category: 'garbage_overflow' }))
  })

  it('blocks filing a non-civic photo until the citizen confirms', async () => {
    const d = clone(draftNoAi)
    d.analysis = { ...clone(draftWithDuplicate.analysis), is_civic_issue: false, rejection_reason: 'The photo shows a selfie.' }
    d.ai = clone(draftWithDuplicate.ai); d.duplicates = []
    h.api.createDraft.mockResolvedValue(d)
    h.api.confirm.mockResolvedValue({ result: 'created', report: clone(reportCitizen) })
    renderReport()
    const user = await fillReport()
    await user.click(screen.getByRole('button', { name: 'Analyse with AI' }))
    expect(await screen.findByText('The photo shows a selfie.')).toBeInTheDocument()
    const submit = screen.getByRole('button', { name: 'File report' })
    expect(submit).toBeDisabled()
    await user.click(screen.getByRole('checkbox'))
    await user.click(submit)
    expect(h.api.confirm).toHaveBeenCalledWith(expect.objectContaining({ confirm_not_civic: true }))
  })

  it('rejects unsupported and oversized photos on the client', async () => {
    renderReport()
    const user = userEvent.setup({ applyAccept: false })
    await user.upload(screen.getByLabelText('Choose photo'), new File(['x'], 'doc.pdf', { type: 'application/pdf' }))
    expect(await screen.findByText('Only JPEG, PNG or WebP photos are accepted.')).toBeInTheDocument()
    await user.upload(screen.getByLabelText('Choose photo'), new File([new Uint8Array(9 * 1024 * 1024)], 'big.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByText('That photo is larger than 8 MB.')).toBeInTheDocument()
  })
})

describe('Report detail', () => {
  const renderDetail = () => renderAt(`/reports/${reportOfficer.public_id}`, <Route path="/reports/:id" element={<ReportDetail />} />)

  it('officer sees the AI panel, the rule-based panel and the action forms — clearly separated', async () => {
    h.auth.current = officer
    h.api.report.mockResolvedValue(clone(reportOfficer))
    h.api.officer.officers.mockResolvedValue(clone(officers))
    renderDetail()
    const ai = (await screen.findByRole('heading', { name: 'AI assessment' })).closest('section')
    expect(within(ai).getByText(/DEMO DATA · not AI/)).toBeInTheDocument()
    expect(within(ai).getByText(/written by hand for demonstration/)).toBeInTheDocument()
    const rule = screen.getByRole('heading', { name: 'Rule-based priority' }).closest('section')
    expect(within(rule).getByText('Rule-based')).toBeInTheDocument()
    expect(within(rule).getAllByRole('img').length).toBe(4)
    expect(screen.getByRole('heading', { name: 'Officer actions' })).toBeInTheDocument()
    expect(screen.getAllByText(reportOfficer.public_id).length).toBeGreaterThan(0)
  })

  it('submits a status change with the exact payload and shows the updated report', async () => {
    h.auth.current = officer
    h.api.report.mockResolvedValue(clone(reportOfficer))
    h.api.officer.officers.mockResolvedValue(clone(officers))
    h.api.officer.action.mockResolvedValue({ ...clone(reportOfficer), status: 'in_progress' })
    renderDetail()
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Officer actions' })
    await user.selectOptions(screen.getByLabelText('New status'), 'in_progress')
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0])
    expect(h.api.officer.action).toHaveBeenCalledWith(reportOfficer.public_id, 'status', { status: 'in_progress', note: undefined })
    expect(await screen.findByText('Saved')).toBeInTheDocument()
  })

  it('surfaces a workflow error from the server', async () => {
    h.auth.current = officer
    h.api.report.mockResolvedValue(clone(reportOfficer))
    h.api.officer.officers.mockResolvedValue(clone(officers))
    h.api.officer.action.mockRejectedValue(new ApiError(422, 'note_required', 'Add a short note explaining the outcome — the citizen will see it.'))
    renderDetail()
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Officer actions' })
    await user.selectOptions(screen.getByLabelText('New status'), 'resolved')
    await user.type(screen.getByLabelText(/Note \(required/), 'x')
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0])
    expect(await screen.findByRole('alert')).toHaveTextContent('Add a short note')
  })

  it('a citizen gets no officer tools and no private officer data', async () => {
    h.api.report.mockResolvedValue(clone(reportCitizen))
    renderDetail()
    await screen.findByRole('heading', { name: 'AI assessment' })
    expect(screen.queryByRole('heading', { name: 'Officer actions' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Reported by/)).not.toBeInTheDocument()
  })
})

describe('Officer pages', () => {
  it('queue lists reports ranked by priority and refetches when a filter changes', async () => {
    h.auth.current = officer
    h.api.officer.queue.mockResolvedValue(clone(queue))
    renderAt('/officer', <Route path="/officer" element={<Queue />} />)
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('row').length).toBe(queue.items.length + 1)
    expect(h.api.officer.queue).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'open', sort: 'priority', page: 1 }))
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'newest')
    await waitFor(() => expect(h.api.officer.queue).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'newest' })))
    await userEvent.click(screen.getByLabelText('Overdue only'))
    await waitFor(() => expect(h.api.officer.queue).toHaveBeenLastCalledWith(expect.objectContaining({ sla: 'breached' })))
  })

  it('insights shows real figures, hotspots, and labels a template brief as not AI', async () => {
    h.auth.current = officer
    h.api.officer.analytics.mockResolvedValue(clone(analytics))
    h.api.officer.latestBrief.mockResolvedValue({ brief: null })
    h.api.officer.brief.mockResolvedValue(clone(brief))
    renderAt('/officer/insights', <Route path="/officer/insights" element={<Insights />} />)
    await screen.findByRole('heading', { name: 'Insights' })
    expect(screen.getByText(/Includes \d+ demo records/)).toBeInTheDocument()
    expect(screen.getByText(String(analytics.totals.open))).toBeInTheDocument()
    expect(screen.getByTestId('hotspot-map')).toHaveTextContent(`${analytics.hotspots.length} hotspots`)
    expect(screen.queryByText(/TEMPLATE · not AI/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Generate brief' }))
    expect(h.api.officer.brief).toHaveBeenCalledWith({ days: 30, language: 'en' })
    expect(await screen.findByText(/TEMPLATE · not AI/)).toBeInTheDocument()
    expect(screen.getByText(/Template summary \(mock mode/)).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Figures used' })).toBeInTheDocument()
  })
})
