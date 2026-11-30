// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { heldQuery, makeQuery, renderWithRouter, tableOf, COST_VIEWS, costRowsOf, comeBackUntil } from '@/test/helpers'

// Counting a Point Campus stock take. Invented products and prices.

const STOCK_TAKE = {
    id: 'st1', restaurant_id: 'r1', status: 'in_progress', type: 'monthly',
    notes: 'End of September', started_at: '2026-09-30T08:00:00+00:00',
}
const CHEDDAR = { id: 'p1', name: 'Cheddar', unit: 'KG', section: 'Cold Room', is_active: true, is_mix: false }

// The same cheese bought at both restaurants, each with its own price and its
// own case. A super admin can read both.
const AT_POINT_CAMPUS = {
    id: 'pr1', product_id: 'p1', restaurant_id: 'r1', is_preferred: true, price_per_unit: 7.5, allow_loose_count: true,
}
const AT_DUN_LAOGHAIRE = {
    id: 'pr2', product_id: 'p1', restaurant_id: 'r2', is_preferred: true, price_per_unit: 9, allow_loose_count: true,
}
const CASES = [
    { id: 'cu1', price_id: 'pr1', label: 'Case of 12', factor: 12, is_active: true, sort_order: 1 },
    { id: 'cu2', price_id: 'pr2', label: 'Case of 6', factor: 6, is_active: true, sort_order: 1 },
]

let db
let saved
let user
let tables
let releases
// failing: a table whose read comes back with an error, the way it does on a
// weak signal. hold: lines being saved wait until the test lets them go.
function setUp({ products = [CHEDDAR], prices, recipes = [], kept = [], failing = null, hold = false }) {
    saved = []
    releases = []
    tables = {
        stock_takes: [STOCK_TAKE],
        staff_products: products,
        stock_take_lines: [],
        product_supplier_prices: prices,
        price_count_units: CASES,
        staff_mix_recipes: recipes,
        users: [{ id: 'u9', full_name: 'Maria' }],
        restaurant_kept_in: kept,
    }
    db = {
        from: vi.fn(table => {
            if (table === failing) return makeQuery({ data: null, error: { message: 'Failed to fetch' } })
            const q = tableOf((COST_VIEWS.includes(table) ? costRowsOf(tables.product_supplier_prices) : tables[table]) || [])
            q.insert = vi.fn(row => {
                saved.push(row)
                const answer = { data: { id: `l${saved.length}`, ...row }, error: null }
                if (!hold) return makeQuery(answer)
                const write = heldQuery(answer)
                releases.push(write.release)
                return write.chain
            })
            return q
        }),
    }
}

vi.mock('@/lib/supabase', async importOriginal => ({
    ...(await importOriginal()),
    supabase: new Proxy({}, { get: (_, k) => db[k] }),
}))
vi.mock('@/context/auth', () => ({ useAuth: () => ({ user }) }))
vi.mock('@/context/confirm', () => ({ useConfirm: () => vi.fn(async () => true) }))

const { default: StockTakeCountPage } = await import('./StockTakeCountPage')

function open() {
    renderWithRouter(
        <Routes><Route path="/inventory/stock-takes/:id" element={<StockTakeCountPage />} /></Routes>,
        { route: '/inventory/stock-takes/st1' },
    )
    return userEvent.setup()
}

// Open the product, type into one of its boxes and press Add. A box is named
// by its label, which goes on to say the unit: "Loose, in kg", "Case of 12,
// 12 kg each".
async function count(clicker, name, box, quantity) {
    await clicker.click(await screen.findByText(name))
    await clicker.type(screen.getByLabelText(new RegExp(`^${box}[ ,]`)), quantity)
    await clicker.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    return saved[0]
}

