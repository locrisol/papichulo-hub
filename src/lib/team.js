// The rules about the people who work here.
//
// No React in here, the same split the rest of lib uses.

import { fullDate } from '@/lib/dates'
import { permissionFor } from '@/lib/workRules'

// The colours a position can be given.
//
// Not a free colour picker. Two positions that look alike on a timeline are
// worse than no colour at all, and a picker is how you end up with two greens.
//
// Checked with a palette validator against a white card, every colour against
// every other, because a roster puts them in whatever order the staff list
// happens to be in and any two can end up touching. The worst pair for ordinary
// sight is 15.3 and the worst for the commonest kind of colour blindness is 6.4,
// which is only allowed where the colour is not the one thing telling you what
// something is. It is not: every block on the roster carries the person's name
// and the position is written beside it.
//
// The same eight, in the same order, as the pie on the cost dashboard. One
// checked set for the whole app rather than a second one to keep in step.
export const POSITION_COLOURS = [
    { name: 'Blue', value: '#1f6fd0' },
    { name: 'Violet', value: '#8e44ad' },
    { name: 'Crimson', value: '#c2185b' },
    { name: 'Teal', value: '#17a2b8' },
    { name: 'Dark green', value: '#136b3a' },
    { name: 'Orange', value: '#eb6834' },
    { name: 'Light green', value: '#5cc27a' },
    { name: 'Magenta', value: '#e06ce0' },
]

// Grey, for a position created before anybody picked a colour.
export const NO_COLOUR = '#6b7280'

// The first colour nobody is using, so a new position does not land on top of
// one already on the roster. Once all eight are taken it starts again, which is
// the right moment to be asking whether eight positions is really eight.
export function nextColour(positions) {
    const taken = new Set((positions || []).map(p => p.colour))
    return (POSITION_COLOURS.find(c => !taken.has(c.value)) || POSITION_COLOURS[0]).value
}

// Is this person working on a given day?
//
// Somebody with no start date counts as always having been here, which is what
// you want for the people already on the books when the list is first typed in:
// nobody is going back through years of contracts to fill a date in.
export function isWorkingOn(employee, date) {
    if (!employee || !date) return false
    if (employee.started_on && date < employee.started_on) return false
    if (employee.ended_on && date > employee.ended_on) return false
    return true
}

// The rows of a week on the roster, in the manager's order.
//
// Everybody working any day of it, so somebody who left in June is not a row
// on July's roster with nothing in it. And anybody with a shift in it as well,
// whether they are working then or not. A week is often built before somebody
// gives notice, and setting their last day took away the only row their
// shifts could be opened from, while the shifts went on counting in the hours,
// the cost and the headcount. The roster's checks say what is wrong with them.
export function onTheRoster(employees, dates, shifts) {
    return sortEmployees(employees).filter(e =>
        (dates || []).some(d => isWorkingOn(e, d))
        || (shifts || []).some(s => s.employee_id === e.id))
}

// Who a shift on one day can be given to.
//
// The people working here that day. The week's rows take in anybody with a
// shift in it, so without this somebody who left last week was offered for
// Saturday. Whoever the shift is already on stays in the list, working or not,
// so one of their shifts can still be opened and given to somebody else.
export function whoCanWorkOn(employees, date, keepId = null) {
    return (employees || []).filter(e => isWorkingOn(e, date) || (!!keepId && e.id === keepId))
}

// What to show beside somebody's name.
//
// Three states rather than two, because somebody who starts next Monday is
// neither working nor gone, and putting them in either place is how they get
// forgotten about.
export function employeeStatus(employee, today) {
    if (!employee) return null

    if (employee.ended_on && employee.ended_on < today) {
        return { state: 'left', label: 'Left', date: employee.ended_on }
    }
    if (employee.started_on && employee.started_on > today) {
        return { state: 'starting', label: 'Starts', date: employee.started_on }
    }
    if (employee.ended_on) {
        // Still here, but with a leaving date already set. Worth saying out
        // loud: it is the fortnight where a manager still has to roster them
        // and also has to be thinking about replacing them.
        return { state: 'leaving', label: 'Last day', date: employee.ended_on }
    }
    // On the team, doing shifts and being paid for them, but not hired. It is
    // its own state rather than a note on the side because it changes what the
    // record is held to: see gapsFor.
    if (employee.on_trial) {
        return { state: 'trial', label: 'On trial', date: employee.started_on || null }
    }
    return { state: 'working', label: 'Working', date: null }
}

