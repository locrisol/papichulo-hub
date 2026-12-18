// The store's hours on a day, and whether a shift closes it, for the swap mails.
//
// The roster never prints a closing shift's finishing time, because somebody
// reading 23:40 off it will leave at 23:40. The swap mails printed it, so the
// mail to Georgiana said 17:00 to 23:40 where her own screen said 17:00 to
// Closing.
//
// A copy of the rule in src/lib/roster.js and in roster-calendar/ics.js rather
// than an import, because a function deploys only what is inside its own
// folder. src/lib/ics.test.js runs every copy over the same cases as the app's,
// so none of them can drift on its own. Change one, change all three.
//
// No imports, so it runs in Deno and in the test run without changing.

function minutes(time) {
    const [h, m] = String(time ?? '').split(':').map(Number)
    return h * 60 + m
}

// A one off day first, then the bank holiday hours on a bank holiday, then the
// usual hours for that weekday. A bank holiday is one of the ten worked out from
// the date, or a day somebody ticked as one.
export function hoursForDate(openingHours, dayNote, date) {
    if (dayNote?.is_closed) return null

    if (dayNote?.opens_at && dayNote?.closes_at) {
        return { open: String(dayNote.opens_at).slice(0, 5), close: String(dayNote.closes_at).slice(0, 5) }
    }
    // A weekday closed every week stays closed on a public holiday that only
    // the calendar knows about; a ticked day still opens on the bank holiday hours.
    const key = String(new Date(`${date}T00:00:00Z`).getUTCDay())
    if (dayNote?.is_bank_holiday || (bankHolidayOn(date) && openingHours?.[key]?.closed !== true)) {
        const bh = openingHours?.bh
        if (bh?.open && bh?.close) return { open: bh.open, close: bh.close }
    }

    const day = openingHours?.[String(new Date(`${date}T00:00:00Z`).getUTCDay())]
    if (!day?.open || !day?.close) return null
    return day
}

// Does this shift finish after the store shuts? The finish and the close are
// read as the night they belong to, so a shift to 00:00 ends at midnight that
// night, and a store closing at 01:00 for a concert closes after the evening.
export function closesStore(shift, dayHours) {
    if (!dayHours) return false
    const ends = minutes(shift.ends_at)
    const end = shift.starts_at && ends <= minutes(shift.starts_at) ? ends + 1440 : ends
    const close = minutes(dayHours.close)
    return end > (close <= minutes(dayHours.open) ? close + 1440 : close)
}

// How a day's hours differ from the weekday's own, for the roster's changed
// hours note.
//
// The same rule as hoursChange in lib/roster.js, and a test runs every copy. The
// comparison is against the plain weekday hours and never the bank holiday ones,
// so a bank holiday on different hours is a change. A close is read as the night
// it belongs to, so 01:00 against 23:00 is later.
export function hoursChange(openingHours, dayNote, date) {
    const usual = weekdayHours(openingHours, date)
    const usuallyClosed = openingHours?.[String(new Date(`${date}T00:00:00Z`).getUTCDay())]?.closed === true
    if (dayNote?.is_closed) {
        return { hours: null, usual, opening: null, closing: null, closed: true, usuallyClosed }
    }

    const hours = hoursForDate(openingHours, dayNote, date)
    const none = { hours, usual, opening: null, closing: null, closed: false, usuallyClosed }
    // A weekday marked closed every week that opens anyway is all change.
    if (usuallyClosed && hours) return { ...none, opening: 'earlier', closing: 'later' }
    if (!hours || !usual) return none

    const opensDiff = minutes(hours.open) - minutes(usual.open)
    const closesDiff = closeAt(hours) - closeAt(usual)
    return {
        ...none,
        opening: opensDiff < 0 ? 'earlier' : opensDiff > 0 ? 'later' : null,
        closing: closesDiff < 0 ? 'earlier' : closesDiff > 0 ? 'later' : null,
    }
}

// Which ends of a shift sit on a changed time: an opening end when it starts at
// or before the later of the two opens, a closing end when it finishes at or
// after the earlier of the two closes.
export function shiftTouchesChange(shift, change) {
    const none = { opening: false, closing: false }
    if (!change?.hours) return none
    // A usually closed day has no usual hours, so only the day's own count.
    if (change.usuallyClosed) {
        return {
            opening: minutes(shift.starts_at) <= minutes(change.hours.open),
            closing: endAt(shift) >= closeAt(change.hours),
        }
    }
    if (!change.usual) return none
    return {
        opening: Boolean(change.opening)
            && minutes(shift.starts_at) <= Math.max(minutes(change.hours.open), minutes(change.usual.open)),
        closing: Boolean(change.closing)
            && endAt(shift) >= Math.min(closeAt(change.hours), closeAt(change.usual)),
    }
}

