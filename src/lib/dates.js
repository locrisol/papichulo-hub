// Date helpers shared across the app.
//
// Never use toISOString to get a date string. It converts to UTC, so local
// midnight becomes the previous day anywhere ahead of UTC, and every date
// quietly shifts back by one. That bug cost us an afternoon in the sales grid.

// Format a Date as YYYY-MM-DD using local time.
export function toISODate(d) {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
}

export function todayISO() {
    return toISODate(new Date())
}

// The Sunday that starts the week containing the given date. Weeks run Sunday
// to Saturday everywhere in this system, for sales and for costs alike.
export function weekStartOf(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    d.setDate(d.getDate() - d.getDay())
    return toISODate(d)
}

// The three letter weekday names, Sunday first, the way getDay() counts. The
// Hub's weeks start on Sunday too (weekStartOf). Here rather than with the
// Calendar, where they began, because the whole app uses them.
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// The three letter day, for a date like 2026-08-27.
export function dayName(dateStr) {
    return DAY_NAMES[new Date(dateStr + 'T00:00:00').getDay()]
}

// A short readable date, for example 19 Jul.
export function shortDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    return d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short' })
}

// A day named in a sentence, for example Tue 8 Sept.
export function dayLabel(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    return `${d.toLocaleDateString('en-IE', { weekday: 'short' })} ${shortDate(dateStr)}`
}

// Several of them, for example Mon 7 Sept, Tue 8 Sept and Wed 9 Sept.
//
// The sales upload and the weekly grid both say which days something happened
// to, and they had a copy each.
export function dayList(dates) {
    const names = (dates || []).map(dayLabel)
    if (names.length <= 1) return names[0] || ''
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// A date with the month written out, for example 6 September.
//
// The short form is right in a table, where the column is narrow and the month
// is repeated on every row. It is wrong in a heading, where it is the thing you
// are reading and "Sept" only saves four letters.
export function dayMonth(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    return d.toLocaleDateString('en-IE', { day: 'numeric', month: 'long' })
}

// A day as a heading, for example Sunday 11 October: the timesheet's days,
// where which day of the week it was is the first thing anybody asks.
export function fullDayLabel(dateStr) {
    return `${WEEKDAY_NAMES[new Date(dateStr + 'T00:00:00').getDay()]} ${dayMonth(dateStr)}`
}

// The day of the month on its own, for example 11, under a day's name in a
// strip of the week.
export function dayNumber(dateStr) {
    return new Date(dateStr + 'T00:00:00').getDate()
}

// A full date with the year, for example 23/08/2026.
//
// Used on the sales and labour grids. "23 Aug" on its own is not enough when
// the screen is full of numbers and you are trying to be sure which week you
// are typing into. Built by hand rather than with toLocaleDateString, so the
// format is the same on every machine whatever the browser locale is set to.
export function fullDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `${day}/${month}/${d.getFullYear()}`
}

// The month and year a week belongs to, for a heading.
//
// Most weeks sit inside one month and read "August 2026". A week that runs into
// the next one reads "August to September 2026", and the few that cross new year
// read "December 2026 to January 2027".
export function weekMonthLabel(weekStart) {
    const start = new Date(weekStart + 'T00:00:00')
    const end = new Date(weekStart + 'T00:00:00')
    end.setDate(end.getDate() + 6)

    const startMonth = start.toLocaleDateString('en-IE', { month: 'long' })
    const endMonth = end.toLocaleDateString('en-IE', { month: 'long' })

    if (start.getFullYear() !== end.getFullYear()) {
        return `${startMonth} ${start.getFullYear()} to ${endMonth} ${end.getFullYear()}`
    }
    if (startMonth !== endMonth) {
        return `${startMonth} to ${endMonth} ${end.getFullYear()}`
    }
    return `${startMonth} ${end.getFullYear()}`
}

// The seven dates, Sunday through Saturday, for a week starting at weekStart.
export function weekDates(weekStart) {
    return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart + 'T00:00:00')
        d.setDate(d.getDate() + i)
        return toISODate(d)
    })
}

// Move a date string by a number of days. Negative goes backwards. Used by the
// day and week arrows, so they always land on a real local date.
export function addDays(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00')
    d.setDate(d.getDate() + days)
    return toISODate(d)
}

// The Sunday of last week, where the Timesheet and the cost dashboard open:
// both are read once a week has finished, not while it is still running.
export function lastWeekStart() {
    return addDays(weekStartOf(todayISO()), -7)
}

// The week a link asks for, ?week=2026-11-29: the Sunday of the date given,
// or null when there is none or it is not a real date. The Reports list sends
// a manager to the week with the days it is asking for, rather than to this
// week or last, where they would have to go looking.
export function weekFromLink(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null
    const d = new Date(value + 'T00:00:00')
    if (Number.isNaN(d.getTime()) || toISODate(d) !== value) return null
    return weekStartOf(value)
}

// The first day of the month containing the given date.
export function monthStart(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    d.setDate(1)
    return toISODate(d)
}

// Move a date by a number of months, kept inside the month it lands in. 31
// January and a month is 28 February: plain Date arithmetic says 3 March, and
// the allergen sheet's reminder would have come two days late for no reason
// anybody could see. From the first of a month, which is how the calendar and
// the checklists call it, nothing changes.
export function addMonths(dateStr, months) {
    const [y, m, d] = dateStr.split('-').map(Number)
    // Day 0 of the month after is the last day of the one landed in.
    const lastDay = new Date(y, m + months, 0).getDate()
    return toISODate(new Date(y, m - 1 + months, Math.min(d, lastDay)))
}

// A month and year, for a heading. For example August 2026.
export function monthLabel(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    return d.toLocaleDateString('en-IE', { month: 'long', year: 'numeric' })
}

