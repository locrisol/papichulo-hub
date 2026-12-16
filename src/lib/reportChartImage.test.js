import { describe, it, expect } from 'vitest'
import { drawChart, chartPlan, keyLines, MAIL_WIDTH } from '@/lib/reportChartImage'
import { chartSpecs, OTHER_SUPPLIERS } from '@/lib/reportCharts'

// A canvas that writes down what it was asked to do instead of drawing it.
//
// There is no canvas in node and adding one would be a compiled dependency to
// test arithmetic we already have the numbers for. What is worth checking here
// is not what the picture looks like, which is a thing to look at: it is that
// the drawing runs at all, that it puts its ink inside the frame it claims,
// and that it leaves a week nobody wrote up alone. All three of those are
// visible in the calls.
function stub() {
    const calls = []
    const points = []
    const ctx = {
        calls, points,
        canvas: null,
        font: '', fillStyle: '', strokeStyle: '', textAlign: '', textBaseline: '',
        lineWidth: 1, lineJoin: '', lineCap: '', globalAlpha: 1,
        scale: (...a) => calls.push(['scale', ...a]),
        fillRect: (...a) => calls.push(['fillRect', ...a]),
        beginPath: () => calls.push(['beginPath']),
        closePath: () => calls.push(['closePath']),
        moveTo: (x, y) => { points.push([x, y]); calls.push(['moveTo', x, y]) },
        lineTo: (x, y) => { points.push([x, y]); calls.push(['lineTo', x, y]) },
        arc: (x, y, r) => { points.push([x, y]); calls.push(['arc', x, y, r]) },
        stroke: () => calls.push(['stroke']),
        fill: () => calls.push(['fill']),
        fillText: (t, x, y) => calls.push(['fillText', t, x, y]),
        // Every character the same width, so the label spacing is worked out
        // from something predictable rather than from whatever font the machine
        // running the tests happens to have.
        measureText: t => ({ width: String(t).length * 6 }),
    }

    const canvas = {
        width: 0, height: 0, style: {},
        getContext: () => ctx,
    }
    ctx.canvas = canvas
    return { canvas, ctx }
}

const week = n => {
    const d = new Date(Date.UTC(2026, 0, 4) + n * 7 * 86400000)
    return d.toISOString().slice(0, 10)
}

const rows = Array.from({ length: 30 }, (_, i) => ({
    week: week(i),
    net: 12000 + i * 90,
    food: 3800 + i * 20,
    labour: 3600 + i * 25,
    packaging: 520,
    earnings: 1500 + i * 30,
}))

const salesSpec = () => {
    const spec = chartSpecs().sales
    return { rows, series: spec.series, stacked: spec.stacked, format: spec.format, formatAxis: spec.formatAxis }
}

describe('chartPlan', () => {
    it('says there is something to draw', () => {
        const plan = chartPlan({ rows, series: chartSpecs().sales.series })
        expect(plan.anything).toBe(true)
        expect(plan.shown.length).toBe(30)
    })

    it('says there is nothing when every week is empty', () => {
        const blank = rows.map(r => ({ week: r.week }))
        expect(chartPlan({ rows: blank, series: chartSpecs().sales.series }).anything).toBe(false)
    })

    it('says there is nothing when there are no weeks at all', () => {
        expect(chartPlan({ rows: [], series: chartSpecs().sales.series }).anything).toBe(false)
    })
})

describe('keyLines', () => {
    it('keeps a short key on one row', () => {
        expect(keyLines([{ label: 'Net sales' }, { label: 'Food' }], MAIL_WIDTH)).toHaveLength(1)
    })

    it('wraps a key too wide for the picture', () => {
        const many = Array.from({ length: 9 }, (_, i) => ({ label: `A fairly long platform name ${i}` }))
        expect(keyLines(many, MAIL_WIDTH).length).toBeGreaterThan(1)
    })

    it('never leaves a row empty, however long one label is', () => {
        const rowsOut = keyLines([{ label: 'x'.repeat(400) }, { label: 'Food' }], MAIL_WIDTH)
        expect(rowsOut.every(r => r.length > 0)).toBe(true)
    })
})

