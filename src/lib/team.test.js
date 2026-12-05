import { describe, it, expect } from 'vitest'
import {
    isWorkingOn,
    onTheRoster,
    whoCanWorkOn,
    employeeStatus,
    sortEmployees,
    nextSortOrder,
    linkableUsers,
    employeeProblem,
    employeeNote,
    nextColour,
    POSITION_COLOURS,
    employeeRow,
    newPermissionArrived,
    keepRenewal,
    EMPTY_EMPLOYEE,
} from '@/lib/team'

const emp = (id, full_name, sort_order = 0, extra = {}) => ({ id, full_name, sort_order, ...extra })

// The rows of a week on the roster.
describe('onTheRoster', () => {
    const WEEK = ['2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10']

    it('is everybody working any day of the week, in the manager\'s order', () => {
        const people = [emp('b', 'Ben', 2), emp('a', 'Ana', 1), emp('c', 'Cal', 3, { ended_on: '2026-06-30' })]
        expect(onTheRoster(people, WEEK, []).map(e => e.id)).toEqual(['a', 'b'])
    })

    // Somebody who left in June is not a row on October's roster. Somebody
    // who left on the 30th and is still on Friday's is, or the shift is
    // counted everywhere and cannot be opened from anywhere.
    it('keeps a row for somebody who has gone but still has a shift that week', () => {
        const people = [emp('a', 'Ana', 1), emp('c', 'Cal', 2, { ended_on: '2026-09-30' })]
        const shifts = [{ id: 's1', employee_id: 'c', shift_date: '2026-10-09' }]
        expect(onTheRoster(people, WEEK, shifts).map(e => e.id)).toEqual(['a', 'c'])
    })
})

// Who a shift on one day can be given to. The week's rows now include
// somebody who has gone but still has a shift in it, and the shift box offered
// them for any day of that week.
describe('whoCanWorkOn', () => {
    const people = [emp('a', 'Ana', 1), emp('c', 'Cal', 2, { ended_on: '2026-10-07' })]

    it('is the people working here that day', () => {
        expect(whoCanWorkOn(people, '2026-10-09').map(e => e.id)).toEqual(['a'])
        expect(whoCanWorkOn(people, '2026-10-06').map(e => e.id)).toEqual(['a', 'c'])
    })

    // Opening the shift Cal still has after his last day, so it can be given
    // to somebody else or taken off.
    it('keeps whoever the shift is already on', () => {
        expect(whoCanWorkOn(people, '2026-10-09', 'c').map(e => e.id)).toEqual(['a', 'c'])
    })
})

describe('isWorkingOn', () => {
    it('is working between the two dates', () => {
        const e = emp('1', 'Ana', 0, { started_on: '2026-01-01', ended_on: '2026-12-31' })
        expect(isWorkingOn(e, '2026-06-01')).toBe(true)
    })

    it('is not working before they start or after they finish', () => {
        const e = emp('1', 'Ana', 0, { started_on: '2026-03-01', ended_on: '2026-06-30' })
        expect(isWorkingOn(e, '2026-02-28')).toBe(false)
        expect(isWorkingOn(e, '2026-07-01')).toBe(false)
    })

    it('counts the first and last day as worked', () => {
        const e = emp('1', 'Ana', 0, { started_on: '2026-03-01', ended_on: '2026-06-30' })
        expect(isWorkingOn(e, '2026-03-01')).toBe(true)
        expect(isWorkingOn(e, '2026-06-30')).toBe(true)
    })

    it('treats no start date as always having been here', () => {
        // The people already on the books when the list is first typed in.
        expect(isWorkingOn(emp('1', 'Ana'), '2020-01-01')).toBe(true)
    })

    it('treats no end date as still here', () => {
        const e = emp('1', 'Ana', 0, { started_on: '2026-01-01' })
        expect(isWorkingOn(e, '2099-01-01')).toBe(true)
    })
})

