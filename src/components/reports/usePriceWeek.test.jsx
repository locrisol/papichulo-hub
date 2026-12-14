// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { tableOf } from '@/test/helpers'

// What the price section reads for a report still being written.
//
// A claim on a delivery whose report had already gone out comes off the first
// week still open, and the section says which delivery it is from. The day the
// delivery landed is on the invoice the claim was put against, so that
// invoice has to be read too, or a note written at the door after the week
// turned looks like this week's own. Invented figures.

const WEEK = '2026-09-13'

const tables = {
    invoice_line_claims: [{
        id: 'k2', restaurant_id: 'r1', what: 'COKE ZERO 24X330ML', kind: 'short', amount: 22.34, credited_amount: 0,
        status: 'open', raised_on: '2026-09-14', counted_week: WEEK, invoice_id: 'i0',
    }],
    invoices: [{
        id: 'i0', restaurant_id: 'r1', invoice_number: '45690932', invoice_date: '2026-09-12',
        document_type: 'invoice', total_amount: 442.46,
    }],
}

const db = { from: vi.fn(table => tableOf(tables[table] || [])) }
vi.mock('@/lib/supabase', async importOriginal => ({
    everyRow: (await importOriginal()).everyRow,
    supabase: new Proxy({}, { get: (_, k) => db[k] }),
}))

const { default: usePriceWeek } = await import('./usePriceWeek')

function Earlier() {
    const { data } = usePriceWeek({ restaurantId: 'r1', weekStart: WEEK, threshold: 5 })
    if (!data) return <p>Reading</p>
    return (
        <ul>
            {data.earlier.map(e => <li key={e.id}>{e.what} from {e.delivered}</li>)}
        </ul>
    )
}

function Recipes() {
    const { data } = usePriceWeek({ restaurantId: 'r1', weekStart: WEEK, threshold: 5 })
    if (!data) return <p>Reading</p>
    return (
        <ul>
            {data.recipes.map(r => <li key={r.productId}>{r.name} at {r.recipe}, {r.since?.per} now</li>)}
        </ul>
    )
}

describe('the price section for a week still being written', () => {
    it('reads the invoice a claim this week was put against, for the week it is from', async () => {
        render(<Earlier />)
        expect(await screen.findByText('COKE ZERO 24X330ML from 2026-09-06')).toBeInTheDocument()
    })

    // His, 5 October: next week's invoice accepted, and this week's recipes
    // stay what they were on Saturday night.
    it('reads the prices as they stood at the end of the week', async () => {
        const avocado = { id: 'avo', name: 'Avocado', unit: 'Units' }
        tables.invoice_lines = [{
            id: 'l1', invoice_id: 'i1', supplier_code: 'A18', product_id: 'avo', products: avocado, price_id: 'avo-18',
            raw_description: 'AVOCADO', units_per_case: 18, price_per_case: 23.29, cases: 1, units: 0, line_no: 1,
            line_total: 23.29, decision: 'matched', 'invoices.restaurant_id': 'r1',
            invoices: { id: 'i1', invoice_number: 'N1', invoice_date: '2026-09-15', supplier_id: 's1', document_type: 'invoice', total_amount: 23.29 },
        }]
        tables.product_supplier_prices = [{
            id: 'avo-18', restaurant_id: 'r1', product_id: 'avo', supplier_id: 's1', supplier_code: 'A18',
            price_per_case: 19.8, units_per_case: 18, price_per_unit: 1.1, is_preferred: true,
        }]
        tables.product_price_events = [
            { id: 'e1', restaurant_id: 'r1', product_id: 'avo', price_id: 'avo-18', reason: 'created', price_per_unit: 0.9167, at: '2026-08-30T12:00:00+00:00' },
            {
                id: 'e2', restaurant_id: 'r1', product_id: 'avo', price_id: 'avo-18', reason: 'invoice', price_per_unit: 1.1,
                previous_per_unit: 0.9167, at: '2026-09-27T12:00:00+00:00', invoice_lines: { invoices: { invoice_date: '2026-09-22' } },
            },
        ]
        // What recipes cost it at today, and a dish it goes into: the report
        // names an ingredient only behind a recipe out of line (22 October).
        tables.cost_prices = [{ restaurant_id: 'r1', product_id: 'avo', price_per_unit: 1.1, borrowed: false }]
        tables.menu_items = [{ id: 'toast', name: 'Avocado toast', category_id: 'mains', is_active: true }]
        tables.menu_categories = [{ id: 'mains', is_active: true }]
        tables.menu_item_components = [{ id: 'mc1', menu_item_id: 'toast', product_id: 'avo', quantity: 2 }]
        tables.products = [{ id: 'avo', name: 'Avocado', is_mix: false, is_active: true }]
        render(<Recipes />)
        expect(await screen.findByText('Avocado at 0.9167, 1.1 now')).toBeInTheDocument()
    })
})

