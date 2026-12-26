import { useState, useEffect, useRef } from 'react'
import TimeField from '@/components/ui/TimeField'
import Modal from '@/components/ui/Modal'
import ModalSection from '@/components/ui/ModalSection'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { useConfirm } from '@/context/confirm'
import { fullDate, shortDate, dayLabel, addDays } from '@/lib/dates'
import { numberField } from '@/lib/numberInput'
import {
    modalFooter, primaryButton, secondaryButton, badge, rowButton, labelClass, fieldClass, hintClass,
} from '@/lib/controlStyles'
import ErrorBanner from '@/components/ui/ErrorBanner'
import Notice from '@/components/ui/Notice'
import {
    ABSENCE_KINDS, kindOf, kindLabel, takesHours, sortAbsences, absenceRange,
    absenceDays, absenceProblem, overlappingAbsence, holidayHoursFor, holidayHoursProblem,
    weeksOfHoliday, weeksLeftWithoutHoliday, removedHoursWords, sharedHolidayWeek,
} from '@/lib/absences'
import { saveHolidayHours } from '@/lib/holidayHours'
import { shiftsHit, asCleared, isPartDay, partWords, partBackwards } from '@/lib/timeOff'
import { aroundTheDay } from '@/lib/timeOptions'
import { useRestaurant } from '@/context/restaurant'
import useDayHours from '@/components/roster/useDayHours'
import { shortTime } from '@/lib/roster'

// The days somebody is not there.
//
// One dialog rather than two, reached from the team list and from the roster
// both. The person is a box in it either way, so opening it off the wrong row
// costs nothing and marking somebody off sick while you are looking at Tuesday
// does not mean leaving the week.
//
// It lists and it edits in the same place, the same as the positions dialog,
// because a list of somebody's time off with no way to fix a typo in it is a
// list you end up keeping somewhere else as well.
//
// It can also open already filled in (his, 17 October): on a day picked off the
// roster, or on one piece of time off tapped there. A day picked off the roster
// starts as a day off, since that is what tapping a single day is usually for.
const EMPTY = { kind: 'holiday', startsOn: '', endsOn: '', note: '', canFrom: '', canTo: '' }

// Short enough to give a box a week, and to count the days of. A year half
// typed into a date box reads as 0002, and counting two thousand years of days
// froze the page.
function sane(startsOn, endsOn) {
    return Date.parse(endsOn || startsOn) - Date.parse(startsOn) <= 366 * 86400000
}

// Everything one person has had off, and what each of their holiday weeks
// pays. All of it rather than the dates on screen: whether a week is left with
// no holiday depends on their other ones right to the ends of that week.
//
// `rows` is null when the hours could not be read, and then none are shown,
// written or removed: blanks must never go over figures nobody saw. The same
// when the time off could not be read.
async function readTimeOff(employeeId) {
    const [off, paid] = await Promise.all([
        supabase.from('absences').select('*').eq('employee_id', employeeId),
        supabase.from('holiday_hours').select('employee_id, week_start, hours').eq('employee_id', employeeId),
    ])
    const failed = off.error || paid.error
    return { employeeId, absences: off.data || [], error: off.error, failed, rows: failed ? null : paid.data || [] }
}

function formFrom(absence) {
    return {
        kind: absence.kind,
        startsOn: absence.starts_on,
        endsOn: absence.ends_on || '',
        note: absence.note || '',
        canFrom: absence.can_work_from ? String(absence.can_work_from).slice(0, 5) : '',
        canTo: absence.can_work_to ? String(absence.can_work_to).slice(0, 5) : '',
    }
}

