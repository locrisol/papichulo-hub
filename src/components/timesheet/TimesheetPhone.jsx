import { dayName, dayNumber, fullDayLabel } from '@/lib/dates'
import { fmtMoney } from '@/lib/format'
import { weekTotals, cellColour, GUEST_LABEL } from '@/lib/timesheet'
import { kindLabel as absenceLabel, takesHours } from '@/lib/absences'

// The same week on a phone.
//
// Fourteen clock times will not go across 390 pixels and no amount of care
// makes them. So the phone shows hours, with colour carrying the state, and a
// day opens to be typed. That is not a compromise, it is the only honest narrow
// answer: the wide grid is about a thousand pixels and a phone has four hundred.
//
// A tablet in landscape gets the wide grid, not this. An iPad 10.2 inch is
// 1,080 points across and the grid is about 1,050.
export default function TimesheetPhone({ rows, dates, onOpenDay, onName }) {
    const totals = weekTotals(rows)

    return (
        <div>
            <div className="flex items-baseline justify-between gap-2 px-3 py-2 bg-gray-50 border-b border-border">
                <span className="text-[0.62rem] font-bold uppercase tracking-wider text-muted">
                    {rows.length} {rows.length === 1 ? 'person' : 'people'}
                </span>
                <span className="text-right">
                    <span className="block text-sm font-bold text-gray-900 tabular-nums">
                        {totals.hours.toFixed(2)} h &middot; {fmtMoney(totals.cost)}
                    </span>
                    {totals.holiday > 0 && (
                        <span className="block text-[0.66rem] font-semibold text-blue-700 tabular-nums">
                            {totals.holiday.toFixed(2)} h holiday
                        </span>
                    )}
                </span>
            </div>

            {/* Over each person's seven boxes, from the same left edge with the
                same widths and gaps, so a day sits over its own column. It
                was pushed to the right edge of the card, which put every day
                one box along and the last one over the totals. Two letters,
                because S and S and T and T were two guesses, and the date
                under them. */}
            <div className="flex gap-1 px-3 pt-2 pb-1" aria-hidden="true">
                {dates.map(date => (
                    <span key={date} className="w-8 text-center text-[0.6rem] leading-tight text-muted">
                        <span className="block font-bold">{dayName(date).slice(0, 2)}</span>
                        <span className="block tabular-nums">{dayNumber(date)}</span>
                    </span>
                ))}
            </div>

            {rows.map(row => (
                <div key={row.person.id} className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border last:border-b-0">
                    <div className="min-w-0">
                        {/* Somebody from another restaurant: her name opens it
                            to be changed, and the line under it says so. */}
                        {row.person.guest && onName ? (
                            <button
                                type="button"
                                onClick={() => onName(row.person)}
                                className="block max-w-full text-left text-sm font-semibold text-gray-900 truncate underline decoration-dotted decoration-gray-400 underline-offset-2"
                            >
                                {row.person.full_name}
                            </button>
                        ) : (
                            <p className="text-sm font-semibold text-gray-900 truncate">{row.person.full_name}</p>
                        )}
                        {row.person.guest && <p className="text-[0.66rem] text-muted">{GUEST_LABEL}</p>}
                        <div className="flex gap-1 mt-1">
                            {row.days.map(cell => (
                                <DayChip key={cell.date} cell={cell} onOpen={() => onOpenDay(row.person, cell)} />
                            ))}
                        </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                        <p className="text-sm font-bold text-gray-900 tabular-nums">{row.worked.toFixed(2)}</p>
                        <p className="text-[0.66rem] text-muted tabular-nums">{fmtMoney(row.cost)}</p>
                        {/* Beside the worked figure and never inside it. Said
                            for a week with no day off too, which has nothing
                            else on the row to show it. */}
                        {row.holiday > 0 && (
                            <p className="text-[0.66rem] font-semibold text-blue-700 tabular-nums">
                                {row.holiday.toFixed(2)} holiday
                            </p>
                        )}
                        {row.days.some(noHoursYet) && (
                            <p className="text-[0.66rem] font-semibold text-accent-ink">no hours yet</p>
                        )}
                    </div>
                </div>
            ))}

            {rows.length === 0 && (
                <p className="px-3 py-6 text-center text-sm text-muted">
                    Nobody on the team yet.
                </p>
            )}
        </div>
    )
}

// A holiday day whose week nobody has put hours on.
const noHoursYet = cell => Boolean(cell.absence) && takesHours(cell.absence.kind) && cell.holidayWeek === null

// One day, small enough to fit seven across a phone and still be a thumb sized
// target. A dot means nothing was worked, which reads as quieter than a nought.
function DayChip({ cell, onOpen }) {
    const colour = cell.absence ? cellColour({ absence: cell.absence }) : null
    const worked = cell.hours > 0

    return (
        <button
            type="button"
            onClick={onOpen}
            aria-label={`${fullDayLabel(cell.date)}${cell.absence ? `, ${absenceLabel(cell.absence.kind)}` : ''}${noHoursYet(cell) ? ', no hours yet' : ''}${worked ? `, ${cell.hours.toFixed(2)} hours` : ''}`}
            className={`w-8 h-9 rounded text-[0.58rem] font-bold tabular-nums flex items-center justify-center
                border transition-colors focus:outline-none focus:ring-2 focus:ring-accent
                ${cell.unanswered || cell.open ? 'border-accent border-dashed' : 'border-transparent'}
                ${worked || colour ? '' : 'text-gray-300'}`}
            style={{
                backgroundColor: colour ? `${colour}22` : (cell.bankHoliday ? '#FBF4E2' : '#F4F1EB'),
                color: colour || undefined,
            }}
        >
            {cell.absence ? absenceLabel(cell.absence.kind).slice(0, 1)
                : worked ? cell.hours.toFixed(1)
                    : '·'}
        </button>
    )
}
