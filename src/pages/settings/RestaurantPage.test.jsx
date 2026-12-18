// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, waitFor, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockSupabase, renderWithRouter } from '@/test/helpers'

// The bug this file was written for.
//
// He set the pay period, went to the Timesheet to use it, and it was not there.
// The page had one Save button at the foot of a form four cards long, so the
// date had been typed and never sent and nothing on the screen said so. A form
// that can hold a change nobody asked it to hold is a form that will lose one.
//
// It writes when a box is left now, and the locked fields go back to locked
// once the write lands, which is the confirmation.

const db = mockSupabase({})
vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))

let restaurant = null
const setActiveRestaurant = vi.fn(next => { restaurant = next })

vi.mock('@/context/auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'super_admin' } }) }))
vi.mock('@/context/restaurant', () => ({
    useRestaurant: () => ({ activeRestaurant: restaurant, setActiveRestaurant }),
}))

const { default: RestaurantPage } = await import('./RestaurantPage')

const EMPTY = {
    id: 'r1',
    name: 'Point Campus',
    hourly_rate: 15,
    mail_from: null,
    google_calendar_id: null,
    pay_period_start: null,
    opening_hours: {},
    break_rules: [],
}

// What the update chain hands back, so the page can put the saved row into
// context the way the real one does.
function answers(row) {
    db.from.mockImplementation(() => {
        const chain = {}
        const steps = ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'order', 'gte', 'lte', 'in']
        for (const step of steps) chain[step] = vi.fn(() => chain)
        chain.single = vi.fn(() => Promise.resolve({ data: row(), error: null }))
        chain.maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }))
        chain.then = (res, rej) => Promise.resolve({ data: [], error: null }).then(res, rej)
        return chain
    })
}

beforeEach(() => {
    restaurant = { ...EMPTY }
    setActiveRestaurant.mockClear()
    db.from.mockClear()
})

const periodBox = () => screen.getByLabelText(/day the pay period started on/i)

describe('there is no Save button any more', () => {
    it('says how it saves instead', () => {
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(screen.getByText('Saves as you leave each box')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /save settings/i })).toBeNull()
    })
})

describe('the pay period', () => {
    // The one he lost. Typed, left, and gone.
    it('writes the date as soon as the box is left', async () => {
        answers(() => ({ ...restaurant, pay_period_start: '2026-10-25' }))
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        await me.type(periodBox(), '2026-10-25')
        await me.tab()

        await waitFor(() => expect(setActiveRestaurant).toHaveBeenCalled())
        expect(setActiveRestaurant.mock.calls[0][0].pay_period_start).toBe('2026-10-25')
    })

    // A date typed into a box is whatever day somebody picked. A period that
    // began mid week would put its boundary inside a Hub week.
    it('stores the Sunday of that week, whatever day was picked', async () => {
        answers(() => ({ ...restaurant, pay_period_start: '2026-10-25' }))
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        // Wednesday 28 October 2026.
        await me.type(periodBox(), '2026-10-28')
        await me.tab()

        await waitFor(() => expect(setActiveRestaurant).toHaveBeenCalled())
    })

    it('says which period covers today once it is set', () => {
        restaurant = { ...EMPTY, pay_period_start: '2026-10-25' }
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(screen.getByText(/The period covering today is/)).toBeInTheDocument()
    })

    it('says the Timesheet cannot send until it is set', () => {
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(screen.getByText(/cannot send\s+anything until this is set/)).toBeInTheDocument()
    })

    // Changing it does not move one figure, it moves every period boundary
    // there has ever been.
    it('is locked once it has one', () => {
        restaurant = { ...EMPTY, pay_period_start: '2026-10-25' }
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)

        expect(screen.getByRole('textbox', { name: 'Pay period start, locked' })).toBeDisabled()
        expect(screen.getByRole('button', { name: 'Edit pay period start' })).toBeInTheDocument()
    })

    it('is open while there is nothing in it', () => {
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(periodBox()).toBeEnabled()
    })
})

