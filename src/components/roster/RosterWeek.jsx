import { useState } from 'react'
import { cardEdge, tableHeadRow, changedHours } from '@/lib/controlStyles'
import ChangedHoursMark from '@/components/roster/ChangedHoursMark'
import { NO_COLOUR } from '@/lib/team'
import { fullDate, shortDate, weekStartOf, DAY_NAMES } from '@/lib/dates'
import { dayState, windowsFor, windowsLabel, availabilityOn } from '@/lib/availability'
import { AlertBadge, AlertStrip } from '@/components/roster/RosterAlerts'
import { rowTint } from '@/lib/workRules'
import { wholeDayOn, partDayOn, kindOf, holidayHoursFor } from '@/lib/absences'
import HolidayBox from '@/components/roster/HolidayBox'
import { askedOff, partWords } from '@/lib/timeOff'
import { AWAY } from '@/lib/rosterShare'
import { extrasFor, whatIsOn, extraKey } from '@/lib/dayExtras'
import { rowsOn, ownRows, sharedRows, placeName } from '@/lib/nearby'
import NearbyChip from '@/components/nearby/NearbyChip'
import {
    bandsForWeek, kindChip, kindLabel, kindTag, showsOnRoster, onDate, timeLabel, labelsOf,
} from '@/lib/diary'
import {
    weekRows, dayTotals, endLabel, shortTime, dayBreakLabels, fmtHours, hoursForDate, tint,
    shiftEdges, hoursChange, shiftTouchesChange,
} from '@/lib/roster'
import {
    bankHolidayFor, BANK_HOLIDAY_ON_DARK, BANK_HOLIDAY_WASH, BANK_HOLIDAY_LABEL,
} from '@/lib/bankHolidays'

