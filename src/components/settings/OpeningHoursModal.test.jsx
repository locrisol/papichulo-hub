// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { makeQuery } from '@/test/helpers'

// Every weekday has to be answered, with hours or with Closed every week, before
// the dialog will save.

const made = []
const db = {
    from: vi.fn(table => {
        const q = makeQuery({ data: { id: 'r1', opening_hours: {} }, error: null })
        made.push({ table, q })
        return q
    }),
}
vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))

let restaurant
const setActiveRestaurant = vi.fn()
vi.mock('@/context/restaurant', () => ({
    useRestaurant: () => ({ activeRestaurant: restaurant, setActiveRestaurant }),
}))

const { default: OpeningHoursModal } = await import('./OpeningHoursModal')

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEK = { open: '09:00', close: '17:00' }
const save = () => screen.getByRole('button', { name: 'Save' })

function pick(label, value) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function show() {
    render(<OpeningHoursModal onClose={() => {}} />)
}

beforeEach(() => {
    made.length = 0
    setActiveRestaurant.mockClear()
    restaurant = { id: 'r1', opening_hours: null }
})

afterEach(cleanup)

describe('OpeningHoursModal', () => {
    it('cannot be saved while a day has neither hours nor Closed', async () => {
        const me = userEvent.setup()
        show()
        expect(screen.getByText('Give every day its hours, or tick Closed every week.')).toBeInTheDocument()
        expect(save()).toBeDisabled()

        // Six days done is still not enough.
        for (const day of DAYS.slice(1)) await me.click(screen.getAllByLabelText('Closed every week')[DAYS.indexOf(day)])
        expect(save()).toBeDisabled()

        await me.click(screen.getAllByLabelText('Closed every week')[0])
        expect(save()).toBeEnabled()
    })

    it('saves a closed day as { closed: true } and a day with hours as its times', async () => {
        const me = userEvent.setup()
        show()
        for (const day of DAYS.slice(1)) {
            pick(`${day} opens`, '09:00')
            pick(`${day} closes`, '17:00')
        }
        await me.click(screen.getAllByLabelText('Closed every week')[0])
        await me.click(save())

        await waitFor(() => expect(setActiveRestaurant).toHaveBeenCalled())
        const update = made.find(m => m.table === 'restaurants').q.update.mock.calls[0][0]
        expect(update.opening_hours[0]).toEqual({ closed: true })
        expect(update.opening_hours[1]).toEqual(WEEK)
        expect(Object.keys(update.opening_hours)).toHaveLength(7)
    })

    it('loads a stored closed day ticked, without time boxes', () => {
        restaurant = { id: 'r1', opening_hours: { 0: { closed: true }, 1: WEEK } }
        show()
        expect(screen.getAllByLabelText('Closed every week')[0]).toBeChecked()
        expect(screen.getAllByLabelText('Closed every week')[1]).not.toBeChecked()
        expect(screen.queryByLabelText('Sunday opens')).toBeNull()
        expect(screen.getByLabelText('Monday opens')).toHaveValue('09:00')
    })

    it('fills only the days nobody has answered', async () => {
        const me = userEvent.setup()
        restaurant = { id: 'r1', opening_hours: { 0: { closed: true }, 1: WEEK, 2: { open: '10:00', close: '18:00' } } }
        show()
        await me.click(screen.getByRole('button', { name: 'Fill the empty days with the first one' }))

        // Closed stays closed, Tuesday keeps its own hours, the rest take Monday's.
        expect(screen.getAllByLabelText('Closed every week')[0]).toBeChecked()
        expect(screen.getByLabelText('Tuesday opens')).toHaveValue('10:00')
        expect(screen.getByLabelText('Wednesday opens')).toHaveValue('09:00')
        expect(screen.getByLabelText('Saturday closes')).toHaveValue('17:00')
        expect(save()).toBeEnabled()
    })

    it('still asks for both times when only one is given', () => {
        restaurant = { id: 'r1', opening_hours: { 0: { closed: true } } }
        show()
        pick('Monday opens', '09:00')
        expect(screen.getByText('A day needs both an opening and a closing time.')).toBeInTheDocument()
        expect(save()).toBeDisabled()
    })
})