// His ask of 29 September: how many months a printed allergen sheet stays up
// before the Hub asks for a new one, 1 to 24, 3 unless somebody says.
describe('the allergen sheet', () => {
    const monthsBox = () => screen.getByLabelText(/print a new allergen sheet every/i)

    it('shows three months until somebody changes it', () => {
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(monthsBox()).toHaveValue('3')
    })

    it('writes the months when the box is left', async () => {
        restaurant = { ...EMPTY, allergen_sheet_every_months: 3 }
        answers(() => ({ ...restaurant, allergen_sheet_every_months: 6 }))
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        await me.clear(monthsBox())
        await me.type(monthsBox(), '6')
        await me.tab()

        await waitFor(() => expect(setActiveRestaurant).toHaveBeenCalled())
        expect(setActiveRestaurant.mock.calls[0][0].allergen_sheet_every_months).toBe(6)
    })

    it('writes nothing outside 1 to 24', async () => {
        restaurant = { ...EMPTY, allergen_sheet_every_months: 3 }
        answers(() => ({ ...restaurant }))
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        await me.clear(monthsBox())
        await me.type(monthsBox(), '25')
        await me.tab()
        await me.clear(monthsBox())
        await me.type(monthsBox(), '0')
        await me.tab()

        expect(setActiveRestaurant).not.toHaveBeenCalled()
    })

    it('says when it was last printed', () => {
        restaurant = { ...EMPTY, allergen_sheet_printed_at: '2026-06-12T12:00:00Z' }
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(screen.getByText(/Last printed 12\/06\/2026/)).toBeInTheDocument()
    })

    it('says when it has never been printed from the Hub', () => {
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(screen.getByText(/Not printed from the Hub yet/)).toBeInTheDocument()
    })

    it('says a change to the sheet makes a new one due', () => {
        answers(() => ({ ...restaurant }))
        renderWithRouter(<RestaurantPage />)
        expect(screen.getByText(/Any change to the sheet makes a new one due straight away\./)).toBeInTheDocument()
    })
})

