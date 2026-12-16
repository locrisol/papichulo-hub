import { describe, it, expect } from 'vitest'
import {
    PRODUCT_LINE, MOST_SUPPLIERS, PRICE_RANGES,
    pointsFromLines, pointsFromEvents, seriesFor, rangesFor, defaultRange,
    stepCorners, withinWindow, priceScale, costedEvents, withCostToday,
} from '@/lib/priceHistory'
import { daysBetween } from '@/lib/dates'
import { FIXED_SUPPLIERS, OTHER_SUPPLIER_COLOURS, OTHER_SUPPLIER_GREY } from '@/lib/supplierColours'
import { rankSuppliers } from '@/lib/reportCharts'

function line(date, perUnit, over = {}) {
    return {
        unit_price: perUnit,
        invoices: {
            invoice_date: date,
            supplier_id: 's1',
            invoice_number: `INV${date.replace(/-/g, '')}`,
            document_type: 'invoice',
            ...over,
        },
    }
}

const SUPPLIERS = [
    { id: 's1', name: 'Test Supplier' },
    { id: 's2', name: 'Another Supplier' },
    { id: 's3', name: 'A Third' },
    { id: 's4', name: 'A Fourth' },
]

describe('the colours', () => {
    // Checked against the seven supplier colours: the closest pair stays as far
    // apart as with the seven alone, and it is well over 7 to 1 against white.
    it('makes the product line charcoal and at most three suppliers', () => {
        expect(PRODUCT_LINE).toBe('#222222')
        expect(MOST_SUPPLIERS).toBe(3)
        const all = [...FIXED_SUPPLIERS.map(f => f.colour), ...OTHER_SUPPLIER_COLOURS, OTHER_SUPPLIER_GREY]
        expect(all).not.toContain(PRODUCT_LINE)
    })
})

describe('what each supplier charged', () => {
    it('reads a point off every invoice line', () => {
        const points = pointsFromLines([line('2026-08-23', 3.03), line('2026-09-14', 3.21)])
        expect(points.get('s1').map(p => p.value)).toEqual([3.03, 3.21])
        expect(points.get('s1')[0].real).toBe(true)
    })

    // A credit carries the same price as the invoice it reverses and it is not
    // a purchase, so a marker on that day would say something untrue.
    it('leaves a credit note out', () => {
        const points = pointsFromLines([
            line('2026-08-23', 3.03),
            line('2026-08-27', 3.03, { document_type: 'credit' }),
        ])
        expect(points.get('s1')).toHaveLength(1)
    })

    // Two deliveries in a day is normal. The later one says what the price is.
    it('keeps one point a day', () => {
        const points = pointsFromLines([line('2026-08-23', 3.03), line('2026-08-23', 3.1)])
        expect(points.get('s1')).toEqual([
            expect.objectContaining({ date: '2026-08-23', value: 3.1 }),
        ])
    })

    it('leaves out a line whose pack size could not be read', () => {
        expect(pointsFromLines([line('2026-08-23', null)]).size).toBe(0)
    })

    it('keeps the suppliers apart', () => {
        const points = pointsFromLines([
            line('2026-08-23', 3.03),
            line('2026-08-24', 2.85, { supplier_id: 's2' }),
        ])
        expect([...points.keys()]).toEqual(['s1', 's2'])
    })
})

describe('what the Hub costs from', () => {
    // The only series that knows about a change of supplier, because that is a
    // decision and no document is ever sent about one.
    it('reads the events, whatever moved them', () => {
        const points = pointsFromEvents([
            { at: '2026-08-23T10:00:00Z', price_per_unit: 3.03, reason: 'invoice' },
            { at: '2026-09-01T10:00:00Z', price_per_unit: 2.85, reason: 'preferred_moved' },
        ])
        expect(points.map(p => p.value)).toEqual([3.03, 2.85])
    })

    // A price somebody typed is real and cannot be opened and looked at, so it
    // is drawn differently rather than dressed up as a document.
    it('marks the ones with no document behind them', () => {
        const points = pointsFromEvents([
            { at: '2026-08-23T10:00:00Z', price_per_unit: 3.03, reason: 'by_hand' },
            { at: '2026-09-01T10:00:00Z', price_per_unit: 3.21, reason: 'invoice' },
        ])
        expect(points.map(p => p.real)).toEqual([false, true])
    })

    // Half past midnight here is still the evening before in UTC, and cutting
    // the date off the stored time drew the price a day early.
    it('puts a price on the day it was typed here', () => {
        const points = pointsFromEvents([
            { at: new Date(2026, 8, 1, 0, 30).toISOString(), price_per_unit: 3.21, reason: 'by_hand' },
        ])
        expect(points.map(p => p.date)).toEqual(['2026-09-01'])
    })

    it('skips an event with no time on it', () => {
        expect(pointsFromEvents([{ at: null, price_per_unit: 3.21, reason: 'by_hand' }])).toEqual([])
    })
})

