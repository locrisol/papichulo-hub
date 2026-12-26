// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

// What each person's holiday pays this week, typed straight into the week.
describe('the holiday column', () => {
    const bea = { id: 'bea', full_name: 'Bea', position_id: 'p1' }
    const WEEK = '2026-12-13'
    const off = {
        id: 'h1', employee_id: 'ana', kind: 'holiday', status: 'approved',
        starts_on: '2026-12-15', ends_on: '2026-12-16',
    }
    const paid = (employee_id, hours) => ({ employee_id, week_start: WEEK, hours })

    function week(props = {}) {
        const onSaveHoliday = props.onSaveHoliday || vi.fn(() => Promise.resolve(true))
        const all = {
            dates: DATES, employees: [ana, bea], shifts: [], positions: [], dayNotes: [],
            openingHours: OPENING, absences: [], holidayRows: [], today: '2026-12-14', ...props, onSaveHoliday,
        }
        const view = render(<RosterWeek {...all} />)
        return { onSaveHoliday, again: next => view.rerender(<RosterWeek {...all} {...next} />) }
    }
    const boxOf = name => screen.getByLabelText(`Holiday hours for ${name}, week of 13 Dec`)

    it('is there for a manager in an ordinary week, one box a person', () => {
        week({ holidayRows: [paid('bea', 12.5)] })
        expect(screen.getByRole('columnheader', { name: 'Holiday' })).toBeInTheDocument()
        expect(boxOf('Ana')).toHaveValue('')
        expect(boxOf('Bea')).toHaveValue('12.5')
    })

    it('is not on the staff week, whatever it was handed', () => {
        week({ staff: true, holidayRows: [paid('bea', 12.5)], absences: [off] })
        expect(screen.queryByRole('columnheader', { name: 'Holiday' })).not.toBeInTheDocument()
        expect(screen.queryByLabelText(/Holiday hours for/)).not.toBeInTheDocument()
        expect(screen.queryByText('12.5')).not.toBeInTheDocument()
    })

    it('asks for the hours of somebody on holiday, and 0 answers it', () => {
        const view = week({ absences: [off] })
        expect(screen.getByText('no hours yet')).toBeInTheDocument()
        expect(boxOf('Ana').className).toContain('border-accent ')
        view.again({ holidayRows: [paid('ana', 0)] })
        expect(screen.queryByText('no hours yet')).not.toBeInTheDocument()
        expect(boxOf('Ana')).toHaveValue('0')
    })

    it('cannot be typed in while the hours are not read', () => {
        week({ holidayRows: null })
        expect(boxOf('Ana')).toBeDisabled()
        expect(screen.getAllByText('not read')).toHaveLength(2)
    })

    it('saves on leaving the box, and only a figure that changed', async () => {
        const { onSaveHoliday } = week({ holidayRows: [paid('ana', 8)] })
        await userEvent.click(boxOf('Ana'))
        await userEvent.tab()
        expect(onSaveHoliday).not.toHaveBeenCalled()

        await userEvent.clear(boxOf('Bea'))
        await userEvent.type(boxOf('Bea'), '20')
        expect(onSaveHoliday).not.toHaveBeenCalled()
        await userEvent.tab()
        expect(onSaveHoliday).toHaveBeenCalledTimes(1)
        expect(onSaveHoliday).toHaveBeenCalledWith('bea', WEEK, '20')
    })

    it('goes down the column with Enter, Tab and the arrows while it is being filled', async () => {
        const { onSaveHoliday } = week({ shifts: [shift('s1', '2026-12-14', '09:00', '17:00')] })
        await userEvent.type(boxOf('Ana'), '10{Enter}')
        expect(boxOf('Bea')).toHaveFocus()
        expect(onSaveHoliday).toHaveBeenCalledWith('ana', WEEK, '10')

        await userEvent.keyboard('{ArrowUp}')
        expect(boxOf('Ana')).toHaveFocus()
        await userEvent.tab()
        expect(boxOf('Bea')).toHaveFocus()
        await userEvent.tab({ shift: true })
        expect(boxOf('Ana')).toHaveFocus()
    })

    // Somebody tabbing along the week still reaches every shift and plus.
    it('leaves Tab alone for a box only being passed through', async () => {
        week()
        screen.getAllByRole('button', { name: 'Add a shift for Ana' }).at(-1).focus()
        await userEvent.tab()
        expect(boxOf('Ana')).toHaveFocus()
        await userEvent.tab()
        expect(boxOf('Bea')).not.toHaveFocus()
    })

    it('puts back what was there on Escape', async () => {
        const { onSaveHoliday } = week({ holidayRows: [paid('ana', 8)] })
        await userEvent.clear(boxOf('Ana'))
        await userEvent.type(boxOf('Ana'), '30{Escape}')
        expect(boxOf('Ana')).toHaveValue('8')
        await userEvent.tab()
        expect(onSaveHoliday).not.toHaveBeenCalled()
    })

    it('does not send more than a week holds', async () => {
        const { onSaveHoliday } = week()
        await userEvent.type(boxOf('Ana'), '200')
        await userEvent.tab()
        expect(onSaveHoliday).not.toHaveBeenCalled()
        expect(screen.getByText('A week holds from 0 to 168 hours.')).toBeInTheDocument()
    })

    it('says a save was refused and puts the box back', async () => {
        week({ holidayRows: [paid('ana', 8)], onSaveHoliday: vi.fn(() => Promise.resolve(false)) })
        await userEvent.clear(boxOf('Ana'))
        await userEvent.type(boxOf('Ana'), '30')
        await userEvent.tab()
        expect(await screen.findByText('Not saved')).toBeInTheDocument()
        expect(boxOf('Ana')).toHaveValue('8')
    })

    it('keeps what is being typed when the week is read again', async () => {
        const view = week({ holidayRows: [paid('ana', 8)] })
        await userEvent.clear(boxOf('Ana'))
        await userEvent.type(boxOf('Ana'), '1')
        view.again({ holidayRows: [paid('ana', 9)] })
        expect(boxOf('Ana')).toHaveValue('1')
        expect(boxOf('Ana')).toHaveFocus()
    })

    it.each([true, false])('keeps what is typed while a save is running, answered %s', async answer => {
        let finish
        const onSaveHoliday = vi.fn(() => new Promise(resolve => { finish = resolve }))
        week({ holidayRows: [paid('ana', 8)], onSaveHoliday })
        await userEvent.clear(boxOf('Ana'))
        await userEvent.type(boxOf('Ana'), '18')
        await userEvent.tab()
        await userEvent.clear(boxOf('Ana'))
        await userEvent.type(boxOf('Ana'), '25')
        finish(answer)
        await waitFor(() => expect(boxOf('Ana')).toHaveValue('25'))
        await userEvent.tab()
        expect(onSaveHoliday).toHaveBeenLastCalledWith('ana', WEEK, '25')
    })

    // Back to the figure kept, while another is on its way, is still a change.
    it('sends a figure typed back to the old one while a save is running', async () => {
        const onSaveHoliday = vi.fn(() => new Promise(() => {}))
        week({ holidayRows: [paid('ana', 8)], onSaveHoliday })
        await userEvent.clear(boxOf('Ana'))
        await userEvent.type(boxOf('Ana'), '18')
        await userEvent.tab()
        await userEvent.clear(boxOf('Ana'))
        await userEvent.type(boxOf('Ana'), '8')
        await userEvent.tab()
        expect(onSaveHoliday).toHaveBeenLastCalledWith('ana', WEEK, '8')
    })
})