// What was bought off the Recommended list is measured against what recipes
// cost it at here, and against the menu (19 October 2026), so those are read
// with the rest: the restaurant's own costs, and the whole menu.
describe('what the card about the Recommended list needs', () => {
    it("reads this restaurant's costs and the menu", async () => {
        function Off() {
            const { data } = usePriceWeek({ restaurantId: 'r1', weekStart: WEEK, threshold: 5 })
            return <p>{data ? `${data.offList.length} off the list` : 'Reading'}</p>
        }
        render(<Off />)
        expect(await screen.findByText('0 off the list')).toBeInTheDocument()
        const read = db.from.mock.calls.map(c => c[0])
        for (const table of ['cost_prices', 'menu_items', 'menu_categories', 'menu_item_components', 'mix_recipes', 'products']) {
            expect(read, `${table} is not read`).toContain(table)
        }
        const costs = db.from.mock.results[read.indexOf('cost_prices')].value
        expect(costs.eq).toHaveBeenCalledWith('restaurant_id', 'r1')
    })
})

// Who a delivery came from is a name only the suppliers list has, so it is read
// and handed to the report (14 December 2026): the words about buying from
// another supplier name both. Invented figures.
describe('the suppliers behind the words about another supplier', () => {
    it('reads who each supplier is', async () => {
        const coke = { id: 'coke', name: 'Coca Cola cans', unit: 'Units', recommends: 'any' }
        const doc = (id, number, date, supplier) => ({ id, invoice_number: number, invoice_date: date, supplier_id: supplier, document_type: 'invoice', total_amount: 100 })
        tables.suppliers = [{ id: 's1', name: 'Sysco Ireland' }, { id: 's3', name: 'Conaty' }]
        tables.invoice_lines = [
            {
                id: 'a1', invoice_id: 'i1', supplier_code: '483149', product_id: 'coke', products: coke, price_id: 'coke-s',
                raw_description: 'COKE', units_per_case: 24, price_per_case: 17.61, cases: 1, units: 0, line_no: 1,
                line_total: 17.61, decision: 'matched', 'invoices.restaurant_id': 'r1', invoices: doc('i1', 'S1', '2026-09-10', 's1'),
            },
            {
                id: 'a2', invoice_id: 'i2', supplier_code: '02003383', product_id: 'coke', products: coke, price_id: 'coke-c',
                raw_description: 'COKE', units_per_case: 24, price_per_case: 15.14, cases: 4, units: 0, line_no: 1,
                line_total: 60.56, decision: 'matched', 'invoices.restaurant_id': 'r1', invoices: doc('i2', 'T1', '2026-09-16', 's3'),
            },
        ]
        tables.product_supplier_prices = [
            { id: 'coke-s', restaurant_id: 'r1', product_id: 'coke', supplier_id: 's1', supplier_code: '483149', price_per_case: 17.61, units_per_case: 24, price_per_unit: 0.7338, is_preferred: true },
            { id: 'coke-c', restaurant_id: 'r1', product_id: 'coke', supplier_id: 's3', supplier_code: '02003383', price_per_case: 15.14, units_per_case: 24, price_per_unit: 0.6308, is_preferred: false },
        ]
        tables.product_price_events = []
        function Another() {
            const { data } = usePriceWeek({ restaurantId: 'r1', weekStart: WEEK, threshold: 5 })
            if (!data) return <p>Reading</p>
            return <ul>{data.elsewhere.map(x => <li key={x.key}>{x.name} from {x.supplier}, usually {x.usualSupplier}, {x.split}</li>)}</ul>
        }
        render(<Another />)
        expect(await screen.findByText('Coca Cola cans from Conaty, usually Sysco Ireland, 4 cases, €2.47 less each')).toBeInTheDocument()
        expect(db.from.mock.calls.map(c => c[0])).toContain('suppliers')
    })
})
