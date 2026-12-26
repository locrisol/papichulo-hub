// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockSupabase, renderWithRouter, tableOf, makeQuery, heldQuery, A_RESTAURANT, A_MANAGER } from '@/test/helpers'
import { todayISO, weekStartOf, addDays, shortDate } from '@/lib/dates'
import { NEARBY_FAILED } from '@/lib/nearby'

// The roster as a store manager sees it unless a test says otherwise, with the
// events nearby failing to load.
//
// When the events nearby could not be read, the week has no Arena row, and the
// line saying why is the only thing telling a manager it was not a quiet week.
// It used to share the page's one error line, so the next thing that went
// wrong wrote over it and the week said nothing about the missing row.

const MONDAY = weekStartOf(todayISO())

const tables = {
    employees: [{ id: 'emp1', restaurant_id: 'r1', full_name: 'Ana', is_active: true, sort_order: 1 }],
    roster_shifts: [{
        id: 's1', restaurant_id: 'r1', employee_id: 'emp1', shift_date: MONDAY,
        starts_at: '10:00', ends_at: '14:00', break_minutes: 0, published_at: null,
    }],
}

let db
// Who is signed in. A store manager unless a test says otherwise.
let me
// The restaurant on screen, so a test can give it incomplete opening hours.
let restaurant
vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))
vi.mock('@/context/restaurant', () => ({
    useRestaurant: () => ({ activeRestaurant: restaurant, setActiveRestaurant: () => {} }),
}))
vi.mock('@/context/auth', () => ({ useAuth: () => ({ user: me }) }))
vi.mock('@/context/confirm', () => ({ useConfirm: () => () => Promise.resolve(true) }))
vi.mock('@/lib/rosterMail', () => ({
    emailTheAnswer: vi.fn(), emailTheShiftDecision: vi.fn(),
}))

// What the picture was made of.
const pictured = vi.fn(() => Promise.resolve(new Blob(['x'])))
vi.mock('@/lib/rosterImage', () => ({ weekImageBlob: (...args) => pictured(...args) }))

const { default: RosterPage } = await import('./RosterPage')

beforeEach(() => {
    me = { ...A_MANAGER }
    restaurant = A_RESTAURANT
    db = {
        from: vi.fn(table => {
            if (table === 'events') return makeQuery({ data: null, error: { message: 'Failed to fetch' } })
            const query = tableOf(tables[table] || [])
            // Publishing the week is refused, which is the next thing to go
            // wrong after the read.
            if (table === 'roster_shifts') {
                query.update = vi.fn(() => makeQuery({ data: null, error: { message: 'The week could not be published.' } }))
            }
            return query
        }),
    }
})

describe('events nearby that could not be read', () => {
    it('stays said when something else goes wrong after it', async () => {
        renderWithRouter(<RosterPage />)
        expect(await screen.findByText(NEARBY_FAILED)).toBeInTheDocument()

        await userEvent.click(screen.getByRole('button', { name: 'Publish' }))

        expect(await screen.findByText('The week could not be published.')).toBeInTheDocument()
        expect(screen.getByText(NEARBY_FAILED)).toBeInTheDocument()
    })
})

// What each role is offered in the bar above the week.
const SETTINGS = ['Opening hours', 'Special days', 'Break rules', 'Roster rules', 'Every week']

