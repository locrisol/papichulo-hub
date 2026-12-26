// @vitest-environment jsdom
import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DayEditModal from '@/components/timesheet/DayEditModal'

const DAY = '2026-10-26'
const alfredo = { id: 'e1', full_name: 'Alfredo' }

function open(entries) {
    const cell = { date: DAY, entries, rostered: [], absence: null, bankHoliday: null, hours: 8.1, holidayWeek: null }
    const calls = { onClose: vi.fn(), onType: vi.fn(), onSettle: vi.fn(), onState: vi.fn(), onAdd: vi.fn(), onNote: vi.fn() }
    render(<DayEditModal person={alfredo} cell={cell} {...calls} />)
    return calls
}

const stands = {
    id: 't1', work_date: DAY, starts_at: '09:16:08', ends_at: '17:22:19', kind: 'worked', source: 'corrected',
    note: 'Stayed to close the store',
}
const emptied = {
    id: 't2', work_date: DAY, starts_at: null, ends_at: null, kind: 'worked', source: 'corrected',
    note: 'Clock out by mistake earlier',
}

// His, on Alfredo's Monday 26 October 2026, which is also what a phone opens.
describe('a day with a shift somebody emptied', () => {
    it('has one pair of boxes, for the shift that stands', () => {
        open([stands, emptied])
        expect(screen.getAllByLabelText('Clock in')).toHaveLength(1)
        expect(screen.getByLabelText('Clock in')).toHaveValue('09:16:08')
    })

    // His, 26 December 2026: never two reasons for one day.
    it('asks for one reason, and keeps it on the shift that stands', async () => {
        const calls = open([{ ...emptied, note: null }, { ...stands, note: null }])
        const boxes = screen.getAllByLabelText(/for the accountant/)
        expect(boxes).toHaveLength(1)
        await userEvent.type(boxes[0], 'Clocked out by mistake')
        await userEvent.tab()
        expect(calls.onNote).toHaveBeenCalledTimes(1)
        expect(calls.onNote).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), 'Clocked out by mistake')
    })

    it('asks for one reason on a split shift too', () => {
        open([{ ...stands, note: null }, { ...stands, id: 't3', starts_at: '18:00:00', ends_at: '21:00:00', note: null }])
        expect(screen.getAllByLabelText('Clock in')).toHaveLength(2)
        expect(screen.getAllByLabelText('Why, for the accountant')).toHaveLength(1)
    })

    it('shows a reason written on the emptied shift, with no second box', () => {
        open([{ ...stands, note: null }, emptied])
        expect(screen.getByLabelText('Why, for the accountant')).toHaveValue('Clock out by mistake earlier')
    })

    it('still shows both when an older day has two different ones', () => {
        open([stands, emptied])
        expect(screen.getAllByLabelText('Why, for the accountant').map(b => b.value))
            .toEqual(['Stayed to close the store', 'Clock out by mistake earlier'])
    })

    it('shows the same words on two shifts once, and changes both', async () => {
        const calls = open([{ ...stands, note: 'By mistake' }, { ...emptied, note: 'By mistake' }])
        const box = screen.getByLabelText('Why, for the accountant')
        await userEvent.type(box, ' again')
        await userEvent.tab()
        await waitFor(() => expect(calls.onNote).toHaveBeenCalledTimes(2))
        expect(calls.onNote.mock.calls.map(([e, words]) => [e.id, words]))
            .toEqual([['t1', 'By mistake again'], ['t2', 'By mistake again']])
    })

    it('offers another shift again', () => {
        open([stands, emptied])
        expect(screen.getByRole('button', { name: 'Another shift this day' })).toBeInTheDocument()
    })

    it('still gives an emptied shift its boxes when it is all the day has', () => {
        open([emptied])
        expect(screen.getAllByLabelText('Clock in')).toHaveLength(1)
        expect(screen.getByLabelText('Why nothing was worked, for the accountant')).toHaveValue('Clock out by mistake earlier')
    })
})

