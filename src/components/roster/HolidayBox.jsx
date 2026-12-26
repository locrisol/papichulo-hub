import { useRef } from 'react'
import { cleanNumberInput } from '@/lib/numberInput'
import useHoursBox from '@/components/ui/useHoursBox'
import { fieldClass, askField, fieldError, hintClass } from '@/lib/controlStyles'

const BOX = 'data-holiday-box'

// What one person's week pays in holiday, typed straight into the roster.
//
// `hours` is null while nobody has entered it, and undefined while it has not
// been read, when nothing can be typed: blanks must never go over figures
// nobody saw. `owed` is a holiday day this week, which makes an empty box one
// still waiting on an answer.
//
// Saved on leaving the box, and only a changed figure. What is being typed is
// held here, so a refresh of the week landing meanwhile does not wipe it.
export default function HolidayBox({ label, hours, owed, onSave }) {
    const box = useHoursBox(hours, onSave)
    // Whether this box is part of filling in the column, rather than one the
    // keyboard is passing through on its way along the week. See key.
    const filling = useRef(false)

    const unread = hours === undefined
    const waiting = owed && hours === null && box.untouched

    // The next person's box up or down, and false where there is none.
    function step(input, by) {
        const inputs = [...input.closest('table').querySelectorAll(`[${BOX}]:not([disabled])`)]
        const next = inputs[inputs.indexOf(input) + by]
        next?.focus()
        return Boolean(next)
    }

    // Enter and the arrows go down the column. So does Tab while the column is
    // being filled in: clicked or tapped into, typed in, or come to from the
    // box above or below. Tabbing along the week it behaves as Tab always
    // does, or every shift under the first box would be out of its reach.
    function key(e) {
        if (e.key === 'Escape') {
            box.cancel()
        } else if (e.key === 'Enter') {
            e.preventDefault()
            if (!step(e.target, 1)) e.target.blur()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            step(e.target, e.key === 'ArrowDown' ? 1 : -1)
        } else if (e.key === 'Tab' && filling.current) {
            if (step(e.target, e.shiftKey ? -1 : 1)) e.preventDefault()
        }
    }

    return (
        <>
            <input
                {...{ [BOX]: true }}
                type="text"
                inputMode="decimal"
                value={box.value}
                onChange={e => {
                    filling.current = true
                    box.change(cleanNumberInput(e.target.value, { decimals: 2 }))
                }}
                onFocus={e => {
                    if (e.relatedTarget?.hasAttribute(BOX)) filling.current = true
                    e.target.select()
                }}
                onPointerDown={() => { filling.current = true }}
                onBlur={() => { filling.current = false; box.commit() }}
                onKeyDown={key}
                disabled={unread}
                aria-label={label}
                aria-invalid={Boolean(box.problem)}
                className={`${waiting ? askField : fieldClass} text-center`}
            />
            {unread ? (
                <span className={`block ${hintClass}`}>not read</span>
            ) : box.problem ? (
                <span className={`block whitespace-normal font-normal ${fieldError}`}>{box.problem}</span>
            ) : box.failed ? (
                <span className={`block ${fieldError}`}>Not saved</span>
            ) : waiting ? (
                <span className={`block font-normal ${hintClass}`}>no hours yet</span>
            ) : null}
        </>
    )
}