describe('how the restaurant is set up, from the roster', () => {
    it('is offered to a store manager', async () => {
        renderWithRouter(<RosterPage />)
        expect(await screen.findByRole('button', { name: 'Add staff' })).toBeInTheDocument()
        for (const name of SETTINGS) {
            expect(screen.getByRole('button', { name })).toBeInTheDocument()
        }
    })

    // These are the restaurant's settings, for the people who get Restaurant
    // settings. An owner builds the week but does not set the restaurant up.
    it('is not offered to an owner, who still builds the week', async () => {
        me.role = 'owner'
        renderWithRouter(<RosterPage />)
        expect(await screen.findByRole('button', { name: 'Add staff' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Time off' })).toBeInTheDocument()
        for (const name of SETTINGS) {
            expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
        }
    })
})

describe('opening hours that are not finished', () => {
    const SET = 'Set the opening hours'

    it('asks a store manager to set them, with a button for the dialog', async () => {
        restaurant = { ...A_RESTAURANT, opening_hours: { 1: { open: '09:00', close: '21:00' } } }
        renderWithRouter(<RosterPage />)
        const button = await screen.findByRole('button', { name: SET })
        await userEvent.click(button)
        expect(await screen.findByText('The usual week')).toBeInTheDocument()
    })

    it('asks when none were ever saved', async () => {
        restaurant = { ...A_RESTAURANT, opening_hours: null }
        renderWithRouter(<RosterPage />)
        expect(await screen.findByRole('button', { name: SET })).toBeInTheDocument()
    })

    it('says nothing once every day has hours or is closed', async () => {
        const hours = { open: '09:00', close: '21:00' }
        restaurant = { ...A_RESTAURANT, opening_hours: { 0: { closed: true }, 1: hours, 2: hours, 3: hours, 4: hours, 5: hours, 6: hours } }
        renderWithRouter(<RosterPage />)
        expect(await screen.findByRole('button', { name: 'Add staff' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: SET })).not.toBeInTheDocument()
    })

    it('is not shown to somebody who cannot open the dialog', async () => {
        me.role = 'owner'
        restaurant = { ...A_RESTAURANT, opening_hours: null }
        renderWithRouter(<RosterPage />)
        expect(await screen.findByRole('button', { name: 'Add staff' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: SET })).not.toBeInTheDocument()
    })
})

describe('special days, from the roster', () => {
    // Closing a day in the dialog has to show in the week behind it at once,
    // and without the grid giving way to Loading.
    it('shows a day just closed in the week, read again quietly', async () => {
        const closed = { id: 'n1', restaurant_id: 'r1', note_date: todayISO(), is_closed: true, opens_at: null, closes_at: null }
        const wasTables = tables.day_notes
        try {
            tables.day_notes = []
            const original = db.from
            // The roster's next read of the people, held once the day is
            // written, so the week can be looked at while it is still loading.
            // Only the roster reads this table.
            let hold = null
            let held = null
            db.from = vi.fn(table => {
                if (table === 'employees' && hold) {
                    held = hold
                    hold = null
                    return held.chain
                }
                const query = original(table)
                if (table === 'day_notes') {
                    query.upsert = vi.fn(() => {
                        tables.day_notes = [closed]
                        hold = heldQuery({ data: tables.employees, error: null })
                        return query
                    })
                }
                return query
            })
            const notesReads = () => db.from.mock.calls.filter(([t]) => t === 'day_notes').length

            renderWithRouter(<RosterPage />)
            fireEvent.click(await screen.findByRole('button', { name: 'Special days' }))
            const dialog = await screen.findByRole('dialog', { name: 'Special days' })
            await waitFor(() => expect(within(dialog).queryByText('Loading...')).not.toBeInTheDocument())
            expect(screen.queryByText('Closed')).not.toBeInTheDocument()

            const before = notesReads()
            fireEvent.change(within(dialog).getByLabelText('First day'), { target: { value: todayISO() } })
            fireEvent.click(within(dialog).getByRole('button', { name: 'Closed all day' }))
            fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))

            // The save writes the day, the dialog reads its own list again, and
            // the roster reads the week. Without the roster's read it stops at two.
            await waitFor(() => expect(notesReads()).toBeGreaterThanOrEqual(before + 3))

            // The roster's read is on its way. Quiet means the week stays put
            // meanwhile rather than giving way to Loading.
            await waitFor(() => expect(held).not.toBeNull())
            expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
            expect(screen.getByText('Ana')).toBeInTheDocument()

            held.release()
            fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
            expect(await screen.findByText('Closed')).toBeInTheDocument()
        } finally {
            tables.day_notes = wasTables
        }
    })
})

// The roster, as the owner answering what is waiting on it. Invented people.

const MONDAY_AFTER = addDays(weekStartOf(todayISO()), 1)

const ANA = { id: 'e1', full_name: 'Ana', sort_order: 0, user_id: 'u-ana', restaurant_id: 'r1' }
const LEO = { id: 'e2', full_name: 'Leo', sort_order: 1, user_id: 'u-leo', restaurant_id: 'r1' }

const anasDayOff = {
    id: 'a1', restaurant_id: 'r1', employee_id: 'e1', kind: 'day_off',
    starts_on: MONDAY_AFTER, ends_on: MONDAY_AFTER, status: 'requested', created_at: '2026-09-01T10:00:00Z',
}
const anasMonday = {
    id: 's1', restaurant_id: 'r1', employee_id: 'e1', shift_date: MONDAY_AFTER,
    starts_at: '09:00:00', ends_at: '17:00:00', break_minutes: 30, published_at: '2026-09-01T10:00:00Z',
}

let made

function waitingOn(extra = {}) {
    const answer = {
        employees: { data: [ANA, LEO], error: null },
        absences: { data: [anasDayOff], error: null },
        roster_shifts: { data: [anasMonday], error: null },
        ...extra,
    }
    db = mockSupabase(answer)
    // Every query the page makes, so a test can say what was never asked.
    made = []
    db.from = vi.fn(table => {
        const query = makeQuery(answer[table] || { data: [], error: null })
        made.push([table, query])
        return query
    })
}

const deletedFrom = table => made.some(([t, q]) => t === table && q.delete.mock.calls.length > 0)

async function approveFreeingTheDay() {
    renderWithRouter(<RosterPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Approve and remove 1 shift' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, remove the shift' }))
}

