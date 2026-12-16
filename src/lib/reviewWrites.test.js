import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeQuery } from '@/test/helpers'

// Answering what was sent for review settles its lines the way Review would,
// at the restaurant that sent it. Invented figures.

let tables
let writes
const db = {
    from: vi.fn(table => {
        const q = makeQuery({ data: tables[table] || [], error: tables[`${table}:error`] || null })
        for (const op of ['insert', 'update', 'upsert']) {
            q[op] = vi.fn(payload => {
                writes.push({ table, op, payload, q })
                q.single = vi.fn(() => Promise.resolve({
                    data: { id: `${table}-new`, ...(Array.isArray(payload) ? payload[0] : payload) }, error: null,
                }))
                return q
            })
        }
        return q
    }),
    rpc: vi.fn((name, args) => {
        writes.push({ table: name, op: 'rpc', payload: args })
        return Promise.resolve({ data: null, error: tables[`${name}:error`] || null })
    }),
}
vi.mock('@/lib/supabase', async () => ({
    ...(await vi.importActual('@/lib/supabase')),
    supabase: new Proxy({}, { get: (_, k) => db[k] }),
}))

const { settleRequest, addFromRequest, reviewWriter, costingOf } = await import('./reviewWrites')

const INVOICE = {
    id: 'i1', invoice_number: '81774412', invoice_date: '2026-10-01', supplier_id: 's1',
    document_type: 'invoice', restaurant_id: 'r2', total_amount: 41.8,
}
const line = (id, code) => ({
    id, invoice_id: 'i1', line_no: 1, supplier_code: code, raw_description: 'MISSION CORN TORTILLA 6" 12X30 EA',
    pack_size: '12X30 EA', units_per_case: null, cases: 1, units: 0, price_per_case: 41.8, line_total: 41.8,
    vat_amount: 0, deposit_amount: 0, storage: 'ambient', decision: null, invoices: INVOICE,
})
const request = (extra = {}) => ({
    id: 'q1', restaurant_id: 'r2', kind: 'new', name: 'Corn Tortilla 6 inch', supplier_id: 's1',
    supplier_code: '5019120', description: 'MISSION CORN TORTILLA 6" 12X30 EA', pack_size: '12X30 EA',
    price_per_case: 41.8, units_per_case: 360, answer: null, ...extra,
})

const wrote = (table, op) => writes.filter(w => w.table === table && w.op === op)

beforeEach(() => {
    writes = []
    tables = {
        invoice_lines: [line('l1', '5019120'), line('l2', '5019120')],
        product_requests: [request()],
        suppliers: [{ id: 's1', name: 'Sysco Ireland', category: 'food' }],
        products: [{ id: 'p1', name: 'Corn Tortilla 6 inch', section: 'Dry', unit: 'Units', is_mix: false, is_active: true }],
    }
})

// The brand's versions come with what Review reads, for the suggestions in
// One of our products.
describe('what Review reads', () => {
    it('has the versions switched on, with their other codes, pictures and supplier', async () => {
        const { readReview } = await import('./reviewWrites')
        tables.product_versions = [{
            id: 'v1', product_id: 'p1', supplier_id: 's1', supplier_code: '5019120', name: null, description: null,
            is_recommended: true, suppliers: { name: 'Sysco Ireland' },
        }]
        tables.version_codes = [{ version_id: 'v1', supplier_id: 's1', code: '5019121' }]
        tables.version_pictures = [{ version_id: 'v1', path: 'v1/box.jpg', sort_order: 0 }]
        const from = db.from.mock.calls.length

        const { data, error } = await readReview('r2')
        expect(error).toBe(null)
        expect(data.versions).toEqual([expect.objectContaining({
            id: 'v1', supplierName: 'Sysco Ireland', otherCodes: [{ supplier_id: 's1', code: '5019121' }], pictures: ['v1/box.jpg'],
        })])

        const read = table => db.from.mock.calls.slice(from)
            .map((call, i) => (call[0] === table ? db.from.mock.results[from + i].value : null))
            .find(Boolean)
        expect(read('product_versions').eq).toHaveBeenCalledWith('is_active', true)
        // A line's product is the price's, and whether it is costed from the
        // Recommended list decides what accepting its price may do.
        expect(read('product_supplier_prices').select.mock.calls[0][0]).toContain('recommends')
        for (const table of ['product_versions', 'version_codes', 'version_pictures']) {
            expect(read(table).select.mock.calls[0][0]).not.toContain('*')
        }
    })
})

