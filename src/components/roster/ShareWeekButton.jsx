import { useState } from 'react'
import { primaryButton, secondaryButton } from '@/lib/controlStyles'
import ErrorBanner from '@/components/ui/ErrorBanner'
import PdfButton from '@/components/ui/PdfButton'
import { weekTable, shareName } from '@/lib/rosterShare'
import { weekImageBlob } from '@/lib/rosterImage'
import { weekPdf } from '@/lib/rosterPdf'

// Getting the week out of the app.
//
// The picture is the one that matters and it is first, because the roster goes
// to a WhatsApp group and everything else here is for the wall and for the
// accountant.
//
// On a phone the browser can hand a real file to the share sheet, so it is
// press, pick WhatsApp, pick the group, send. No download, no going looking for
// it afterwards. Where that is not available, and it is not on a desktop
// browser, it falls back to saving the file, which is what a laptop was going
// to do anyway.
export default function ShareWeekButton({
    dates, employees, shifts, dayNotes, nearby, nearbyPlaces, diary, openingHours, absences,
    holidayRows, savedHolidayRows, standingNote, restaurantName, weekStart, disabled,
}) {
    const [busy, setBusy] = useState('')
    // What was said, and which week it was said about.
    //
    // It used to be the message on its own, and stepping to the next week left
    // it sitting there, so every week claimed to have been saved as a picture.
    // The component is not rebuilt when the week changes, it is handed a new
    // date, so nothing was ever going to clear it.
    //
    // Kept with its week rather than cleared by an effect. A message about
    // Monday's roster is not true of Tuesday's, so it says which one it is
    // about and shows only there.
    const [note, setNote] = useState(null)
    const say = text => setNote({ week: weekStart, text })
    const showing = note?.week === weekStart ? note.text : ''

    // A picture or a PDF that could not be made, kept with its week the same
    // way, and said in red rather than in the quiet line beside the buttons.
    const [failed, setFailed] = useState(null)
    const fail = text => setFailed({ week: weekStart, text })
    const failure = failed?.week === weekStart ? failed.text : ''

    // Pressed straight from a box of holiday hours, the figure in it is still
    // on its way. Both buttons wait for it rather than being switched off,
    // which would swallow the very press that sent it. Null when it was
    // refused, and then nothing is made.
    async function build() {
        const rows = savedHolidayRows ? await savedHolidayRows() : holidayRows
        if (!rows && savedHolidayRows) return null
        return weekTable({
            dates, employees, shifts, dayNotes, nearby, nearbyPlaces, diary, openingHours, absences,
            holidayRows: rows, standingNote, restaurantName,
        })
    }

    const REFUSED = 'The holiday hours were not saved, so nothing was made.'

    function save(blob, filename) {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        link.click()
        // Let the click get out before the URL stops meaning anything.
        setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    async function shareImage() {
        setBusy('saving')
        setNote(null)
        setFailed(null)
        try {
            const table = await build()
            if (!table) { fail(REFUSED); return }
            setBusy('image')
            const blob = await weekImageBlob(table)
            const filename = shareName(restaurantName, weekStart, 'png')
            const file = new File([blob], filename, { type: 'image/png' })

            // canShare with the files in hand, not just navigator.share existing.
            // A browser can have the share sheet and still refuse files, and
            // asking the wrong question means the roster silently does nothing.
            if (navigator.canShare?.({ files: [file] })) {
                await navigator.share({ files: [file], title: `Roster, ${restaurantName}` })
            } else {
                save(blob, filename)
                say('Saved as a picture. This browser cannot hand it straight to WhatsApp.')
            }
        } catch (e) {
            // Somebody backing out of the share sheet is not a failure.
            // A phone only opens its share sheet soon after a press, and a
            // slow save can use that up. The hours are in by now.
            if (e?.name === 'NotAllowedError') say('Press Share as a picture again.')
            else if (e?.name !== 'AbortError') fail('Could not make the picture.')
        } finally {
            setBusy('')
        }
    }


    return (
        <div>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={shareImage}
                    disabled={disabled || !!busy}
                    className={`${primaryButton()} whitespace-nowrap`}
                >
                    {busy === 'image' ? 'Making it...' : busy === 'saving' ? 'Saving hours...' : 'Share as a picture'}
                </button>
                <PdfButton
                    make={async () => {
                        setFailed(null)
                        const table = await build()
                        if (!table) return fail(REFUSED)
                        return weekPdf(table, restaurantName, weekStart)
                    }}
                    onError={() => fail('Could not make the PDF.')}
                    disabled={disabled}
                    className={secondaryButton}
                >
                    PDF
                </PdfButton>
                {showing && <span className="text-xs text-muted">{showing}</span>}
            </div>
            <ErrorBanner className="mt-2">{failure}</ErrorBanner>
        </div>
    )
}