// Approving used to take the shifts off first and then mark the request, and
// the second write matched nothing if Ana had taken her request back in the
// meantime. Her Monday was gone with nothing saying what it had been.
describe('answering time off', () => {
    beforeEach(() => {
        me = { id: 'u-owner', role: 'owner', full_name: 'The Owner' }
        waitingOn()
    })

    it('is one call that takes the shifts off and writes the answer together', async () => {
        db.rpc = vi.fn(() => Promise.resolve({
            data: { ...anasDayOff, status: 'approved', cleared_shifts: [{ date: MONDAY_AFTER, starts_at: '09:00:00', ends_at: '17:00:00' }] },
            error: null,
        }))
        await approveFreeingTheDay()

        await waitFor(() => expect(db.rpc).toHaveBeenCalledWith('answer_time_off', {
            request_id: 'a1', answer: 'approved', clear_shift_ids: ['s1'],
        }))
        expect(deletedFrom('roster_shifts')).toBe(false)
        expect(made.some(([t, q]) => t === 'absences' && q.update.mock.calls.length > 0)).toBe(false)
    })

    it('says so when the request was already answered or taken back', async () => {
        db.rpc = vi.fn(() => Promise.resolve({
            data: null,
            error: { code: 'P0001', message: 'This request has already been answered or was taken back' },
        }))
        await approveFreeingTheDay()

        expect(await screen.findByText('This request has already been answered or was taken back'))
            .toBeInTheDocument()
        expect(deletedFrom('roster_shifts')).toBe(false)
    })

    // Leo is the store manager and on the roster himself. His own holiday is an
    // owner's to say yes to, and the mail already went to the owners.
    it('does not offer a store manager their own request to answer', async () => {
        me = { id: 'u-leo', role: 'store_manager', full_name: 'Leo' }
        const leosHoliday = { ...anasDayOff, id: 'a2', employee_id: 'e2', kind: 'holiday' }
        waitingOn({ absences: { data: [anasDayOff, leosHoliday], error: null } })
        renderWithRouter(<RosterPage />)

        expect(await screen.findByText('Waiting for an owner to approve')).toBeInTheDocument()
        expect(screen.getAllByRole('button', { name: 'Review' })).toHaveLength(1)
    })

    it('still offers an owner every request', async () => {
        const leosHoliday = { ...anasDayOff, id: 'a2', employee_id: 'e2', kind: 'holiday' }
        waitingOn({ absences: { data: [anasDayOff, leosHoliday], error: null } })
        renderWithRouter(<RosterPage />)

        await screen.findAllByRole('button', { name: 'Review' })
        expect(screen.getAllByRole('button', { name: 'Review' })).toHaveLength(2)
        expect(screen.queryByText('Waiting for an owner to approve')).toBeNull()
    })

    it('declines through the same call, freeing nothing', async () => {
        db.rpc = vi.fn(() => Promise.resolve({ data: { ...anasDayOff, status: 'declined' }, error: null }))
        renderWithRouter(<RosterPage />)
        fireEvent.click(await screen.findByRole('button', { name: 'Review' }))
        fireEvent.click(await screen.findByRole('button', { name: 'Decline' }))

        await waitFor(() => expect(db.rpc).toHaveBeenCalledWith('answer_time_off', {
            request_id: 'a1', answer: 'declined', clear_shift_ids: [],
        }))
    })
})

