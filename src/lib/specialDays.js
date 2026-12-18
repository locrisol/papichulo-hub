// Days that are not like the others, set ahead of time.
//
// The roster has always been able to say that one day is different, from that
// day's Options: different hours, or closed. That is the right place while you
// are rostering the week. It is the wrong place for Christmas, which is five days
// across two weeks that nobody opens in order, and for the question nothing
// answered at all: which days have I already set?
//
// So Restaurant settings has a list of them and a form that sets a run of days
// at once. It writes the same day_notes rows the roster's Options does, and every
// screen that reads a day already reads them, so nothing else had to learn about
// it.
//
// Adding a run writes three columns only: opens_at, closes_at and is_closed.
// Back to normal clears those and the bank holiday tick, which is the fourth
// way a day can run on hours of its own. A day can carry a label, a message to
// the staff and deliveries as well, and none of this takes any of those with it. Everything in this file
// that plans a write is kept pure and tested for that reason, and the database
// calls at the bottom only carry out what was planned.

import { addDays, daysBetween, dayLabel, dayList } from '@/lib/dates'
import { hoursForDate, isClosedWeekday, shortTime, BANK_HOLIDAY } from '@/lib/roster'
import { bankHolidayOn, bankHolidaysBetween } from '@/lib/bankHolidays'
import { noteIsEmpty, mirrorClosedToSales } from '@/lib/closedDays'
import { namesList } from '@/lib/format'

// A month is plenty for one go. It also keeps a slip of the year (2027 typed as
// 2072) from setting six thousand rows.
export const MAX_RUN = 31

// How far ahead the list looks for public holidays nobody has set.
export const HOLIDAY_WEEKS = 8

export const TIMES_PROBLEM = 'Different hours need both an opening and a closing time.'

// Every date from the first to the last, both included. No last day means one
// day. Stops a little past the cap rather than building a list nobody asked for,
// since runProblem is what says no to it and needs only to see that it is long.
export function datesInRun(from, to) {
    if (!from) return []
    const last = to || from
    const span = daysBetween(from, last)
    if (span == null || span < 0) return []
    const count = Math.min(span, MAX_RUN) + 1
    return Array.from({ length: count }, (_, i) => addDays(from, i))
}

// The first thing wrong with a run, in a sentence, or null.
//
// Days coming up only. Closing a day that has gone would set its sales row to
// closed too, and that rewrites a day somebody may already have entered figures
// for.
export function runProblem({ from, to, closed, opensAt, closesAt }, today) {
    if (!from) return 'Choose the first day.'
    if (from < today) return 'The first day cannot be before today. This is for days coming up.'
    if (to && to < from) return 'The last day cannot be before the first day.'
    if (to && daysBetween(from, to) >= MAX_RUN) {
        return `Set up to ${MAX_RUN} days at a time. Add the rest as a second run.`
    }
    if (!closed && (!opensAt || !closesAt)) return TIMES_PROBLEM
    return null
}

// A day that differs from the usual week: closed, or with hours of its own. A
// row that only carries a label or a delivery is not one, and a lone opening
// time is nothing the roster acts on (hoursForDate needs both).
//
// The roster's Options can also tick an ordinary day to run on the bank
// holiday hours, Christmas Eve say. Where those hours are set, that day opens on
// them, so it differs too and is listed. On a real public holiday the tick
// changes nothing (the date already decides it), so it is not counted there.
const bankHoursSet = openingHours => !!(openingHours?.[BANK_HOLIDAY]?.open && openingHours?.[BANK_HOLIDAY]?.close)

const ownHours = note => !!note?.opens_at && !!note?.closes_at

function isSpecial(note, openingHours) {
    if (!note) return false
    if (note.is_closed || ownHours(note)) return true
    return !!note.is_bank_holiday && bankHoursSet(openingHours) && !bankHolidayOn(note.note_date)
}

// What to write for each day of a run, one entry per date.
//
// Only the three columns, never the whole row, so a label, a message, deliveries
// and the bank holiday tick on a day that already has a row all survive. The id
// is there for a caller that wants to know which rows exist already.
export function planRun(notes, run) {
    const byDate = {}
    for (const note of notes || []) byDate[note.note_date] = note

    const patch = run.closed
        ? { is_closed: true, opens_at: null, closes_at: null }
        : { is_closed: false, opens_at: run.opensAt, closes_at: run.closesAt }

    return datesInRun(run.from, run.to).map(date => ({
        date,
        id: byDate[date]?.id ?? null,
        patch: { ...patch },
    }))
}

// Which of these days already have hours or closed set, so the form can say it
// is about to replace them.
export function replacedBy(notes, dates, openingHours) {
    const byDate = {}
    for (const note of notes || []) byDate[note.note_date] = note
    return (dates || []).filter(date => isSpecial(byDate[date], openingHours))
}

