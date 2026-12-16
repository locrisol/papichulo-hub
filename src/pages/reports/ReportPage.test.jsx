// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { Routes, Route } from 'react-router-dom'
import { mockSupabase, makeQuery, renderWithRouter } from '@/test/helpers'
import { addDays, todayISO, weekStartOf } from '@/lib/dates'

// The line in People and operations saying a new allergen sheet is due, and
// the recipients card read beside it.
//
// The two came from one read of the restaurant, and on a database without the
// allergen sheet columns that read failed and took the typed recipients with it. A
// manager adding one back would then have saved a list of one over the whole
// stored list.

// A sent report's paperwork, the shape paperworkSummary freezes.
const SUMMED = { ok: 0, fine: 0, total: 0, expired: [], missing: [], expiring: [] }
const WEEK = addDays(weekStartOf(todayISO()), -7)

const HEAD = {
    id: 'rep1', restaurant_id: 'r1', week_start: WEEK, status: 'draft', send_count: 0, figures: null,
    report_sections: [
        { id: 's1', key: 'people_ops', title: 'People and operations', sort_order: 1, report_items: [] },
    ],
}

const db = mockSupabase({})
// The real everyRow, paging through the mock the way it pages through the API.
vi.mock('@/lib/supabase', async importOriginal => ({
    everyRow: (await importOriginal()).everyRow,
    supabase: new Proxy({}, { get: (_, k) => db[k] }),
}))
vi.mock('@/context/auth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'store_manager', restaurant_id: 'r1' } }) }))
const confirmed = vi.fn(() => Promise.resolve(true))
vi.mock('@/context/confirm', () => ({ useConfirm: () => confirmed }))

let restaurant
vi.mock('@/context/restaurant', () => ({
    useRestaurant: () => ({ activeRestaurant: restaurant }),
}))

const { default: ReportPage } = await import('./ReportPage')

// The report itself answers .single(); the year of reports behind it for the
// charts is a list. The restaurant row fails when it is asked for a column
// the live database has not got yet. `items` is the one chain every write to
// the report's lines goes through, for a test to look at.
//
// `print` is the last allergen sheet printed, with the lines it kept: none
// unless a test says.
function answer({ print = { data: null, error: null }, head = HEAD, failing = [], waiting = {}, lines = [], claims = [], items = null, reports = [] } = {}) {
    db.from.mockImplementation(table => {
        if (failing.includes(table)) {
            return makeQuery({ data: null, error: { message: `Could not read ${table}` } })
        }
        if (table === 'allergen_sheet_prints') return makeQuery(print)
        if (table === 'invoice_line_claims') return makeQuery({ data: claims, error: null })
        if (table === 'report_items' && items) return items
        // Invoice lines nobody has decided on Review, honouring the date they
        // are asked up to, the way the database would.
        if (table === 'invoice_lines') {
            const chain = makeQuery({ data: lines, error: null })
            let upTo = null
            chain.lte = vi.fn((column, value) => { upTo = value; return chain })
            chain.then = (resolve, reject) => Promise.resolve({
                data: lines.filter(l => !upTo || l.invoices.invoice_date <= upTo), error: null,
            }).then(resolve, reject)
            return chain
        }
        // A read still on its way: it answers when the test lets it.
        if (waiting[table]) {
            const chain = makeQuery({ data: [], error: null })
            chain.then = (resolve, reject) => waiting[table].then(() => ({ data: [], error: null })).then(resolve, reject)
            return chain
        }
        if (table === 'weekly_reports') {
            const chain = makeQuery({ data: reports, error: null })
            chain.single = vi.fn(() => Promise.resolve(failing.includes('the report')
                ? { data: null, error: { message: 'Could not read the report' } }
                : { data: head, error: null }))
            return chain
        }
        if (table === 'restaurants') {
            const chain = makeQuery({ data: { report_recipients: ['accounts@example.ie'] }, error: null })
            chain.select = vi.fn(columns => {
                if (/allergen_sheet/.test(columns)) {
                    const missing = { data: null, error: { message: 'column restaurants.allergen_sheet_printed_at does not exist' } }
                    return makeQuery(missing)
                }
                return chain
            })
            return chain
        }
        return makeQuery({ data: [], error: null })
    })
    db.rpc.mockImplementation(() => Promise.resolve({ data: null, error: null }))
}

function renderReport() {
    return renderWithRouter(
        <Routes><Route path="/reports/:id" element={<ReportPage />} /></Routes>,
        { route: '/reports/rep1' },
    )
}

beforeEach(() => {
    restaurant = { id: 'r1', name: 'Testville' }
})

describe('the report on a database without the allergen sheet columns', () => {
    // Nor the copy kept with each print, which came later.
    const older = { failing: ['allergen_sheet_prints'] }

    it('still shows the typed recipients', async () => {
        answer(older)
        renderReport()
        expect(await screen.findByText('accounts@example.ie')).toBeInTheDocument()
    })

    it('says nothing about the allergen sheet', async () => {
        answer(older)
        renderReport()
        await screen.findByText('accounts@example.ie')
        expect(screen.queryByText(/Allergen sheet/)).toBeNull()
    })
})

// A read that fails used to come back as nothing. No platforms read meant no
// delivery costs, and the week's earnings went up by all of them; no team read
// meant the paperwork said there was nobody to check. Publish then froze that
// and mailed it to the owners and the accountant.
describe('a read that fails', () => {
    const fine = {}

    it('says so and will not publish what it has', async () => {
        answer({ ...fine, failing: ['employees'] })
        renderReport()
        expect(await screen.findByText('Could not read employees')).toBeInTheDocument()
        expect(screen.getByText(/could not be loaded, so it cannot be sent/)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Publish and send' })).toBeDisabled()
    })

    it('says so on the first read of the platforms, rather than drawing a week without them', async () => {
        answer({ ...fine, failing: ['sales_platforms'] })
        renderReport()
        expect(await screen.findByText('Could not read sales_platforms')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Publish and send' })).toBeNull()
    })

    // A comment saved reloads the whole week. The hold used to lift the moment
    // that reload started, so for the few seconds the year of history takes,
    // Publish would freeze the paperwork with nobody in it.
    it('keeps Publish held while the reload after a write is still reading', async () => {
        answer({ ...fine, failing: ['employees'] })
        renderReport()
        await screen.findByText('Could not read employees')
        const publish = screen.getByRole('button', { name: 'Publish and send' })
        expect(publish).toBeDisabled()

        let letItThrough
        const team = new Promise(resolve => { letItThrough = resolve })
        answer({ ...fine, waiting: { employees: team } })
        const box = screen.getByRole('textbox', { name: 'Add a comment' })
        box.innerHTML = 'Two new starters on Monday'
        fireEvent.input(box)
        fireEvent.blur(box)

        await waitFor(() => expect(db.from.mock.calls.filter(([t]) => t === 'employees')).toHaveLength(2))
        expect(publish).toBeDisabled()

        // And it lifts once a reload has read the whole week.
        letItThrough()
        await waitFor(() => expect(publish).toBeEnabled())
    })

    it('holds Publish when the report itself cannot be read again after a write', async () => {
        answer(fine)
        renderReport()
        const publish = await screen.findByRole('button', { name: 'Publish and send' })
        expect(publish).toBeEnabled()

        answer({ ...fine, failing: ['the report'] })
        const box = screen.getByRole('textbox', { name: 'Add a comment' })
        box.innerHTML = 'Two new starters on Monday'
        fireEvent.input(box)
        fireEvent.blur(box)

        expect(await screen.findByText('Could not read the report')).toBeInTheDocument()
        expect(publish).toBeDisabled()
    })

    // The standing list read as empty, and adding one address saved a list of
    // one over it, dropping the accountant from every week after.
    it('will not change who gets it when that list could not be read', async () => {
        answer({ ...fine, failing: ['restaurants'] })
        renderReport()
        expect(await screen.findByText('Could not read restaurants')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Add somebody else/ })).toBeNull()
    })
})

// A report frozen and published whose mail did not go out. Sending it from
// here is the same report mailed for the first time, so nothing about it is
// written again: the count stays at one and the owners get no correction.
describe('a report published but not sent', () => {
    const notSent = {
        ...HEAD, status: 'published', send_count: 1, sent_to: null, published_at: `${WEEK}T09:00:00Z`,
        figures: { net: 1000, gross: 1100, version: 3, paperwork: { food: SUMMED, permits: SUMMED } },
    }

    it('sends it as it was frozen, and writes nothing to the report', async () => {
        answer({ head: notSent })
        db.functions.invoke.mockClear()
        db.functions.invoke.mockResolvedValue({ data: { sent: 2 }, error: null })
        renderReport()

        fireEvent.click(await screen.findByRole('button', { name: 'Send report' }))
        await waitFor(() => expect(db.functions.invoke).toHaveBeenCalled())

        const [name, { body }] = db.functions.invoke.mock.calls[0]
        expect(name).toBe('weekly-report-email')
        expect(body).toMatchObject({ reportId: 'rep1', test: false })
        expect(body.figures).toBeUndefined()
        const writes = db.from.mock.results
            .filter((r, i) => db.from.mock.calls[i][0] === 'weekly_reports')
            .filter(r => r.value.update.mock.calls.length)
        expect(writes).toHaveLength(0)
        expect(await screen.findByText('Published and sent to 2 people.')).toBeInTheDocument()
    })

    // Nobody got the first one, so publishing it again is not a correction,
    // and the question asked before re-opening must not say it is.
    it('does not warn that re-opening it leads to a correction', async () => {
        answer({ head: notSent })
        confirmed.mockClear()
        renderReport()

        fireEvent.click(await screen.findByRole('button', { name: 'Reopen' }))
        await waitFor(() => expect(confirmed).toHaveBeenCalled())
        const { message } = confirmed.mock.calls[0][0]
        expect(message).not.toMatch(/correction to everyone/)
        expect(message).toMatch(/Nobody got it the first time/)
    })

    it('still warns of a correction once a send has reached somebody', async () => {
        answer({ head: { ...notSent, sent_to: ['owner@example.ie'] } })
        confirmed.mockClear()
        renderReport()

        fireEvent.click(await screen.findByRole('button', { name: 'Reopen report' }))
        await waitFor(() => expect(confirmed).toHaveBeenCalled())
        expect(confirmed.mock.calls[0][0].message).toMatch(/sends a correction to everyone who got the first one/)
    })
})

// His answer of 30 September: the report cannot be sent while anything on
// Review is not actioned, counting only lines on invoices dated up to the
// report's week.
describe('lines still waiting for a decision', () => {
    const fine = {}
    const waitingOn = date => ({
        id: `l-${date}`, invoice_id: `i-${date}`, supplier_code: '777001', line_total: 14.5, decision: null,
        invoices: {
            id: `i-${date}`, invoice_number: '45448455', invoice_date: date, supplier_id: 's1',
            document_type: 'invoice', restaurant_id: 'r1', total_amount: 120,
        },
    })

    it('holds Publish while a line from its week is waiting, and says where to decide it', async () => {
        answer({ ...fine, lines: [waitingOn(addDays(WEEK, 2))] })
        renderReport()
        expect(await screen.findByText('1 invoice line from this week or earlier is still waiting for a decision.'))
            .toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Decide them' })).toHaveAttribute('href', '/invoices/import#waiting')
        expect(screen.getByRole('button', { name: 'Publish and send' })).toBeDisabled()
    })

    it('counts a line from a week before as well', async () => {
        answer({ ...fine, lines: [waitingOn(addDays(WEEK, -40)), waitingOn(addDays(WEEK, 6))] })
        renderReport()
        expect(await screen.findByText('2 invoice lines from this week or earlier are still waiting for a decision.'))
            .toBeInTheDocument()
    })

    it('is not held by a line bought after its week', async () => {
        answer({ ...fine, lines: [waitingOn(addDays(WEEK, 7))] })
        renderReport()
        expect(await screen.findByRole('button', { name: 'Publish and send' })).toBeEnabled()
        expect(screen.queryByText(/still waiting for a decision/)).toBeNull()
    })

    it('holds Publish when what is waiting could not be read', async () => {
        answer({ ...fine, failing: ['invoice_lines'] })
        renderReport()
        expect(await screen.findByText('Could not read invoice_lines')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Publish and send' })).toBeDisabled()
    })
})

// Putting claims on the support list is the only place a job the Hub crossed
// off is put back and stale money in its words is brought up to date. The
// lists of what to write have tests of their own; this is the writing.
describe('the support list kept from the claims', () => {
    const fine = {}
    const CLAIM = {
        id: 'k1', restaurant_id: 'r1', what: 'Bowls charged 49.73', kind: 'price', amount: 24.75,
        credited_amount: 0, status: 'open', raised_on: WEEK, counted_week: WEEK,
    }
    const STALE = 'Chase the credit for Bowls charged 49.73 (price query) (10.00)'
    const withJob = job => ({
        ...HEAD,
        report_sections: [
            ...HEAD.report_sections,
            { id: 's2', key: 'prices_suppliers', title: 'Prices and suppliers', sort_order: 2, report_items: [] },
            {
                id: 's3', key: 'support_actions', title: 'Support / actions needed', sort_order: 3,
                report_items: [{ id: 'a1', kind: 'action', key: 'claim:k1', sort_order: 0, opened_on: WEEK, ...job }],
            },
        ],
    })

    it('puts back a job the Hub crossed off, with its money brought up to date', async () => {
        const items = makeQuery({ data: null, error: null })
        answer({ ...fine, claims: [CLAIM], items, head: withJob({ done_on: addDays(WEEK, 8), label: STALE }) })
        renderReport()
        fireEvent.click((await screen.findAllByRole('button', { name: 'Update the support list' }))[0])
        await waitFor(() => expect(items.update).toHaveBeenCalledWith({
            done_on: null, label: 'Chase the credit for Bowls charged 49.73 (price query) (€24.75)',
        }))
        expect(items.eq).toHaveBeenCalledWith('id', 'a1')
        expect(items.insert).not.toHaveBeenCalled()
        expect(await screen.findByText('The support list is up to date.')).toBeInTheDocument()
    })

    it('brings the money in the words of a job still open up to date', async () => {
        const items = makeQuery({ data: null, error: null })
        answer({ ...fine, claims: [CLAIM], items, head: withJob({ done_on: null, label: STALE }) })
        renderReport()
        fireEvent.click((await screen.findAllByRole('button', { name: 'Update the support list' }))[0])
        await waitFor(() => expect(items.update).toHaveBeenCalledWith({
            label: 'Chase the credit for Bowls charged 49.73 (price query) (€24.75)',
        }))
        expect(items.eq).toHaveBeenCalledWith('id', 'a1')
    })

    // Somebody rang them and ticked it while the claim is still open.
    it('offers nothing for a job ticked by hand', async () => {
        answer({ ...fine, claims: [CLAIM], head: withJob({ done_on: WEEK, label: STALE }) })
        renderReport()
        await screen.findAllByText('Bowls charged 49.73')
        expect(screen.queryByRole('button', { name: /support list/ })).toBeNull()
    })
})

describe('the allergen sheet line', () => {
    // The last print kept a line this restaurant's sheet no longer has: the
    // menu read here is empty.
    const print = {
        data: { id: 'pr1', printed_at: '2026-06-12T12:00:00Z', sheet_changed_at: '2026-06-12T12:00:00Z',
            rows: [{ category: 'Sides', name: 'Plain Rice', complete: true, contains: [], may_contain: [] }] },
        error: null,
    }

    it('says a new one is due and which lines changed, from the restaurant already loaded', async () => {
        restaurant = {
            id: 'r1', name: 'Testville',
            allergen_sheet_printed_at: '2026-06-12T12:00:00Z', allergen_sheet_every_months: 24,
        }
        answer({ print })
        renderReport()
        expect(await screen.findByText(/1 line on it has changed since then/)).toBeInTheDocument()
        expect(screen.getByText('Plain Rice (Sides): No longer on the sheet')).toBeInTheDocument()
        expect(screen.getByText('accounts@example.ie')).toBeInTheDocument()
    })

    // A sent report says what it was sent with, and reads nothing for it.
    it('shows a sent report as it was sent', async () => {
        answer({
            head: {
                ...HEAD, status: 'published', send_count: 1,
                figures: { paperwork: { allergenSheet: { reason: 'changed', words: 'Last printed 12 June. 1 line on it has changed since then. Print a new sheet.',
                    changes: [{ category: 'Sides', name: 'Corn', what: 'New on the sheet' }], more: 2 } } },
            },
        })
        renderReport()
        expect(await screen.findByText('Corn (Sides): New on the sheet')).toBeInTheDocument()
        expect(screen.getByText('and 2 more')).toBeInTheDocument()
        expect(db.from).not.toHaveBeenCalledWith('allergen_sheet_prints')
    })
})

// The line by the badge that says where the autosave is up to. It used to go
// on saying "Saved at" with the time of the last write that worked after one
// had failed, so a comment that never reached the database looked kept.
describe('the save line', () => {
    const fine = {}

    it('says Not saved once a write fails, rather than the time of the last one', async () => {
        answer({ ...fine, items: makeQuery({ data: null, error: null }) })
        renderReport()
        const box = await screen.findByRole('textbox', { name: 'Add a comment' })
        box.innerHTML = 'Two new starters on Monday'
        fireEvent.input(box)
        fireEvent.blur(box)
        expect(await screen.findByText(/^Saved at /)).toBeInTheDocument()

        answer({ ...fine, items: makeQuery({ data: null, error: { message: 'No permission' } }) })
        const again = screen.getByRole('textbox', { name: 'Add a comment' })
        again.innerHTML = 'One leaving on Friday'
        fireEvent.input(again)
        fireEvent.blur(again)

        expect(await screen.findByText('Not saved')).toBeInTheDocument()
        expect(screen.queryByText(/^Saved at /)).toBeNull()
    })

    it('does not call a week that could not be read a failed save', async () => {
        answer({ ...fine, failing: ['employees'] })
        renderReport()
        expect(await screen.findByText('Could not read employees')).toBeInTheDocument()
        expect(screen.getByText('Saves as you leave each box')).toBeInTheDocument()
        expect(screen.queryByText('Not saved')).toBeNull()
    })
})

// His, 13 November 2026: a comment about the costs under the cost figures,
// before What was on. The Sales and costs box the card always had, moved up.
describe('the comment on the costs', () => {
    const costs = (status, items = []) => ({
        ...HEAD,
        status,
        ...(status === 'published' ? {
            send_count: 1, sent_to: ['owner@example.ie'], published_at: `${WEEK}T09:00:00Z`,
            figures: { net: 1000, gross: 1100, version: 6, paperwork: { food: SUMMED, permits: SUMMED } },
        } : {}),
        report_sections: [
            { id: 's0', key: 'sales_costs', title: 'Sales and costs', sort_order: 0, report_items: items },
        ],
    })
    // Where one node falls against another in the page.
    const before = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

    it('puts the box under the costs and before What was on on a draft', async () => {
        answer({ head: costs('draft') })
        renderReport()
        const box = await screen.findByRole('textbox', { name: 'Add a comment' })
        expect(before(screen.getByText(/These are the same figures as on the Cost dashboard/), box)).toBe(true)
        expect(before(box, screen.getByRole('heading', { name: 'What was on' }))).toBe(true)
    })

    it('shows it as text in the same place once the report is sent', async () => {
        const said = { id: 'c1', kind: 'comment', note: 'Chicken went up again', sort_order: 0, meta: {} }
        answer({ head: costs('published', [said]) })
        renderReport()
        const text = await screen.findByText('Chicken went up again')
        expect(screen.queryByRole('textbox', { name: 'Add a comment' })).toBeNull()
        expect(before(text, screen.getByRole('heading', { name: 'What was on' }))).toBe(true)
    })
})

// The monthly report (his, 13 November 2026): the four weekly reports of
// October, as they were sent, added up. Read from them, never from the till.
describe('a monthly report', () => {
    // November 2026 is a calendar month (his, 1 December 2026): 1 to 30
    // November, the week of 29 November touching it for two days.
    const STARTS = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22']
    const weeks = (over = {}) => STARTS.map((w, i) => ({
        id: `w${i}`, week_start: w, status: 'published', send_count: 1, published_at: `${w}T09:00:00Z`,
        figures: { version: 6, net: 7000, food: 2100, packaging: 100, labour: 2100 }, report_sections: [],
        ...(over[i] || {}),
    }))
    const overhead = (id, label, amount) => ({ id, kind: 'overhead', key: label, label, amount, carried_from: null, sort_order: 0 })
    const MONTH = {
        id: 'rep1', restaurant_id: 'r1', week_start: '2026-11-01', weeks: 4, status: 'draft', send_count: 0, figures: null,
        report_sections: [
            { id: 's0', key: 'sales_costs', title: 'Sales and costs', sort_order: 0, report_items: [] },
            { id: 's1', key: 'profit_loss', title: 'Profit and loss', sort_order: 1, report_items: [overhead('o1', 'Rent', 3750)] },
        ],
    }
    // Every day of November at €1,000, and a day either side that is not its.
    const days = [
        { sale_date: '2026-10-31', net_sales: 999, gross_sales: 999, is_closed: false },
        ...Array.from({ length: 30 }, (_, i) => ({
            sale_date: `2026-11-${String(i + 1).padStart(2, '0')}`, net_sales: 1000, gross_sales: 1200, is_closed: false,
        })),
        { sale_date: '2026-12-01', net_sales: 999, gross_sales: 999, is_closed: false },
    ]
    function answerMonth({ head = MONTH, reports = weeks(), platforms = [] } = {}) {
        answer({ head, reports })
        const base = db.from.getMockImplementation()
        db.from.mockImplementation(table => (table === 'sales_records'
            ? makeQuery({ data: days, error: null })
            : table === 'sales_platforms'
                ? makeQuery({ data: platforms, error: null })
                : base(table)))
    }
    const asked = () => db.from.mock.calls.map(c => c[0])

    it('reads the month\'s own days, the 1st to the last, and nothing a week reads about people', async () => {
        answerMonth()
        db.from.mockClear()
        renderReport()
        expect(await screen.findByText('Monthly report')).toBeInTheDocument()
        expect(screen.getByText(/November 2026 · 1 Nov to 30 Nov 2026/)).toBeInTheDocument()
        expect(screen.getAllByText('€30,000.00').length).toBeGreaterThan(0)
        // No list of the weeks (his, 5 December 2026).
        expect(screen.queryByText('The weeks')).toBeNull()
        expect(screen.queryByText(/of its days in November/)).toBeNull()
        expect(asked()).toContain('sales_platforms')
        for (const table of ['employees', 'allergen_sheet_prints']) expect(asked()).not.toContain(table)
    })

    // A draft drew no platforms: what each took never reached its figures.
    it('gives each online platform what it took on the days of the month', async () => {
        const each = days.map(d => ({ ...d, platform_sales: { deliveroo: 100 } }))
        const head = { ...MONTH, report_sections: [...MONTH.report_sections,
            { id: 's2', key: 'online_sales', title: 'Online sales', sort_order: 2, report_items: [] }] }
        answerMonth({ head, platforms: [{ id: 'p1', key: 'deliveroo', name: 'Deliveroo', bucket: 'online_platform', is_active: true, sort_order: 0 }] })
        const base = db.from.getMockImplementation()
        db.from.mockImplementation(table => (table === 'sales_records' ? makeQuery({ data: each, error: null }) : base(table)))
        renderReport()
        expect(await screen.findByText('Monthly report')).toBeInTheDocument()
        expect(await screen.findByText('Online revenue')).toBeInTheDocument()
        expect(screen.getAllByText('€3,000.00').length).toBeGreaterThan(0)
        expect(screen.queryByText('No online platforms are set up for this restaurant yet.')).toBeNull()
    })

    // His, 5 December 2026: each platform one figure typed for the month.
    describe('its delivery platforms', () => {
        const deliveroo = { id: 'p1', key: 'deliveroo', name: 'Deliveroo', bucket: 'online_platform', is_active: true, sort_order: 0 }
        const withPlatform = items => {
            const head = { ...MONTH, report_sections: [MONTH.report_sections[0], { ...MONTH.report_sections[1],
                report_items: [overhead('o1', 'Rent', 3750), ...items] }] }
            answerMonth({ head, platforms: [deliveroo] })
            const base = db.from.getMockImplementation()
            db.from.mockImplementation(table => (table === 'sales_records'
                ? makeQuery({ data: days.map(d => ({ ...d, platform_sales: { deliveroo: 100 } })), error: null })
                : base(table)))
        }

        it('holds Publish until what each charged for the month is typed', async () => {
            withPlatform([])
            renderReport()
            expect(await screen.findByText('Type what Deliveroo charged for November. Type 0 for one that charged nothing.')).toBeInTheDocument()
            expect(screen.getByRole('textbox', { name: 'What Deliveroo charged for November' })).toHaveValue('')
            expect(screen.getByRole('button', { name: 'Publish and send' })).toBeDisabled()
        })

        it('takes what was typed off net earnings, with the share of what it took', async () => {
            withPlatform([{ id: 'd1', kind: 'delivery', key: 'p1', label: 'Deliveroo', amount: 900, sort_order: 0 }])
            renderReport()
            expect(await screen.findByRole('textbox', { name: 'What Deliveroo charged for November' })).toHaveValue('900')
            // 900 of the 3,000 it took in November.
            expect(screen.getByText('30.00%')).toBeInTheDocument()
            expect(screen.getByText('Less third party delivery').closest('[class*="border-b"]')).toHaveTextContent('€900.00')
            expect(screen.queryByText(/before delivery platform costs/)).toBeNull()
            expect(screen.queryByText(/charged for November\. Type 0/)).toBeNull()
        })
    })

    it('holds Publish while a week it owns is not sent, or an overhead was never typed', async () => {
        const head = {
            ...MONTH,
            report_sections: [MONTH.report_sections[0], { ...MONTH.report_sections[1],
                report_items: [overhead('o1', 'Rent', 3750), overhead('o2', 'Kiosk cost', null)] }],
        }
        answerMonth({ head, reports: weeks({ 1: { status: 'draft', send_count: 1 } }) })
        renderReport()
        expect(await screen.findByText('Week 45 is reopened. Its reviews and refunds belong to this month.')).toBeInTheDocument()
        expect(screen.getByText('Type the overhead for November: Kiosk cost. Type 0 for any there was none of.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Publish and send' })).toBeDisabled()
    })

    it('freezes the month, with the weeks it was sent beside', async () => {
        answerMonth()
        confirmed.mockClear()
        db.functions.invoke.mockClear()
        db.functions.invoke.mockResolvedValue({ data: { sent: 2 }, error: null })
        renderReport()
        fireEvent.click(await screen.findByRole('button', { name: 'Publish and send' }))
        await waitFor(() => expect(db.functions.invoke).toHaveBeenCalled())
        const writes = db.from.mock.results
            .filter((r, i) => db.from.mock.calls[i][0] === 'weekly_reports')
            .flatMap(r => r.value.update.mock.calls)
        expect(writes).toHaveLength(1)
        const [patch] = writes[0]
        expect(patch.status).toBe('published')
        expect(patch.figures.net).toBe(30000)
        expect(patch.figures.standing).toBe(3750)
        expect(patch.figures.deliveryTotal).toBe(0)
        expect(patch.figures.month).toMatchObject({ start: '2026-11-01', end: '2026-11-30', days: 30, delivery: true })
        expect(patch.figures.month.weeks.map(w => w.week_start)).toEqual(STARTS)
        expect(patch.figures.fourWeeks).toBeUndefined()
    })
})

// 019 added supplier_id to the cost view. A database it has not been run on
// answers 42703 to a select naming it, and that used to stop every report.
describe('the report on a database without 019', () => {
    const column = { code: '42703', message: 'column invoice_cost_by_category.supplier_id does not exist' }

    function without019(selects) {
        answer()
        const was = db.from.getMockImplementation()
        db.from.mockImplementation(table => {
            if (table !== 'invoice_cost_by_category') return was(table)
            const chain = makeQuery({ data: [], error: null })
            chain.select = vi.fn(columns => {
                selects.push(columns)
                return /supplier_id/.test(columns) ? makeQuery({ data: null, error: column }) : chain
            })
            return chain
        })
    }

    it('reads the costs again as before, and still shows the report', async () => {
        const selects = []
        without019(selects)
        renderReport()
        expect(await screen.findByText('accounts@example.ie')).toBeInTheDocument()
        expect(screen.queryByText(/does not exist/)).toBeNull()
        expect(selects.some(c => /supplier_id/.test(c))).toBe(true)
        expect(selects.some(c => !/supplier_id/.test(c))).toBe(true)
        expect(screen.queryByText('Spent with each supplier')).toBeNull()
    })

    it('stops on any other error from that read, as before', async () => {
        answer({ failing: ['invoice_cost_by_category'] })
        renderReport()
        expect(await screen.findByText('Could not read invoice_cost_by_category')).toBeInTheDocument()
    })
})
