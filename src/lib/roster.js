// The arithmetic behind the roster.
//
// No React in here, the same split the rest of lib uses. Everything that could
// be got wrong quietly lives in this file so it can be tested: what a shift is
// worth, what break it earns, and what a week costs.

import { isBankHoliday } from '@/lib/bankHolidays'
import { weekStartOf, addDays, shortDate, weekMonthLabel } from '@/lib/dates'

// How far My shifts steps either way from this week. Eight weeks back is
// four pay periods, for checking hours against a payslip. Eight ahead is past
// any roster that has gone out, and far enough to see who is already off
// before asking for a day.
//
// roster_colleagues and roster_away give staff the team and its time off for
// nine weeks either side of today and nothing outside it: nobody who left long
// ago, no time off from last year, and no leaving date months before it
// matters. A week more than the page opens, so the furthest week is never cut
// short whatever day it is. schema.test.js checks the two still agree.
export const STAFF_WEEKS = 8

// The first and last week My shifts opens on, as the Sunday each one starts.
export function staffWeekRange(today) {
    const now = weekStartOf(today)
    return { first: addDays(now, -STAFF_WEEKS * 7), last: addDays(now, STAFF_WEEKS * 7) }
}

// The ladder every restaurant starts with.
//
// The bottom two rungs come from the Irish rules on breaks. The hour is this
// company's own addition on top, which is why it is in the same list rather than
// hardcoded somewhere separate: a restaurant can take it out.
//
// The operators are not all the same and that is the whole point. Four and a
// half hours exactly earns nothing, and anything above it earns fifteen minutes.
// A shift from 08:30 to 13:00 is the case that proves it, and it is why each
// rung carries its own operator instead of the list assuming one.
export const DEFAULT_BREAK_RULES = [
    { hours: 8, operator: 'gte', minutes: 60 },
    { hours: 6, operator: 'gte', minutes: 30 },
    { hours: 4.5, operator: 'gt', minutes: 15 },
]

// The two ways a rung can catch a shift, worded to go before the number.
//
// They used to read "or more" and "more than" and sit after it, which works for
// one of them and not the other: "8 hours or more" is English and "8 hours more
// than" is not. Half the choices in the box made the sentence nonsense, and the
// box is the only place anybody learns what the rung means.
//
// In front of the number both read properly, and they say the same thing the
// comparison does: at least 8 is >=, more than 8 is >.
export const OPERATORS = [
    { value: 'gte', label: 'At least' },
    { value: 'gt', label: 'More than' },
]

// "HH:MM" or "HH:MM:SS" to minutes past midnight. Nothing sensible comes back
// as -1 rather than as NaN, so a bad value cannot quietly poison a total.
export function toMinutes(time) {
    if (!time) return -1
    const [h, m] = String(time).split(':').map(Number)
    if (isNaN(h) || isNaN(m)) return -1
    return h * 60 + m
}

