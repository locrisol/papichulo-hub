import { useRef } from 'react'
import { fullDate, dayLabel, weekStartOf, addDays } from '@/lib/dates'
import { fmtHours } from '@/lib/roster'
import { shortClock, maskTime, settleTime } from '@/lib/clock'
import { statesFor, kindOf, cellColour, spansToDraw, reasonsOn, GUEST_LABEL } from '@/lib/timesheet'
import { kindLabel as absenceLabel, takesHours, kindOf as absenceKind } from '@/lib/absences'
import { cleanNumberInput } from '@/lib/numberInput'
import useHoursBox from '@/components/ui/useHoursBox'
import { BANK_HOLIDAY_INK } from '@/lib/bankHolidays'
import Modal from '@/components/ui/Modal'
import AutoTextarea from '@/components/ui/AutoTextarea'
import {
    modalFooter, secondaryButton, labelClass, fieldClass, askField, hintClass, fieldError, rowButton,
} from '@/lib/controlStyles'

// One person, one day, on a phone.
//
// Tapping a day used to take you to the day view, which is a reading and not an
// entry screen, so there was nowhere on a phone to type a time at all. This is
// what the design meant by "tap a day to type it": the same two boxes the wide
// grid has, with room for them, and the states as buttons because a phone has
// no h s t r either.
export default function DayEditModal({
    person, cell, canEdit = true, onClose, onType, onSettle, onState, onClear, onAdd, onHours, onNote,
}) {
    const hoursBox = useRef(null)

    if (!person || !cell) return null

    // A figure that cannot be saved keeps the dialog open, with the reason
    // under it, rather than closing and leaving nothing behind.
    function close() {
        if (hoursBox.current?.getAttribute('aria-invalid') === 'true') {
            hoursBox.current.focus()
            return
        }
        onClose()
    }

    // A shift somebody emptied has no boxes here either. See spansToDraw.
    const spans = spansToDraw(cell.entries)
    const worked = spans.some(e => e.starts_at)

    // Every row holding the same words, one after the other, so a change
    // never leaves the old sentence behind on the second one.
    async function saveReason(rows, text) {
        for (const entry of rows) await onNote(entry, text)
    }

    return (
        <Modal title={person.full_name} onClose={close} width="max-w-sm">
            <div className="px-6 py-4">
                <p className="text-sm font-semibold text-gray-900 mb-1">{fullDate(cell.date)}</p>

                {cell.bankHoliday && (
                    <p className="text-xs font-bold mb-3" style={{ color: BANK_HOLIDAY_INK }}>
                        {cell.bankHoliday.name}
                    </p>
                )}

                {/* Somebody from another restaurant is never on this
                    roster, so the line says where she is from instead. */}
                {person.guest ? (
                    <p className="text-xs text-muted mb-4">{GUEST_LABEL}.</p>
                ) : cell.rostered.length > 0 ? (
                    <p className="text-xs text-muted mb-4">
                        Rostered {cell.rostered.map(s => `${shortClock(s.starts_at)} to ${shortClock(s.ends_at)}`).join(', ')}
                    </p>
                ) : (
                    <p className="text-xs text-muted mb-4">Not rostered for this day.</p>
                )}

                {cell.absence ? (
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                            <span
                                className="inline-block text-xs font-bold uppercase tracking-wider px-2 py-1 rounded text-white"
                                style={{ backgroundColor: cellColour({ absence: cell.absence }) }}
                            >
                                {absenceLabel(cell.absence.kind)}
                            </span>
                            {canEdit && (
                                <button type="button" onClick={onClear} className={rowButton('danger')}>
                                    Delete
                                </button>
                            )}
                        </div>

                        {takesHours(cell.absence.kind) && (
                            // Keyed so it never holds another day's typing.
                            <HolidayWeek
                                key={`${person.id}|${cell.date}`}
                                inputRef={hoursBox}
                                date={cell.date}
                                hours={cell.holidayWeek}
                                canEdit={canEdit}
                                onSave={onHours}
                            />
                        )}
                    </div>
                ) : (
                    <div>
                        {/* Where the span sits, not which row is in it. The same
                            thing that pulled the cursor out of the grid: the id
                            arriving from the database changed the key and threw
                            the boxes away mid typing. */}
                        {spans.map((entry, i) => (
                            <div key={i} className="mb-4">
                                <div className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        <label className={labelClass}>Clock in</label>
                                        <Box entry={entry} field="starts_at" canEdit={canEdit} onType={onType} onSettle={onSettle} />
                                    </div>
                                    <div className="flex-1">
                                        <label className={labelClass}>Clock out</label>
                                        <Box entry={entry} field="ends_at" canEdit={canEdit} onType={onType} onSettle={onSettle} />
                                    </div>
                                </div>
                            </div>
                        ))}

                        {/* One reason for the day, however many shifts it
                            has (see reasonsOn). It goes out with the week,
                            because this is how he tells the accountant why a
                            figure is what it is.
                            **Nothing about the roster goes in one.** The
                            accountant never sees the roster, so a note is only
                            ever his own words: something he changed after the
                            till's file went in, or a day he typed himself and
                            is the only one who knows there is anything to say
                            about.

                            On a day with no times it is the answer to the
                            rostered shift nobody has accounted for. */}
                        {reasonsOn(cell.entries).map(({ text, entries: [first, ...copies] }) => (
                            <div key={first.id || 'new'} className="mb-4">
                                <label className={labelClass} htmlFor={`note-${first.id || 'new'}`}>
                                    {worked
                                        ? 'Why, for the accountant'
                                        : 'Why nothing was worked, for the accountant'}
                                </label>
                                {/* Keyed above, so the box reloads from the
                                    row once a note with no times has saved and
                                    stopped being a draft. */}
                                <AutoTextarea
                                    id={`note-${first.id || 'new'}`}
                                    rows={2}
                                    disabled={!canEdit}
                                    className={fieldClass}
                                    placeholder={worked
                                        ? 'Stayed to close, came in early for a delivery...'
                                        : 'Swapped after the roster went up, did not turn up...'}
                                    defaultValue={text}
                                    onBlur={e => saveReason([first, ...copies], e.target.value)}
                                />
                            </div>
                        ))}

                        {canEdit && cell.entries.length > 0 && spans.every(e => e.starts_at && e.ends_at) && (
                            <button type="button" onClick={onAdd} className={rowButton()}>
                                Another shift this day
                            </button>
                        )}

                        <p className="text-sm font-bold text-gray-900 mt-3 tabular-nums">
                            {fmtHours(cell.hours)} hours
                        </p>
                    </div>
                )}

                {canEdit && !cell.absence && (
                    <div className="mt-4 pt-3 border-t border-border">
                        <p className={labelClass}>Or the whole day was</p>
                        <div className="flex flex-wrap gap-2">
                            {statesFor(person).map(state => (
                                <button
                                    key={state.key}
                                    type="button"
                                    onClick={() => onState(state.key)}
                                    style={{
                                        borderColor: state.absence ? absenceKind(state.value).colour : kindOf(state.value).colour,
                                        color: state.absence ? absenceKind(state.value).colour : kindOf(state.value).colour,
                                    }}
                                    className="min-h-[2.25rem] px-3 rounded-lg border bg-white text-xs font-semibold transition-colors hover:bg-gray-50"
                                >
                                    {state.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            <div className={modalFooter}>
                <button type="button" onClick={close} className={secondaryButton}>Done</button>
            </div>
        </Modal>
    )
}

// What this day's week pays in holiday. The week's figure and only that
// week's, saved when the box is left like a time and a comment are.
function HolidayWeek({ date, hours, canEdit, onSave, inputRef }) {
    // Saved when the box is left, and also when the dialog closes on it: a
    // time typed here stays on the screen behind, and this box has nowhere
    // behind it to stay.
    const box = useHoursBox(hours, onSave)
    const weekStart = weekStartOf(date)

    return (
        <div>
            <label className={labelClass} htmlFor="holiday-hours">
                Holiday hours this week
            </label>
            <input
                id="holiday-hours"
                ref={inputRef}
                type="text"
                inputMode="decimal"
                value={box.value}
                onFocus={e => e.target.select()}
                onChange={e => box.change(cleanNumberInput(e.target.value, { decimals: 2 }))}
                onBlur={box.commit}
                disabled={!canEdit}
                aria-invalid={Boolean(box.problem)}
                placeholder="Not entered yet"
                className={box.value === '' ? askField : fieldClass}
            />
            {box.problem && <p className={fieldError}>{box.problem}</p>}
            {box.failed && !box.problem && <p className={fieldError}>Not saved</p>}
            <p className={hintClass}>
                {dayLabel(weekStart)} to {dayLabel(addDays(weekStart, 6))}, the whole week.
                Copy it from the payslip.
            </p>
        </div>
    )
}

// The same mask as the grid, so a time typed on a phone behaves exactly as one
// typed on a computer: digits only, the colons put in and taken out for you.
function Box({ entry, field, canEdit, onType, onSettle }) {
    return (
        <input
            type="text"
            inputMode="numeric"
            disabled={!canEdit}
            className={fieldClass}
            value={entry[field] || ''}
            aria-label={field === 'starts_at' ? 'Clock in' : 'Clock out'}
            onChange={e => onType(entry, field, maskTime(e.target.value))}
            onBlur={e => onSettle(entry, field, settleTime(e.target.value))}
        />
    )
}
