// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { makeQuery, renderWithRouter, tableOf } from '@/test/helpers'
import { friendlyError } from '@/lib/errors'

// Green peppers at Point Campus, bought from two suppliers. The product's own
// line on the chart above the prices is drawn from the price events, so a
// price moved or typed on this page has to write one. Invented prices.

const PEPPERS = { id: 'p1', name: 'Green Peppers', unit: 'KG', section: 'Cold Room', is_active: true }
const SUPPLIERS = [
    { id: 's1', name: 'Sysco Ireland', is_active: true },
    { id: 's2', name: 'Musgrave', is_active: true },
]
const SYSCO = {
    id: 'pr1', product_id: 'p1', restaurant_id: 'r1', supplier_id: 's1', purchase_type: 'case',
    supplier_code: '483508', price_per_case: 11.5, units_per_case: 5, price_per_unit: 2.3, is_preferred: true,
}
const MUSGRAVE = {
    id: 'pr2', product_id: 'p1', restaurant_id: 'r1', supplier_id: 's2', purchase_type: 'case',
    supplier_code: 'M-4471', price_per_case: 10.5, units_per_case: 5, price_per_unit: 2.1, is_preferred: false,
}

let tables
let written
// What the database answers a function call, and who is signed in.
let rpcAnswer
// What a test wants the database to hold once an rpc has run.
let afterRpc
let role
// The price form's supplier box, told apart from the Kept here box by what
// it offers.
const supplierBox = () => screen.getAllByRole('combobox')
    .find(box => [...box.options].some(option => option.value === 's1'))

const db = {
    from: vi.fn(table => {
        // How many invoice lines a price has, which is all the page asks them.
        if (table === 'invoice_lines') return makeQuery({ data: null, error: null, count: tables.invoiceLines || 0 })
        // A read the test wants refused.
        if (table === tables.fail) return makeQuery({ data: null, error: { message: 'versions would not load' } })
        const q = tableOf(tables[table] || [])
        q.insert = vi.fn(row => {
            written.push({ table, how: 'insert', row })
            return makeQuery({ data: { id: `new${written.length}`, ...row }, error: null })
        })
        // The row an edit saved, as the database hands it back. The tests
        // that edit have one price on the page, so it is that one.
        q.update = vi.fn(row => {
            written.push({ table, how: 'update', row })
            return makeQuery({ data: { ...(tables[table] || [])[0], ...row }, error: null })
        })
        q.upsert = vi.fn((row, options) => {
            written.push({ table, how: 'upsert', row, options })
            return makeQuery({ data: null, error: null })
        })
        q.delete = vi.fn(() => {
            written.push({ table, how: 'delete' })
            return q
        })
        return q
    }),
    rpc: vi.fn((name, args) => {
        written.push({ table: name, how: 'rpc', row: args })
        afterRpc()
        return Promise.resolve(rpcAnswer)
    }),
}

vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))
vi.mock('@/context/auth', () => ({ useAuth: () => ({ user: { id: 'u1', role } }) }))
// One object, as the real context gives: a new one on every render would make
// the page read everything again on every render and lose a card's open panel.
const RESTAURANT = { id: 'r1', name: 'Point Campus' }
vi.mock('@/context/restaurant', () => ({ useRestaurant: () => ({ activeRestaurant: RESTAURANT }) }))
// What the are-you-sure question answers, and what it was asked.
let answer
let asked
vi.mock('@/context/confirm', () => ({ useConfirm: () => async options => { asked.push(options); return answer } }))

const { default: ProductVersionsPage } = await import('./ProductVersionsPage')

beforeEach(() => {
    answer = true
    rpcAnswer = { data: null, error: null }
    afterRpc = () => {}
    role = 'store_manager'
    asked = []
    written = []
    tables = {
        products: [PEPPERS],
        suppliers: SUPPLIERS,
        product_supplier_prices: [SYSCO, MUSGRAVE],
    }
})

function open() {
    renderWithRouter(
        <Routes><Route path="/catalogue/products/:id/versions" element={<ProductVersionsPage />} /></Routes>,
        { route: '/catalogue/products/p1/versions' },
    )
    return userEvent.setup()
}

const events = () => written.filter(w => w.table === 'product_price_events').map(w => w.row)

// The box under a label, since the form's labels are not tied to their boxes.
const box = (within_, label) => within_.getByText(label).parentElement.querySelector('input')