describe('a super admin counting one restaurant', () => {
    beforeEach(() => {
        user = { id: 'u0', role: 'super_admin', full_name: 'Leandro' }
    })

    it('values the count at that restaurant\'s price', async () => {
        setUp({ prices: [AT_DUN_LAOGHAIRE, AT_POINT_CAMPUS] })
        const line = await count(open(), 'Cheddar', 'Loose', '2')
        expect(line).toMatchObject({ unit_cost: 7.5, line_total: 15 })
    })

    // An iPhone set to a region that writes 1,5 has a comma on its keypad and
    // no dot. The comma used to be dropped, so 1,5 kg was saved as 15 kg.
    it('takes a comma as the decimal point', async () => {
        setUp({ prices: [AT_POINT_CAMPUS] })
        const line = await count(open(), 'Cheddar', 'Loose', '1,5')
        expect(line).toMatchObject({ quantity_counted: 1.5, line_total: 11.25 })
    })

    it('offers that restaurant\'s cases', async () => {
        setUp({ prices: [AT_POINT_CAMPUS, AT_DUN_LAOGHAIRE] })
        const clicker = open()
        await clicker.click(await screen.findByText('Cheddar'))
        expect(screen.getByLabelText(/^Case of 12,/)).toBeInTheDocument()
        expect(screen.queryByLabelText(/^Case of 6,/)).not.toBeInTheDocument()
    })

    // Two versions both on the Recommended list, bought turn about: either
    // can be on the shelf, so the packs of each are offered (21 October 2026).
    it('offers the packs of every recommended version bought there, not only the one recipes cost from', async () => {
        const otherBox = { id: 'pr3', product_id: 'p1', restaurant_id: 'r1', is_preferred: false, price_per_unit: 7.2, allow_loose_count: true }
        setUp({ prices: [AT_POINT_CAMPUS, otherBox] })
        tables.price_count_units = [...CASES, { id: 'cu3', price_id: 'pr3', label: 'Box', factor: 5, is_active: true, sort_order: 1 }]
        tables.count_price_rows = [
            { restaurant_id: 'r1', product_id: 'p1', price_id: 'pr1', is_preferred: true },
            { restaurant_id: 'r1', product_id: 'p1', price_id: 'pr3', is_preferred: false },
        ]
        const clicker = open()
        await clicker.click(await screen.findByText('Cheddar'))
        expect(screen.getByLabelText(/^Case of 12,/)).toBeInTheDocument()
        expect(screen.getByLabelText(/^Box, 5 kg each/)).toBeInTheDocument()
        expect(screen.queryByLabelText(/^Case of 6,/)).not.toBeInTheDocument()
    })
})

describe('an employee counting a MIX', () => {
    // Since 29 September an employee can read recipes, so a MIX they count is
    // worth the same as one a manager counts. 5 kg of tomatoes at 2.00 make a
    // 4 kg batch, so a kilo of salsa is 2.50.
    it('values it from its recipe', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({
            products: [
                { id: 'm1', name: 'House Salsa', unit: 'KG', section: 'Cold Room', is_active: true, is_mix: true, batch_yield: 4 },
                { id: 'p2', name: 'Tomatoes', unit: 'KG', section: 'Cold Room', is_active: true, is_mix: false },
            ],
            prices: [{ id: 'pr3', product_id: 'p2', restaurant_id: 'r1', is_preferred: true, price_per_unit: 2 }],
            recipes: [{ id: 'mr1', mix_product_id: 'm1', ingredient_product_id: 'p2', quantity: 5 }],
        })
        const line = await count(open(), 'House Salsa', 'Quantity', '3')
        expect(line).toMatchObject({ product_id: 'm1', unit_cost: 2.5, line_total: 7.5 })
    })
})

// Two people dividing the count between them. Each has to see what the other
// has done, or Uncounted only sends both to the same shelves and a product is
// counted twice.
describe('somebody else counting at the same time', () => {
    beforeEach(() => {
        user = { id: 'u0', role: 'employee', full_name: 'Leandro' }
    })

    const theirs = {
        id: 'l9', stock_take_id: 'st1', product_id: 'p1', section: 'Cold Room', quantity_counted: 3,
        unit_cost: 7.5, line_total: 22.5, counted_by: 'u9', counted_at: '2026-09-30T09:00:00+00:00',
    }

    it('shows their count once the page comes back into view', async () => {
        setUp({ prices: [AT_POINT_CAMPUS] })
        open()
        expect(await screen.findByText('0/1 products counted')).toBeInTheDocument()

        tables.stock_take_lines.push(theirs)
        await comeBackUntil(() => expect(screen.getByText('1/1 products counted')).toBeInTheDocument())
    })

    it('takes what they counted off Uncounted only', async () => {
        setUp({
            products: [CHEDDAR, { id: 'p2', name: 'Limes', unit: 'KG', section: 'Cold Room', is_active: true, is_mix: false }],
            prices: [AT_POINT_CAMPUS],
        })
        const clicker = open()
        await screen.findByText('Cheddar')
        await clicker.click(screen.getByRole('button', { name: 'Show uncounted only' }))
        expect(screen.getByText('2 to count')).toBeInTheDocument()

        tables.stock_take_lines.push(theirs)
        fireEvent(window, new Event('focus'))

        expect(await screen.findByText('1 to count')).toBeInTheDocument()
        expect(screen.queryByText('Cheddar')).not.toBeInTheDocument()
        expect(screen.getByText('Limes')).toBeInTheDocument()
    })
})