describe('employeeStatus', () => {
    const today = '2026-08-23'

    it('says working when there is nothing else to say', () => {
        expect(employeeStatus(emp('1', 'Ana'), today).state).toBe('working')
    })

    it('says starting for somebody who has not begun', () => {
        const s = employeeStatus(emp('1', 'Ana', 0, { started_on: '2026-09-01' }), today)
        expect(s.state).toBe('starting')
        expect(s.date).toBe('2026-09-01')
    })

    it('says left once the last day has passed', () => {
        const s = employeeStatus(emp('1', 'Ana', 0, { ended_on: '2026-08-22' }), today)
        expect(s.state).toBe('left')
    })

    it('still counts the last day itself as here, not gone', () => {
        const s = employeeStatus(emp('1', 'Ana', 0, { ended_on: today }), today)
        expect(s.state).toBe('leaving')
    })

    it('has a state of its own for somebody working out their notice', () => {
        // They still have to be rostered, and somebody has to be thinking about
        // replacing them. Neither working nor left says that.
        const s = employeeStatus(emp('1', 'Ana', 0, { ended_on: '2026-09-05' }), today)
        expect(s.state).toBe('leaving')
        expect(s.date).toBe('2026-09-05')
    })

    it('calls somebody who never started and already left, left', () => {
        const s = employeeStatus(
            emp('1', 'Ana', 0, { started_on: '2026-09-01', ended_on: '2026-08-01' }), today,
        )
        expect(s.state).toBe('left')
    })
})

describe('sortEmployees', () => {
    it('goes by the order the manager set', () => {
        const out = sortEmployees([emp('1', 'Ana', 2), emp('2', 'Bea', 0), emp('3', 'Cal', 1)])
        expect(out.map(e => e.full_name)).toEqual(['Bea', 'Cal', 'Ana'])
    })

    it('falls back to the name when nothing has been arranged', () => {
        const out = sortEmployees([emp('1', 'Cal'), emp('2', 'Ana'), emp('3', 'Bea')])
        expect(out.map(e => e.full_name)).toEqual(['Ana', 'Bea', 'Cal'])
    })

    it('leaves the list it was given alone', () => {
        const list = [emp('1', 'Cal', 2), emp('2', 'Ana', 0)]
        sortEmployees(list)
        expect(list.map(e => e.full_name)).toEqual(['Cal', 'Ana'])
    })

    it('copes with nothing at all', () => {
        expect(sortEmployees([])).toEqual([])
        expect(sortEmployees(null)).toEqual([])
    })
})

describe('nextSortOrder', () => {
    it('puts a new person at the end', () => {
        expect(nextSortOrder([emp('1', 'Ana', 0), emp('2', 'Bea', 4)])).toBe(5)
    })

    it('starts at nought on an empty list', () => {
        expect(nextSortOrder([])).toBe(0)
        expect(nextSortOrder(null)).toBe(0)
    })
})


describe('linkableUsers', () => {
    const users = [{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }]

    it('leaves out an account already attached to somebody else', () => {
        const employees = [emp('e1', 'Ana', 0, { user_id: 'u2' })]
        expect(linkableUsers(users, employees).map(u => u.id)).toEqual(['u1', 'u3'])
    })

    it('keeps the account belonging to the person being edited', () => {
        const employees = [emp('e1', 'Ana', 0, { user_id: 'u2' })]
        expect(linkableUsers(users, employees, 'e1').map(u => u.id)).toEqual(['u1', 'u2', 'u3'])
    })

    it('ignores people with no account at all', () => {
        const employees = [emp('e1', 'Ana'), emp('e2', 'Bea', 0, { user_id: null })]
        expect(linkableUsers(users, employees)).toHaveLength(3)
    })
})

describe('employeeProblem', () => {
    it('wants a name', () => {
        expect(employeeProblem({ fullName: '   ' })).toMatch(/name/i)
    })

    it('will not let the last day come before the first', () => {
        expect(employeeProblem({
            fullName: 'Ana', startedOn: '2026-06-01', endedOn: '2026-05-01',
        })).toMatch(/before/i)
    })

    it('allows leaving on the day you started', () => {
        expect(employeeProblem({
            fullName: 'Ana', startedOn: '2026-06-01', endedOn: '2026-06-01',
        })).toBe(null)
    })

    it('is happy with a name and nothing else', () => {
        expect(employeeProblem({ fullName: 'Ana' })).toBe(null)
    })
})

describe('nextColour', () => {
    it('gives the first colour to the first position', () => {
        expect(nextColour([])).toBe(POSITION_COLOURS[0].value)
    })

    it('skips the ones already in use', () => {
        const used = POSITION_COLOURS.slice(0, 3).map(c => ({ colour: c.value }))
        expect(nextColour(used)).toBe(POSITION_COLOURS[3].value)
    })

    it('starts again once all eight are taken', () => {
        const used = POSITION_COLOURS.map(c => ({ colour: c.value }))
        expect(nextColour(used)).toBe(POSITION_COLOURS[0].value)
    })
})

