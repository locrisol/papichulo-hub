import { useEffect, useRef, useState } from 'react'
import { holidayHoursProblem } from '@/lib/absences'

// A box of holiday hours that saves when it is left. One behaviour for the
// roster's column and the timesheet's day.
//
// `hours` is what is kept: null while nobody has entered it, and undefined
// while it has not been read. `onSave` answers false when it was refused.
//
// What is being typed is held here and nowhere else, so three things that
// happen around a slow save must not lose it: a refresh of the figures, the
// save before it landing, and the box going away without ever being left, the
// way Escape closes a dialog. A figure that is wrong is never sent.
export default function useHoursBox(hours, onSave) {
    // null while nothing has been typed, and the box shows what is kept.
    const [typed, setTyped] = useState(null)
    const [failed, setFailed] = useState(false)
    // The figure on its way, which is what a new one has to differ from.
    const sending = useRef(null)
    // The typing already sent. Leaving the box and then closing over it can
    // both come before the screen has caught up, and it goes once.
    const done = useRef(null)

    const kept = hours === null || hours === undefined ? '' : String(hours)
    const value = typed ?? kept
    const problem = holidayHoursProblem(value)

    async function commit() {
        if (typed === null || typed === done.current || hours === undefined || problem) return
        const against = sending.current ?? kept
        const same = typed === '' ? against === '' : against !== '' && Number(typed) === Number(against)
        if (same) {
            if (sending.current === null) setTyped(null)
            return
        }

        const sent = typed
        sending.current = sent
        done.current = sent
        setFailed(false)
        const saved = await onSave(sent)
        if (sending.current === sent) sending.current = null
        setFailed(saved === false)
        // Saved or refused, the box goes back to what is kept, unless
        // something else has been typed since this was sent.
        setTyped(now => (now === sent ? null : now))
    }

    const leaving = useRef(commit)
    useEffect(() => { leaving.current = commit })
    useEffect(() => () => { leaving.current() }, [])

    return {
        value,
        untouched: typed === null,
        problem,
        failed,
        change: next => { done.current = null; setFailed(false); setTyped(next) },
        cancel: () => { done.current = null; setTyped(null) },
        commit,
    }
}