describe('settling a request', () => {
    it('matches every line with its code to the product chosen, at the restaurant that sent it', async () => {
        const { error } = await settleRequest(request(), { answer: 'version', userId: 'u9', productId: 'p1', unitsPerCase: 360 })
        expect(error).toBeNull()

        const [price] = wrote('product_supplier_prices', 'insert')
        expect(price.payload).toMatchObject({
            product_id: 'p1', supplier_id: 's1', restaurant_id: 'r2', supplier_code: '5019120',
            price_per_case: 41.8, units_per_case: 360, is_preferred: true,
        })
        const lines = wrote('invoice_lines', 'update')
        expect(lines.filter(w => w.payload.product_id === 'p1')).toHaveLength(2)
        expect(lines.find(w => w.payload.decision === 'matched').q.in).toHaveBeenCalledWith('id', ['l1', 'l2'])

        const [answered] = wrote('product_requests', 'update')
        expect(answered.payload).toMatchObject({ answer: 'version', product_id: 'p1', answered_by: 'u9' })
        expect(answered.q.eq).toHaveBeenCalledWith('id', 'q1')
    })

    it('marks the code not stock there and sets its lines aside', async () => {
        await settleRequest(request({ kind: 'not_stock' }), { answer: 'not_stock', userId: 'u9' })
        const [code] = wrote('supplier_codes', 'insert')
        expect(code.payload).toMatchObject({ restaurant_id: 'r2', supplier_code: '5019120', ignored: true, price_id: null })
        const aside = wrote('invoice_lines', 'update').find(w => w.payload.decision === 'ignored')
        expect(aside.q.in).toHaveBeenCalledWith('id', ['l1', 'l2'])
        expect(wrote('product_requests', 'update')[0].payload.answer).toBe('not_stock')
    })

    // Do not buy it says nothing about the code, so it is asked about again
    // the next time it is bought.
    it('sets the lines aside for do not buy it, and leaves the code alone', async () => {
        await settleRequest(request(), { answer: 'do_not_buy', userId: 'u9' })
        expect(wrote('supplier_codes', 'insert')).toEqual([])
        expect(wrote('supplier_codes', 'update')).toEqual([])
        const aside = wrote('invoice_lines', 'update').find(w => w.payload.decision === 'ignored')
        expect(aside.q.in).toHaveBeenCalledWith('id', ['l1', 'l2'])
    })

    it('only answers a product asked for from Products, which has no lines', async () => {
        await settleRequest(request({ supplier_code: null, description: null }), { answer: 'version', userId: 'u9', productId: 'p1' })
        expect(writes.map(w => w.table)).toEqual(['product_requests'])
    })

    it('only answers one still waiting', async () => {
        await settleRequest(request(), { answer: 'do_not_buy', userId: 'u9' })
        expect(wrote('product_requests', 'update')[0].q.is).toHaveBeenCalledWith('answer', null)
    })

    // No line left and no price on the request: nothing to price it at.
    it('does not price a product at nothing', async () => {
        tables.invoice_lines = []
        await settleRequest(request({ price_per_case: null }), { answer: 'version', userId: 'u9', productId: 'p1', unitsPerCase: 360 })
        expect(wrote('product_supplier_prices', 'insert')).toEqual([])
        expect(wrote('product_requests', 'update')[0].payload.answer).toBe('version')
    })

    it('answers nothing when what it settles could not be read', async () => {
        tables['suppliers:error'] = { message: 'offline' }
        const { error } = await settleRequest(request(), { answer: 'do_not_buy', userId: 'u9' })
        expect(error).toBeTruthy()
        expect(writes).toEqual([])
    })
})

describe('adding it as a new product', () => {
    it('adds it to the list, prices it from the line and recommends that version', async () => {
        const out = await addFromRequest(request(), {
            name: ' Corn Tortilla ', section: 'Dry', unit: 'Units', unitsPerCase: 360, recommend: true, userId: 'u9',
        })
        expect(out).toMatchObject({ error: null, productId: 'products-new' })
        expect(wrote('products', 'insert')[0].payload).toEqual({ name: 'Corn Tortilla', section: 'Dry', category: 'ingredient', unit: 'Units' })
        expect(wrote('restaurant_kept_in', 'upsert')).toEqual([])
        expect(wrote('product_supplier_prices', 'insert')[0].payload).toMatchObject({ product_id: 'products-new', restaurant_id: 'r2' })
        const [recommended] = wrote('product_versions', 'update')
        expect(recommended.payload).toEqual({ is_recommended: true })
        expect(recommended.q.eq).toHaveBeenCalledWith('product_id', 'products-new')
        expect(wrote('product_requests', 'update')[0].payload).toMatchObject({ answer: 'new_product', product_id: 'products-new' })
    })

    // The list already has it: the same product twice on every stock take.
    it('adds nothing under a name the list already has', async () => {
        const out = await addFromRequest(request(), {
            name: 'corn tortilla 6 inch ', section: 'Dry', unit: 'Units', unitsPerCase: 360, recommend: true, userId: 'u9',
        })
        expect(out.error).toBe('Corn Tortilla 6 inch is already on the list. Answer with A version of one we have instead.')
        expect(writes).toEqual([])
    })

    // Two reviewers with Products open: the second answer changes nothing.
    it('adds nothing for a request somebody already answered', async () => {
        tables.product_requests = { answer: 'version' }
        const out = await addFromRequest(request(), {
            name: 'Corn', section: 'Dry', unit: 'Units', unitsPerCase: 360, recommend: true, userId: 'u9',
        })
        expect(out.error).toMatch(/already answered/)
        expect(writes).toEqual([])
    })

    it('recommends nothing when it was not ticked', async () => {
        await addFromRequest(request(), { name: 'Corn', section: 'Dry', unit: 'Units', unitsPerCase: 360, recommend: false, userId: 'u9' })
        expect(wrote('product_versions', 'update')).toEqual([])
    })
})

