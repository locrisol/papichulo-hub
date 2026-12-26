// The days somebody is not there.
//
// Availability is the usual week and it lives on the person. This is the other
// half: the dates that are only about themselves. Away the 14th to the 21st,
// off sick on Tuesday, at a wedding on the 3rd.
//
// Every stretch has a last day and that day counts. A single day off has the
// same date at both ends rather than a missing one, so every question here is
// asked the same way whatever the length of it.
//
// None of it refuses anything. A shift landing on somebody's time off is said
// on their row and left there, because somebody back early from a holiday or
// coming in for one shift is a real thing.

import { addDays, fullDate, shortDate, weekStartOf } from '@/lib/dates'

// The kinds, and what each one is called on screen.
//
// The colour is the block drawn across the roster row. They are muted on
// purpose: this sits behind a week that already uses colour to say what a
// position is, and time off has to read as the ground rather than as another
// person.
//
// The phrase is there because the label does not fit in a sentence. A warning
// reading "is down as Holiday" is written by a form rather than by a person.
export const ABSENCE_KINDS = [
    { value: 'holiday', label: 'Holiday', phrase: 'on holiday', colour: '#4a7fb5', hours: true },
    // pickerLabel is what the dropdown says while somebody is still choosing,
    // and it is only different where the plain label would mislead them. A day
    // off can be part of a day, and picking this is how you get to the hours,
    // so an option that only says Day off hides the way in. Everywhere the
    // label is used afterwards it is describing an absence that already exists
    // and already is one or the other, and there the short one is right.
    {
        value: 'day_off', label: 'Day off', pickerLabel: 'Day off, or part of one',
        phrase: 'having the day off', colour: '#6b7f8c', hours: false,
    },
    { value: 'sick', label: 'Off sick', phrase: 'off sick', colour: '#b5654a', hours: false },
    { value: 'event', label: 'Away at something', phrase: 'away at something', colour: '#7a6bb5', hours: false },
    { value: 'lent', label: 'At the other restaurant', phrase: 'at the other restaurant', colour: '#4a9b7f', hours: false },
    { value: 'unpaid', label: 'Unpaid leave', phrase: 'on unpaid leave', colour: '#8c8c8c', hours: false },
]

export function kindOf(value) {
    return ABSENCE_KINDS.find(k => k.value === value) || ABSENCE_KINDS[1]
}

export function kindLabel(value) {
    return kindOf(value).label
}

export function kindPhrase(value) {
    return kindOf(value).phrase
}

// Only a holiday carries hours, and they come off the payslip rather than
// being worked out here. A rostered week and a paid week are different numbers
// and will stay different until the till can say what somebody actually worked.
export function takesHours(value) {
    return kindOf(value).hours
}

// Is this date inside the stretch? Both ends count.
export function coversDate(absence, date) {
    if (!absence?.starts_on || !date) return false
    const to = absence.ends_on || absence.starts_on
    return date >= absence.starts_on && date <= to
}

// What somebody has on, on a given day.
//
// Everything rather than the first one, because two can genuinely overlap: a
// holiday somebody then went sick during is two facts and neither one replaces
// the other.
//
// Approved only. A request nobody has answered is not time off, it is a
// question, and drawing the day as away would tell the whole team she has it
// before anybody has said yes. The roster marks those days its own way. Rows
// written by a manager are approved the moment they are written, which is
// every row that existed before staff could ask.
export function absencesOn(absences, employeeId, date) {
    return (absences || []).filter(a =>
        a.employee_id === employeeId
        && a.status === 'approved'
        && coversDate(a, date),
    )
}

// The one to draw, when only one can be drawn.
export function absenceOn(absences, employeeId, date) {
    return absencesOn(absences, employeeId, date)[0] || null
}

// Part of a day, not the whole of it.
//
// Somebody who can work until three is in that morning. Every screen that
// treats time off as a day gone has to know the difference, or a dentist at
// half three empties a Tuesday.
export function isPartDay(absence) {
    return !!(absence?.can_work_from || absence?.can_work_to)
}

// Away for the whole day, which is what "away" used to mean when every row was
// a whole day. This is the one to ask when a day is being greyed out.
export function wholeDaysOn(absences, employeeId, date) {
    return absencesOn(absences, employeeId, date).filter(a => !isPartDay(a))
}

