// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { makeQuery, heldQuery } from '@/test/helpers'

// A manager typing in somebody's time off, and freeing the days it lands on.
// It used to take the shifts off first and then write the time off that
// records them, so a write that failed left the shifts gone and nothing
// saying what they had been.

const DAY = '2026-10-12'
const ANA = { id: 'e1', full_name: 'Ana' }
const HER_MONDAY = {
    id: 's1', employee_id: 'e1', shift_date: DAY, starts_at: '09:00:00', ends_at: '17:00:00',
}

let calls
let insertFails
let deleteFails
// What the two tables of time off hold, what was written to the hours, and
// what was asked before anything was taken away.
let off
let paid
let written
let cleared
let asked
let hoursReadFails
let hoursWriteFails
// Set to keep a write, or a reading, on its way until the test lets it go.
let holdInsert
let holdReads
let failHoursDelete
vi.mock('@/lib/supabase', () => ({
    supabase: {
        from: table => {
            const data = { roster_shifts: [HER_MONDAY], absences: off, holiday_hours: paid }[table] || []
            const query = makeQuery(table === 'holiday_hours' && hoursReadFails
                ? { data: null, error: { message: 'offline' } }
                : { data, error: null })
            if (table === 'absences' && holdReads) {
                const usual = query.select
                query.select = vi.fn((...args) => {
                    if (!holdReads) return usual(...args)
                    const held = heldQuery({ data: off, error: null })
                    holdReads.push(held.release)
                    return held.chain
                })
            }
            query.upsert = vi.fn(rows => {
                calls.push(`${table} upsert`)
                written.push(...rows)
                return makeQuery({ data: null, error: hoursWriteFails ? { message: 'refused' } : null })
            })
            // The row as the database hands it back, for a save that asks.
            query.insert = vi.fn(row => {
                calls.push(`${table} insert`)
                if (holdInsert) {
                    const held = heldQuery({ data: { id: 'a1', ...row }, error: null })
                    holdInsert.push(held.release)
                    return held.chain
                }
                return makeQuery(insertFails
                    ? { data: null, error: { message: 'refused' } }
                    : { data: { id: 'a1', ...row }, error: null })
            })
            query.update = vi.fn(() => {
                calls.push(`${table} update`)
                if (holdInsert) {
                    const held = heldQuery({ data: null, error: null })
                    holdInsert.push(held.release)
                    return held.chain
                }
                return makeQuery({ data: null, error: null })
            })
            query.delete = vi.fn(() => {
                calls.push(`${table} delete`)
                if (deleteFails) return makeQuery({ data: null, error: { message: 'offline' } })
                const gone = makeQuery({
                    data: null,
                    error: table === 'holiday_hours' && failHoursDelete ? { message: 'offline' } : null,
                })
                if (table === 'holiday_hours') gone.in = vi.fn((_, weeks) => { cleared.push(...weeks); return gone })
                return gone
            })
            return query
        },
    },
}))
vi.mock('@/context/confirm', () => ({
    useConfirm: () => question => { asked.push(question); return Promise.resolve(true) },
}))

const { default: TimeOffDialog } = await import('./TimeOffDialog')

// The dialog brings its form into view, which jsdom has no notion of.
Element.prototype.scrollIntoView = () => {}

beforeEach(() => {
    calls = []
    insertFails = false
    deleteFails = false
    off = []
    paid = []
    written = []
    cleared = []
    asked = []
    hoursReadFails = false
    hoursWriteFails = false
    holdInsert = null
    holdReads = null
    failHoursDelete = false
})

async function freeHerMonday() {
    const { container } = render(
        <TimeOffDialog employees={[ANA]} initialEmployeeId="e1" restaurantId="r1" userId="u1" onClose={() => {}} />,
    )
    fireEvent.change(container.querySelectorAll('input[type="date"]')[0], { target: { value: DAY } })
    fireEvent.click(await screen.findByRole('button', { name: 'Add and remove 1 shift' }))
}

