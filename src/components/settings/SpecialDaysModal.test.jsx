// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { makeQuery, heldQuery } from '@/test/helpers'

// Setting Christmas in one go, and taking a day back to normal.
//
// The clock is set to the first of December 2026 (only the date, so waiting and
// typing still work). Christmas Day is a Friday and 24 December the Thursday
// before it.

const tables = {}
// A write the test wants to hold on its way, for the double tap.
let heldUpsert = null
const made = []
const db = {
    from: vi.fn(table => {
        const q = makeQuery(tables[table] || { data: [], error: null })
        if (table === 'day_notes' && heldUpsert) q.upsert = vi.fn(() => heldUpsert.chain)
        made.push({ table, q })
        return q
    }),
}
vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))
vi.mock('@/context/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))

const WEEK = { open: '09:00', close: '21:00' }
const RESTAURANT = {
    id: 'r1',
    name: 'Testville',
    opening_hours: { 0: WEEK, 1: WEEK, 2: WEEK, 3: WEEK, 4: WEEK, 5: WEEK, 6: WEEK, bh: { open: '10:00', close: '21:00' } },
}
vi.mock('@/context/restaurant', () => ({ useRestaurant: () => ({ activeRestaurant: RESTAURANT }) }))

const { default: SpecialDaysModal } = await import('./SpecialDaysModal')

const row = (extra = {}) => ({
    id: 'n1', note_date: '2026-12-25', opens_at: null, closes_at: null,
    is_closed: true, is_bank_holiday: false, note: null, message: null, extras: null, ...extra,
})

const calls = (table, method) => made
    .filter(m => m.table === table)
    .flatMap(m => m.q[method].mock.calls)

async function open(props = {}) {
    render(<SpecialDaysModal onClose={() => {}} {...props} />)
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
}

function pick(label, value) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 1, 10, 0))
    made.length = 0
    heldUpsert = null
    tables.day_notes = { data: [], error: null }
    tables.roster_shifts = { data: [], error: null }
})

afterEach(() => {
    cleanup()
    vi.useRealTimers()
})

describe('adding days', () => {
    it('sends one upsert for a two day closed run, then sets the sales rows', async () => {
        const me = userEvent.setup()
        await open()

        pick('First day', '2026-12-25')
        pick('Last day', '2026-12-26')
        expect(screen.getByText('Sets 2 days, Fri 25 Dec and Sat 26 Dec.')).toBeInTheDocument()
        await me.click(screen.getByRole('button', { name: 'Add' }))

        await waitFor(() => expect(calls('sales_records', 'update')).toHaveLength(1))

        const upserts = calls('day_notes', 'upsert')
        expect(upserts).toHaveLength(1)
        const [rows, options] = upserts[0]
        expect(options).toEqual({ onConflict: 'restaurant_id,note_date' })
        expect(rows.map(r => r.note_date)).toEqual(['2026-12-25', '2026-12-26'])
        for (const r of rows) {
            expect(Object.keys(r).sort()).toEqual(
                ['closes_at', 'is_closed', 'note_date', 'opens_at', 'restaurant_id', 'updated_at', 'updated_by'],
            )
            expect(r).toMatchObject({ restaurant_id: 'r1', is_closed: true, opens_at: null, closes_at: null, updated_by: 'u1' })
        }

        expect(calls('sales_records', 'update')).toEqual([[{ is_closed: true }]])
        expect(calls('sales_records', 'in')).toEqual([['sale_date', ['2026-12-25', '2026-12-26']]])
        expect(calls('sales_records', 'insert')).toEqual([])
    })

    it('clears the form and reads the list again afterwards', async () => {
        const me = userEvent.setup()
        await open()
        const reads = () => calls('day_notes', 'select').length

        pick('First day', '2026-12-24')
        await me.click(screen.getByRole('button', { name: 'Add' }))

        await waitFor(() => expect(screen.getByLabelText('First day')).toHaveValue(''))
        expect(reads()).toBeGreaterThan(1)
    })

    it('needs both times for different hours', async () => {
        const me = userEvent.setup()
        await open()

        await me.click(screen.getByRole('button', { name: 'Different hours' }))
        pick('First day', '2026-12-24')
        const add = screen.getByRole('button', { name: 'Add' })
        expect(add).toBeDisabled()
        // Nothing typed yet is not a mistake.
        expect(screen.queryByRole('alert')).toBeNull()

        pick('Opens at', '10:00')
        expect(screen.getByRole('alert')).toHaveTextContent('Different hours need both an opening and a closing time.')
        expect(add).toBeDisabled()

        pick('Closes at', '15:00')
        expect(screen.queryByRole('alert')).toBeNull()
        expect(add).toBeEnabled()
        expect(screen.getByText('Thu 24 Dec would otherwise open 09:00 to 21:00.')).toBeInTheDocument()

        await me.click(add)
        await waitFor(() => expect(calls('day_notes', 'upsert')).toHaveLength(1))
        expect(calls('day_notes', 'upsert')[0][0][0]).toMatchObject({
            note_date: '2026-12-24', is_closed: false, opens_at: '10:00', closes_at: '15:00',
        })
    })

    it('refuses a day before today', async () => {
        await open()
        pick('First day', '2026-11-30')
        expect(screen.getByRole('alert')).toHaveTextContent(/before today/)
        expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    })

    it('says which days it replaces', async () => {
        tables.day_notes = { data: [row()], error: null }
        await open()

        pick('First day', '2026-12-25')
        pick('Last day', '2026-12-26')
        expect(screen.getByText('Replaces what was set for Fri 25 Dec.')).toBeInTheDocument()
    })

    it('does not say it replaces anything on a day that is not set', async () => {
        await open()
        pick('First day', '2026-12-25')
        expect(screen.queryByText(/Replaces/)).toBeNull()
    })

    it('writes once when Add is tapped twice', async () => {
        heldUpsert = heldQuery({ data: null, error: null })
        const me = userEvent.setup()
        await open()

        pick('First day', '2026-12-25')
        const add = screen.getByRole('button', { name: 'Add' })
        await me.click(add)
        await me.click(add)

        expect(calls('day_notes', 'upsert')).toHaveLength(1)
        heldUpsert.release()
        await waitFor(() => expect(calls('sales_records', 'update')).toHaveLength(1))
        expect(calls('day_notes', 'upsert')).toHaveLength(1)
    })

    it('shows a failed write in an alert and keeps the form', async () => {
        const me = userEvent.setup()
        await open()
        tables.day_notes = { data: [], error: { message: 'boom' } }

        pick('First day', '2026-12-25')
        await me.click(screen.getByRole('button', { name: 'Add' }))

        expect(await screen.findByRole('alert')).toBeInTheDocument()
        expect(screen.getByLabelText('First day')).toHaveValue('2026-12-25')
    })
})