// The same thing under a new code, and two codes bought either way, from
// Review: one database call each, the same ones the report makes (19
// October 2026). Invented codes and prices.
describe('a code that is one we already buy', () => {
    const SYSCO = { id: 's1', name: 'Sysco Ireland', category: 'food' }
    const USUAL = {
        id: 'pr1', product_id: 'p1', supplier_id: 's1', restaurant_id: 'r2', supplier_code: '483508',
        purchase_type: 'case', units_per_case: 5, price_per_case: 13.35, price_per_unit: 2.67,
        products: { id: 'p1', name: 'Green Peppers', section: 'Cold Room', unit: 'KG' },
    }
    const row = id => ({
        line: { code: '5018758', description: 'GREEN PEPPERS 1X5 KG', pack_size: '1X5 KG', price_per_case: 12.97 },
        supplierId: 's1',
        supplier: SYSCO,
        successor: { supplier_code: '483508', price_id: 'pr1' },
        stored: { id, invoice_id: 'i1', invoices: INVOICE },
    })
    const writer = () => {
        const rows = [row('l1'), row('l2')]
        return reviewWriter({
            restaurantId: 'r2', userId: 'u9', rows,
            data: { prices: [USUAL], codes: [], products: [USUAL.products], suppliers: [SYSCO] },
        })
    }

    it('says the new code is the usual version, with every line under it', async () => {
        const failed = await writer().sameProduct(row('l1'))
        expect(failed).toBeNull()
        expect(wrote('supplier_codes', 'upsert')[0].payload).toMatchObject({ supplier_code: '5018758', restaurant_id: 'r2' })
        expect(wrote('supplier_codes', 'upsert')[0].payload).not.toHaveProperty('price_id')
        expect(wrote('code_update', 'rpc')).toEqual([{
            table: 'code_update', op: 'rpc', q: undefined,
            payload: { keep_price: 'pr1', new_code: '5018758', make_main: true, line_ids: ['l1', 'l2'], line_category: 'food' },
        }])
        // Nothing moved by hand: the database does it in one go.
        expect(wrote('product_supplier_prices', 'update')).toEqual([])
        expect(wrote('invoice_lines', 'update')).toEqual([])
    })

    it('says what the database said when it refuses', async () => {
        tables['code_update:error'] = { message: 'Code 5018758 is Mango in the Hub, so it cannot be this as well' }
        expect(await writer().sameProduct(row('l1'))).toMatch(/Mango/)
    })

    it('buys both: the new code gets a price of its own, then both are bought either way', async () => {
        tables.supplier_codes = { price_id: 'pr2' }
        const failed = await writer().buyBoth(row('l1'))
        expect(failed).toBeNull()
        expect(wrote('buy_both', 'rpc')[0].payload).toEqual({ keep_price: 'pr1', other_price: 'pr2' })
        expect(wrote('supplier_codes', 'update').some(w => 'alternate_group' in w.payload)).toBe(false)
    })
})

