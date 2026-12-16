// What the report's six charts are made of.
//
// Here rather than in the page because two things draw them now: the screen,
// where they are SVG and can be hovered, and the mail, where they are pictures
// drawn onto a canvas at publish time. A series list written twice is a series
// list that disagrees the first time somebody adds a platform, and the picture
// that goes out to owners is the copy nobody would notice was wrong.
//
// Only the series, the scale and the words. Where they sit on the page and how
// tall they are is the page's business, and the mail's.

import { CHART_TOTAL } from '@/lib/reportChart'
import { OTHER_SUPPLIER_COLOURS, OTHER_SUPPLIER_GREY, fixedColours } from '@/lib/supplierColours'
import { brandFor } from '@/lib/platformBrand'
import { fmtMoney, fmtPct, num } from '@/lib/format'
import { weekStartOf } from '@/lib/dates'
import { FOOD as FOOD_CATEGORIES, PACKAGING as PACKAGING_CATEGORIES } from '@/lib/invoiceCategories'

// The axis wants €14,750 rather than €14,750.00. Four gridlines each carrying
// two zeroes nobody reads is width taken off the chart itself.
const axis = v => fmtMoney(v).replace(/\.00$/, '')

// The colours off the chart that has been going out with this report for a
// year: food red, labour amber, packaging green, with net sales as the total.
// Taken down a little from the originals, which were picked for a white
// spreadsheet rather than for cream and were too light to read as a line.
const FOOD = '#BE2F24'
const LABOUR = '#BE7C1B'
const PACKAGING = '#2A8F52'

// The corporate platforms have no brand of their own, so they take a neutral
// set, ordered so the biggest is the darkest.
const CORPORATE_COLOURS = ['#1F4E5F', '#BC552B', '#2A8F52', '#8AA9B4', '#96600A', '#6B6459']

// The colour a corporate account's line has on the chart, so anything else on
// the report that stands for the account can wear the same one. `platforms` in
// the order the chart is given them, which is the order in settings.
export function accountColour(platforms, id) {
    const at = (platforms || []).findIndex(p => p.id === id)
    return CORPORATE_COLOURS[Math.max(at, 0) % CORPORATE_COLOURS.length]
}

// Every other supplier, and money with no supplier, shares one grey block (the
// shared grey), so it is plainly "the rest". The tooltip names what is inside it.
export const OTHER_SUPPLIERS = { key: 'sp_other', label: 'Other', colour: OTHER_SUPPLIER_GREY }

// Money with no supplier on it. A column of its own in the weeks, folded into
// Other when the chart is drawn.
const NO_SUPPLIER = { id: null, key: 'sp_none', label: 'No supplier' }

// What was spent with each supplier, a week at a time.
//
// **Out of the same rows the week's costs are added from**, the cost view's, so
// the blocks are the week's food plus packaging plus cleaning by construction:
// payable including VAT and deposit, less credits, open claims taken off. Only
// those three categories, so 'other' stays out exactly as it stays out of the
// report's costs. No money rule is written here, only a split.
//
// `spend` is the view's rows with supplier_id, `weeks` the Sundays the chart
// covers, `names` a Map of supplier id to name. Returns every supplier paid in
// those weeks, biggest first, with no colour: which of them get one depends on
// the weeks being shown, so the chart works that out (rankSuppliers). And a Map
// from each week to its row: a column per supplier, and `spendTotal`.
export function supplierWeeks({ spend = [], weeks = [], names = new Map() }) {
    const counted = [...FOOD_CATEGORIES, ...PACKAGING_CATEGORIES]
    const inWeeks = new Set(weeks)
    const bySupplier = new Map()
    const cells = []
    let unnamed = false

    for (const r of spend || []) {
        if (!counted.includes(r.category) || !r.cost_date) continue
        const week = weekStartOf(r.cost_date)
        if (!inWeeks.has(week)) continue
        const id = r.supplier_id || null
        cells.push({ week, id, amount: num(r.amount) })
        if (id) bySupplier.set(id, (bySupplier.get(id) || 0) + num(r.amount))
        else unnamed = true
    }

    const label = id => names.get(id) || 'Supplier'
    const suppliers = [...bySupplier.entries()]
        .sort((a, b) => b[1] - a[1] || label(a[0]).localeCompare(label(b[0])))
        .map(([id]) => ({ id, key: `sp_${id}`, label: label(id) }))
    if (unnamed) suppliers.push({ ...NO_SUPPLIER })

    const rows = new Map(weeks.map(week => [week, {
        ...Object.fromEntries(suppliers.map(s => [s.key, 0])), spendTotal: 0,
    }]))
    for (const c of cells) {
        const row = rows.get(c.week)
        row[c.id ? `sp_${c.id}` : NO_SUPPLIER.key] += c.amount
        row.spendTotal += c.amount
    }
    return { suppliers, rows }
}

