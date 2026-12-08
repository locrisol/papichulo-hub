import { useState, useEffect } from 'react'
import ClockField from '@/components/ui/ClockField'
import ErrorBanner from '@/components/ui/ErrorBanner'
import Modal from '@/components/ui/Modal'
import ModalSection from '@/components/ui/ModalSection'
import { useSaveOnce } from '@/components/ui/useSaveOnce'
import { useAuth } from '@/context/auth'
import { useRestaurant } from '@/context/restaurant'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { todayISO, dayLabel } from '@/lib/dates'
import { hoursForDate } from '@/lib/roster'
import { BANK_HOLIDAY_INK } from '@/lib/bankHolidays'
import {
    comingUp, datesInRun, entryWords, replacedBy, replacedWords, runProblem, runWords, TIMES_PROBLEM,
    loadDayNotes, shiftCounts, saveRun, saveBackToNormal,
} from '@/lib/specialDays'
import {
    fieldClass, hintClass, labelClass, modalFooter, primaryButton, removeButton,
    segmentButton, segmentTrack,
} from '@/lib/controlStyles'

// Days that are not like the others, all in one place.
//
// Christmas used to be five separate trips into roster weeks, one day at a time,
// and nothing listed the days that already differed. This sets a run of days at
// once and shows what is coming up. It writes the same rows the roster's day
// Options does, so the roster, the staff screens, sales and the reports already
// agree with it, and Options on a day still works.
//
// A public holiday nobody has set is listed too, with the hours it will open on.
// Left alone it is open, so the list is as much for spotting Christmas Day still
// on bank holiday hours as for the days somebody changed.

const EMPTY_FORM = { from: '', to: '', kind: 'closed', opensAt: '', closesAt: '' }

