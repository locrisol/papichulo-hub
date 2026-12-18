import { useState, useRef, Fragment } from 'react'
import { cardEdge, changedHours, CHANGED_HOURS_EDGE } from '@/lib/controlStyles'
import ChangedHoursMark from '@/components/roster/ChangedHoursMark'
import { NO_COLOUR } from '@/lib/team'
import { kindColours } from '@/lib/diary'
import { chipWords } from '@/lib/nearby'
import { unavailableSpans, dayState, windowsFor, windowsLabel, availabilityOn } from '@/lib/availability'
import { AlertBadge, AlertStrip } from '@/components/roster/RosterAlerts'
import { rowTint } from '@/lib/workRules'
import { wholeDayOn, partDayOn, kindOf } from '@/lib/absences'
import { partWords, partDaySpans } from '@/lib/timeOff'
import { extrasFor, extraLabel, extraLanes, extraKey } from '@/lib/dayExtras'
import { onDate, showsOnRoster, kindLabel, kindChip, kindDot } from '@/lib/diary'
import {
    toMinutes, toTime, shiftMinutes, shiftHours, shiftEdges, endLabel, shortTime,
    breakLabel, fmtHours, timelineRange, staffPerSlot, tint, breakFor, hourLabelStep,
    shiftTouchesChange, changeWords, closeMinutes,
} from '@/lib/roster'
import { bankHolidayFor, BANK_HOLIDAY_INK, BANK_HOLIDAY_WASH } from '@/lib/bankHolidays'

// One day, drawn as a timeline.
//
// The interaction is the part worth explaining, because it is the thing that
// was designed wrong first time and corrected.
//
// Sorting devices by how wide the screen is puts a tablet with the laptops and
// hands it a drag gesture, which is the worst place for one: a big touch screen
// where the grid is also trying to scroll. Width decides how much fits. What
// decides how you make a shift is whether there is a precise pointer, and the
// two do not travel together.
//
// So there is no device mode and nothing is detected up front. Every pointer
// event says what made it, so the rule is applied per event:
//
//   drag with a mouse     the shift is made there and then, no dialog
//   press and release     the dialog opens, which is the touch way in
//   press a shift         the dialog opens on that shift
//
// Dragging deliberately does not stop to ask anything. The whole point of it is
// building a week quickly, and a dialog after every drag would make it slower
// than typing. The position comes from the person's record and the break comes
// from the rules, which is what they would have been anyway.
const SLOT = 30

// The hours somebody said they cannot work, drawn as a hatch rather than as
// another flat colour.
//
// The row already has flat shading on it for the hours the store is shut, and
// the whole day can be red for closed or blue for a bank holiday. A fourth flat
// tone would be a fourth thing to remember. A texture is not on that list at
// all: it reads as "not this person" next to shading that means "not the store",
// and it survives being printed or looked at by somebody who does not see the
// colours the same way.
const AWAY_HATCH =
    'repeating-linear-gradient(45deg, rgba(100,116,139,0.18) 0, rgba(100,116,139,0.18) 3px, transparent 3px, transparent 7px)'