describe('coming up', () => {
    it('lists a day set, with its label, in red when closed', async () => {
        tables.day_notes = { data: [row({ note: 'Staff party' })], error: null }
        await open()

        expect(screen.getByText('Fri 25 Dec')).toBeInTheDocument()
        expect(screen.getByText('Christmas Day')).toBeInTheDocument()
        expect(screen.getByText('Staff party')).toBeInTheDocument()
        expect(screen.getByText('Closed')).toHaveClass('text-red-700')
    })

    it('lists hours as a range', async () => {
        tables.day_notes = { data: [row({
            note_date: '2026-12-24', is_closed: false, opens_at: '10:00:00', closes_at: '15:00:00',
        })], error: null }
        await open()
        expect(screen.getByText('10:00 to 15:00')).toBeInTheDocument()
    })

    it('shows an unset Christmas Day on the bank holiday hours, with nothing to remove', async () => {
        await open()

        expect(screen.getByText('Christmas Day')).toBeInTheDocument()
        expect(screen.getAllByText('Bank holiday hours, 10:00 to 21:00').length).toBeGreaterThan(0)
        expect(screen.queryByRole('button', { name: /Back to normal/ })).toBeNull()
    })

    it('warns about shifts still on a closed day', async () => {
        tables.day_notes = { data: [row()], error: null }
        tables.roster_shifts = { data: [{ shift_date: '2026-12-25' }, { shift_date: '2026-12-25' }], error: null }
        await open()

        expect(await screen.findByText('2 shifts are on the roster that day.')).toBeInTheDocument()
        expect(calls('roster_shifts', 'in')).toEqual([['shift_date', ['2026-12-25']]])
    })

    it('says nothing when a closed day has no shifts', async () => {
        tables.day_notes = { data: [row()], error: null }
        await open()
        expect(screen.queryByText(/on the roster that day/)).toBeNull()
    })

    it('says so when there is nothing at all', async () => {
        // Past August's bank holiday and before October's, which is more than
        // eight weeks off.
        vi.setSystemTime(new Date(2026, 7, 10, 10, 0))
        await open()
        expect(screen.getByText(/Nothing is set, and no public holiday is coming up/)).toBeInTheDocument()
    })
})