// Which kind names a day when two cover it, sick first: it is the one payroll
// has to hear about. Used for the Timesheet cell here and by personPeriod for
// the mail and the PDF, so the screen and what is sent always say the same.
// **Copied into weekly-report-email/timesheet.js**, which cannot import this.
export const AWAY_ORDER = ['sick', 'unpaid', 'holiday', 'day_off', 'event', 'lent']

export function awayRank(kind) {
    const i = AWAY_ORDER.indexOf(kind)
    return i === -1 ? AWAY_ORDER.length : i
}

// The whole day to draw, ranked by AWAY_ORDER, the first given on a tie. A
// holiday with a sick day put inside it reads sick, as the mail says.
export function wholeDayOn(absences, employeeId, date) {
    return wholeDaysOn(absences, employeeId, date)
        .reduce((best, a) => (!best || awayRank(a.kind) < awayRank(best.kind) ? a : best), null)
}

// The hours they can still work that day, if somebody asked for part of it.
export function partDayOn(absences, employeeId, date) {
    return absencesOn(absences, employeeId, date).find(isPartDay) || null
}

// How many days a stretch runs, counting both ends.
export function absenceDays(absence) {
    if (!absence?.starts_on) return 0
    const to = absence.ends_on || absence.starts_on
    let days = 0
    for (let d = absence.starts_on; d <= to; d = addDays(d, 1)) days++
    return days
}

// How a stretch reads: one date, or two.
export function absenceRange(absence, format) {
    // A date the way it is read, unless the caller wants it another way. It
    // used to fall back to the stored form, so forgetting the argument printed
    // 2026-08-23 at somebody rather than 23/08/2026. Every caller happens to
    // pass one today, which is exactly when a trap like that is worth closing.
    const show = format || fullDate
    const to = absence?.ends_on || absence?.starts_on
    if (!absence?.starts_on) return ''
    return absence.starts_on === to
        ? show(absence.starts_on)
        : `${show(absence.starts_on)} to ${show(to)}`
}

// Do two stretches of the same person's time off run into each other?
//
// Not refused. Two overlapping is usually somebody going sick in the middle of
// a holiday, which is two true things. It is worth saying so once while it is
// being typed, in case it is the same week entered twice.
export function overlappingAbsence(absences, absence) {
    return (absences || []).find(other =>
        other.id !== absence?.id
        && other.employee_id === absence?.employee_id
        && other.status !== 'declined'
        && (other.ends_on || other.starts_on) >= absence?.starts_on
        && other.starts_on <= (absence?.ends_on || absence?.starts_on),
    ) || null
}

// What is wrong with one before it is saved.
export function absenceProblem(form) {
    if (!form?.employeeId) return 'Pick who it is for.'
    if (!form?.startsOn) return 'Put a first day on it.'
    const to = form.endsOn || form.startsOn
    if (to < form.startsOn) return 'The last day is before the first one.'
    return ''
}

// What is wrong with a week's holiday hours as typed. Empty is fine: it is how
// a week is left not entered.
export function holidayHoursProblem(value) {
    if (value === '' || value === null || value === undefined) return ''
    const hours = Number(value)
    if (!Number.isFinite(hours)) return 'The hours have to be a number.'
    if (hours < 0 || hours > 168) return 'A week holds from 0 to 168 hours.'
    return ''
}

// The holiday hours falling inside one week.
//
// A holiday carries the hours it came to as one number off the payslip, and a
// fortnight off is one row rather than fourteen. So a week that only holds part
// of it gets its share: the hours spread evenly across the days and only the
// days inside the week counted.
//
// Even, rather than matched to what they would have been rostered. What they
// would have been rostered is not a fact, it is a guess about a week nobody
// built, and two weeks either side of a holiday would then quietly disagree
// about how much of it each one owned. Split evenly, the pieces always add back
// up to the number on the payslip.
//
// **Approved holidays only**, the same two lines as the copy in the payroll
// mail's function. It used to skip only a declined one, so a manager who typed
// hours onto a holiday before answering it had them counted on the timesheet
// and in the PDF, and not in the mail the PDF went out with. A request nobody
// has answered is not time off yet, which is what absencesOn says above.
export function holidayHoursInWeek(absences, employeeId, weekDates) {
    const dates = weekDates || []
    let total = 0

    for (const absence of absences || []) {
        if (absence.employee_id !== employeeId) continue
        if (absence.kind !== 'holiday') continue
        if (absence.status && absence.status !== 'approved') continue
        if (absence.hours == null) continue

        const hours = Number(absence.hours)
        if (isNaN(hours)) continue

        const days = absenceDays(absence)
        if (days === 0) continue

        const inWeek = dates.filter(d => coversDate(absence, d)).length
        total += (hours / days) * inWeek
    }

    // Two decimals, the same as every other hour figure, and rounded once at
    // the end rather than per absence.
    return Math.round(total * 100) / 100
}