// Colours for the weeks on screen. `rows` are the weeks being drawn and `pool`
// every supplier from supplierWeeks. Only suppliers with something in those weeks
// count. Sysco, Deli Meats, Henderson and Conaty are found by name and keep their
// own colour (if two names match one, the bigger wears it and the other is
// ordinary). Of the rest, the two that spent most take purple then teal. Anyone
// else, and money with no supplier, goes into Other: its column is filled in on
// each row, and `otherParts` lists what is inside it for the tooltip.
//
// Returns the series (named suppliers biggest first, which is the bottom of the
// bar, then Other last and only if there is something in it), the keys to stack,
// and the rows. The rows are copies.
export function rankSuppliers(rows, pool = []) {
    const total = key => rows.reduce((t, r) => t + num(r[key]), 0)
    // A whole cent, so a bill and its credit netting to a rounding speck do not
    // earn a colour or a "€0.00" line in the hover.
    const something = v => Math.round(num(v) * 100) !== 0
    const paid = key => rows.some(r => something(r[key]))
    const bigFirst = (a, b) => b.total - a.total || a.s.label.localeCompare(b.s.label)

    const live = pool.filter(s => s.id && paid(s.key)).map(s => ({ s, total: total(s.key) }))
    const colourOf = fixedColours([...live].sort(bigFirst).map(x => ({ key: x.s.key, name: x.s.label })))
    live.filter(x => !colourOf.has(x.s.key)).sort(bigFirst)
        .slice(0, OTHER_SUPPLIER_COLOURS.length)
        .forEach((x, i) => colourOf.set(x.s.key, OTHER_SUPPLIER_COLOURS[i]))

    const series = live.filter(x => colourOf.has(x.s.key)).sort(bigFirst)
        .map(x => ({ key: x.s.key, label: x.s.label, colour: colourOf.get(x.s.key) }))
    const folded = pool.filter(s => !colourOf.has(s.key) && paid(s.key))
    if (folded.length) series.push({ key: OTHER_SUPPLIERS.key, label: OTHER_SUPPLIERS.label, colour: OTHER_SUPPLIERS.colour })

    const out = rows.map(r => {
        const parts = folded
            .map(s => ({ key: s.key, label: s.label, amount: num(r[s.key]) }))
            .filter(p => something(p.amount))
            .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label))
        return { ...r, [OTHER_SUPPLIERS.key]: parts.reduce((t, p) => t + p.amount, 0), otherParts: parts }
    })
    return { series, stacked: series.map(s => s.key), rows: out }
}

// A line per platform, plus their total.
//
// Lines rather than a stack. A stack says the parts add up to something worth
// seeing as a whole, and what is actually wanted here is which one is climbing
// and which is not. The total is on it as the heavy line so the whole is still
// there to read.
function platformSeries(platforms, totalKey, totalLabel, branded) {
    return [
        { key: totalKey, label: totalLabel, colour: CHART_TOTAL, heavy: true },
        ...platforms.map((p, i) => ({
            key: `p_${p.id}`,
            label: p.name,
            colour: branded ? brandFor(p.name).mark : CORPORATE_COLOURS[i % CORPORATE_COLOURS.length],
        })),
    ]
}

// What each platform kept of what it took, a week at a time, and all of them
// together, as the percentage keys the delivery chart draws. Null where a week
// has no cost written up or the platform took nothing, so the chart leaves a
// gap rather than drawing a nought.
export function deliveryRates(row, platforms = []) {
    const rate = (cost, taken) => (cost == null || !(num(taken) > 0) ? null : (num(cost) / num(taken)) * 100)
    const out = { deliveryRate: rate(row.deliveryTotal, row.onlineTotal) }
    for (const p of platforms) out[`dr_${p.id}`] = rate(row[`d_${p.id}`], row[`p_${p.id}`])
    return out
}

