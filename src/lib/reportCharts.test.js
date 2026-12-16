import { describe, it, expect } from 'vitest'
import {
    chartSpecs, deliveryRates, supplierWeeks, SUPPLIER_COLOURS, OTHER_SUPPLIERS, MAIL_CHART_ORDER,
} from '@/lib/reportCharts'
import { scaleFor, weeksBack, barReach, barSlot, barAt } from '@/lib/reportChart'
import { reportFigures } from '@/lib/weeklyReport'

const DELIVEROO = { id: 'p1', name: 'Deliveroo' }
const UBER = { id: 'p2', name: 'Uber Eats' }

// His of 4 October: the delivery chart is what each platform kept of what it
// took, with the 30% it should stay under drawn across it.
describe('the delivery chart', () => {
    it('works out what each platform kept of its own takings, and all of them', () => {
        const row = { deliveryTotal: 1180, onlineTotal: 5300, d_p1: 800, p_p1: 3200, d_p2: 380, p_p2: 2100 }
        const rates = deliveryRates(row, [DELIVEROO, UBER])
        expect(rates.dr_p1).toBe(25)
        expect(rates.dr_p2).toBeCloseTo(18.095, 3)
        expect(rates.deliveryRate).toBeCloseTo(22.264, 3)
    })

    // A gap on the chart, not a nought.
    it('leaves a week with no report, or nothing taken, empty', () => {
        expect(deliveryRates({ deliveryTotal: null, onlineTotal: 5300, d_p1: null, p_p1: 3200 }, [DELIVEROO]))
            .toEqual({ deliveryRate: null, dr_p1: null })
        expect(deliveryRates({ deliveryTotal: 40, onlineTotal: 0, d_p1: 40, p_p1: 0 }, [DELIVEROO]))
            .toEqual({ deliveryRate: null, dr_p1: null })
    })

    it('draws the target as a line, and has no line when none is set', () => {
        expect(chartSpecs({ onlinePlatforms: [DELIVEROO], deliveryTarget: 30 }).delivery.target)
            .toEqual({ value: 30, label: '30% target' })
        expect(chartSpecs({ onlinePlatforms: [DELIVEROO] }).delivery.target).toBeNull()
        expect(chartSpecs({ onlinePlatforms: [DELIVEROO] }).delivery.series.map(s => s.key)).toEqual(['dr_p1'])
    })

    // A quiet year at 18% would otherwise put the 30% line off the top.
    it('stretches the scale to show the target', () => {
        const rows = [{ deliveryRate: 18 }, { deliveryRate: 21 }]
        expect(scaleFor(rows, { lines: ['deliveryRate'] }).max).toBeLessThan(30)
        expect(scaleFor(rows, { lines: ['deliveryRate'], reach: [30] }).max).toBeGreaterThanOrEqual(30)
    })
})