describe('choosing a different supplier as preferred', () => {
    it('records the move, so the chart steps when recipes do', async () => {
        const clicker = open()
        await clicker.click((await screen.findAllByRole('button', { name: 'Set as preferred' }))[0])

        await waitFor(() => expect(events()).toHaveLength(1))
        expect(events()[0]).toMatchObject({
            restaurant_id: 'r1', product_id: 'p1', price_id: 'pr2', reason: 'preferred_moved',
            price_per_unit: 2.1, previous_per_unit: 2.3, note: 'Was Sysco Ireland', changed_by: 'u1',
        })
        expect(events()[0].at).toBeTruthy()
    })
})

describe('typing a price', () => {
    async function editRow(clicker, index) {
        await clicker.click((await screen.findAllByRole('button', { name: 'Edit' }))[index])
        return within(screen.getByRole('dialog'))
    }

    it('records a new price on the preferred row as typed in', async () => {
        tables.product_supplier_prices = [SYSCO]
        const clicker = open()
        const dialog = await editRow(clicker, 0)

        await clicker.clear(box(dialog, 'Price per case (€)'))
        await clicker.type(box(dialog, 'Price per case (€)'), '12.5')
        await clicker.click(dialog.getByRole('button', { name: 'Save changes' }))

        await waitFor(() => expect(events()).toHaveLength(1))
        expect(events()[0]).toMatchObject({
            price_id: 'pr1', reason: 'by_hand', price_per_unit: 2.5, previous_per_unit: 2.3,
        })
    })

    // The product's line is what the Hub costs from. An event for a second
    // supplier's price would pull it onto a price nothing is costed from.
    it('records nothing for a supplier the product is not costed from', async () => {
        tables.product_supplier_prices = [MUSGRAVE]
        const clicker = open()
        const dialog = await editRow(clicker, 0)

        await clicker.clear(box(dialog, 'Price per case (€)'))
        await clicker.type(box(dialog, 'Price per case (€)'), '9.5')
        await clicker.click(dialog.getByRole('button', { name: 'Save changes' }))

        await waitFor(() => expect(written.some(w => w.how === 'update')).toBe(true))
        expect(events()).toHaveLength(0)
    })

    it('records the first price a product is given', async () => {
        tables.product_supplier_prices = []
        const clicker = open()
        await clicker.click(await screen.findByRole('button', { name: '+ Add a version' }))

        await clicker.selectOptions(supplierBox(), 's1')
        await clicker.type(box(screen, 'Supplier code'), '483508')
        await clicker.type(box(screen, 'Price per case (€)'), '11.5')
        await clicker.type(box(screen, 'Units per case (KG)'), '5')
        await clicker.click(screen.getByRole('button', { name: 'Add price' }))

        await waitFor(() => expect(events()).toHaveLength(1))
        expect(events()[0]).toMatchObject({ reason: 'created', price_per_unit: 2.3, previous_per_unit: null })
    })

    // The import saves every code it meets. A price typed here with one of
    // those codes left the code pointing at nothing, and its line on Review
    // went on asking.
    it('points a code the invoices already met at the price typed with it', async () => {
        tables.product_supplier_prices = []
        const clicker = open()
        await clicker.click(await screen.findByRole('button', { name: '+ Add a version' }))

        await clicker.selectOptions(supplierBox(), 's1')
        await clicker.type(box(screen, 'Supplier code'), '483508')
        await clicker.type(box(screen, 'Price per case (€)'), '11.5')
        await clicker.type(box(screen, 'Units per case (KG)'), '5')
        await clicker.click(screen.getByRole('button', { name: 'Add price' }))

        await waitFor(() => expect(written.some(w => w.table === 'supplier_codes')).toBe(true))
        const price = written.find(w => w.table === 'product_supplier_prices')
        expect(written.find(w => w.table === 'supplier_codes'))
            .toMatchObject({ how: 'update', row: { price_id: `new${written.indexOf(price) + 1}` } })
    })
})