// Somebody from another restaurant (9 November 2026): her days off are her own
// restaurant's, and she is never on this roster.
describe('a day for somebody from another restaurant', () => {
    it('offers only training, and says where she is from rather than not rostered', () => {
        const visitor = { id: 'guest:Camila Valenzuela', full_name: 'Camila Valenzuela', guest: true }
        const cell = { date: DAY, entries: [], rostered: [], absence: null, bankHoliday: null, hours: 0, holidayWeek: null }
        render(<DayEditModal person={visitor} cell={cell} onClose={vi.fn()} onType={vi.fn()} onSettle={vi.fn()} onState={vi.fn()} onAdd={vi.fn()} onNote={vi.fn()} />)

        expect(screen.getByRole('button', { name: 'Training' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Holiday' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Off sick' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Trial' })).not.toBeInTheDocument()
        expect(screen.getByText('From another restaurant.')).toBeInTheDocument()
        expect(screen.queryByText('Not rostered for this day.')).not.toBeInTheDocument()
    })
})

describe('the holiday hours of the week', () => {
    const absence = {
        id: 'a1', employee_id: 'e1', kind: 'holiday', status: 'approved', starts_on: DAY, ends_on: DAY,
    }
    function holiday(holidayWeek, onHours = vi.fn(() => Promise.resolve(true))) {
        const cell = { date: DAY, entries: [], rostered: [], absence, bankHoliday: null, hours: 0, holidayWeek }
        render(<DayEditModal person={alfredo} cell={cell} onClose={vi.fn()} onHours={onHours} />)
        return { box: screen.getByLabelText('Holiday hours this week'), onHours }
    }

    it('says it is the whole week, Sunday to Saturday', () => {
        const { box } = holiday(20)
        expect(box).toHaveValue('20')
        expect(screen.getByText(/Sun 25 Oct to Sat 31 Oct, the whole week/)).toBeInTheDocument()
    })

    it('saves when the box is left, not on each key', async () => {
        const { box, onHours } = holiday(null)
        await userEvent.type(box, '12.5')
        expect(onHours).not.toHaveBeenCalled()
        await userEvent.tab()
        expect(onHours).toHaveBeenCalledTimes(1)
        expect(onHours).toHaveBeenCalledWith('12.5')
    })

    it('writes nothing for a box only passed through', async () => {
        const { box, onHours } = holiday(20)
        await userEvent.click(box)
        await userEvent.tab()
        expect(onHours).not.toHaveBeenCalled()
    })

    it('takes an emptied box as nothing entered', async () => {
        const { box, onHours } = holiday(0)
        await userEvent.clear(box)
        await userEvent.tab()
        expect(onHours).toHaveBeenCalledWith('')
    })

    it('does not save more than a week holds', async () => {
        const { box, onHours } = holiday(null)
        await userEvent.type(box, '200')
        await userEvent.tab()
        expect(onHours).not.toHaveBeenCalled()
        expect(screen.getByText('A week holds from 0 to 168 hours.')).toBeInTheDocument()
    })

    it('goes back to what is kept when the save is refused', async () => {
        const { box } = holiday(8, vi.fn(() => Promise.resolve(false)))
        await userEvent.clear(box)
        await userEvent.type(box, '30')
        await userEvent.tab()
        await waitFor(() => expect(box).toHaveValue('8'))
    })
})

// Closing is not leaving the box: Escape takes the dialog away from under it.
describe('closing on a figure in the hours box', () => {
    const absence = {
        id: 'a1', employee_id: 'e1', kind: 'holiday', status: 'approved', starts_on: DAY, ends_on: DAY,
    }
    const cellWith = holidayWeek => ({
        date: DAY, entries: [], rostered: [], absence, bankHoliday: null, hours: 0, holidayWeek,
    })
    const box = () => screen.getByLabelText('Holiday hours this week')

    function hosted(onHours = vi.fn(() => Promise.resolve(true))) {
        const onClose = vi.fn()
        function Host() {
            const [open, setOpen] = useState(true)
            return open && (
                <DayEditModal
                    person={alfredo} cell={cellWith(null)} onHours={onHours}
                    onClose={() => { onClose(); setOpen(false) }}
                />
            )
        }
        render(<Host />)
        return { onHours, onClose }
    }

    it('saves it on Escape', async () => {
        const { onHours, onClose } = hosted()
        await userEvent.type(box(), '18{Escape}')
        expect(onClose).toHaveBeenCalled()
        expect(onHours).toHaveBeenCalledTimes(1)
        expect(onHours).toHaveBeenCalledWith('18')
    })

    it.each(['Done', 'Close'])('saves it once on %s', async name => {
        const { onHours } = hosted()
        await userEvent.type(box(), '18')
        await userEvent.click(screen.getByRole('button', { name }))
        expect(onHours).toHaveBeenCalledTimes(1)
    })

    it.each(['Escape', 'Done', 'Close', 'backdrop'])('stays open over a wrong figure, on %s', async how => {
        const { onHours, onClose } = hosted()
        await userEvent.type(box(), '200')
        if (how === 'Escape') await userEvent.keyboard('{Escape}')
        else if (how === 'backdrop') await userEvent.click(screen.getByRole('dialog').parentElement)
        else await userEvent.click(screen.getByRole('button', { name: how }))
        expect(onClose).not.toHaveBeenCalled()
        expect(onHours).not.toHaveBeenCalled()
        expect(screen.getByText('A week holds from 0 to 168 hours.')).toBeInTheDocument()
    })

    it.each([true, false])('keeps a second figure typed while the first saves, answered %s', async answer => {
        let finish
        const onHours = vi.fn(() => new Promise(resolve => { finish = resolve }))
        const view = render(<DayEditModal person={alfredo} cell={cellWith(8)} onClose={vi.fn()} onHours={onHours} />)
        await userEvent.clear(box())
        await userEvent.type(box(), '18')
        await userEvent.tab()
        await userEvent.clear(box())
        await userEvent.type(box(), '25')
        await act(async () => {
            finish(answer)
            view.rerender(<DayEditModal person={alfredo} cell={cellWith(answer ? 18 : 8)} onClose={vi.fn()} onHours={onHours} />)
        })
        expect(box()).toHaveValue('25')
    })
})

describe('a figure that was refused', () => {
    it('says it was not saved, under the box', async () => {
        const absence = {
            id: 'a1', employee_id: 'e1', kind: 'holiday', status: 'approved', starts_on: DAY, ends_on: DAY,
        }
        const cell = { date: DAY, entries: [], rostered: [], absence, bankHoliday: null, hours: 0, holidayWeek: 8 }
        render(<DayEditModal person={alfredo} cell={cell} onClose={vi.fn()} onHours={() => Promise.resolve(false)} />)
        await userEvent.clear(screen.getByLabelText('Holiday hours this week'))
        await userEvent.type(screen.getByLabelText('Holiday hours this week'), '30')
        await userEvent.tab()
        expect(await screen.findByText('Not saved')).toBeInTheDocument()
    })
})