// The order the roster draws them in.
//
// sort_order first because that is the manager's own arrangement, then name so
// that a list which has never been arranged is still in a sensible order rather
// than in whatever order the database felt like.
export function sortEmployees(employees) {
    return (employees || []).slice().sort(
        (a, b) => a.sort_order - b.sort_order || a.full_name.localeCompare(b.full_name),
    )
}

// Where a new person goes: the end.
export function nextSortOrder(employees) {
    if (!employees || employees.length === 0) return 0
    return Math.max(...employees.map(e => e.sort_order ?? 0)) + 1
}

// Which accounts can still be linked to a person.
//
// An account already attached to somebody is not offered again, because one
// account is one person. The one currently attached to whoever is being edited
// stays in the list, or opening their form would look like it had lost it.
export function linkableUsers(users, employees, currentEmployeeId) {
    const taken = new Set(
        (employees || [])
            .filter(e => e.user_id && e.id !== currentEmployeeId)
            .map(e => e.user_id),
    )
    return (users || []).filter(u => !taken.has(u.id))
}

// An empty employee form, and the row it saves as.
//
// The team page and the roster's Add someone share the form, and each kept its
// own copy of these two. The roster's copy never learnt the On trial box, so
// somebody added from the roster came out hired whatever the box said. One copy
// now, for both.
export const EMPTY_EMPLOYEE = {
    fullName: '', positionId: '', hourlyRate: '', startedOn: '', endedOn: '', userId: '', notes: '',
    onTrial: false,
    dateOfBirth: '', workPermission: '', workPermissionExpires: '',
    permissionRenewalApplied: '', permissionRenewalReference: '',
    foodSafetyLevel: '', foodSafetyIssued: '', foodSafetyExpires: '',
}

// A renewal that has come through, taken off the form in one go.
//
// His ask of 1 December 2026. When somebody's new permission arrived there was
// no way to say so: he had to unlock the expiry and type the new one, then
// unlock the renewal date and clear it. The OREG number looked as if it went
// too, because its box only shows while there is a renewal date, but it stayed
// on the record underneath. Three people still had one on 1 December, months
// after their new permission came.
//
// The stamp opens as well, still on the old one. It usually stays the same,
// but a renewal can come back as a different stamp, Stamp 1G to Stamp 4 say,
// and that is the moment to change it (his answer of 5 December 2026).
//
// The old stamp, expiry, renewal date and OREG number are kept on the form
// until it is saved, so the new expiry can be checked against the old one and
// the whole thing undone with Not yet. Nothing keeps them after the save: the
// change log already records every one of them as the "from" of that update.
export function newPermissionArrived(form) {
    return {
        ...form,
        renewalDone: {
            permission: form.workPermission,
            expires: form.workPermissionExpires,
            applied: form.permissionRenewalApplied,
            reference: form.permissionRenewalReference,
        },
        workPermissionExpires: '',
        permissionRenewalApplied: '',
        permissionRenewalReference: '',
    }
}

// Not yet: everything back as it was before New permission arrived.
export function keepRenewal(form) {
    const done = form.renewalDone
    if (!done) return form
    return {
        ...form,
        renewalDone: null,
        workPermission: done.permission ?? form.workPermission,
        workPermissionExpires: done.expires,
        permissionRenewalApplied: done.applied,
        permissionRenewalReference: done.reference,
    }
}