// The line under the run when it writes over days already set. A few are named;
// past that it is a count, since twenty dates in a sentence is not read on a
// phone.
export function replacedWords(dates) {
    const list = dates || []
    if (list.length === 0) return ''
    if (list.length <= 4) return `Replaces what was set for ${dayList(list)}.`
    return `Replaces what was set for ${list.length} of these days.`
}

// What Back to normal clears: everything that gives a day hours of its own.
export const CLEARED = { is_closed: false, opens_at: null, closes_at: null, is_bank_holiday: false }

const hoursText = hours => `${hours.open} to ${hours.close}`

// The days to show, in date order: every day set from today on, and every public
// holiday in the next few weeks that is not set.
//
// A holiday nobody has set is not a quiet day. It is open, on the bank holiday
// hours, because that is what the roster does with one. So it is listed with the
// hours it will open on, which is the thing worth catching before Christmas Day
// turns out to be a trading day by accident.
//
// Each entry: date, id (null for one that is not set), set, closed, hours (null
// when closed, or when no hours are known), kind ('bank', 'usual' or 'none', for
// a day that is not set), label and holiday (the name, or null).
export function comingUp(notes, openingHours, today, weeks = HOLIDAY_WEEKS) {
    const rows = (notes || []).filter(n => n.note_date >= today)

    const set = rows.filter(n => isSpecial(n, openingHours)).map(n => ({
        date: n.note_date,
        id: n.id,
        set: true,
        closed: !!n.is_closed,
        // Its own times, or, for a day ticked to run on them, the bank holiday
        // hours the roster gives it.
        hours: n.is_closed
            ? null
            : ownHours(n)
                ? { open: shortTime(n.opens_at), close: shortTime(n.closes_at) }
                : hoursForDate(openingHours, n, n.note_date),
        kind: n.is_closed || ownHours(n) ? null : 'bank',
        label: n.note || '',
        holiday: bankHolidayOn(n.note_date)?.name || null,
    }))
    const taken = new Set(set.map(e => e.date))

    const bankSet = bankHoursSet(openingHours)
    const byDate = {}
    for (const n of rows) byDate[n.note_date] = n

    const unset = bankHolidaysBetween(today, addDays(today, weeks * 7))
        .filter(h => !taken.has(h.date))
        .map(h => {
            // With the note, so a row that only has a label still counts as the
            // holiday it is, and a ticked bank holiday is read the way the
            // roster reads it.
            const hours = hoursForDate(openingHours, byDate[h.date], h.date)
            // A holiday on a weekday that is closed every week is shut whether
            // or not bank holiday hours are set, the same as on the roster.
            // Only a day somebody ticked as a bank holiday opens on them.
            const shut = !hours && isClosedWeekday(openingHours, h.date)
            return {
                date: h.date,
                id: null,
                set: false,
                closed: shut,
                hours,
                kind: !hours ? 'none' : bankSet ? 'bank' : 'usual',
                label: byDate[h.date]?.note || '',
                holiday: h.name,
            }
        })

    return [...set, ...unset].sort((a, b) => a.date.localeCompare(b.date))
}

// What one day of the list says on the right: Closed, 10:00 to 15:00, or for a
// day not set, what it will do.
export function entryWords(entry) {
    if (entry.closed) return 'Closed'
    if (entry.kind === 'bank') return `Bank holiday hours, ${hoursText(entry.hours)}`
    if (entry.set) return hoursText(entry.hours)
    if (entry.kind === 'usual') return `Usual hours, ${hoursText(entry.hours)}`
    return 'No hours set'
}

// What a run is about to do, for the line over the Add button.
//
// A few days are named. A long run is its two ends, because a list of twenty
// dates is not something anybody reads.
export function runWords(dates) {
    const list = dates || []
    if (list.length === 0) return ''
    if (list.length === 1) return `Sets ${dayLabel(list[0])}.`
    if (list.length <= 4) return `Sets ${list.length} days, ${dayList(list)}.`
    return `Sets ${list.length} days, ${dayLabel(list[0])} to ${dayLabel(list[list.length - 1])}.`
}

// The card in settings: what is set, and separately what is about to open by
// default.
//
// Two sentences rather than one, because they are two different things. The
// first is what somebody did. The second is what nobody did, and it only ever
// names public holidays that will open on their usual or bank holiday hours.
// One with no hours at all is left out, since a restaurant with nothing set is
// not opening on it.
const SHOWN = 4

