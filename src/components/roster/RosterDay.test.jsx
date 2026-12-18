// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import RosterDay from './RosterDay'
import { hoursChange } from '@/lib/roster'

const usual = { open: '09:00', close: '23:00' }
const OPENING = { 0: usual, 1: usual, 2: usual, 3: usual, 4: usual, 5: usual, 6: usual }
const ana = { id: 'ana', full_name: 'Ana', position_id: 'p1' }
const DATE = '2026-12-17'

function draw(note, shifts = [], opening = OPENING) {
    const change = hoursChange(opening, note, DATE)
    return render(
        <RosterDay
            employees={[ana]}
            weekHours={{}}
            shifts={shifts}
            positions={[]}
            date={DATE}
            alerts={[]}
            absences={[]}
            dayHours={change.hours}
            dayNote={note}
            change={change}
            nearby={[]}
            diary={[]}
            breakRules={[]}
        />,
    )
}

const shift = (id, starts, ends) => ({
    id, employee_id: 'ana', shift_date: DATE, starts_at: `${starts}:00`, ends_at: `${ends}:00`, break_minutes: 0,
})

describe('the day view on a day with different hours', () => {
    const early = { note_date: DATE, opens_at: '09:00', closes_at: '17:00' }

    it('says so in a banner, naming the new time and not the usual one', () => {
        const { container } = draw(early)
        expect(screen.getByText('Different hours today: closes 17:00.')).toBeInTheDocument()
        expect(container.textContent).not.toMatch(/usual/i)
    })

    it('has no banner on an ordinary day', () => {
        draw(null)
        expect(screen.queryByText(/Different hours today/)).not.toBeInTheDocument()
    })

    it('draws the changed end as a violet line and the other end grey', () => {
        const { container } = draw(early)
        const lines = [...container.querySelectorAll('span.pointer-events-none')]
            .filter(el => el.style.width === '2px')
        const violet = lines.filter(el => el.style.backgroundColor === 'rgb(124, 58, 237)')
        const grey = lines.filter(el => el.className.includes('bg-gray-500'))
        expect(violet.length).toBeGreaterThan(0)
        expect(grey.length).toBeGreaterThan(0)
        // The closing end, not the opening one: every violet line sits to the
        // right of every grey one.
        const left = el => parseFloat(el.style.left)
        expect(Math.min(...violet.map(left))).toBeGreaterThan(Math.max(...grey.map(left)))
    })

    it('puts the violet line at the end of the day on a close past midnight', () => {
        const late = { note_date: DATE, opens_at: '09:00', closes_at: '00:30' }
        const { container } = draw(late)
        const violet = [...container.querySelectorAll('span.pointer-events-none')]
            .filter(el => el.style.width === '2px' && el.style.backgroundColor === 'rgb(124, 58, 237)')
        expect(violet.length).toBeGreaterThan(0)
        for (const el of violet) expect(parseFloat(el.style.left)).toBeGreaterThan(50)
    })

    it('gives a shift on the changed end the violet ring and not the amber one', () => {
        draw(early, [shift('s1', '12:00', '17:00')])
        const block = screen.getByRole('button', { name: /12:00 to 17:00/ })
        expect(block.className).toContain('ring-[#7C3AED]')
        expect(block.className).not.toContain('ring-amber-400')
    })

    it('keeps the amber ring on an ordinary closing shift', () => {
        draw(null, [shift('s1', '17:00', '23:30')])
        const block = screen.getByRole('button', { name: /17:00 to Closing/ })
        expect(block.className).toContain('ring-amber-400')
        expect(block.className).not.toContain('ring-[#7C3AED]')
    })
})

describe('the day view on a weekday closed every week', () => {
    // 17 December 2026 is a Thursday.
    const CLOSED = { ...OPENING, 4: { closed: true } }

    it('says the restaurant is closed, in red', () => {
        draw(null, [], CLOSED)
        expect(screen.getByText('The restaurant is closed this day. Anyone rostered here is coming in anyway.'))
            .toBeInTheDocument()
        expect(screen.queryByText(/Different hours today/)).not.toBeInTheDocument()
    })

    it('says different hours instead when a note opens it', () => {
        draw({ note_date: DATE, opens_at: '10:00', closes_at: '17:00' }, [], CLOSED)
        expect(screen.queryByText(/The restaurant is closed this day/)).not.toBeInTheDocument()
        expect(screen.getByText('Different hours today: opens 10:00, closes 17:00.')).toBeInTheDocument()
    })
})
