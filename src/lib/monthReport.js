// The monthly report.
//
// **A calendar month, the 1st to its last day** (his, 1 December 2026). It was
// four Sunday to Saturday weeks at first (13 November), which by the summer
// would have run from one month into the next and never matched the office's
// monthly profit and loss. It is a row in weekly_reports with weeks = 4, the
// marker kept from then, and week_start always the 1st (migration 018).
//
// **Read from the days, not added up from the weeks.** The till, the invoices
// and the hours are all kept a day at a time, so the month is worked out from
// its own days, read fresh while it is a draft and frozen when it is sent. The
// weekly mails already sent are not its source: a week can be split between
// two months, and an invoice typed after its week went out belongs in the month
// all the same. Where a sent week now reads differently it is said as a
// warning (monthWarnings), never added in quietly.
//
// **What only a week has** (reviews, ratings and refunds) goes to the month
// holding four or more of that week's days, which is the month its Wednesday
// is in (his, 16 November 2026). November 2026 owns the weeks of 1, 8, 15 and
// 22 November; the week of 29 November, two days of it November's, is
// December's.
//
// **Delivery platforms, typed for the month** (his, 5 December 2026). Their
// statements run Monday to Sunday, so the weekly way, a statement's share
// applied to our days, does not fit a calendar month. Each platform's
// commission for the month is typed as one euro figure instead, from its
// statements or invoices, and the share beside it is of what it took in the
// month. Net earnings are after them, the same as a week's. A platform not yet
// typed holds the month, and nought is an answer.
//
// **Overheads typed once a month** (his, 1 December 2026), as the office's
// monthly profit and loss has them: the bills come monthly, and the weekly
// lines spread over a month came to about €8,000 against the office's €12,300
// to €12,700, without the kiosk or the marketing. A month's lines carry from
// the month before, the way a week's do, and a line never typed holds it back.

import { addDays, weekStartOf, weekNumber, shortDate, monthStart, addMonths, monthLabel, monthName, todayISO } from '@/lib/dates'
import { num, round2, fmtMoney } from '@/lib/format'
import { reportFigures, figureGaps, claimState, daysReadiness, platformShare } from '@/lib/weeklyReport'
import { personWeek, unanswered, peopleFor } from '@/lib/timesheet'

// The marker in weekly_reports.weeks. 4 because the first monthly report was
// four weeks; the column was kept rather than renamed, so the live app and the
// database never disagreed about it between a migration and a release.
export const MONTHLY = 4
export const isMonthly = report => report?.weeks === MONTHLY

// October 2026 can be made, to try it on. The Reports badge only asks from
// November, the first month made after the change.
export const FIRST_MONTH = '2026-10-01'
export const FIRST_OWED = '2026-11-01'

// The sections a monthly report opens with: money, his pick of 13 November,
// because the prices, checklists, paperwork and actions are about one week or
// one day and do not add up. A month after the first takes the month before's.
export const MONTH_SECTIONS = [
    { key: 'sales_costs', title: 'Sales and costs' },
    { key: 'profit_loss', title: 'Profit and loss' },
    { key: 'online_sales', title: 'Online sales' },
    { key: 'corporate_sales', title: 'Corporate sales' },
]

// The overhead lines a restaurant's first monthly report opens with, in the
// order of the office's monthly profit and loss (September and October 2026),
// empty until typed. The weekly keys where the line is the same one.
export const MONTH_OVERHEADS = [
    { key: 'gas_electric', label: 'Gas and electric' },
    { key: 'it_fee', label: 'IT fee / software support' },
    { key: 'kiosk', label: 'Kiosk cost' },
    { key: 'merchant', label: 'Merchant service / Elavon' },
    { key: 'rent', label: 'Rent' },
    { key: 'repairs', label: 'Repairs and maintenance' },
    { key: 'waste_collection', label: 'Waste' },
    { key: 'ecolab', label: 'Ecolab / pest control / environmental' },
    { key: 'royalty', label: 'Royalty' },
    { key: 'insurance', label: 'Insurance' },
    { key: 'rates', label: 'Rates / service charge' },
    { key: 'health_safety', label: 'Health and safety / training / uniforms' },
    { key: 'fire_safety', label: 'Fire safety' },
    { key: 'equipment_lease', label: 'Equipment lease' },
    { key: 'marketing_spend', label: 'Marketing / sponsorship' },
    { key: 'stationery', label: 'Office stationery' },
]