describe('holiday hours on the week', () => {
    const SUNDAY = weekStartOf(todayISO())
    const published = [{ ...tables.roster_shifts[0], published_at: '2026-01-01T10:00:00Z' }]
    let written
    let asked
    let refuse

    function hours({ rows = [], readFails = false } = {}) {
        written = []
        asked = []
        refuse = false
        const usual = db.from
        db.from = vi.fn(table => {
            if (table === 'roster_shifts') return tableOf(published)
            if (table !== 'holiday_hours') return usual(table)
            const query = makeQuery(readFails
                ? { data: null, error: { message: 'offline' } }
                : { data: rows, error: null })
            query.eq = vi.fn((column, value) => { asked.push([column, value]); return query })
            query.upsert = vi.fn(values => {
                written.push(...values)
                return makeQuery({ data: null, error: refuse ? { message: 'Refused by the database.' } : null })
            })
            return query
        })
    }
    const box = () => screen.findByLabelText(/^Holiday hours for Ana, week of/)
    const share = () => screen.getByRole('button', { name: 'Share as a picture' })

    it('reads this week’s, shows them and writes what is typed', async () => {
        hours({ rows: [{ employee_id: 'emp1', week_start: SUNDAY, hours: 8 }] })
        renderWithRouter(<RosterPage />)
        const field = await box()
        expect(field).toHaveValue('8')
        expect(asked).toContainEqual(['week_start', SUNDAY])

        await userEvent.clear(field)
        await userEvent.type(field, '21')
        await userEvent.tab()

        await waitFor(() => expect(written).toEqual([
            { restaurant_id: 'r1', employee_id: 'emp1', week_start: SUNDAY, hours: 21 },
        ]))
        await waitFor(() => expect(field).toHaveValue('21'))
        // The shifts and what has gone out are left as they were.
        expect(screen.getByText('This week is published. Send it out.')).toBeInTheDocument()
        expect(share()).toBeEnabled()
    })

    it('says when a save is refused, and puts the box back', async () => {
        hours()
        renderWithRouter(<RosterPage />)
        const field = await box()
        refuse = true
        await userEvent.type(field, '21')
        await userEvent.tab()
        expect(await screen.findByText('Not saved')).toBeInTheDocument()
        expect(field).toHaveValue('')
    })

    it('neither types nor shares hours it could not read', async () => {
        hours({ readFails: true })
        renderWithRouter(<RosterPage />)
        expect(await box()).toBeDisabled()
        expect(screen.getByText(/holiday hours could not be read, so none can be typed/)).toBeInTheDocument()
        expect(share()).toBeDisabled()
        expect(screen.getByText('The holiday hours could not be read, so the week cannot be shared.')).toBeInTheDocument()
    })
})