// A new pack on an invoice, and "Add the pack and cost from it" (21 October
// 2026): one call moves what recipes cost from, since only one price may say
// it is the one. Invented prices.
describe('a new pack to cost from', () => {
    const SYSCO = { id: 's1', name: 'Sysco Ireland', category: 'food' }
    const OLD = {
        id: 'pr1', product_id: 'p1', supplier_id: 's1', restaurant_id: 'r2', supplier_code: '483508',
        purchase_type: 'case', units_per_case: 5, price_per_case: 13.35, price_per_unit: 2.67, is_preferred: true,
    }
    const row = product => ({
        line: { code: '483508', description: 'GREEN PEPPERS 1X10 KG', pack_size: '1X10 KG', price_per_case: 25.1 },
        supplierId: 's1', supplier: SYSCO, product, price: OLD, packMoved: true, wantedUnits: 10,
        stored: { id: 'l1', invoice_id: 'i1', invoices: INVOICE },
    })
    const writer = (product, versions = []) => reviewWriter({
        restaurantId: 'r2', userId: 'u9', rows: [row(product)],
        data: { prices: [OLD], codes: [], products: [product], suppliers: [SYSCO], versions },
    })

    it('moves it in one call for a product with no recommendation', async () => {
        const product = { id: 'p1', name: 'Green Peppers', unit: 'KG', recommends: 'any' }
        expect(await writer(product).accept(row(product), true)).toBeNull()
        expect(wrote('set_cost_row', 'rpc').map(w => w.payload)).toEqual([{ price: 'product_supplier_prices-new' }])
        expect(wrote('product_supplier_prices', 'update').filter(w => 'is_preferred' in w.payload)).toEqual([])
        expect(wrote('product_price_events', 'insert').some(w => w.payload.reason === 'preferred_moved')).toBe(true)
    })

    // Recipes cost it from the dearest of its set, which the database put
    // right as the price went in.
    it('moves nothing by hand for a product the Recommended list costs', async () => {
        const product = { id: 'p1', name: 'Green Peppers', unit: 'KG', recommends: 'versions' }
        const versions = [{ id: 'v1', product_id: 'p1', is_recommended: true }]
        expect(await writer(product, versions).accept(row(product), true)).toBeNull()
        expect(wrote('set_cost_row', 'rpc')).toEqual([])
        expect(wrote('product_price_events', 'insert').some(w => w.payload.reason === 'preferred_moved')).toBe(false)
    })
})

// Whether a price line is about what recipes cost from (21 October 2026).
describe('what a price line is about', () => {
    const row = (recommends, priceId) => ({ product: { id: 'p1', recommends }, price: { id: priceId } })
    const versions = [{ id: 'v1', product_id: 'p1', is_recommended: true, is_active: true }]
    const costPrices = [{ product_id: 'p1', own_price_id: 'pr1', borrowed: false }]

    it('is always what recipes cost from for a product with no recommendation', () => {
        expect(costingOf(row('any', 'pr2'), { versions, costPrices })).toEqual({ listed: false, costed: true })
    })

    it('says whether it is the version recipes cost from, for one on the Recommended list', () => {
        expect(costingOf(row('versions', 'pr1'), { versions, costPrices })).toEqual({ listed: true, costed: true })
        expect(costingOf(row('versions', 'pr2'), { versions, costPrices })).toEqual({ listed: true, costed: false })
        // Costed from the other restaurant's price: no line here is it.
        expect(costingOf(row('versions', 'pr1'), { versions, costPrices: [{ product_id: 'p1', own_price_id: null, borrowed: true }] }))
            .toEqual({ listed: true, costed: false })
    })
})

// Henderson's tins: 16.25 a tin, six to a case, a case at 97.51. Accepting the
// case price settles the tin line at 97.50 too, which is the same price.
describe('accepting a price for a tin line', () => {
    const HENDERSON = { id: 's3', name: 'Henderson Group', category: 'food' }
    const PRICE = {
        id: 'pj', product_id: 'pj1', supplier_id: 's3', restaurant_id: 'r2', supplier_code: '000098',
        purchase_type: 'case', units_per_case: 6, price_per_case: 97, price_per_unit: 16.1667, is_preferred: true,
    }
    const product = { id: 'pj1', name: 'Jalapenos', unit: 'Units', recommends: 'any' }
    const mk = (id, over) => ({
        line: { code: '000098', description: 'SKD JALAPENOS IN ADOBO', pack_size: '6 X 2.8KG', price_per_case: 97.51, ...over },
        supplierId: 's3', supplier: HENDERSON, product, price: PRICE, wantedUnits: 6,
        stored: { id, invoice_id: 'i1', invoices: INVOICE },
    })

    it('settles the tin line along with the case line', async () => {
        const rows = [mk('c1'), mk('t1', { price_per_case: 97.5, items: 6 })]
        const writer = reviewWriter({
            restaurantId: 'r2', userId: 'u9', rows,
            data: { prices: [PRICE], codes: [], products: [product], suppliers: [HENDERSON] },
        })
        expect(await writer.accept(rows[0])).toBeNull()
        const settled = wrote('invoice_lines', 'update').find(w => w.payload.decision === 'accepted')
        expect(settled.q.in.mock.calls[0][1].sort()).toEqual(['c1', 't1'])
    })
})
