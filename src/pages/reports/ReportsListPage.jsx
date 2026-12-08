import { Fragment, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/auth'
import { useRestaurant } from '@/context/restaurant'
import { fmtMoney, num } from '@/lib/format'
import { shortDate, addDays, weekNumber, weekRange, weekStartOf } from '@/lib/dates'
import { friendlyError } from '@/lib/errors'
import {
    tableCard, tableHeadRow, tableHeadCell, badge, secondaryButton, primaryButton, cardEdge, pageTitle,
    pageSubtitle,
} from '@/lib/controlStyles'
import {
    reportableWeeks,
    WEEKS_LISTED,
    weekReadiness,
    blockedBy,
    carriedItems,
    sectionsFor,
    DEFAULT_OVERHEADS,
    mailMissing,
} from '@/lib/weeklyReport'
import { personWeek, unanswered, peopleFor } from '@/lib/timesheet'
import {
    monthOf, monthWords, monthsListed, monthReadiness, monthUnanswered, openingOverheads, ownerMonth,
    MONTH_SECTIONS, MONTHLY, isMonthly,
} from '@/lib/monthReport'
import { can, RESTAURANT_CONFIG } from '@/lib/access'
import ErrorBanner from '@/components/ui/ErrorBanner'

// The way in to the weekly report: the weeks that have finished, and what state
// each one is in.
//
// Three things a week can be. Not started, which offers a button. Draft, which
// somebody is part way through. Published, which has gone out and can be read.
//
// A fourth state matters more than the other three: a week with a day nobody
// has entered. That week cannot be started at all, and the row names the days
// rather than grey out a button and leave somebody guessing. A report built on
// four days of a seven day week is worse than no report, because it looks like
// a report.
//
// A day that is entered but does not balance against the till is only ever a
// note. Net sales is its own column rather than a sum of the till rows, so a
// day three euro short still reports the right figure, and refusing to write a
// correct report over a drawer being short is the wrong trade. The row says it
// and the week starts anyway.
//
// Owners read this list and do not write it, the same split the rest of the app
// uses for anything a store runs itself. That is enforced in the database, not
// here. Hiding the button is only about not offering a screen that will refuse.

const WEEKS_SHOWN = WEEKS_LISTED


// The days nobody has entered, named rather than counted. "Thursday and
// Friday" tells you where to go; "2 days missing" only makes you go and look.
function missingWords(missing) {
    const days = missing.map(shortDate)
    if (days.length === 1) return `${days[0]} has no figures yet.`
    return `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]} have no figures yet.`
}

// The people who were down to work and nobody has said whether they did.
// Named, the same as the missing days are, because a block that will not say
// what it wants is a block somebody works around.
function unansweredWords(waiting) {
    const who = some => {
        const names = some.map(w => w.person.full_name)
        return names.length === 1
            ? names[0]
            : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    }

    const missing = waiting.filter(w => w.days?.length)
    // Hours the till's report does not have: a time off it that somebody moved,
    // or a shift typed onto a day it says nothing about. It blocks the same way
    // a shift with nothing said does, and for the same reason: the report
    // carries a wage bill, and a figure the accountant's own copy disagrees
    // with is the one thing nobody reading it can see.
    const changed = waiting.filter(w => w.changed?.length)
    // A clock in with no clock out. It comes to no hours, so the report's wage
    // bill would be short by that shift with nothing on the page to say so.
    const open = waiting.filter(w => w.open?.length)

    const said = []
    if (missing.length) {
        said.push(`${who(missing)} ${missing.length === 1 ? 'has a rostered shift' : 'have rostered shifts'} `
            + 'with no times, time off or comment on the timesheet.')
    }
    if (changed.length) {
        said.push(`${who(changed)} ${changed.length === 1 ? 'has hours' : 'have hours'} `
            + "the till's report does not have, and no comment to explain them.")
    }
    if (open.length) {
        said.push(`${who(open)} ${open.length === 1 ? 'has' : 'have'} a clock in with no clock out `
            + 'on the timesheet.')
    }
    return said.join(' ')
}

// What a blocked week says about itself, in the badge and in the sentence
// under it. Both follow blockedBy, so neither can name the one that is done.
const BLOCKED_LABEL = {
    sales: 'Sales not finished',
    timesheet: 'Timesheet not finished',
}

function blockedWords(readiness) {
    return blockedBy(readiness) === 'sales'
        ? missingWords(readiness.missing)
        : unansweredWords(readiness.unanswered)
}

// The week to open for what is in the way: the first day missing, or the
// first day somebody's timesheet is asked about. The link carries it
// (?week=), so the page opens on it rather than on this week or last.
function firstGapWeek(readiness) {
    const dates = blockedBy(readiness) === 'sales'
        ? readiness.missing
        : (readiness.unanswered || []).flatMap(w => [...(w.days || []), ...(w.changed || []), ...(w.open || [])])
    const first = [...dates].sort()[0]
    return first ? weekStartOf(first) : null
}

function BlockedBadge({ readiness }) {
    return (
        <span className={`${badge} bg-accent-light text-accent-ink`}>
            {BLOCKED_LABEL[blockedBy(readiness)]}
        </span>
    )
}

// The days that were entered and do not add up. Said, never enforced.
function varianceWords(unbalanced) {
    return unbalanced
        .map(off => `${shortDate(off.date)} is ${fmtMoney(Math.abs(off.out))} `
            + `${off.out < 0 ? 'short' : 'over'}`)
        .join(', ')
}

// The one button a week offers, wherever it is drawn.
//
// Written once and used by both layouts. The phone list and the table showing
// different buttons is exactly the kind of thing that happens when the same
// decision is made twice.
function WeekAction({ week, blocked, canWrite, starting, onOpen, onStart, onSales, onTimesheet, wide }) {
    const width = wide ? 'w-full justify-center ' : ''

    if (week.report) {
        return (
            <button onClick={onOpen} className={`${width}${secondaryButton}`}>
                {week.report.status === 'draft' ? 'Continue' : 'Open'}
            </button>
        )
    }
    if (blocked) {
        // Sent to whichever one is actually in the way. See blockedBy.
        const toSales = blockedBy(week.readiness) === 'sales'
        return (
            <button
                onClick={toSales ? onSales : onTimesheet}
                className={`${width}${secondaryButton}`}
            >
                {toSales ? 'Open Weekly sales' : 'Open the timesheet'}
            </button>
        )
    }
    if (!canWrite) {
        return <span className="text-sm text-muted">Not written</span>
    }
    return (
        <button
            onClick={onStart}
            disabled={starting}
            className={`${wide ? 'w-full ' : ''}${primaryButton()}`}
        >
            {starting ? 'Starting...' : 'Start'}
        </button>
    )
}

// A published report an owner has not opened in the Hub, or not since it was
// corrected: what their Reports badge counts (my_badges), on the row it
// counts, by the same rule. Only once they have opened one in the Hub at all,
// only ones published after that, and only the last four weeks, so an owner
// who reads the mail is never shown a list of New.
function unopened(report, reads) {
    if (!reads?.length || report?.status !== 'published' || !report.published_at) return false
    const first = reads.map(r => r.read_at).sort()[0]
    const published = new Date(report.published_at)
    if (published <= new Date(first) || Date.now() - published > 28 * 86400000) return false
    const read = reads.find(r => r.report_id === report.id)
    return !(read && read.send_count >= report.send_count)
}

function NewPill() {
    return <span className={`${badge} bg-amber-100 text-amber-800 mr-1`}>New</span>
}

function StateBadge({ report, isNew = false }) {
    if (!report) {
        return <span className={`${badge} bg-gray-100 text-gray-600`}>Not started</span>
    }
    if (report.status === 'draft') {
        return (
            <span className={`${badge} bg-accent-light text-accent-ink`}>
                {report.send_count > 0 ? 'Reopened' : 'Draft'}
            </span>
        )
    }
    // Published, and the mail never went. It said Sent like any other, so the
    // one place that knew was the page it was published from, until a reload.
    if (mailMissing(report)) {
        return <span className={`${badge} bg-accent-light text-accent-ink`}>Not sent</span>
    }
    return (
        <>
            {isNew && <NewPill />}
            <span className={`${badge} bg-green-50 text-green-700`}>
                {report.send_count > 1 ? `Sent ${report.send_count} times` : 'Sent'}
            </span>
        </>
    )
}

// A monthly report on the list: its month, its dates, its net sales and its
// button, or, before it is started, what is still missing from its days. The
// same row on a phone and in the table, the way a week has one.
function monthNet(month) {
    if (month.report?.status === 'published' && month.report.net != null) return num(month.report.net)
    return month.liveNet
}

// Open, or Continue on one reopened, the way a week's button reads.
const monthButton = report => (report.status === 'draft' && report.send_count > 0 ? 'Continue' : 'Open')

function monthBlocked(month) {
    return !month.report && !month.readiness.ready
}

function MonthState({ month, isNew }) {
    if (monthBlocked(month)) return <BlockedBadge readiness={month.readiness} />
    return <StateBadge report={month.report} isNew={isNew} />
}

// The one button a month offers: Open or Continue once it exists, the page
// with the missing days while any are, and Start once all are in.
function MonthAction({ month, canWrite, starting, onOpen, onStart, onGap, wide }) {
    const width = wide ? 'w-full justify-center ' : ''
    if (month.report) {
        return <button onClick={onOpen} className={`${width}${secondaryButton}`}>{monthButton(month.report)}</button>
    }
    if (monthBlocked(month)) {
        const toSales = blockedBy(month.readiness) === 'sales'
        return (
            <button onClick={onGap} className={`${width}${secondaryButton}`}>
                {toSales ? 'Open Weekly sales' : 'Open the timesheet'}
            </button>
        )
    }
    if (!canWrite) return <span className="text-sm text-muted">Not written</span>
    return (
        <button onClick={onStart} disabled={starting} className={`${wide ? 'w-full ' : ''}${primaryButton()}`}>
            {starting ? 'Starting...' : 'Start'}
        </button>
    )
}

function MonthCard({ month, isNew, ...actions }) {
    const net = monthNet(month)
    const blocked = monthBlocked(month)
    return (
        <div className={`${cardEdge} p-4 ${blocked ? 'bg-accent-light/50' : 'bg-white'} border-l-4 border-l-sidebar`}>
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="font-serif text-lg font-bold text-sidebar leading-tight">Monthly report</p>
                    <p className="text-sm text-muted mt-0.5">
                        {month.month.label} &middot; {monthWords(month.start)}
                    </p>
                </div>
                <div className="flex-shrink-0"><MonthState month={month} isNew={isNew} /></div>
            </div>
            {net > 0 && (
                <p className="mt-3 text-xl font-bold tabular-nums text-sidebar">
                    {fmtMoney(net)}<span className="text-xs font-normal text-muted ml-2">net sales</span>
                </p>
            )}
            {blocked && <p className="mt-2 text-sm text-accent-ink">{blockedWords(month.readiness)}</p>}
            <div className="mt-3"><MonthAction month={month} wide {...actions} /></div>
        </div>
    )
}

function MonthRow({ month, isNew, ...actions }) {
    const net = monthNet(month)
    const blocked = monthBlocked(month)
    return (
        <>
            <tr className={blocked ? 'bg-accent-light/50' : 'bg-app-bg'}>
                <td className="px-5 py-3 whitespace-nowrap border-l-4 border-l-sidebar">
                    <span className="block font-bold text-sidebar">Monthly</span>
                    <span className="block text-xs text-muted">{month.month.label}</span>
                </td>
                <td className="px-5 py-3 text-sm text-gray-700 whitespace-nowrap">{monthWords(month.start)}</td>
                <td className="px-5 py-3 text-sm text-right tabular-nums text-gray-700">
                    {net > 0 ? fmtMoney(net) : <span className="text-muted">&mdash;</span>}
                </td>
                <td className="px-5 py-3"><MonthState month={month} isNew={isNew} /></td>
                <td className="px-5 py-3 text-right whitespace-nowrap"><MonthAction month={month} {...actions} /></td>
            </tr>
            {blocked && (
                <tr className="bg-accent-light/50">
                    <td colSpan={5} className="px-5 pb-3 text-sm text-accent-ink">{blockedWords(month.readiness)}</td>
                </tr>
            )}
        </>
    )
}

export default function ReportsListPage() {
    const navigate = useNavigate()
    const { user } = useAuth()
    const { activeRestaurant } = useRestaurant()

    const canWrite = can(user, RESTAURANT_CONFIG)

    const [weeks, setWeeks] = useState([])
    // The monthly reports, a calendar month each (his, 1 December 2026), each
    // drawn just above the newest of the weeks it owns on the list.
    const [months, setMonths] = useState(new Map())
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [starting, setStarting] = useState(null)

    const restaurantId = activeRestaurant?.id

    // Which reports an owner has opened, and which send, for the New pill.
    // Only owners: theirs is the badge that counts them. Nothing is said if
    // it cannot be read; the rows simply carry no pill.
    const owner = user?.role === 'owner'
    const [seen, setSeen] = useState(null)
    useEffect(() => {
        if (!owner) return undefined
        let alive = true
        supabase.from('report_reads').select('report_id, send_count, read_at')
            .then(({ data, error }) => {
                if (alive && !error) setSeen(data || [])
            })
        return () => { alive = false }
    }, [owner, restaurantId])
    const isNew = report => unopened(report, seen)

    useEffect(() => {
        if (!restaurantId) return
        load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restaurantId])

    async function load() {
        setLoading(true)
        setError('')

        const wanted = reportableWeeks(WEEKS_SHOWN)
        // The months beside those weeks, and their days: a month runs from
        // its first touching Sunday to its last touching Saturday, which can
        // reach past the weeks listed either way.
        const listedMonths = monthsListed(wanted).map(monthOf)
        const from = [wanted[wanted.length - 1], ...listedMonths.map(m => m.from)].sort()[0]
        const to = [addDays(wanted[0], 6), ...listedMonths.map(m => m.to)].sort().reverse()[0]

        // Reads over a range, rather than one per week. Ten weeks is seventy
        // days and a handful of reports, small enough to sort out here and far
        // cheaper than thirty round trips. The last four are what says whether
        // the timesheet has been done: who is on the team, what they were
        // rostered, what the clock registered and who was away.
        const [reports, sales, tenders, team, entries, absences, shifts, labour, weekRows] = await Promise.all([
            // The monthly reports too, on the 1st of each month listed. Only
            // the net sales out of the figures, not the whole of them.
            supabase
                .from('weekly_reports')
                .select('id, week_start, weeks, status, published_at, send_count, sent_to, net:figures->>net')
                .eq('restaurant_id', restaurantId)
                .gte('week_start', from),
            supabase
                .from('sales_records')
                .select('sale_date, gross_sales, net_sales, tender_sales, is_closed')
                .eq('restaurant_id', restaurantId)
                .gte('sale_date', from)
                .lte('sale_date', to),
            supabase
                .from('sales_tenders')
                .select('*')
                .eq('restaurant_id', restaurantId)
                .order('sort_order'),
            supabase
                .from('employees')
                .select('id, full_name, hourly_rate, sort_order, started_on, ended_on')
                .eq('restaurant_id', restaurantId)
                .order('sort_order'),
            supabase
                .from('timesheet_entries')
                // source and note are not decoration here. A till time changed
                // by hand is the one thing on a week that has to say why, and
                // without these two columns that rule was never checked on this
                // page at all: it read every row as typed and unremarkable.
                // The id is what tells a saved clock in from a draft, so
                // without it a clock in with no clock out never held the week.
                // person_name is somebody from another restaurant, held to the
                // same rules as anybody.
                .select('id, employee_id, person_name, work_date, starts_at, ends_at, kind, source, note')
                .eq('restaurant_id', restaurantId)
                .gte('work_date', from).lte('work_date', to),
            supabase
                .from('absences')
                .select('employee_id, kind, starts_on, ends_on, hours, status, can_work_from, can_work_to')
                .eq('restaurant_id', restaurantId)
                .lte('starts_on', to).gte('ends_on', from),
            supabase
                .from('roster_shifts')
                .select('id, employee_id, shift_date, starts_at, ends_at')
                .eq('restaurant_id', restaurantId)
                .gte('shift_date', from).lte('shift_date', to),
            // The days the old Labour archive already answers. Those weeks are
            // accounted for by history and no timesheet will ever be typed for
            // them, so asking for one would stop every report about the first
            // eight months of 2026 from ever being written.
            supabase
                .from('labour_by_day')
                .select('entry_date, came_from')
                .eq('restaurant_id', restaurantId)
                .gte('entry_date', from).lte('entry_date', to),
            // The weeks whose till report has been read in. On those, a
            // rostered shift with nothing against it is not a question: the
            // file said nothing was clocked, and the accountant has the file.
            supabase
                .from('timesheet_weeks')
                .select('week_start, imported_at')
                .eq('restaurant_id', restaurantId)
                .gte('week_start', from),
        ])

        const failed = reports.error || sales.error || tenders.error
            || team.error || entries.error || absences.error || shifts.error || labour.error
            || weekRows.error
        if (failed) { setError(friendlyError(failed)); setLoading(false); return }

        const archived = new Set((labour.data || [])
            .filter(l => l.came_from === 'archive')
            .map(l => l.entry_date))

        // A week and a month can share a date (1 November 2026 is a Sunday
        // and a 1st), so the two are kept apart: weeks 1 is a week, 4 a month.
        const weekly = (reports.data || []).filter(r => (r.weeks ?? 1) === 1)
        const byWeek = new Map(weekly.map(r => [r.week_start, r]))
        const imported = new Set((weekRows.data || [])
            .filter(w => w.imported_at)
            .map(w => w.week_start))

        // Each month: its report if started, and if not, whether every one of
        // its days is in and every timesheet question on them answered, the
        // same rule a week has, so the month can be started.
        setMonths(new Map(listedMonths.map(month => {
            const days = (sales.data || []).filter(d => d.sale_date >= month.start && d.sale_date <= month.end)
            const waiting = monthUnanswered({
                month,
                team: team.data || [],
                entries: entries.data || [],
                absences: absences.data || [],
                shifts: shifts.data || [],
                imported,
                archived,
            })
            return [month.start, {
                start: month.start,
                month,
                report: (reports.data || []).find(r => isMonthly(r) && r.week_start === month.start) || null,
                readiness: monthReadiness(month, days, tenders.data || [], waiting),
                liveNet: days.filter(d => !d.is_closed).reduce((t, d) => t + num(d.net_sales), 0),
            }]
        })))

        setWeeks(wanted.map(weekStart => {
            const weekEnd = addDays(weekStart, 6)
            const days = (sales.data || []).filter(d =>
                d.sale_date >= weekStart && d.sale_date <= weekEnd)

            // Anybody who had left before the week or had not started is not on
            // it, and anybody from another restaurant with a shift in it is:
            // the same rule the timesheet itself uses.
            const rows = peopleFor(team.data, entries.data, weekStart, weekEnd)
                .map(person => personWeek({
                    person,
                    weekStart,
                    entries: entries.data || [],
                    absences: absences.data || [],
                    shifts: shifts.data || [],
                    imported: imported.has(weekStart),
                }))

            return {
                weekStart,
                report: byWeek.get(weekStart) || null,
                readiness: weekReadiness(weekStart, days, tenders.data || [], unanswered(rows, archived)),
                net: days.filter(d => !d.is_closed).reduce((t, d) => t + num(d.net_sales), 0),
            }
        }))

        setLoading(false)
    }

    // The week before this one, with its sections and everything on them.
    //
    // The error comes back with it. A failed read used to look the same as no
    // week before at all, so the week started as the restaurant's first: no
    // overheads, no open actions, and the week after carrying on from this
    // one, so they were gone for good.
    async function previousReport(weekStart) {
        const { data, error: readError } = await supabase
            .from('weekly_reports')
            .select('id, week_start, report_sections(id, key, title, sort_order, report_items(*))')
            .eq('restaurant_id', restaurantId)
            .eq('weeks', 1)
            .lt('week_start', weekStart)
            .order('week_start', { ascending: false })
            .limit(1)
            .maybeSingle()

        if (readError) return { error: readError }
        if (!data) return { data: null }
        return {
            data: {
                ...data,
                sections: (data.report_sections || []).slice().sort((a, b) => a.sort_order - b.sort_order),
            },
        }
    }

    // Starting a week writes the report, its sections, and whatever carries
    // over. All of it or none: the sections are what everything else hangs off,
    // so a report with none is not a half made report, it is a broken one.
    async function start(weekStart) {
        setStarting(weekStart)
        setError('')

        // Nothing has been written yet, so giving up here leaves nothing behind.
        const { data: previous, error: pErr } = await previousReport(weekStart)
        if (pErr) { setError(friendlyError(pErr)); setStarting(null); return }

        const { data: report, error: rErr } = await supabase
            .from('weekly_reports')
            .insert({ restaurant_id: restaurantId, week_start: weekStart, created_by: user.id })
            .select()
            .single()

        if (rErr) { setError(friendlyError(rErr)); setStarting(null); return }

        async function giveUp(err) {
            await supabase.from('weekly_reports').delete().eq('id', report.id)
            setError(friendlyError(err))
            setStarting(null)
        }

        // The section list comes from the week before where there is one, so a
        // section somebody added keeps appearing and one they dropped stays
        // dropped, plus any built-in one it did not have yet. Only a restaurant
        // that has never written a report gets the built-in list as it is.
        const wanted = sectionsFor(previous?.sections)

        const { data: sections, error: sErr } = await supabase
            .from('report_sections')
            .insert(wanted.map((s, i) => ({
                report_id: report.id, key: s.key, title: s.title, sort_order: i,
            })))
            .select()

        if (sErr) return giveUp(sErr)

        const items = openingItems(sections, previous, weekStart)
        if (items.length > 0) {
            // Saved together, so a column one row leaves out takes the
            // database's default rather than null (see carriedItems).
            const { error: iErr } = await supabase.from('report_items').insert(items, { defaultToNull: false })
            if (iErr) return giveUp(iErr)
        }

        navigate(`/reports/${report.id}`)
    }

    // Starting a month: the report on the 1st, its sections, and its overhead
    // lines, carried from the month before or the office's sixteen, empty.
    // All of it or none, the same as a week.
    async function startMonth(start) {
        setStarting(start)
        setError('')

        const { data: previous, error: pErr } = await supabase
            .from('weekly_reports')
            .select('id, week_start, report_sections(id, key, title, sort_order, report_items(*))')
            .eq('restaurant_id', restaurantId)
            .eq('weeks', MONTHLY)
            .lt('week_start', start)
            .order('week_start', { ascending: false })
            .limit(1)
            .maybeSingle()
        if (pErr) { setError(friendlyError(pErr)); setStarting(null); return }
        const before = previous
            ? { ...previous, sections: (previous.report_sections || []).slice().sort((a, b) => a.sort_order - b.sort_order) }
            : null

        const { data: report, error: rErr } = await supabase
            .from('weekly_reports')
            .insert({ restaurant_id: restaurantId, week_start: start, weeks: MONTHLY, created_by: user.id })
            .select()
            .single()
        if (rErr) { setError(friendlyError(rErr)); setStarting(null); return }

        async function giveUp(err) {
            await supabase.from('weekly_reports').delete().eq('id', report.id)
            setError(friendlyError(err))
            setStarting(null)
        }

        // The month before's sections, so one he added or renamed keeps
        // going, or the four a monthly report starts with.
        const wanted = before?.sections?.length
            ? before.sections.map(sec => ({ key: sec.key, title: sec.title }))
            : MONTH_SECTIONS
        const { data: sections, error: sErr } = await supabase
            .from('report_sections')
            .insert(wanted.map((sec, i) => ({ report_id: report.id, key: sec.key, title: sec.title, sort_order: i })))
            .select()
        if (sErr) return giveUp(sErr)

        const pl = sections.find(sec => sec.key === 'profit_loss')
        if (pl) {
            const items = openingOverheads(before).map(i => ({ ...i, section_id: pl.id }))
            if (items.length) {
                const { error: iErr } = await supabase.from('report_items').insert(items, { defaultToNull: false })
                if (iErr) return giveUp(iErr)
            }
        }

        navigate(`/reports/${report.id}`)
    }

    if (!restaurantId) return null

    // The list as drawn: each week, and above the newest of the weeks a month
    // owns, that month's report or the row saying what it still needs.
    const listed = []
    const placed = new Set()
    for (const week of weeks) {
        const month = months.get(ownerMonth(week.weekStart))
        if (month && !placed.has(month.start)) {
            placed.add(month.start)
            listed.push({ month })
        }
        listed.push({ week })
    }
    const monthActions = month => ({
        canWrite,
        starting: starting === month.start,
        onOpen: () => navigate(`/reports/${month.report.id}`),
        onStart: () => startMonth(month.start),
        onGap: () => navigate(`${blockedBy(month.readiness) === 'sales' ? '/sales/weekly' : '/costs/timesheet'}`
            + `?week=${firstGapWeek(month.readiness)}`),
    })

    return (
        <div className="space-y-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                    <h2 className={pageTitle}>Reports</h2>
                    <p className={pageSubtitle}>
                        One report a week, written from the figures already in the Hub, and a monthly report
                        for each calendar month.
                    </p>
                </div>
                <button onClick={load} className={secondaryButton} disabled={loading}>
                    {loading ? 'Loading...' : 'Refresh'}
                </button>
            </div>

            {error && (
                <ErrorBanner>
                    {error}
                </ErrorBanner>
            )}

            {/* Below md this is a list of cards rather than a table.

                A five column table on a phone either scrolls sideways, which
                puts the button out of reach, or squeezes every column until the
                dates wrap onto four lines. Products, suppliers, menu items and
                the team already made this choice, so this follows them rather
                than inventing a third way. */}
            <div className="md:hidden space-y-3">
                {listed.map(({ week, month }) => {
                    if (month) {
                        return (
                            <MonthCard
                                key={`m${month.start}`}
                                month={month}
                                isNew={isNew(month.report)}
                                {...monthActions(month)}
                            />
                        )
                    }
                    const blocked = !week.report && !week.readiness.ready
                    const off = week.readiness.unbalanced
                    return (
                        <div
                            key={week.weekStart}
                            className={`${cardEdge} p-4 ${blocked ? 'bg-accent-light/50' : 'bg-white'}`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="font-serif text-lg font-bold text-sidebar leading-tight">
                                        Week {weekNumber(week.weekStart)}
                                    </p>
                                    <p className="text-sm text-muted mt-0.5">
                                        {weekRange(week.weekStart)}
                                    </p>
                                </div>
                                <div className="flex-shrink-0">
                                    {blocked
                                        ? <BlockedBadge readiness={week.readiness} />
                                        : <StateBadge report={week.report} isNew={isNew(week.report)} />}
                                </div>
                            </div>

                            <p className="mt-3 text-xl font-bold tabular-nums text-sidebar">
                                {week.net > 0
                                    ? fmtMoney(week.net)
                                    : <span className="text-muted text-base font-normal">No sales entered</span>}
                                {week.net > 0 && (
                                    <span className="text-xs font-normal text-muted ml-2">net sales</span>
                                )}
                            </p>

                            {blocked && (
                                <p className="mt-2 text-sm text-accent-ink">
                                    {blockedWords(week.readiness)}
                                </p>
                            )}
                            {off.length > 0 && (
                                <p className="mt-2 text-sm text-muted">
                                    {off.length === 1 ? 'One day is' : `${off.length} days are`}
                                    {' '}out against the till: {varianceWords(off)}.
                                </p>
                            )}

                            <div className="mt-3">
                                <WeekAction
                                    wide
                                    week={week}
                                    blocked={blocked}
                                    canWrite={canWrite}
                                    starting={starting === week.weekStart}
                                    onOpen={() => navigate(`/reports/${week.report.id}`)}
                                    onStart={() => start(week.weekStart)}
                                    onSales={() => navigate(`/sales/weekly?week=${firstGapWeek(week.readiness)}`)}
                                    onTimesheet={() => navigate(`/costs/timesheet?week=${firstGapWeek(week.readiness)}`)}
                                />
                            </div>
                        </div>
                    )
                })}
            </div>

            <div className={`${tableCard} hidden md:block`}>
                <table className="w-full">
                    <thead>
                        <tr className={tableHeadRow}>
                            <th className={`${tableHeadCell} text-left px-5 py-3`}>Week</th>
                            <th className={`${tableHeadCell} text-left px-5 py-3`}>Dates</th>
                            <th className={`${tableHeadCell} text-right px-5 py-3`}>Net sales</th>
                            <th className={`${tableHeadCell} text-left px-5 py-3`}>State</th>
                            <th className={`${tableHeadCell} text-right px-5 py-3`}></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {listed.map(({ week, month }) => {
                            if (month) {
                                return (
                                    <MonthRow
                                        key={`m${month.start}`}
                                        month={month}
                                        isNew={isNew(month.report)}
                                        {...monthActions(month)}
                                    />
                                )
                            }
                            const blocked = !week.report && !week.readiness.ready
                            const off = week.readiness.unbalanced
                            return (
                                <Fragment key={week.weekStart}>
                                    <tr className={blocked ? 'bg-accent-light/50' : ''}>
                                        <td className="px-5 py-3 font-bold text-sidebar whitespace-nowrap">
                                            {weekNumber(week.weekStart)}
                                        </td>
                                        <td className="px-5 py-3 text-sm text-gray-700 whitespace-nowrap">
                                            {weekRange(week.weekStart)}
                                        </td>
                                        <td className="px-5 py-3 text-sm text-right tabular-nums text-gray-700">
                                            {week.net > 0
                                                ? fmtMoney(week.net)
                                                : <span className="text-muted">&mdash;</span>}
                                        </td>
                                        <td className="px-5 py-3">
                                            {blocked
                                                ? <BlockedBadge readiness={week.readiness} />
                                                : <StateBadge report={week.report} isNew={isNew(week.report)} />}
                                        </td>
                                        <td className="px-5 py-3 text-right whitespace-nowrap">
                                            <WeekAction
                                                week={week}
                                                blocked={blocked}
                                                canWrite={canWrite}
                                                starting={starting === week.weekStart}
                                                onOpen={() => navigate(`/reports/${week.report.id}`)}
                                                onStart={() => start(week.weekStart)}
                                                onSales={() => navigate(`/sales/weekly?week=${firstGapWeek(week.readiness)}`)}
                                                onTimesheet={() => navigate(`/costs/timesheet?week=${firstGapWeek(week.readiness)}`)}
                                            />
                                        </td>
                                    </tr>

                                    {(blocked || off.length > 0) && (
                                        <tr className={blocked ? 'bg-accent-light/50' : ''}>
                                            <td colSpan={5} className="px-5 pb-3 text-sm">
                                                {blocked && (
                                                    <span className="text-accent-ink">
                                                        {blockedWords(week.readiness)}
                                                    </span>
                                                )}
                                                {off.length > 0 && (
                                                    <span className={blocked ? 'text-muted ml-1' : 'text-muted'}>
                                                        {off.length === 1 ? 'One day is' : `${off.length} days are`}
                                                        {' '}out against the till: {varianceWords(off)}. This does not
                                                        stop the report, because net sales does not come from the till
                                                        rows.
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    )}
                                </Fragment>
                            )
                        })}
                    </tbody>
                </table>
            </div>

            <p className="text-sm text-muted px-1">
                {canWrite
                    ? 'A week can be started once every day has been entered or marked closed, and every rostered shift has times, time off or a comment on the timesheet. A day that does not match the till is shown, but does not stop the week being started. Each calendar month appears here on the 1st of the next, and can be started the same way once every one of its days is in.'
                    : 'Reports are written by the store manager. This is the same list they see, so you can open any week here instead of searching your email.'}
            </p>
        </div>
    )
}

// What a new report opens with: whatever carried from last week, sorted into
// the sections of this one.
//
// Carried items are matched to their section by key, so a section that was
// renamed still receives its own things and one that was dropped quietly loses
// them, which is what dropping it meant.
function openingItems(sections, previous, weekStart) {
    const byKey = new Map(sections.map(s => [s.key, s]))
    const out = []

    if (!previous) {
        // The very first report a restaurant writes. There is nothing to carry,
        // so the overhead list is offered empty. The list is the useful part:
        // nobody should have to remember that insurance exists.
        const pl = byKey.get('profit_loss')
        if (pl) {
            DEFAULT_OVERHEADS.forEach((o, i) => out.push({
                section_id: pl.id, kind: 'overhead', key: o.key, label: o.label,
                amount: 0, sort_order: i,
            }))
        }
        return out
    }

    for (const before of previous.sections) {
        const now = byKey.get(before.key)
        if (!now) continue
        for (const item of carriedItems(before.report_items || [], weekStart, previous.week_start)) {
            out.push({ ...item, section_id: now.id })
        }
    }

    return out
}