// The things that happen while a figure is still on its way.
describe('holiday hours still being saved', () => {
    const SUNDAY = weekStartOf(todayISO())
    const shiftRow = tables.roster_shifts[0]
    const paid = hours => [{ employee_id: 'emp1', week_start: SUNDAY, hours }]
    let rows
    // Set to hold the next write, or the next reading, until the test lets go.
    let holdWrite
    let holdRead

    beforeEach(() => {
        rows = paid(8)
        holdWrite = null
        holdRead = null
        pictured.mockClear()
        URL.createObjectURL = vi.fn(() => 'blob:x')
        URL.revokeObjectURL = vi.fn()
        HTMLAnchorElement.prototype.click = vi.fn()
    })

    function hours({ published = true } = {}) {
        const shifts = [{ ...shiftRow, published_at: published ? '2026-01-01T10:00:00Z' : null }]
        const usual = db.from
        db.from = vi.fn(table => {
            if (table === 'roster_shifts') return tableOf(shifts)
            if (table !== 'holiday_hours') return usual(table)
            const query = makeQuery({ data: rows, error: null })
            const select = query.select
            query.select = vi.fn((...args) => {
                if (!holdRead) return select(...args)
                const held = heldQuery({ data: rows, error: null })
                holdRead.push(held.release)
                holdRead = null
                return held.chain
            })
            query.upsert = vi.fn(values => {
                const land = error => {
                    if (!error) rows = paid(values[0].hours)
                    return { data: null, error }
                }
                if (!holdWrite) return makeQuery(land(null))
                let answer
                const answered = new Promise(resolve => { answer = error => resolve(land(error)) })
                holdWrite.push(answer)
                holdWrite = null
                return { then: (...then) => answered.then(...then) }
            })
            return query
        })
    }
    const box = () => screen.findByLabelText(/^Holiday hours for Ana, week of/)
    const share = () => screen.getByRole('button', { name: /Share as a picture|Saving hours/ })
    async function type(figure) {
        const field = await box()
        await userEvent.clear(field)
        await userEvent.type(field, figure)
        return field
    }
    const tick = () => new Promise(resolve => setTimeout(resolve, 30))

    it('shares the figure typed, on the one press that left the box', async () => {
        hours()
        renderWithRouter(<RosterPage />)
        await type('21')
        const writes = []
        holdWrite = writes
        await userEvent.click(share())
        expect(pictured).not.toHaveBeenCalled()
        writes[0](null)
        await waitFor(() => expect(pictured).toHaveBeenCalledTimes(1))
        expect(pictured.mock.calls[0][0].people[0].holiday).toBe('21.00')
    })

    it('makes no picture when that figure is refused', async () => {
        hours()
        renderWithRouter(<RosterPage />)
        await type('21')
        const writes = []
        holdWrite = writes
        await userEvent.click(share())
        writes[0]({ message: 'Refused by the database.' })
        expect(await screen.findByText('The holiday hours were not saved, so nothing was made.')).toBeInTheDocument()
        expect(pictured).not.toHaveBeenCalled()
    })

    it('asks for one more press when the phone has stopped listening', async () => {
        hours()
        const late = Object.assign(new Error('no'), { name: 'NotAllowedError' })
        navigator.canShare = () => true
        navigator.share = () => Promise.reject(late)
        try {
            renderWithRouter(<RosterPage />)
            await box()
            await userEvent.click(share())
            expect(await screen.findByText('Press Share as a picture again.')).toBeInTheDocument()
        } finally {
            delete navigator.canShare
            delete navigator.share
        }
    })

    it('keeps a saved figure over an older reading that comes back after it', async () => {
        hours({ published: false })
        renderWithRouter(<RosterPage />)
        const field = await box()
        const reads = []
        holdRead = reads
        // Publishing reads the week again, quietly.
        await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
        await waitFor(() => expect(reads).toHaveLength(1))
        await type('21')
        await userEvent.tab()
        await waitFor(() => expect(rows).toEqual(paid(21)))
        await tick()
        reads[0]()
        await tick()
        expect(field).toHaveValue('21')
    })

    it('names the person and the week of a save refused after moving on', async () => {
        hours()
        renderWithRouter(<RosterPage />)
        await type('21')
        const writes = []
        holdWrite = writes
        await userEvent.click(screen.getByRole('button', { name: 'Next week' }))
        await waitFor(() => expect(writes).toHaveLength(1))
        await tick()
        writes[0]({ message: 'Refused by the database.' })
        expect(await screen.findByText(
            new RegExp(`^Ana's holiday hours for the week of ${shortDate(SUNDAY)} were not saved\\. .*Refused`),
        )).toBeInTheDocument()
    })

    it('has Time off wait for it before reading', async () => {
        hours()
        renderWithRouter(<RosterPage />)
        await type('21')
        const writes = []
        holdWrite = writes
        await userEvent.click(screen.getByRole('button', { name: 'Time off' }))
        const dialog = await screen.findByRole('dialog', { name: 'Time off' })
        await tick()
        expect(within(dialog).getByText('Reading...')).toBeInTheDocument()
        writes[0](null)
        await waitFor(() => expect(within(dialog).queryByText('Reading...')).not.toBeInTheDocument())
    })
})