describe('employeeProblem, the dates that cannot be true', () => {
    const TODAY = '2026-09-10'
    const ok = { fullName: 'Ana', dateOfBirth: '1999-08-01', startedOn: '2026-08-01' }

    it('is happy with a real person', () => {
        expect(employeeProblem(ok, TODAY)).toBeNull()
    })

    it('refuses a date of birth in the future', () => {
        // This one actually happened. A first day was typed into the birthday
        // box, the form took 2026-09-08 without a murmur, and the only symptom
        // was the roster calling a woman born in 1999 a minor three weeks
        // later, in a warning that looked like a bug in the roster.
        expect(employeeProblem({ ...ok, dateOfBirth: '2026-09-12' }, TODAY))
            .toMatch(/cannot be in the future/)
    })

    it('allows a birthday today', () => {
        // The boundary. Today is not the future.
        expect(employeeProblem({ fullName: 'Ana', dateOfBirth: TODAY }, TODAY)).toBeNull()
    })

    it('refuses a first day before they were born', () => {
        expect(employeeProblem({ ...ok, startedOn: '1998-01-01' }, TODAY))
            .toMatch(/before they were born/)
    })

    it('says nothing about dates it was not given', () => {
        expect(employeeProblem({ fullName: 'Ana' }, TODAY)).toBeNull()
    })
})

describe('employeeNote', () => {
    const TODAY = '2026-09-10'

    it('says nothing about an ordinary age', () => {
        expect(employeeNote({ dateOfBirth: '1999-08-01' }, TODAY)).toBeNull()
    })

    it('asks about anybody under sixteen', () => {
        // Camila went in as 2022-11-05, which made her three.
        expect(employeeNote({ dateOfBirth: '2022-11-05' }, TODAY)).toMatch(/makes them 3/)
        expect(employeeNote({ dateOfBirth: '2011-01-01' }, TODAY)).toMatch(/makes them 15/)
    })

    it('does not refuse them, only asks', () => {
        // Fifteen year olds on summer work are legal, so this must never be
        // the thing that stops a record being saved.
        expect(employeeProblem({ fullName: 'Ana', dateOfBirth: '2011-01-01' }, TODAY)).toBeNull()
    })

    it('lets a sixteenth birthday through', () => {
        expect(employeeNote({ dateOfBirth: '2010-09-10' }, TODAY)).toBeNull()
    })

    it('asks about a first day before their fourteenth birthday', () => {
        expect(employeeNote({ dateOfBirth: '1999-08-01', startedOn: '2010-01-01' }, TODAY))
            .toMatch(/fourteenth birthday/)
    })

    it('asks about an implausible age', () => {
        expect(employeeNote({ dateOfBirth: '1910-01-01' }, TODAY)).toMatch(/Check it is right/)
    })
})

// The roster's Add someone kept its own copy of this and never wrote the On
// trial box, so somebody added from the roster came out hired.
describe('employeeRow', () => {
    it('writes the trial tick', () => {
        expect(employeeRow({ ...EMPTY_EMPLOYEE, fullName: 'Ana', onTrial: true }).on_trial).toBe(true)
        expect(employeeRow({ ...EMPTY_EMPLOYEE, fullName: 'Ana' }).on_trial).toBe(false)
    })

    it('stores empty boxes as nothing, not as an empty string or a nought', () => {
        const row = employeeRow({ ...EMPTY_EMPLOYEE, fullName: '  Ana  ' })
        expect(row.full_name).toBe('Ana')
        expect(row.hourly_rate).toBe(null)
        expect(row.ended_on).toBe(null)
        expect(row.permission_renewal_applied).toBe(null)
    })

    it('keeps a rate of nought as nought', () => {
        expect(employeeRow({ ...EMPTY_EMPLOYEE, fullName: 'Ana', hourlyRate: '0' }).hourly_rate).toBe(0)
    })

    it('has a box on the empty form for every column it writes', () => {
        const row = employeeRow({ ...EMPTY_EMPLOYEE, fullName: 'Ana' })
        expect(Object.keys(row)).toHaveLength(16)
        expect(Object.keys(EMPTY_EMPLOYEE)).toHaveLength(16)
    })
})