// The last day of the month that starts on `start`.
export function monthEnd(start) {
    return addDays(addMonths(monthStart(start), 1), -1)
}

// The month a Sunday to Saturday week belongs to: the one holding four or more
// of its days, which is the one its Wednesday is in.
export function ownerMonth(weekStart) {
    return monthStart(addDays(weekStart, 3))
}

// Everything about the month a date is in: its first and last day, every date
// in it, and the weeks that touch it, each with how many of its days are the
// month's and whether its reviews belong here.
export function monthOf(dateStr) {
    if (!dateStr) return null
    const start = monthStart(dateStr)
    const end = monthEnd(start)
    const dates = []
    for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d)

    const weeks = []
    for (let w = weekStartOf(start); w <= end; w = addDays(w, 7)) {
        let inMonth = 0
        for (let i = 0; i < 7; i++) {
            const d = addDays(w, i)
            if (d >= start && d <= end) inMonth++
        }
        weeks.push({ start: w, inMonth, owned: ownerMonth(w) === start })
    }
    const owned = weeks.filter(w => w.owned).map(w => w.start)

    return {
        start,
        end,
        days: dates.length,
        dates,
        label: monthLabel(start),
        weeks,
        owned,
        lastOwned: owned[owned.length - 1] || null,
        // The days the reads cover: the touching weeks, Sunday to Saturday,
        // so a refund claim counted on a Sunday before the 1st is there to be
        // weighed (monthSpend).
        from: weeks[0].start,
        to: addDays(weeks[weeks.length - 1].start, 6),
    }
}

// "1 Nov to 30 Nov 2026".
export function monthWords(start) {
    const end = monthEnd(start)
    return `${shortDate(start)} to ${shortDate(end)} ${end.slice(0, 4)}`
}

// The months to show on the Reports list beside the weeks it lists: each one
// that one of those weeks belongs to, once it has ended, from October 2026.
// Newest first, like the weeks.
export function monthsListed(weeks = [], today = todayISO()) {
    const out = []
    for (const w of weeks) {
        const start = ownerMonth(w)
        if (out.includes(start) || start < FIRST_MONTH || monthEnd(start) >= today) continue
        out.push(start)
    }
    return out.sort().reverse()
}

const inRange = (rows, key, from, to) => (rows || []).filter(r => r[key] >= from && r[key] <= to)

// What the month spent, from invoice_cost_by_category over the touching weeks.
// An invoice is the month's by its date. A refund claim is dated on the
// Sunday of the week it was counted in, and goes with that week, to the month
// that owns it, the same as the week's reviews and refunds.
export function monthSpend(rows = [], month) {
    return (rows || []).filter(r => (r.came_from === 'claim'
        ? ownerMonth(r.cost_date) === month.start
        : r.cost_date >= month.start && r.cost_date <= month.end))
}

// The month's figures, in the shape a week's figures have, so everything that
// reads a week's figures reads these. What only a month has is under `month`.
// Every share is worked out from the month's totals (reportFigures), never as
// an average of weeks.
//
// `days`, `spend` and `labour` are the reads over the touching weeks; this
// keeps the month's own. `overheads` are the month's typed lines, `delivery`
// its typed platform lines (monthDelivery's rows).
export function monthFigures({ month, days = [], spend = [], labour = [], overheads = [], delivery = [] }) {
    const figures = reportFigures({
        days: inRange(days, 'sale_date', month.start, month.end),
        spend: monthSpend(spend, month),
        labour: inRange(labour, 'entry_date', month.start, month.end),
        overheads,
        delivery: delivery.map(r => ({ amount: r.amount })),
    })
    return {
        ...figures,
        month: {
            shape: 1,
            start: month.start,
            end: month.end,
            days: month.days,
            delivery: true,
        },
    }
}