export function toTime(minutes) {
    const wrapped = ((minutes % 1440) + 1440) % 1440
    return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`
}

// How long a shift runs, in minutes.
//
// An end that is at or before the start is treated as the next day, so a shift
// from 22:00 to 02:00 is four hours rather than minus twenty. It has never
// happened at either restaurant and it costs one line.
export function shiftMinutes(startsAt, endsAt) {
    const from = toMinutes(startsAt)
    const to = toMinutes(endsAt)
    if (from < 0 || to < 0) return 0
    return to > from ? to - from : to + 1440 - from
}

// When a shift ends, in minutes from the start of the day it began on.
//
// Every comparison of an end time goes through this rather than toMinutes on
// its own. A shift dragged to the right edge of the day view ends at 00:00,
// and read as nought that is a shift finishing before it starts: the roster
// printed its finishing time instead of Closing, the calendar feed had it
// ending that morning, and a swap beside it lost somebody's evening. Measured
// from the start, the way shiftMinutes already measures a shift's length, it
// ends at 1440, which is midnight that night.
export function endMinutes(shift) {
    const from = toMinutes(shift?.starts_at)
    if (from < 0) return -1
    return from + shiftMinutes(shift.starts_at, shift.ends_at)
}

// When the store shuts, the same way. A late night for a concert can be saved
// as closing at 00:00 or 01:00, which is that night and not that morning, and
// read as the morning every shift that day ran past it.
export function closeMinutes(dayHours) {
    const open = toMinutes(dayHours?.open)
    const close = toMinutes(dayHours?.close)
    if (open < 0 || close < 0) return -1
    return close <= open ? close + 1440 : close
}

// What a shift is worth, in hours.
//
// The break is not subtracted. Breaks here are paid, which is what the
// spreadsheet this replaces actually does: a week of 13, 6.5, 13, 6.5 and 4.5
// comes to 43.50 on the sheet, and 40.50 if the breaks come off. The sheet is
// right and the version built on the web was wrong.
export function shiftHours(shift) {
    return shiftMinutes(shift?.starts_at, shift?.ends_at) / 60
}

// What break a shift of this length earns.
//
// Read top down, first rung that matches wins, so the list has to be longest
// first. Sorted here rather than trusted, because it is edited in a settings
// screen and a rung typed in the wrong order would otherwise silently give
// everybody fifteen minutes.
export function breakFor(hours, rules) {
    const ladder = (rules?.length ? rules : DEFAULT_BREAK_RULES)
        .slice()
        .sort((a, b) => b.hours - a.hours)

    for (const rung of ladder) {
        const matched = rung.operator === 'gt' ? hours > rung.hours : hours >= rung.hours
        if (matched) return rung.minutes
    }
    return 0
}

// How a break reads on the roster.
export function breakLabel(minutes) {
    return minutes > 0 ? `${minutes} minutes` : 'No break'
}

// What a day's breaks read as, given every shift on it.
//
// A split day is two shifts, so the week printed a break line for each, and two
// shifts that each earn nothing came out as "No break" twice. Nothing owed all
// day is one fact about the day and not one per shift.
//
// Only that case collapses. Two real breaks stay two, because 15 and 15 is
// thirty minutes owed and printing it once would hide half of it, and a day
// where one stretch earns a break and the other does not still says both, since
// which stretch carries it is the thing somebody needs to know.
export function dayBreakLabels(shifts) {
    if (!shifts?.length) return []
    const minutes = shifts.map(s => s?.break_minutes ?? 0)
    if (minutes.every(m => m === 0)) return [breakLabel(0)]
    return minutes.map(breakLabel)
}

// The store's hours for a given weekday, or nothing if it has never been set.
export function hoursForDay(openingHours, date) {
    if (!openingHours || !date) return null
    const day = openingHours[String(new Date(date + 'T00:00:00').getDay())]
    if (!day?.open || !day?.close) return null
    return day
}

// Is this weekday marked "Closed every week"? That is stored as { closed: true }
// under the weekday's key, which hoursForDay already reads as no hours.
export function isClosedWeekday(openingHours, date) {
    if (!openingHours || !date) return false
    return openingHours[String(new Date(date + 'T00:00:00').getDay())]?.closed === true
}

// Has every weekday been given hours or marked closed?
//
// A restaurant that has not finished the Opening hours dialog gets a notice on
// the roster until it does. A day counts when it has an opening and a closing
// time, or is marked closed every week. The bank holiday key is optional.
export function openingHoursComplete(openingHours) {
    if (!openingHours) return false
    for (let i = 0; i < 7; i++) {
        const day = openingHours[String(i)]
        const hasHours = Boolean(day?.open) && Boolean(day?.close)
        if (!hasHours && day?.closed !== true) return false
    }
    return true
}

// Does this shift start before the doors open, or finish after they shut?
//
// Both are worth marking. An opening shift is somebody letting themselves in to
// a dark building, and a closing shift is the one that runs long, which is the
// whole reason the end time is not printed.
//
// The finish and the close are both read as the night they belong to, so a
// shift to midnight closes a store that shuts at eleven. The calendar feed and
// the swap mails each have their own copy of this, in roster-calendar/ics.js
// and roster-email/hours.js, and a test in ics.test.js runs all three.
export function shiftEdges(shift, dayHours) {
    if (!dayHours) return { opening: false, closing: false }
    return {
        opening: toMinutes(shift.starts_at) < toMinutes(dayHours.open),
        closing: endMinutes(shift) > closeMinutes(dayHours),
    }
}

// What to print as the finishing time.
//
// A closing shift says "Closing" and never a number. Somebody reading 21:30 off
// a printed roster will leave at 21:30 with the floor unswept, and then argue
// about it, and they will be right to because it is what the roster said. The
// real time is still underneath for the hours and the cost.
export function endLabel(shift, dayHours) {
    return shiftEdges(shift, dayHours).closing ? 'Closing' : shortTime(shift.ends_at)
}

// Times are stored as 09:00:00 and read as 09:00.
export function shortTime(time) {
    return time ? String(time).slice(0, 5) : ''
}

// Do two shifts on the same day run into each other?
//
// Two shifts in a day is perfectly normal, a split shift is normal, so the
// database does not stop it. What is not normal is the same person in two places
// at once, which is a typo rather than a plan, and it is worth saying so before
// it goes out to the staff.
export function shiftsOverlap(a, b) {
    if (!a || !b || a.shift_date !== b.shift_date) return false
    const aFrom = toMinutes(a.starts_at)
    const bFrom = toMinutes(b.starts_at)
    return aFrom < bFrom + shiftMinutes(b.starts_at, b.ends_at)
        && bFrom < aFrom + shiftMinutes(a.starts_at, a.ends_at)
}

// Every clash in a week, so the screen can name them rather than just refusing.
export function findOverlaps(shifts) {
    const clashes = []
    const list = shifts || []
    for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
            if (list[i].employee_id === list[j].employee_id && shiftsOverlap(list[i], list[j])) {
                clashes.push([list[i], list[j]])
            }
        }
    }
    return clashes
}

// What a set of shifts comes to, in hours and in money.
//
// The rate is looked up per person rather than assumed, because a kitchen porter
// and a manager do not cost the same and a single average would make this figure
// worth nothing. Somebody with no rate set counts their hours and adds no cost,
// rather than being left out of the hours as well.
export function totals(shifts, employeesById) {
    let hours = 0
    let cost = 0
    for (const shift of shifts || []) {
        const h = shiftHours(shift)
        hours += h
        const rate = Number(employeesById?.[shift.employee_id]?.hourly_rate)
        if (!isNaN(rate)) cost += h * rate
    }
    return { hours, cost }
}

// Is every shift in this week published?
//
// Three answers, not two. A week where some are published and some are not is
// the one that matters: it means somebody changed the roster after sending it
// out and the staff are looking at something older than what is on screen.
export function publishState(shifts) {
    const list = shifts || []
    if (list.length === 0) return 'empty'
    const published = list.filter(s => s.published_at).length
    if (published === 0) return 'draft'
    if (published === list.length) return 'published'
    return 'changed'
}

// How the hours read on screen, always to two decimals.
//
// 44.50 and not 44.5, and 8.00 and not 8. These are the numbers that go to the
// accountant and onto a printed roster, and a column where some rows have two
// decimals and some have none is harder to read down and looks unfinished.
export function fmtHours(hours) {
    return (Number(hours) || 0).toFixed(2)
}

// How many people are on at a given minute of the day.
//
// Used for the little chart across the top of the roster, which is the thing
// that actually answers "have I got enough people on at seven": a column of
// hours tells you who is in, and this tells you how many.
export function staffAt(shifts, minute) {
    let count = 0
    for (const shift of shifts || []) {
        const from = toMinutes(shift.starts_at)
        if (minute >= from && minute < from + shiftMinutes(shift.starts_at, shift.ends_at)) count++
    }
    return count
}

// The same across a whole day, one entry per slot.
export function staffPerSlot(shifts, from, to, slot) {
    const out = []
    for (let m = from; m < to; m += slot) out.push(staffAt(shifts, m))
    return out
}

// The key the bank holiday hours are stored under, alongside the seven days.
//
// Every bank holiday at these restaurants opens the same, so it is one setting
// rather than a date somebody has to remember to fill in every August.
export const BANK_HOLIDAY = 'bh'

// The hours a particular day actually runs.
//
// Three things can decide it, and they are tried in this order:
//
//   1. hours typed for this one day, which win outright
//   2. the bank holiday hours, on a day that is a bank holiday
//   3. the usual hours for that weekday
//
// The one off wins outright rather than merging, so a day opening late for a
// concert carries its own times and nothing borrowed from the usual. And the
// one off beats the bank holiday too, because a bank holiday with something
// unusual on it is still something unusual.
//
// **A bank holiday no longer has to be ticked.** The ten Irish public holidays
// are worked out from the date, so a restaurant with bank holiday hours set
// keeps them on every one of those days whether or not anybody remembered. His
// call, and the right one: the tick lived three screens deep, in the day view
// under Options, and he had forgotten it was there at all. What it is for now
// is a day that is not a public holiday and is being run like one, which is the
// only thing left that nobody can work out from a calendar.
//
// **A weekday that is closed every week wins over the calendar.** A public
// holiday on a Monday that is never open stays closed, and only opens on the
// bank holiday hours when the day itself was ticked as one. His call, 18 Dec.
//
// It does nothing at all until the bank holiday hours are set, which is what
// makes it safe to apply on its own: a restaurant that never filled them in
// keeps exactly the hours it had.
export function hoursForDate(openingHours, dayNote, date) {
    if (dayNote?.is_closed) return null

    if (dayNote?.opens_at && dayNote?.closes_at) {
        return { open: shortTime(dayNote.opens_at), close: shortTime(dayNote.closes_at) }
    }

    // A weekday marked closed every week stays closed on a public holiday that
    // only the calendar knows about. It opens on the bank holiday hours only
    // when somebody ticked the day as one, which is a choice made in Options.
    if (dayNote?.is_bank_holiday || (isBankHoliday(date) && !isClosedWeekday(openingHours, date))) {
        const bh = openingHours?.[BANK_HOLIDAY]
        if (bh?.open && bh?.close) return { open: bh.open, close: bh.close }
        // A bank holiday with no bank holiday hours set. The usual day is a
        // better guess than nothing, and the settings screen says so.
    }

    return hoursForDay(openingHours, date)
}

// How a day's hours differ from the weekday's own.
//
// The comparison is always against the plain weekday hours and never the bank
// holiday ones, so a bank holiday opening at 12:00 on a Monday that usually
// opens at 09:00 counts as a change. That is the thing staff need to be told.
// A bank holiday whose hours happen to match the weekday changes nothing.
//
// opening and closing say which way each end moved, 'earlier' or 'later', or
// null when it did not. A close is read as the night it belongs to, so a store
// shutting at 01:00 instead of 23:00 is later and not twenty two hours earlier.
// Nothing is flagged when either set of hours is missing, because with nothing
// to compare against there is no change to point at.
//
// The calendar feed and the swap mails each carry a copy, in
// roster-calendar/ics.js and roster-email/hours.js, and a test in ics.test.js
// runs all three.
export function hoursChange(openingHours, dayNote, date) {
    const usual = hoursForDay(openingHours, date)
    const usuallyClosed = isClosedWeekday(openingHours, date)
    if (dayNote?.is_closed) {
        return { hours: null, usual, opening: null, closing: null, closed: true, usuallyClosed }
    }

    const hours = hoursForDate(openingHours, dayNote, date)
    const none = { hours, usual, opening: null, closing: null, closed: false, usuallyClosed }
    // A day that is never open and opens anyway, for a one off or a bank
    // holiday, is all change: both ends are marked and shiftTouchesChange
    // measures against the day's own hours only.
    if (usuallyClosed && hours) return { ...none, opening: 'earlier', closing: 'later' }
    if (!hours || !usual) return none

    const opensDiff = toMinutes(hours.open) - toMinutes(usual.open)
    const closesDiff = closeMinutes(hours) - closeMinutes(usual)
    return {
        ...none,
        opening: opensDiff < 0 ? 'earlier' : opensDiff > 0 ? 'later' : null,
        closing: closesDiff < 0 ? 'earlier' : closesDiff > 0 ? 'later' : null,
    }
}

// Which ends of a shift sit on a changed time.
//
// Only the shift that actually opens or closes is worth a note, and "actually"
// is read from both sets of hours: a shift counts as opening when it starts at
// or before the later of the two opens, since that is the one who would have
// been let in on either set of hours. The same goes for closing against the
// earlier of the two closes. A lunch shift on a day that only closes early is
// left alone.
export function shiftTouchesChange(shift, change) {
    const none = { opening: false, closing: false }
    if (!change?.hours) return none
    // A start that is not there yet, a box cleared in the shift dialog, reads
    // as -1, which is before any opening time. It is not on the changed time,
    // it is not a time at all.
    const start = toMinutes(shift?.starts_at)
    // A usually closed day has no usual hours to compare with, so the day's own
    // hours are the only ones that count.
    if (change.usuallyClosed) {
        return {
            opening: start >= 0 && start <= toMinutes(change.hours.open),
            closing: endMinutes(shift) >= closeMinutes(change.hours),
        }
    }
    if (!change.usual) return none
    return {
        opening: Boolean(change.opening) && start >= 0
            && start <= Math.max(toMinutes(change.hours.open), toMinutes(change.usual.open)),
        closing: Boolean(change.closing)
            && endMinutes(shift) >= Math.min(closeMinutes(change.hours), closeMinutes(change.usual)),
    }
}

// The changed ends in a few words, for a line on the roster or in a mail. The
// usual hours are left out on purpose, the new time is all anybody needs.
export function changeWords(change) {
    // A closed day is already red everywhere and gets no violet mark, so it has
    // no words either. A caller that shows words whenever there are some would
    // otherwise print "Work (closed)" on a shift left on a closed day.
    if (change?.closed) return ''
    const words = []
    if (change?.opening && change.hours) words.push(`opens ${shortTime(change.hours.open)}`)
    if (change?.closing && change.hours) words.push(`closes ${shortTime(change.hours.close)}`)
    return words.join(', ')
}

// The sentence for somebody whose own shift sits on a changed time, the one
// staff read under their shift and the calendar and the mail will carry too.
//
// touched is what shiftTouchesChange gave for that shift. Only the ends it
// reaches are named, and the closing words say which time to check. It is empty
// when the shift is not touched, so a lunch shift on a day that closes early
// gets no note at all. The usual hours are never in it.
export function shiftChangeNote(change, touched) {
    if (!change?.hours || change.closed) return ''
    const parts = []
    if (touched?.opening) parts.push(`opens at ${shortTime(change.hours.open)}`)
    if (touched?.closing) parts.push(`closes at ${shortTime(change.hours.close)}`)
    if (parts.length === 0) return ''
    const check = parts.length === 2
        ? 'Check your times.'
        : touched.opening ? 'Check your starting time.' : 'Check your finishing time.'
    return `Different hours this day: the restaurant ${parts.join(' and ')}. ${check}`
}

// The stretch of the day the timeline draws.
//
// The store's hours with a few hours either side, three by default, which is
// enough to see a delivery at six in the morning and a clean down at midnight
// without the grid being mostly empty. How much is a setting, because a
// restaurant with a bakery starting at four wants more than one that does not.
//
// Then widened again for anything already rostered outside that, because a
// shift you cannot see is worse than a wide grid. Rounded out to whole hours so
// the axis reads in round numbers.
export function timelineRange(dayHours, shifts, padding) {
    const before = (padding?.before ?? 3) * 60
    const after = (padding?.after ?? 3) * 60

    let from = dayHours ? toMinutes(dayHours.open) - before : 7 * 60
    // closeMinutes rather than the clock time, so a night closing at 00:30
    // runs the timeline to half past midnight rather than back to the morning.
    let to = dayHours ? closeMinutes(dayHours) + after : 23 * 60

    for (const shift of shifts || []) {
        from = Math.min(from, toMinutes(shift.starts_at))
        to = Math.max(to, toMinutes(shift.starts_at) + shiftMinutes(shift.starts_at, shift.ends_at))
    }

    from = Math.max(0, Math.floor(from / 60) * 60)
    to = Math.min(1440, Math.ceil(to / 60) * 60)
    if (to <= from) to = Math.min(1440, from + 60)
    return { from, to }
}

// How often to print an hour along the top of the timeline.
//
// The grid draws a tick every hour whatever happens. The label is a different
// question: a day from six in the morning to midnight is eighteen of them, and
// eighteen do not fit, so they ran into each other and read as 06:0007:0008:00.
//
// This is the narrow answer only. The grid has a smallest width and scrolls
// sideways inside it, so on a phone it is always at that smallest width and the
// hours are always tight. On a wide screen it is far wider than its minimum and
// every hour fits easily, so the ones this drops are drawn there anyway.
export function hourLabelStep(from, to) {
    const hours = Math.max(1, Math.round((to - from) / 60))
    if (hours <= 12) return 1
    if (hours <= 24) return 2
    return 3
}

// The week as a grid: one row per person, one cell per day.
//
// Shaped here rather than in the markup because the same shape feeds four
// different things. The screen draws it, and so do the image, the PDF and the
// spreadsheet, and four of them working it out separately is four chances for
// the printed copy to disagree with the screen.
export function weekRows(employees, shifts, dates) {
    return (employees || []).map(employee => {
        const days = (dates || []).map(date => {
            const mine = (shifts || []).filter(
                s => s.employee_id === employee.id && s.shift_date === date,
            ).sort((a, b) => toMinutes(a.starts_at) - toMinutes(b.starts_at))
            return {
                date,
                shifts: mine,
                hours: mine.reduce((t, s) => t + shiftHours(s), 0),
            }
        })
        return {
            employee,
            days,
            hours: days.reduce((t, d) => t + d.hours, 0),
        }
    })
}

// What each day of the week comes to, for the row along the bottom.
export function dayTotals(shifts, dates, employeesById) {
    return (dates || []).map(date => ({
        date,
        ...totals((shifts || []).filter(s => s.shift_date === date), employeesById),
    }))
}

// A position's colour mixed with white, as a solid colour.
//
// The shift blocks used to be the position colour at fifteen percent, which
// meant the grid lines, the shading and the hour marks all showed straight
// through them and the times sat on top of a striped background. An opaque
// colour is the fix, and mixing rather than picking one keeps every position
// looking like itself.
export function tint(hex, weight = 0.16) {
    const h = String(hex || '').replace('#', '')
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#ffffff'

    const pad = n => n.toString(16).padStart(2, '0')
    const mix = i => {
        const channel = parseInt(h.slice(i, i + 2), 16)
        return Math.round(channel * weight + 255 * (1 - weight))
    }
    return '#' + pad(mix(0)) + pad(mix(2)) + pad(mix(4))
}

// The question asked before a week goes out.
//
// One dialog, listing whatever is still wrong with the week (his, 17 October).
// The warnings fold away above the roster now, so this is the one place they
// are all read before the staff see the week, and Publish anyway is the
// answer to them. A block, or somebody double booked, turns it red: those are
// legal limits or a mistake, not advice.
export function publishQuestion({ weekStart, shiftCount, hours, blocks = [], warnings = [], clashCount = 0 }) {
    const problems = blocks.length + warnings.length > 0
    const list = items => items.map(f => `• ${f.text}`).join('\n')
    const parts = []
    if (blocks.length > 0) parts.push(`Has to be fixed:\n${list(blocks)}`)
    if (warnings.length > 0) parts.push(`${warnings.length === 1 ? 'Warning' : 'Warnings'}:\n${list(warnings)}`)
    parts.push('Every shift in the week is published together. If you change anything afterwards, the week will show Unpublished changes.')

    const notes = []
    if (blocks.length > 0) notes.push('Some of these are legal limits for the business. Only publish if you are sure.')
    if (clashCount > 0) {
        notes.push(`${clashCount} ${clashCount === 1 ? 'person is' : 'people are'} double booked. Check this before publishing.`)
    }

    return {
        title: `Publish ${weekMonthLabel(weekStart)}?`,
        message: parts.join('\n\n'),
        details: [
            { label: 'Week', value: `${shortDate(weekStart)} to ${shortDate(addDays(weekStart, 6))}` },
            { label: 'Shifts', value: String(shiftCount) },
            { label: 'Hours', value: fmtHours(hours) },
        ],
        confirmLabel: problems ? 'Publish anyway' : 'Publish the week',
        cancelLabel: problems ? 'Go back' : 'Cancel',
        tone: notes.length > 0 ? 'danger' : 'default',
        dangerNote: notes.length > 0 ? notes.join(' ') : undefined,
    }
}