describe('drawChart', () => {
    it('draws, and says it did', () => {
        const { canvas, ctx } = stub()
        expect(drawChart(canvas, salesSpec())).toBe(true)
        expect(ctx.calls.length).toBeGreaterThan(50)
    })

    it('says it did not when there is nothing to draw', () => {
        const { canvas } = stub()
        const blank = rows.map(r => ({ week: r.week }))
        expect(drawChart(canvas, { ...salesSpec(), rows: blank })).toBe(false)
    })

    it('sizes the canvas at two device pixels to the point', () => {
        const { canvas } = stub()
        drawChart(canvas, salesSpec())
        expect(canvas.width).toBe(MAIL_WIDTH * 2)
        expect(canvas.style.width).toBe(`${MAIL_WIDTH}px`)
        // The height it reports and the height it drew at have to agree, or
        // the picture arrives with a strip of nothing under it.
        expect(canvas.height).toBe(parseInt(canvas.style.height, 10) * 2)
    })

    it('keeps every mark inside the picture', () => {
        const { canvas, ctx } = stub()
        drawChart(canvas, salesSpec())
        const height = parseInt(canvas.style.height, 10)
        for (const [x, y] of ctx.points) {
            expect(x).toBeGreaterThanOrEqual(0)
            expect(x).toBeLessThanOrEqual(MAIL_WIDTH)
            expect(y).toBeGreaterThanOrEqual(0)
            expect(y).toBeLessThanOrEqual(height)
        }
    })

    it('never writes a date on top of the one beside it', () => {
        const { canvas, ctx } = stub()
        drawChart(canvas, salesSpec())
        // The dates are the only centred text, and they all share a baseline.
        const dates = ctx.calls.filter(c => c[0] === 'fillText' && /^\d/.test(c[1]))
        const lowest = Math.max(...dates.map(c => c[3]))
        const bottom = dates.filter(c => c[3] === lowest).sort((a, b) => a[2] - b[2])
        for (let i = 1; i < bottom.length; i++) {
            const gap = bottom[i][2] - bottom[i - 1][2]
            const needed = (bottom[i][1].length * 6) / 2 + (bottom[i - 1][1].length * 6) / 2
            expect(gap).toBeGreaterThan(needed)
        }
    })

    it('leaves a gap rather than drawing a nought for a week nobody wrote up', () => {
        // Net earnings only exists on a week that has a report. A missing week
        // drawn as nought is a week that reads as a disaster.
        const holed = rows.map((r, i) => ({ ...r, earnings: i === 10 ? null : r.earnings }))
        const spec = chartSpecs().earnings
        const { canvas, ctx } = stub()
        drawChart(canvas, {
            rows: holed, series: spec.series, format: spec.format,
            formatAxis: spec.formatAxis, zero: false,
        })
        // Two runs of line, so two moveTo starts rather than one unbroken path.
        const starts = ctx.calls.filter(c => c[0] === 'moveTo').length
        expect(starts).toBeGreaterThan(1)
    })

    it('puts a title on when it is given one', () => {
        const { canvas, ctx } = stub()
        drawChart(canvas, { ...salesSpec(), title: 'Sales and costs' })
        expect(ctx.calls.some(c => c[0] === 'fillText' && c[1] === 'SALES AND COSTS')).toBe(true)
    })

    it('is taller with a title than without one', () => {
        const a = stub(); const b = stub()
        drawChart(a.canvas, salesSpec())
        drawChart(b.canvas, { ...salesSpec(), title: 'Sales and costs' })
        expect(b.canvas.height).toBeGreaterThan(a.canvas.height)
    })

    it('draws a single week as a dot, since a line through one point is nothing', () => {
        const spec = chartSpecs().earnings
        const { canvas, ctx } = stub()
        drawChart(canvas, {
            rows: [{ week: week(0), earnings: 1500, net: 12000 }],
            series: spec.series, format: spec.format, formatAxis: spec.formatAxis, zero: false,
        })
        expect(ctx.calls.some(c => c[0] === 'arc')).toBe(true)
    })
})