export default function TimeOffDialog({
    employees, initialEmployeeId, initialDate, initialAbsence, restaurantId, userId, onClose, onChanged, beforeRead,
}) {
    const confirm = useConfirm()
    const [employeeId, setEmployeeId] = useState(
        initialAbsence?.employee_id || initialEmployeeId || employees?.[0]?.id || '',
    )
    const [loaded, setLoaded] = useState(null)
    // The week boxes somebody has typed in, by week start. A week not in here
    // shows what is kept for it.
    const [typed, setTyped] = useState({})
    // Weeks still to be cleared after a save whose hours were refused.
    const [pending, setPending] = useState([])
    const [form, setForm] = useState(() => (initialAbsence
        ? formFrom(initialAbsence)
        : initialDate ? { ...EMPTY, kind: 'day_off', startsOn: initialDate } : EMPTY))
    const [editing, setEditing] = useState(initialAbsence || null)
    const formRef = useRef(null)
    const [saving, setSaving] = useState(false)
    // What they are already on for inside the dates being typed. Only for a new
    // one: editing the dates of something already recorded is a correction, and
    // taking shifts off on a correction would be a surprise.
    const [rosteredShifts, setRosteredShifts] = useState([])
    const [error, setError] = useState('')
    // What has to finish before anything is read: the roster's own save of
    // holiday hours, when this is opened straight from one of its boxes.
    const waitFirst = useRef(beforeRead)

    // The whole of one person's, fetched here rather than handed in.
    //
    // The screens that open this only hold what they need themselves: the
    // roster has the week, the team list has what is coming. Neither is a list
    // somebody can read their own time off out of, and passing down the wrong
    // one would leave last March quietly missing.
    useEffect(() => {
        if (!employeeId) return
        let live = true
        Promise.resolve(waitFirst.current?.()).then(() => readTimeOff(employeeId)).then(read => {
            if (!live) return
            if (read.error) setError(friendlyError(read.error))
            setLoaded(read)
        })
        return () => { live = false }
    }, [employeeId])

    useEffect(() => {
        const from = form.startsOn
        const to = form.endsOn || form.startsOn
        // Nothing to look up, and nothing set either: clearing state here
        // would be a render inside an effect for no gain. Anything left over
        // from a previous set of dates is filtered out below by the dates
        // themselves.
        if (!employeeId || !from || editing) return
        let live = true
        supabase.from('roster_shifts').select('*')
            .eq('employee_id', employeeId)
            .gte('shift_date', from).lte('shift_date', to)
            .order('shift_date').order('starts_at')
            .then(({ data }) => { if (live) setRosteredShifts(data || []) })
        return () => { live = false }
    }, [employeeId, form.startsOn, form.endsOn, editing])

    // Who is picked now, for a reading that comes back after the box has
    // moved on to somebody else.
    const picked = useRef(employeeId)
    useEffect(() => { picked.current = employeeId }, [employeeId])

    // Whoever was picked before is not this one, so their reading is ignored.
    const current = loaded?.employeeId === employeeId ? loaded : null
    const absences = current?.absences || []
    const rows = current?.rows || null
    const mine = sortAbsences(absences)
    const person = employees?.find(e => e.id === employeeId)

    // A reading that fails leaves what was read before on the screen, so a
    // second press still has something to compare what is typed with.
    async function reload() {
        await waitFirst.current?.()
        const read = await readTimeOff(employeeId)
        onChanged?.()
        if (picked.current !== employeeId) return
        if (read.failed) {
            setError(was => [was, friendlyError(read.failed)].filter(Boolean).join(' '))
        }
        setLoaded(was => (read.failed && was?.employeeId === employeeId ? was : read))
    }

    // What has just been written, put into what was read. If reading again
    // fails, a delete or a change of dates still knows what there is.
    function took({ row, gone, weeks = [] }) {
        setLoaded(was => {
            if (was?.employeeId !== employeeId) return was
            const others = was.absences.filter(a => a.id !== gone && a.id !== row?.id)
            const written = new Set(weeks.map(w => w.weekStart))
            return {
                ...was,
                absences: row ? [...others, row] : others,
                rows: was.rows && [
                    ...was.rows.filter(r => !written.has(r.week_start)),
                    ...weeks.filter(w => w.hours !== '')
                        .map(w => ({ employee_id: employeeId, week_start: w.weekStart, hours: Number(w.hours) })),
                ],
            }
        })
    }

    const change = (field, value) => setForm(f => ({ ...f, [field]: value }))

    // A part day's hours offered from two hours before that day's opening to
    // two after its closing (his, 1 November 2026), the restaurant on screen
    // being the one the dialog is about.
    const activeRestaurant = useRestaurant()?.activeRestaurant
    const oneDay = form.startsOn && (!form.endsOn || form.endsOn === form.startsOn) ? form.startsOn : null
    const within = aroundTheDay(useDayHours(activeRestaurant?.id === restaurantId ? activeRestaurant : null, oneDay))

    // The one thing absenceProblem cannot know about, since it has never had to
    // think about hours. An end before a start is the only way to get these two
    // wrong; leaving both empty is a whole day and is the ordinary case.
    const hoursProblem = partBackwards(form.canFrom, form.canTo, within?.from)
        ? 'The end is before the start.'
        : null
    const dateProblem = absenceProblem({ ...form, employeeId })

    // Hours only pay once the holiday is approved, and a row of them pays
    // whatever the holiday's status, so none are offered before then.
    const approved = !editing?.status || editing.status === 'approved'
    const payable = takesHours(form.kind) && approved
    const tooLong = !dateProblem && !sane(form.startsOn, form.endsOn)
    const weeks = payable && rows && !dateProblem && !tooLong
        ? weeksOfHoliday(form.startsOn, form.endsOn)
        : []

    const kept = weekStart => holidayHoursFor(rows, employeeId, weekStart)
    // The weeks the holiday being edited already had. A change of dates adds
    // others, and only those are filled in from the rest.
    const had = new Set(editing && takesHours(editing.kind) && sane(editing.starts_on, editing.ends_on)
        ? weeksOfHoliday(editing.starts_on, editing.ends_on).map(w => w.weekStart)
        : [])
    const known = weekStart => typed[weekStart] ?? (kept(weekStart) === null ? null : String(kept(weekStart)))
    const others = weeks
        .filter(w => known(w.weekStart) !== null || had.has(w.weekStart))
        .map(w => known(w.weekStart) ?? '')
    const shared = others.length && others.every(v => v === others[0]) ? others[0] : ''
    const hoursIn = weekStart => known(weekStart) ?? (had.has(weekStart) ? '' : shared)
    const values = weeks.map(w => hoursIn(w.weekStart))
    const same = values.every(v => v === values[0])
    const each = same ? values[0] ?? '' : ''

    // With the hours unread there is no saying which a change would leave
    // behind, so the days and the kind of a holiday stay as they are.
    const unreadProblem = current && !rows && editing && takesHours(editing.kind) && approved
        && (form.kind !== editing.kind || form.startsOn !== editing.starts_on
            || (form.endsOn || form.startsOn) !== (editing.ends_on || editing.starts_on))
        ? 'The holiday hours could not be read, so the kind and the days cannot change. Close this and open it again.'
        : null

    const problem = unreadProblem || dateProblem || hoursProblem || values.map(holidayHoursProblem).find(Boolean) || null
    // Saving before the hours are read would leave them out, and skip the
    // question about the ones a change takes away.
    const waiting = !current && (takesHours(form.kind) || takesHours(editing?.kind || 'day_off'))

    // Every box is set down as it reads now, so typing in one week's box never
    // moves another week's figure.
    const onScreen = () => Object.fromEntries(weeks.map(w => [w.weekStart, hoursIn(w.weekStart)]))
    const typeWeek = (weekStart, value) => setTyped(was => ({ ...was, ...onScreen(), [weekStart]: value }))
    const typeEach = value => setTyped(was => ({
        ...was, ...Object.fromEntries(weeks.map(w => [w.weekStart, value])),
    }))

    // Only the weeks whose figure is not the one that was read, so opening a
    // holiday to change its note writes no hours at all.
    function changedWeeks() {
        return weeks
            .map(w => ({ weekStart: w.weekStart, hours: hoursIn(w.weekStart) }))
            .filter(w => (w.hours === ''
                ? kept(w.weekStart) !== null
                : kept(w.weekStart) === null || Number(w.hours) !== kept(w.weekStart)))
    }

    // The weeks with hours that this save would leave with no approved holiday.
    function weeksToClear() {
        if (!rows) return []
        const dropped = editing
            ? weeksLeftWithoutHoliday(absences, editing, { ...editing, ...toRow() })
            : []
        const inBoxes = new Set(weeks.map(w => w.weekStart))
        return [...new Set([...dropped, ...pending])]
            .filter(w => !inBoxes.has(w) && kept(w) !== null)
    }

    // The figures under a holiday in the list, as the weeks have them. Weeks
    // that differ get a line each.
    function holidayWords(absence) {
        if (!rows || !takesHours(absence.kind) || absence.status !== 'approved') return null
        if (!sane(absence.starts_on, absence.ends_on)) return null
        const figures = weeksOfHoliday(absence.starts_on, absence.ends_on)
            .map(w => ({ weekStart: w.weekStart, hours: holidayHoursFor(rows, absence.employee_id, w.weekStart) }))
        if (figures.every(f => f.hours === null)) return 'No hours yet'
        const shared = f => sharedHolidayWeek(absences, absence.employee_id, f.weekStart, absence.id)
        const both = figures.some(shared)
        if (both && figures.length === 1) {
            return `${figures[0].hours.toFixed(2)} hours for the week, shared with another holiday`
        }
        if (!both && figures.every(f => f.hours === figures[0].hours)) {
            return `${figures[0].hours.toFixed(2)} hours${figures.length > 1 ? ' each week' : ''}`
        }
        return figures
            .map(f => `Week of ${shortDate(f.weekStart)}: ${f.hours === null ? 'no hours yet' : `${f.hours.toFixed(2)} hours`}`
                + (shared(f) ? ', shared with another holiday' : ''))
            .join('\n')
    }

    const weekWords = weekStart => `${dayLabel(weekStart)} to ${dayLabel(addDays(weekStart, 6))}`
    const sharedWeek = weekStart => sharedHolidayWeek(absences, employeeId, weekStart, editing?.id)
    const sharedHint = 'Shared with another holiday: one figure for the whole week.'

    function startAgain() {
        setTyped({})
        setPending([])
    }

    // Only worth saying while it is being typed. Two overlapping is usually
    // somebody going sick in the middle of a holiday, which is two true things,
    // so it is a note rather than a refusal.
    const clash = !problem && overlappingAbsence(absences, {
        id: editing?.id,
        employee_id: employeeId,
        starts_on: form.startsOn,
        ends_on: form.endsOn || form.startsOn,
    })

    function openNew() {
        setError('')
        setEditing(null)
        setForm(EMPTY)
        startAgain()
    }

    // Pressing Edit down in the list fills the form, and the form is at the top
    // of the dialog. On a phone that is off the screen, so the press read as
    // having done nothing at all: he pressed it, saw no change, and assumed it
    // was broken.
    //
    // So the form is brought to him. The heading says which entry it is holding
    // as well, because a form that quietly swapped from adding to changing is
    // the other half of the same confusion.
    function openEdit(absence) {
        setError('')
        setEditing(absence)
        setEmployeeId(absence.employee_id)
        formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        setForm(formFrom(absence))
        startAgain()
    }

    // Part of a day only makes sense on one date, so the fields for it only
    // appear on one date and what they hold is only saved on one date.
    const onePart = !!form.startsOn && (!form.endsOn || form.endsOn === form.startsOn)

    function toRow() {
        return {
            employee_id: employeeId,
            kind: form.kind,
            starts_on: form.startsOn,
            // A single day carries the same date at both ends rather than a
            // gap, so every question about a stretch is asked the same way
            // whatever its length.
            ends_on: form.endsOn || form.startsOn,
            note: form.note.trim() || null,
            // The hours they can still work, which is what makes this part of a
            // day rather than the whole of it. Stored that way round because it
            // is the way somebody says it out loud: not "away from three" but
            // "can work until three".
            //
            // Only on one date. A part day across a fortnight means nothing,
            // and cleared rather than left behind when the dates are widened,
            // or a stretch would quietly carry hours nobody can see.
            can_work_from: onePart ? (form.canFrom || null) : null,
            can_work_to: onePart ? (form.canTo || null) : null,
        }
    }

    // What this would take off the roster.
    //
    // Somebody going off sick empties a day by force, and it empties today,
    // which is worse than a holiday six weeks out. So typing one in asks the
    // same question an approved holiday does, and leaves the same note behind.
    const clashing = !editing && form.startsOn
        ? shiftsHit({ ...toRow(), employee_id: employeeId }, rosteredShifts)
        : []

    async function save(e, freeing = false) {
        e.preventDefault()
        if (problem || waiting) return

        const changed = changedWeeks()
        const cleared = weeksToClear()
        if (cleared.length > 0) {
            const ok = await confirm({
                title: 'Remove these holiday hours?',
                message: removedHoursWords(rows, employeeId, cleared),
                confirmLabel: 'Save and remove',
                tone: 'danger',
            })
            if (!ok) return
        }

        setSaving(true)
        setError('')

        const clearing = freeing ? clashing : []

        // The time off first, carrying what it takes off, and the shifts only
        // once that is written. The other way round, a save that failed left
        // the shifts gone and nothing saying what they had been, so the week
        // could not ask for cover. The new row is kept, see below.
        const { data: saved, error: err } = editing
            ? await supabase.from('absences').update(toRow()).eq('id', editing.id)
            : await supabase.from('absences').insert({
                ...toRow(),
                restaurant_id: restaurantId,
                // A manager typing it in is the approval. Somebody asking for
                // their own arrives as requested and is answered on the roster.
                status: 'approved',
                created_by: userId,
                cleared_shifts: clearing.length > 0 ? clearing.map(asCleared) : null,
            }).select().single()

        if (err) { setSaving(false); setError(friendlyError(err)); return }

        const failures = []

        const writes = [...changed, ...cleared.map(weekStart => ({ weekStart, hours: '' }))]
        const hoursErr = writes.length > 0
            ? await saveHolidayHours({ restaurantId, employeeId, weeks: writes })
            : null
        if (hoursErr) failures.push(`Saved, but the holiday hours were not. Press Save again. ${friendlyError(hoursErr)}`)

        // If this fails the time off is still right and the shifts are still
        // there, and the roster warns about a shift on a day somebody is away,
        // so nothing is lost or hidden.
        if (clearing.length > 0) {
            const { error: delErr } = await supabase.from('roster_shifts')
                .delete().in('id', clearing.map(x => x.id))
            if (delErr) {
                failures.push(`Saved, but the shifts are still on the roster. Remove them there. ${friendlyError(delErr)}`)
            }
        }

        setSaving(false)
        took({ row: saved || { ...editing, ...toRow() }, weeks: hoursErr ? [] : writes })

        // The form then holds the row it just wrote, as if Edit had been
        // pressed on it. Left as a new one, with the button to free the day
        // still on it, pressing again after the error wrote the same time off
        // a second time.
        if (failures.length > 0) {
            setEditing(saved || { ...editing, ...toRow() })
            // Once the row holds the new dates, the weeks it dropped can no
            // longer be worked out from it, so they are remembered.
            // And every box is set down as it reads, since a week filled in from
            // the others would now count as one that was already there.
            if (hoursErr) {
                setPending(cleared)
                setTyped(was => ({ ...was, ...onScreen() }))
            }
            setError(failures.join(' '))
            reload()
            return
        }

        openNew()
        reload()
    }

    async function remove(absence) {
        // Deleted without seeing them, its hours would go on being paid with no
        // holiday to show for them.
        const counts = takesHours(absence.kind) && (!absence.status || absence.status === 'approved')
        if (counts && !rows) {
            setError('The holiday hours could not be read, so this holiday cannot be deleted. Close this and open it again.')
            return
        }
        const gone = rows
            ? weeksLeftWithoutHoliday(absences, absence)
                .filter(w => holidayHoursFor(rows, absence.employee_id, w) !== null)
            : []
        const hoursWords = removedHoursWords(rows, absence.employee_id, gone)

        const ok = await confirm({
            title: 'Delete this time off?',
            message: `${kindLabel(absence.kind)}, ${absenceRange(absence, fullDate)}. Only delete time off that was entered by mistake. Time off that has already happened should stay on record.`
                + (hoursWords ? ` ${hoursWords}` : ''),
            confirmLabel: 'Delete',
            tone: 'danger',
        })
        if (!ok) return

        setSaving(true)
        const { error: err } = await supabase.from('absences').delete().eq('id', absence.id)
        if (err) { setSaving(false); setError(friendlyError(err)); return }
        if (editing?.id === absence.id) openNew()
        took({ gone: absence.id })

        if (gone.length > 0) {
            const hoursErr = await saveHolidayHours({
                restaurantId,
                employeeId: absence.employee_id,
                weeks: gone.map(weekStart => ({ weekStart, hours: '' })),
            })
            if (hoursErr) {
                setError('The time off is deleted, but its holiday hours are still saved. '
                    + `Remove them in the roster's Holiday column. ${friendlyError(hoursErr)}`)
            } else {
                took({ gone: absence.id, weeks: gone.map(weekStart => ({ weekStart, hours: '' })) })
            }
        }
        setSaving(false)
        reload()
    }

    return (
        <Modal title="Time off" onClose={onClose} width="max-w-2xl">
            <ModalSection title="Who">
                <select
                    value={employeeId}
                    onChange={e => { setEmployeeId(e.target.value); setEditing(null); setError(''); startAgain() }}
                    disabled={saving}
                    className={fieldClass}
                >
                    {(employees || []).map(e => (
                        <option key={e.id} value={e.id}>{e.full_name}</option>
                    ))}
                </select>
            </ModalSection>

            <div ref={formRef}>
            <ModalSection
                title={editing
                    ? `Change the ${kindLabel(editing.kind).toLowerCase()} on ${absenceRange(editing, shortDate)}`
                    : 'Add time off'}
            >
                <form onSubmit={save}>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                        <div className="sm:col-span-1">
                            <label className={labelClass}>What it is</label>
                            <select
                                value={form.kind}
                                onChange={e => change('kind', e.target.value)}
                                className={fieldClass}
                            >
                                {ABSENCE_KINDS.map(k => (
                                    <option key={k.value} value={k.value}>{k.pickerLabel || k.label}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className={labelClass}>First day</label>
                            <input
                                type="date"
                                value={form.startsOn}
                                onChange={e => change('startsOn', e.target.value)}
                                className={fieldClass}
                            />
                        </div>
                        <div>
                            <label className={labelClass}>Last day</label>
                            <input
                                type="date"
                                value={form.endsOn}
                                onChange={e => change('endsOn', e.target.value)}
                                className={fieldClass}
                            />
                            <p className={hintClass}>
                                Leave it empty for a single day.
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {/* Part of a day rather than the whole of it.
                            "Leaving at three on Tuesday" and "starting at one"
                            had nowhere to go before this: a whole day off says
                            too much, and changing their availability says it
                            about every Tuesday there will ever be.

                            Stored as the hours they can still work, because
                            that is the way it gets said out loud, and it is the
                            way the staff form asks it too, so both write the
                            same thing.

                            Not tied to a day off. Somebody going home sick at
                            three is the same shape and worth having properly. */}
                        {onePart && (
                            <div className="sm:col-span-3">
                                <label className={labelClass}>Only part of the day, optional</label>
                                <div className="flex items-center gap-2">
                                    <TimeField
                                        value={form.canFrom}
                                        onChange={v => change("canFrom", v)}
                                        allowEmpty
                                        within={within}
                                        placeholder="Opening"
                                        aria-label="Can work from"
                                        />
                                    <span className="text-xs text-muted flex-shrink-0">to</span>
                                    <TimeField
                                        value={form.canTo}
                                        onChange={v => change("canTo", v)}
                                        allowEmpty
                                        within={within}
                                        placeholder="Closing"
                                        aria-label="Can work until"
                                        />
                                </div>
                                <p className={hintClass}>
                                    The hours they can still work. Leave both empty for the whole day,
                                    or fill one in for somebody leaving early or starting late.
                                </p>
                            </div>
                        )}

                        {/* Hours only on a holiday, a box for each Sunday to
                            Saturday week it touches, and typed rather than
                            worked out. They come off the payslip, because a
                            rostered week and a paid week are different numbers
                            and will stay different until the till can say what
                            somebody actually worked. */}
                        {(takesHours(form.kind) || (current?.failed && editing && takesHours(editing.kind))) && (
                            <div className="sm:col-span-3">
                                {!approved ? (
                                    <p className={hintClass}>Hours can be typed once the holiday is approved.</p>
                                ) : current?.failed ? (
                                    <ErrorBanner>
                                        The holiday hours could not be read, so none are shown or changed.
                                        Close this and open it again to try once more.
                                    </ErrorBanner>
                                ) : !current ? (
                                    <p className={hintClass}>Reading the hours...</p>
                                ) : weeks.length === 0 ? (
                                    <p className={hintClass}>
                                        {tooLong
                                            ? 'Hours can be typed for up to a year at a time.'
                                            : 'Put the days in to type the hours, a box for each week.'}
                                    </p>
                                ) : weeks.length === 1 ? (
                                    <>
                                        <label className={labelClass} htmlFor="hours-week">
                                            Hours, {weekWords(weeks[0].weekStart)}
                                        </label>
                                        <div className="sm:w-40">
                                            <input
                                                id="hours-week"
                                                {...numberField({
                                                    value: values[0],
                                                    onChange: v => typeWeek(weeks[0].weekStart, v),
                                                    decimals: 2,
                                                })}
                                                className={`${fieldClass} text-right`}
                                                placeholder="0.00"
                                            />
                                        </div>
                                        {sharedWeek(weeks[0].weekStart) && <p className={hintClass}>{sharedHint}</p>}
                                    </>
                                ) : (
                                    <>
                                        <label className={labelClass} htmlFor="hours-each">Hours each week</label>
                                        <div className="sm:w-40">
                                            <input
                                                id="hours-each"
                                                {...numberField({ value: each, onChange: typeEach, decimals: 2 })}
                                                className={`${fieldClass} text-right`}
                                                placeholder={same ? '0.00' : 'Varies'}
                                            />
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mt-3">
                                            {weeks.map((w, i) => (
                                                <div key={w.weekStart} className="flex items-center justify-between gap-3">
                                                    <label className="min-w-0" htmlFor={`hours-${w.weekStart}`}>
                                                        <span className="block text-sm text-gray-900">{weekWords(w.weekStart)}</span>
                                                        <span className="block text-xs text-muted">
                                                            {w.days} {w.days === 1 ? 'day' : 'days'} off
                                                        </span>
                                                        {sharedWeek(w.weekStart) && (
                                                            <span className="block text-xs text-muted">{sharedHint}</span>
                                                        )}
                                                    </label>
                                                    <div className="w-24 flex-shrink-0">
                                                        <input
                                                            id={`hours-${w.weekStart}`}
                                                            {...numberField({
                                                                value: values[i],
                                                                onChange: v => typeWeek(w.weekStart, v),
                                                                decimals: 2,
                                                            })}
                                                            className={`${fieldClass} text-right`}
                                                            placeholder="0.00"
                                                        />
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </>
                                )}
                                {weeks.length > 0 && (
                                    <p className={hintClass}>
                                        Copy this from the payslip. The Hub does not track holiday allowance.
                                    </p>
                                )}
                            </div>
                        )}

                        <div className="sm:col-span-3">
                            <label className={labelClass}>Note</label>
                            <input
                                type="text"
                                value={form.note}
                                onChange={e => change('note', e.target.value)}
                                className={fieldClass}
                                placeholder="Optional note"
                            />
                        </div>
                    </div>

                    {clash && (
                        <p className="text-xs text-amber-700 mt-3">
                            {person?.full_name} already has {kindLabel(clash.kind).toLowerCase()} down for
                            {' '}{absenceRange(clash, fullDate)}. That is fine if they went sick during a
                            holiday. Check it is not the same time off entered twice.
                        </p>
                    )}

                    {/* What is wrong with what is typed, as it is typed, and
                        apart from a save that failed, which is the alert. */}
                    {problem && <p className="text-sm text-red-700 mt-3">{problem}</p>}
                    <ErrorBanner className="mt-3">{error}</ErrorBanner>

                    {/* What this empties. Somebody going off sick this morning
                        is the case that matters: the shifts are already out and
                        somebody has to cover them. */}
                    {!problem && clashing.length > 0 && (
                        <Notice tone="urgent" className="mt-3">
                            <p className="font-semibold">
                                {person?.full_name || 'They'} {person?.full_name ? 'has' : 'have'} {clashing.length}{' '}
                                {clashing.length === 1 ? 'shift' : 'shifts'} on these days
                            </p>
                            <ul className="text-xs text-red-700 mt-1 space-y-0.5">
                                {clashing.map(x => (
                                    <li key={x.id}>
                                        {dayLabel(x.shift_date)},{' '}
                                        {shortTime(x.starts_at)} to {shortTime(x.ends_at)}
                                    </li>
                                ))}
                            </ul>
                        </Notice>
                    )}

                    <div className="flex flex-wrap gap-2 mt-4">
                        <button
                            type="submit"
                            disabled={saving || !!problem || waiting}
                            className={primaryButton('lg')}
                        >
                            {saving ? 'Saving...' : editing ? 'Save' : clashing.length > 0 ? 'Add and keep shifts' : 'Add time off'}
                        </button>
                        {!editing && clashing.length > 0 && (
                            <button
                                type="button"
                                onClick={e => save(e, true)}
                                disabled={saving || !!problem || waiting}
                                className={primaryButton('lg', 'good')}
                            >
                                Add and remove {clashing.length === 1 ? '1 shift' : `${clashing.length} shifts`}
                            </button>
                        )}
                        {editing && (
                            <button type="button" onClick={openNew} disabled={saving} className={secondaryButton}>
                                Add a new one instead
                            </button>
                        )}
                    </div>
                </form>
            </ModalSection>
            </div>

            <ModalSection title={person ? `${person.full_name}'s time off` : 'Time off'}>
                {!current ? (
                    <p className="text-sm text-muted">Reading...</p>
                ) : mine.length === 0 ? (
                    <p className="text-sm text-muted italic">Nothing recorded.</p>
                ) : (
                    <div className="divide-y divide-border">
                        {mine.map(absence => {
                            const kind = kindOf(absence.kind)
                            const days = absenceDays(absence)
                            const paid = holidayWords(absence)
                            return (
                                <div key={absence.id} className="py-2.5 flex flex-wrap items-center gap-3">
                                    <span
                                        className="w-1.5 h-8 rounded-full flex-shrink-0"
                                        style={{ backgroundColor: kind.colour }}
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-medium text-gray-900">
                                            {kind.label}
                                            {/* Otherwise a day off where they
                                                work the morning reads exactly
                                                like a day off where they do
                                                not, and the only way to tell
                                                would be to open it. */}
                                            {isPartDay(absence) && (
                                                <span className="font-normal text-amber-700">
                                                    {' '}· {partWords(absence)}
                                                </span>
                                            )}
                                        </span>
                                        <span className="block text-xs text-muted">
                                            {absenceRange(absence, fullDate)}
                                            {' · '}{days} {days === 1 ? 'day' : 'days'}
                                            {absence.note ? ` · ${absence.note}` : ''}
                                        </span>
                                        {paid && (
                                            <span className={`block text-xs font-semibold whitespace-pre-line ${paid === 'No hours yet' ? 'text-accent-ink' : 'text-gray-700'}`}>
                                                {paid}
                                            </span>
                                        )}
                                    </span>
                                    {absence.status !== 'approved' && (
                                        <span className={`${badge} bg-amber-50 text-amber-700 capitalize`}>
                                            {absence.status}
                                        </span>
                                    )}
                                    <span className="flex gap-3 text-sm">
                                        <button
                                            type="button"
                                            onClick={() => openEdit(absence)}
                                            disabled={saving}
                                            className={rowButton('edit')}
                                        >
                                            Edit
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => remove(absence)}
                                            disabled={saving}
                                            className={rowButton('danger')}
                                        >
                                            Delete
                                        </button>
                                    </span>
                                </div>
                            )
                        })}
                    </div>
                )}
            </ModalSection>

            <div className={modalFooter}>
                <button type="button" onClick={onClose} className={secondaryButton}>
                    Done
                </button>
            </div>
        </Modal>
    )
}
