import { useState } from 'react'
import TimeField from '@/components/ui/TimeField'
import Modal from '@/components/ui/Modal'
import { supabase } from '@/lib/supabase'
import { useRestaurant } from '@/context/restaurant'
import { friendlyError } from '@/lib/errors'
import { BANK_HOLIDAY } from '@/lib/roster'
import { WEEKDAY_NAMES } from '@/lib/dates'
import { modalFooter, removeButton, primaryButton, secondaryButton, rowButton, checkbox } from '@/lib/controlStyles'
import ModalSection from '@/components/ui/ModalSection'
import ErrorBanner from '@/components/ui/ErrorBanner'

// When the store is usually open.
//
// This is not decoration and it is not for customers. The roster reads it to
// decide two things it cannot work out any other way: a shift starting before
// these hours is somebody letting themselves into a dark building, and a shift
// running past them is the one that prints as "Closing" rather than as a time
// somebody could pack up on.
//
// Every weekday has to be answered: either its opening and closing times, or
// "Closed every week", and Save waits until all seven are. A day left empty used
// to mean the store does not normally open, which could not be told apart from a
// day nobody had got to, so the roster could not say whether a one off opening
// was unusual. A closed day is stored as { closed: true } under its weekday.
//
// This is the usual week plus one set of bank holiday hours, since every bank
// holiday opens the same here and a date somebody has to remember to fill in
// each August is a date that gets forgotten. A single day that is not like the
// others, a late night for a concert or an early close for renovations, is not
// set here. It is set under Special days in Restaurant settings, which takes a
// run of days at once and lists what is coming up, or on the roster against that
// day through its Options. Both write the same rows.
export default function OpeningHoursModal({ onClose }) {
    const { activeRestaurant, setActiveRestaurant } = useRestaurant()

    const [hours, setHours] = useState(() => {
        const stored = activeRestaurant?.opening_hours || {}
        return WEEKDAY_NAMES.map((_, i) => ({
            open: stored[String(i)]?.open || '',
            close: stored[String(i)]?.close || '',
            closed: stored[String(i)]?.closed === true,
        }))
    })
    // One setting for every bank holiday rather than a date to fill in each
    // August, because they all open the same here. A day ticked as a bank
    // holiday on the roster picks these up on its own.
    const [bank, setBank] = useState(() => ({
        open: activeRestaurant?.opening_hours?.[BANK_HOLIDAY]?.open || '',
        close: activeRestaurant?.opening_hours?.[BANK_HOLIDAY]?.close || '',
    }))

    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    function set(index, field, value) {
        setHours(prev => prev.map((d, i) => (i === index ? { ...d, [field]: value } : d)))
    }

    // Copying the first day that has hours down the week. Most restaurants
    // open at the same time five or six days out of seven, and typing fourteen
    // times to find that out is a poor first impression. Only the days that
    // have not been answered are filled, never one marked closed.
    function copyDown() {
        const source = hours.find(d => !d.closed && d.open && d.close)
        if (!source) return
        setHours(hours.map(d => (d.closed || d.open || d.close
            ? d
            : { open: source.open, close: source.close, closed: false })))
    }

    const half = hours.some(d => !d.closed && ((d.open && !d.close) || (!d.open && d.close)))
        || (!!bank.open !== !!bank.close)
    const undecided = hours.some(d => !d.closed && !d.open && !d.close)
    const problem = half
        ? 'A day needs both an opening and a closing time.'
        : undecided
            ? 'Give every day its hours, or tick Closed every week.'
            : null

    async function save() {
        if (problem) return
        setSaving(true)
        setError('')

        // A closed day keeps no times, so a day that was closed and is not any
        // more cannot bring old ones back, and the roster gets a straight
        // answer: hours, or closed.
        const payload = {}
        hours.forEach((d, i) => {
            if (d.closed) payload[String(i)] = { closed: true }
            else if (d.open && d.close) payload[String(i)] = { open: d.open, close: d.close }
        })
        if (bank.open && bank.close) payload[BANK_HOLIDAY] = { open: bank.open, close: bank.close }

        const { data, error: err } = await supabase
            .from('restaurants')
            .update({ opening_hours: Object.keys(payload).length ? payload : null })
            .eq('id', activeRestaurant.id)
            .select()
            .single()

        setSaving(false)
        if (err) { setError(friendlyError(err)); return }

        setActiveRestaurant(data)
        onClose()
    }


    return (
        <Modal title="Opening hours" onClose={onClose}>
            <div>
                <ModalSection
                    title="The usual week"
                    description="The roster uses this to mark opening and closing shifts, and to print Closing instead of a time on anything that runs past the end of the day. Give every day its hours, or tick Closed every week. Days that differ, like Christmas, go under Special days."
                >

                {error && <ErrorBanner className="mb-4">{error}</ErrorBanner>}

                <div className="space-y-3 sm:space-y-2 mb-4">
                    {WEEKDAY_NAMES.map((day, i) => (
                        <div key={day} className="flex flex-wrap items-start gap-x-2 gap-y-1.5">
                            {/* The day sits over its own times on a phone, and
                                beside them from the small breakpoint up. The
                                Closed tick goes under the times at every width
                                rather than beside them: a tick and its words
                                took about 170 pixels of a row, which left the
                                two time boxes too narrow to read "Not set". */}
                            <span className="w-full sm:w-24 flex-shrink-0 text-sm text-gray-700 sm:pt-2">
                                {day}
                            </span>
                            <div className="w-full sm:w-auto sm:flex-1 min-w-0 space-y-1.5">
                                {!hours[i].closed && (
                                    <div className="flex items-center gap-2">
                                        <TimeField
                                            value={hours[i].open}
                                            onChange={v => set(i, "open", v)}
                                            compact
                                            className="flex-1 min-w-0"
                                            placeholder="Not set"
                                            aria-label={`${day} opens`}
                                            />
                                        <span className="text-muted text-sm">to</span>
                                        <TimeField
                                            value={hours[i].close}
                                            onChange={v => set(i, "close", v)}
                                            compact
                                            className="flex-1 min-w-0"
                                            placeholder="Not set"
                                            aria-label={`${day} closes`}
                                            />
                                    </div>
                                )}
                                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={hours[i].closed}
                                        onChange={e => set(i, 'closed', e.target.checked)}
                                        className={checkbox}
                                    />
                                    Closed every week
                                </label>
                            </div>
                        </div>
                    ))}
                </div>

                <button
                    type="button"
                    onClick={copyDown}
                    className={`${rowButton('plain')} mb-4`}
                >
                    Fill the empty days with the first one
                </button>

                </ModalSection>

                <ModalSection
                    title="Bank holidays"
                    description="One setting for all of them. Every bank holiday uses these hours automatically, unless it falls on a day closed every week, and so does any day you tick as a bank holiday on the roster. Leave empty to use the usual hours."
                >
                    <div className="flex items-center gap-2">
                        <TimeField
                            value={bank.open}
                            onChange={v => setBank(b => ({ ...b, open: v }))}
                            compact
                            className="flex-1 min-w-0"
                            placeholder="Not set"
                            aria-label="Bank holidays open"
                            />
                        <span className="text-muted text-sm">to</span>
                        <TimeField
                            value={bank.close}
                            onChange={v => setBank(b => ({ ...b, close: v }))}
                            compact
                            className="flex-1 min-w-0"
                            placeholder="Not set"
                            aria-label="Bank holidays close"
                            />
                        <button
                            type="button"
                            onClick={() => setBank({ open: '', close: '' })}
                            className={removeButton}
                            aria-label="Clear bank holiday hours"
                        >
                            ×
                        </button>
                    </div>
                </ModalSection>

                {problem && (
                    <ErrorBanner className="mx-6 mb-4">{problem}</ErrorBanner>
                )}

                <div className={modalFooter}>
                    <button
                        type="button"
                        onClick={onClose}
                        className={secondaryButton}
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={save}
                        disabled={saving || !!problem}
                        className={primaryButton('lg')}
                    >
                        {saving ? 'Saving...' : 'Save'}
                    </button>
                </div>
            </div>
        </Modal>
    )
}