// onChanged is told whenever a write has landed, so a screen showing these days
// can read them again. A dialog opened only to look calls nothing.
export default function SpecialDaysModal({ onClose, onChanged }) {
    const { user } = useAuth()
    const { activeRestaurant } = useRestaurant()
    const restaurantId = activeRestaurant?.id
    const openingHours = activeRestaurant?.opening_hours

    const [notes, setNotes] = useState([])
    const [counts, setCounts] = useState({})
    const [error, setError] = useState('')
    const [form, setForm] = useState(EMPTY_FORM)
    // One write at a time, add or remove. A second tap on a slow phone would
    // otherwise send the run again.
    const [saving, once] = useSaveOnce()

    const today = todayISO()
    const set = (field, value) => setForm(f => ({ ...f, [field]: value }))

    // Read again whenever something is written. Kept as a counter rather than
    // a function called by hand, so the read lives in the one effect.
    const [reload, setReload] = useState(0)
    // Which read the list on screen came from. Until the one asked for lands,
    // the list is out of date, and Add and the × wait: a × pressed on a day
    // closed a moment ago was working from the row as it was before.
    const [readFor, setReadFor] = useState(-1)
    const loading = readFor < 0
    const stale = readFor !== reload

    useEffect(() => {
        if (!restaurantId) return
        let live = true
        const asked = reload
        async function load() {
            const { notes: rows, error: e1 } = await loadDayNotes(supabase, restaurantId, todayISO())
            if (!live) return
            if (e1) { setError(friendlyError(e1)); setReadFor(asked); return }

            // The shifts only matter on a day that is closed. A closed day with
            // people still on the roster is the thing to notice.
            const closed = rows.filter(n => n.is_closed).map(n => n.note_date)
            const { counts: found, error: e2 } = await shiftCounts(supabase, restaurantId, closed)
            if (!live) return

            setNotes(rows)
            setCounts(found)
            if (e2) setError(friendlyError(e2))
            setReadFor(asked)
        }
        load()
        return () => { live = false }
    }, [restaurantId, reload])

    const run = {
        from: form.from,
        to: form.to,
        closed: form.kind === 'closed',
        opensAt: form.opensAt,
        closesAt: form.closesAt,
    }
    const problem = runProblem(run, today)

    // A blank form is not a mistake. Nothing is said until there is a day, and
    // the times are not asked for until one of them has been touched.
    const quiet = !form.from || (problem === TIMES_PROBLEM && !form.opensAt && !form.closesAt)
    const dates = problem ? [] : datesInRun(form.from, form.to)
    const replaced = replacedBy(notes, dates, openingHours)
    // What the first day would open on without this: the usual weekday, or the
    // bank holiday hours on a public holiday or a day ticked to run on them.
    // Not the hours already set on it, since those are what is being replaced.
    const fromNote = notes.find(n => n.note_date === form.from)
    const usual = form.from
        ? hoursForDate(openingHours, { is_bank_holiday: !!fromNote?.is_bank_holiday }, form.from)
        : null

    async function add() {
        if (problem || stale) return
        await once(async () => {
            setError('')
            const { error: err, saved } = await saveRun(supabase, { restaurantId, userId: user?.id, notes, run })
            // Read again whenever the days were written, even if the sales side
            // then failed, so the list shows what is really there.
            if (saved) { setReload(n => n + 1); onChanged?.() }
            if (err) {
                setError(saved
                    ? `The days are saved, but their sales days could not be updated to match. Press Add again to try once more. ${friendlyError(err)}`
                    : friendlyError(err))
                return
            }
            setForm(EMPTY_FORM)
        })
    }

    async function backToNormal(entry) {
        const note = notes.find(n => n.id === entry.id)
        if (!note || stale) return
        await once(async () => {
            setError('')
            const { error: err, saved } = await saveBackToNormal(supabase, { restaurantId, userId: user?.id, note })
            if (saved) { setReload(n => n + 1); onChanged?.() }
            if (err) {
                setError(saved
                    ? `${dayLabel(note.note_date)} is back to normal, but its sales day could not be marked open. ${friendlyError(err)}`
                    : friendlyError(err))
            }
        })
    }

    const entries = comingUp(notes, openingHours, today)

    // Closing waits for a write in flight. Closed mid-save, a late error would
    // have nowhere to show, and a screen that reads again when this closes
    // (Restaurant settings) would read before the write landed.
    const closeUnlessSaving = () => { if (!saving) onClose() }

    return (
        <Modal title="Special days" onClose={closeUnlessSaving} width="max-w-2xl">
            <div>
                {error && <ErrorBanner className="mx-6 mt-4">{error}</ErrorBanner>}

                <ModalSection
                    title="Add days"
                    description="For Christmas, a late night, or a day closed for works. It replaces the usual hours on the days you choose."
                >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                        <div>
                            <label className={labelClass} htmlFor="special-from">First day</label>
                            <input
                                id="special-from"
                                type="date"
                                value={form.from}
                                min={today}
                                onChange={e => set('from', e.target.value)}
                                className={fieldClass}
                            />
                        </div>
                        <div>
                            <label className={labelClass} htmlFor="special-to">Last day</label>
                            <input
                                id="special-to"
                                type="date"
                                value={form.to}
                                min={form.from || today}
                                onChange={e => set('to', e.target.value)}
                                className={fieldClass}
                            />
                            <p className={hintClass}>Leave it empty for one day.</p>
                        </div>
                    </div>

                    <div className={`${segmentTrack} mb-4`} role="group" aria-label="What happens on these days">
                        {[['closed', 'Closed all day'], ['hours', 'Different hours']].map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                onClick={() => set('kind', value)}
                                aria-pressed={form.kind === value}
                                className={segmentButton(form.kind === value, true)}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    {form.kind === 'hours' && (
                        <div className="mb-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className={labelClass} htmlFor="special-opens">Opens at</label>
                                    <ClockField
                                        id="special-opens"
                                        value={form.opensAt}
                                        onChange={v => set('opensAt', v)}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass} htmlFor="special-closes">Closes at</label>
                                    <ClockField
                                        id="special-closes"
                                        value={form.closesAt}
                                        onChange={v => set('closesAt', v)}
                                    />
                                </div>
                            </div>
                            {usual && (
                                <p className={hintClass}>
                                    {dayLabel(form.from)} would otherwise open {usual.open} to {usual.close}.
                                </p>
                            )}
                        </div>
                    )}

                    {problem && !quiet && <ErrorBanner className="mb-4">{problem}</ErrorBanner>}

                    {dates.length > 0 && (
                        <div className="text-sm text-gray-900 mb-4 space-y-1">
                            <p>{runWords(dates)}</p>
                            {replaced.length > 0 && <p>{replacedWords(replaced)}</p>}
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={add}
                        disabled={saving || stale || !!problem}
                        className={primaryButton()}
                    >
                        {saving ? 'Saving...' : 'Add'}
                    </button>
                </ModalSection>

                <ModalSection
                    title="Coming up"
                    description="The days set from today, and the public holidays in the next eight weeks. A holiday that is not set opens on the hours shown."
                >
                    {loading ? (
                        <p className="text-sm text-muted">Loading...</p>
                    ) : entries.length === 0 ? (
                        <p className="text-sm text-muted">
                            Nothing is set, and no public holiday is coming up in the next eight weeks.
                        </p>
                    ) : (
                        <ul className="divide-y divide-border">
                            {entries.map(entry => (
                                <li key={entry.date} className="py-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                                    {/* A real minimum, so on a phone the hours drop
                                        under the date rather than squeezing it to a
                                        word a line. */}
                                    <div className="min-w-32 flex-1">
                                        <p className="text-sm font-semibold text-gray-900">{dayLabel(entry.date)}</p>
                                        {entry.holiday && (
                                            <p className="text-xs font-semibold" style={{ color: BANK_HOLIDAY_INK }}>
                                                {entry.holiday}
                                            </p>
                                        )}
                                        {entry.label && (
                                            <p className="text-xs text-muted">{entry.label}</p>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <span className={`text-sm ${
                                            entry.closed
                                                ? 'font-semibold text-red-700'
                                                : entry.set ? 'text-gray-900' : 'text-muted'
                                        }`}>
                                            {entryWords(entry)}
                                        </span>
                                        {entry.set && (
                                            <button
                                                type="button"
                                                onClick={() => backToNormal(entry)}
                                                disabled={saving || stale}
                                                aria-label={`Back to normal, ${dayLabel(entry.date)}`}
                                                title="Back to normal"
                                                className={removeButton}
                                            >
                                                ×
                                            </button>
                                        )}
                                    </div>

                                    {entry.closed && counts[entry.date] > 0 && (
                                        <p className="w-full text-xs font-medium text-amber-800">
                                            {counts[entry.date] === 1
                                                ? '1 shift is on the roster that day.'
                                                : `${counts[entry.date]} shifts are on the roster that day.`}
                                        </p>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </ModalSection>

                <div className={modalFooter}>
                    <button type="button" onClick={closeUnlessSaving} disabled={saving} className={primaryButton()}>
                        Done
                    </button>
                </div>
            </div>
        </Modal>
    )
}