// What one person's holiday pays in one week, or null when nobody has entered
// it. 0 is an answer, nothing that week, and reads differently on screen from
// a box still empty.
//
// The rows are holiday_hours, one a person a week (26 December 2026). Before
// that the figure sat on the absence and was spread over its days, so 40 hours
// over two and a half weeks never came out as 20 a week. The absence says
// which days; this says what the week pays.
//
// **Copied into weekly-report-email/timesheet.js**, which cannot import this.
export function holidayHoursFor(rows, employeeId, weekStart) {
    const row = (rows || []).find(r => r.employee_id === employeeId && r.week_start === weekStart)
    return row ? Number(row.hours) : null
}

// The Sunday to Saturday weeks a stretch touches, in order, with how many of
// its days fall in each.
export function weeksOfHoliday(startsOn, endsOn) {
    const weeks = []
    if (!startsOn) return weeks
    const to = endsOn || startsOn
    for (let d = startsOn; d <= to; d = addDays(d, 1)) {
        const weekStart = weekStartOf(d)
        const last = weeks[weeks.length - 1]
        if (last?.weekStart === weekStart) last.days++
        else weeks.push({ weekStart, days: 1 })
    }
    return weeks
}

// The weeks that a delete, or a change to one, leaves with no approved holiday
// day in them, so their hours have nothing left to belong to. `before` is the
// absence as it was, `after` as it will be and null for a delete, and
// `absences` has to hold the person's other holidays around those dates, or a
// week one of them still covers is named too.
//
// Only an approved holiday counts, on both sides: hours typed for a week with
// only a request on it are not the request's to take away.
export function weeksLeftWithoutHoliday(absences, before, after = null) {
    const isHoliday = a => a?.kind === 'holiday' && (!a.status || a.status === 'approved')
    if (!isHoliday(before)) return []

    const others = (absences || []).filter(a => a.id !== before.id)
    const kept = new Set([...others, after]
        .filter(a => isHoliday(a) && a.employee_id === before.employee_id)
        .flatMap(a => weeksOfHoliday(a.starts_on, a.ends_on).map(w => w.weekStart)))

    return weeksOfHoliday(before.starts_on, before.ends_on)
        .map(w => w.weekStart)
        .filter(w => !kept.has(w))
}

// Said before a delete or a change takes hours away with it, naming each week
// and what it holds. Empty when none of those weeks has hours, so there is
// nothing to ask about.
export function removedHoursWords(rows, employeeId, weekStarts) {
    const found = (weekStarts || [])
        .map(weekStart => ({ weekStart, hours: holidayHoursFor(rows, employeeId, weekStart) }))
        .filter(w => w.hours !== null)
        .map(w => `${w.hours.toFixed(2)} hours in the week of ${shortDate(w.weekStart)}`)
    if (!found.length) return ''

    const all = found.length === 1 ? found[0] : `${found.slice(0, -1).join(', ')} and ${found[found.length - 1]}`
    return `${all} will be removed too.`
}

// Newest first, which is the order somebody wants to read their own list in.
export function sortAbsences(absences) {
    return (absences || []).slice().sort((a, b) =>
        b.starts_on.localeCompare(a.starts_on),
    )
}

// The short line that goes under a name on the team list, about what is coming
// rather than about everything they ever took.
export function nextAbsence(absences, employeeId, today) {
    return sortAbsences(absences)
        .filter(a => a.employee_id === employeeId && a.status !== 'declined')
        .filter(a => (a.ends_on || a.starts_on) >= today)
        .sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0] || null
}