// Staff read products through staff_products, which leaves out the notes,
// the weight loss and the rest of what only the Products page uses. A count
// needs none of it.
describe('the products on a count', () => {
    it('come from the staff view, not the products table', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({ prices: [AT_POINT_CAMPUS] })
        open()
        expect(await screen.findByText('Cheddar')).toBeInTheDocument()
        expect(db.from.mock.calls.map(([table]) => table)).not.toContain('products')
    })

    // And the recipes through staff_mix_recipes, without the notes beside them.
    it('take their recipes from the staff view', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({ prices: [AT_POINT_CAMPUS] })
        open()
        await screen.findByText('Cheddar')
        const asked = db.from.mock.calls.map(([table]) => table)
        expect(asked).toContain('staff_mix_recipes')
        expect(asked).not.toContain('mix_recipes')
    })
})

// Each restaurant says where it keeps a product (his decision of 18
// October), and it is counted in that one place (his, 29 November 2026).
describe('where each product is counted', () => {
    it('is the one place this restaurant keeps it, once', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({ prices: [AT_POINT_CAMPUS], kept: [{ restaurant_id: 'r1', product_id: 'p1', section: 'Freezer' }] })
        open()
        await screen.findByText('Freezer')
        expect(screen.getAllByText('Cheddar')).toHaveLength(1)
        expect(screen.queryByText(/^also in/)).toBeNull()
        const asked = db.from.mock.results.find((r, i) => db.from.mock.calls[i][0] === 'restaurant_kept_in').value
        expect(asked.eq).toHaveBeenCalledWith('restaurant_id', 'r1')
        expect(asked.select).toHaveBeenCalledWith('product_id, section')
    })

    // Moved while the count is open, or a count from before the one place:
    // what was counted where it used to be stays on the count.
    it('keeps a place it was already counted in', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({ prices: [AT_POINT_CAMPUS], kept: [{ restaurant_id: 'r1', product_id: 'p1', section: 'Freezer' }] })
        tables.stock_take_lines = [{ id: 'old', stock_take_id: 'st1', product_id: 'p1', section: 'Cold Room', quantity: 2, counted_by: 'u2' }]
        open()
        await waitFor(() => expect(screen.getAllByText('Cheddar')).toHaveLength(2))
    })

    it('is where the product says when this restaurant has not said otherwise', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({ prices: [AT_POINT_CAMPUS] })
        open()
        expect(await screen.findAllByText('Cheddar')).toHaveLength(1)
    })
})

// Closed by a manager while somebody is still counting. An employee cannot
// read a closed count or its lines, so the next refresh came back with
// nothing and every product went back to uncounted.
describe('a count closed while somebody is counting', () => {
    it('keeps what was counted and says it is closed', async () => {
        user = { id: 'u0', role: 'employee', full_name: 'Leandro' }
        setUp({ prices: [AT_POINT_CAMPUS] })
        tables.stock_take_lines.push({
            id: 'l1', stock_take_id: 'st1', product_id: 'p1', section: 'Cold Room', quantity_counted: 2,
            unit_cost: 7.5, line_total: 15, counted_by: 'u0', counted_at: '2026-09-30T09:00:00+00:00',
        })
        open()
        expect(await screen.findByText('1/1 products counted')).toBeInTheDocument()

        // What the database gives an employee once it is closed.
        tables.stock_takes = []
        tables.stock_take_lines = []
        await comeBackUntil(() => expect(screen.getByText('This stock take is closed, so the entries cannot be changed.')).toBeInTheDocument())
        expect(screen.getByText('1/1 products counted')).toBeInTheDocument()
    })
})

