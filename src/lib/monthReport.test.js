import { describe, it, expect } from 'vitest'
import {
    monthOf, ownerMonth, monthEnd, monthWords, monthsListed, monthSpend, monthFigures, monthOnline, monthOnlineItems,
    openingOverheads, overheadsUntyped, monthReadiness, monthUnanswered, monthBlockers, monthWarnings, weeksToday,
    sentAgain, isMonthly, MONTH_OVERHEADS, MONTH_SECTIONS, FIRST_MONTH, FIRST_OWED, missingDaysHeld, monthDelivery, deliveryUntyped,
} from '@/lib/monthReport'
import { reportableWeeks } from '@/lib/weeklyReport'

// The monthly report: a calendar month, the 1st to its last day (his, 1
// December 2026). Invented figures in the shape the reads give them.

describe('which month', () => {
    // November 2026 starts on a Sunday and ends on a Monday.
    it('runs from the 1st to the last day, with every week that touches it', () => {
        const nov = monthOf('2026-11-17')
        expect(nov.start).toBe('2026-11-01')
        expect(nov.end).toBe('2026-11-30')
        expect(nov.days).toBe(30)
        expect(nov.dates[0]).toBe('2026-11-01')
        expect(nov.dates[29]).toBe('2026-11-30')
        expect(nov.label).toBe('November 2026')
        expect(nov.weeks).toEqual([
            { start: '2026-11-01', inMonth: 7, owned: true },
            { start: '2026-11-08', inMonth: 7, owned: true },
            { start: '2026-11-15', inMonth: 7, owned: true },
            { start: '2026-11-22', inMonth: 7, owned: true },
            { start: '2026-11-29', inMonth: 2, owned: false },
        ])
        expect(nov.owned).toEqual(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22'])
        expect(nov.lastOwned).toBe('2026-11-22')
        expect([nov.from, nov.to]).toEqual(['2026-11-01', '2026-12-05'])
    })

    // His of 16 November: a split week's reviews go to the month with 4 or more
    // of its days, which is its Wednesday's.
    it('gives a split week to the month holding four or more of its days', () => {
        expect(ownerMonth('2026-11-29')).toBe('2026-12-01')
        expect(ownerMonth('2026-09-27')).toBe('2026-09-01')
        expect(ownerMonth('2026-12-27')).toBe('2026-12-01')
        const oct = monthOf('2026-10-01')
        expect(oct.weeks[0]).toEqual({ start: '2026-09-27', inMonth: 3, owned: false })
        expect(oct.owned).toEqual(['2026-10-04', '2026-10-11', '2026-10-18', '2026-10-25'])
        const dec = monthOf('2026-12-01')
        expect(dec.owned).toEqual(['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'])
        expect(dec.to).toBe('2027-01-02')
    })

    it('knows February and a leap year', () => {
        expect(monthEnd('2027-02-01')).toBe('2027-02-28')
        expect(monthOf('2028-02-10').days).toBe(29)
    })

    it('says its dates the way the page and the mail do', () => {
        expect(monthWords('2026-11-01')).toBe('1 Nov to 30 Nov 2026')
        expect(monthWords('2026-12-01')).toBe('1 Dec to 31 Dec 2026')
    })

    it('is told apart from a week by its marker', () => {
        expect(isMonthly({ weeks: 4 })).toBe(true)
        expect(isMonthly({ weeks: 1 })).toBe(false)
        expect(MONTH_SECTIONS.map(s => s.key)).toEqual(['sales_costs', 'profit_loss', 'online_sales', 'corporate_sales'])
    })
})

describe('the months on the Reports list', () => {
    it('shows each month a listed week belongs to, once it is over, from October 2026', () => {
        expect(monthsListed(reportableWeeks(10, '2026-12-02'), '2026-12-02')).toEqual(['2026-11-01', '2026-10-01'])
        expect(monthsListed(reportableWeeks(10, '2026-11-30'), '2026-11-30')).toEqual(['2026-10-01'])
        expect(FIRST_MONTH).toBe('2026-10-01')
        expect(FIRST_OWED).toBe('2026-11-01')
    })
})

describe('the figures', () => {
    const nov = monthOf('2026-11-01')
    const day = (sale_date, net, extra = {}) => ({ sale_date, net_sales: net, gross_sales: net * 1.2, is_closed: false, ...extra })
    const spend = (cost_date, category, amount, came_from = 'line') => ({ cost_date, category, amount, came_from })

    it('takes invoices by their date, and a claim with the week it was counted in', () => {
        const rows = [
            spend('2026-10-31', 'food', 1), spend('2026-11-01', 'food', 2), spend('2026-11-30', 'food', 4),
            spend('2026-12-01', 'food', 8),
            spend('2026-10-25', 'food', -16, 'claim'), spend('2026-11-22', 'food', -32, 'claim'),
            spend('2026-11-29', 'food', -64, 'claim'),
        ]
        expect(monthSpend(rows, nov).map(r => r.amount)).toEqual([2, 4, -32])
    })

    it('adds up the month\'s own days, after the platforms typed for it, with every share from the totals', () => {
        const f = monthFigures({
            month: nov,
            days: [day('2026-10-31', 999), day('2026-11-01', 1000), day('2026-11-02', 0, { is_closed: true }),
                day('2026-11-30', 3000), day('2026-12-01', 999)],
            spend: [spend('2026-11-05', 'food', 1200), spend('2026-11-06', 'packaging', 100), spend('2026-12-01', 'food', 50)],
            labour: [{ entry_date: '2026-11-01', labour_cost: 300 }, { entry_date: '2026-11-30', labour_cost: 500 },
                { entry_date: '2026-12-01', labour_cost: 999 }],
            overheads: [{ kind: 'overhead', amount: 3750 }, { kind: 'overhead', amount: 492.04 }],
            delivery: [{ amount: 300 }, { amount: 0 }],
        })
        expect(f.net).toBe(4000)
        expect(f.tradingDays).toBe(2)
        expect(f.food).toBe(1200)
        expect(f.labour).toBe(800)
        expect(f.deliveryTotal).toBe(300)
        expect(f.standing).toBeCloseTo(4242.04, 2)
        expect(f.earnings).toBeCloseTo(4000 - 1200 - 100 - 800 - 4242.04 - 300, 2)
        expect(f.foodPct).toBe(30)
        expect(f.month).toEqual({ shape: 1, start: '2026-11-01', end: '2026-11-30', days: 30, delivery: true })
    })
})

// Each platform one figure typed for the month (his, 5 December 2026).
describe('the delivery platforms of a month', () => {
    const deliveroo = { id: 'p1', name: 'Deliveroo', bucket: 'online_platform' }
    const justEat = { id: 'p2', name: 'Just Eat', bucket: 'online_platform' }
    const office = { id: 'p3', name: 'Office lunches', bucket: 'catering' }
    const typed = (key, amount) => ({ kind: 'delivery', key, amount })

    it('gives each online platform what was typed and the share of what it took', () => {
        const rows = monthDelivery({
            platforms: [deliveroo, justEat, office],
            items: [typed('p1', 1200), { kind: 'overhead', key: 'p2', amount: 5 }],
            taken: { p1: 4000, p2: 2000, p3: 900 },
        })
        expect(rows.map(r => r.platform.name)).toEqual(['Deliveroo', 'Just Eat'])
        expect(rows[0]).toMatchObject({ amount: 1200, taken: 4000, rate: 30, typed: true })
        expect(rows[1]).toMatchObject({ amount: null, taken: 2000, rate: null, typed: false })
    })

    it('counts a nought typed as an answer', () => {
        const [row] = monthDelivery({ platforms: [justEat], items: [typed('p2', '0.00')], taken: { p2: 2000 } })
        expect(row).toMatchObject({ amount: 0, rate: 0, typed: true })
        expect(deliveryUntyped([row], '2026-11-01')).toEqual([])
    })

    it('holds the month for each platform not typed, by name', () => {
        const rows = monthDelivery({ platforms: [deliveroo, justEat], items: [{ ...typed('p1', null) }], taken: {} })
        expect(deliveryUntyped(rows, '2026-11-01')).toEqual([
            'Type what Deliveroo and Just Eat charged for November. Type 0 for one that charged nothing.',
        ])
    })
})

describe('the online lines', () => {
    const online = items => [{ key: 'online_sales', items }]
    const week = (week_start, items) => ({ week_start, sections: online(items) })
    const weeks = [
        week('2026-11-01', [
            { kind: 'rating', key: 'd', amount: 4.5, carried_from: 4.4 },
            { kind: 'review', key: 'd', meta: { stars: 2, count: 1 }, note: 'Cold' },
            { kind: 'refund', key: 'd', amount: 12.5 },
        ]),
        week('2026-11-08', [{ kind: 'review', key: 'd', meta: { stars: 5, count: 3 } }]),
        week('2026-11-22', [
            { kind: 'rating', key: 'd', amount: 4.7, carried_from: 4.6 },
            { kind: 'refund', key: 'd', amount: 7.25 },
        ]),
    ]

    it('gives each platform its rating from the start to the end, its reviews and its refunds', () => {
        expect(monthOnline(weeks, ['d'])).toEqual([{
            id: 'd',
            rating: { from: 4.4, to: 4.7 },
            reviews: {
                count: 4,
                stars: { 2: 1, 5: 3 },
                lines: [{ stars: 5, count: 3, note: '' }, { stars: 2, count: 1, note: 'Cold' }],
            },
            refunds: {
                count: 2,
                money: 19.75,
                lines: [{ amount: 12.5, note: '', claim: 'none' }, { amount: 7.25, note: '', claim: 'none' }],
            },
        }])
    })

    it('gives the page and the mail the month as the items a week has', () => {
        const items = monthOnlineItems(monthOnline(weeks, ['d']))
        expect(items.map(i => [i.kind, i.amount ?? i.meta?.stars, i.carried_from ?? i.note ?? null])).toEqual([
            ['rating', 4.7, 4.4],
            ['review', 5, ''],
            ['review', 2, 'Cold'],
            ['refund', 12.5, ''],
            ['refund', 7.25, ''],
        ])
        expect(new Set(items.map(i => i.id)).size).toBe(items.length)
    })
})

describe('the overheads, typed once a month', () => {
    it('opens a restaurant\'s first month with the office\'s sixteen lines, empty', () => {
        const lines = openingOverheads(null)
        expect(lines).toHaveLength(16)
        expect(lines.map(l => l.label)).toEqual(MONTH_OVERHEADS.map(o => o.label))
        expect(lines.every(l => l.amount === null && l.carried_from === null)).toBe(true)
        expect(lines[2]).toMatchObject({ kind: 'overhead', key: 'kiosk', label: 'Kiosk cost', sort_order: 2, meta: {} })
    })

    it('carries the month before\'s lines, locked, and one never typed still empty', () => {
        const previous = {
            week_start: '2026-10-01',
            sections: [{ key: 'profit_loss', report_items: [
                { kind: 'overhead', key: 'rent', label: 'Rent', amount: '3750.00', sort_order: 0 },
                { kind: 'overhead', key: 'kiosk', label: 'Kiosk cost', amount: null, sort_order: 1 },
                { kind: 'comment', note: 'not carried' },
            ] }],
        }
        expect(openingOverheads(previous)).toEqual([
            { kind: 'overhead', key: 'rent', label: 'Rent', amount: 3750, carried_from: 3750, sort_order: 0, meta: {} },
            { kind: 'overhead', key: 'kiosk', label: 'Kiosk cost', amount: null, carried_from: null, sort_order: 1, meta: {} },
        ])
    })

    it('holds the month while a line was never typed, never for a nought or a carried one', () => {
        const line = (label, amount, carried_from = null) => ({ kind: 'overhead', label, amount, carried_from })
        expect(overheadsUntyped([line('Rent', 3750, 3750), line('Royalty', 0)], '2026-11-01')).toEqual([])
        expect(overheadsUntyped([line('Kiosk cost', null)], '2026-11-01'))
            .toEqual(['Type the overhead for November: Kiosk cost. Type 0 for any there was none of.'])
        expect(overheadsUntyped(openingOverheads(null), '2026-11-01')).toEqual([
            'Type the overheads for November: Gas and electric, IT fee / software support, Kiosk cost and 13 more. '
                + 'Type 0 for any there was none of.',
        ])
    })
})

describe('is every day in', () => {
    const nov = monthOf('2026-11-01')

    it('names a day of the month nobody entered, and lets a closed one through', () => {
        const days = nov.dates.slice(0, 29).map(d => ({ sale_date: d, gross_sales: 0, tender_sales: {}, is_closed: true }))
        const r = monthReadiness(nov, days, [])
        expect(r.missing).toEqual(['2026-11-30'])
        expect(r.ready).toBe(false)
        const all = [...days, { sale_date: '2026-11-30', gross_sales: 0, tender_sales: {}, is_closed: true }]
        expect(monthReadiness(nov, all, []).ready).toBe(true)
    })

    // The last two days of November are in a week not over on 1 December.
    it('asks about a rostered shift on the month\'s last days before their week is over, and not past them', () => {
        const team = [{ id: 'e1', full_name: 'Ana', started_on: '2026-01-01', ended_on: null }]
        const shift = date => ({ id: `s${date}`, employee_id: 'e1', shift_date: date, starts_at: '10:00', ends_at: '16:00' })
        const said = monthUnanswered({ month: nov, team, shifts: [shift('2026-11-30'), shift('2026-12-01')] })
        expect(said).toHaveLength(1)
        expect(said[0].person.full_name).toBe('Ana')
        expect(said[0].days).toEqual(['2026-11-30'])
    })
})

describe('what holds it back', () => {
    const nov = monthOf('2026-11-01')
    const sent = w => ({ id: `r${w}`, week_start: w, status: 'published', send_count: 1 })

    it('is nothing when every week it owns is sent, whatever the week it shares', () => {
        expect(monthBlockers(nov, ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22'].map(sent))).toEqual([])
    })

    it('names an owned week with no report, or not sent', () => {
        const weeks = [sent('2026-11-01'), sent('2026-11-08'), { id: 'r3', week_start: '2026-11-15', status: 'draft', send_count: 1 }]
        expect(monthBlockers(nov, weeks).map(b => b.text)).toEqual([
            'Week 46 is reopened. Its reviews and refunds belong to this month.',
            'Week 47 has no report sent yet. Its reviews and refunds belong to this month.',
        ])
        expect(monthBlockers(nov, weeks)[0].to).toBe('/reports/r3')
    })
})

describe('what it warns about', () => {
    it('says its own gaps for the month, and a sent week that reads differently today', () => {
        const figures = { tradingDays: 30, labourDays: 30, foodEntries: 0, packagingEntries: 3 }
        const weeks = [{ week_start: '2026-11-08', status: 'published', figures: { net: 1000, food: 300, packaging: 50, labour: 200 } }]
        const today = { '2026-11-08': { net: 1000, food: 325.5, packaging: 50, labour: 200 } }
        expect(monthWarnings({ month: monthOf('2026-11-01'), figures, weeks, today })).toEqual([
            'No food invoices are dated in this month.',
            'Week 45\'s mail said food €300.00; it reads €325.50 today. This month uses today\'s figure.',
        ])
    })

    // Week 39 is mostly September: a change there would read as October's.
    it('leaves out a week split with another month', () => {
        const weeks = [{ week_start: '2026-09-27', status: 'published', figures: { net: 1000, food: 300, packaging: 50, labour: 200 } }]
        const today = { '2026-09-27': { net: 1000, food: 999, packaging: 50, labour: 200 } }
        expect(monthWarnings({ month: monthOf('2026-10-01'), weeks, today })).toEqual([])
    })

    it('splits the rows into the touching weeks for that', () => {
        const nov = monthOf('2026-11-01')
        const out = weeksToday({ month: nov, days: [{ sale_date: '2026-11-30', net_sales: 10, is_closed: false }] })
        expect(Object.keys(out)).toEqual(nov.weeks.map(w => w.start))
        expect(out['2026-11-29'].net).toBe(10)
    })
})

describe('a week sent again afterwards', () => {
    it('is found by its send count', () => {
        const made = [{ week_start: '2026-11-01', send_count: 1 }, { week_start: '2026-11-08', send_count: 1 }]
        const now = [{ week_start: '2026-11-01', send_count: 1 }, { week_start: '2026-11-08', send_count: 2 }]
        expect(sentAgain(made, now)).toEqual(['2026-11-08'])
    })
})

describe('a day of the month nobody entered', () => {
    const nov = monthOf('2026-11-01')
    const entered = dates => dates.map(sale_date => ({ sale_date, is_closed: false }))

    it('holds the report itself, named, with the week to open', () => {
        expect(missingDaysHeld(nov, entered(nov.dates.slice(0, 29)))).toEqual([{
            text: '30 Nov has no figures yet. Enter it on Weekly sales, or mark it closed.',
            to: '/sales/weekly?week=2026-11-29',
            link: 'Open Weekly sales',
        }])
    })

    it('is nothing once every day is in, a closed one included', () => {
        const days = entered(nov.dates)
        days[5].is_closed = true
        expect(missingDaysHeld(nov, days)).toEqual([])
    })
})
