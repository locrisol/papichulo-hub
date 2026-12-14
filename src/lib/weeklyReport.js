// The weekly report.
//
// Everything in here is arithmetic and rules, kept out of the pages so it can
// be tested without a database or a browser. The pages fetch, this decides.

import { weekDates, weekStartOf, todayISO, addDays, dayMonth, WEEKDAY_NAMES } from '@/lib/dates'
import { tendersToShow, tenderVariance, platformsToShow, num } from '@/lib/salesTenders'
import { byWeek } from '@/lib/reportChart'
import { round2, fmtMoney } from '@/lib/format'
import { spendOn, FOOD, PACKAGING } from '@/lib/invoiceCategories'

// The sections every report starts with, in the order they are read.
//
// A restaurant can add its own and drop any of these, and after the first
// week the list comes from the week before rather than from here. This is
// only what a restaurant that has never written one gets.
export const DEFAULT_SECTIONS = [
    { key: 'sales_costs', title: 'Sales and costs' },
    { key: 'profit_loss', title: 'Weekly profit and loss' },
    { key: 'prices_suppliers', title: 'Prices and suppliers' },
    { key: 'online_sales', title: 'Online sales' },
    { key: 'corporate_sales', title: 'Corporate sales' },
    { key: 'people_ops', title: 'People and operations' },
    { key: 'marketing', title: 'Marketing and sales development' },
    { key: 'support_actions', title: 'Support / actions needed' },
    // Asked for on 27 September: the state of each checklist, at the end of
    // the report. atEnd because he said the end, so it goes after anything a
    // restaurant added of its own rather than straight after the actions.
    { key: 'cleaning', title: 'Cleaning', atEnd: true },
]

// The overhead lines a first report offers. Every one of them is a guess at
// zero: the point is the list, so nobody has to remember that insurance
// exists. After the first week they carry across with whatever was typed.
export const DEFAULT_OVERHEADS = [
    { key: 'gas_electric', label: 'Gas and electric' },
    { key: 'rent', label: 'Rent' },
    { key: 'rates', label: 'Rates / service charge' },
    { key: 'it_fee', label: 'IT fee / software support' },
    { key: 'merchant', label: 'Merchant service' },
    { key: 'insurance', label: 'Insurance' },
    { key: 'repairs', label: 'Repairs and maintenance' },
    { key: 'waste_collection', label: 'Waste' },
    { key: 'equipment_lease', label: 'Equipment lease' },
    { key: 'health_safety', label: 'Health and safety / training / uniforms' },
    { key: 'fire_safety', label: 'Fire safety' },
    { key: 'marketing_spend', label: 'Marketing / sponsorship' },
    { key: 'stationery', label: 'Office stationery' },
    { key: 'finance', label: 'Finance charges' },
]

// Is this section the restaurant's own, rather than one the report comes with?
//
// One question, because the answer settles both of the things that can be done
// to a section. Its own can be renamed and dropped, since a heading somebody
// typed is theirs to change or be rid of. The eight built in can be neither: a
// report missing its profit and loss is not a shorter report, it is a broken
// one, and a heading that says one thing in August and another in September
// makes two weeks harder to read rather than one easier.
//
// A week with nothing to say under a built in heading leaves it empty, which is
// what a quiet week looks like.
export function isOwnSection(section) {
    return !DEFAULT_SECTIONS.some(d => d.key === section?.key)
}

// The sections a new week starts with.
//
// Last week's list, so a section somebody added keeps appearing and a heading
// somebody renamed keeps its new name. **Plus any built-in one it is missing**,
// in its place: a built-in section cannot be dropped, so one that is missing
// is one the report did not have yet when last week was written, the way
// Prices and suppliers arrived in September. It goes straight after the
// built-in section it follows in the default list, and the week before's
// own sections stay where they were.
export function sectionsFor(previous) {
    if (!previous?.length) return DEFAULT_SECTIONS.map(s => ({ key: s.key, title: s.title }))

    const out = previous.map(s => ({ key: s.key, title: s.title }))
    DEFAULT_SECTIONS.forEach((wanted, i) => {
        if (out.some(s => s.key === wanted.key)) return
        const before = DEFAULT_SECTIONS.slice(0, i).reverse().find(d => out.some(s => s.key === d.key))
        const at = wanted.atEnd ? out.length : before ? out.findIndex(s => s.key === before.key) + 1 : 0
        out.splice(at, 0, { key: wanted.key, title: wanted.title })
    })
    return out
}