// What recipes cost it at, and nothing else (21 October 2026).
describe('the line recipes cost from', () => {
    // A cheaper version bought once wrote an invoice event on its own row,
    // and drew the line down to a price no recipe used.
    it('follows only the row recipes were costing from at the time', () => {
        const kept = costedEvents([
            { at: '2026-08-01T10:00:00Z', price_per_unit: 2.67, reason: 'created', price_id: 'dear' },
            { at: '2026-08-10T10:00:00Z', price_per_unit: 2.59, reason: 'invoice', price_id: 'cheap' },
            { at: '2026-08-20T10:00:00Z', price_per_unit: 2.7, reason: 'invoice', price_id: 'dear' },
            { at: '2026-09-01T10:00:00Z', price_per_unit: 2.59, reason: 'preferred_moved', price_id: 'cheap' },
            { at: '2026-09-05T10:00:00Z', price_per_unit: 2.61, reason: 'invoice', price_id: 'cheap' },
        ])
        expect(kept.map(e => e.price_per_unit)).toEqual([2.67, 2.7, 2.59, 2.61])
    })

    it('keeps everything before the first choice of row', () => {
        const all = [{ at: '2026-08-10T10:00:00Z', price_per_unit: 2.59, reason: 'invoice', price_id: 'x' }]
        expect(costedEvents(all)).toEqual(all)
    })

    // A change on the Recommended list, or the other restaurant's price,
    // moves the cost with no event here.
    it('ends at what recipes cost it at today', () => {
        const points = [{ date: '2026-09-01', value: 2.67, reason: 'invoice', real: true }]
        expect(withCostToday(points, '2026-10-21', 2.59)).toEqual([
            ...points, { date: '2026-10-21', value: 2.59, reason: 'now', real: false },
        ])
        expect(withCostToday(points, '2026-10-21', 2.67)).toEqual(points)
        expect(withCostToday([], '2026-10-21', 2.8)).toEqual([{ date: '2026-10-21', value: 2.8, reason: 'now', real: false }])
        expect(withCostToday(points, '2026-10-21', null)).toEqual(points)
    })
})

