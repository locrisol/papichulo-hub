import { describe, it, expect } from 'vitest'
import {
    chartSpecs, deliveryRates, supplierWeeks, rankSuppliers, OTHER_SUPPLIERS, MAIL_CHART_ORDER,
} from '@/lib/reportCharts'
import { FIXED_SUPPLIERS, OTHER_SUPPLIER_COLOURS } from '@/lib/supplierColours'
import { scaleFor, weeksBack, barReach, barSlot, barAt, inRange, fromFirstFigure } from '@/lib/reportChart'
import { chartPlan } from '@/lib/reportChartImage'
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

    it('gives the biggest supplier the bottom of the bar and each named supplier its colour', () => {
        const { suppliers, rows } = supplierWeeks({ spend, weeks: WEEKS, names })
        expect(suppliers.map(s => s.label)).toEqual(['Sysco', 'Deli Meats', 'Henderson'])
        const view = rankSuppliers(WEEKS.map(w => ({ week: w, ...rows.get(w) })), suppliers)
        expect(view.series.map(s => s.colour)).toEqual(['#2060AF', '#D1312B', '#2E7C34'])
        const spec = chartSpecs({ suppliers }).suppliers
        expect(spec.stacked).toEqual(suppliers.map(s => s.key))
        expect(spec.series.map(s => s.label)).toEqual(['Sysco', 'Deli Meats', 'Henderson'])
        expect(spec.bars).toBe(true)
        expect(spec.pageHeading).toBe(true)
        expect(spec.title).toBe('Spent with each supplier')
        expect(spec.shareOf).toBe('spendTotal')
    })

    // The script that checked them (contrast against white, and CIEDE2000 under
    // normal sight, deuteranopia, protanopia and tritanopia, Machado 2009) found
    // at least 3 to 1 and a closest pair 22 apart (9.7 under colour blindness).
    it('holds exactly the seven colours he picked on 16 December 2026', () => {
        expect(FIXED_SUPPLIERS.map(f => f.colour)).toEqual(['#2060AF', '#D1312B', '#2E7C34', '#D97800'])
        expect(OTHER_SUPPLIER_COLOURS).toEqual(['#7B3D7E', '#008C8F'])
        expect(OTHER_SUPPLIERS.colour).toBe('#6A6B6B')
        expect(OTHER_SUPPLIERS.label).toBe('Other')
        const all = [...FIXED_SUPPLIERS.map(f => f.colour), ...OTHER_SUPPLIER_COLOURS, OTHER_SUPPLIERS.colour]
        expect(new Set(all).size).toBe(7)
        expect('Sysco Ireland').toMatch(FIXED_SUPPLIERS[0].match)
        expect('Deli Meats Ireland').toMatch(FIXED_SUPPLIERS[1].match)
        expect('Henderson Foodservice').toMatch(FIXED_SUPPLIERS[2].match)
        expect('Conaty').toMatch(FIXED_SUPPLIERS[3].match)
        // Whole words only, so a name that merely contains one is not taken for it.
        for (const other of ['Syscology', 'Hendersons Bakery', 'Deli-Meats', 'Conatys']) {
            expect(FIXED_SUPPLIERS.some(f => f.match.test(other))).toBe(false)
        }
    })

    it('passes a colour on when one name matches two of the four', () => {
        const pool = [
            { id: 'a', key: 'sp_a', label: 'Sysco Henderson Ltd' },
            { id: 'b', key: 'sp_b', label: 'Henderson Foodservice' },
        ]
        const view = rankSuppliers([{ week: W1, sp_a: 500, sp_b: 100, spendTotal: 600 }], pool)
        expect(view.series.find(s => s.key === 'sp_a').colour).toBe('#2060AF')
        expect(view.series.find(s => s.key === 'sp_b').colour).toBe('#2E7C34')
    })

    it('gives no colour to a supplier whose bill and credit net to a rounding speck', () => {
        const pool = [
            { id: 'a', key: 'sp_a', label: 'Sysco Ireland' },
            { id: 'b', key: 'sp_b', label: 'Dust Ltd' },
        ]
        const view = rankSuppliers([{ week: W1, sp_a: 500, sp_b: 0.1 + 0.2 - 0.3, spendTotal: 500 }], pool)
        expect(view.series.map(s => s.key)).toEqual(['sp_a'])
        expect(view.rows[0].otherParts).toEqual([])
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

    // Seven suppliers and money with no supplier. Sysco 700 down to Bakery 100.
    const many = [
        row(W1, 'food', 700, 's1'), row(W1, 'food', 600, 's2'), row(W1, 'food', 500, 's3'),
        row(W1, 'food', 400, 's4'), row(W1, 'food', 300, 's5'),
        row(W1, 'food', 200, 's6'), row(W1, 'food', 150, 's7'), row(W2, 'food', 25, null, 'claim'),
    ]
    const shownRows = (data, weeks = WEEKS) => {
        const made = supplierWeeks({ spend: data, weeks: WEEKS, names })
        return { pool: made.suppliers, rows: weeks.map(w => ({ week: w, ...made.rows.get(w) })) }
    }

    it('keeps every supplier paid in the year, with no colour yet, and a column each', () => {
        const { suppliers, rows } = supplierWeeks({ spend: many, weeks: WEEKS, names })
        expect(suppliers.map(s => s.label)).toEqual([
            'Sysco', 'Deli Meats', 'Henderson', 'Cullen', 'Conaty', 'Corner shop', 'Bakery', 'No supplier',
        ])
        expect(suppliers.every(s => s.colour === undefined)).toBe(true)
        expect(rows.get(W1).sp_s7).toBe(150)
        expect(rows.get(W2).sp_none).toBe(25)
        expect(rows.get(W1).spendTotal).toBe(2850)
    })

    it('gives the four by name and the two biggest others a colour, and the rest and no supplier go to Other', () => {
        const { pool, rows } = shownRows(many)
        const view = rankSuppliers(rows, pool)
        expect(view.series.map(s => s.label)).toEqual([
            'Sysco', 'Deli Meats', 'Henderson', 'Cullen', 'Conaty', 'Corner shop', 'Other',
        ])
        expect(view.series.slice(0, 6).map(s => s.colour))
            .toEqual(['#2060AF', '#D1312B', '#2E7C34', '#7B3D7E', '#D97800', '#008C8F'])
        expect(view.series[6].colour).toBe(OTHER_SUPPLIERS.colour)
        expect(view.stacked).toEqual(view.series.map(s => s.key))
        expect(view.rows[0].sp_other).toBe(150)
        expect(view.rows[1].sp_other).toBe(25)
        expect(view.rows[0].otherParts).toEqual([{ key: 'sp_s7', label: 'Bakery', amount: 150 }])
        expect(view.rows[1].otherParts).toEqual([{ key: 'sp_none', label: 'No supplier', amount: 25 }])
        // The blocks drawn, Other included, add up to the week's whole bill.
        for (const r of view.rows) {
            expect(view.stacked.reduce((t, k) => t + r[k], 0)).toBeCloseTo(r.spendTotal, 2)
        }
    })

    it('keeps Other and its names when a credit inside it cancels a bill to nothing', () => {
        const pool = Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, key: `sp_s${i}`, label: `Supplier ${i}` }))
        const r = { week: W1, sp_s0: 1000, sp_s1: 900, sp_s2: 40, sp_s3: -40, spendTotal: 1900 }
        const view = rankSuppliers([r], pool)
        expect(view.series.map(s => s.label)).toEqual(['Supplier 0', 'Supplier 1', 'Other'])
        expect(view.rows[0].sp_other).toBe(0)
        expect(view.rows[0].otherParts.map(p => p.amount)).toEqual([40, -40])
    })

    it('has no Other block when everyone paid has a colour', () => {
        const { pool, rows } = shownRows(spend)
        expect(rankSuppliers(rows, pool).series.some(s => s.key === OTHER_SUPPLIERS.key)).toBe(false)
    })

    // The owner's report of 16 December: a supplier that stopped buying kept a
    // colour while Conaty and Keelings, newer, were lost in the grey.
    describe('colours follow the weeks shown', () => {
        const long = weeksBack('2026-12-06', 52)
        const last = long[long.length - 1]
        const in3m = long.slice(-13)
        const old = long[10]
        const nine = ['Sysco', 'Deli Meats', 'Henderson', 'Cullen and Bohan', 'BWG', 'Sherpack', 'Zeus']
        const ids = new Map(nine.map((n, i) => [`x${i}`, n]).concat([['c', 'Conaty'], ['k', 'Keelings']]))
        const data = [
            row(old, 'food', 5000, 'x0'), row(old, 'food', 3000, 'x1'), row(old, 'food', 2000, 'x2'),
            row(old, 'food', 1500, 'x3'), row(old, 'food', 1450, 'x4'),
            row(old, 'food', 900, 'x5'), row(old, 'food', 800, 'x6'),
            row(last, 'food', 1200, 'x0'), row(last, 'food', 900, 'x1'), row(last, 'food', 700, 'x2'),
            row(last, 'food', 600, 'x3'), row(last, 'food', 500, 'x5'),
            row(last, 'food', 400, 'c'), row(last, 'food', 300, 'k'),
        ]
        const made = supplierWeeks({ spend: data, weeks: long, names: ids })
        const view = range => rankSuppliers(range.map(w => ({ week: w, ...made.rows.get(w) })), made.suppliers)

        it('over a year BWG, who stopped, still has a colour, and small Conaty keeps its own', () => {
            const year = view(long)
            expect(year.series.map(s => s.label)).toContain('BWG')
            expect(year.series.find(s => s.label === 'Conaty').colour).toBe('#D97800')
            expect(year.series.map(s => s.label)).not.toContain('Sherpack')
        })

        it('over three months BWG has no colour and no entry, and Conaty has one', () => {
            const v = view(in3m)
            const labels = v.series.map(s => s.label)
            expect(labels).not.toContain('BWG')
            expect(labels).not.toContain('Zeus')
            expect(labels).toEqual(['Sysco', 'Deli Meats', 'Henderson', 'Cullen and Bohan', 'Sherpack', 'Conaty', 'Other'])
            expect(v.series.map(s => s.colour))
                .toEqual(['#2060AF', '#D1312B', '#2E7C34', '#7B3D7E', '#008C8F', '#D97800', OTHER_SUPPLIERS.colour])
            // Keelings is the third ordinary supplier over those weeks, so it is Other, by name.
            expect(v.rows[v.rows.length - 1].otherParts).toEqual([{ key: 'sp_k', label: 'Keelings', amount: 300 }])
        })

        it('keeps the four named suppliers on the same colour in every range, even a small Conaty', () => {
            const want = { Sysco: '#2060AF', 'Deli Meats': '#D1312B', Henderson: '#2E7C34', Conaty: '#D97800' }
            for (const range of [long, in3m]) {
                const series = view(range).series
                for (const [label, colour] of Object.entries(want)) {
                    expect(series.find(s => s.label === label)).toMatchObject({ colour })
                }
            }
            // Conaty is smaller than Cullen and Sherpack here and still orange.
            expect(view(in3m).series.map(s => s.label).indexOf('Conaty'))
                .toBeGreaterThan(view(in3m).series.map(s => s.label).indexOf('Sherpack'))
        })

        it('gives the page and the mail the same colours for the same weeks', () => {
            const rows = long.map(w => ({ week: w, ...made.rows.get(w) }))
            const spec = chartSpecs({ suppliers: made.suppliers }).suppliers
            for (const range of ['1m', '3m', '6m', '12m']) {
                const shown = inRange(fromFirstFigure(rows, spec.series.map(s => s.key)), range)
                const mail = chartPlan({ rows, series: spec.series, stacked: spec.stacked, suppliers: spec.suppliers, range })
                expect(mail.series).toEqual(rankSuppliers(shown, made.suppliers).series)
            }
        })
    })

    // The rule of 16 December 2026, on hand-made rows so each case stands alone.
    describe('who wears which colour', () => {
        const mk = (label, i) => ({ id: `i${i}`, key: `sp_i${i}`, label })
        const view = (named, amounts, none = 0) => {
            const pool = named.map(mk)
            if (none) pool.push({ id: null, key: 'sp_none', label: 'No supplier' })
            const rows = amounts.map((a, w) => {
                const r = { week: `w${w}`, spendTotal: 0 }
                for (const p of pool) {
                    r[p.key] = p.id ? (a[named.indexOf(p.label)] || 0) : none
                    r.spendTotal += r[p.key]
                }
                return r
            })
            return { pool, ...rankSuppliers(rows, pool) }
        }
        const by = v => Object.fromEntries(v.series.map(s => [s.label, s.colour]))

        it('gives the four their own colours by live name, whatever the range', () => {
            const names = ['Sysco Ireland', 'Deli Meats Ireland', 'Henderson Foodservice', 'Conaty', 'Cullen', 'Bakery']
            for (const amounts of [[[100, 90, 80, 5, 70, 60]], [[100, 90, 80, 5, 70, 60], [1, 1, 1, 1, 1, 1]]]) {
                expect(by(view(names, amounts))).toMatchObject({
                    'Sysco Ireland': '#2060AF', 'Deli Meats Ireland': '#D1312B',
                    'Henderson Foodservice': '#2E7C34', Conaty: '#D97800',
                })
            }
        })

        it('gives the two biggest others purple then teal, and a third goes to Other by name', () => {
            const v = view(['Cullen', 'Bakery', 'Keelings', 'Sysco'], [[300, 200, 100, 50]])
            expect(by(v)).toEqual({ Sysco: '#2060AF', Cullen: '#7B3D7E', Bakery: '#008C8F', Other: '#6A6B6B' })
            expect(v.rows[0].otherParts).toEqual([{ key: 'sp_i2', label: 'Keelings', amount: 100 }])
        })

        it('breaks a tie between others by name', () => {
            const v = view(['Zeta', 'Alpha', 'Mid'], [[100, 100, 100]])
            expect(by(v)).toMatchObject({ Alpha: '#7B3D7E', Mid: '#008C8F', Other: '#6A6B6B' })
        })

        it('has no entry for a fixed supplier with nothing in the range', () => {
            const v = view(['Sysco', 'Conaty', 'Cullen'], [[100, 0, 50]])
            expect(v.series.map(s => s.label)).toEqual(['Sysco', 'Cullen'])
            expect(v.stacked).not.toContain('sp_i1')
        })

        it('lets the bigger of two Sysco names wear the blue and treats the smaller as ordinary', () => {
            const v = view(['Sysco Ireland', 'Sysco Frozen', 'Cullen'], [[500, 900, 100]])
            expect(by(v)).toEqual({ 'Sysco Frozen': '#2060AF', 'Sysco Ireland': '#7B3D7E', Cullen: '#008C8F' })
        })

        it('keeps money with no supplier in Other, never a fixed colour', () => {
            const v = view(['Sysco', 'Cullen'], [[100, 50]], 500)
            expect(by(v)).toEqual({ Sysco: '#2060AF', Cullen: '#7B3D7E', Other: '#6A6B6B' })
            expect(v.rows[0].otherParts).toEqual([{ key: 'sp_none', label: 'No supplier', amount: 500 }])
        })

        it('orders the series by total, biggest first, Other last, and adds up to the bill', () => {
            const names = ['Conaty', 'Sysco', 'Cullen', 'Bakery', 'Keelings', 'Deli Meats']
            const v = view(names, [[400, 100, 700, 300, 50, 200], [10, 20, 30, 40, 5, 60]], 25)
            expect(v.series.map(s => s.label)).toEqual(['Cullen', 'Conaty', 'Bakery', 'Deli Meats', 'Sysco', 'Other'])
            expect(v.series[v.series.length - 1].key).toBe(OTHER_SUPPLIERS.key)
            for (const r of v.rows) {
                expect(v.stacked.reduce((t, k) => t + r[k], 0)).toBeCloseTo(r.spendTotal, 6)
            }
        })
    })

    it('ignores rows outside the weeks asked for', () => {
        const { rows } = supplierWeeks({ spend: [row('2020-01-05', 'food', 50, 's1')], weeks: WEEKS, names })
        expect([...rows.values()].every(r => r.spendTotal === 0)).toBe(true)
    })

    it('has no series, so no chart, in a year with no invoices', () => {
        const { suppliers } = supplierWeeks({ spend: [], weeks: WEEKS, names })
        expect(suppliers).toEqual([])
        expect(rankSuppliers([], suppliers).series).toEqual([])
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
            suppliers: [{ id: 's1', key: 'sp_s1', label: 'Sysco' }],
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
