// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import ReportPrices, { Spark } from './ReportPrices'
import { priceWeek } from '@/lib/invoiceReport'

// Prices and suppliers on the weekly report, from a real shape of week: the
// tomatoes got cheaper, the plain wraps came instead of the Santa Maria
// tortillas, the avocados are costed off an old price, and a credit came back
// with nothing logged.

const line = (code, product, date, perCase, units, over = {}) => ({
    id: `${code}-${date}`, invoice_id: `i-${date}`, supplier_code: code, product_id: product.id, products: product,
    price_id: over.priceId || null, raw_description: over.description || product.name.toUpperCase(),
    pack_size: over.pack || null, units_per_case: units, price_per_case: perCase, cases: 1, units: 0, line_no: 1,
    line_total: perCase, decision: 'matched',
    invoices: { id: `i-${date}`, invoice_number: `N${date}`, invoice_date: date, supplier_id: 's1', document_type: 'invoice', total_amount: perCase },
})

const TOMATOES = { id: 'tom', name: 'Tomatoes', unit: 'KG' }
const TORTILLA = { id: 'tor', name: 'Flour Tortilla (Burritos)', unit: 'Units' }
const AVOCADO = { id: 'avo', name: 'Avocado', unit: 'Units' }

const section = priceWeek({
    weekStart: '2026-09-13',
    weekEnd: '2026-09-19',
    lines: [
        line('T', TOMATOES, '2026-09-10', 11.75, 6),
        line('T', TOMATOES, '2026-09-17', 8.6, 6),
        line('497870', TORTILLA, '2026-09-14', 30.3, 100, { priceId: 'santa' }),
        line('5013972', TORTILLA, '2026-09-18', 33.03, 100, { priceId: 'plain', description: 'FLOUR PLAIN WRAPS' }),
        line('A18', AVOCADO, '2026-09-15', 23.29, 18, { priceId: 'avo' }),
    ],
    prices: [
        { id: 'santa', product_id: 'tor', supplier_id: 's1', supplier_code: '497870', price_per_case: 30.3, units_per_case: 100, price_per_unit: 0.303, is_preferred: true },
        { id: 'plain', product_id: 'tor', supplier_id: 's1', supplier_code: '5013972', price_per_case: 33.03, units_per_case: 100, price_per_unit: 0.3303, is_preferred: false },
        { id: 'avo', product_id: 'avo', supplier_id: 's1', supplier_code: 'A18', price_per_case: 16.5, units_per_case: 18, price_per_unit: 0.9167, is_preferred: true },
    ],
    codes: [],
    credits: [{
        id: 'c1', invoice_number: 'C45627172', invoice_date: '2026-09-15', total_amount: -9.27,
        credit_of_invoice_id: null, credit_reason: null, invoice_lines: [{ raw_description: 'RED ONIONS' }],
    }],
    documents: [
        { document_type: 'invoice', total_amount: 120, suppliers: { name: 'Sysco Ireland' }, invoice_lines: [{ count: 5 }] },
        { document_type: 'invoice', total_amount: 98.5, suppliers: { name: 'BWG Foodservice' }, invoice_lines: [{ count: 0 }] },
    ],
    threshold: 5,
    today: '2026-09-25',
    // Avocado toast, the one dish: the avocados put it 41% out.
    costPrices: [{ product_id: 'avo', price_per_unit: 0.9167 }],
    menu: {
        menuItems: [{ id: 'toast', name: 'Avocado toast', is_active: true, category_id: 'mains' }],
        categories: [{ id: 'mains', is_active: true }],
        components: [{ menu_item_id: 'toast', product_id: 'avo', quantity: 2 }],
        products: [{ id: 'avo', name: 'Avocado', is_mix: false, is_active: true }],
    },
})

function draw(over = {}) {
    const handlers = {
        onCostFrom: vi.fn(), onMakeUsual: vi.fn(), onRenumber: vi.fn(), onGiveReason: vi.fn(), onPutOnList: vi.fn(),
        onBuyBoth: vi.fn(),
    }
    render(<ReportPrices section={section} canDecide canEdit busy="" jobs={{ add: [], tick: [], reopen: [], relabel: [] }} {...handlers} {...over} />)
    return handlers
}