export function chartSpecs({ onlinePlatforms = [], corporatePlatforms = [], deliveryTarget = null, suppliers = [] } = {}) {
    const specs = {}

    specs.sales = {
        title: 'Sales and costs',
        caption: 'Net sales against what it cost to make. Hover any week for its figures and what '
            + 'share of that week each cost was.',
        mailCaption: 'Net sales against what it cost to make, week by week.',
        stacked: ['food', 'labour', 'packaging'],
        shareOf: 'net',
        format: fmtMoney,
        formatAxis: axis,
        empty: 'No sales have been entered this year yet, so there is nothing to draw.',
        series: [
            { key: 'net', label: 'Net sales', colour: CHART_TOTAL, heavy: true },
            { key: 'food', label: 'Food', colour: FOOD },
            { key: 'labour', label: 'Labour', colour: LABOUR },
            { key: 'packaging', label: 'Packaging', colour: PACKAGING },
        ],
    }

    // What each platform kept of its own takings, against the target. His of
    // 4 October: the percentage is what is aimed at, 30% for every platform,
    // so the chart draws that and the line it should stay under. Against
    // total sales it would look small on every platform and say nothing.
    specs.delivery = {
        title: 'What each platform has cost',
        caption: 'What each platform kept of what it took that week'
            + (deliveryTarget ? `, against the ${deliveryTarget}% target` : '')
            + '. Weeks with no report are left as gaps rather than drawn as nothing.',
        mailCaption: 'What each platform kept of what it took, week by week.',
        pageHeading: true,
        format: v => fmtPct(v),
        formatAxis: v => `${Math.round(v)}%`,
        target: deliveryTarget ? { value: Number(deliveryTarget), label: `${deliveryTarget}% target` } : null,
        empty: 'No week has had its delivery costs entered yet. This fills in as reports are written.',
        // The platforms only, his of 4 October: an average of three rates is
        // not a rate anybody is charged, and the line to read them against is
        // the target.
        series: onlinePlatforms.map(p => ({
            key: `dr_${p.id}`,
            label: p.name,
            colour: brandFor(p.name).mark,
        })),
    }

    specs.earnings = {
        title: 'Net earnings, week by week',
        caption: "Hovering gives the euro and the share of that week's net sales, so both figures "
            + 'are on one chart rather than two scales on one axis.',
        mailCaption: 'Net earnings, week by week.',
        pageHeading: true,
        // Earnings can be negative and a scale forced to nought would flatten a
        // bad week into the floor, which is the week worth seeing clearly.
        zero: false,
        shareOf: 'net',
        format: fmtMoney,
        formatAxis: axis,
        empty: 'No week has been written up yet, so there is nothing to compare this one against.',
        series: [{ key: 'earnings', label: 'Net earnings', colour: CHART_TOTAL, heavy: true }],
    }

    specs.online = {
        title: 'Online sales',
        caption: 'What each platform took, week by week. The tracking rows from weekly sales, '
            + 'not the till, since that is what a platform statement is reconciled against.',
        mailCaption: 'What each platform took, week by week.',
        shareOf: 'onlineTotal',
        format: fmtMoney,
        formatAxis: axis,
        empty: 'Nothing has been tracked against these platforms this year yet.',
        series: platformSeries(onlinePlatforms, 'onlineTotal', 'All platforms', true),
        platforms: onlinePlatforms,
    }

    specs.corporate = {
        title: 'Corporate sales',
        caption: 'Which of them is growing. Feedr arriving and passing Lunch Team is the sort '
            + 'of thing a single week cannot show.',
        mailCaption: 'Corporate sales, week by week.',
        shareOf: 'corporateTotal',
        format: fmtMoney,
        formatAxis: axis,
        empty: 'Nothing has been tracked against these accounts this year yet.',
        series: platformSeries(corporatePlatforms, 'corporateTotal', 'All accounts', false),
        platforms: corporatePlatforms,
    }

    // One bar a week, a block per supplier, the biggest at the bottom: the order
    // rankSuppliers gives them. The share on hover is of the week's whole bill.
    specs.suppliers = {
        title: 'Spent with each supplier',
        caption: 'Hover a week, or tap it on a phone, for the euro and the share each supplier took.',
        mailCaption: 'Spent with each supplier, week by week, over the last three months.',
        // His call, 16 December 2026: three months is what matters for who we
        // buy from, so the mail draws 13 weeks. The page keeps its buttons.
        mailRange: '3m',
        bars: true,
        pageHeading: true,
        // The pool: every supplier paid in the year, with no colour yet. The
        // chart ranks them over the weeks it is showing (rankSuppliers) and
        // replaces these two with the coloured ones.
        stacked: suppliers.map(s => s.key),
        shareOf: 'spendTotal',
        format: fmtMoney,
        formatAxis: axis,
        empty: 'No invoices have been entered this year yet, so there is nothing to draw.',
        series: suppliers.map(s => ({ key: s.key, label: s.label })),
        suppliers,
    }

    return specs
}

// The order the charts appear in the mail, which is the order they appear on
// the report.
export const MAIL_CHART_ORDER = ['sales', 'delivery', 'earnings', 'suppliers', 'online', 'corporate']
