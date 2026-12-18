// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import RosterWeek from './RosterWeek'

// A week with no bank holidays in it, Monday 14 to Sunday 20 December 2026.
const DATES = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']
const usual = { open: '09:00', close: '23:00' }
const OPENING = { 0: usual, 1: usual, 2: usual, 3: usual, 4: usual, 5: usual, 6: usual }
const ana = { id: 'ana', full_name: 'Ana', position_id: 'p1' }

const shift = (id, date, starts, ends) => ({
    id, employee_id: 'ana', shift_date: date, starts_at: `${starts}:00`, ends_at: `${ends}:00`, break_minutes: 0,
})

function draw({ dayNotes = [], shifts = [], openingHours = OPENING } = {}) {
    return render(
        <RosterWeek
            dates={DATES}
            employees={[ana]}
            shifts={shifts}
            positions={[]}
            dayNotes={dayNotes}
            openingHours={openingHours}
            absences={[]}
            today="2026-12-14"
        />,
    )
}

const hoursRow = () => screen.getByText('Open').closest('tr')

describe('the opening hours row on the week', () => {
    it('is called Open and sits first under the day headings', () => {
        const { container } = draw()
        expect(hoursRow()).toBe(container.querySelector('tbody tr'))
    })

    it('has no diamond on an ordinary week', () => {
        draw()
        expect(within(hoursRow()).getAllByText('09:00 to 23:00')).toHaveLength(7)
        expect(within(hoursRow()).queryByRole('img', { name: 'Different hours' })).not.toBeInTheDocument()
    })

    it('marks a day that closes early and says nothing of the usual hours', () => {
        const note = { note_date: '2026-12-17', opens_at: '09:00', closes_at: '17:00' }
        const { container } = draw({ dayNotes: [note] })
        const row = hoursRow()
        // The diamond and the words for a screen reader are in that cell only.
        expect(row.querySelectorAll('[data-changed-hours-mark]')).toHaveLength(1)
        expect(within(row).getByText('Different hours this day')).toBeInTheDocument()
        // The time that moved is the bold one.
        expect(within(row).getByText('17:00')).toHaveClass('font-extrabold')
        expect(within(row).getByText('09:00')).not.toHaveClass('font-extrabold')
        expect(container.textContent).not.toMatch(/usual/i)
    })

    it('keeps a closed day red, with no diamond', () => {
        draw({ dayNotes: [{ note_date: '2026-12-17', is_closed: true }] })
        const cell = within(hoursRow()).getByText('Closed').closest('td')
        expect(cell).toHaveClass('bg-red-100')
        expect(hoursRow().querySelector('[data-changed-hours-mark]')).toBeNull()
    })
})

// Thursday 17 December is closed every week.
describe('a weekday closed every week', () => {
    const CLOSED = { ...OPENING, 4: { closed: true } }

    it('prints Closed in red, with no hours and no diamond', () => {
        draw({ openingHours: CLOSED })
        const cell = within(hoursRow()).getByText('Closed').closest('td')
        expect(cell).toHaveClass('bg-red-100')
        expect(within(hoursRow()).getAllByText('09:00 to 23:00')).toHaveLength(6)
        expect(hoursRow().querySelector('[data-changed-hours-mark]')).toBeNull()
    })

    it('shows the hours with the violet mark when a note opens it for the day', () => {
        const note = { note_date: '2026-12-17', opens_at: '10:00', closes_at: '17:00' }
        draw({ openingHours: CLOSED, dayNotes: [note] })
        expect(within(hoursRow()).queryByText('Closed')).not.toBeInTheDocument()
        expect(within(hoursRow()).getByText('10:00', { exact: false })).toBeInTheDocument()
        expect(hoursRow().querySelectorAll('[data-changed-hours-mark]')).toHaveLength(1)
    })
})

describe('the shifts on a day with different hours', () => {
    const note = { note_date: '2026-12-17', opens_at: '09:00', closes_at: '17:00' }
    const body = () => screen.getByText('Ana').closest('tr')

    it('puts the violet mark and the diamond on the end the change touches', () => {
        draw({ dayNotes: [note], shifts: [shift('s1', '2026-12-17', '12:00', '17:00')] })
        const end = within(body()).getByText('17:00')
        expect(end).toHaveClass('bg-[#EDE9FE]')
        expect(end).not.toHaveClass('bg-amber-200')
        expect(end.querySelector('[data-changed-hours-mark]')).not.toBeNull()
        // The start did not move, so it carries nothing.
        expect(within(body()).getByText('12:00')).not.toHaveClass('bg-[#EDE9FE]')
    })

    it('leaves a shift that finishes before the new closing time alone', () => {
        draw({ dayNotes: [note], shifts: [shift('s1', '2026-12-17', '11:30', '16:00')] })
        expect(body().querySelector('[data-changed-hours-mark]')).toBeNull()
    })

    it('keeps amber for an ordinary closing shift', () => {
        draw({ shifts: [shift('s1', '2026-12-17', '17:00', '23:30')] })
        const end = within(body()).getByText('Closing')
        expect(end).toHaveClass('bg-amber-200')
        expect(end).not.toHaveClass('bg-[#EDE9FE]')
        expect(body().querySelector('[data-changed-hours-mark]')).toBeNull()
    })
})