describe('drawChart, stacked bars', () => {
    const suppliers = [
        { id: 'a', key: 'sp_a', label: 'Sysco' },
        { id: 'b', key: 'sp_b', label: 'Deli Meats' },
    ]
    const weeks = Array.from({ length: 8 }, (_, i) => ({
        week: week(i), sp_a: 2000 + i * 100, sp_b: i === 3 ? 0 : 900, spendTotal: 0,
    }))
    const spec = () => {
        const s = chartSpecs({ suppliers }).suppliers
        return {
            rows: weeks, series: s.series, stacked: s.stacked, bars: s.bars, suppliers: s.suppliers,
            format: s.format, formatAxis: s.formatAxis, title: s.title,
        }
    }

    it('draws a block per supplier per week, in the supplier colours, as fills and not bands', () => {
        const { canvas, ctx } = stub()
        expect(drawChart(canvas, spec())).toBe(true)
        // Eight weeks, seven of them with two blocks, and the key swatches.
        const fills = ctx.calls.filter(c => c[0] === 'fillRect')
        expect(fills.length).toBeGreaterThanOrEqual(15)
        expect(ctx.calls.some(c => c[0] === 'closePath')).toBe(false)
    })

    it('writes the title and the suppliers in the key', () => {
        const { canvas, ctx } = stub()
        drawChart(canvas, spec())
        const words = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1])
        expect(words).toContain('SPENT WITH EACH SUPPLIER')
        expect(words).toContain('Sysco')
        expect(words).toContain('Deli Meats')
    })

    it('puts the week total over each bar when there is room, and keeps every mark in the picture', () => {
        const { canvas, ctx } = stub()
        drawChart(canvas, spec())
        const words = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1])
        expect(words).toContain('€2,900')
        const height = parseInt(canvas.style.height, 10)
        for (const c of ctx.calls.filter(k => k[0] === 'fillRect' || k[0] === 'fillText')) {
            const x = c[0] === 'fillRect' ? c[1] : c[2]
            const y = c[0] === 'fillRect' ? c[2] : c[3]
            expect(x).toBeGreaterThanOrEqual(0)
            expect(x).toBeLessThanOrEqual(MAIL_WIDTH)
            expect(y).toBeGreaterThanOrEqual(0)
            expect(y).toBeLessThanOrEqual(height)
        }
    })

    it('leaves the totals off a year of bars too narrow to carry them', () => {
        const { canvas, ctx } = stub()
        const long = Array.from({ length: 52 }, (_, i) => ({ week: week(i), sp_a: 2000, sp_b: 900 }))
        drawChart(canvas, { ...spec(), rows: long })
        const words = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1])
        expect(words).not.toContain('€2,900')
    })

    it('colours Sysco and Deli Meats by name, biggest first', () => {
        const plan = chartPlan(spec())
        expect(plan.series.map(s => s.colour)).toEqual(['#2060AF', '#D1312B'])
    })

    // The mail ranks over the weeks it draws: a supplier that only bought early
    // has a colour over the whole run and none over the last month.
    it('draws nothing when nobody was paid in the weeks it covers', () => {
        const pool = [{ id: 's0', key: 'sp_s0', label: 'Sysco Ireland' }]
        const rowsOf = Array.from({ length: 30 }, (_, i) => ({ week: week(i), sp_s0: i < 10 ? 500 : 0, spendTotal: i < 10 ? 500 : 0 }))
        const s = chartSpecs({ suppliers: pool }).suppliers
        expect(chartPlan({ rows: rowsOf, series: s.series, stacked: s.stacked, suppliers: pool, range: '3m' }).anything).toBe(false)
        expect(chartPlan({ rows: rowsOf, series: s.series, stacked: s.stacked, suppliers: pool }).anything).toBe(true)
    })

    it('ranks over the weeks the picture draws', () => {
        const pool = ['Sysco', 'A', 'B', 'C', 'D', 'E', 'Old', 'New'].map((label, i) => ({ id: `s${i}`, key: `sp_s${i}`, label }))
        const rowsOf = Array.from({ length: 30 }, (_, i) => {
            const r = { week: week(i), spendTotal: 0 }
            pool.forEach((p, n) => { r[p.key] = n === 6 ? (i < 4 ? 20000 : 0) : n === 7 ? (i >= 28 ? 90 : 0) : 1000 - n * 100 })
            return r
        })
        const s = chartSpecs({ suppliers: pool }).suppliers
        const all = chartPlan({ rows: rowsOf, series: s.series, stacked: s.stacked, suppliers: pool })
        expect(all.series.map(x => x.label)).toContain('Old')
        expect(all.series.map(x => x.label)).not.toContain('New')
        const recent = chartPlan({ rows: rowsOf, series: s.series, stacked: s.stacked, suppliers: pool, range: '1m' })
        expect(recent.shown).toHaveLength(5)
        expect(recent.series.map(x => x.label)).not.toContain('Old')
        // Sysco is blue, A and B are the two biggest others, and the rest, New
        // among them, are in Other.
        expect(recent.series[recent.series.length - 1]).toMatchObject({ label: 'Other', colour: OTHER_SUPPLIERS.colour })
        expect(recent.shown[4].otherParts.map(p => p.label)).toEqual(['C', 'D', 'E', 'New'])
    })

    it('puts Other in the key when the weeks drawn have one', () => {
        const pool = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, key: `sp_s${i}`, label: `Supplier ${i}` }))
        const rowsOf = Array.from({ length: 6 }, (_, i) => {
            const r = { week: week(i), spendTotal: 0 }
            pool.forEach((p, n) => { r[p.key] = 100 + (8 - n) * 10 })
            return r
        })
        const s = chartSpecs({ suppliers: pool }).suppliers
        const { canvas, ctx } = stub()
        drawChart(canvas, { rows: rowsOf, series: s.series, stacked: s.stacked, bars: true, suppliers: pool, format: s.format, formatAxis: s.formatAxis })
        const words = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1])
        expect(words).toContain('Other')
        expect(words).toContain('Supplier 0')
        expect(words).not.toContain('Supplier 7')
    })

    it('says it drew nothing for a year with no spend', () => {
        const { canvas } = stub()
        const empty = weeks.map(r => ({ week: r.week }))
        expect(drawChart(canvas, { ...spec(), rows: empty })).toBe(false)
    })
})