// Each online platform the month shows, with what was typed for it, what it
// took in the month and the share it kept of that. `items` are the month's
// profit and loss lines, `taken` what each platform took by its id. A line
// typed for a platform the month no longer shows is left out, so the total
// says only what the lines on the page say.
export function monthDelivery({ platforms = [], items = [], taken = {} }) {
    return platforms.filter(p => p.bucket === 'online_platform').map(p => {
        const item = items.find(i => i.kind === 'delivery' && i.key === p.id)
        const typed = item != null && item.amount != null
        const amount = typed ? num(item.amount) : null
        const took = num(taken[p.id])
        return { platform: p, amount, taken: took, rate: typed ? platformShare(amount, took) : null, typed }
    })
}

// A platform with nothing typed holds the month back, the way an overhead
// does. Nought is an answer.
export function deliveryUntyped(rows = [], start) {
    const open = rows.filter(r => !r.typed)
    if (!open.length) return []
    return [`Type what ${someNames(open.map(r => r.platform.name))} charged for ${monthName(start)}. `
        + 'Type 0 for one that charged nothing.']
}

const byStart = (a, b) => (a.week_start < b.week_start ? -1 : a.week_start > b.week_start ? 1 : 0)
const itemsOf = (week, key, kind) => ((week?.sections || []).find(s => s.key === key)?.items || [])
    .filter(i => i.kind === kind)

// Each online platform over the weeks the month owns: its rating at the end
// against where it started, its reviews and its refunds, counted and as the
// lines the page and the mail draw (his, 16 November 2026: one review or
// refund a line in its colours, the ones nobody wrote about summed by stars).
//
// `weeks` is the owned weekly reports, with their sections and items, and
// `ids` the online platforms shown.
export function monthOnline(weeks = [], ids = []) {
    const sorted = [...weeks].sort(byStart)
    const firstWeek = sorted[0]
    const lastWeek = sorted[sorted.length - 1]
    return ids.map(id => {
        const end = itemsOf(lastWeek, 'online_sales', 'rating').find(i => i.key === id)
        const start = itemsOf(firstWeek, 'online_sales', 'rating').find(i => i.key === id)
        const from = start?.carried_from ?? start?.amount ?? null
        const to = end?.amount ?? null

        const stars = {}
        let reviews = 0
        let refunds = 0
        let money = 0
        const quiet = {}
        const said = []
        const refundLines = []
        for (const week of sorted) {
            for (const r of itemsOf(week, 'online_sales', 'review').filter(i => i.key === id)) {
                const count = num(r.meta?.count) || 1
                reviews += count
                const s = num(r.meta?.stars)
                if (s) stars[s] = (stars[s] || 0) + count
                const note = String(r.note || '').trim()
                if (note) said.push({ stars: s, count, note })
                else quiet[s] = (quiet[s] || 0) + count
            }
            for (const r of itemsOf(week, 'online_sales', 'refund').filter(i => i.key === id)) {
                refunds += 1
                money += round2(r.amount)
                refundLines.push({ amount: round2(r.amount), note: String(r.note || '').trim(), claim: claimState(r) })
            }
        }
        const reviewLines = [
            ...Object.entries(quiet).map(([s, count]) => ({ stars: num(s), count, note: '' })),
            ...said,
        ].sort((a, b) => b.stars - a.stars || (a.note ? 1 : 0) - (b.note ? 1 : 0))
        return {
            id,
            rating: to == null && from == null ? null : { from: from == null ? null : num(from), to: to == null ? null : num(to) },
            reviews: { count: reviews, stars, lines: reviewLines },
            refunds: { count: refunds, money: round2(money), lines: refundLines },
        }
    })
}

