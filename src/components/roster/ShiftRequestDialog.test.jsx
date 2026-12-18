// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ShiftRequestDialog from './ShiftRequestDialog'

// Asking somebody to take a shift, off your own shift in My shifts.

const WED = '2026-09-30'
const THU = '2026-10-01'
const FRI = '2026-10-02'

const shift = (id, employee_id, shift_date, starts_at, ends_at) => ({
    id, employee_id, shift_date, starts_at, ends_at, break_minutes: 0,
})

const PEOPLE = [
    { id: 'ana', full_name: 'Ana Murphy' },
    { id: 'ben', full_name: 'Ben Walsh' },
    { id: 'cal', full_name: 'Cal Byrne' },
]

// Ana is giving her Wednesday evening. Ben and Cal are both off that day, and
// each has one shift later in the week that Ana could take back.
const ANA_WED = shift('s1', 'ana', WED, '17:00', '21:00')
const WEEK = [
    ANA_WED,
    shift('s3', 'ben', THU, '09:00', '17:00'),
    shift('s4', 'cal', FRI, '12:00', '18:00'),
]

function draw() {
    const onSend = vi.fn()
    render(
        <ShiftRequestDialog
            mine={ANA_WED}
            theirs={null}
            meId="ana"
            weekShifts={WEEK}
            employees={PEOPLE}
            absences={[]}
            dayNotes={[]}
            openingHours={null}
            breakRules={null}
            onSend={onSend}
            onClose={() => {}}
            saving={false}
        />,
    )
    return onSend
}

const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send request' }))

describe('changing who to ask', () => {
    // Picking Ben, then his Thursday to take back, then changing to Cal kept
    // Ben's Thursday on the request. It went out naming a shift that was not
    // Cal's, and the database refuses that now.
    it('lets go of the last person\'s shift', () => {
        const onSend = draw()
        fireEvent.click(screen.getByRole('button', { name: /Ben Walsh/ }))
        fireEvent.click(screen.getByRole('button', { name: /09:00 to 17:00/ }))
        fireEvent.click(screen.getByRole('button', { name: /Cal Byrne/ }))
        send()

        expect(onSend).toHaveBeenCalledWith(expect.objectContaining({
            to_employee_id: 'cal', take_shift_id: null, take_from: null, take_to: null,
        }))
    })

    it('keeps the shift picked when it is the same person again', () => {
        const onSend = draw()
        fireEvent.click(screen.getByRole('button', { name: /Ben Walsh/ }))
        fireEvent.click(screen.getByRole('button', { name: /09:00 to 17:00/ }))
        fireEvent.click(screen.getByRole('button', { name: /Ben Walsh/ }))
        send()

        expect(onSend).toHaveBeenCalledWith(expect.objectContaining({
            to_employee_id: 'ben', take_shift_id: 's3',
        }))
    })
})

// Only the person asked can answer, so asking somebody with no account left
// the request waiting on them for good with nobody told.
describe('somebody with no account', () => {
    const people = PEOPLE.map(p => ({ ...p, has_login: p.id !== 'cal' }))

    it('is offered under Cannot, and cannot be picked', () => {
        const onSend = vi.fn()
        render(
            <ShiftRequestDialog
                mine={ANA_WED} theirs={null} meId="ana" weekShifts={WEEK} employees={people}
                absences={[]} dayNotes={[]} openingHours={null} breakRules={null}
                onSend={onSend} onClose={() => {}} saving={false}
            />,
        )
        const cal = screen.getByRole('button', { name: /Cal Byrne/ })
        expect(cal).toBeDisabled()
        expect(cal).toHaveTextContent('No account')
    })

    it('cannot be asked for their shift, and says to ask a manager', () => {
        const onSend = vi.fn()
        render(
            <ShiftRequestDialog
                mine={null} theirs={WEEK[2]} meId="ana" weekShifts={WEEK} employees={people}
                absences={[]} dayNotes={[]} openingHours={null} breakRules={null}
                onSend={onSend} onClose={() => {}} saving={false}
            />,
        )
        expect(screen.getByText('Cal Byrne does not have an account, so they cannot answer. Ask a manager instead.'))
            .toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled()
    })
})

