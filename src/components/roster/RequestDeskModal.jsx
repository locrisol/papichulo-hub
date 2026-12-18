import Modal from '@/components/ui/Modal'
import { dayLabel } from '@/lib/dates'
import { fmtHours, hoursForDate, hoursChange as dayHoursChange } from '@/lib/roster'
import { modalFooter, secondaryButton, rowButton, badge, changedHours } from '@/lib/controlStyles'
import ChangedHoursMark from '@/components/roster/ChangedHoursMark'
import {
    hoursWords, isWholeShift, hoursChange, weekAfter, newFindings, requestDate, shiftsMoved, windowsFit,
} from '@/lib/shiftRequests'

// What two people have agreed between them, waiting on somebody to say yes.
//
// The last step, and the only one that touches the roster. Two people agreeing
// is not a change: they can agree to something that puts one of them over their
// visa hours or leaves nobody on the till at six, and neither of them can see
// that from where they are standing.
//
// So this screen does three things before it offers the button. It says what
// would move, it says what each of them would end up working, and it runs the
// week's own checks against the week as it would be and shows only what is new.
// A warning that was already there is not this swap's fault and putting it here
// would train somebody to press through all of them.
//
// Approving does not unpublish the week. An approved change is the roster now.
//
// **Everything waiting is listed here, whatever week it is for.** That is the
// half that was missing: a swap agreed for a fortnight's time was invisible
// from every week but that one, so the count on the menu said there was
// something to approve and this list said there was not.
//
// What cannot follow it across is the approving. All three of the things above
// are worked out against a week, and the week in hand is the one on screen, so
// a request from another week gets its facts and a button that opens its week
// rather than an Approve that would be answering a question nobody asked. The
// alternative was to load that week quietly underneath and approve against it,
// which is the same screen telling you about a week you are not looking at.
export default function RequestDeskModal({
    requests, shifts, otherShifts, employees, breakRules, dayNotes, openingHours, check,
    saving, onApprove, onRefuse, onGoToWeek, onClose,
}) {
    const nameOf = id => employees.find(e => e.id === id)?.full_name || 'Somebody'
    const hoursOn = d => hoursForDate(openingHours, (dayNotes || []).find(n => n.note_date === d), d)
    // A day with different opening or closing hours is said so beside the hours
    // of the shift, since a swap on that day is one to look at twice.
    const changedOn = d => {
        const c = dayHoursChange(openingHours, (dayNotes || []).find(n => n.note_date === d), d)
        return Boolean(c.opening || c.closing)
    }
    const before = check ? check(shifts) : []

    // The week first, then the two fetched by id because a request pointed at
    // them. Without the second half a request from another week is a row that
    // knows somebody's name and nothing else.
    const findShift = id =>
        shifts.find(s => s.id === id) || (otherShifts || []).find(s => s.id === id) || null

    // Every shift it names is in the week on screen, so the checks below mean
    // something. A request naming one shift here and one somewhere else is not
    // this week's either: half a swap cannot be approved.
    const isThisWeek = request => [request.give_shift_id, request.take_shift_id]
        .filter(Boolean)
        .every(id => shifts.some(s => s.id === id))

    return (
        <Modal title="Shift swaps to approve" onClose={onClose} width="max-w-2xl">
            <div className="px-6 py-4 overflow-y-auto space-y-4">
                {requests.length === 0 && (
                    <p className="text-sm text-muted">
                        No shift swaps to approve. Swaps that two people have agreed show up here.
                    </p>
                )}

                {requests.map(request => {
                    const here = isThisWeek(request)
                    const after = here ? weekAfter(request, shifts, breakRules) : null
                    const change = here ? hoursChange(request, shifts, breakRules) : []
                    const broke = here && check ? newFindings(before, check(after.shifts)) : []
                    const stops = broke.some(f => f.level === 'block')
                    // A shift moved to somebody else since the two of them
                    // agreed. Approving moves whichever shift the request
                    // names, so it would hand over a shift that is not theirs.
                    const moved = here && shiftsMoved(request, findShift)
                    // The hours asked for, against the shift as it is now
                    // rather than as it was when they agreed. Approving keeps
                    // whatever sits either side of them, so hours hanging off
                    // the end of a shortened shift would be hours invented.
                    const outside = here && !windowsFit(request, findShift)
                    const when = requestDate(request, findShift)

                    const half = (shiftId, from, to, takerId) => {
                        const shift = findShift(shiftId)
                        if (!shift) return null
                        const whole = isWholeShift(shift, from, to)
                        return {
                            key: shiftId,
                            taker: nameOf(takerId),
                            owner: nameOf(shift.employee_id),
                            date: shift.shift_date,
                            when: hoursWords(shift, from, to, hoursOn(shift.shift_date), changedOn(shift.shift_date)),
                            changed: changedOn(shift.shift_date),
                            whole,
                        }
                    }

                    const halves = [
                        half(request.give_shift_id, request.give_from, request.give_to, request.to_employee_id),
                        half(request.take_shift_id, request.take_from, request.take_to, request.from_employee_id),
                    ].filter(Boolean)

                    // Two shifts that end up touching become one, and the break
                    // is worked out again for the length that makes. It is
                    // worth saying out loud: it is the part nobody expects and
                    // the part that would otherwise underpay somebody.
                    const joined = here && after.removedIds.length > 0

                    return (
                        <div key={request.id} className="rounded-lg border border-border bg-white p-4">
                            <p className="text-sm font-semibold text-gray-900 mb-2">
                                {nameOf(request.from_employee_id)} and {nameOf(request.to_employee_id)} agreed this
                            </p>

                            {halves.map(part => (
                                <p key={part.key} className="text-sm text-gray-800">
                                    <span className="font-medium">{part.taker}</span> takes{' '}
                                    {dayLabel(part.date)}, {part.changed && <ChangedHoursMark className={changedHours.ink} />} {part.when}
                                    <span className="text-muted"> from {part.owner}</span>
                                    {!part.whole && <span className="text-muted"> (part of it)</span>}
                                </p>
                            ))}

                            {/* It should not be possible to be counted and not
                                describable, and if it ever is, saying so beats
                                a card with a heading and nothing under it. */}
                            {halves.length === 0 && (
                                <p className="text-sm text-muted">
                                    The shifts this was about are no longer on the roster.
                                </p>
                            )}

                            {request.message && (
                                <p className="text-sm text-gray-600 mt-2 italic">{request.message}</p>
                            )}

                            {here && (
                                <div className="rounded-lg bg-gray-50 border border-border p-3 mt-3">
                                    <p className="text-xs font-bold text-muted uppercase tracking-wider mb-1.5">
                                        The week, after
                                    </p>
                                    {change.map(row => (
                                        <p key={row.employeeId} className="text-sm flex items-center gap-2">
                                            <span className="font-medium text-gray-800">{nameOf(row.employeeId)}</span>
                                            <span className="ml-auto text-muted">{fmtHours(row.before)}</span>
                                            <span className="text-muted">to</span>
                                            <span className="font-bold text-gray-900">{fmtHours(row.after)}</span>
                                        </p>
                                    ))}
                                    {joined && (
                                        <p className="text-xs text-muted mt-2">
                                            Two shifts end up touching, so they become one and the break is
                                            worked out again for the whole of it.
                                        </p>
                                    )}
                                </div>
                            )}

                            {here && broke.length > 0 && (
                                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 mt-3">
                                    <p className="text-xs font-bold text-amber-800 uppercase tracking-wider mb-1.5">
                                        Problems if approved
                                    </p>
                                    {broke.map((f, i) => (
                                        <p key={i} className="text-sm text-amber-800 flex items-start gap-2">
                                            <span className={`${badge} ${
                                                f.level === 'block' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                                            }`}>
                                                {f.level === 'block' ? 'Has to be fixed' : 'Warning'}
                                            </span>
                                            <span>{f.text}</span>
                                        </p>
                                    ))}
                                </div>
                            )}

                            {here ? (
                                <div className="flex flex-wrap gap-2 mt-3">
                                    <button
                                        type="button"
                                        disabled={saving || stops || moved || outside}
                                        onClick={() => onApprove(request)}
                                        className={rowButton('good')}
                                    >
                                        Approve
                                    </button>
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => onRefuse(request)}
                                        className={rowButton('danger')}
                                    >
                                        Decline
                                    </button>
                                    {moved && (
                                        <span className="text-xs text-red-700 self-center">
                                            One of these shifts now belongs to somebody else, so this cannot
                                            be approved.
                                        </span>
                                    )}
                                    {outside && (
                                        <span className="text-xs text-red-700 self-center">
                                            The hours asked for are no longer within the shift, so this cannot
                                            be approved.
                                        </span>
                                    )}
                                    {stops && (
                                        <span className="text-xs text-red-700 self-center">
                                            Something here stops the week being published, so this cannot
                                            be approved.
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <div className="flex flex-wrap items-center gap-2 mt-3">
                                    {/* Said before the button rather than after
                                        it, because the reason it is not an
                                        Approve is the thing worth reading. */}
                                    <span className="text-sm text-muted">
                                        This is for another week. Open that week to approve or decline it.
                                    </span>
                                    {when && onGoToWeek && (
                                        <button
                                            type="button"
                                            onClick={() => onGoToWeek(when)}
                                            className={rowButton('good')}
                                        >
                                            Open that week
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

            <div className={modalFooter}>
                <button type="button" onClick={onClose} className={secondaryButton}>Close</button>
            </div>
        </Modal>
    )
}