// The changed ends in a few words. The usual hours are left out on purpose.
export function changeWords(change) {
    // A closed day is already red everywhere and gets no violet mark, so it has
    // no words either. A caller that shows words whenever there are some would
    // otherwise print "Work (closed)" on a shift left on a closed day.
    if (change?.closed) return ''
    const words = []
    if (change?.opening && change.hours) words.push(`opens ${String(change.hours.open).slice(0, 5)}`)
    if (change?.closing && change.hours) words.push(`closes ${String(change.hours.close).slice(0, 5)}`)
    return words.join(', ')
}

// The sentence for somebody whose own shift sits on a changed time.
//
// The same wording as shiftChangeNote in lib/roster.js, and a test runs every
// copy. Empty when the shift is not touched, the day is closed or there are no
// hours. The usual hours are never in it.
export function shiftChangeNote(change, touched) {
    if (!change?.hours || change.closed) return ''
    const parts = []
    if (touched?.opening) parts.push(`opens at ${String(change.hours.open).slice(0, 5)}`)
    if (touched?.closing) parts.push(`closes at ${String(change.hours.close).slice(0, 5)}`)
    if (parts.length === 0) return ''
    const check = parts.length === 2
        ? 'Check your times.'
        : touched.opening ? 'Check your starting time.' : 'Check your finishing time.'
    return `Different hours this day: the restaurant ${parts.join(' and ')}. ${check}`
}

// The changed ends a shift reaches, as the end of a sentence about the day:
// closes at 17:00, opens at 10:00, or opens at 10:00 and closes at 17:00.
// Empty on a closed day or when neither end is touched.
export function touchedWords(change, touched) {
    if (!change?.hours || change.closed) return ''
    const parts = []
    if (touched?.opening) parts.push(`opens at ${String(change.hours.open).slice(0, 5)}`)
    if (touched?.closing) parts.push(`closes at ${String(change.hours.close).slice(0, 5)}`)
    return parts.join(' and ')
}

// The plain weekday hours, ignoring any bank holiday or one off day.
function weekdayHours(openingHours, date) {
    const day = openingHours?.[String(new Date(`${date}T00:00:00Z`).getUTCDay())]
    if (!day?.open || !day?.close) return null
    return day
}

// When the store shuts, as the night it belongs to.
function closeAt(day) {
    const close = minutes(day.close)
    return close <= minutes(day.open) ? close + 1440 : close
}

// When a shift finishes, measured from the start of the day it began on.
function endAt(shift) {
    const ends = minutes(shift.ends_at)
    return shift.starts_at && ends <= minutes(shift.starts_at) ? ends + 1440 : ends
}

// The ten Irish public holidays, in the order they fall.
export function bankHolidays(year) {
    const feb1 = new Date(Date.UTC(year, 1, 1))
    const brigid = feb1.getUTCDay() === 5 ? feb1 : nthMonday(year, 2, 1)

    return [
        isoDate(new Date(Date.UTC(year, 0, 1))),
        isoDate(brigid),
        isoDate(new Date(Date.UTC(year, 2, 17))),
        isoDate(new Date(easterSunday(year).getTime() + 86400000)),
        isoDate(nthMonday(year, 5, 1)),
        isoDate(nthMonday(year, 6, 1)),
        isoDate(nthMonday(year, 8, 1)),
        isoDate(lastMonday(year, 10)),
        isoDate(new Date(Date.UTC(year, 11, 25))),
        isoDate(new Date(Date.UTC(year, 11, 26))),
    ]
}

export function bankHolidayOn(date) {
    const text = String(date ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
    return bankHolidays(Number(text.slice(0, 4))).includes(text)
}

// Easter, by the anonymous Gregorian computus, copied faithfully.
function easterSunday(year) {
    const a = year % 19
    const b = Math.floor(year / 100)
    const c = year % 100
    const d = Math.floor(b / 4)
    const e = b % 4
    const f = Math.floor((b + 8) / 25)
    const g = Math.floor((b - f + 1) / 3)
    const h = (19 * a + b - d - g + 15) % 30
    const i = Math.floor(c / 4)
    const k = c % 4
    const l = (32 + 2 * e + 2 * i - h - k) % 7
    const m = Math.floor((a + 11 * h + 22 * l) / 451)
    const month = Math.floor((h + l - 7 * m + 114) / 31)
    const day = ((h + l - 7 * m + 114) % 31) + 1
    return new Date(Date.UTC(year, month - 1, day))
}

function nthMonday(year, month, n) {
    const first = new Date(Date.UTC(year, month - 1, 1))
    const shift = (8 - first.getUTCDay()) % 7
    return new Date(Date.UTC(year, month - 1, 1 + shift + (n - 1) * 7))
}

function lastMonday(year, month) {
    const last = new Date(Date.UTC(year, month, 0))
    const back = (last.getUTCDay() + 6) % 7
    return new Date(Date.UTC(year, month - 1, last.getUTCDate() - back))
}

function isoDate(date) {
    return date.toISOString().slice(0, 10)
}