// A refresh can start and finish while this phone's own line is still on its
// way, and already have that line in it. Adding it again on top counted it
// twice, and deleting the copy took the real one with it.
describe('a refresh that lands while a line is being saved', () => {
    it('does not show the line twice', async () => {
        user = { id: 'u0', role: 'store_manager', full_name: 'Leandro' }
        setUp({ prices: [AT_POINT_CAMPUS], hold: true })
        const clicker = open()
        await clicker.click(await screen.findByText('Cheddar'))
        await clicker.type(screen.getByLabelText(/^Loose,/), '2')
        await clicker.click(screen.getByRole('button', { name: 'Add' }))
        await waitFor(() => expect(releases).toHaveLength(1))

        // The line is in the database already, and the refresh reads it.
        tables.stock_take_lines.push({
            id: 'l1', stock_take_id: 'st1', product_id: 'p1', section: 'Cold Room', quantity_counted: 2,
            unit_cost: 7.5, line_total: 15, counted_by: 'u0', counted_at: '2026-09-30T09:00:00+00:00',
        })
        fireEvent(window, new Event('focus'))
        expect(await screen.findByText('· €15.00 counted', { exact: false })).toBeInTheDocument()

        releases[0]()
        await new Promise(resolve => setTimeout(resolve, 50))
        expect(screen.getByText('· €15.00 counted', { exact: false })).toBeInTheDocument()
        expect(screen.queryByText('· €30.00 counted', { exact: false })).not.toBeInTheDocument()
    })
})

// A read that fails on a weak signal. Carrying on with an empty list showed
// every product as uncounted, or saved every line with no value at all.
describe('a read that fails', () => {
    beforeEach(() => {
        user = { id: 'u0', role: 'store_manager', full_name: 'Leandro' }
    })

    it.each(['stock_take_lines', 'product_supplier_prices', 'staff_cost_prices', 'count_price_rows', 'price_count_units', 'staff_mix_recipes'])(
        'says so when %s cannot be read, rather than counting on without it',
        async table => {
            setUp({ prices: [AT_POINT_CAMPUS], failing: table })
            open()
            expect(await screen.findByText('Could not reach the server. Check your connection and try again.'))
                .toBeInTheDocument()
            expect(screen.queryByText('Cheddar')).not.toBeInTheDocument()
        },
    )
})

describe('the bar over the count', () => {
    beforeEach(() => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
    })

    // AppLayout already gives the page its h1.
    it('names the count in an h2 and has a way back to the list', async () => {
        setUp({ prices: [AT_POINT_CAMPUS] })
        open()
        expect(await screen.findByRole('heading', { level: 2, name: 'End of September' })).toBeInTheDocument()
        expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
        expect(screen.getByRole('button', { name: 'Back to stock takes' })).toBeInTheDocument()
    })

    // The colour alone says nothing to a screen reader.
    it('says whether the uncounted filter is on', async () => {
        setUp({ prices: [AT_POINT_CAMPUS] })
        const clicker = open()
        const filter = await screen.findByRole('button', { name: 'Show uncounted only' })
        expect(filter).toHaveAttribute('aria-pressed', 'false')
        await clicker.click(filter)
        expect(screen.getByRole('button', { name: 'Showing uncounted' })).toHaveAttribute('aria-pressed', 'true')
    })
})

// His choice of 5 October: the packs in a panel of their own, the loose box
// plain under it, each pack saying what one holds.
describe('the boxes to count in', () => {
    it('puts the packs in a panel of their own, apart from loose', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({ prices: [AT_POINT_CAMPUS] })
        const clicker = open()
        await clicker.click(await screen.findByText('Cheddar'))
        const pack = screen.getByLabelText('Case of 12, 12 kg each')
        const panel = screen.getByText('Packs').closest('div')
        expect(panel).toContainElement(pack)
        expect(panel).not.toContainElement(screen.getByLabelText('Loose, in kg'))
    })

    it('keeps one Quantity box for a product with no packs', async () => {
        user = { id: 'u2', role: 'employee', full_name: 'Maria' }
        setUp({ prices: [{ ...AT_POINT_CAMPUS, id: 'none' }] })
        const clicker = open()
        await clicker.click(await screen.findByText('Cheddar'))
        expect(screen.getByLabelText('Quantity (KG)')).toBeInTheDocument()
        expect(screen.queryByText('Packs')).toBeNull()
    })
})