// One thing under two codes is one version (19 October 2026). A new code on a
// price the invoices already have is the same thing renumbered, joined by
// code_update without losing the star or the allergens, or it is refused.
describe('a new code on a price the invoices have', () => {
    async function retype(clicker, to) {
        tables.product_supplier_prices = [SYSCO]
        tables.invoiceLines = 3
        open()
        await clicker.click((await screen.findAllByRole('button', { name: 'Edit' }))[0])
        const dialog = within(screen.getByRole('dialog'))
        await clicker.clear(box(dialog, 'Supplier code'))
        await clicker.type(box(dialog, 'Supplier code'), to)
        await clicker.click(dialog.getByRole('button', { name: 'Save changes' }))
    }

    it('asks whether it is the same thing, and joins the codes when it is', async () => {
        await retype(userEvent.setup(), '5018758')
        await waitFor(() => expect(written.some(w => w.how === 'rpc')).toBe(true))
        expect(asked[0].title).toBe('Is this the same thing under a new code?')
        expect(written.find(w => w.how === 'rpc')).toEqual({
            table: 'code_update', how: 'rpc', row: { keep_price: 'pr1', new_code: '5018758', make_main: true },
        })
        // The rest of the price is saved, and its code is left to code_update.
        await waitFor(() => expect(written.some(w => w.how === 'update')).toBe(true))
        expect(written.find(w => w.how === 'update').row).not.toHaveProperty('supplier_code')
    })

    it('keeps the code and says why when it is not', async () => {
        answer = false
        await retype(userEvent.setup(), '5018758')
        expect(await screen.findByText(/Invoices have this price under code 483508, so its code stays/)).toBeInTheDocument()
        expect(written).toEqual([])
    })

    it('asks nothing for a price no invoice has, where the code is only a typing mistake', async () => {
        const clicker = userEvent.setup()
        tables.product_supplier_prices = [SYSCO]
        open()
        await clicker.click((await screen.findAllByRole('button', { name: 'Edit' }))[0])
        const dialog = within(screen.getByRole('dialog'))
        await clicker.clear(box(dialog, 'Supplier code'))
        await clicker.type(box(dialog, 'Supplier code'), '483509')
        await clicker.click(dialog.getByRole('button', { name: 'Save changes' }))
        await waitFor(() => expect(written.some(w => w.how === 'update')).toBe(true))
        expect(asked).toEqual([])
        expect(written.find(w => w.how === 'update').row).toMatchObject({ supplier_code: '483509' })
    })

    // A code means one thing across the brand.
    it('refuses a code another product goes by at either restaurant', async () => {
        tables.product_versions = [{ product_id: 'p-mango', supplier_id: 's1', supplier_code: '33385' }]
        await retype(userEvent.setup(), '33385')
        expect(await screen.findByText('Another product already has this code with this supplier.')).toBeInTheDocument()
        expect(written).toEqual([])
    })
})

// His ask of 4 October: a second price is not quietly an extra one. Whoever
// adds it says whether recipes cost from it, the way the import asks.
describe('adding a price to a product that already has one', () => {
    // The form's own boxes: with a price on the page, the table's headings
    // say the same words.
    const field = label => screen.getByText(label, { selector: 'label' }).parentElement.querySelector('input')

    async function addMusgrave(clicker) {
        await clicker.click(await screen.findByRole('button', { name: '+ Add a version' }))
        await clicker.selectOptions(supplierBox(), 's2')
        await clicker.type(field('Supplier code'), 'M-9000')
        await clicker.type(field('Price per case (€)'), '9')
        await clicker.type(field('Units per case (KG)'), '5')
        await clicker.click(screen.getByRole('button', { name: 'Add price' }))
    }

    it('asks whether to cost from it, setting the two prices side by side', async () => {
        answer = false
        tables.product_supplier_prices = [SYSCO]
        const clicker = open()
        await addMusgrave(clicker)
        await waitFor(() => expect(asked).toHaveLength(1))
        expect(asked[0]).toMatchObject({
            title: 'Cost from this price?',
            confirmLabel: 'Cost from this one',
            cancelLabel: 'Keep it as an extra price',
            details: [
                { label: 'Costed from now', value: 'Sysco Ireland, €2.30' },
                { label: 'This price', value: 'Musgrave, €1.80' },
            ],
        })
        expect(written.find(w => w.table === 'product_supplier_prices').row.is_preferred).toBeUndefined()
        expect(written.filter(w => w.how === 'update' && w.row.is_preferred === true)).toEqual([])
    })

    it('costs from it when told to, and records the move', async () => {
        tables.product_supplier_prices = [SYSCO]
        const clicker = open()
        await addMusgrave(clicker)
        // One call that moves it, never an update marking a second row first.
        await waitFor(() => expect(written.some(w => w.how === 'rpc' && w.table === 'set_cost_row')).toBe(true))
        expect(written.some(w => w.how === 'update' && w.row.is_preferred === true)).toBe(false)
        await waitFor(() => expect(events().some(e => e.reason === 'preferred_moved')).toBe(true))
    })

    it('does not ask about the first price, which is the one it costs from', async () => {
        tables.product_supplier_prices = []
        const clicker = open()
        await addMusgrave(clicker)
        await waitFor(() => expect(written.some(w => w.table === 'product_supplier_prices')).toBe(true))
        expect(asked).toEqual([])
        expect(written.find(w => w.table === 'product_supplier_prices').row.is_preferred).toBe(true)
    })
})