// Part of a shift has to be part of it. Approving keeps whatever is either
// side of the hours named, so hours typed outside the shift became hours
// nobody had been rostered for.
describe('giving part of a shift', () => {
    const pick = (label, value) => fireEvent.change(screen.getAllByLabelText(label)[0], { target: { value } })

    // His, 1 November 2026: part of a shift is part of it, so the lists offer
    // its own hours and nothing past them. Hours outside are still turned
    // away (windowProblem), for a shift changed after the ask.
    const offered = label => [...screen.getAllByLabelText(label)[0].options].map(o => o.value).filter(Boolean)

    it('offers only the hours of the shift being given', () => {
        draw()
        fireEvent.click(screen.getByRole('button', { name: 'Part of it' }))
        const from = offered('From')
        expect(from[0]).toBe('17:00')
        expect(from[from.length - 1]).toBe('21:00')
        expect(offered('To')).not.toContain('23:00')
    })

    it('sends hours inside it', () => {
        const onSend = draw()
        fireEvent.click(screen.getByRole('button', { name: 'Part of it' }))
        pick('From', '19:00')
        pick('To', '21:00')
        fireEvent.click(screen.getByRole('button', { name: /Ben Walsh/ }))
        send()

        expect(onSend).toHaveBeenCalledWith(expect.objectContaining({
            give_from: '19:00', give_to: '21:00',
        }))
    })

    it('offers only the hours of the shift asked for back', () => {
        draw()
        fireEvent.click(screen.getByRole('button', { name: /Ben Walsh/ }))
        fireEvent.click(screen.getByRole('button', { name: /09:00 to 17:00/ }))
        fireEvent.click(screen.getAllByRole('button', { name: 'Part of it' })[1])
        const from = offered('From')
        expect(from[0]).toBe('09:00')
        expect(from[from.length - 1]).toBe('17:00')
        expect(from).not.toContain('18:00')
    })
})

// A send that failed is said inside the dialog, apart from the live hint
// about what is still missing, which is not a failure.
describe('a send that failed', () => {
    const drawWith = error => render(
        <ShiftRequestDialog
            mine={ANA_WED} theirs={null} meId="ana" weekShifts={WEEK} employees={PEOPLE}
            absences={[]} dayNotes={[]} openingHours={null} breakRules={null}
            onSend={() => {}} onClose={() => {}} saving={false} error={error}
        />,
    )

    it('shows the failure as an alert', () => {
        drawWith('Could not reach the server.')
        expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the server.')
    })

    it('shows nothing when nothing failed, and the hint is not an alert', () => {
        drawWith('')
        expect(screen.getByText('Pick who you are asking.')).toBeInTheDocument()
        expect(screen.queryByRole('alert')).toBeNull()
    })
})

// A shift whose start or end sits on a day's different hours says so, the same
// test as My week: a shift that ends before the early close is left plain.
describe('a day with different hours', () => {
    const DAY = { open: '09:00', close: '21:00' }
    const HOURS = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map(k => [k, DAY]))
    const note = (note_date, closes_at) => ({ note_date, opens_at: '09:00:00', closes_at })

    function drawWithNotes() {
        render(
            <ShiftRequestDialog
                mine={ANA_WED} theirs={null} meId="ana" weekShifts={WEEK} employees={PEOPLE}
                absences={[]} breakRules={null} onSend={() => {}} onClose={() => {}} saving={false}
                openingHours={HOURS}
                // Thursday closes at 15:00, before Ben's 17:00 finish. Friday
                // closes at 20:00, after Cal's 18:00 finish.
                dayNotes={[note(THU, '15:00:00'), note(FRI, '20:00:00')]}
            />,
        )
    }

    it('marks a shift that runs past the early close', () => {
        drawWithNotes()
        fireEvent.click(screen.getByRole('button', { name: /Ben Walsh/ }))
        expect(screen.getByRole('button', { name: /09:00 to Closing different hours this day/ })).toBeInTheDocument()
    })

    it('leaves a shift that ends before the early close plain', () => {
        drawWithNotes()
        fireEvent.click(screen.getByRole('button', { name: /Cal Byrne/ }))
        const own = screen.getByRole('button', { name: /12:00 to 18:00/ })
        expect(own.textContent).not.toContain('different hours')
        expect(own.querySelector('[data-changed-hours-mark]')).toBeNull()
    })
})