describe('taking a day back to normal', () => {
    it('updates a day that has a label, clearing only the hours and closed', async () => {
        tables.day_notes = { data: [row({ note: 'Staff party' })], error: null }
        const me = userEvent.setup()
        await open()

        await me.click(screen.getByRole('button', { name: 'Back to normal, Fri 25 Dec' }))

        await waitFor(() => expect(calls('day_notes', 'update')).toHaveLength(1))
        const [patch] = calls('day_notes', 'update')[0]
        expect(patch).toMatchObject({ is_closed: false, opens_at: null, closes_at: null, updated_by: 'u1' })
        expect(Object.keys(patch).sort())
            .toEqual(['closes_at', 'is_bank_holiday', 'is_closed', 'opens_at', 'updated_at', 'updated_by'])
        // The row handed back still has its label, so it stays.
        expect(calls('day_notes', 'delete')).toEqual([])
        // It was closed, so the sales day is opened again.
        await waitFor(() => expect(calls('sales_records', 'update')).toEqual([[{ is_closed: false }]]))
    })

    it('deletes a day with nothing else on it', async () => {
        tables.day_notes = { data: [row()], error: null }
        const me = userEvent.setup()
        await open()
        // From here the database answers with the row as the clear leaves it.
        tables.day_notes = { data: [row({ is_closed: false })], error: null }

        await me.click(screen.getByRole('button', { name: 'Back to normal, Fri 25 Dec' }))

        await waitFor(() => expect(calls('day_notes', 'delete')).toHaveLength(1))
        expect(calls('day_notes', 'update')).toHaveLength(1)
        expect(calls('day_notes', 'eq')).toContainEqual(['id', 'n1'])
    })
})

describe('the hint and a failed sales step', () => {
    it('gives the bank holiday hours as what Christmas Day would otherwise open on', async () => {
        const me = userEvent.setup()
        await open()
        await me.click(screen.getByRole('button', { name: 'Different hours' }))
        pick('First day', '2026-12-25')
        expect(screen.getByText('Fri 25 Dec would otherwise open 10:00 to 21:00.')).toBeInTheDocument()
    })

    it('says the days were saved, keeps the form and reads the list again', async () => {
        tables.sales_records = { data: null, error: { message: 'sales went wrong' } }
        const me = userEvent.setup()
        await open()
        const reads = calls('day_notes', 'select').length

        pick('First day', '2026-12-25')
        await me.click(screen.getByRole('button', { name: 'Add' }))

        await waitFor(() => expect(screen.getByText(/The days are saved, but their sales days could not be updated/)).toBeInTheDocument())
        expect(screen.getByLabelText('First day')).toHaveValue('2026-12-25')
        await waitFor(() => expect(calls('day_notes', 'select').length).toBeGreaterThan(reads))
    })
})

describe('telling the screen behind it', () => {
    it('says so after a successful Add, and not before it has landed', async () => {
        heldUpsert = heldQuery({ data: null, error: null })
        const onChanged = vi.fn()
        const me = userEvent.setup()
        await open({ onChanged })

        pick('First day', '2026-12-25')
        await me.click(screen.getByRole('button', { name: 'Add' }))
        expect(onChanged).not.toHaveBeenCalled()

        heldUpsert.release()
        await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    })

    it('says so after a successful ×', async () => {
        tables.day_notes = { data: [row({ note: 'Staff party' })], error: null }
        const onChanged = vi.fn()
        const me = userEvent.setup()
        await open({ onChanged })

        await me.click(screen.getByRole('button', { name: 'Back to normal, Fri 25 Dec' }))
        await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    })

    it('says nothing when it is only opened and closed', async () => {
        const onChanged = vi.fn()
        const onClose = vi.fn()
        const me = userEvent.setup()
        await open({ onChanged, onClose })

        await me.click(screen.getByRole('button', { name: 'Done' }))
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(onChanged).not.toHaveBeenCalled()
    })

    it('says nothing when the write fails', async () => {
        const onChanged = vi.fn()
        const me = userEvent.setup()
        await open({ onChanged })
        tables.day_notes = { data: [], error: { message: 'boom' } }

        pick('First day', '2026-12-25')
        await me.click(screen.getByRole('button', { name: 'Add' }))
        await screen.findByRole('alert')
        expect(onChanged).not.toHaveBeenCalled()
    })
})

describe('closing while a write is on its way', () => {
    it('holds Done, the cross and Escape until it has landed', async () => {
        heldUpsert = heldQuery({ data: null, error: null })
        const onClose = vi.fn()
        const me = userEvent.setup()
        await open({ onClose })

        pick('First day', '2026-12-25')
        await me.click(screen.getByRole('button', { name: 'Add' }))

        expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled()
        await me.click(screen.getByRole('button', { name: 'Close' }))
        await me.keyboard('{Escape}')
        expect(onClose).not.toHaveBeenCalled()

        heldUpsert.release()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled())
        // Once the save is done Escape closes it again.
        await me.keyboard('{Escape}')
        expect(onClose).toHaveBeenCalledTimes(1)
    })
})