// The month's ratings, reviews and refunds as the items a week's online
// section holds, so the monthly report draws them with the week's own blocks.
// Built from what monthOnline froze, so a sent monthly report shows what it
// was sent with. The mail has its own copy (email.js), held equal by a test.
export function monthOnlineItems(online = []) {
    const items = []
    for (const o of online) {
        if (o.rating) {
            items.push({ id: `rating-${o.id}`, kind: 'rating', key: o.id, amount: o.rating.to, carried_from: o.rating.from })
        }
        ;(o.reviews?.lines || []).forEach((r, i) => items.push({
            id: `review-${o.id}-${i}`, kind: 'review', key: o.id, note: r.note, meta: { stars: r.stars, count: r.count },
        }))
        ;(o.refunds?.lines || []).forEach((r, i) => items.push({
            id: `refund-${o.id}-${i}`, kind: 'refund', key: o.id, amount: r.amount, note: r.note, meta: { claim: r.claim },
        }))
    }
    return items
}

// The overhead lines a new monthly report opens with. The month before's,
// carried with their amounts and locked, the way a week's carry; the first
// monthly report a restaurant writes gets the office's sixteen lines, empty.
// Only overheads: a month carries no ratings, actions or claims of its own.
//
// `previous` is the last monthly report, with its sections and their items.
export function openingOverheads(previous) {
    const before = (previous?.sections || []).find(s => s.key === 'profit_loss')
    const lines = (before?.report_items || before?.items || []).filter(i => i.kind === 'overhead')
    if (lines.length) {
        // As carriedItems carries a week's, except that a line the month
        // before never had typed (a draft never sent) carries as never typed,
        // not as nought, so it is still asked for.
        return lines.map(i => {
            const amount = i.amount == null ? null : num(i.amount)
            return { kind: 'overhead', key: i.key, label: i.label, amount, carried_from: amount, sort_order: i.sort_order ?? 0, meta: {} }
        })
    }
    return MONTH_OVERHEADS.map((o, i) => ({
        kind: 'overhead', key: o.key, label: o.label, amount: null, carried_from: null, sort_order: i, meta: {},
    }))
}