// A product with a recommended set costs from the dearest of it (his decision
// of 18 October 2026), so the page says what it costs from and offers no
// choice: the Recommended list is where the versions are chosen.
describe('a product costed from the Recommended list', () => {
    const LISTED = { ...PEPPERS, recommends: 'versions' }
    const VERSIONS = [
        { id: 'v1', product_id: 'p1', supplier_id: 's1', supplier_code: '483508', name: 'Green Peppers 1x5 Kg', is_recommended: true, is_active: true, fallback_rank: null },
        { id: 'v2', product_id: 'p1', supplier_id: 's2', supplier_code: 'M-4471', name: null, is_recommended: false, is_active: true, fallback_rank: null },
    ]
    beforeEach(() => {
        tables.products = [LISTED]
        tables.product_versions = VERSIONS
        tables.product_supplier_prices = [{ ...SYSCO, version_id: 'v1' }, { ...MUSGRAVE, version_id: 'v2' }]
        tables.cost_prices = [{ restaurant_id: 'r1', product_id: 'p1', price_per_unit: 2.3, version_id: 'v1', own_price_id: 'pr1', borrowed: false }]
    })

    it('says what recipes cost it from, and where each version stands on the list', async () => {
        open()
        expect(await screen.findByText(/Recipes cost it at .*from Green Peppers 1x5 Kg\./)).toBeInTheDocument()
        expect(screen.queryAllByRole('button', { name: 'Set as preferred' })).toHaveLength(0)
        expect(screen.getAllByText('Recommended').length).toBeGreaterThan(0)
        expect(screen.getAllByText('★ Recipes cost from this').length).toBeGreaterThan(0)
    })

    it("says when it is the other restaurant's price, never bought here", async () => {
        tables.cost_prices = [{ ...tables.cost_prices[0], own_price_id: null, borrowed: true }]
        open()
        expect(await screen.findByText(/the other restaurant's price: Point Campus has not bought it yet\./)).toBeInTheDocument()
        expect(screen.queryByText('★ Recipes cost from this')).toBeNull()
    })

    it('asks nothing about costing from a new price', async () => {
        const clicker = userEvent.setup()
        open()
        await clicker.click(await screen.findByRole('button', { name: '+ Add a version' }))
        const form = within(screen.getByText('New price').parentElement)
        await clicker.selectOptions(supplierBox(), 's2')
        await clicker.type(box(form, 'Supplier code'), 'M-4472')
        await clicker.type(box(form, 'Price per case (€)'), '11')
        await clicker.type(box(form, 'Units per case (KG)'), '5')
        await clicker.click(form.getByRole('button', { name: 'Add price' }))
        await waitFor(() => expect(written.some(w => w.how === 'insert' && w.table === 'product_supplier_prices')).toBe(true))
        expect(asked).toEqual([])
    })
})

// Where Point Campus keeps it, its own and nobody else's (his decision of 18
// October 2026). It used to be said on each version, the same at both.
describe('where it is kept here', () => {
    const keptBox = () => screen.findByLabelText('Kept at Point Campus in')

    it("is the product's own section until Point Campus says otherwise", async () => {
        open()
        expect(await keptBox()).toHaveValue('Cold Room')
    })

    // One place (his, 29 November 2026), with nothing to say a second.
    it("saves Point Campus's own as soon as it is changed", async () => {
        const clicker = userEvent.setup()
        open()
        await clicker.selectOptions(await keptBox(), 'Freezer')
        await waitFor(() => expect(written.filter(w => w.how === 'upsert')).toHaveLength(1))
        expect(written.filter(w => w.table === 'restaurant_kept_in')).toEqual([{
            table: 'restaurant_kept_in', how: 'upsert',
            row: { restaurant_id: 'r1', product_id: 'p1', section: 'Freezer' },
            options: { onConflict: 'restaurant_id,product_id' },
        }])
        expect(await screen.findByText(/Saved at/)).toBeInTheDocument()
        expect(screen.queryByText('Also kept in')).toBeNull()
    })

    // So it follows the product's section again if that changes.
    it("forgets Point Campus's own once it is back to the product's", async () => {
        tables.restaurant_kept_in = [{ restaurant_id: 'r1', product_id: 'p1', section: 'Freezer' }]
        const clicker = userEvent.setup()
        open()
        await waitFor(async () => expect(await keptBox()).toHaveValue('Freezer'))
        await clicker.selectOptions(await keptBox(), 'Cold Room')
        await waitFor(() => expect(written).toContainEqual({ table: 'restaurant_kept_in', how: 'delete' }))
    })
})

// One code is one version, so each version is a card and the sizes this
// restaurant buys it in sit inside it.
describe('the version cards', () => {
    const LISTED = { ...PEPPERS, recommends: 'versions' }
    const V1 = { id: 'v1', product_id: 'p1', supplier_id: 's1', supplier_code: '483508', name: 'Green Peppers 1x5 Kg', is_recommended: true, is_active: true, fallback_rank: null }
    const V2 = { id: 'v2', product_id: 'p1', supplier_id: 's2', supplier_code: 'M-4471', name: 'Peppers Musgrave', is_recommended: false, is_active: true, fallback_rank: null }
    const OFF = { id: 'v3', product_id: 'p1', supplier_id: 's2', supplier_code: 'M-0001', name: 'Old Peppers', is_recommended: false, is_active: false, fallback_rank: null }
    const cardOf = title => screen.getByText(title).closest('.rounded-xl')

    beforeEach(() => {
        tables.products = [LISTED]
        tables.product_versions = [OFF, V2, V1]
        tables.product_supplier_prices = [{ ...SYSCO, version_id: 'v1' }, { ...MUSGRAVE, version_id: 'v2' }]
        tables.cost_prices = [{ restaurant_id: 'r1', product_id: 'p1', price_per_unit: 2.3, version_id: 'v1', own_price_id: 'pr1', borrowed: false }]
    })

    it('puts each price under its own version, with the code', async () => {
        open()
        await screen.findByText('Peppers Musgrave')
        expect(within(cardOf('Green Peppers 1x5 Kg')).getByText('Case · 5 KG @ €11.50')).toBeInTheDocument()
        expect(within(cardOf('Green Peppers 1x5 Kg')).queryByText('Case · 5 KG @ €10.50')).toBeNull()
        expect(within(cardOf('Peppers Musgrave')).getByText('Case · 5 KG @ €10.50')).toBeInTheDocument()
        expect(within(cardOf('Peppers Musgrave')).getByText('code M-4471')).toBeInTheDocument()
    })

    it('says so when a version has no price here, and puts the switched off one last', async () => {
        open()
        const headings = await screen.findAllByText(/^(Green Peppers 1x5 Kg|Peppers Musgrave|Old Peppers)$/)
        expect(headings.map(h => h.textContent)).toEqual(['Green Peppers 1x5 Kg', 'Peppers Musgrave', 'Old Peppers'])
        const off = within(cardOf('Old Peppers'))
        expect(off.getByText('Not bought at Point Campus yet.')).toBeInTheDocument()
        expect(off.getByText('Switched off')).toBeInTheDocument()
        expect(off.getByRole('button', { name: '+ Add a price' })).toBeInTheDocument()
    })

    it('opens the price form with the supplier and code filled in and locked', async () => {
        const clicker = userEvent.setup()
        open()
        await screen.findByText('Peppers Musgrave')
        await clicker.click(within(cardOf('Peppers Musgrave')).getByRole('button', { name: '+ Another size' }))

        const form = within(screen.getByText('New price').parentElement)
        expect(supplierBox()).toHaveValue('s2')
        expect(supplierBox()).toBeDisabled()
        expect(box(form, 'Supplier code')).toHaveValue('M-4471')
        expect(box(form, 'Supplier code')).toHaveAttribute('readonly')

        await clicker.type(box(form, 'Price per case (€)'), '22')
        await clicker.type(box(form, 'Units per case (KG)'), '10')
        await clicker.click(form.getByRole('button', { name: 'Add price' }))
        await waitFor(() => expect(written.some(w => w.how === 'insert' && w.table === 'product_supplier_prices')).toBe(true))
        expect(written.find(w => w.table === 'product_supplier_prices').row)
            .toMatchObject({ supplier_id: 's2', supplier_code: 'M-4471', price_per_unit: 2.2 })
    })

    it('leaves the supplier and code free from + Add a version', async () => {
        const clicker = userEvent.setup()
        open()
        await clicker.click(await screen.findByRole('button', { name: '+ Add a version' }))
        expect(supplierBox()).not.toBeDisabled()
        expect(box(screen, 'Supplier code')).not.toHaveAttribute('readonly')
    })

    it('frees the boxes again for + Add a version after + Another size', async () => {
        const clicker = userEvent.setup()
        open()
        await screen.findByText('Peppers Musgrave')
        await clicker.click(within(cardOf('Peppers Musgrave')).getByRole('button', { name: '+ Another size' }))
        expect(supplierBox()).toBeDisabled()
        await clicker.click(screen.getByRole('button', { name: '+ Add a version' }))
        expect(supplierBox()).not.toBeDisabled()
        expect(supplierBox()).toHaveValue('')
        expect(box(screen, 'Supplier code')).not.toHaveAttribute('readonly')
    })

    it('leaves the code free on a version with none, so a supplier that needs one can still be saved', async () => {
        tables.product_versions = [V1, { ...V2, supplier_code: null, name: 'Peppers, no code' }]
        tables.product_supplier_prices = [{ ...SYSCO, version_id: 'v1' }]
        const clicker = userEvent.setup()
        open()
        await screen.findByText('Peppers, no code')
        await clicker.click(within(cardOf('Peppers, no code')).getByRole('button', { name: '+ Add a price' }))
        expect(supplierBox()).toBeDisabled()
        expect(supplierBox()).toHaveValue('s2')
        expect(box(screen, 'Supplier code')).not.toHaveAttribute('readonly')
    })

    it('offers no new size for a supplier the Hub no longer buys from', async () => {
        tables.suppliers = [...SUPPLIERS, { id: 's9', name: 'Gone Ltd', is_active: false }]
        tables.product_versions = [V1, { ...V2, id: 'v9', supplier_id: 's9', name: 'Peppers Gone' }]
        tables.product_supplier_prices = [{ ...SYSCO, version_id: 'v1' }]
        open()
        await screen.findByText('Peppers Gone')
        await screen.findByRole('button', { name: '+ Another size' })
        expect(within(cardOf('Peppers Gone')).queryByRole('button', { name: '+ Add a price' })).toBeNull()
    })

    it('says only whether recipes cost from a size, since the card says where the version stands', async () => {
        open()
        await screen.findByText('Peppers Musgrave')
        expect(within(cardOf('Green Peppers 1x5 Kg')).getAllByText('Recommended')).toHaveLength(1)
        expect(within(cardOf('Green Peppers 1x5 Kg')).getByText('★ Recipes cost from this')).toBeInTheDocument()
        expect(within(cardOf('Peppers Musgrave')).queryByText('Not recommended')).toBeNull()
    })

    it('says so when the versions will not load, rather than showing every price as Other prices', async () => {
        tables.fail = 'product_versions'
        open()
        expect(await screen.findByText(friendlyError({ message: 'versions would not load' }))).toBeInTheDocument()
    })

    it('shows a price that matches no version under Other prices', async () => {
        tables.product_supplier_prices = [{ ...SYSCO, version_id: 'v1' }, { ...MUSGRAVE, version_id: null }]
        open()
        await screen.findByText('Other prices')
        expect(within(cardOf('Other prices')).getByText('Case · 5 KG @ €10.50')).toBeInTheDocument()
    })

    it('links a store manager to the Recommended list', async () => {
        open()
        expect(await screen.findByRole('link', { name: 'See the Recommended list' })).toHaveAttribute('href', '/catalogue/recommended')
    })
})

// Two codes from one supplier that are one thing, joined by an owner (21
// October 2026).
describe('joining two versions that are one thing', () => {
    const SANTA = { id: 'v1', product_id: 'p1', supplier_id: 's1', supplier_code: '497870', name: 'Santa Maria flour tortilla wrap 12"', is_recommended: true, is_active: true, fallback_rank: null }
    const PLAIN = { id: 'v2', product_id: 'p1', supplier_id: 's1', supplier_code: '5013972', name: 'Flour plain wraps 12"', is_recommended: false, is_active: true, fallback_rank: 2 }
    const SHOP = { id: 'v3', product_id: 'p1', supplier_id: 's2', supplier_code: null, name: 'Tortillas from the shop', is_recommended: false, is_active: true, fallback_rank: null }
    const SAME = 'Same thing as another version'
    const cardOf = title => screen.getByText(title).closest('.rounded-xl')

    beforeEach(() => {
        role = 'owner'
        tables.products = [{ ...PEPPERS, recommends: 'versions' }]
        tables.product_versions = [SANTA, PLAIN, SHOP]
        tables.product_supplier_prices = []
    })

    async function press(clicker) {
        await screen.findByText('Flour plain wraps 12"')
        await clicker.click(within(cardOf('Flour plain wraps 12"')).getByRole('button', { name: SAME }))
        await clicker.click(screen.getByRole('button', { name: 'Santa Maria flour tortilla wrap 12" (497870)' }))
    }

    it('is offered to an owner, only between versions from one supplier', async () => {
        open()
        await screen.findByText('Flour plain wraps 12"')
        expect(within(cardOf('Santa Maria flour tortilla wrap 12"')).getByRole('button', { name: SAME })).toBeInTheDocument()
        expect(within(cardOf('Flour plain wraps 12"')).getByRole('button', { name: SAME })).toBeInTheDocument()
        expect(within(cardOf('Tortillas from the shop')).queryByRole('button', { name: SAME })).toBeNull()
    })

    it('is not offered to a store manager', async () => {
        role = 'store_manager'
        open()
        await screen.findByText('Flour plain wraps 12"')
        expect(screen.queryByRole('button', { name: SAME })).toBeNull()
    })

    it('sends an owner to this product on the Recommended list', async () => {
        open()
        expect(await screen.findByRole('link', { name: 'Change on the Recommended list' }))
            .toHaveAttribute('href', '/catalogue/recommended?product=p1')
    })

    it('asks first, then joins the one pressed into the one picked', async () => {
        const clicker = open()
        await press(clicker)
        expect(asked.at(-1).message)
            .toBe('Flour plain wraps 12" (5013972) joins Santa Maria flour tortilla wrap 12" (497870) and they are one version from now on, at every restaurant. This cannot be undone.')
        await waitFor(() => expect(written.filter(w => w.how === 'rpc')).toEqual([
            { table: 'merge_versions', how: 'rpc', row: { keep: 'v1', fold: 'v2' } },
        ]))
        expect(await screen.findByText('Flour plain wraps 12" (5013972) is part of Santa Maria flour tortilla wrap 12" now.')).toBeInTheDocument()
    })

    it('reads the versions again, so the one joined is gone from the page', async () => {
        const clicker = open()
        await screen.findByText('Flour plain wraps 12"')
        // What the database holds once merge_versions has run.
        afterRpc = () => { tables.product_versions = [SANTA, SHOP] }
        await press(clicker)
        await screen.findByText(/is part of/)
        await waitFor(() => expect(screen.queryByText('Flour plain wraps 12"')).toBeNull())
        expect(screen.getByText('Santa Maria flour tortilla wrap 12"')).toBeInTheDocument()
    })

    it('names every code a version goes by, on its card and on the join button', async () => {
        tables.version_codes = [{ version_id: 'v1', code: '497871' }]
        const clicker = userEvent.setup()
        open()
        await screen.findByText('code 497870, 497871')
        await clicker.click(within(cardOf('Flour plain wraps 12"')).getByRole('button', { name: SAME }))
        expect(screen.getByRole('button', { name: 'Santa Maria flour tortilla wrap 12" (497870, 497871)' })).toBeInTheDocument()
    })

    it('says why when the database refuses it, and joins nothing', async () => {
        rpcAnswer = { data: null, error: { message: 'The two codes have different allergens in the Hub. Make them the same on the Allergens page first' } }
        const clicker = open()
        await press(clicker)
        // In the card, beside the buttons, where an owner far down the page sees it.
        expect(await within(cardOf('Flour plain wraps 12"')).findByText(/different allergens in the Hub/)).toBeInTheDocument()
        expect(screen.queryByText(/is part of/)).toBeNull()
    })

    it('does nothing when the question is answered no', async () => {
        answer = false
        const clicker = open()
        await press(clicker)
        await waitFor(() => expect(asked).toHaveLength(1))
        expect(written.filter(w => w.how === 'rpc')).toEqual([])
    })
})
