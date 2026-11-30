// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { makeQuery, renderWithRouter, tableOf } from '@/test/helpers'

// The End of August count at Point Campus, opened again in September after
// one of the products on it was switched off. Invented products and prices.

const STOCK_TAKE = {
    id: 'st1', restaurant_id: 'r1', status: 'completed', type: 'monthly',
    notes: 'End of August', started_at: '2026-08-31T08:00:00+00:00',
    completed_at: '2026-08-31T12:00:00+00:00', total_value: 52,
}

const PRODUCTS = [
    { id: 'p1', name: 'Cheddar', unit: 'KG', section: 'Cold Room', is_active: true },
    // Counted in August, switched off in September.
    { id: 'p2', name: 'Old Pineapple', unit: 'KG', section: 'Cold Room', is_active: false },
    // Switched off long ago and never on this count.
    { id: 'p3', name: 'Retired Sauce', unit: 'KG', section: 'Dry', is_active: false },
]

const LINES = [
    { id: 'l1', stock_take_id: 'st1', product_id: 'p1', section: 'Cold Room', quantity_counted: 2, unit_cost: 6, line_total: 12, counted_at: '2026-08-31T09:00:00+00:00' },
    { id: 'l2', stock_take_id: 'st1', product_id: 'p2', section: 'Cold Room', quantity_counted: 10, unit_cost: 4, line_total: 40, counted_at: '2026-08-31T09:05:00+00:00' },
]

const tables = { stock_takes: [STOCK_TAKE], products: PRODUCTS, stock_take_lines: LINES, users: [] }
// failing: a table whose read comes back with an error, the way it does on a
// weak signal.
let failing
const db = {
    from: vi.fn(table => (table === failing
        ? makeQuery({ data: null, error: { message: 'Failed to fetch' } })
        : tableOf(tables[table] || []))),
}

vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))
vi.mock('@/context/auth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'store_manager', full_name: 'A Manager' } }) }))
vi.mock('@/context/restaurant', () => ({ useRestaurant: () => ({ activeRestaurant: { id: 'r1', name: 'Point Campus' } }) }))
const exportStockTakePdf = vi.fn()
vi.mock('@/lib/stockTakePdf', () => ({ exportStockTakePdf: (...args) => exportStockTakePdf(...args) }))

const { default: StockTakeSummaryPage } = await import('./StockTakeSummaryPage')

beforeEach(() => { failing = null })

function open() {
    renderWithRouter(
        <Routes><Route path="/inventory/stock-takes/:id/summary" element={<StockTakeSummaryPage />} /></Routes>,
        { route: '/inventory/stock-takes/st1/summary' },
    )
}

describe('a closed count with a product switched off since', () => {
    it('still lists what was counted of it', async () => {
        open()
        expect(await screen.findByText('Old Pineapple')).toBeInTheDocument()
    })

    it('adds up to the total saved when it was closed', async () => {
        open()
        await screen.findByText('Cheddar')
        // The headline and the grand total under it are the same figure.
        expect(screen.getAllByText('€52.00').length).toBeGreaterThanOrEqual(2)
    })

    it('counts against what was stocked or counted, not every product ever retired', async () => {
        open()
        await screen.findByText('Cheddar')
        expect(screen.getByText('Counted').nextElementSibling.textContent).toBe('2/2')
        expect(screen.queryByText('Retired Sauce')).not.toBeInTheDocument()
    })
})

// Something counted while it had no price adds nothing to the total, and the
// total read as if it were complete.
describe('a product counted with no price', () => {
    const SALSA = { id: 'p4', name: 'House Salsa', unit: 'KG', section: 'Cold Room', is_active: true, is_mix: true }
    const UNPRICED = {
        id: 'l3', stock_take_id: 'st1', product_id: 'p4', section: 'Cold Room', quantity_counted: 3,
        unit_cost: null, line_total: null, counted_at: '2026-08-31T09:10:00+00:00',
    }

    beforeEach(() => {
        tables.products = [...PRODUCTS, SALSA]
        tables.stock_take_lines = [...LINES, UNPRICED]
        return () => {
            tables.products = PRODUCTS
            tables.stock_take_lines = LINES
        }
    })

    it('says the total leaves it out', async () => {
        open()
        expect(await screen.findByText('1 product was counted with no price, so it is not in the total value.'))
            .toBeInTheDocument()
    })

    it('marks it where it is listed', async () => {
        open()
        const name = (await screen.findByText('House Salsa')).closest('p')
        expect(within(name).getByText('No price')).toBeInTheDocument()
        expect(within(screen.getByText('Cheddar').closest('p')).queryByText('No price')).not.toBeInTheDocument()
    })
})

// A product is counted in one place now (his, 29 November 2026), but the counts
// before then had some in two, the drinks in Dry and in the Cold Room. They
// show as they were counted (his call, the same day): under both headings, each
// with only its own lines, and nothing counted twice.
describe('a count from before one place per product', () => {
    const COKE = { id: 'p5', name: 'CAN Coca-Cola (330ml)', unit: 'Units', section: 'Dry', is_active: true }
    const TWO_PLACES = [
        { id: 'l4', stock_take_id: 'st1', product_id: 'p5', section: 'Dry', quantity_counted: 24, unit_cost: 0.75, line_total: 18, counted_at: '2026-08-31T09:20:00+00:00' },
        { id: 'l5', stock_take_id: 'st1', product_id: 'p5', section: 'Cold Room', quantity_counted: 10, unit_cost: 0.75, line_total: 7.5, counted_at: '2026-08-31T09:25:00+00:00' },
    ]

    beforeEach(() => {
        tables.products = [...PRODUCTS, COKE]
        tables.stock_take_lines = [...LINES, ...TWO_PLACES]
        return () => {
            tables.products = PRODUCTS
            tables.stock_take_lines = LINES
        }
    })

    it('shows it under both places, each with its own lines', async () => {
        open()
        await screen.findByText('Cheddar')
        const dry = screen.getByRole('heading', { name: 'Dry' }).closest('div').parentElement
        const cold = screen.getByRole('heading', { name: 'Cold Room' }).closest('div').parentElement
        expect(within(dry).queryByText('Cheddar')).toBeNull()
        expect(within(dry).getByText('CAN Coca-Cola (330ml)')).toBeInTheDocument()
        expect(within(dry).getAllByText('€18.00').length).toBeGreaterThan(0)
        expect(within(dry).queryByText('€7.50')).toBeNull()
        expect(within(cold).getByText('CAN Coca-Cola (330ml)')).toBeInTheDocument()
        expect(within(cold).getAllByText('€7.50').length).toBeGreaterThan(0)
    })

    it('adds every line up once', async () => {
        open()
        await screen.findByText('Cheddar')
        // 12 + 40 + 18 + 7.50, the same lines however they are grouped.
        expect(screen.getAllByText('€77.50').length).toBeGreaterThan(0)
        expect(screen.getByText('Counted').nextElementSibling.textContent).toBe('3/3')
    })
})

// The page used to show itself as soon as the stock take was read, so a
// product or line read that failed left Counted 0/0, empty sections and a
// Download PDF that printed an empty sheet.
describe('a read that fails', () => {
    it.each(['products', 'stock_take_lines'])('stops at the message when %s cannot be read', async table => {
        failing = table
        open()
        expect(await screen.findByText('Could not reach the server. Check your connection and try again.'))
            .toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Download PDF/ })).not.toBeInTheDocument()
        expect(screen.queryByText('Counted')).not.toBeInTheDocument()
    })
})

