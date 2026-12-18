import { useState } from 'react'
import TimeField from '@/components/ui/TimeField'
import Modal from '@/components/ui/Modal'
import { useConfirm } from '@/context/confirm'
import { dayLabel } from '@/lib/dates'
import {
    shiftMinutes, breakFor, breakLabel, shortTime, fmtHours, shiftEdges, toMinutes,
    shiftTouchesChange, changeWords,
} from '@/lib/roster'
import { canWorkAt, availabilityOn } from '@/lib/availability'
import {
    modalFooter, labelClass, fieldClass, primaryButton, secondaryButton, rowButton, segmentTrack, segmentButton,
    changedHours,
} from '@/lib/controlStyles'
import ChangedHoursMark from '@/components/roster/ChangedHoursMark'
import ErrorBanner from '@/components/ui/ErrorBanner'

// One shift: making it, changing it, removing it.
//
// Deliberately small. There is no position on it, because a position belongs to
// a person rather than to a night: somebody is a Supervisor, and they are a
// Supervisor on every shift they work until they are promoted. It is set once
// on the team list and read from there, which is one fewer thing to get wrong
// on every shift of every week.
//
// There is no break on it either. The break comes from the restaurant's rules
// and nothing else, because a break typed by hand is how somebody ends up owed
// one. If a rule is wrong, the rule is what should change.
//
// Time off starts here too (his, 17 October). Tapping a day on the roster opens
// this, so a new one asks Shift or Time off at the top, and an existing shift
// can be turned into a day off. Either way onTimeOff hands over to the time off
// form with the person and the day filled in; that form lists the shift and
// offers to take it off, which leaves the hours asking for cover.
export default function ShiftDialog({
    shift,
    date,
    employee,
    employees,
    dayHours,
    change,
    breakRules,
    onSave,
    onRemove,
    onClose,
    onTimeOff,
    saving,
}) {
    const confirm = useConfirm()
    const editing = !!shift?.id

    const [form, setForm] = useState(() => ({
        employeeId: shift?.employee_id || employee?.id || '',
        startsAt: shortTime(shift?.starts_at) || '09:00',
        endsAt: shortTime(shift?.ends_at) || '17:00',
        note: shift?.note || '',
    }))

    const set = (field, value) => setForm(f => ({ ...f, [field]: value }))

    // Whose availability the picker marks against, which follows the name in
    // the box rather than whoever the cell belonged to. Changing the person
    // changes which hours are marked, since that is the whole point of it.
    const forWhom = (employees || []).find(e => e.id === form.employeeId) || employee
    const availabilityNow = availabilityOn(forWhom, date)

    const minutes = shiftMinutes(form.startsAt, form.endsAt)
    const hours = minutes / 60
    const breakMinutes = breakFor(hours, breakRules)

    const edges = shiftEdges({ starts_at: form.startsAt, ends_at: form.endsAt }, dayHours)
    // The day opens or closes at a different time from usual. Said beside the
    // other hints, in the violet the roster uses for it, and whether or not this
    // shift is on the changed end: somebody putting a shift on that day is the
    // one who needs to know.
    const touched = shiftTouchesChange({ starts_at: form.startsAt, ends_at: form.endsAt }, change)
    const changedWords = changeWords(change)

    const problem = (() => {
        if (!form.employeeId) return 'Pick who is working it.'
        if (!form.startsAt || !form.endsAt) return 'A shift needs a start and a finish.'
        // Asked of the times, not the length. An end at or before the start
        // is the next morning, so the same time at both ends measures 24
        // hours, and this said it was over sixteen, which is the wrong thing
        // to go and look at.
        if (toMinutes(form.startsAt) === toMinutes(form.endsAt)) return 'The start and finish times are the same.'
        if (minutes > 16 * 60) return 'That is over sixteen hours. Check the finishing time.'
        return null
    })()

    async function remove() {
        const ok = await confirm({
            title: 'Delete this shift?',
            details: [
                { label: 'Who', value: employees.find(e => e.id === form.employeeId)?.full_name || '' },
                { label: 'Day', value: dayLabel(date) },
                { label: 'Time', value: `${form.startsAt} to ${form.endsAt}` },
            ],
            confirmLabel: 'Delete',
            tone: 'danger',
        })
        if (ok) onRemove(shift)
    }

    function submit(e) {
        e.preventDefault()
        if (problem) return
        onSave({
            id: shift?.id,
            employee_id: form.employeeId,
            shift_date: date,
            starts_at: form.startsAt,
            ends_at: form.endsAt,
            break_minutes: breakMinutes,
            note: form.note.trim() || null,
        })
    }

    return (
        <Modal
            title={dayLabel(date)}
            onClose={onClose}
        >
            <form onSubmit={submit}>
                <div className="px-6 py-4">
                {onTimeOff && !editing && (
                    <div className={`${segmentTrack} mb-4`} role="group" aria-label="What to add">
                        <button type="button" aria-pressed="true" className={segmentButton(true, true)}>
                            Shift
                        </button>
                        <button
                            type="button"
                            aria-pressed="false"
                            onClick={() => onTimeOff(form.employeeId)}
                            className={segmentButton(false, true)}
                        >
                            Time off
                        </button>
                    </div>
                )}

                <div className="mb-3">
                    <label className={labelClass}>Who</label>
                    <select
                        value={form.employeeId}
                        onChange={e => set('employeeId', e.target.value)}
                        className={fieldClass}
                    >
                        <option value="">Pick a person</option>
                        {employees.map(e => (
                            <option key={e.id} value={e.id}>{e.full_name}</option>
                        ))}
                    </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                    {/* The list starts at opening rather than midnight, so the
                        times a shift actually begins at are the first thing in
                        it. It still runs the whole day round, because a shift
                        finishing at 02:00 is a normal Saturday. */}
                    <div>
                        <label className={labelClass}>Starts</label>
                        <TimeField
                            value={form.startsAt}
                            onChange={v => set('startsAt', v)}
                            dayStart={dayHours?.open}
                            free={t => canWorkAt(availabilityNow, date, t)}
                            aria-label="Starts"
                        />
                    </div>
                    <div>
                        <label className={labelClass}>Finishes</label>
                        <TimeField
                            value={form.endsAt}
                            onChange={v => set('endsAt', v)}
                            dayStart={dayHours?.open}
                            free={t => canWorkAt(availabilityNow, date, t, { edge: 'end' })}
                            aria-label="Finishes"
                        />
                    </div>
                </div>

                {/* What the shift comes to, worked out as you type. The break is
                    shown but never taken off, which is what the spreadsheet
                    this replaces actually does. */}
                {!problem && (
                    <div className="bg-gray-50 rounded-lg px-4 py-3 mb-3 text-sm">
                        <div className="flex items-center justify-between">
                            <span className="text-gray-600">{fmtHours(hours)} hours</span>
                            <span className="text-muted">{breakLabel(breakMinutes)}</span>
                        </div>
                        {changedWords && (
                            <p className={`text-xs font-semibold mt-1.5 flex items-start gap-1.5 ${changedHours.ink}`}>
                                <ChangedHoursMark decorative className="mt-1" />
                                <span>
                                    Different hours this day: {changedWords}.
                                    {(touched.opening || touched.closing) && ' This shift is on the changed time.'}
                                </span>
                            </p>
                        )}
                        {(edges.opening || edges.closing) && (
                            <p className="text-xs text-amber-700 mt-1.5">
                                {edges.opening && edges.closing
                                    ? 'Opens and closes the restaurant.'
                                    : edges.opening
                                        ? 'Starts before the restaurant opens, so it is an opening shift.'
                                        : 'Runs past closing, so it will print as Closing rather than a time.'}
                            </p>
                        )}
                    </div>
                )}

                <div className="mb-4">
                    <label className={labelClass}>Note</label>
                    <input
                        type="text"
                        value={form.note}
                        onChange={e => set('note', e.target.value)}
                        className={fieldClass}
                        placeholder="Optional note"
                    />
                </div>

                {problem && (
                    <ErrorBanner>{problem}</ErrorBanner>
                )}

                {onTimeOff && editing && (
                    <button
                        type="button"
                        onClick={() => onTimeOff(form.employeeId)}
                        className={`${secondaryButton} w-full mt-1`}
                    >
                        Give {forWhom?.full_name || 'them'} the day off
                    </button>
                )}
                </div>

                <div className={modalFooter}>
                    {editing && (
                        <button type="button" onClick={remove} className={`${rowButton('danger')} mr-auto`}>
                            Delete
                        </button>
                    )}
                    <button type="button" onClick={onClose} className={secondaryButton}>
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={saving || !!problem}
                        className={primaryButton('lg')}
                    >
                        {saving ? 'Saving...' : editing ? 'Save' : 'Add shift'}
                    </button>
                </div>
            </form>
        </Modal>
    )
}