export default function RosterDay({
    employees,
    weekHours,
    closedLastNight,
    shifts,
    positions,
    date,
    alerts,
    absences,
    dayHours,
    dayNote,
    change,
    nearby,
    diary,
    gridHours,
    breakRules,
    onOpenShift,
    onNewShift,
    onDragShift,
    onOpenTimeOff,
    onResizeShift,
    onOpenDiary,
}) {
    // Whose warnings are open, one at a time. Seven rows of amber under a grid
    // you came to read is a grid you cannot read, and a warning nobody can see
    // past is not being read either. Blocks are never in here: those stay on
    // screen, because a block is the reason the week will not publish.
    const [openAlerts, setOpenAlerts] = useState(null)
    const [drag, setDrag] = useState(null)
    const [resize, setResize] = useState(null)
    const resizeRef = useRef(null)
    // Set the moment a resize actually changes something, and read by the click
    // that follows it.
    //
    // A click is dispatched on the nearest common ancestor of where the pointer
    // went down and where it came up. The handle is inside the block, so
    // finishing a drag anywhere over that row fires a click on the block itself
    // and opens the dialog. Stopping the click on the handle does nothing about
    // it, because the click was never on the handle.
    const justResized = useRef(false)

    const { from, to } = timelineRange(dayHours, shifts, gridHours)
    const slots = Math.max(1, Math.round((to - from) / SLOT))
    const slotAt = index => from + index * SLOT
    const span = to - from
    const pct = minute => ((minute - from) / span) * 100

    const byEmployee = {}
    for (const s of shifts) {
        if (!byEmployee[s.employee_id]) byEmployee[s.employee_id] = []
        byEmployee[s.employee_id].push(s)
    }

    const positionOf = id => positions.find(p => p.id === id)

    // How many people are on through the day, and the busiest moment, which is
    // what the bars are drawn against. Against a fixed number instead, a quiet
    // day would draw as nothing at all.
    const counts = staffPerSlot(shifts, from, to, SLOT)
    const busiest = Math.max(1, ...counts)

    // Only worth explaining when somebody's availability is actually drawn on
    // the day. On a day where nobody has any recorded there is nothing hatched
    // and a note about hatching is one more line to read past.
    const anyAway = employees.some(e => unavailableSpans(availabilityOn(e, date), date, from, to).length > 0)

    // What else the day has on. Feedr at twelve and a delivery at three are the
    // reason the middle of the day needs another pair of hands, and neither of
    // them is in the ticketing API that fills What is on.
    //
    // The calendar's own entries share the strip now: a catering job, a meeting
    // or a maintenance visit is the same question as a delivery, which is what
    // else is happening today, and answering it in two places would mean
    // reading two.
    //
    // Split by whether it has a time. One can be put on the grid where it
    // happens and the other cannot, and pretending otherwise would mean drawing
    // an office delivery at midnight because that is where nothing sorts to.
    // What is on, from the calendar, drawn on the same strip as the corporate
    // orders. Two tables and one question: what else is happening today.
    //
    // Shaped into the same {name, time} the strip already packs into lanes, so
    // a catering job at noon and Feedr at noon cannot land on top of each
    // other. The lane packer keeps only the name and the time, so the kind is
    // looked back up by name to colour it.
    const commitments = onDate((diary || []).filter(showsOnRoster), date).map(e => ({
        name: `${kindLabel(e.kind)} (${e.title})`,
        time: e.starts_at ? String(e.starts_at).slice(0, 5) : '',
        entry: e,
    }))
    const byName = new Map(commitments.map(c => [c.name.toLowerCase(), c]))

    const extras = [...commitments, ...extrasFor(dayNote)]
    const extraRows = extraLanes(extras)
    const looseExtras = extras.filter(e => !e.time)

    // Shut by a note, or a weekday marked closed every week that nothing has
    // opened for. Both look and read the same on the day.
    const closed = dayNote?.is_closed || Boolean(change?.usuallyClosed && !dayHours)
    // The date decides this now, and the tick only adds to it. Somebody had to
    // remember to tick the October bank holiday for the day to know it was one,
    // and a day nobody ticked looked like an ordinary Monday.
    const bankHoliday = bankHolidayFor(date, dayNote)

    function beginDrag(employeeId, index, e) {
        // Only a mouse drags. A finger presses and releases, and that is a tap.
        if (e.pointerType !== 'mouse') return
        if (resizeRef.current) return
        setDrag({ employeeId, from: index, to: index })
    }

    function extendDrag(employeeId, index) {
        if (drag?.employeeId === employeeId) setDrag(d => ({ ...d, to: index }))
    }

    function endPress(employeeId, index) {
        // Letting go of a resize almost always happens over a slot rather than
        // over the shift, because the block has just moved out from under the
        // pointer. Without this the slot takes the release as a press of its
        // own and opens the dialog to add a new shift, which is what was
        // happening every time an end was dragged.
        //
        // The slot's own handler runs before the one on the window that ends the
        // resize, so this reads the ref set when the resize began rather than a
        // flag set when it finished.
        if (resizeRef.current) return

        const dragging = drag?.employeeId === employeeId && drag.from !== drag.to
        setDrag(null)

        if (dragging) {
            // Straight in. No dialog, because the point of dragging is speed.
            onDragShift({
                employeeId,
                startsAt: toTime(slotAt(Math.min(drag.from, drag.to))),
                endsAt: toTime(slotAt(Math.max(drag.from, drag.to) + 1)),
            })
            return
        }

        onNewShift({
            employeeId,
            startsAt: toTime(slotAt(index)),
            // A press makes a sensible length rather than half an hour, since
            // the dialog it opens is where the real times get set anyway.
            endsAt: toTime(Math.min(to, slotAt(index) + 8 * 60)),
        })
    }

    // Dragging an edge of a shift, rather than opening it to type a time.
    //
    // Mouse only, the same rule as dragging a new one. A finger has no edge to
    // grab that is not also the thing it would tap, and eight pixels of handle
    // on a touch screen is a way of making a shift impossible to open.
    //
    // The live value lives in a ref and the preview in state. Only the preview
    // needs a redraw, and reading the final value off state in the pointerup
    // would read whatever the last render happened to have rather than where
    // the pointer actually stopped.
    function beginResize(shift, edge, e) {
        if (e.pointerType !== 'mouse') return
        e.preventDefault()
        e.stopPropagation()

        const track = e.currentTarget.closest('[data-track]')
        if (!track) return
        const rect = track.getBoundingClientRect()

        const start = toMinutes(shift.starts_at)
        const state = {
            id: shift.id,
            shift,
            edge,
            rect,
            from: start,
            to: start + shiftMinutes(shift.starts_at, shift.ends_at),
        }
        resizeRef.current = state
        setResize(state)

        const onMove = move => {
            const live = resizeRef.current
            if (!live) return
            const ratio = (move.clientX - live.rect.left) / live.rect.width
            const raw = from + ratio * span
            const snapped = Math.round(raw / SLOT) * SLOT

            const next = live.edge === 'start'
                ? { ...live, from: Math.max(from, Math.min(snapped, live.to - SLOT)) }
                : { ...live, to: Math.min(to, Math.max(snapped, live.from + SLOT)) }

            resizeRef.current = next
            setResize(next)
        }

        const onUp = () => {
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)

            const live = resizeRef.current
            resizeRef.current = null
            setResize(null)
            if (!live) return

            const startsAt = toTime(live.from)
            const endsAt = toTime(live.to)
            const moved = startsAt !== shortTime(live.shift.starts_at)
                || endsAt !== shortTime(live.shift.ends_at)

            if (moved) {
                // Only when something changed. Pressing a handle and letting go
                // without moving is a click, and should still open the shift.
                justResized.current = true
                setTimeout(() => { justResized.current = false }, 0)
                onResizeShift?.(live.shift, startsAt, endsAt)
            }
        }

        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
    }

    const hourMarks = []
    for (let m = Math.ceil(from / 60) * 60; m <= to; m += 60) hourMarks.push(m)

    // Every hour gets a tick, and on a wide screen every hour gets its time.
    // Narrow, the grid is at its smallest width and eighteen hours ran together
    // as 06:0007:0008:00, so the ones in between are hidden until there is room
    // for them rather than dropped.
    const labelEvery = hourLabelStep(from, to)

    // The tone the whole day carries. Closed beats bank holiday: a bank holiday
    // you are shut for is just shut.
    //
    // Gold rather than the blue it used to be. Blue is somebody's booked
    // holiday, drawn on this same screen a few pixels away, and one screen
    // cannot have two meanings for one colour.
    // Whether the day opens or closes at a time other than the weekday's own,
    // and which ends. Never on a closed day, which is already red.
    const changedEnds = !closed && change && (change.opening || change.closing)
    const changedLine = end => (changedEnds && change[end]
        ? { backgroundColor: CHANGED_HOURS_EDGE }
        : undefined)
    const lineTone = end => (changedEnds && change[end] ? '' : 'bg-gray-500')
    const dayTone = closed ? 'bg-red-50' : ''
    const dayWash = !closed && bankHoliday ? BANK_HOLIDAY_WASH : undefined

    return (
        <div className={`${cardEdge} bg-white overflow-hidden`}>
            {(closed || bankHoliday) && (
                <div
                    className={`px-4 py-2 text-sm font-semibold border-b ${
                        closed ? 'bg-red-100 text-red-800 border-red-200' : 'border-transparent'
                    }`}
                    style={closed
                        ? undefined
                        : { backgroundColor: BANK_HOLIDAY_WASH, color: BANK_HOLIDAY_INK }}
                >
                    {/* What hours are actually in force, rather than where
                        they came from. The day takes the bank holiday hours on
                        its own now, so the old sentence about nobody having
                        marked it was saying the opposite of what happens. */}
                    {closed
                        ? `${bankHoliday ? `${bankHoliday.name}. ` : ''}The restaurant is closed this day. Anyone rostered here is coming in anyway.`
                        : `${bankHoliday.name}.${dayHours
                            ? ` The restaurant is open ${dayHours.open} to ${dayHours.close}.`
                            : ''}`}
                </div>
            )}

            {changedEnds && (
                <div className={`px-4 py-2 text-sm font-semibold border-b flex items-center gap-2 ${changedHours.note}`}>
                    <ChangedHoursMark decorative />
                    <span>
                        Different hours today: {changeWords(change)}.
                    </span>
                </div>
            )}

            <div className="overflow-x-auto">
                <div className="min-w-[46rem]">

                    {/* How many people are on, half hour by half hour. This is
                        the question a roster is really answering, and a column
                        of names does not answer it. */}
                    <div className="flex border-b border-border">
                        <div className="w-40 flex-shrink-0 px-3 py-1 text-[0.625rem] font-bold text-muted uppercase tracking-wider flex items-end">
                            On at once
                        </div>
                        <div className="flex-1 flex h-10 items-end">
                            {counts.map((count, i) => (
                                <div key={i} className="flex-1 flex flex-col items-center justify-end h-full">
                                    {count > 0 && (
                                        <span className="text-[0.5625rem] font-bold text-accent-ink leading-none mb-0.5">
                                            {count}
                                        </span>
                                    )}
                                    <span
                                        className="w-full bg-accent/50"
                                        style={{ height: `${(count / busiest) * 22}px` }}
                                    />
                                </div>
                            ))}
                        </div>
                        <div className="w-20 flex-shrink-0" />
                    </div>

                    {/* What is on at the Arena.
                        Its own strip rather than sharing the band with the
                        hours. Down there it was drawn over the tick marks and
                        over the lines showing when the store opens and closes,
                        and two concerts on one night were drawn over each
                        other, since every one of them runs from its own time to
                        the end of the day. Here each gets a line. */}
                    {(nearby || []).length > 0 && (
                        <div className="flex border-b border-border bg-slate-50/60">
                            <div className="w-40 flex-shrink-0 px-3 py-1.5 text-[0.625rem] font-bold text-slate-600 uppercase tracking-wider">
                                Near us
                            </div>
                            <div className="flex-1 relative py-1">
                                {(nearby || []).map(row => {
                                    // Its own colour rather than the app's
                                    // orange. Every one of these used to be
                                    // drawn in the accent, which is catering's
                                    // colour, so a concert and a booked job
                                    // were the same shade on a screen whose
                                    // whole job is telling them apart.
                                    const colours = kindColours(row.kind)
                                    const at = toMinutes(row.event.event_time)
                                    const start = at < 0 ? from : Math.max(from, at)
                                    return (
                                        <span
                                            key={row.event.id}
                                            title={chipWords(row) + (row.checked === false ? ' (not checked yet)' : '')}
                                            className="relative h-4 mb-0.5 last:mb-0 rounded-sm flex items-center px-1 overflow-hidden"
                                            style={{
                                                marginLeft: `${pct(start)}%`,
                                                width: `${Math.max(0, 100 - pct(start))}%`,
                                                backgroundColor: colours.fill,
                                                border: row.checked === false
                                                    ? `1px dashed ${colours.edge}`
                                                    : `1px solid ${colours.edge}`,
                                                borderLeft: `3px solid ${colours.bar}`,
                                            }}
                                        >
                                            <span
                                                className="text-[0.5625rem] font-semibold truncate"
                                                style={{ color: colours.ink }}
                                            >
                                                {row.time && `${row.time} `}
                                                {row.kind === 'city' && 'CITY '}
                                                {/* The short name, the same as
                                                    the week and the sheet. One
                                                    week, one name for a place. */}
                                                {chipWords(row, { short: true })}
                                            </span>
                                        </span>
                                    )
                                })}
                            </div>
                            <div className="w-20 flex-shrink-0" />
                        </div>
                    )}

                    {/* Everything else the day has on, at the time it lands.
                        Its own strip rather than crowded in with what is
                        on next door, because a concert is a run of hours and a
                        delivery is a moment, and drawing them the same way
                        would say they are the same kind of thing. That is the
                        opposite of the week view, which merges them, and it is
                        the right answer in both places: a week cell has no room
                        to say how long anything lasts and this one is built to
                        say exactly that. */}
                    {extras.length > 0 && (
                        <div className="flex border-b border-border bg-slate-50">
                            <div className="w-40 flex-shrink-0 px-3 py-1.5">
                                <span className="block text-[0.625rem] font-bold text-slate-600 uppercase tracking-wider">
                                    Also on
                                </span>
                                {looseExtras.map((extra, i) => {
                                    const mine = byName.get(extra.name.toLowerCase())
                                    return mine ? (
                                        <button
                                            key={extraKey(extra, i)}
                                            type="button"
                                            onClick={() => onOpenDiary?.(mine.entry)}
                                            className={`block w-full text-left text-[0.625rem] truncate rounded border-l-[3px] px-1 ${kindChip(mine.entry.kind)}`}
                                        >
                                            {extra.name}
                                        </button>
                                    ) : (
                                        <span key={extraKey(extra, i)} className="block text-[0.625rem] text-slate-500 truncate">
                                            {extra.name}
                                        </span>
                                    )
                                })}
                            </div>
                            <div className="flex-1 py-1">
                                {extraRows.map((row, i) => (
                                    <div key={i} className="relative h-4 mb-0.5 last:mb-0">
                                        {row.map((extra, i) => {
                                            const mine = byName.get(extra.name.toLowerCase())
                                            // kindDot is the solid colour and
                                            // kindChip the soft fill. Pulling
                                            // the one out of the other by
                                            // string surgery worked and was a
                                            // class name nobody had written
                                            // down, which is how a colour
                                            // quietly stops being generated.
                                            const tick = mine ? kindChip(mine.entry.kind) : ''
                                            const bar = mine ? kindDot(mine.entry.kind) : 'bg-slate-400'
                                            return (
                                                <span
                                                    key={extraKey(extra, i)}
                                                    className="absolute top-0 bottom-0 flex items-center"
                                                    style={{ left: `${pct(toMinutes(extra.time))}%` }}
                                                >
                                                    <span className={`w-0.5 self-stretch flex-shrink-0 ${bar}`} />
                                                    {mine ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onOpenDiary?.(mine.entry)}
                                                            className={`text-[0.625rem] font-semibold whitespace-nowrap px-1 rounded ${tick}`}
                                                        >
                                                            {extraLabel(extra)}
                                                        </button>
                                                    ) : (
                                                        <span className="text-[0.625rem] font-semibold text-slate-700 whitespace-nowrap pl-1">
                                                            {extraLabel(extra)}
                                                        </span>
                                                    )}
                                                </span>
                                            )
                                        })}
                                    </div>
                                ))}
                            </div>
                            <div className="w-20 flex-shrink-0" />
                        </div>
                    )}

                    {/* The hours across the top, with anything on at the Arena
                        drawn underneath them. A concert at half six is the
                        reason half the week is rostered the way it is, so it
                        belongs on the grid rather than in a note above it. */}
                    <div className="flex border-b border-border bg-gray-50">
                        <div className="w-40 flex-shrink-0 px-3 py-2 text-[0.625rem] font-bold text-muted uppercase tracking-wider">
                            Staff
                        </div>
                        <div className="flex-1 relative h-11">
                            {dayHours && !closed && (
                                <span
                                    className="absolute top-0 h-full bg-white/70 pointer-events-none"
                                    style={{
                                        left: `${pct(toMinutes(dayHours.open))}%`,
                                        width: `${pct(closeMinutes(dayHours)) - pct(toMinutes(dayHours.open))}%`,
                                    }}
                                />
                            )}
                            {/* Three weights, and each one means something.
                                Opening and closing are the heaviest because they
                                are the two moments everything else is measured
                                against. A whole hour is a middle weight. The
                                half hours are the faint cell edges further down.

                                They were all one width before, and looked like
                                three widths anyway: a hairline landing between
                                two pixels gets shared across both and reads
                                thicker than one that lands on a boundary. Making
                                the difference real is what stops it looking like
                                an accident. */}
                            {hourMarks.map((m, i) => (
                                <span key={m}>
                                    <span
                                        className={`absolute top-1 text-[0.625rem] text-gray-500 -translate-x-1/2 whitespace-nowrap ${
                                            i % labelEvery === 0 ? '' : 'hidden xl:block'
                                        }`}
                                        style={{ left: `${pct(m)}%` }}
                                    >
                                        {toTime(m)}
                                    </span>
                                    <span
                                        className="absolute bottom-0 w-px h-2 bg-gray-300"
                                        style={{ left: `${pct(m)}%` }}
                                    />
                                </span>
                            ))}

                            {dayHours && !closed && [['opening', dayHours.open], ['closing', dayHours.close]].map(([end, t]) => (
                                <span
                                    key={end}
                                    className={`absolute bottom-0 h-3.5 ${lineTone(end)}`}
                                    style={{
                                        left: `${pct(end === 'closing' ? closeMinutes(dayHours) : toMinutes(t))}%`, width: '2px', marginLeft: '-1px',
                                        ...changedLine(end),
                                    }}
                                />
                            ))}

                        </div>
                        {/* One word. The last hour label on the timeline is
                            centred on its tick, so half of it hangs over the
                            edge into this column, and anything longer than this
                            gets sat on by midnight. */}
                        <div className="w-20 flex-shrink-0 px-2 py-2 text-[0.625rem] font-bold text-muted uppercase tracking-wider text-center">
                            Week
                        </div>
                    </div>

                    {employees.length === 0 ? (
                        <p className="p-8 text-center text-sm text-muted italic">
                            Nobody on the team list yet.
                        </p>
                    ) : employees.map((employee, row) => {
                        const mine = byEmployee[employee.id] || []
                        // What they have this week, not what they have today.
                        // Today is written on the shift beside it, and a number
                        // that repeats the one next to it is a number nobody
                        // reads. The week is the one you are trying not to
                        // overshoot while you place another shift.
                        const theirWeek = weekHours?.[employee.id] || 0
                        // Finished after closing time yesterday. Said so you
                        // are not handing somebody an opening shift blind, and
                        // it stops there: no warning, no block, nothing harder.
                        const closedLate = closedLastNight?.[employee.id]
                        const dragging = drag?.employeeId === employee.id
                        const dragFrom = dragging ? Math.min(drag.from, drag.to) : -1
                        const dragTo = dragging ? Math.max(drag.from, drag.to) + 1 : -1
                        const colour = positionOf(employee.position_id)?.colour || NO_COLOUR
                        // Nothing at all on a week that has gone. There is one
                        // availability per person with no date on it, so what
                        // somebody tells you today would otherwise rewrite what
                        // the app claims about every Sunday they ever worked.
                        const theirs = availabilityOn(employee, date)
                        const away = dayState(theirs, date)
                        const awaySpans = unavailableSpans(theirs, date, from, to)
                        const canWork = windowsFor(theirs, date)
                        const off = wholeDayOn(absences, employee.id, date)
                        const offKind = off ? kindOf(off.kind) : null
                        // Part of a day is not a day gone. Somebody who can
                        // work until three is in that morning, and the timeline
                        // beside this already draws the hours.
                        const part = !off && partDayOn(absences, employee.id, date)
                        // Drawn the same way their usual availability is,
                        // because it is the same idea: hours that cannot be
                        // worked. One picture for one meaning.
                        const partSpans = part ? partDaySpans(part, from, to) : []
                        const mineAlerts = alerts?.[employee.id] || []
                        const showing = openAlerts === employee.id
                        // Shut until the mark is pressed, blocks as well (his,
                        // 17 October). The row is tinted instead, in the same
                        // yellow or red as the strip it opens. The strip
                        // carries the line between rows while it is there.
                        const tone = rowTint(mineAlerts)
                        // There for as long as the warning is true. Deleting
                        // the shift that caused it takes it away, which is the
                        // only way to clear one.

                        return (
                            <Fragment key={employee.id}>
                            <div
                                className={`flex ${showing ? '' : 'border-b border-border last:border-b-0'} ${
                                    tone || dayTone || (dayWash ? '' : (row % 2 ? 'bg-gray-50/40' : ''))
                                }`}
                                style={dayWash && !tone ? { backgroundColor: dayWash } : undefined}
                            >
                                {/* The exact minute lives in the hover rather
                                    than on the row. What matters at a glance is
                                    that they closed at all. */}
                                <div
                                    className="w-40 flex-shrink-0 px-3 py-2 flex items-center gap-2 border-r border-border"
                                    title={closedLate
                                        ? `${employee.full_name}, ${positionOf(employee.position_id)?.name || 'no position'}. `
                                            + `Yesterday: ${shortTime(closedLate.starts_at)} to `
                                            + `${shortTime(closedLate.ends_at)}, closing.`
                                        : employee.full_name}
                                >
                                    <span
                                        className="w-1.5 h-7 rounded-full flex-shrink-0"
                                        style={{ backgroundColor: colour }}
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-medium text-gray-900 truncate">
                                            {employee.full_name}
                                        </span>
                                        {/* One line, saying whichever of these
                                            is worth knowing today. Closed last
                                            night comes above the position
                                            because the position is the same
                                            every day and is already in the
                                            colour down the left, and this is
                                            only ever true on the day it
                                            matters. It says nothing else: no
                                            warning, no block, and putting
                                            somebody on anyway is exactly as
                                            easy as it was. */}
                                        {/* Allowed to wrap. It used to be one
                                            truncated line, so "Closed 21:30 last
                                            night" came out as "Closed 21:30 last
                                            ni…" in a column that has the room to
                                            take a second line. */}
                                        {/* Time off opens what it came from,
                                            to change or remove (his, 17
                                            October). */}
                                        {(offKind || part) && onOpenTimeOff ? (
                                            <button
                                                type="button"
                                                onClick={() => onOpenTimeOff(off || part)}
                                                className={`block text-left text-[0.625rem] leading-tight underline decoration-dotted hover:decoration-solid ${
                                                    part ? 'text-amber-700 font-semibold' : 'text-muted'
                                                }`}
                                            >
                                                {offKind ? offKind.label : partWords(part).replace('can work ', 'Can work ')}
                                            </button>
                                        ) : (
                                        <span className={`block text-[0.625rem] leading-tight ${
                                            part ? 'text-amber-700 font-semibold'
                                                : closedLate && !offKind && away !== 'none' ? 'text-slate-600 font-semibold'
                                                    : 'text-muted'
                                        }`}>
                                            {offKind
                                                ? offKind.label
                                                : part
                                                    ? partWords(part).replace('can work ', 'Can work ')
                                                    : away === 'none'
                                                        ? 'Not available'
                                                        : closedLate
                                                            ? 'Closed last night'
                                                            : positionOf(employee.position_id)?.name || 'No position'}
                                        </span>
                                        )}

                                        {/* How hard they have been going, under
                                            whatever the line above is saying.
                                            Its own line because it is a
                                            different fact from where they are
                                            today, and silent unless there is
                                            something worth knowing. */}
                                    </span>
                                    {/* Beside the name, where the eye already
                                        is. Everything this says is also in the
                                        banner above the grid, and that is a
                                        banner nobody reads once they have
                                        scrolled past it. */}
                                    <AlertBadge
                                        findings={mineAlerts}
                                        open={showing}
                                        onToggle={() => setOpenAlerts(showing ? null : employee.id)}
                                    />
                                </div>

                                {/* As tall as the row rather than a fixed
                                    height. It was h-14 and the name beside it
                                    grew whenever there was a second thing to
                                    say, so the grid lines and the hatching
                                    stopped reaching the bottom of the row and
                                    the whole day view looked broken. */}
                                <div className="flex-1 relative self-stretch min-h-14" data-track>
                                    {/* The slots you press on. They sit under the
                                        shifts, so pressing a shift opens that
                                        shift rather than making a new one. */}
                                    <div className="absolute inset-0 flex">
                                        {Array.from({ length: slots }, (_, i) => (
                                            <button
                                                key={i}
                                                type="button"
                                                onPointerDown={e => beginDrag(employee.id, i, e)}
                                                onPointerEnter={() => extendDrag(employee.id, i)}
                                                onPointerUp={() => endPress(employee.id, i)}
                                                aria-label={`${employee.full_name} at ${toTime(slotAt(i))}`}
                                                className={`flex-1 border-r last:border-r-0 transition-colors ${
                                                    // The hour boundaries are a
                                                    // shade darker than the half
                                                    // hours between them, so the
                                                    // eye has something to count
                                                    // along a wide grid.
                                                    slotAt(i + 1) % 60 === 0 ? 'border-gray-300' : 'border-gray-100'
                                                } ${
                                                    dragging && i >= dragFrom && i < dragTo
                                                        ? 'bg-accent/25'
                                                        : 'hover:bg-accent/10'
                                                }`}
                                            />
                                        ))}
                                    </div>

                                    {/* The hours the store is shut, shaded, with a
                                        line at each edge. The grid runs wider
                                        than the opening hours on purpose, so
                                        without this there is no way to tell a
                                        six in the morning delivery from an
                                        ordinary start. */}
                                    {dayHours && !closed && <>
                                        <span
                                            className="absolute top-0 bottom-0 left-0 bg-gray-200/50 pointer-events-none"
                                            style={{ width: `${pct(toMinutes(dayHours.open))}%` }}
                                        />
                                        <span
                                            className="absolute top-0 bottom-0 right-0 bg-gray-200/50 pointer-events-none"
                                            style={{ width: `${Math.max(0, 100 - pct(closeMinutes(dayHours)))}%` }}
                                        />
                                        {/* Two pixels, not one, so opening and
                                            closing are unmistakably the heaviest
                                            lines on the grid. */}
                                        <span
                                            className={`absolute top-0 bottom-0 pointer-events-none ${lineTone('opening')}`}
                                            style={{
                                                left: `${pct(toMinutes(dayHours.open))}%`, width: '2px', marginLeft: '-1px',
                                                ...changedLine('opening'),
                                            }}
                                        />
                                        <span
                                            className={`absolute top-0 bottom-0 pointer-events-none ${lineTone('closing')}`}
                                            style={{
                                                left: `${pct(closeMinutes(dayHours))}%`, width: '2px', marginLeft: '-1px',
                                                ...changedLine('closing'),
                                            }}
                                        />
                                    </>}

                                    {/* A whole day off, drawn across the row.
                                        Flat and in the kind's own colour, not
                                        the hatch: hatching says they can work
                                        but not then, and this says they are not
                                        here at all. It goes under the shifts so
                                        one rostered anyway still reads. */}
                                    {offKind && (
                                        <span
                                            className="absolute inset-0 pointer-events-none flex items-center justify-center"
                                            style={{ backgroundColor: tint(offKind.colour, 0.22) }}
                                        >
                                            <span
                                                className="text-[0.6875rem] font-bold uppercase tracking-wider"
                                                style={{ color: offKind.colour }}
                                            >
                                                {offKind.label}
                                            </span>
                                        </span>
                                    )}

                                    {/* The hours this person said they cannot
                                        work. Over the slots so it is visible
                                        before anything is put in, under the
                                        shifts so a shift rostered anyway is
                                        still perfectly readable, and not
                                        pressable, so the row still takes a drag
                                        straight through it. */}
                                    {partSpans.map(([spanFrom, spanTo]) => (
                                        <span
                                            key={`part-${spanFrom}`}
                                            title={`${employee.full_name} ${partWords(part)} this day`}
                                            className="absolute top-0 bottom-0 pointer-events-none"
                                            style={{
                                                left: `${pct(spanFrom)}%`,
                                                width: `${pct(spanTo) - pct(spanFrom)}%`,
                                                backgroundImage: AWAY_HATCH,
                                            }}
                                        />
                                    ))}

                                    {awaySpans.map(([spanFrom, spanTo]) => (
                                        <span
                                            key={spanFrom}
                                            title={away === 'none'
                                                ? `${employee.full_name} is not available this day`
                                                : `${employee.full_name} can work ${windowsLabel(canWork)}`}
                                            className="absolute top-0 bottom-0 pointer-events-none"
                                            style={{
                                                left: `${pct(spanFrom)}%`,
                                                width: `${pct(spanTo) - pct(spanFrom)}%`,
                                                backgroundImage: AWAY_HATCH,
                                            }}
                                        />
                                    ))}

                                    {mine.map(shift => {
                                        const shiftColour = positionOf(shift.position_id)?.colour || colour
                                        const edges = shiftEdges(shift, dayHours)
                                        // A shift on a changed end gets the
                                        // violet ring instead of the amber
                                        // one, whichever of the two it is.
                                        const touched = changedEnds ? shiftTouchesChange(shift, change) : null
                                        const hitByChange = Boolean(touched && (touched.opening || touched.closing))
                                        // While an edge is being dragged the
                                        // block follows the pointer, so the
                                        // times on it are the times you are
                                        // about to get rather than the ones you
                                        // started with.
                                        const live = resize?.id === shift.id ? resize : null
                                        const start = live ? live.from : toMinutes(shift.starts_at)
                                        const length = live
                                            ? live.to - live.from
                                            : shiftMinutes(shift.starts_at, shift.ends_at)
                                        const preview = live
                                            ? { ...shift, starts_at: toTime(live.from), ends_at: toTime(live.to) }
                                            : shift
                                        return (
                                            <Fragment key={shift.id}>
                                            {/* The two handles are siblings of
                                                the block rather than children
                                                of it, which is the only way to
                                                keep a drag from ending as a
                                                click on it.

                                                A click is dispatched on the
                                                nearest common ancestor of where
                                                the pointer went down and where
                                                it came up. Inside the block that
                                                ancestor was the block. Outside
                                                it, it is the row, which has
                                                nothing listening. */}
                                            <span
                                                onPointerDown={e => beginResize(shift, 'start', e)}
                                                style={{ left: `${pct(start)}%` }}
                                                className="absolute top-2 bottom-2 w-2 z-10 cursor-ew-resize rounded-l-md hover:bg-black/10"
                                                aria-hidden="true"
                                            />
                                            <span
                                                onPointerDown={e => beginResize(shift, 'end', e)}
                                                style={{ left: `calc(${pct(start + length)}% - 0.5rem)` }}
                                                className="absolute top-2 bottom-2 w-2 z-10 cursor-ew-resize rounded-r-md hover:bg-black/10"
                                                aria-hidden="true"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (justResized.current) return
                                                    onOpenShift(shift)
                                                }}
                                                // Solid, not the colour at
                                                // fifteen percent. Transparent
                                                // let the grid lines, the
                                                // shading and the hour marks
                                                // show straight through, so the
                                                // times sat on a striped ground.
                                                style={{
                                                    left: `${pct(start)}%`,
                                                    width: `${(length / span) * 100}%`,
                                                    backgroundColor: tint(shiftColour),
                                                    borderColor: shiftColour,
                                                }}
                                                className={`absolute top-2 bottom-2 rounded-lg border-2 px-2 text-left overflow-hidden hover:brightness-95 transition ${
                                                    hitByChange
                                                        ? changedHours.ring
                                                        : edges.opening || edges.closing ? 'ring-2 ring-amber-400 ring-offset-1' : ''
                                                }`}
                                            >
                                                <span className="block text-xs font-bold text-gray-900 whitespace-nowrap">
                                                    {hitByChange && <ChangedHoursMark className={`mr-1 ${changedHours.ink}`} />}
                                                    {shortTime(preview.starts_at)} to {endLabel(preview, dayHours)}
                                                </span>
                                                <span className="block text-[0.625rem] text-gray-600 whitespace-nowrap">
                                                    {fmtHours(shiftHours(preview))}h · {breakLabel(
                                                        live ? breakFor(shiftHours(preview), breakRules) : shift.break_minutes,
                                                    )}
                                                </span>
                                            </button>
                                            </Fragment>
                                        )
                                    })}
                                </div>

                                <div className="w-20 flex-shrink-0 px-2 flex items-center justify-center border-l border-border">
                                    <span className={`text-sm font-semibold ${theirWeek ? 'text-gray-900' : 'text-muted'}`}>
                                        {theirWeek ? fmtHours(theirWeek) : '—'}
                                    </span>
                                </div>
                            </div>

                            <AlertStrip findings={mineAlerts} open={showing} className="border-b" />
                            </Fragment>
                        )
                    })}
                </div>
            </div>

            <p className="px-4 py-2.5 border-t border-border text-xs text-muted">
                Drag across a row with a mouse to put a shift straight in, or drag either end of one to
                move its start or finish. Press a row to add a shift through the dialog, and press a shift
                to change or delete it.
                {anyAway && (
                    <span className="block mt-1">
                        The hatched stretches are hours somebody said they cannot work. Nothing stops you
                        rostering there, it just says so.
                    </span>
                )}
            </p>
        </div>
    )
}