// Reopened, it is being counted again, so what it was worth when it closed no
// longer stands. Closing it again works the value out afresh.
describe('reopening a closed count', () => {
    it('clears what it was worth until it is closed again', async () => {
        const changes = []
        const plain = db.from.getMockImplementation()
        db.from.mockImplementation(table => {
            const q = plain(table)
            if (table === 'stock_takes') q.update = vi.fn(change => { changes.push(change); return q })
            return q
        })
        try {
            open()
            const clicker = userEvent.setup()
            await clicker.click(await screen.findByRole('button', { name: 'Reopen stock take' }))
            await clicker.click(screen.getByRole('button', { name: 'Reopen' }))
            await waitFor(() => expect(changes).toHaveLength(1))
            expect(changes[0]).toMatchObject({ status: 'in_progress', total_value: null })
        } finally {
            db.from.mockImplementation(plain)
        }
    })
})

// The PDF is made in the browser and can fail, with the logo or the library
// not loading on a weak signal. It used to fail with nothing on screen.
describe('downloading the PDF', () => {
    it('says so when it cannot be made', async () => {
        exportStockTakePdf.mockRejectedValueOnce(new Error('Failed to fetch'))
        open()
        const clicker = userEvent.setup()
        await clicker.click(await screen.findByRole('button', { name: 'Download PDF' }))
        expect(await screen.findByRole('alert')).toBeInTheDocument()
    })

    it('makes it from this count', async () => {
        exportStockTakePdf.mockResolvedValueOnce()
        open()
        const clicker = userEvent.setup()
        await clicker.click(await screen.findByRole('button', { name: 'Download PDF' }))
        await waitFor(() => expect(exportStockTakePdf).toHaveBeenCalled())
        expect(exportStockTakePdf.mock.calls.at(-1)[0]).toMatchObject({ title: 'End of August', session: { id: 'st1' } })
    })
})