describe('freeing the days it lands on', () => {
    it('writes the time off first, and only then takes the shifts off', async () => {
        await freeHerMonday()
        await waitFor(() => expect(calls).toEqual(['absences insert', 'roster_shifts delete']))
    })

    it('leaves the shifts alone when the time off could not be written', async () => {
        insertFails = true
        await freeHerMonday()
        expect(await screen.findByText('refused')).toBeInTheDocument()
        expect(calls).toEqual(['absences insert'])
    })

    // The time off is written by then. The form stayed as it was, with the
    // button to free the day still on it, so pressing it again after the
    // error wrote the same time off twice, and a holiday's hours counted
    // twice on the timesheet and in the pay mail.
    it('holds on to the time off it wrote when the shifts would not come off', async () => {
        deleteFails = true
        await freeHerMonday()
        expect(await screen.findByText(/^Saved, but the shifts are still on the roster/)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Add and remove 1 shift' })).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        await waitFor(() => expect(calls).toContain('absences update'))
        expect(calls.filter(c => c === 'absences insert')).toHaveLength(1)
    })
})

// His, 17 October: opened from a day on the roster, or from time off tapped
// there, the form starts filled in.
describe('opening already filled in', () => {
    it('starts as a day off on the day picked, offering to free her shift', async () => {
        const { container } = render(
            <TimeOffDialog employees={[ANA]} initialEmployeeId="e1" initialDate={DAY} restaurantId="r1" userId="u1" onClose={() => {}} />,
        )
        expect(container.querySelectorAll('input[type="date"]')[0]).toHaveValue(DAY)
        expect(container.querySelectorAll('select')[1]).toHaveValue('day_off')
        expect(await screen.findByRole('button', { name: 'Add and remove 1 shift' })).toBeInTheDocument()
    })

    it('opens one piece of time off to change', () => {
        const sick = { id: 'a9', employee_id: 'e1', kind: 'sick', starts_on: DAY, ends_on: DAY, status: 'approved' }
        render(
            <TimeOffDialog employees={[ANA]} initialAbsence={sick} restaurantId="r1" userId="u1" onClose={() => {}} />,
        )
        expect(screen.getByText(/^Change the off sick on/)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    })
})

// Holiday hours are a week's, Sunday to Saturday, not a share of the holiday.
describe('the hours of a holiday', () => {
    // Sunday 20 December to Saturday 9 January: three weeks.
    const holiday = {
        id: 'a5', employee_id: 'e1', kind: 'holiday', status: 'approved',
        starts_on: '2026-12-20', ends_on: '2027-01-09',
    }
    const row = (week_start, hours) => ({ employee_id: 'e1', week_start, hours })
    const first = /^Sun 20 Dec to Sat 26 Dec/
    const second = /^Sun 27 Dec to Sat 2 Jan/
    const third = /^Sun 3 Jan to Sat 9 Jan/

    function open(absence) {
        const view = render(
            <TimeOffDialog employees={[ANA]} initialEmployeeId="e1" initialAbsence={absence} restaurantId="r1" userId="u1" onClose={() => {}} />,
        )
        const dates = () => view.container.querySelectorAll('input[type="date"]')
        return {
            from: value => fireEvent.change(dates()[0], { target: { value } }),
            to: value => fireEvent.change(dates()[1], { target: { value } }),
        }
    }
    const save = () => fireEvent.click(screen.getByRole('button', { name: /^(Save|Add time off)$/ }))

    it('gives a single week one box', async () => {
        const form = open()
        form.from('2026-12-22')
        form.to('2026-12-24')
        expect(await screen.findByLabelText('Hours, Sun 20 Dec to Sat 26 Dec')).toHaveValue('')
        expect(screen.queryByLabelText('Hours each week')).not.toBeInTheDocument()
    })

    it('fills every week from the one box, and writes a row for each', async () => {
        const form = open()
        form.from('2026-12-20')
        form.to('2027-01-09')
        await userEvent.type(await screen.findByLabelText('Hours each week'), '20')
        expect(screen.getByLabelText(first)).toHaveValue('20')
        expect(screen.getByLabelText(third)).toHaveValue('20')

        save()
        await waitFor(() => expect(calls).toEqual(['absences insert', 'holiday_hours upsert']))
        expect(written.map(w => [w.week_start, w.hours]))
            .toEqual([['2026-12-20', 20], ['2026-12-27', 20], ['2027-01-03', 20]])
    })

    it('shows what each week has, and writes only the one changed', async () => {
        off = [holiday]
        paid = [row('2026-12-20', 20), row('2026-12-27', 12.5)]
        open(holiday)
        const box = await screen.findByLabelText(second)
        expect(box).toHaveValue('12.5')
        expect(screen.getByLabelText(third)).toHaveValue('')
        expect(screen.getByLabelText('Hours each week')).toHaveAttribute('placeholder', 'Varies')

        await userEvent.clear(box)
        await userEvent.type(box, '16')
        save()
        await waitFor(() => expect(written).toHaveLength(1))
        expect(written[0]).toMatchObject({ week_start: '2026-12-27', hours: 16 })
        expect(cleared).toEqual([])
    })

    it('writes no hours when only the note changes', async () => {
        off = [holiday]
        paid = [row('2026-12-20', 20)]
        open(holiday)
        await screen.findByLabelText(first)
        fireEvent.change(screen.getByPlaceholderText('Optional note'), { target: { value: 'Home' } })
        save()
        await waitFor(() => expect(calls).toEqual(['absences update']))
        expect(asked).toHaveLength(0)
    })

    it('gives a week added by new dates the figure the others share', async () => {
        const two = { ...holiday, ends_on: '2027-01-02' }
        off = [two]
        paid = [row('2026-12-20', 20), row('2026-12-27', 20)]
        const form = open(two)
        await screen.findByLabelText(first)
        form.to('2027-01-09')
        expect(screen.getByLabelText(third)).toHaveValue('20')
        save()
        await waitFor(() => expect(written.map(w => w.week_start)).toEqual(['2027-01-03']))
    })

    it('leaves a half typed year without boxes', async () => {
        const form = open()
        form.from('0002-12-20')
        form.to('2027-01-09')
        expect(await screen.findByText('Hours can be typed for up to a year at a time.')).toBeInTheDocument()
    })

    it('will not save more than a week holds', async () => {
        const form = open()
        form.from('2026-12-22')
        await userEvent.type(await screen.findByLabelText(/^Hours, /), '200')
        expect(screen.getByText('A week holds from 0 to 168 hours.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Add time off' })).toBeDisabled()
    })

    it('asks before the hours of a week dropped by new dates are removed', async () => {
        off = [holiday]
        paid = [row('2026-12-20', 20), row('2027-01-03', 16)]
        const form = open(holiday)
        await screen.findByLabelText(first)
        form.to('2027-01-02')
        save()
        await waitFor(() => expect(cleared).toEqual(['2027-01-03']))
        expect(asked[0].message).toBe('16.00 hours in the week of 3 Jan will be removed too.')
    })

    it('takes the hours with a holiday that becomes something else', async () => {
        off = [holiday]
        paid = [row('2026-12-20', 20)]
        const { container } = render(
            <TimeOffDialog employees={[ANA]} initialAbsence={holiday} restaurantId="r1" userId="u1" onClose={() => {}} />,
        )
        await screen.findByLabelText(first)
        fireEvent.change(container.querySelectorAll('select')[1], { target: { value: 'unpaid' } })
        save()
        await waitFor(() => expect(cleared).toEqual(['2026-12-20']))
        expect(asked).toHaveLength(1)
    })

    it('says which hours go with a deleted holiday, and keeps another one’s week', async () => {
        const long = { ...holiday, ends_on: '2027-01-05' }
        // Theirs too, in the last week of the long one.
        const later = { ...holiday, id: 'a7', starts_on: '2027-01-08', ends_on: '2027-01-08' }
        off = [long, later]
        paid = [row('2026-12-20', 20), row('2027-01-03', 16)]
        open()
        await screen.findByText(/20\.00/)
        const theLongOne = screen.getByText(/17 days/).closest('div')
        fireEvent.click(within(theLongOne).getByRole('button', { name: 'Delete' }))
        await waitFor(() => expect(cleared).toEqual(['2026-12-20']))
        expect(asked[0].message).toContain('20.00 hours in the week of 20 Dec will be removed too.')
        expect(asked[0].message).not.toContain('3 Jan will be removed')
        expect(calls).toEqual(['absences delete', 'holiday_hours delete'])
    })

    it('asks nothing about hours for a request, and offers no boxes on one', async () => {
        const request = { ...holiday, status: 'requested' }
        off = [request]
        open(request)
        expect(screen.getByText('Hours can be typed once the holiday is approved.')).toBeInTheDocument()
        expect(screen.queryByLabelText('Hours each week')).not.toBeInTheDocument()
    })

    it('leaves the days and kind of a holiday alone while its hours are unread', async () => {
        off = [holiday]
        hoursReadFails = true
        const form = open(holiday)
        expect(await screen.findByText(/holiday hours could not be read, so none are shown/)).toBeInTheDocument()
        expect(screen.queryByLabelText('Hours each week')).not.toBeInTheDocument()

        form.to('2026-12-26')
        expect(screen.getByText(/the kind and the days cannot change/)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

        form.to('2027-01-09')
        fireEvent.change(screen.getByPlaceholderText('Optional note'), { target: { value: 'Home' } })
        save()
        await waitFor(() => expect(calls).toEqual(['absences update']))
    })

    it('still says the hours are unread when the kind is changed away', async () => {
        off = [holiday]
        hoursReadFails = true
        const { container } = render(
            <TimeOffDialog employees={[ANA]} initialAbsence={holiday} restaurantId="r1" userId="u1" onClose={() => {}} />,
        )
        await screen.findByText(/holiday hours could not be read, so none are shown/)
        fireEvent.change(container.querySelectorAll('select')[1], { target: { value: 'unpaid' } })
        expect(screen.getByText(/holiday hours could not be read, so none are shown/)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    })

    it('will not delete a holiday whose hours it cannot see', async () => {
        off = [holiday]
        hoursReadFails = true
        open()
        fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
        expect(await screen.findByText(/this holiday cannot be deleted/)).toBeInTheDocument()
        expect(asked).toHaveLength(0)
        expect(calls).toEqual([])
    })

    // The week added was filled in from the other one, never typed.
    it('writes a filled in week on the second press when the first was refused', async () => {
        const one = { ...holiday, ends_on: '2026-12-26' }
        off = [one]
        paid = [row('2026-12-20', 20)]
        const form = open(one)
        await screen.findByLabelText(/^Hours, /)
        form.to('2027-01-02')
        hoursWriteFails = true
        save()
        await screen.findByText(/^Saved, but the holiday hours were not/)
        expect(screen.getByLabelText(second)).toHaveValue('20')

        hoursWriteFails = false
        written = []
        save()
        await waitFor(() => expect(written.map(w => [w.week_start, w.hours])).toEqual([['2026-12-27', 20]]))
    })

    it('keeps what was read when reading again fails, so a second press writes', async () => {
        const form = open()
        form.from('2026-12-22')
        await userEvent.type(await screen.findByLabelText(/^Hours, /), '20')
        hoursWriteFails = true
        hoursReadFails = true
        save()
        await screen.findByText(/^Saved, but the holiday hours were not.*offline|offline/)
        expect(screen.getByLabelText(/^Hours, /)).toHaveValue('20')

        hoursWriteFails = false
        written = []
        save()
        await waitFor(() => expect(written).toHaveLength(1))
    })

    const BEA = { id: 'e2', full_name: 'Bea' }
    const two = () => render(
        <TimeOffDialog employees={[ANA, BEA]} initialEmployeeId="e1" restaurantId="r1" userId="u1" onClose={() => {}} />,
    )
    const who = () => screen.getAllByRole('combobox')[0]

    it('holds the person box while it is saving', async () => {
        two()
        fireEvent.change(document.querySelectorAll('input[type="date"]')[0], { target: { value: '2026-12-22' } })
        await screen.findByLabelText(/^Hours, /)
        holdInsert = []
        save()
        await waitFor(() => expect(who()).toBeDisabled())
        holdInsert[0]()
        await waitFor(() => expect(who()).toBeEnabled())
    })

    it('ignores a reading that comes back for somebody no longer picked', async () => {
        two()
        fireEvent.change(document.querySelectorAll('input[type="date"]')[0], { target: { value: '2026-12-22' } })
        await screen.findByLabelText(/^Hours, /)
        const held = []
        holdReads = held
        // What the held reading of Ana's will come back with.
        off = [holiday]
        save()
        await waitFor(() => expect(held).toHaveLength(1))
        holdReads = null
        off = []
        await waitFor(() => expect(who()).toBeEnabled())
        fireEvent.change(who(), { target: { value: 'e2' } })
        await screen.findByText('Nothing recorded.')

        held[0]()
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(screen.getByText('Nothing recorded.')).toBeInTheDocument()
    })

    it('says a week two holidays share is for both', async () => {
        const early = { ...holiday, id: 'b1', starts_on: '2026-12-21', ends_on: '2026-12-22' }
        const late = { ...holiday, id: 'b2', starts_on: '2026-12-26', ends_on: '2026-12-26' }
        off = [early, late]
        paid = [row('2026-12-20', 16)]
        open(early)
        expect(await screen.findAllByText('16.00 hours for the week, shared with another holiday')).toHaveLength(2)
        expect(screen.getByText('Shared with another holiday: one figure for the whole week.')).toBeInTheDocument()
    })

    it.each(['Add a new one instead', 'Edit', 'person'])('drops the message on %s', async how => {
        off = [holiday]
        render(<TimeOffDialog employees={[ANA, BEA]} initialAbsence={holiday} restaurantId="r1" userId="u1" onClose={() => {}} />)
        await screen.findByLabelText('Hours each week')
        await userEvent.type(screen.getByLabelText('Hours each week'), '20')
        hoursWriteFails = true
        save()
        await screen.findByText(/^Saved, but the holiday hours were not/)
        await waitFor(() => expect(who()).toBeEnabled())
        if (how === 'person') fireEvent.change(who(), { target: { value: 'e2' } })
        else fireEvent.click(screen.getByRole('button', { name: how }))
        expect(screen.queryByText(/^Saved, but the holiday hours were not/)).not.toBeInTheDocument()
    })

    it('keeps the message left by a delete of the one being changed', async () => {
        off = [holiday]
        paid = [row('2026-12-20', 20)]
        hoursWriteFails = true
        open(holiday)
        await screen.findByLabelText(first)
        failHoursDelete = true
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
        expect(await screen.findByText(/^The time off is deleted, but its holiday hours/)).toBeInTheDocument()
    })

    it('stays on the saved holiday when the hours are refused', async () => {
        hoursWriteFails = true
        const form = open()
        form.from('2026-12-22')
        await userEvent.type(await screen.findByLabelText(/^Hours, /), '20')
        save()
        expect(await screen.findByText(/^Saved, but the holiday hours were not/)).toBeInTheDocument()
        hoursWriteFails = false
        save()
        await waitFor(() => expect(calls).toEqual([
            'absences insert', 'holiday_hours upsert', 'absences update', 'holiday_hours upsert',
        ]))
    })

    it('lists a holiday by what its weeks have', async () => {
        off = [holiday, { ...holiday, id: 'a8', starts_on: '2027-03-07', ends_on: '2027-03-08' }]
        paid = [row('2026-12-20', 20), row('2026-12-27', 20), row('2027-01-03', 20)]
        open()
        expect(await screen.findByText('20.00 hours each week')).toBeInTheDocument()
        expect(screen.getByText('No hours yet')).toBeInTheDocument()
    })
})

describe('after a write, and while one is running', () => {
    const holiday = {
        id: 'a5', employee_id: 'e1', kind: 'holiday', status: 'approved',
        starts_on: '2026-12-20', ends_on: '2026-12-26',
    }
    const dialog = props => render(
        <TimeOffDialog employees={[ANA]} initialEmployeeId="e1" restaurantId="r1" userId="u1" onClose={() => {}} {...props} />,
    )
    const day = value => fireEvent.change(document.querySelectorAll('input[type="date"]')[0], { target: { value } })

    it('knows what was written when reading it back fails, and deletes it with the holiday', async () => {
        dialog()
        day('2026-12-22')
        await userEvent.type(await screen.findByLabelText(/^Hours, /), '20')
        hoursReadFails = true
        fireEvent.click(screen.getByRole('button', { name: 'Add time off' }))
        fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
        await waitFor(() => expect(cleared).toEqual(['2026-12-20']))
        expect(asked[0].message).toContain('20.00 hours in the week of 20 Dec will be removed too.')
    })

    it('reads nothing until what it was told to wait for is done', async () => {
        let done
        const beforeRead = () => new Promise(resolve => { done = resolve })
        off = [holiday]
        dialog({ beforeRead })
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(screen.getByText('Reading...')).toBeInTheDocument()
        done()
        expect(await screen.findByRole('button', { name: 'Delete' })).toBeInTheDocument()
    })

    it('holds Edit, Delete and Add a new one while it saves', async () => {
        off = [holiday]
        dialog({ initialAbsence: holiday })
        await screen.findByRole('button', { name: 'Delete' })
        holdInsert = []
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        const names = ['Edit', 'Delete', 'Add a new one instead']
        await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled())
        for (const name of names) expect(screen.getByRole('button', { name })).toBeDisabled()
        holdInsert[0]()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled())
    })
})