// His ask of 1 December 2026: a renewal that has come through, put in at once.
describe('a new permission after a renewal', () => {
    const waiting = {
        ...EMPTY_EMPLOYEE,
        fullName: 'Ana',
        workPermission: 'stamp2',
        workPermissionExpires: '2026-09-18',
        permissionRenewalApplied: '2026-08-25',
        permissionRenewalReference: 'OREG2026000000000',
    }

    it('empties the expiry for the new one and takes the renewal and its number off', () => {
        const form = newPermissionArrived(waiting)
        expect(form.workPermissionExpires).toBe('')
        expect(form.permissionRenewalApplied).toBe('')
        expect(form.permissionRenewalReference).toBe('')
        expect(form.workPermission).toBe('stamp2')
        expect(form.renewalDone).toEqual({
            permission: 'stamp2', expires: '2026-09-18', applied: '2026-08-25', reference: 'OREG2026000000000',
        })
    })

    it('saves the new expiry with no renewal date and no OREG number', () => {
        const row = employeeRow({ ...newPermissionArrived(waiting), workPermissionExpires: '2028-09-20' })
        expect(row.work_permission_expires).toBe('2028-09-20')
        expect(row.permission_renewal_applied).toBe(null)
        expect(row.permission_renewal_reference).toBe(null)
        expect(row).not.toHaveProperty('renewalDone')
    })

    it('puts everything back on Not yet, even after a date was typed', () => {
        const typed = { ...newPermissionArrived(waiting), workPermissionExpires: '2028-09-20' }
        const back = keepRenewal(typed)
        expect(back.workPermissionExpires).toBe('2026-09-18')
        expect(back.permissionRenewalApplied).toBe('2026-08-25')
        expect(back.permissionRenewalReference).toBe('OREG2026000000000')
        expect(back.renewalDone).toBe(null)
    })

    it('saves a changed stamp, and puts the old one back on Not yet', () => {
        const changed = { ...newPermissionArrived(waiting), workPermission: 'stamp1g', workPermissionExpires: '2028-09-20' }
        expect(employeeRow(changed).work_permission).toBe('stamp1g')
        expect(keepRenewal(changed).workPermission).toBe('stamp2')
    })

    it('leaves a form with nothing pressed as it is', () => {
        expect(keepRenewal(waiting)).toBe(waiting)
    })

    it('will not save until the new expiry is in', () => {
        expect(employeeProblem(newPermissionArrived(waiting), '2026-12-05'))
            .toBe('Enter when the new permission expires.')
    })

    it('will not save a new permission that ends before the old one did', () => {
        const form = newPermissionArrived(waiting)
        expect(employeeProblem({ ...form, workPermissionExpires: '2026-09-01' }, '2026-12-05'))
            .toMatch(/has to run past the old one's expiry, 18\/09\/2026/)
        expect(employeeProblem({ ...form, workPermissionExpires: '2026-09-18' }, '2026-12-05'))
            .toMatch(/has to run past/)
        expect(employeeProblem({ ...form, workPermissionExpires: '2028-09-20' }, '2026-12-05')).toBeNull()
    })

    // Stamp 4, or citizenship: the roster never checks a date for those.
    it('does not ask for an expiry when the new stamp has no restriction', () => {
        const form = { ...newPermissionArrived(waiting), workPermission: 'unrestricted' }
        expect(employeeProblem(form, '2026-12-05')).toBeNull()
        expect(employeeRow(form).work_permission_expires).toBe(null)
    })
})

// The box for the OREG number only shows beside a renewal date. Cleared by hand
// before this, the date went and the number stayed underneath, out of sight.
describe('the OREG number without a renewal date', () => {
    it('is not saved', () => {
        const row = employeeRow({
            ...EMPTY_EMPLOYEE, fullName: 'Ana',
            workPermissionExpires: '2027-04-18', permissionRenewalReference: 'OREG2026000000000',
        })
        expect(row.permission_renewal_reference).toBe(null)
    })

    it('is saved beside one', () => {
        const row = employeeRow({
            ...EMPTY_EMPLOYEE, fullName: 'Ana',
            permissionRenewalApplied: '2026-08-25', permissionRenewalReference: 'OREG2026000000000',
        })
        expect(row.permission_renewal_reference).toBe('OREG2026000000000')
    })
})