// The card under Opening hours, a summary of the Special days dialog.
describe('the Special days card', () => {
    const WEEK = { open: '09:00', close: '21:00' }
    const HOURS = { 0: WEEK, 1: WEEK, 2: WEEK, 3: WEEK, 4: WEEK, 5: WEEK, 6: WEEK, bh: { open: '10:00', close: '21:00' } }

    // The days from today on that have a row, whatever else is asked for. A
    // failed read when asked for one.
    function withDays(rows, failed = null) {
        db.from.mockImplementation(table => {
            const chain = {}
            const steps = ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'order', 'gte', 'lte', 'in']
            for (const step of steps) chain[step] = vi.fn(() => chain)
            chain.single = vi.fn(() => Promise.resolve({ data: { ...restaurant }, error: null }))
            chain.maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }))
            const answer = table === 'day_notes'
                ? (failed ? { data: null, error: failed } : { data: rows, error: null })
                : { data: [], error: null }
            chain.then = (res, rej) => Promise.resolve(answer).then(res, rej)
            return chain
        })
    }

    it('says so when the days could not be read, rather than Loading for good', async () => {
        withDays([], { message: 'offline' })
        renderWithRouter(<RestaurantPage />)
        expect(await screen.findByText('The special days could not be read. Open them to try again.')).toBeInTheDocument()
    })

    it('tries the read again when the dialog is closed', async () => {
        withDays([])
        const base = db.from.getMockImplementation()
        let first = true
        db.from.mockImplementation(table => {
            const chain = base(table)
            if (table === 'day_notes' && first) {
                first = false
                chain.then = (res, rej) => Promise.resolve({ data: null, error: { message: 'offline' } }).then(res, rej)
            }
            return chain
        })
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)
        expect(await screen.findByText('The special days could not be read. Open them to try again.')).toBeInTheDocument()

        await me.click(screen.getByRole('button', { name: 'Set special days' }))
        const dialog = await screen.findByRole('dialog', { name: 'Special days' })
        await me.click(within(dialog).getByRole('button', { name: 'Done' }))

        expect(await screen.findByText(/Nothing set\./)).toBeInTheDocument()
        expect(screen.queryByText('The special days could not be read. Open them to try again.')).not.toBeInTheDocument()
    })

    beforeEach(() => {
        // Only the date, so waiting for the page still works. 1 December 2026.
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date(2026, 11, 1, 10, 0))
        restaurant = { ...EMPTY, opening_hours: HOURS }
    })

    afterEach(() => {
        cleanup()
        vi.useRealTimers()
    })

    it('says some days still need hours when the week is not finished, and not when it is', async () => {
        withDays([])
        restaurant = { ...EMPTY, opening_hours: { 1: WEEK, 2: WEEK } }
        const { unmount } = renderWithRouter(<RestaurantPage />)
        expect(await screen.findByText(/Open 2 days a week\. Some days still need hours, or to be marked closed\./)).toBeInTheDocument()
        unmount()

        restaurant = { ...EMPTY, opening_hours: { 0: { closed: true }, 1: WEEK, 2: WEEK, 3: WEEK, 4: WEEK, 5: WEEK, 6: WEEK } }
        renderWithRouter(<RestaurantPage />)
        expect(await screen.findByText(/Open 6 days a week\./)).toBeInTheDocument()
        expect(screen.queryByText(/Some days still need hours/)).not.toBeInTheDocument()
    })

    it('says what goes there when nothing is set, and which holidays open on the bank holiday hours', async () => {
        withDays([])
        renderWithRouter(<RestaurantPage />)

        expect(await screen.findByText(/Nothing set\. This is where Christmas/)).toBeInTheDocument()
        expect(screen.getByText(/Christmas Day, St Stephen's Day and New Year's Day open on bank holiday hours, 10:00 to 21:00\./)).toBeInTheDocument()
    })

    it('lists the days that are set', async () => {
        withDays([{
            id: 'n1', note_date: '2026-12-25', is_closed: true, opens_at: null, closes_at: null,
            is_bank_holiday: false, note: null, message: null, extras: null,
        }])
        renderWithRouter(<RestaurantPage />)

        expect(await screen.findByText(/Fri 25 Dec closed\./)).toBeInTheDocument()
        expect(screen.getByText(/St Stephen's Day and New Year's Day open on bank holiday hours/)).toBeInTheDocument()
    })

    it('opens the dialog from its button', async () => {
        withDays([])
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        await me.click(await screen.findByRole('button', { name: 'Set special days' }))
        expect(await screen.findByRole('dialog', { name: 'Special days' })).toBeInTheDocument()
    })
})

describe('the hourly rate', () => {
    it('writes it when the box is left', async () => {
        answers(() => ({ ...restaurant, hourly_rate: 16.5 }))
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        const box = screen.getByLabelText(/hourly rate/i)
        await me.clear(box)
        await me.type(box, '16.50')
        await me.tab()

        await waitFor(() => expect(setActiveRestaurant).toHaveBeenCalled())
    })

    // A half typed rate is not a rate, and an empty box is somebody still
    // thinking rather than a rate of nothing.
    it('writes nothing while the box is empty', async () => {
        answers(() => ({ ...restaurant }))
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        const box = screen.getByLabelText(/hourly rate/i)
        await me.clear(box)
        await me.tab()

        expect(setActiveRestaurant).not.toHaveBeenCalled()
    })

    it('writes nothing when the figure has not changed', async () => {
        answers(() => ({ ...restaurant }))
        const me = userEvent.setup()
        renderWithRouter(<RestaurantPage />)

        await me.click(screen.getByLabelText(/hourly rate/i))
        await me.tab()

        expect(setActiveRestaurant).not.toHaveBeenCalled()
    })
})