export function summaryOf(entries) {
    const list = entries || []
    const set = list.filter(e => e.set)

    let first
    if (set.length === 0) {
        first = 'Nothing set. This is where Christmas, a late night or a day closed for works goes.'
    } else {
        const named = set.slice(0, SHOWN).map(e => `${dayLabel(e.date)} ${e.closed ? 'closed' : hoursText(e.hours)}`)
        const more = set.length - named.length
        first = more > 0
            ? `${named.join(', ')} and ${more} more.`
            : `${namesList(named)}.`
    }

    // Grouped by what they will open on, so two holidays that open the same way
    // are one sentence and two that do not are two.
    const groups = []
    for (const e of list.filter(x => !x.set && x.hours)) {
        const key = `${e.kind}|${hoursText(e.hours)}`
        let group = groups.find(g => g.key === key)
        if (!group) {
            group = { key, kind: e.kind, hours: e.hours, names: [] }
            groups.push(group)
        }
        group.names.push(e.holiday)
    }
    const second = groups.map(g => {
        const verb = g.names.length === 1 ? 'opens' : 'open'
        const on = g.kind === 'bank' ? 'bank holiday hours' : 'the usual hours'
        return `${namesList(g.names)} ${verb} on ${on}, ${hoursText(g.hours)}.`
    }).join(' ')

    return { set: first, unset: second }
}

// ── The database ─────────────────────────────────────────────────────────────

const COLUMNS = 'id, note_date, opens_at, closes_at, is_closed, is_bank_holiday, note, message, extras'

// Every day from today on that has a row, which is all this screen needs and
// all it should ask for. Only the columns it uses, but all the ones that decide
// whether a row is empty, since backToNormal has to know.
export async function loadDayNotes(supabase, restaurantId, today) {
    const { data, error } = await supabase
        .from('day_notes')
        .select(COLUMNS)
        .eq('restaurant_id', restaurantId)
        .gte('note_date', today)
        .order('note_date')
    return { notes: data || [], error: error || null }
}

// How many shifts are rostered on each of these days, as { date: count }. For
// the warning on a closed day that still has people on it.
export async function shiftCounts(supabase, restaurantId, dates) {
    if (!dates.length) return { counts: {}, error: null }
    const { data, error } = await supabase
        .from('roster_shifts')
        .select('shift_date')
        .eq('restaurant_id', restaurantId)
        .in('shift_date', dates)
    const counts = {}
    for (const row of data || []) counts[row.shift_date] = (counts[row.shift_date] || 0) + 1
    return { counts, error: error || null }
}

// Writing a run, in one request.
//
// One upsert for every day, each carrying the same keys. PostgREST updates only
// the columns it is sent when a row exists already (the merge resolution, with a
// columns list built from these keys), so a day's label, message, deliveries and
// bank holiday tick are not touched. A day with no row gets one, and its other
// columns take the table's defaults.
//
// Then the sales side is kept in step, the way the roster's Options does it:
// rows that exist, never new ones.
//
// Answers { error, saved }. Saved means the days themselves were written, so a
// failure after that is only the sales side, and the screen can say so and
// still show the days. Doing it again is safe: it writes the same values.
export async function saveRun(supabase, { restaurantId, userId, notes, run }) {
    const stamp = { updated_by: userId ?? null, updated_at: new Date().toISOString() }
    const plan = planRun(notes, run)

    const { error } = await supabase.from('day_notes').upsert(
        plan.map(({ date, patch }) => ({
            restaurant_id: restaurantId,
            note_date: date,
            is_closed: patch.is_closed,
            opens_at: patch.opens_at,
            closes_at: patch.closes_at,
            ...stamp,
        })),
        { onConflict: 'restaurant_id,note_date' },
    )
    if (error) return { error, saved: false }

    const { error: salesError } = await supabase.from('sales_records')
        .update({ is_closed: !!run.closed })
        .eq('restaurant_id', restaurantId)
        .in('sale_date', plan.map(p => p.date))
    return { error: salesError || null, saved: true }
}

// One day back to the usual week.
//
// Cleared first, and the row that comes back decides whether anything is left
// on it. Deciding from the list read when the dialog opened would delete a label
// or a delivery somebody put on that day on the roster since. If nothing is
// left the row goes, which keeps this table to the days that differ.
//
// The sales day is always set open, the same as the roster's Options does. A day
// closed a moment ago and not yet read back still looks open in the list, and
// trusting that left its sales day closed.
//
// Answers { error, saved }, as saveRun does.
export async function saveBackToNormal(supabase, { restaurantId, userId, note }) {
    const { data, error } = await supabase.from('day_notes')
        .update({ ...CLEARED, updated_by: userId ?? null, updated_at: new Date().toISOString() })
        .eq('id', note.id)
        .select(COLUMNS)
    if (error) return { error, saved: false }

    const row = data?.[0]
    if (row && noteIsEmpty(row)) {
        const { error: gone } = await supabase.from('day_notes').delete().eq('id', note.id)
        if (gone) return { error: gone, saved: true }
    }

    const salesError = await mirrorClosedToSales(supabase, { restaurantId, date: note.note_date, closed: false })
    return { error: salesError, saved: true }
}