describe('the lines the chart draws', () => {
    const lines = [
        line('2026-09-14', 3.21),
        line('2026-09-13', 2.85, { supplier_id: 's2' }),
        line('2026-09-12', 3.0, { supplier_id: 's3' }),
        line('2026-01-04', 3.5, { supplier_id: 's4' }),
    ]

    // None of these four names has a colour of its own, so they take purple,
    // then teal, then grey, in the order they invoiced.
    it('gives suppliers with no colour of their own purple, teal, then grey', () => {
        const series = seriesFor({ lines, events: [], suppliers: SUPPLIERS })
        expect(series.suppliers.map(s => s.colour)).toEqual(['#7B3D7E', '#008C8F', '#6A6B6B'])
        const two = seriesFor({ lines: lines.slice(0, 2), events: [], suppliers: SUPPLIERS })
        expect(two.suppliers.map(s => s.colour)).toEqual(['#7B3D7E', '#008C8F'])
    })

    it('draws the four named suppliers in their own colours', () => {
        const names = [
            { id: 'a', name: 'Sysco Ireland' }, { id: 'b', name: 'Henderson Foodservice' },
            { id: 'c', name: 'Conaty' }, { id: 'd', name: 'Deli Meats Ireland' },
        ]
        const colourOf = ids => Object.fromEntries(seriesFor({
            lines: ids.map((id, i) => line('2026-12-0' + (9 - i), 1, { supplier_id: id })),
            events: [], suppliers: names,
        }).suppliers.map(s => [s.name, s.colour]))
        expect(colourOf(['a', 'b', 'c'])).toEqual({
            'Sysco Ireland': '#2060AF', 'Henderson Foodservice': '#2E7C34', Conaty: '#D97800',
        })
        expect(colourOf(['d', 'a'])).toEqual({ 'Deli Meats Ireland': '#D1312B', 'Sysco Ireland': '#2060AF' })
    })

    it('lets the more recent of two matching suppliers wear the colour', () => {
        const names = [{ id: 'a', name: 'Sysco Ireland' }, { id: 'b', name: 'Sysco Cork' }]
        const drawn = seriesFor({
            lines: [line('2026-12-07', 1, { supplier_id: 'b' }), line('2026-12-06', 1, { supplier_id: 'a' })],
            events: [], suppliers: names,
        }).suppliers
        expect(drawn.map(s => s.colour)).toEqual(['#2060AF', '#7B3D7E'])
    })

    it('puts every ordinary supplier after the fixed ones in the free colours', () => {
        const names = [{ id: 'a', name: 'Sysco Ireland' }, ...SUPPLIERS]
        const drawn = seriesFor({
            lines: [
                line('2026-12-07', 1, { supplier_id: 's1' }), line('2026-12-06', 1, { supplier_id: 'a' }),
                line('2026-12-05', 1, { supplier_id: 's2' }),
            ],
            events: [], suppliers: names,
        }).suppliers
        expect(drawn.map(s => s.colour)).toEqual(['#7B3D7E', '#2060AF', '#008C8F'])
    })

    it('gives the four the same colours as the report chart, with others about', () => {
        const names = [{ id: 'h', name: 'Henderson Foodservice' }, { id: 'x', name: 'Keelings' }, { id: 's', name: 'Sysco Ireland' }]
        const onPrice = seriesFor({
            lines: [
                line('2026-12-07', 1, { supplier_id: 'h' }), line('2026-12-06', 1, { supplier_id: 'x' }),
                line('2026-12-05', 1, { supplier_id: 's' }),
            ],
            events: [], suppliers: names,
        }).suppliers
        const pool = names.map(n => ({ id: n.id, key: `sp_${n.id}`, label: n.name }))
        const onReport = rankSuppliers([{ sp_h: 10, sp_x: 500, sp_s: 20 }], pool).series
        for (const id of ['h', 's']) {
            expect(onPrice.find(s => s.id === id).colour).toBe(onReport.find(s => s.key === `sp_${id}`).colour)
        }
        expect(onPrice.find(s => s.id === 's').colour).toBe('#2060AF')
        expect(onPrice.find(s => s.id === 'h').colour).toBe('#2E7C34')
    })

    it('keeps the product line apart from every supplier colour', () => {
        const all = [...FIXED_SUPPLIERS.map(f => f.colour), ...OTHER_SUPPLIER_COLOURS, OTHER_SUPPLIER_GREY]
        expect(all).not.toContain(PRODUCT_LINE)
        expect(seriesFor({ lines: [], events: [], suppliers: [] }).product.colour).toBe('#222222')
    })

    // Conaty was orange on one product and purple on the next, by who had
    // invoiced last.
    it('keeps Sysco, Henderson and Conaty in the same colour whoever invoiced last', () => {
        const named = [
            { id: 'a', name: 'Sysco Ireland' }, { id: 'b', name: 'Henderson Foodservice' }, { id: 'c', name: 'Conaty' },
        ]
        const colours = lines => Object.fromEntries(
            seriesFor({ lines, events: [], suppliers: named }).suppliers.map(s => [s.name, s.colour]),
        )
        const one = colours([line('2026-12-07', 1, { supplier_id: 'c' }), line('2026-12-06', 1, { supplier_id: 'a' }), line('2026-12-05', 1, { supplier_id: 'b' })])
        const two = colours([line('2026-12-07', 1, { supplier_id: 'a' }), line('2026-12-06', 1, { supplier_id: 'b' }), line('2026-12-05', 1, { supplier_id: 'c' })])
        expect(one).toEqual(two)
        expect(new Set(Object.values(one)).size).toBe(3)
        // Two drawn, one of them a supplier with no colour of its own: it takes a free one.
        const other = seriesFor({
            lines: [line('2026-12-07', 1, { supplier_id: 'c' }), line('2026-12-06', 1, { supplier_id: 's2' })],
            events: [], suppliers: [...named, { id: 's2', name: 'Another Supplier' }],
        }).suppliers
        expect(other.find(s => s.id === 'c').colour).toBe(one.Conaty)
        expect(other.find(s => s.id === 's2').colour).not.toBe(one.Conaty)
    })

    // Three keeps the chart readable.
    it('draws three, the three that invoiced most recently', () => {
        const series = seriesFor({ lines, events: [], suppliers: SUPPLIERS })
        expect(series.suppliers.map(s => s.id)).toEqual(['s1', 's2', 's3'])
    })

    // A cap nobody is told about reads as "that is all there is", which is the
    // one thing a chart must never imply.
    it('names the one it left off rather than dropping it quietly', () => {
        const series = seriesFor({ lines, events: [], suppliers: SUPPLIERS })
        expect(series.dropped).toEqual(['A Fourth'])
    })

    it('makes the product line the heavy one', () => {
        const series = seriesFor({ lines, events: [], suppliers: SUPPLIERS })
        expect(series.product.heavy).toBe(true)
        expect(series.suppliers.every(s => !s.heavy)).toBe(true)
    })
})