// The mail draws the supplier chart over three months (his call, 16 December
// 2026), and the others over the default year.
describe('the mail range of the supplier chart', () => {
    const pool = [
        { id: 'o', key: 'sp_o', label: 'Early Only' },
        { id: 'n', key: 'sp_n', label: 'Recent' },
    ]
    const year = Array.from({ length: 60 }, (_, i) => ({
        week: week(i), sp_o: i < 40 ? 500 : 0, sp_n: 300 + i, spendTotal: 0, net: 1000 + i,
    }))
    const specs = chartSpecs({ suppliers: pool })

    it('has a three month range on the supplier chart and none on the others', () => {
        expect(specs.suppliers.mailRange).toBe('3m')
        for (const key of ['sales', 'delivery', 'earnings', 'online', 'corporate']) {
            expect(specs[key].mailRange).toBeUndefined()
        }
    })

    it('draws 13 weeks of suppliers while another chart still draws 52', () => {
        const s = specs.suppliers
        const three = chartPlan({ rows: year, series: s.series, stacked: s.stacked, suppliers: pool, range: s.mailRange })
        expect(three.shown).toHaveLength(13)
        const e = specs.earnings
        const other = chartPlan({ rows: year, series: e.series, range: e.mailRange })
        expect(other.shown).toHaveLength(52)
    })

    it('ranks the colours over those 13 weeks, so a supplier that bought earlier has no key entry', () => {
        const s = specs.suppliers
        const { canvas, ctx } = stub()
        drawChart(canvas, {
            rows: year, series: s.series, stacked: s.stacked, bars: true, suppliers: pool,
            format: s.format, formatAxis: s.formatAxis, range: s.mailRange,
        })
        const words = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1])
        expect(words).toContain('Recent')
        expect(words).not.toContain('Early Only')

        const { canvas: c2, ctx: ctx2 } = stub()
        drawChart(c2, {
            rows: year, series: s.series, stacked: s.stacked, bars: true, suppliers: pool,
            format: s.format, formatAxis: s.formatAxis,
        })
        expect(ctx2.calls.filter(c => c[0] === 'fillText').map(c => c[1])).toContain('Early Only')
    })
})