// Spent with each supplier (14 December 2026): the week's costs, split by who
// was paid. The rows are the cost view's, which is where the report's food and
// packaging come from, so the blocks have to add up to them.
describe('spent with each supplier', () => {
    const WEEKS = weeksBack('2026-12-06', 4)
    const [W1, W2, W3, W4] = WEEKS
    const names = new Map([
        ['s1', 'Sysco'], ['s2', 'Deli Meats'], ['s3', 'Henderson'], ['s4', 'Cullen'],
        ['s5', 'Conaty'], ['s6', 'Corner shop'], ['s7', 'Bakery'],
    ])
    const row = (cost_date, category, amount, supplier_id, came_from = 'lines') =>
        ({ cost_date, category, amount, supplier_id, came_from })

    // Two suppliers on one category and day, a credit, an open claim, packaging,
    // cleaning, and something filed under other, which no cost counts.
    const spend = [
        row(W1, 'food', 1000, 's1'),
        row(W1, 'food', 400, 's2'),
        row(W1, 'packaging', 150, 's1'),
        row(W1, 'cleaning', 60, 's3'),
        row(W1, 'other', 999, 's3'),
        row(W2, 'food', 900, 's1'),
        row(W2, 'food', -120, 's1', 'header'),
        row(W2, 'food', -45.5, 's2', 'claim'),
        row(W2, 'packaging', 80, 's3'),
        row(W4, 'food', 300, 's2'),
    ]

    it('gives the biggest supplier the first colour and the bottom of the bar', () => {
        const { suppliers } = supplierWeeks({ spend, weeks: WEEKS, names })
        expect(suppliers.map(s => s.label)).toEqual(['Sysco', 'Deli Meats', 'Henderson'])
        expect(suppliers.map(s => s.colour)).toEqual(SUPPLIER_COLOURS.slice(0, 3))
        const spec = chartSpecs({ suppliers: suppliers }).suppliers
        expect(spec.stacked).toEqual(suppliers.map(s => s.key))
        expect(spec.series.map(s => s.label)).toEqual(['Sysco', 'Deli Meats', 'Henderson'])
        expect(spec.bars).toBe(true)
        expect(spec.pageHeading).toBe(true)
        expect(spec.title).toBe('Spent with each supplier')
        expect(spec.shareOf).toBe('spendTotal')
    })

    it('uses the five colours as they were checked, in order', () => {
        expect(SUPPLIER_COLOURS).toEqual(['#1F4E5F', '#BC552B', '#8AA9B4', '#6B6459', '#E3B23C'])
        expect(SUPPLIER_COLOURS).not.toContain(OTHER_SUPPLIERS.colour)
    })

    it('adds up, week by week, to what the report counts as food, packaging and cleaning', () => {
        const { rows } = supplierWeeks({ spend, weeks: WEEKS, names })
        for (const week of WEEKS) {
            const inWeek = spend.filter(r => r.cost_date === week)
            const costs = reportFigures({ spend: inWeek })
            const row = rows.get(week)
            const blocks = Object.entries(row).filter(([k]) => k.startsWith('sp_')).reduce((t, [, v]) => t + v, 0)
            expect(blocks).toBeCloseTo(costs.food + costs.packaging, 6)
            expect(row.spendTotal).toBeCloseTo(costs.food + costs.packaging, 6)
        }
        // Credits and the open claim really are in it: 900 - 120 - 45.5 + 80.
        expect(rows.get(W2).spendTotal).toBeCloseTo(814.5, 6)
    })

    it('leaves category other out, so it is not in the blocks as it is not in the costs', () => {
        const { rows } = supplierWeeks({ spend, weeks: WEEKS, names })
        expect(rows.get(W1).spendTotal).toBe(1610)
        expect(rows.get(W1).sp_s3).toBe(60)
    })

    it('has no block for a supplier in a week it was not paid', () => {
        const { rows } = supplierWeeks({ spend, weeks: WEEKS, names })
        expect(rows.get(W3)).toMatchObject({ spendTotal: 0, sp_s1: 0, sp_s2: 0, sp_s3: 0 })
        expect(rows.get(W4).sp_s1).toBe(0)
        expect(rows.get(W4).sp_s2).toBe(300)
    })

    it('groups everything past the fifth supplier, and money with no supplier, as Other', () => {
        const many = [
            row(W1, 'food', 700, 's1'), row(W1, 'food', 600, 's2'), row(W1, 'food', 500, 's3'),
            row(W1, 'food', 400, 's4'), row(W1, 'food', 300, 's5'),
            row(W1, 'food', 200, 's6'), row(W2, 'food', 100, 's7'), row(W2, 'food', 25, null, 'claim'),
        ]
        const { suppliers, rows } = supplierWeeks({ spend: many, weeks: WEEKS, names })
        expect(suppliers.map(s => s.label)).toEqual(['Sysco', 'Deli Meats', 'Henderson', 'Cullen', 'Conaty', 'Other'])
        expect(suppliers.slice(0, 5).map(s => s.colour)).toEqual(SUPPLIER_COLOURS)
        const other = suppliers[5]
        expect(other.colour).toBe(OTHER_SUPPLIERS.colour)
        expect(SUPPLIER_COLOURS).not.toContain(other.colour)
        expect(rows.get(W1)[other.key]).toBe(200)
        expect(rows.get(W2)[other.key]).toBe(125)
        // Other is the top block, and the sums still hold.
        expect(rows.get(W1).spendTotal).toBe(2700)
    })

    it('has no Other block when five suppliers or fewer were paid', () => {
        const { suppliers } = supplierWeeks({ spend, weeks: WEEKS, names })
        expect(suppliers.some(s => s.key === OTHER_SUPPLIERS.key)).toBe(false)
    })

    it('ignores rows outside the weeks asked for', () => {
        const { rows } = supplierWeeks({ spend: [row('2020-01-05', 'food', 50, 's1')], weeks: WEEKS, names })
        expect([...rows.values()].every(r => r.spendTotal === 0)).toBe(true)
    })

    it('has no series, so no chart, in a year with no invoices', () => {
        const { suppliers } = supplierWeeks({ spend: [], weeks: WEEKS, names })
        expect(suppliers).toEqual([])
        expect(chartSpecs({ suppliers }).suppliers.suppliers).toEqual([])
    })

    it('is a chart in the mail, after the earnings picture and before the platforms', () => {
        expect(MAIL_CHART_ORDER).toContain('suppliers')
        expect(MAIL_CHART_ORDER.indexOf('suppliers')).toBeGreaterThan(MAIL_CHART_ORDER.indexOf('earnings'))
        expect(MAIL_CHART_ORDER.indexOf('suppliers')).toBeLessThan(MAIL_CHART_ORDER.indexOf('online'))
        // Every chart in the order has a spec, so none is skipped by accident.
        for (const key of MAIL_CHART_ORDER) expect(chartSpecs()[key]).toBeTruthy()
    })

    it('leaves the other five specs exactly as they were', () => {
        const without = chartSpecs({ onlinePlatforms: [DELIVEROO], corporatePlatforms: [UBER], deliveryTarget: 30 })
        const withSuppliers = chartSpecs({
            onlinePlatforms: [DELIVEROO], corporatePlatforms: [UBER], deliveryTarget: 30,
            suppliers: [{ id: 's1', key: 'sp_s1', label: 'Sysco', colour: SUPPLIER_COLOURS[0] }],
        })
        for (const key of ['sales', 'delivery', 'earnings', 'online', 'corporate']) {
            // Without the functions, which are new closures on every call.
            expect(JSON.parse(JSON.stringify(withSuppliers[key]))).toEqual(JSON.parse(JSON.stringify(without[key])))
            expect(without[key].bars).toBeUndefined()
        }
    })

    it('reaches the axis to a block that is a credit below nought', () => {
        const rows = [{ a: 500, b: -200 }, { a: 100, b: 50 }]
        const [up, down] = barReach(rows, ['a', 'b'])
        expect([up, down]).toEqual([500, -200])
        expect(scaleFor(rows, { stacked: ['a', 'b'], reach: [up, down] }).min).toBeLessThanOrEqual(-200)
    })

    it('gives each week a slot, and finds the week under the pointer', () => {
        const a = barSlot(0, 10, 500, 60)
        const b = barSlot(9, 10, 500, 60)
        expect(a.centre).toBeCloseTo(85, 6)
        expect(b.centre).toBeCloseTo(535, 6)
        expect(a.width).toBeLessThanOrEqual(a.slot)
        expect(barAt(60, 10, 500, 60)).toBe(0)
        expect(barAt(559, 10, 500, 60)).toBe(9)
        expect(barAt(9999, 10, 500, 60)).toBe(9)
        expect(barAt(0, 10, 500, 60)).toBe(0)
    })
})