describe('prices and suppliers on the report', () => {
    // His, 7 October: the chart says how far back it goes.
    it('draws each price move with the first and last day under it', () => {
        draw()
        expect(screen.getByRole('img', { name: /^The price at each delivery from .+ to .+/ })).toBeInTheDocument()
    })

    // Read as at the end of the week, and today's prices moved on since.
    // His, 22 October 2026: the recipes, with the ingredients behind them.
    it('names the recipes out of line and what is behind each', () => {
        draw()
        const card = screen.getByRole('heading', { name: 'Recipes not costing what we pay' }).closest('div.rounded-lg')
        expect(card).toHaveTextContent('Avocado toast')
        expect(card).toHaveTextContent('+41.1% at what we pay')
        expect(card).toHaveTextContent('€1.83 a portion in recipes, €2.59 at what was paid')
        expect(card).toHaveTextContent('Avocado: €0.92 to €1.29 each, +€0.75 on the dish')
    })

    it('marks a mix recipe and costs it by its unit', () => {
        const recipesOff = [{
            kind: 'mix', id: 'g', name: 'Guacamole', unit: 'KG', was: 4.1, now: 5.2, change: 26.8,
            because: [{ productId: 'avo', name: 'Avocado', unit: 'each', costed: 0.9167, paid: 1.2939, effect: 1.1 }],
        }]
        draw({ section: { ...section, recipesOff } })
        expect(screen.getByText('Mix recipe')).toBeInTheDocument()
        expect(screen.getByText('€4.10 a kg in recipes, €5.20 at what was paid')).toBeInTheDocument()
    })

    it('says every recipe is within the threshold when none is out', () => {
        draw({ section: { ...section, recipesOff: [], recipes: [] } })
        expect(screen.getByText('Every dish and mix recipe is within 5% of what was last paid for its ingredients.')).toBeInTheDocument()
    })

    // A report sent before 22 October lists ingredients, and still reads so.
    it('says what recipes cost now and offers nothing to press for it', () => {
        const recipes = section.recipes.map(r => ({ ...r, since: { per: 1.2939, usual: true } }))
        draw({ section: { ...section, recipesOff: undefined, recipes } })
        expect(screen.getByText('Since this week, recipes cost it at €1.29 each.')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Cost from/ })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /usually buy both/ })).not.toBeInTheDocument()
    })

    it('opens with the four figures', () => {
        draw()
        expect(screen.getAllByText('Same product, new price').length).toBeGreaterThan(0)
        expect(screen.getAllByText('Not what we should be buying').length).toBeGreaterThan(0)
        expect(screen.getByText('Recipes out of line')).toBeInTheDocument()
        expect(screen.getAllByText('Came back').length).toBeGreaterThan(0)
    })

    // One row a kind, a chip a product: his choice for the page on 26
    // September, in place of sentences that ran three things to a line.
    it('sums the week up one row a kind, a chip a product', () => {
        draw()
        expect(screen.getByText('Cheaper, same code')).toBeInTheDocument()
        expect(screen.getByText('Not on the list')).toBeInTheDocument()
        expect(screen.getByText('Recipes off')).toBeInTheDocument()
        const tomatoes = screen.getAllByText(/^Tomatoes/).find(el => el.textContent.includes('%'))
        expect(tomatoes).toHaveTextContent('Tomatoes -27%')
    })

    // What was read first, and the typed totals under Not checked, each
    // supplier with its money and why (his design, 4 October).
    it('says first which suppliers it was read from, and lists the typed ones as not checked', () => {
        draw()
        const line = screen.getByText('Read from:').closest('p')
        expect(line).toHaveTextContent('Read from: Sysco Ireland (1 invoice).')
        expect(line).not.toHaveTextContent('typed in')
        const card = screen.getByText('Not checked').closest('div.rounded-lg')
        expect(card).toHaveTextContent('BWG Foodservice')
        expect(card).toHaveTextContent('not read line by line yet')
    })

    // Layout D: each product with what was bought beside what the brand
    // recommends, and what is waiting on a review under it.
    // A report sent before "Not what we should be buying" keeps this card.
    it('sets what was bought beside what the brand recommends', () => {
        draw({
            section: {
                ...section,
                offList: undefined,
                notRecommended: [{
                    name: 'Flour Tortilla (Burritos)', unit: 'each', cases: 3, money: 99.09, others: 1,
                    bought: { name: 'Plain wraps 12"', per: 0.3303 },
                    recommended: { name: 'Santa Maria wrap 12"', per: null },
                }],
                waiting: [{ name: 'Corn Tortilla 6 inch', cases: 1, loose: 0, money: 41.8, sent: '2026-09-18' }],
                totals: { ...section.totals, waiting: 41.8 },
            },
        })
        const brand = screen.getByText('Not as the brand recommends').closest('div.rounded-lg')
        expect(brand).toHaveTextContent('3 cases, €99.09')
        expect(brand).toHaveTextContent('BoughtPlain wraps 12"€0.33 each')
        expect(brand).toHaveTextContent('RecommendedSanta Maria wrap 12"No price hereand 1 more recommended')
        const waiting = screen.getByText('Waiting on a review').closest('div.rounded-lg')
        expect(waiting).toHaveTextContent('1 case, sent Fri 18 Sept')
        expect(waiting).toHaveTextContent('€41.80')
    })

    it('says when everything bought was what the brand recommends', () => {
        draw({ section: { ...section, offList: undefined, notRecommended: [] } })
        expect(screen.getByText('Everything bought was what the brand recommends.')).toBeInTheDocument()
    })

    // A report sent before Not checked existed still says it all in one line.
    it('keeps the whole line on a report sent before', () => {
        const { notChecked, ...before } = section
        expect(notChecked).toBeDefined()
        render(<ReportPrices section={before} />)
        expect(screen.getByText('Read from:').closest('p')).toHaveTextContent('BWG Foodservice was typed in as a total')
    })

    it('says under a price move how many came at the new price and what each one came to', () => {
        draw()
        expect(screen.getByText('1 case, €3.15 less each')).toBeInTheDocument()
    })

    it('puts what needs deciding on top, with a button for each', () => {
        const handlers = draw()
        expect(screen.getByText('2 things to decide')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /Cost from €1.29 each/ }))
        expect(handlers.onCostFrom).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'recipe', name: 'Avocado' }), 'recipe:avo:A18:cost',
        )
    })

    // A label only: it waits until a reason is picked.
    it('gives a credit its reason only once one is picked', () => {
        const handlers = draw()
        const give = screen.getByRole('button', { name: 'Give the reason' })
        expect(give).toBeDisabled()
        fireEvent.change(screen.getByLabelText('Why it came back'), { target: { value: 'not_delivered' } })
        fireEvent.click(give)
        expect(handlers.onGiveReason).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'c1' }), 'not_delivered', 'reason:c1::reason',
        )
    })

    // A report that has gone out, or somebody who cannot change it, reads the
    // same week with nothing to press.
    it('has no decisions on a report that has gone out', () => {
        draw({ canDecide: false })
        expect(screen.queryByText(/to decide/)).toBeNull()
        expect(screen.queryByRole('button', { name: /Cost from/ })).toBeNull()
    })

    it('lists the credit that came back with no reason logged', () => {
        draw({ canDecide: false })
        expect(screen.getAllByText('No reason logged').length).toBeGreaterThan(0)
    })

    it('puts what is still owed on the support list', () => {
        const owing = priceWeek({
            weekStart: '2026-09-13', weekEnd: '2026-09-19',
            claims: [{ id: 'k1', what: 'Bowls charged 49.73', kind: 'price', amount: 24.75, credited_amount: 0, status: 'open', raised_on: '2026-09-14' }],
        })
        const jobs = { add: [{ kind: 'action', key: 'claim:k1' }], tick: [], reopen: [], relabel: [] }
        const handlers = draw({ section: owing, jobs })
        fireEvent.click(screen.getByRole('button', { name: 'Put these on the support list' }))
        expect(handlers.onPutOnList).toHaveBeenCalledWith(jobs)
    })

    // Crossed off when they said no and asked again, or its money moved: the
    // same button puts it back and brings its words up to date.
    it('offers to put back a job crossed off and to update one whose money moved', () => {
        const owing = priceWeek({
            weekStart: '2026-09-13', weekEnd: '2026-09-19',
            claims: [{ id: 'k1', what: 'Bowls charged 49.73', kind: 'price', amount: 24.75, credited_amount: 0, status: 'open', raised_on: '2026-09-14' }],
        })
        const jobs = {
            add: [], tick: [],
            reopen: [{ id: 'a1', patch: { done_on: null } }],
            relabel: [{ id: 'a2', patch: { label: 'Chase the credit for Bowls charged 49.73 (price query) (24.75)' } }],
        }
        const handlers = draw({ section: owing, jobs })
        expect(screen.getByText('1 to put back')).toBeInTheDocument()
        expect(screen.getByText('1 to update')).toBeInTheDocument()
        // Nothing to add, so it does not say it puts anything on.
        expect(screen.queryByRole('button', { name: 'Put these on the support list' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Update the support list' }))
        expect(handlers.onPutOnList).toHaveBeenCalledWith(jobs)
    })

    // Something else needs words, and there are none here.
    it('does not offer something else as the reason for a credit', () => {
        draw()
        const options = [...screen.getByLabelText('Why it came back').querySelectorAll('option')].map(o => o.value)
        expect(options).toContain('not_delivered')
        expect(options).not.toContain('something_else')
    })

    // A report sent before "Not what we should be buying" (19 October 2026)
    // still draws its switches, and a sent report decides nothing.
    it("draws a sent report's switches, with nothing to press", () => {
        const sent = {
            ...section,
            offList: undefined,
            switches: [{
                productId: 'tor', name: 'Flour Tortilla (Burritos)', code: '5013972', bought: 'Flour Plain Wraps',
                on: '2026-09-18', invoice: 'N2026-09-18', deliveries: 1, usualPer: 0.303, per: 0.3303, unit: 'each',
                usualFrom: 'delivery', change: 9, effect: 2.73, cannot: false, ownPriceId: 'plain', usualPriceId: 'santa',
            }],
            totals: { ...section.totals, switches: 2.73 },
        }
        draw({ section: sent })
        expect(screen.getAllByText('Bought as something else').length).toBeGreaterThan(0)
        expect(screen.queryByText('Not what we should be buying')).toBeNull()
        expect(screen.queryByRole('button', { name: 'Same thing, we usually buy both' })).toBeNull()
    })

    it('does not offer it on a report that has gone out', () => {
        draw({ canDecide: false })
        expect(screen.queryByRole('button', { name: 'Same thing, we usually buy both' })).toBeNull()
    })

    // A claim on a delivery whose report had already gone out comes off the
    // first week still open (his decision of 1 October). The week it lands in
    // says which delivery it is from, or its food cost is lower for no reason
    // anybody reading it could see.
    it('says when a claim taken off this week is from an earlier delivery', () => {
        const later = priceWeek({
            weekStart: '2026-09-13', weekEnd: '2026-09-19',
            claims: [{
                id: 'k2', what: 'COKE ZERO 24X330ML', kind: 'short', amount: 22.34, credited_amount: 22.34,
                status: 'settled', raised_on: '2026-09-11', counted_week: '2026-09-13', invoice_id: 'i0',
            }],
            invoices: [{ id: 'i0', invoice_date: '2026-09-11' }],
        })
        draw({ section: later })
        expect(screen.getAllByText('From an earlier week').length).toBeGreaterThan(0)
        expect(screen.getByText('From the delivery in the week of 6 Sept')).toBeInTheDocument()
        expect(screen.getByText('€22.34 off for an earlier week')).toBeInTheDocument()
    })

    it('draws nothing when there is no section to draw', () => {
        const { container } = render(<ReportPrices section={null} />)
        expect(container).toBeEmptyDOMElement()
    })

    // His question, 27 October 2026: was it this week's buying against an
    // older week's? It is the same average week priced twice, and says so.
    it('prices the same average week at two dates, a line each', () => {
        const usualShop = {
            weeks: 12, compare: 8, since: '2026-08-29',
            groups: [{
                group: 'food', label: 'Food', now: 1133.01, was: 1129.62, money: 3.39, change: 0.3, products: 48,
                series: [['2026-08-29', 1129.62], ['2026-10-24', 1133.01]], movers: [],
            }],
        }
        draw({ section: { ...section, usualShop } })
        expect(screen.getByText('Our average week of buying: the same quantities priced at two dates, so only prices move it')).toBeInTheDocument()
        expect(screen.getByText('At 29 Aug prices: €1,129.62')).toBeInTheDocument()
        expect(screen.getByText("At this week's prices: €1,133.01")).toBeInTheDocument()
        expect(screen.getByText('48 products, averaged over the last 12 weeks')).toBeInTheDocument()
    })
})

// His screenshots, 15 October: two deliveries four weeks apart were drawn
// one step apart like any other two, and the chart was a small mark in a wide
// column. Points now sit by date across the width.
describe('the price chart', () => {
    it('places each delivery by its date, not one step per delivery', () => {
        const { container } = render(<Spark series={[['2026-09-12', 13.41, 0], ['2026-09-19', 13.41, 0], ['2026-10-10', 9.66, 1]]} down />)
        const xs = [...container.querySelectorAll('circle')].map(c => Number(c.getAttribute('cx')))
        // A week is a quarter of the four weeks, not half the width.
        expect((xs[1] - xs[0]) / (xs[2] - xs[0])).toBeCloseTo(7 / 28, 2)
    })

    it('fills its column, up to a sensible width', () => {
        const { container } = render(<Spark series={[['2026-09-12', 13.41, 0], ['2026-10-09', 9.66, 1]]} down />)
        expect(container.firstChild).toHaveClass('w-full', 'max-w-[360px]')
    })
})

// The card that took the place of the two about switching (his decision 5 of
// 18 October 2026): what was bought instead of the Recommended list.
describe('not what we should be buying', () => {
    const offSection = priceWeek({
        weekStart: '2026-09-13',
        weekEnd: '2026-09-19',
        lines: [
            line('497870', TORTILLA, '2026-09-14', 30.3, 100, { priceId: 'santa' }),
            line('5013972', TORTILLA, '2026-09-18', 33.03, 100, { priceId: 'plain', description: 'FLOUR PLAIN WRAPS' }),
        ],
        prices: [
            { id: 'santa', product_id: 'tor', supplier_id: 's1', supplier_code: '497870', price_per_case: 30.3, units_per_case: 100, price_per_unit: 0.303, is_preferred: true, version_id: 'v-santa' },
            { id: 'plain', product_id: 'tor', supplier_id: 's1', supplier_code: '5013972', price_per_case: 33.03, units_per_case: 100, price_per_unit: 0.3303, is_preferred: false, version_id: 'v-plain' },
        ],
        codes: [],
        versions: [
            { id: 'v-santa', product_id: 'tor', name: 'Santa Maria wrap 12"', supplier_code: '497870', is_recommended: true, is_active: true, suppliers: { name: 'Sysco Ireland' } },
            { id: 'v-plain', product_id: 'tor', name: 'Plain wraps 12"', supplier_code: '5013972', is_recommended: false, is_active: true, suppliers: { name: 'Sysco Ireland' } },
        ],
        costPrices: [{ product_id: 'tor', price_per_unit: 0.303, borrowed: true }],
        menu: {
            menuItems: [{ id: 'burrito', name: 'Chicken Burrito', is_active: true, category_id: 'mains' }],
            categories: [{ id: 'mains', is_active: true }],
            components: [{ menu_item_id: 'burrito', product_id: 'tor', quantity: 1 }],
            products: [{ id: 'tor', is_mix: false, is_active: true }],
        },
        threshold: 5,
        today: '2026-09-25',
    })

    it('says on top what it came to, how many products and how many dishes went over', () => {
        draw({ section: offSection })
        expect(screen.getAllByText('Not what we should be buying').length).toBeGreaterThan(0)
        expect(screen.getByText('1 product, 1 dish over 5%')).toBeInTheDocument()
        expect(screen.queryByText('Bought as something else')).toBeNull()
    })

    it('sets what was bought beside the recommended ones, with the dishes it pushed over', () => {
        draw({ section: offSection })
        expect(screen.getByText('Plain wraps 12"')).toBeInTheDocument()
        expect(screen.getByText('Santa Maria wrap 12"')).toBeInTheDocument()
        expect(screen.getByText(/Recipes cost it at €0\.30 each, the other restaurant's price/)).toBeInTheDocument()
        expect(screen.getByText(/Chicken Burrito: €0\.30 to €0\.33/)).toBeInTheDocument()
    })

    // Not what the switches card offered: a product on the list is not
    // grouped by hand, the owners say on the Recommended list.
    it('offers nothing to press on it', () => {
        draw({ section: offSection })
        expect(screen.queryByRole('button', { name: 'Same thing, we usually buy both' })).toBeNull()
    })
})

// Another supplier (14 December 2026): the week of 6 December at Point Campus,
// Coca Cola cans at Sysco Ireland, the usual supplier, and four cases at
// Conaty, three Conaty deliveries in a row.
describe('another supplier', () => {
    const COKE = { id: 'coke', name: 'Coca Cola cans', unit: 'Units', recommends: 'any' }
    const from = (supplier, name, over) => {
        const l = line(over.code, COKE, over.date, over.perCase, 24, { priceId: over.priceId, pack: '24X330 ML' })
        return {
            ...l, id: `${over.code}-${over.date}`, cases: over.cases || 1, line_total: over.perCase * (over.cases || 1),
            invoices: { ...l.invoices, id: `i-${over.number}`, invoice_number: over.number, supplier_id: supplier, suppliers: { name } },
            invoice_id: `i-${over.number}`,
        }
    }
    const sysco = date => from('s1', 'Sysco Ireland', { code: '483149', date, perCase: 17.61, priceId: 'coke-s', number: 'S1' })
    const conaty = (date, number, cases = 1) => from('s3', 'Conaty', { code: '02003383', date, perCase: 15.14, priceId: 'coke-c', number, cases })
    const base = {
        weekStart: '2026-12-06',
        weekEnd: '2026-12-12',
        prices: [
            { id: 'coke-s', product_id: 'coke', supplier_id: 's1', supplier_code: '483149', price_per_case: 17.61, units_per_case: 24, price_per_unit: 0.7338, is_preferred: true },
            { id: 'coke-c', product_id: 'coke', supplier_id: 's3', supplier_code: '02003383', price_per_case: 15.14, units_per_case: 24, price_per_unit: 0.6308, is_preferred: false },
        ],
        codes: [
            { id: 'k1', supplier_id: 's1', supplier_code: '483149', price_id: 'coke-s', ignored: false },
            { id: 'k2', supplier_id: 's3', supplier_code: '02003383', price_id: 'coke-c', ignored: false, last_description: 'COCA COLA CANS 330ML X 24 DRS' },
        ],
        suppliers: [{ id: 's1', name: 'Sysco Ireland' }, { id: 's3', name: 'Conaty' }],
        threshold: 5,
        today: '2026-12-13',
    }
    const once = priceWeek({ ...base, lines: [sysco('2026-11-20'), conaty('2026-12-07', 'T25605', 4)] })
    const row = once.elsewhere[0]

    it('draws the card under Same product, new price, built the same way', () => {
        draw({ section: once })
        const headings = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)
        expect(headings.indexOf('Same product, another supplier')).toBe(headings.indexOf('Same product, new price') + 1)
        const card = screen.getByRole('heading', { name: 'Same product, another supplier' }).closest('div.rounded-lg')
        expect(card).toHaveTextContent('Against the last delivery from the usual supplier')
        expect(card).toHaveTextContent('Coca Cola cans')
        expect(card).toHaveTextContent('From Conaty, usually Sysco Ireland')
        expect(card).toHaveTextContent('code 02003383 \u00b7 7 Dec, T25605')
        expect(card).toHaveTextContent('Sysco Ireland €0.73 to Conaty €0.63 each')
        expect(card).toHaveTextContent('-14.0%')
        expect(card).toHaveTextContent('-€9.88')
        expect(card).toHaveTextContent('4 cases, €2.47 less each')
        expect(card.querySelector('svg')).not.toBeNull()
    })

    // His decision: four figures, as today.
    it('keeps the four figures and adds no tile', () => {
        draw({ section: once })
        expect(screen.queryByText('Another supplier')).toBeNull()
        expect(document.querySelectorAll('.lg\\:grid-cols-4 > div')).toHaveLength(4)
    })

    it('has a row in the week in short, a chip a product, with its money', () => {
        draw({ section: once })
        const label = screen.getByText('Cheaper, another supplier')
        const short = label.closest('div.grid')
        expect(short).toHaveTextContent('Coca Cola cans -14%')
        expect(short).toHaveTextContent('-€9.88')
        expect(short).toHaveTextContent('against the usual supplier')
    })

    it('says only Another supplier when some are dearer', () => {
        const mixed = { ...once, elsewhere: [row, { ...row, key: 'x', name: 'Paprika', change: 12.9, up: true, effect: 2.45 }], totals: { ...once.totals, elsewhereUp: 1, elsewhereDown: 1, elsewhere: -7.43 } }
        draw({ section: mixed })
        expect(screen.getByText('Another supplier')).toBeInTheDocument()
        expect(screen.getByText(/Paprika/, { selector: 'span' })).toHaveTextContent('Paprika +13%')
    })

    it('says why one cannot be compared and gives no money', () => {
        const cannot = { ...once, elsewhere: [{ ...row, cannot: true, why: 'pack', change: null, effect: 0, split: '' }], totals: { ...once.totals, elsewhere: 0, elsewhereDown: 0 } }
        draw({ section: cannot })
        const card = screen.getByRole('heading', { name: 'Same product, another supplier' }).closest('div.rounded-lg')
        expect(card).toHaveTextContent('Cannot be compared. The invoice does not say how many are in a case, so there is no price for one.')
        expect(card).toHaveTextContent('Cannot compare')
    })

    it('lists it in the ledger of every line', () => {
        draw({ section: once })
        const table = screen.getByText('Every line this week').closest('details')
        expect(table).toHaveTextContent('Same product, another supplier')
        expect(table).toHaveTextContent('from Conaty, code 02003383, 7 Dec T25605')
    })

    // A report sent before has no such section: nothing is drawn for it.
    it('draws nothing for a report frozen before it', () => {
        const old = { ...once, usualShop: { ...once.usualShop, groups: once.usualShop.groups.map(g => ({ ...g, elsewhere: null })) } }
        delete old.elsewhere
        draw({ section: old })
        expect(screen.queryByRole('heading', { name: 'Same product, another supplier' })).toBeNull()
        expect(screen.queryByText('Cheaper, another supplier')).toBeNull()
        expect(screen.queryByText('From buying at another supplier:')).toBeNull()
        // And a week with nothing bought elsewhere draws no empty card either.
        cleanup()
        draw({ section: { ...once, elsewhere: [] } })
        expect(screen.queryByRole('heading', { name: 'Same product, another supplier' })).toBeNull()
    })

    describe('making it the usual one', () => {
        const three = priceWeek({
            ...base,
            lines: [sysco('2026-11-20'), conaty('2026-11-27', 'T1'), conaty('2026-12-02', 'T2'), conaty('2026-12-07', 'T3')],
        })

        it('names both suppliers, both prices and what a week is worth', () => {
            draw({ section: three })
            const words = screen.getByText(/The last three deliveries were from Conaty/).closest('p')
            expect(words).toHaveTextContent(
                'Coca Cola cans. The last three deliveries were from Conaty (Coca Cola Cans, code 02003383), '
                + 'not Sysco Ireland, where recipes cost it from. Conaty charges €0.63 each and Sysco Ireland €0.73, about €',
            )
            expect(words).toHaveTextContent(/a week less at what we usually buy\. Is it the usual one now\?/)
            expect(screen.getByRole('button', { name: 'Make it the usual one' })).toBeInTheDocument()
        })

        it('keeps the old words for another version from the same supplier', () => {
            const same = { ...three, suggestions: three.suggestions.map(s => ({ ...s, usualSupplier: s.supplier })) }
            draw({ section: same })
            expect(screen.getByText(/Is it the usual one now\? The Hub has it at/)).toBeInTheDocument()
        })
    })

    it('sets "from Conaty" beside what Not what we should be buying came to', () => {
        const wraps = {
            ...once,
            offList: [{
                productId: 'tor', name: 'Santa Maria 12\'\' wraps', unit: 'each', money: 56, change: -12.5, extra: -8, costed: 0.32, borrowed: false,
                from: 'Conaty', quiet: false, dishes: [],
                bought: [{ name: 'AMBIENT 12\'\' SANTA MARIA TORTILLA WRAP X 100', supplier: 'Conaty', code: '00104112', cases: 2, loose: 0, per: 0.28, fallback: null }],
                recommended: [{ name: 'Santa Maria 12\'\' tortilla wraps', supplier: 'Sysco Ireland', code: '4400121' }],
            }],
            totals: { ...once.totals, offList: -8, offListCount: 1 },
        }
        draw({ section: wraps })
        expect(screen.getByText('€56.00 this week, from Conaty, -12.5% a unit against the list')).toBeInTheDocument()
    })

    it('puts the saving after a move in Our usual shop, under the most of it line', () => {
        const shop = {
            weeks: 12, compare: 8, since: '2026-10-11',
            groups: [{
                group: 'food', label: 'Food', now: 3253.1, was: 3284.5, money: -31.4, change: -1, products: 148,
                series: [['2026-10-11', 3284.5], ['2026-12-06', 3253.1]], movers: [{ name: 'Coca Cola cans', money: -8.9 }],
                elsewhere: { money: -19.11, names: ['Coca Cola cans', 'Coca Cola Zero cans'], words: '€19.11 a week less (Coca Cola cans, Coca Cola Zero cans)' },
            }],
        }
        draw({ section: { ...once, usualShop: shop } })
        const card = screen.getByRole('heading', { name: 'Our usual shop' }).closest('div.rounded-lg')
        expect(card).toHaveTextContent('From buying at another supplier: €19.11 a week less (Coca Cola cans, Coca Cola Zero cans)')
        const [most, away] = [...card.querySelectorAll('p')].filter(p => /Most of it|From buying/.test(p.textContent))
        expect(most.compareDocumentPosition(away) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})

describe('the shop line about another supplier sits under the most of it line', () => {
    it('is drawn after it, each paragraph found by its words', () => {
        const shop = {
            weeks: 12, compare: 8, since: '2026-10-11',
            groups: [{
                group: 'food', label: 'Food', now: 3253.1, was: 3284.5, money: -31.4, change: -1, products: 148,
                series: [['2026-10-11', 3284.5], ['2026-12-06', 3253.1]], movers: [{ name: 'Coca Cola cans', money: -8.9 }],
                elsewhere: { money: -19.11, names: ['Coca Cola cans'], words: '€19.11 a week less (Coca Cola cans)' },
            }],
        }
        draw({ section: { ...section, usualShop: shop } })
        const card = screen.getByRole('heading', { name: 'Our usual shop' }).closest('div.rounded-lg')
        const ps = [...card.querySelectorAll('p')]
        const most = ps.find(p => p.textContent.startsWith('Most of it'))
        const away = ps.find(p => p.textContent.startsWith('From buying at another supplier'))
        expect(most.compareDocumentPosition(away) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})