// Empty boxes are stored as nothing rather than as a nought or an empty
// string. A date the database can read as a date is the whole point of
// ended_on, and '' is not one.
//
// The OREG number is saved only beside a renewal date. Its box is hidden once
// the date is cleared, so a number left behind could never be seen or changed
// again, and it is not something to keep about a person for no reason.
export function employeeRow(form) {
    return {
        full_name: form.fullName.trim(),
        position_id: form.positionId || null,
        hourly_rate: form.hourlyRate === '' ? null : Number(form.hourlyRate),
        started_on: form.startedOn || null,
        ended_on: form.endedOn || null,
        on_trial: !!form.onTrial,
        user_id: form.userId || null,
        notes: form.notes.trim() || null,
        date_of_birth: form.dateOfBirth || null,
        work_permission: form.workPermission || null,
        work_permission_expires: form.workPermissionExpires || null,
        permission_renewal_applied: form.permissionRenewalApplied || null,
        permission_renewal_reference: form.permissionRenewalApplied
            ? (form.permissionRenewalReference || null)
            : null,
        food_safety_level: form.foodSafetyLevel || null,
        food_safety_issued: form.foodSafetyIssued || null,
        food_safety_expires: form.foodSafetyExpires || null,
    }
}

// What is wrong with the form, or nothing.
//
// Returns the first problem as a sentence, because a form with one field
// wrong should say what is wrong, not colour four boxes red.
export function employeeProblem({
    fullName, startedOn, endedOn, dateOfBirth, workPermission, workPermissionExpires, renewalDone,
}, today) {
    if (!fullName?.trim()) return 'Enter a name.'

    // A new permission with no expiry would save as no permission date at all,
    // which the roster reads as nothing to check. Not asked for when the new
    // stamp is one with no restriction, which the roster never checks a date
    // for. One that ends before the old one is a date typed in the wrong box.
    if (renewalDone && !workPermissionExpires && permissionFor(workPermission).expires) {
        return 'Enter when the new permission expires.'
    }
    if (renewalDone?.expires && workPermissionExpires && workPermissionExpires <= renewalDone.expires) {
        return `The new permission has to run past the old one's expiry, ${fullDate(renewalDone.expires)}.`
    }
    if (endedOn && startedOn && endedOn < startedOn) {
        return 'The last day cannot be before the first day.'
    }

    // The two that cannot be true of any real person.
    //
    // Both of these have already happened. A birthday was typed into the first
    // day box and a first day into the birthday box, and the form took a date
    // of birth two days in the future without a murmur. The only symptom was
    // the roster calling a woman born in 1999 a minor, three weeks later, in a
    // warning that looked like a bug in the roster.
    if (dateOfBirth && today && dateOfBirth > today) {
        return 'A date of birth cannot be in the future.'
    }
    if (dateOfBirth && startedOn && startedOn < dateOfBirth) {
        return 'The first day cannot be before they were born.'
    }

    return null
}

// Something worth a second look rather than something to refuse.
//
// Kept apart from employeeProblem on purpose: none of these is impossible, and
// a form that will not let you save a fifteen year old is a form that is wrong
// about the summer.
export function employeeNote({ dateOfBirth, startedOn }, today) {
    if (!dateOfBirth || !today) return null

    const age = yearsBetween(dateOfBirth, today)

    // Under 14 cannot be employed at all here, 14 and 15 only in the holidays.
    // So anything under 16 is either a typo or a case somebody needs to have
    // thought about, and both are worth saying out loud.
    if (age < 16) {
        return `That date of birth makes them ${age}. Under 16s can only be employed in limited cases, `
            + 'so check it is right.'
    }
    if (age > 90) {
        return `That date of birth makes them ${age}. Check it is right.`
    }
    if (startedOn && yearsBetween(dateOfBirth, startedOn) < 14) {
        return 'That first day is before their fourteenth birthday.'
    }

    return null
}

// Whole years from one date to another.
function yearsBetween(from, to) {
    const born = new Date(from + 'T00:00:00')
    const on = new Date(to + 'T00:00:00')
    let years = on.getFullYear() - born.getFullYear()
    const before = on.getMonth() < born.getMonth()
        || (on.getMonth() === born.getMonth() && on.getDate() < born.getDate())
    if (before) years -= 1
    return years
}