// "Kiosk cost, Rent and 3 more". Names, because a count only sends somebody
// to look.
function someNames(names) {
    if (names.length <= 3) {
        return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    }
    return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

// A line never typed holds the month back; a carried one never does. Nought is
// an answer, so a bill that did not come this month is typed as 0.
export function overheadsUntyped(items = [], start) {
    const open = items.filter(i => i.kind === 'overhead' && i.amount == null)
    if (!open.length) return []
    return [`Type ${open.length === 1 ? 'the overhead' : 'the overheads'} for ${monthName(start)}: `
        + `${someNames(open.map(i => i.label || 'a line'))}. Type 0 for any there was none of.`]
}

// Is every day of the month in? The same rule a week has (daysReadiness): a
// day nobody entered holds it, a closed day does not, and a drawer out against
// the till is only said. `unanswered` is monthUnanswered's.
export function monthReadiness(month, days, tenders, unanswered = []) {
    return daysReadiness(month.dates, inRange(days, 'sale_date', month.start, month.end), tenders, unanswered)
}

// The timesheet questions on the month's own days: a rostered shift with
// nothing said, a till time changed with no comment, a clock in with no clock
// out. Asked of each week that touches the month, as if it had ended, so the
// last days of a month are asked about before their week is over, and kept to
// the month's days. One entry a person, their days from every week together.
export function monthUnanswered({ month, team = [], entries = [], absences = [], shifts = [], imported = new Set(), archived = new Set() }) {
    const inMonth = d => d >= month.start && d <= month.end
    const people = new Map()
    for (const { start: w } of month.weeks) {
        const rows = peopleFor(team, entries, w, addDays(w, 6))
            .map(person => personWeek({
                person, weekStart: w, entries, absences, shifts,
                imported: imported.has(w), today: addDays(w, 7),
            }))
            .map(row => ({ ...row, days: row.days.filter(d => inMonth(d.date)) }))
        for (const said of unanswered(rows, archived)) {
            const key = said.person.id || said.person.full_name
            const was = people.get(key)
            people.set(key, was
                ? { ...was, days: [...was.days, ...said.days], changed: [...was.changed, ...said.changed], open: [...was.open, ...said.open] }
                : said)
        }
    }
    return [...people.values()]
}

// What stands between the month and being sent, besides its own lines: each
// week it owns not sent yet, or reopened and not sent again. Its reviews and
// refunds are those weeks', and a week still being written has not said them.
// A sentence each, with a link to the week where there is one.
export function monthBlockers(month, weeks = []) {
    const out = []
    for (const w of month.owned) {
        const row = weeks.find(r => r.week_start === w)
        const name = `Week ${weekNumber(w)}`
        if (!row) {
            out.push({ text: `${name} has no report sent yet. Its reviews and refunds belong to this month.`, to: '/reports', link: 'Open Reports' })
        } else if (row.status !== 'published') {
            out.push({
                text: `${name} is ${row.send_count > 0 ? 'reopened' : 'not sent yet'}. Its reviews and refunds belong to this month.`,
                to: `/reports/${row.id}`,
                link: `Open week ${weekNumber(w)}`,
            })
        }
    }
    return out
}

// A day of the month nobody has entered holds the report itself too, not only
// Start on the list: a day can go missing after the month was started, and a
// month sent short of a day looks like a month. Named, with the week to open.
// A closed day is an answer. `days` is the sales_records rows read.
export function missingDaysHeld(month, days = []) {
    const entered = new Set((days || []).map(d => d.sale_date))
    const missing = month.dates.filter(d => !entered.has(d))
    if (!missing.length) return []
    const names = missing.map(shortDate)
    return [{
        text: `${someNames(names)} ${missing.length === 1 ? 'has' : 'have'} no figures yet. Enter `
            + `${missing.length === 1 ? 'it' : 'them'} on Weekly sales, or mark ${missing.length === 1 ? 'it' : 'them'} closed.`,
        to: `/sales/weekly?week=${weekStartOf(missing[0])}`,
        link: 'Open Weekly sales',
    }]
}

// The weeks that touch the month as they read today, Sunday to Saturday, for
// telling when one changed after its mail went: the same arithmetic as a week.
export function weeksToday({ month, days = [], spend = [], labour = [] }) {
    const out = {}
    for (const { start: w } of month.weeks) {
        const end = addDays(w, 6)
        out[w] = reportFigures({
            days: inRange(days, 'sale_date', w, end),
            spend: inRange(spend, 'cost_date', w, end),
            labour: inRange(labour, 'entry_date', w, end),
        })
    }
    return out
}

const DRIFT = [
    ['net', 'net sales'],
    ['food', 'food'],
    ['packaging', 'packaging and cleaning'],
    ['labour', 'labour'],
]

// What the page warns about before sending, never a reason to hold it: the
// month's own gaps (no hours, no invoices), and each week wholly inside it
// that was sent and now reads differently. The month uses today's figure; the
// week is reopened and sent again if its own mail should say it too. A week
// split with another month is left out: its change may be on the other
// month's days, and would read as this month's.
export function monthWarnings({ month, figures, weeks = [], today = null }) {
    const out = figures ? figureGaps(figures, 'month') : []
    const inside = w => !month || (w.week_start >= month.start && addDays(w.week_start, 6) <= month.end)
    for (const w of [...weeks].sort(byStart)) {
        if (w.status !== 'published' || !w.figures || !inside(w)) continue
        const now = today?.[w.week_start]
        if (!now) continue
        const name = `Week ${weekNumber(w.week_start)}`
        for (const [key, label] of DRIFT) {
            const diff = round2(num(now[key]) - round2(w.figures[key]))
            if (Math.abs(diff) < 0.01) continue
            out.push(`${name}'s mail said ${label} ${fmtMoney(w.figures[key])}; it reads ${fmtMoney(now[key])} `
                + 'today. This month uses today\'s figure.')
        }
    }
    return out
}

// The weeks sent again since the monthly report went out, by comparing what
// it was sent beside with the weeks as they are now.
export function sentAgain(made = [], weeks = []) {
    return made.filter(m => {
        const now = weeks.find(w => w.week_start === m.week_start)
        return now && num(now.send_count) > num(m.send_count)
    }).map(m => m.week_start)
}