// The whole week at once, laid out the way the one that goes out to the staff
// has always been laid out.
//
// This is the view the day timeline exists to fill in. Nobody rosters from here,
// they read from here, so it is a table and not a grid: the question it answers
// is "when am I in this week" rather than "how many people are on at seven".
//
// A shift that runs past closing prints as Closing and never as a time. Somebody
// reading 21:30 off this will leave at 21:30 with the floor unswept, and then
// argue about it, and they will be right to because it is what it said.
//
// staff is the same table with three things taken out of it, and it is the same
// table on purpose rather than a thinner copy. A second week view would drift
// from this one the first time either was changed, and then two people would be
// looking at the same week and seeing different things.
//
// What goes, and why:
//
//   the reason for a day off   it reads Not available, exactly as the picture
//                              that goes to the WhatsApp group does. Off sick
//                              and unpaid leave are nobody else's business.
//   the rule warnings          they are about a manager's job, and half of them
//                              name somebody's visa or their date of birth.
//   the ways in                no plus on an empty cell and no add button, since
//                              nobody below a manager types anything here.
//
// The hours stay. Everybody sees everybody's, which is a decision rather than an
// oversight: the picture already goes out to the whole group.
//
// Holiday hours are the one exception: what a week pays is the managers' to type
// and to read, so the staff week has no column for it at all.
export default function RosterWeek({
    dates, employees, shifts, positions, dayNotes, nearby, nearbyPlaces, diary, openingHours, standingNote, today,
    alerts, absences, onOpenShift, onNewShift, onOpenDay, onOpenDiary, onOpenWeekExtras, onOpenTimeOff,
    shiftMark, staff = false, holidayRows, onSaveHoliday,
}) {
    // Whose warnings are open. None to begin with (his, 17 October): the row is
    // tinted instead, and the mark beside the name opens what it is about.
    //
    // Several at once rather than one at a time: reading two people's warnings
    // meant opening one and losing the other.
    const [openAlerts, setOpenAlerts] = useState(() => new Set())

    const alertsOpen = id => openAlerts.has(id)
    const toggleAlerts = id => setOpenAlerts(was => {
        const next = new Set(was)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
    })

    const employeesById = Object.fromEntries(employees.map(e => [e.id, e]))
    const rows = weekRows(employees, shifts, dates)
    const perDay = dayTotals(shifts, dates, employeesById)
    const noteFor = d => (dayNotes || []).find(n => n.note_date === d) || null
    const positionOf = id => (positions || []).find(p => p.id === id)

    // What reaches the roster at all. Private never does, because the form
    // promises nobody else sees it and this is where the staff read the week.
    // Cancelled never does either: the entry is worth keeping, it just does not
    // need anybody on any more.
    const onNow = (diary || []).filter(showsOnRoster)

    // Anything running more than a day is a band across the days it covers,
    // once, rather than the same chip printed on each of them. Five chips read
    // as five things and a discount week is one thing.
    const bands = bandsForWeek(onNow, dates)
    const banded = new Set(bands.map(b => b.entry.id))

    // Everything else joins the deliveries on the day it is on.
    const diaryOn = d => onDate(onNow, d).filter(e => !banded.has(e.id))

    // What is on next door, on the day it is on. A run of days lands on every
    // day it covers, the same as a diary entry, because a market over three
    // weekends is one row and drawing it on the first day only is a lie.
    //
    // Split first: a place with a row of its own is drawn above rather than in
    // amongst the deliveries. For a manager that is one place and for staff it
    // is the row they scan for.
    //
    // **Always drawn, empty or not.** A week with no concert at the Arena has
    // to say there is no concert at the Arena, because a missing row and a
    // quiet week look the same and only one of them has been checked.
    const headlines = ownRows(nearby, nearbyPlaces)
    const shared = sharedRows(nearby)
    const nearOn = d => rowsOn(shared, d)

    // The row exists for a manager whether or not it has anything in it,
    // because it is also the way in: a row that only appears once something is
    // in it is a row you cannot use to put the first thing in. Staff cannot
    // type anything, so for them an empty one is a line taking up space on a
    // week they are trying to read.
    const showExtras = !staff
        || (dayNotes || []).some(n => extrasFor(n).length > 0)
        || dates.some(d => diaryOn(d).length > 0 || nearOn(d).length > 0)

    // Down the middle, not up at the top.
    //
    // A row is as tall as its tallest cell, so a day with two shifts in it or a
    // long event name made every other cell on that row sit high with a gap
    // under it. The week reads as rows and the rows were not lining up.
    // The Holiday column is a manager's, and always there for one, since it is
    // where the week's hours are typed. No rows is hours that have not been
    // read, which is not the same as a week with none.
    const holidayColumn = !staff
    const weekStart = weekStartOf(dates[0])
    const holidayFor = employee => (holidayRows ? holidayHoursFor(holidayRows, employee.id, weekStart) : undefined)
    const onHoliday = employee => dates.some(d => wholeDayOn(absences, employee.id, d)?.kind === 'holiday')

    // The blank cells at the end of every row that is not about a person, so
    // all of them agree about how many columns there are.
    const tail = (
        <>
            {holidayColumn && <td className="border-l border-border" />}
            <td className="border-l border-border" />
        </>
    )

    // What a day somebody is away looks like. A manager gets the kind and its
    // colour; staff get the one word and the grey the shared picture uses.
    const awayLook = off => {
        if (!off) return null
        if (staff) return { label: AWAY.label, colour: AWAY.ink, fill: AWAY.fill }
        const kind = kindOf(off.kind)
        if (!kind) return null
        return { label: kind.label, colour: kind.colour, fill: tint(kind.colour, 0.22) }
    }

    const cell = 'px-2 py-1.5 border-r border-border last:border-r-0 align-middle'
    // The whole column, not just the heading. A bank holiday is a different day
    // to roster and the eye should find it by running down the week rather than
    // by reading the top of it. Inline, because most of these rows carry a
    // background of their own and a class would lose to it.
    const wash = d => (bankHolidayFor(d, noteFor(d)) ? { backgroundColor: BANK_HOLIDAY_WASH } : undefined)
    // The same hatch the day timeline uses for the hours somebody cannot work.
    // Here it can only say the whole day, since this view has no hours in it.
    const awayHatch =
        'repeating-linear-gradient(45deg, rgba(100,116,139,0.16) 0, rgba(100,116,139,0.16) 3px, transparent 3px, transparent 7px)'
    const headCell = 'px-2 py-2 text-center text-xs border-r border-white/20 last:border-r-0'

    return (
        <div className={`${cardEdge} bg-white overflow-x-auto`}>
            {/* table-fixed, with a colgroup, so the seven days are the same
                width whatever is in them. Without it a long event name or a
                corporate order stretches its own column and squeezes the other
                six, and the week stops being readable as a week. Anything too
                long for its column wraps inside it now rather than pushing it
                wider.

                68rem, up from 64. A day column has to hold "08:30 - Closing",
                which is the widest ordinary thing in the week, and at 64 it did
                not. The staff column gave up the difference: the longest name
                in either restaurant still fits in 36.

                The Holiday column comes out of the same 68rem, which is what a
                1440 laptop has room for: any wider and the week's own total
                was cut off at the edge. On anything narrower the table scrolls
                as it is, so there the days keep their width instead.

                The names stay put while the days scroll only from md up. On a
                phone they took a third of the screen and left room for about
                two days (his, 17 October), so there the whole table scrolls. */}
            <table className={`w-full text-sm table-fixed min-w-[68rem] ${holidayColumn ? 'max-xl:min-w-[71rem]' : ''}`}>
                <colgroup>
                    <col className="w-36" />
                    {dates.map(d => <col key={d} />)}
                    {holidayColumn && <col className="w-18" />}
                    <col className={holidayColumn ? 'w-18' : 'w-20'} />
                </colgroup>
                <thead>
                    <tr className={tableHeadRow}>
                        <th className="px-3 py-2 text-left text-xs w-36 md:sticky md:left-0 z-10 bg-sidebar">
                            Staff
                        </th>
                        {dates.map((d, i) => {
                            // The ten Irish public holidays are worked out, not
                            // typed, so the week says which one it is without
                            // anybody having ticked anything. The tick is still
                            // honoured: it is how a manager says this
                            // restaurant is treating a day as one, and that is
                            // what picks the bank holiday opening hours.
                            const holiday = bankHolidayFor(d, noteFor(d))
                            return (
                                <th key={d} className={headCell}>
                                    <span className="block">{DAY_NAMES[i]}</span>
                                    <span className="block font-normal opacity-75">{fullDate(d)}</span>
                                    {holiday && (
                                        <span
                                            className="block font-bold text-[0.625rem]"
                                            style={{ color: BANK_HOLIDAY_ON_DARK }}
                                        >
                                            {BANK_HOLIDAY_LABEL}
                                        </span>
                                    )}
                                </th>
                            )
                        })}
                        {holidayColumn && (
                            <th className="px-2 py-2 text-center text-xs border-r border-white/20">
                                Holiday
                            </th>
                        )}
                        <th className="px-2 py-2 text-center text-xs">Hours</th>
                    </tr>
                </thead>

                <tbody>
                    {/* The rows about the day rather than about a person. They
                        sit at the top because they are what the rest of the week
                        is arranged around, and they carry their own colour
                        so they read as being about the day rather than about a
                        person. Slate for the store's own hours, warm for what is
                        on at the Arena, red for anything the manager wants read.
                        Only the people rows are on white. */}
                    <tr className="bg-accent-light border-b border-slate-200">
                        <td className="px-3 py-1.5 text-sm font-semibold text-gray-900 border-r border-slate-200 md:sticky md:left-0 z-10 bg-accent-light">
                            Open
                        </td>
                        {dates.map(d => {
                            const note = noteFor(d)
                            const hours = hoursForDate(openingHours, note, d)
                            const holiday = bankHolidayFor(d, note)
                            const change = hoursChange(openingHours, note, d)
                            const changed = Boolean(change.opening || change.closing)
                            // Shut by a note, or a weekday marked closed every
                            // week that nothing has opened for.
                            const shut = note?.is_closed || (change.usuallyClosed && !hours)
                            // One line, in the day's own hours, with the end
                            // that moved in bold and the other left plain. The
                            // violet wins over the bank holiday gold on this
                            // cell only, since this is the cell that says the
                            // hours are different. The rest of the column
                            // keeps its gold.
                            return (
                                <td
                                    key={d}
                                    className={`${cell} text-center text-sm font-semibold border-slate-200 ${
                                        shut
                                            ? 'bg-red-100 text-red-800'
                                            : changed ? changedHours.cell : 'text-gray-900'
                                    }`}
                                    style={holiday && !shut && !changed
                                        ? { backgroundColor: BANK_HOLIDAY_WASH }
                                        : undefined}
                                >
                                    {shut
                                        ? 'Closed'
                                        : changed && hours
                                            ? (
                                                // Allowed to wrap. The table sits at its
                                                // narrowest on a laptop beside the sidebar,
                                                // where a day has about 107 pixels, and a
                                                // diamond plus "12:30 to 22:30" in bold kept
                                                // on one line ran into the next day.
                                                <span className="inline-flex flex-wrap items-center justify-center gap-x-1">
                                                    <ChangedHoursMark decorative />
                                                    <span>
                                                        <span className={change.opening ? 'font-extrabold' : 'font-normal'}>
                                                            {hours.open}
                                                        </span>
                                                        {' to '}
                                                        <span className={change.closing ? 'font-extrabold' : 'font-normal'}>
                                                            {hours.close}
                                                        </span>
                                                    </span>
                                                    <span className="sr-only">Different hours this day</span>
                                                </span>
                                            )
                                            : hours
                                                ? `${hours.open} to ${hours.close}`
                                                : '—'}
                                </td>
                            )
                        })}
                        {tail}
                    </tr>

                    {/* What is on, as a band across the days it runs.
                        One row each so the columns line up with the days
                        underneath them: a grid inside one wide cell only lines
                        up while every column happens to be the same width, and
                        the first bank holiday would have broken it. */}
                    {bands.map(({ entry, start, span, runsIn, runsOn }, i) => (
                        <tr key={entry.id} className="border-b border-border bg-white">
                            <td className="px-3 py-1 text-xs font-semibold text-slate-700 border-r border-border md:sticky md:left-0 z-10 bg-white">
                                {/* Not "What is on", which said nothing and
                                    sat two rows above "Also on" saying almost
                                    the same thing. These are the entries that
                                    run across more than one day: a promotion
                                    over a week, a two day catering job. */}
                                {i === 0 ? 'Ongoing' : ''}
                            </td>
                            {start > 0 && <td className={cell} colSpan={start} />}
                            <td className={`${cell} p-1`} colSpan={span}>
                                {/* A label where nothing is listening. The
                                    shared week has no handler, and a bar that
                                    looks pressable and does nothing is worse
                                    than a plain one. */}
                                <button
                                    type="button"
                                    disabled={!onOpenDiary}
                                    onClick={() => onOpenDiary?.(entry)}
                                    className={`block w-full text-left truncate rounded-md border-l-[3px] px-2 py-0.5 text-[0.6875rem] font-bold ${kindChip(entry.kind)} ${onOpenDiary ? '' : 'cursor-default'}`}
                                >
                                    {runsIn && '‹ '}
                                    <span className="uppercase tracking-wide">{kindLabel(entry.kind)}</span>
                                    {` (${entry.title})`}
                                    {/* The band runs across days and has the
                                        room for them. The chip on a single day
                                        does not, and there the name is the part
                                        that has to survive. */}
                                    {labelsOf(entry).map(label => (
                                        <span key={label} className="ml-1.5 font-normal opacity-75">
                                            [{label}]
                                        </span>
                                    ))}
                                    {runsOn && ' ›'}
                                </button>
                            </td>
                            {start + span < dates.length && (
                                <td className={cell} colSpan={dates.length - start - span} />
                            )}
                            {tail}
                        </tr>
                    ))}

                    {/* The one place that is on its own scale gets a row
                        with its name on it. See ownRows: a concert two
                        minutes away is not the same kind of fact as a
                        sandwich delivery, and sitting fourth in a cell
                        under one is the wrong way round. */}
                    {headlines.map(group => {
                        const look = kindTag(group.kind)
                        return (
                            <tr key={group.place.id} className="border-b border-border bg-white">
                                <td className={`px-3 py-1.5 text-xs font-semibold border-r border-border md:sticky md:left-0 z-10 ${look}`}>
                                    {placeName(group.place, { short: true })}
                                </td>
                                {dates.map(d => {
                                    const on = rowsOn(group.rows, d)
                                    return (
                                        <td key={d} className={`${cell} text-center p-0`} style={wash(d)}>
                                            {on.length === 0 ? (
                                                <span className="block py-1.5 text-muted text-xs">—</span>
                                            ) : (
                                                <span className="flex flex-col gap-1 px-2 py-1.5">
                                                    {on.map(row => (
                                                        <NearbyChip key={row.event.id} row={row} short bare />
                                                    ))}
                                                </span>
                                            )}
                                        </td>
                                    )
                                })}
                                {tail}
                            </tr>
                        )
                    })}

                    {/* Everything else next door is in this row rather
                        than one of its own. It used to have one, in the app's
                        orange, which put it in the same colour as catering and
                        left the week reading as two lists of the same thing.
                        In the order the day happens, because this row is about
                        the day and not about which table a thing came out of. */}
                    {showExtras && <tr className="bg-slate-50 border-b border-border">
                            <td className="px-3 py-1.5 text-xs font-semibold text-slate-700 border-r border-border align-middle md:sticky md:left-0 z-10 bg-slate-50">
                                {/* The label is the way into the whole week at
                                    once, because a delivery schedule arrives as
                                    a week and putting it in a day at a time
                                    means opening seven days to type three
                                    times. The + on a single day is still there
                                    for when that is all you want. */}
                                {staff ? 'Also on' : (
                                    <button
                                        type="button"
                                        onClick={() => onOpenWeekExtras?.()}
                                        className="text-left hover:text-accent-ink transition-colors"
                                        title="Put in a whole week at once"
                                    >
                                        Also on <span aria-hidden="true">&#9662;</span>
                                    </button>
                                )}
                            </td>
                            {dates.map(d => {
                                // One list, in the order the day happens. Both
                                // are the same chip with a different edge: two
                                // kinds of thing on one day, and this row is
                                // about the day rather than about which table
                                // they came out of.
                                //
                                // It used to draw the diary first and then the
                                // deliveries, which put a catering job at 13:00
                                // above a Lunch Team drop at 11:30. See
                                // whatIsOn. The day view never had this,
                                // because the lane packer sorted for it.
                                //
                                // Not a button, though it looks like one it
                                // could be. For a manager this whole cell is
                                // already a button that opens the day, and a
                                // button inside a button is not a thing. The
                                // band above is pressable because it has a cell
                                // to itself; these are read here and changed on
                                // the calendar.
                                const onToday = whatIsOn(diaryOn(d), noteFor(d), nearOn(d))
                                const inside = onToday.length === 0 ? (
                                    <span className="text-muted text-xs">{staff ? '' : '+'}</span>
                                ) : onToday.map(({ entry, extra, near }, i) => (entry ? (
                                    <span
                                        key={entry.id}
                                        className={`block rounded-md border-l-[3px] px-1.5 py-0.5 text-[0.6875rem] leading-tight break-words text-left ${kindChip(entry.kind)}`}
                                    >
                                        {entry.starts_at && (
                                            <>
                                                <span className="font-bold tabular-nums">
                                                    {timeLabel(entry).split(' to ')[0]}
                                                </span>{' '}
                                            </>
                                        )}
                                        {/* The kind first, because on a row
                                            that also holds Feedr and Clockmeal,
                                            what you need at a glance is what
                                            sort of thing it is. The name alone
                                            does not say whether somebody has to
                                            cook for it. */}
                                        <span className="font-bold uppercase tracking-wide">
                                            {kindLabel(entry.kind)}
                                        </span>
                                        {` (${entry.title})`}
                                    </span>
                                ) : near ? (
                                    // Same chip, different edge. A concert next
                                    // door and a catering job are two kinds of
                                    // thing on one day, and a row that reads
                                    // down the day cannot care which table
                                    // either came out of.
                                    //
                                    // The short name of the place, because this
                                    // cell is about fifty pixels wide and
                                    // "Convention Centre Dublin" would cost a
                                    // line of height on every chip.
                                    <div key={near.event.id} className="last:mb-0">
                                        <NearbyChip row={near} short />
                                    </div>
                                ) : (
                                    // One chip each, because two of them as
                                    // plain lines read as one paragraph, and
                                    // the time picked out from the name because
                                    // the time is the half you scan for. A
                                    // delivery at eleven and a delivery at
                                    // three are different problems, which is
                                    // the whole reason these carry a time.
                                    // Inline rather than flex on purpose. As a
                                    // flex item the name is one lump and drops
                                    // to a line of its own the moment it does
                                    // not fit, so "18:00 Extraction cleaning"
                                    // left the time sitting alone on a line.
                                    // Ordinary text flow wraps it mid phrase,
                                    // beside the time, the way a sentence does.
                                    <span
                                        key={extraKey(extra, i)}
                                        className="block rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-[0.6875rem] leading-tight break-words"
                                    >
                                        {extra.time && (
                                            <>
                                                <span className="font-bold text-slate-800 tabular-nums">
                                                    {extra.time}
                                                </span>{' '}
                                            </>
                                        )}
                                        <span className="text-slate-600">{extra.name}</span>
                                    </span>
                                )))
                                return (
                                    <td key={d} className={`${cell} text-center p-0`} style={wash(d)}>
                                        {/* The same way in as an empty cell on
                                            somebody's row: press it and the
                                            day opens, which is where all of
                                            this is typed anyway. */}
                                        {staff ? (
                                            <span className="flex flex-col gap-1 px-2 py-1.5">{inside}</span>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => onOpenDay?.(d)}
                                                aria-label={`Add something to ${fullDate(d)}`}
                                                className="w-full h-full px-2 py-1.5 hover:bg-slate-100 rounded transition-colors flex flex-col gap-1"
                                            >
                                                {inside}
                                            </button>
                                        )}
                                    </td>
                                )
                            })}
                            {tail}
                        </tr>}

                    {/* Two rows per person: the shifts, and the breaks under
                        them. The breaks are printed and never taken off the
                        hours, which is what the spreadsheet this replaces does
                        and what the hours column here agrees with. */}
                    {rows.map(row => {
                        const colour = positionOf(row.employee.position_id)?.colour || NO_COLOUR
                        const mineAlerts = alerts?.[row.employee.id] || []
                        // Same as the day view: there for as long as it is
                        // true, and gone the moment it is not.
                        const hasAlerts = mineAlerts.length > 0
                        // The whole of the person, both rows and every cell in
                        // them, while anything is wrong with them (his, 17
                        // October). A day they are off keeps its own colour,
                        // since that is the reason the cell is there.
                        const tone = rowTint(mineAlerts)
                        return [
                            // Two weights, because a person is one row made of
                            // two. A hairline between somebody's times and
                            // their breaks says they belong together; the
                            // heavier line under the breaks is where one person
                            // ends and the next begins. They were the same line
                            // before, so the week read as fourteen rows rather
                            // than seven.
                            <tr key={row.employee.id} className={`border-b border-gray-100 ${tone}`}>
                                <td className={`px-3 py-1.5 border-r border-border align-middle md:sticky md:left-0 z-10 ${tone || 'bg-white'}`}>
                                    <span className="flex items-center gap-2">
                                        <span
                                            className="w-1 h-6 rounded-full flex-shrink-0"
                                            style={{ backgroundColor: colour }}
                                        />
                                        <span className="min-w-0">
                                            <span className="block font-medium text-gray-900 truncate">
                                                {row.employee.full_name}
                                            </span>
                                            <span className="block text-[0.625rem] text-muted truncate">
                                                {positionOf(row.employee.position_id)?.name || ''}
                                            </span>
                                        </span>
                                        <AlertBadge
                                            findings={mineAlerts}
                                            open={alertsOpen(row.employee.id)}
                                            onToggle={() => toggleAlerts(row.employee.id)}
                                        />
                                    </span>
                                </td>
                                {row.days.map(day => {
                                    const note = noteFor(day.date)
                                    const hours = hoursForDate(openingHours, note, day.date)
                                    const change = hoursChange(openingHours, note, day.date)
                                    // Only the whole day is worth marking here.
                                    // This view has no hours in it, so a day
                                    // somebody can work part of reads the same
                                    // as any other and the day timeline is
                                    // where that gets drawn.
                                    const away = dayState(availabilityOn(row.employee, day.date), day.date)
                                    // Time off beats everything else the cell
                                    // could be saying. Somebody on holiday is
                                    // away whatever their usual Tuesday is.
                                    const off = wholeDayOn(absences, row.employee.id, day.date)
                                    const offKind = awayLook(off)
                                    // Somebody who can work until three is in
                                    // that morning. Greying the day out would
                                    // turn a dentist appointment into a day off.
                                    const part = !off && partDayOn(absences, row.employee.id, day.date)
                                    // Asked for, not agreed. Her shifts stay
                                    // exactly where they are, because until
                                    // somebody says yes she is still working
                                    // them. A dashed edge rather than the
                                    // greying out an approved day gets, so the
                                    // week says the difference without a word.
                                    const asked = !off && !staff
                                        && askedOff(absences, row.employee.id, day.date)
                                    return (
                                        <td
                                            key={day.date}
                                            title={asked
                                                ? `${row.employee.full_name} has requested this day off (waiting for approval)`
                                                : part
                                                ? `${row.employee.full_name} ${partWords(part)} this day`
                                                : offKind
                                                ? `${row.employee.full_name} is ${staff ? 'not available' : kindOf(off.kind).phrase}`
                                                : away === 'none'
                                                    ? `${row.employee.full_name} is not available this day`
                                                    : away === 'windows'
                                                        ? `${row.employee.full_name} can work ${windowsLabel(windowsFor(availabilityOn(row.employee, day.date), day.date))}`
                                                        : undefined}
                                            style={{
                                                // The bank holiday wash sits
                                                // under everything about the
                                                // person: a day they are off
                                                // still shows the reason in its
                                                // own colour on top of it.
                                                ...(tone ? {} : wash(day.date)),
                                                ...(offKind
                                                    ? { backgroundColor: offKind.fill }
                                                    : away === 'none' ? { backgroundImage: awayHatch } : {}),
                                                ...(asked
                                                    ? { outline: '2px dashed #d97706', outlineOffset: '-3px' }
                                                    : {}),
                                            }}
                                            className={`${cell} group/cell text-center ${
                                                note?.is_closed || (change.usuallyClosed && !hours) ? 'bg-red-50' : day.date === today ? 'bg-accent-light/40' : ''
                                            }`}
                                        >
                                            {/* The hours they can work, above
                                                whatever they are rostered for.
                                                Short, because the cell is
                                                narrow and "can work" is said by
                                                the hours themselves. */}
                                            {/* Both labels open the time off
                                                they come from, to change or
                                                remove (his, 17 October). Before,
                                                that meant the Time off button
                                                and finding the person. */}
                                            {part && (onOpenTimeOff && !staff ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenTimeOff(part)}
                                                    className="block w-full text-[0.5625rem] font-semibold text-amber-700 leading-tight hover:underline"
                                                >
                                                    {partWords(part).replace('can work ', '')}
                                                </button>
                                            ) : (
                                                <span className="block text-[0.5625rem] font-semibold text-amber-700 leading-tight">
                                                    {partWords(part).replace('can work ', '')}
                                                </span>
                                            ))}
                                            {day.shifts.length === 0 ? (
                                                offKind ? (
                                                    // The label rather than a
                                                    // plus. There is no sense
                                                    // offering to add a shift
                                                    // on a day somebody is not
                                                    // here, and the label is
                                                    // what the week is being
                                                    // read for.
                                                    onOpenTimeOff && !staff ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onOpenTimeOff(off)}
                                                            className="block w-full text-[0.625rem] font-semibold uppercase tracking-wider py-0.5 rounded hover:underline"
                                                            style={{ color: offKind.colour }}
                                                        >
                                                            {offKind.label}
                                                        </button>
                                                    ) : (
                                                        <span
                                                            className="block text-[0.625rem] font-semibold uppercase tracking-wider py-0.5"
                                                            style={{ color: offKind.colour }}
                                                        >
                                                            {offKind.label}
                                                        </span>
                                                    )
                                                ) : staff ? (
                                                    // Nothing to press, rather
                                                    // than a plus that leads
                                                    // nowhere. An empty cell on
                                                    // the staff week means
                                                    // somebody is not in, which
                                                    // is what an empty cell
                                                    // should look like.
                                                    <span className="block py-0.5 text-muted text-xs">—</span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => onNewShift?.(row.employee.id, day.date)}
                                                        className="w-full text-muted hover:text-accent-ink hover:bg-accent-light/50 rounded py-0.5 transition-colors"
                                                        aria-label={`Add a shift for ${row.employee.full_name}`}
                                                    >
                                                        +
                                                    </button>
                                                )
                                            ) : day.shifts.map(s => {
                                                // The opening or the closing
                                                // time is picked out rather than
                                                // the whole shift, the same as
                                                // the spreadsheet does it and
                                                // the same as the picture and
                                                // the PDF now do.
                                                const edges = shiftEdges(s, hours)
                                                // On a day with different hours
                                                // the end that sits on the
                                                // changed time is violet with
                                                // the diamond, in place of the
                                                // amber, so a manager checking
                                                // the day sees which shifts
                                                // the change reaches.
                                                const touched = shiftTouchesChange(s, change)
                                                const mark = 'bg-amber-200 rounded px-0.5'
                                                const endMark = (touch, edge) => (touch
                                                    ? changedHours.mark
                                                    : edge ? mark : '')
                                                const face = (
                                                    <>
                                                        <span className={endMark(touched.opening, edges.opening)}>
                                                            {touched.opening && <ChangedHoursMark className="mr-0.5" />}
                                                            {shortTime(s.starts_at)}
                                                        </span>
                                                        {' - '}
                                                        <span className={endMark(touched.closing, edges.closing)}>
                                                            {touched.closing && <ChangedHoursMark className="mr-0.5" />}
                                                            {endLabel(s, hours)}
                                                        </span>
                                                        {shiftMark?.(s)}
                                                    </>
                                                )
                                                // No whitespace-nowrap on this. It had one, and a chip
                                                // that cannot wrap does not shrink, it hangs over
                                                // the edge of its own column and sits on top of the
                                                // next day. "08:30 - Closing" is the one that does
                                                // it, and on a laptop at 125% it did it constantly.
                                                // Wrapping to two lines is the thing the rest of
                                                // this table already does.
                                                const look = 'block w-full mb-0.5 last:mb-0 rounded border px-1 py-0.5 font-medium text-gray-900 leading-tight text-center transition'
                                                const paint = { backgroundColor: tint(colour), borderColor: colour }
                                                // A shift nobody can do anything
                                                // with is not a button. On the
                                                // staff week that is every one
                                                // of them until there is
                                                // something to ask about it.
                                                return onOpenShift ? (
                                                    <button
                                                        key={s.id}
                                                        type="button"
                                                        onClick={() => onOpenShift(s)}
                                                        style={paint}
                                                        className={`${look} hover:brightness-95`}
                                                    >
                                                        {face}
                                                    </button>
                                                ) : (
                                                    <span key={s.id} style={paint} className={look}>
                                                        {face}
                                                    </span>
                                                )
                                            })}

                                            {/* Another one on a day that
                                                already has one.
                                                A split day is ordinary here:
                                                nine to one, then back at half
                                                five after a class. The plus
                                                only appeared on an empty cell,
                                                so the second shift could be
                                                added from the day view and
                                                nowhere else, which is a long
                                                way to go for something the week
                                                is perfectly able to say.
                                                Quiet until the cell is hovered,
                                                because a week of plus signs
                                                between the shifts is noise on
                                                the screen people read most. */}
                                            {!staff && day.shifts.length > 0 && !offKind && (
                                                <button
                                                    type="button"
                                                    onClick={() => onNewShift?.(row.employee.id, day.date)}
                                                    className="block w-full text-muted/0 group-hover/cell:text-muted hover:!text-accent-ink hover:bg-accent-light/50 rounded text-[0.6875rem] leading-tight transition-colors focus:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
                                                    aria-label={`Add another shift for ${row.employee.full_name} on ${fullDate(day.date)}`}
                                                >
                                                    +
                                                </button>
                                            )}
                                        </td>
                                    )
                                })}
                                {/* Down both of their rows, so the box and
                                    the words under it have the room without
                                    making the week any taller. */}
                                {holidayColumn && (
                                    <td rowSpan={2} className="px-1 py-1 text-center align-middle border-l border-border">
                                        <HolidayBox
                                            key={`${row.employee.id}-${weekStart}`}
                                            label={`Holiday hours for ${row.employee.full_name}, week of ${shortDate(weekStart)}`}
                                            hours={holidayFor(row.employee)}
                                            owed={onHoliday(row.employee)}
                                            onSave={value => onSaveHoliday(row.employee.id, weekStart, value)}
                                        />
                                    </td>
                                )}
                                <td className="px-2 py-1.5 text-center align-middle font-semibold text-gray-900 border-l border-border whitespace-nowrap">
                                    {fmtHours(row.hours)}
                                </td>
                            </tr>,

                            <tr
                                key={`${row.employee.id}-breaks`}
                                // The alert strip belongs to the person above
                                // it, so when there is one the heavy line waits
                                // and closes under that instead.
                                className={`${hasAlerts ? 'border-b border-gray-100' : 'border-b-2 border-border'} ${tone}`}
                            >
                                <td className={`px-3 py-0 pl-6 text-[0.625rem] text-muted border-r border-border md:sticky md:left-0 z-10 leading-tight ${tone || 'bg-white'}`}>
                                    Breaks
                                </td>
                                {row.days.map(day => (
                                    <td
                                        key={day.date}
                                        style={tone ? undefined : wash(day.date)}
                                        className="px-2 py-0 border-r border-border last:border-r-0 align-middle text-center text-[0.625rem] text-red-600 leading-tight"
                                    >
                                        {dayBreakLabels(day.shifts).map((words, i) => (
                                            <span key={i} className="block">{words}</span>
                                        ))}
                                    </td>
                                ))}
                                {/* No holiday cell, the one above reaches down
                                    into this row. */}
                                <td className="border-l border-border" />
                            </tr>,

                            hasAlerts ? (
                                <tr key={`${row.employee.id}-alerts`} className="border-b-2 border-border">
                                    <td colSpan={dates.length + (holidayColumn ? 3 : 2)} className="p-0">
                                        <AlertStrip findings={mineAlerts} open={alertsOpen(row.employee.id)} />
                                    </td>
                                </tr>
                            ) : null,
                        ]
                    })}

                    {/* Anything the manager wants read, and what each day came
                        to. */}
                    <tr className="bg-red-50 border-b border-red-100">
                        <td className="px-3 py-1.5 text-xs font-semibold text-red-800 border-r border-red-100 md:sticky md:left-0 z-10 bg-red-50">
                            Notes
                        </td>
                        {dates.map(d => (
                            <td key={d} className="px-2 py-1.5 border-r border-red-100 last:border-r-0 text-center text-[0.6875rem] font-semibold text-red-700">
                                {noteFor(d)?.note || ''}
                            </td>
                        ))}
                        {tail}
                    </tr>

                    <tr className="bg-sidebar font-semibold text-white">
                        <td className="px-3 py-2 text-xs border-r border-white/20 md:sticky md:left-0 z-10 bg-sidebar">
                            Hours on the day
                        </td>
                        {perDay.map(d => (
                            <td key={d.date} className="px-2 py-2 border-r border-white/20 last:border-r-0 text-center">
                                {d.hours ? fmtHours(d.hours) : '—'}
                            </td>
                        ))}
                        {holidayColumn && <td className="border-l border-white/20" />}
                        {/* The week's own total, picked out from the seven days
                            beside it. It is the one number anybody is asked
                            about, and in the same green as the days it read as
                            an eighth one. */}
                        <td className="px-2 py-2 text-center border-l border-white/20 whitespace-nowrap bg-accent">
                            {fmtHours(perDay.reduce((t, d) => t + d.hours, 0))}
                        </td>
                    </tr>
                </tbody>
            </table>

            {((dayNotes || []).some(n => n.message) || standingNote) && (
                <div className="border-t border-border">
                    {(dayNotes || []).filter(n => n.message).map(n => (
                        <p key={n.id} className="px-4 py-2 text-sm text-gray-700">
                            <span className="font-semibold">{fullDate(n.note_date)}:</span> {n.message}
                        </p>
                    ))}
                    {/* Not a footnote. It is the thing that explains why a
                        closing shift has no finishing time and why the hours
                        beside it are what they are, and in grey at the foot it
                        was read once and never again. Tinted to match the
                        yellow it is explaining, so the mark and the reason for
                        it are visibly the same subject. */}
                    {standingNote && (
                        <p className="px-4 py-2.5 text-sm font-medium text-amber-900 bg-amber-50 border-t border-amber-200">
                            {standingNote}
                        </p>
                    )}
                </div>
            )}
        </div>
    )
}