// Just the month, for example August. A monthly checklist names its stretch
// this way, and the checklist record and its report each had a copy.
export function monthName(dateStr) {
    const d = new Date(dateStr + 'T00:00:00')
    return d.toLocaleDateString('en-IE', { month: 'long' })
}

// Which week of the year a week is, counting the way the reports always have.
//
// Not the ISO week number. ISO weeks run Monday to Sunday and this system runs
// Sunday to Saturday, so the two are off by a day all year and would disagree
// about the number on most weeks. The weekly report has been calling 9 August
// 2026 week 32 since long before any of this was in a database, and a screen
// that renumbered it would be wrong no matter how defensible the arithmetic.
//
// Week 1 is the one starting on the first Sunday of the year. A week that
// starts in late December and runs into January belongs to the year it started
// in, and keeps counting from there, which is why 2026 can have a week 53.
export function weekNumber(weekStart) {
    const start = new Date(weekStart + 'T00:00:00')
    const year = start.getFullYear()

    const firstSunday = new Date(year, 0, 1)
    firstSunday.setDate(firstSunday.getDate() + ((7 - firstSunday.getDay()) % 7))

    if (start < firstSunday) {
        // A week that began before this year had its first Sunday is the last
        // week of the year before, so ask that year instead.
        const previous = new Date(year - 1, 0, 1)
        previous.setDate(previous.getDate() + ((7 - previous.getDay()) % 7))
        return Math.round((start - previous) / 604800000) + 1
    }

    return Math.round((start - firstSunday) / 604800000) + 1
}

// A week written out with its year. For example 9 Aug to 15 Aug 2026.
//
// The year is on it because a list of weeks is read across the turn of the
// year, and "28 Dec to 3 Jan" beside "21 Dec to 27 Dec" says nothing about
// which December. Week numbers restart too, so week 52 and week 1 can sit
// beside each other with nothing but the year telling them apart.
//
// Only the end year, unless the week crosses into a new one, in which case both
// are shown. Repeating the same year twice on a row that does not need it is
// noise, and this is a column that is read at a glance.
export function weekRange(weekStart) {
    const start = new Date(weekStart + 'T00:00:00')
    const end = new Date(weekStart + 'T00:00:00')
    end.setDate(end.getDate() + 6)

    const from = shortDate(weekStart)
    const to = shortDate(toISODate(end))

    if (start.getFullYear() !== end.getFullYear()) {
        return `${from} ${start.getFullYear()} to ${to} ${end.getFullYear()}`
    }
    return `${from} to ${to} ${end.getFullYear()}`
}

// A timestamp as a date, for example 23/08/2026.
//
// fullDate above takes a plain YYYY-MM-DD and adds T00:00:00 so it is read as
// local rather than UTC. A timestamp out of the database already carries a time
// and a zone, so it needs its own door rather than being fed through that one.
//
// Built by hand for the same reason fullDate is: toLocaleDateString follows
// whatever locale the browser is set to, so the same screen reads 23/08/2026 on
// one machine and 8/23/2026 on another. Ten places were calling it directly
// with 'en-IE' passed in by hand, which works until somebody changes the format
// in one of them and not the other nine.
export function stampDate(stamp) {
    if (!stamp) return ''
    const d = new Date(stamp)
    if (isNaN(d)) return ''
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `${day}/${month}/${d.getFullYear()}`
}

// The same with the time on it, for example 23/08/2026, 14:05.
export function stampDateTime(stamp) {
    if (!stamp) return ''
    const d = new Date(stamp)
    if (isNaN(d)) return ''
    return `${stampDate(stamp)}, ${clockTime(stamp)}`
}

// Just the time of a timestamp, for example 14:05.
//
// The half of stampDateTime after the comma, so a "Saved at" line and a dated
// row read the time the same way. Built by hand for the same reason the date
// is: toLocaleTimeString follows the browser, and some say 2:05 pm.
export function clockTime(stamp) {
    if (!stamp) return ''
    const d = new Date(stamp)
    if (isNaN(d)) return ''
    const hours = String(d.getHours()).padStart(2, '0')
    const minutes = String(d.getMinutes()).padStart(2, '0')
    return `${hours}:${minutes}`
}

// The day a timestamp falls on here, as YYYY-MM-DD, so it can be compared with
// a plain date or handed to dayLabel.
//
// The local day, not the UTC one. Something done just after midnight in
// summer is on the database as the previous evening in UTC, and slicing the
// first ten characters off it files it under the day before.
export function stampDay(stamp) {
    if (!stamp) return ''
    const d = new Date(stamp)
    if (isNaN(d)) return ''
    return toISODate(d)
}

// The days of the week written out, Sunday first like DAY_NAMES in events.js
// and like every week in the Hub.
//
// Not called WEEKDAYS, because availability.js already has a WEEKDAYS that is a
// list of objects, and the same name meaning two things is how a wrong import
// goes unnoticed.
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Whole days from one YYYY-MM-DD to another. Negative when to is before from.
//
// Both are read as midnight UTC, so the clocks changing in between cannot turn
// fourteen days into thirteen and a half. Null when either is missing, so a
// caller decides what no date means rather than being handed a zero that looks
// like the same day.
export function daysBetween(from, to) {
    if (!from || !to) return null
    const [a, b] = [from, to].map(d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)))
    return Math.round((b - a) / 86400000)
}

// The month a timestamp falls in, written out. For example September 2026.
export function monthYearOf(stamp) {
    if (!stamp) return ''
    const d = new Date(stamp)
    if (isNaN(d)) return ''
    return d.toLocaleDateString('en-IE', { month: 'long', year: 'numeric' })
}