describe('which ranges are offered', () => {
    const series = points => ({ product: { points }, suppliers: [] })

    // A twelve month button on six weeks of prices draws ten months of nothing
    // and makes the six weeks look like a rounding error.
    it('offers only what the figures can fill, plus the next one up', () => {
        const six = series([{ date: '2026-08-01', value: 3 }])
        expect(rangesFor(six, '2026-09-14').map(r => r.key)).toEqual(['1m', '3m'])
    })

    it('opens up as the history does', () => {
        const year = series([{ date: '2025-06-01', value: 3 }])
        expect(rangesFor(year, '2026-09-14').map(r => r.key))
            .toEqual(PRICE_RANGES.map(r => r.key))
    })

    it('offers nothing at all when there is nothing', () => {
        expect(rangesFor(series([]), '2026-09-14')).toEqual([])
        expect(defaultRange(series([]), '2026-09-14')).toBeNull()
    })

    it('opens on the longest it can fill', () => {
        const six = series([{ date: '2026-08-01', value: 3 }])
        expect(defaultRange(six, '2026-09-14')).toBe('3m')
    })
})

describe('the steps', () => {
    const points = [
        { date: '2026-08-23', value: 3.03, real: true },
        { date: '2026-09-14', value: 3.21, real: true },
    ]

    // He paid 30.30 every day until the day it became 32.10. A slope between
    // the two draws a gradual rise that never happened.
    it('holds a price flat until the day it moved', () => {
        const corners = stepCorners(points, '2026-08-01', '2026-09-20')
        expect(corners.map(c => [c.date, c.value])).toEqual([
            ['2026-08-23', 3.03],
            ['2026-09-14', 3.03],
            ['2026-09-14', 3.21],
            ['2026-09-20', 3.21],
        ])
    })

    // A price set before the window began is still the price on the day the
    // window opens.
    it('carries a run in from before the window', () => {
        const corners = stepCorners(points, '2026-09-01', '2026-09-20')
        expect(corners[0]).toMatchObject({ date: '2026-09-01', value: 3.03, carried: true })
    })

    it('is nothing at all before the first point', () => {
        expect(stepCorners(points, '2026-01-01', '2026-06-01')).toEqual([])
    })

    // The marker is where a document exists. The flat run between is inference.
    it('marks only the real points inside the window', () => {
        expect(withinWindow(points, '2026-09-01', '2026-09-20').map(p => p.date))
            .toEqual(['2026-09-14'])
    })
})

describe('the axis', () => {
    // Two suppliers sitting between 3.00 and 3.40 say nothing on an axis
    // running from zero, and a price has no meaningful zero: nobody ever paid
    // nothing for a case of tortillas.
    it('does not start at nothing', () => {
        const series = {
            product: { points: [{ date: '2026-08-01', value: 3.03 }, { date: '2026-09-01', value: 3.4 }] },
            suppliers: [],
        }
        const { min, max } = priceScale(series, '2026-08-01', '2026-09-14')
        expect(min).toBeGreaterThan(0)
        expect(min).toBeLessThanOrEqual(3.03)
        expect(max).toBeGreaterThanOrEqual(3.4)
    })

    it('still draws something for a price that has never moved', () => {
        const series = { product: { points: [{ date: '2026-08-01', value: 3.03 }] }, suppliers: [] }
        const { min, max } = priceScale(series, '2026-08-01', '2026-09-14')
        expect(max).toBeGreaterThan(min)
    })
})

describe('counting days', () => {
    it('counts across a month end', () => {
        expect(daysBetween('2026-08-23', '2026-09-14')).toBe(22)
    })

    // The clocks go back inside October, and a chart that lost an hour would
    // quietly lose a day with it.
    it('is not moved by the clocks going back', () => {
        expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2)
    })
})