// A key for a section somebody typed the title of.
//
// Made once, when the section is created, and never again. The title is free
// to change afterwards without orphaning anything inside it, which is the same
// reason sales_tenders separates its key from its label.
export function sectionKey(title, taken = []) {
    const base = String(title || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'section'

    if (!taken.includes(base)) return base

    let n = 2
    while (taken.includes(`${base}_${n}`)) n++
    return `${base}_${n}`
}

// ---------------------------------------------------------------------------
// Is the week finished?
// ---------------------------------------------------------------------------

// A report built on four days of a seven day week is worse than no report,
// because it looks like a report. So a week cannot be started until every one
// of its days has been entered, or marked closed.
//
// A day that is entered but does not balance against the till is a different
// thing and does not block anything. Net sales is its own column, not a sum of
// the till rows, so a day three euro short still reports the right figure. What
// the variance says is that somebody was over or short on the drawer, which is
// worth putting in front of a manager and is not a reason to stop a correct
// report being written. It comes back as a warning instead.
//
// `days` is the sales_records rows for the week, `tenders` every till row for
// the restaurant, and `unanswered` the people who have a rostered shift that
// week with nothing said about it on the timesheet.
//
// A week is not ready while somebody was down to work and nobody has said
// whether they did. That is a harder line than the missing sales day, and on
// purpose: labour is a cost on this report, and a week missing a shift reports
// a wage bill that is wrong without looking wrong.
export function weekReadiness(weekStart, days, tenders, unanswered = []) {
    return daysReadiness(weekDates(weekStart), days, tenders, unanswered)
}

// The same, over any run of dates: a week's seven, or a calendar month's for
// the monthly report (monthReadiness).
export function daysReadiness(dates, days, tenders, unanswered = []) {
    const byDate = new Map((days || []).map(d => [d.sale_date, d]))
    const shown = tendersToShow(tenders, (days || []).map(d => d.tender_sales))

    const missing = []
    const unbalanced = []

    for (const date of dates) {
        const day = byDate.get(date)
        if (!day) { missing.push(date); continue }
        if (day.is_closed) continue

        const out = tenderVariance(day.gross_sales, day.tender_sales, shown)
        if (out !== 0) unbalanced.push({ date, out })
    }

    return {
        ready: missing.length === 0 && unanswered.length === 0,
        missing,
        unbalanced,
        unanswered,
    }
}

// Which of the two is in the way of starting a week, when one is.
//
// Sales first: a week with no figures at all is the bigger hole, and the
// timesheet is easier to finish once the days are there. Worked out once so the
// badge, the sentence under it and the button cannot disagree. They did: the
// badge said Sales not finished for a week whose sales were all in and whose
// timesheet was what was missing.
export function blockedBy(readiness) {
    if (readiness?.missing?.length) return 'sales'
    if (readiness?.unanswered?.length) return 'timesheet'
    return null
}

// How many finished weeks the Reports list shows, and the badge counts.
export const WEEKS_LISTED = 10

// The weeks to offer, newest first, back as far as asked.
//
// Only weeks that have ended. The current one is not on the list at all, since
// offering a week that cannot be started only invites the question why.
export function reportableWeeks(count = 12, today = todayISO()) {
    const out = []
    let week = weekStartOf(today)
    for (let i = 0; i < count; i++) {
        week = addDays(week, -7)
        out.push(week)
    }
    return out
}

// ---------------------------------------------------------------------------
// The figures
// ---------------------------------------------------------------------------

// Everything the report says about money, worked out once.
//
// Percentages are against net sales, matching the cost dashboard, because that
// is what the business actually keeps. Gross is carried alongside for the few
// places that still quote it.
//
// Closed days are left out of the totals: they have no sales and would only
// drag the denominator down.
export function reportFigures({ days = [], spend = [], labour = [], overheads = [], delivery = [] }) {
    const trading = days.filter(d => !d.is_closed)
    // How many days of labour were entered, not just what they came to. Nought
    // and nought are the same number and mean completely different things: a
    // week nobody worked, which never happens, or a week nobody typed in.
    const labourDays = labour.filter(l => num(l.labour_cost) > 0).length

    const net = trading.reduce((t, d) => t + num(d.net_sales), 0)
    const gross = trading.reduce((t, d) => t + num(d.gross_sales), 0)

    // Out of invoice_cost_by_category rather than off the invoices themselves.
    // The view splits a mixed delivery the way the money actually went, and it
    // takes off anything claimed back at the door that has not been credited
    // yet, because money asked back was never spent.
    const food = spendOn(spend, FOOD)
    const packaging = spendOn(spend, PACKAGING)

    const labourCost = labour.reduce((t, l) => t + num(l.labour_cost), 0)

    // There is nowhere to type a delivery total. It is the platform lines
    // added up, so it cannot say something they do not.
    const deliveryTotal = delivery.reduce((t, d) => t + num(d.amount), 0)
    const standing = overheads.reduce((t, o) => t + num(o.amount), 0)
    const overhead = standing + deliveryTotal

    // What it cost to sell what was sold: the food, what it was wrapped in, and
    // the people who made it. Everything below this line is a standing cost
    // that would have been paid whether anybody came in or not.
    const costOfSales = food + packaging + labourCost

    const grossMargin = net - food - packaging
    const grossProfit = net - costOfSales
    const earnings = grossProfit - overhead

    const totals = {
        net, gross, food, packaging, labour: labourCost, deliveryTotal, standing, overhead,
        grossMargin, grossProfit, earnings,
        // The cost of making the food and paying the people who made it. On the
        // spreadsheet this line is what the two costs above are read against,
        // so it belongs here rather than being left for anybody to add up.
        costOfSales,
    }

    return {
        ...totals,
        ...sharesFrom(totals),

        tradingDays: trading.length,
        labourDays,
        // Whether anything at all was spent, which is a different question
        // from what it came to. A claim does not count here: it comes off a
        // week, it never puts anything into one, and a week with nothing but a
        // claim on it is still a week with no invoices in it.
        foodEntries: entriesOn(spend, FOOD),
        packagingEntries: entriesOn(spend, PACKAGING),
    }
}

// Every share the report gives, worked out from the totals.
//
// Percentages are against net sales, matching the cost dashboard; a few carry
// a share of gross too. The monthly report (monthReport.js) works its shares
// out here as well, from the month's totals: an average of weekly shares is a
// different and wrong number (October 2026: food 33.23% of four weeks' net,
// against 33.55% for the average of the four).
export function sharesFrom(t) {
    const share = amount => (num(t.net) > 0 ? (num(amount) / num(t.net)) * 100 : null)
    const shareGross = amount => (num(t.gross) > 0 ? (num(amount) / num(t.gross)) * 100 : null)
    return {
        foodPct: share(t.food), foodPctGross: shareGross(t.food),
        packagingPct: share(t.packaging), packagingPctGross: shareGross(t.packaging),
        labourPct: share(t.labour), labourPctGross: shareGross(t.labour),
        overheadPct: share(t.overhead),
        grossMarginPct: share(t.grossMargin),
        grossProfitPct: share(t.grossProfit),
        earningsPct: share(t.earnings), earningsPctGross: shareGross(t.earnings),
        costOfSalesPct: share(t.costOfSales),
    }
}

// Rows that came off a piece of paper.
//
// The cost view carries claims as well, as a negative against the week they
// happened in, and a claim is not evidence that anything was bought.
function onPaper(spend, cats) {
    return (spend || []).filter(r => cats.includes(r.category) && r.came_from !== 'claim')
}

// How many entries those are. The view has a row per supplier on a category
// and day since 019, where it had one, so the lines are counted a day and a
// category at a time as they always were; a header is one invoice and counts
// as itself. A count that moved with the number of suppliers would be frozen
// into the report differently for the same week.
function entriesOn(spend, cats) {
    const rows = onPaper(spend, cats)
    const lines = new Set(rows.filter(r => r.came_from === 'lines').map(r => `${r.cost_date}|${r.category}`))
    return lines.size + rows.filter(r => r.came_from !== 'lines').length
}

// What is missing before this week can be believed.
//
// The list page already refuses a week with a day of sales nobody entered. This
// is the same rule for the other side of the report: a week showing no wages is
// not a week that cost nothing to run, it is a week nobody has done the labour
// on yet, and it will quietly report a profit twice what it should be.
//
// Sentences rather than a flag, because "these figures are wrong" helps nobody
// who cannot see which ones. `span` is 'week', or 'month' for the monthly
// report. The mail has its own copy (email.js), held equal by a test.
export function figureGaps(figures, span = 'week') {
    const out = []
    const days = figures.tradingDays

    if (figures.labourDays === 0) {
        out.push(`No hours have been entered for this ${span}, so labour is counted as zero `
            + 'and net earnings are far higher than they really are.')
    } else if (days > 0 && figures.labourDays < days) {
        out.push(`Hours are entered for ${figures.labourDays} of the ${days} days traded, `
            + 'so labour is lower than it really was.')
    }

    if (figures.foodEntries === 0) {
        out.push(`No food invoices are dated in this ${span}.`)
    }

    if (figures.packagingEntries === 0) {
        out.push(`No packaging or cleaning invoices are dated in this ${span}.`)
    }

    return out
}

// What one platform's own takings went on.
//
// A euro figure is typed each week rather than a rate, because promotions,
// penalties and the odd goodwill credit move it, and a rate that is right in
// March is wrong by June without anybody noticing.
export function platformShare(cost, sales) {
    const s = num(sales)
    if (s <= 0) return null
    return (num(cost) / s) * 100
}

// ---------------------------------------------------------------------------
// The delivery platforms' own week
// ---------------------------------------------------------------------------

// **Deliveroo, Just Eat and Uber Eats bill Monday to Sunday, and our week runs
// Sunday to Saturday.** He raised it on 27 September: writing up 20 to 26
// September, every figure was there except what the platforms charged,
// because their statements for Monday 21 to Sunday 27 only come out on Monday
// 28.
//
// So the figure typed is the statement exactly as the platform sent it, and
// the report never pretends it covers our week. It is compared with what that
// platform took over the statement's own seven days, which gives the share it
// kept, and that share is applied to what it took in our week. That is the
// cost that goes into the profit and loss. The statement's Sunday is the day
// after our week ends, which is why that Sunday has to be entered before the
// report can go.
export function statementWeek(weekStart) {
    return {
        from: addDays(weekStart, 1),
        to: addDays(weekStart, 7),
        // The Monday the statements come out, and the first day the report
        // can be sent.
        out: addDays(weekStart, 8),
    }
}

// "Monday 28 September".
export function dayWords(date) {
    return `${WEEKDAY_NAMES[new Date(date + 'T00:00:00').getDay()]} ${dayMonth(date)}`
}

// "Monday 21 to Sunday 27 September", or across a month end "Monday 28
// September to Sunday 4 October".
export function statementWords(weekStart) {
    const { from, to } = statementWeek(weekStart)
    const first = from.slice(0, 7) === to.slice(0, 7)
        ? `${WEEKDAY_NAMES[new Date(from + 'T00:00:00').getDay()]} ${Number(from.slice(8))}`
        : dayWords(from)
    return `${first} to ${dayWords(to)}`
}

// What a platform took between two dates, off the tracking rows beside the
// till. By the platform's key, which is what platform_sales is kept under, so
// a platform renamed since is still found.
export function platformTaken(days, key, from, to) {
    return (days || [])
        .filter(d => d.sale_date >= from && d.sale_date <= to)
        .reduce((t, d) => t + num(d.platform_sales?.[key]), 0)
}

// What each platform took, week by week, with the online and Corporate totals,
// for the report's charts. A map from each week's Sunday to its row.
//
// Every platform that took money on one of these days counts, retired ones
// included. Only the platforms this week shows used to count, so retiring one
// took everything it had ever taken out of every past week's total.
export function platformWeeks({ platforms = [], days = [], weeks = [] }) {
    const counted = platformsToShow(platforms, days.map(d => d.platform_sales))
    const taken = counted.map(p => [p, byWeek(days, 'sale_date', d => d.platform_sales?.[p.key])])

    return new Map(weeks.map(week => {
        const row = { onlineTotal: 0, corporateTotal: 0 }
        for (const [p, inWeek] of taken) {
            const amount = inWeek.get(week) || 0
            row[`p_${p.id}`] = amount
            if (p.bucket === 'online_platform') row.onlineTotal += amount
            else row.corporateTotal += amount
        }
        return [week, row]
    }))
}

// What one platform cost in our week.
//
// Nothing typed is nothing known, not nought: the line says so and the report
// cannot go. A statement with nothing taken over its seven days (a penalty on a
// quiet week) has no share to work out, so it counts as it stands.
export function deliveryCost({ statement, statementTaken, weekTaken }) {
    if (statement == null || statement === '') return { typed: false, rate: null, cost: 0 }
    const bill = num(statement)
    const over = num(statementTaken)
    if (over <= 0) return { typed: true, rate: null, cost: round2(bill) }
    return {
        typed: true,
        rate: (bill / over) * 100,
        cost: round2((bill * num(weekTaken)) / over),
    }
}

// One row per online platform: its statement, what it took over the
// statement's week and over ours, the share it kept and what that cost us.
//
// `days` has to reach the Sunday after the week, or the statement's takings
// are a day short. `items` is the report's own lines, where the statement is
// kept against the platform's id.
export function deliveryRows({ platforms = [], items = [], days = [], weekStart }) {
    const { from, to } = statementWeek(weekStart)
    const weekEnd = addDays(weekStart, 6)
    const typed = new Map(items.filter(i => i.kind === 'delivery').map(i => [i.key, i]))

    return platforms.map(platform => {
        const item = typed.get(platform.id)
        const statementTaken = platformTaken(days, platform.key, from, to)
        const weekTaken = platformTaken(days, platform.key, weekStart, weekEnd)
        return {
            platform,
            statement: item ? num(item.amount) : null,
            statementTaken,
            weekTaken,
            ...deliveryCost({ statement: item?.amount ?? null, statementTaken, weekTaken }),
        }
    })
}

// Whether the Sunday the statements end on has its online platform figures.
//
// A day marked closed has its answer. Otherwise at least one online platform
// has to have a figure on it: platform_sales drops a nought, so a Sunday where
// every platform genuinely took nothing cannot be told from one nobody
// entered, and that Sunday has not happened here.
export function statementSundayIn(days, platforms, weekStart) {
    const { to } = statementWeek(weekStart)
    const day = (days || []).find(d => d.sale_date === to)
    if (!day) return false
    if (day.is_closed) return true
    return (platforms || []).some(p => num(day.platform_sales?.[p.key]) !== 0)
}

// What stands between this report and being sent, because of the platforms.
//
// Only for a restaurant that has online platforms: the wait is for their
// statements, and a restaurant with none has nothing to wait for. Said in the
// order they come: the Monday, the Sunday, then each statement.
export function deliveryBlockers({ weekStart, today = todayISO(), rows = [], days = [] }) {
    if (!rows.length) return []
    const { to, out } = statementWeek(weekStart)
    const span = statementWords(weekStart)
    const said = []

    if (today < out) {
        said.push(`The online platforms bill Monday to Sunday, so their statements for ${span} `
            + `come out on ${dayWords(out)}. The report can be sent from then.`)
    }

    if (!statementSundayIn(days, rows.map(r => r.platform), weekStart)) {
        // A day marked closed already counts (statementSundayIn), so it says
        // so: his Sunday 11 October was shut, and nothing told him that
        // marking it closed was the answer (12 October).
        said.push(`${dayWords(to)} has no online platform sales yet. The statements run to that `
            + 'Sunday, so it is needed to work out what share each platform kept. Enter it on '
            + `Weekly sales, in the week starting ${dayMonth(to)}, or mark the day Closed there if the restaurant was shut.`)
    }

    for (const row of rows) {
        if (row.typed) continue
        if (row.statementTaken <= 0 && row.weekTaken <= 0) continue
        said.push(`Type what ${row.platform.name}'s statement for ${span} came to.`)
    }

    return said
}

// ---------------------------------------------------------------------------
// What a new week starts with
// ---------------------------------------------------------------------------

// A report opens as a copy of the one before it, minus everything that was
// only true of that week.
//
// Overheads carry with their amounts, because rent does not change and nobody
// should retype it. Ratings carry, because a platform score is a standing
// figure and only worth mentioning when it moves. Actions carry until they are
// ticked off, with the week they first appeared, which is the whole point of
// them: a thing nobody did stays visible instead of quietly dropping out.
//
// Refunds, reviews and comments do not carry. They belong to their week. A
// refund claimed and not yet answered does, as a claim of its own: see
// claimState.
//
// Every one has a meta, empty when there is nothing in it. They are saved
// together, and a row missing a column the others have is sent as null for
// it, which meta refuses: week 40 would not open once week 39's actions had
// comments and its overheads had no meta (12 October).
export function carriedItems(previousItems = [], weekStart, previousWeekStart = addDays(weekStart, -7)) {
    const out = []

    for (const item of previousItems) {
        const claim = carriedClaim(item, previousWeekStart)
        if (claim) out.push(claim)
        if (item.kind === 'overhead') {
            out.push({
                kind: 'overhead', key: item.key, label: item.label,
                amount: num(item.amount), carried_from: num(item.amount),
                sort_order: item.sort_order, meta: {},
            })
        } else if (item.kind === 'rating') {
            out.push({
                kind: 'rating', key: item.key, label: item.label,
                amount: item.amount == null ? null : num(item.amount),
                carried_from: item.amount == null ? null : num(item.amount),
                sort_order: item.sort_order, meta: {},
            })
        } else if (item.kind === 'action' && !item.done_on) {
            out.push({
                kind: 'action', key: item.key, label: item.label,
                note: item.note, sort_order: item.sort_order,
                opened_on: item.opened_on || weekStart,
                // Its comments go with it, every week's, each with its day.
                meta: Array.isArray(item.meta?.comments) && item.meta.comments.length
                    ? { comments: item.meta.comments } : {},
            })
        }
    }

    return out
}

// ---------------------------------------------------------------------------
// Refund claims
// ---------------------------------------------------------------------------

// What happened to the money on a refund, his of 7 October.
//
// Claiming a refund back from a platform is asking, not getting: the answer
// comes later by email, or as an adjustment on a statement. So a refund is
// one of four: not claimed, claimed and waiting, paid back, or refused. The
// answer can already be in by the time the report is written, so all four
// are offered on the week's own refund.
//
// One still waiting carries to the next week as a refund_claim, and that has
// to be answered before the week can go out: paid back, refused, or still
// waiting, which carries it again. It stays on every report until it is
// paid back or refused.
//
// Before this a refund was claimed or not, in meta.claimed, and claimed is
// read as waiting: nobody had said what came of it.
export const CLAIM_STATES = ['none', 'waiting', 'back', 'refused']
export const CLAIM_ANSWERS = ['waiting', 'back', 'refused']

export function claimState(item) {
    const said = item?.meta?.claim
    if (CLAIM_STATES.includes(said)) return said
    return item?.meta?.claimed ? 'waiting' : 'none'
}

// The meta to save for a new state, without the old claimed flag, so the two
// can never disagree.
export function withClaim(meta, state) {
    const rest = { ...(meta || {}) }
    delete rest.claimed
    return { ...rest, claim: state }
}

// A carried claim's answer for this week, or null while nobody has given one.
export function claimAnswer(item) {
    const said = item?.meta?.answer
    return CLAIM_ANSWERS.includes(said) ? said : null
}

// What carries from last week's refund or claim: one still waiting, with the
// week it was first claimed in. The answer is for that week only, so it starts
// empty and somebody says it again.
function carriedClaim(item, previousWeekStart) {
    const waiting = (item.kind === 'refund' && claimState(item) === 'waiting')
        || (item.kind === 'refund_claim' && claimAnswer(item) !== 'back' && claimAnswer(item) !== 'refused')
    if (!waiting) return null
    return {
        kind: 'refund_claim', key: item.key, label: item.label,
        amount: Math.abs(num(item.amount)), note: item.note,
        opened_on: item.opened_on || previousWeekStart,
        sort_order: item.sort_order, meta: {},
    }
}

// Every carried claim answered before the week goes out (his, 7 October).
export function claimsUnanswered(items = []) {
    return items
        .filter(i => i.kind === 'refund_claim' && !claimAnswer(i))
        .map(i => `The ${fmtMoney(Math.abs(num(i.amount)))} claim on ${i.label} from the week of `
            + `${dayMonth(i.opened_on)} needs an answer: paid back, refused or still waiting.`)
}

// Is this line open to be typed into, rather than locked?
//
// The lock exists to stop rent being retyped every Monday, and it can only do
// that job once there is something to carry. On the very first report a
// restaurant writes there is nothing, so locking fourteen empty lines only
// makes somebody press Open fourteen times to enter figures the Hub has never
// held.
//
// Nothing carried in means the line has never been set, which is exactly the
// case that should be open: the first report, and any line added afterwards.
// From the week after, it carries and it locks.
export function startsOpen(item) {
    return item?.carried_from == null
}

// Was this line opened and changed this week?
//
// Only says yes when there is something to compare against. A line added this
// week has nothing carried, and a new line is not a change, it is a new line.
export function wasChanged(item) {
    if (!item || item.carried_from == null) return false
    return Math.abs(num(item.amount) - num(item.carried_from)) >= 0.005
}

// How long an action has been open, in whole weeks.
//
// Nought means it appeared this week. The report says "4 weeks open" rather
// than a date, because how long it has been sitting there is the thing that
// makes somebody act on it.
export function weeksOpen(item, weekStart) {
    if (!item?.opened_on) return 0
    const from = new Date(item.opened_on + 'T00:00:00')
    const to = new Date(weekStart + 'T00:00:00')
    const days = Math.round((to - from) / 86400000)
    return Math.max(0, Math.floor(days / 7))
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

// A poor review with nothing said about it tells nobody anything. Three stars
// or under has to carry a comment before the week can go out; four and five do
// not, because a good review needs no explaining.
export const REVIEW_NEEDS_NOTE_AT_OR_BELOW = 3

export function reviewNeedsNote(item) {
    const stars = Number(item?.meta?.stars)
    if (!stars) return false
    return stars <= REVIEW_NEEDS_NOTE_AT_OR_BELOW && !String(item.note || '').trim()
}

// Everything standing between this report and being sent.
//
// Returns a list of plain sentences rather than a boolean, because "it will not
// publish" is not a useful thing to tell somebody who wants to know why.
export function blockers(items = []) {
    const out = []

    const quiet = items.filter(reviewNeedsNote)
    for (const item of quiet) {
        out.push(`The ${item.meta.stars} star review on ${item.label} needs a comment.`)
    }

    const refunds = items.filter(i => i.kind === 'refund' && !String(i.note || '').trim())
    for (const item of refunds) {
        out.push(`The refund on ${item.label} needs a note saying what it was about.`)
    }

    out.push(...claimsUnanswered(items))

    return out
}

// Every online platform says something about its reviews and its refunds
// before the week goes out (his, 7 October): one entered, or "No reviews" or
// "No refunds" pressed. An empty list could mean there were none or that
// nobody looked, and the report cannot tell the two apart.
//
// The press is kept on the platform's rating line, in meta.none, because that
// is the one line each platform has. It is said for this week only: ratings
// carry and their meta does not. One entered later wins over the press.
export function saidNothing(rating, which) {
    return !!rating?.meta?.none?.[which]
}

export function platformsUnsaid(items = [], platforms = []) {
    const out = []
    for (const p of platforms) {
        const rating = items.find(i => i.kind === 'rating' && i.key === p.id)
        const has = kind => items.some(i => i.kind === kind && i.key === p.id)
        const reviews = !has('review') && !saidNothing(rating, 'reviews')
        const refunds = !has('refund') && !saidNothing(rating, 'refunds')
        // One line a platform: three platforms made six.
        if (reviews && refunds) out.push(`${p.name}: add its reviews and refunds, or press No reviews and No refunds.`)
        else if (reviews) out.push(`${p.name}: add its reviews, or press No reviews.`)
        else if (refunds) out.push(`${p.name}: add its refunds, or press No refunds.`)
    }
    return out
}

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

// What stands between a report and being sent, split into two kinds.
//
// A blocker is something the report would be wrong to send: a poor review with
// nothing said about it, a refund with no reason. Those are refused, because
// the whole point of a card each was that somebody says what it was about, and
// a report that quietly drops the reason is worse than one that never mentioned
// the review.
//
// A warning is something the report may be wrong about: a week with no hours
// entered, no invoices. Those are said and not enforced, the same rule the list
// page uses for a day out against the till. Somebody who knows the week was
// genuinely like that should not be argued with.
//
// `held` is what the page knows stands in the way besides the report itself:
// the delivery statements not in yet, and invoice lines still on Review. A
// sentence, or { text, to, link } when the place to sort it out is another
// screen.
export function publishCheck(sections = [], figures = null, held = []) {
    const items = sections.flatMap(s => s.items || [])
    return {
        blockers: [...blockers(items), ...held],
        warnings: figures ? figureGaps(figures) : [],
    }
}

// The version stamped onto figures frozen into a report.
//
// A stored figure has to be readable years later by code that has moved on. If
// how any of this is worked out ever changes, this goes up and the reader can
// tell which rules a stored set was written under, rather than quietly
// showing a July report through September's arithmetic.
// 2, 27 September 2026: each online platform carries its statement, what it
// took over the statement's week and over ours, the share it kept and the
// cost, and deliveryTotal is those costs added up rather than the statements.
// 3, 30 September 2026: paperwork.allergenSheet, reprintDue's answer for the
// printed allergen sheet. Null means it was checked and a new one was not
// due. It is missing when it could not be checked, and on a report frozen
// before 3, because nobody asked.
// 4, 7 October 2026: each online platform has its reviews and refunds said,
// one entered or "none" pressed, before the week can go out, so the mail can
// say "Refunds: none". Before 4 an empty list may only mean nobody looked.
// paperwork.asOf and paperwork.people, the day here it was checked and how
// many were.
// 5, 19 October 2026: prices.offList, "Not what we should be buying", takes
// the place of prices.switches and prices.notRecommended, which are empty
// from 5 on; prices.codeUpdates carries the codes still asked about. A
// report without offList was sent before it, and the page and the mail draw
// the two old cards for it. Readers check for the key itself, because
// prices can be null.
// 6, 19 October 2026: paperwork.allergenSheet says changed only when the
// sheet's lines differ from the copy kept with the last print, and then
// carries the first few of them as changes ({ category, name, what }) and
// how many more. Before 6 there is no list, and changed meant anything the
// sheet is made from had been touched.
export const FIGURES_VERSION = 6

export function figuresToStore(figures, at = new Date()) {
    return { ...figures, version: FIGURES_VERSION, frozen_at: at.toISOString() }
}

// Is this report the first time it has gone out, or a correction?
//
// A correction only once an earlier send reached somebody. send_count goes up
// when the report is frozen, before the mail goes, and sent_to is written only
// once a mail has gone, so a first send that failed (Gmail dropped the
// connection twice in September) left the count at one with nobody having it.
// Counting that as sent turned the next try into "Corrected:" for owners who
// never got the first. Sent to nobody because nobody was on the list is the
// same: there is nothing to correct. The mail function asks the same thing in
// correctionSend, in its email.js, and the two have to agree.
export function isCorrection(report) {
    return (report?.send_count || 0) > 0 && report?.sent_to?.length > 0
}

// A published report whose mail never went out. sent_to is written only after
// a send, so null on a published report is a send that failed. An empty list
// is a send that went to nobody because nobody was on the list, which the
// page says already, and is not this.
export function mailMissing(report) {
    return report?.status === 'published' && report.sent_to == null
}

// Only a rating that moved is worth a sentence. One that held is noise.
export function ratingMove(item) {
    if (!item || item.amount == null || item.carried_from == null) return null
    const now = num(item.amount)
    const before = num(item.carried_from)
    if (Math.abs(now - before) < 0.005) return null
    return { from: before, to: now, up: now > before }
}
