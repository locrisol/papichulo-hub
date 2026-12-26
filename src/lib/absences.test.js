import { describe, it, expect } from 'vitest'
import {
    ABSENCE_KINDS, kindLabel, takesHours, coversDate, absencesOn, absenceOn, absenceDays,
    absenceRange, overlappingAbsence, absenceProblem, sortAbsences, nextAbsence,
    wholeDayOn, holidayHoursFor, weeksOfHoliday, weeksLeftWithoutHoliday,
    holidayHoursProblem, removedHoursWords, sharedHolidayWeek,
} from '@/lib/absences'

const away = (extra = {}) => ({
    id: 'a1',
    employee_id: 'e1',
    kind: 'holiday',
    starts_on: '2026-08-24',
    ends_on: '2026-08-28',
    status: 'approved',
    ...extra,
})

describe('the kinds', () => {
    it('names them', () => {
        expect(kindLabel('sick')).toBe('Off sick')
        expect(kindLabel('lent')).toBe('At the other restaurant')
    })

    it('falls back rather than showing a blank', () => {
        expect(kindLabel('something else')).toBe('Day off')
    })

    // Hours come off the payslip and only a holiday has any. A rostered week
    // and a paid week are different numbers and stay different until the till
    // can say what somebody actually worked.
    it('only puts hours on a holiday', () => {
        expect(takesHours('holiday')).toBe(true)
        expect(takesHours('sick')).toBe(false)
    })

    it('gives every kind its own colour', () => {
        const colours = ABSENCE_KINDS.map(k => k.colour)
        expect(new Set(colours).size).toBe(colours.length)
    })
})

describe('what a stretch covers', () => {
    // Both ends count. A week off that quietly stops the night before the last
    // day is the kind of wrong nobody spots until somebody is rostered on it.
    it('counts the last day', () => {
        expect(coversDate(away(), '2026-08-28')).toBe(true)
        expect(coversDate(away(), '2026-08-29')).toBe(false)
    })

    it('counts the first day', () => {
        expect(coversDate(away(), '2026-08-24')).toBe(true)
        expect(coversDate(away(), '2026-08-23')).toBe(false)
    })

    it('takes a single day with no second date', () => {
        const one = away({ starts_on: '2026-08-24', ends_on: null })
        expect(coversDate(one, '2026-08-24')).toBe(true)
        expect(coversDate(one, '2026-08-25')).toBe(false)
    })

    it('counts the days in it, both ends included', () => {
        expect(absenceDays(away())).toBe(5)
        expect(absenceDays(away({ ends_on: '2026-08-24' }))).toBe(1)
        expect(absenceDays(null)).toBe(0)
    })

    it('reads as one date or two', () => {
        // Read as somebody reads a date. It used to fall back to the stored
        // form, so a caller who forgot the argument printed 2026-08-24 at
        // them.
        expect(absenceRange(away())).toBe('24/08/2026 to 28/08/2026')
        expect(absenceRange(away({ ends_on: '2026-08-24' }))).toBe('24/08/2026')
    })

    it('still lets the caller say how', () => {
        expect(absenceRange(away(), d => d)).toBe('2026-08-24 to 2026-08-28')
    })
})

describe('who is away on a day', () => {
    const list = [
        away(),
        away({ id: 'a2', employee_id: 'e2', kind: 'sick', starts_on: '2026-08-25', ends_on: '2026-08-25' }),
        away({ id: 'a3', kind: 'day_off', starts_on: '2026-09-01', ends_on: '2026-09-01' }),
    ]

    it('finds the right person on the right day', () => {
        expect(absenceOn(list, 'e1', '2026-08-25').id).toBe('a1')
        expect(absenceOn(list, 'e2', '2026-08-25').id).toBe('a2')
        expect(absenceOn(list, 'e2', '2026-08-26')).toBe(null)
    })

    // Two can genuinely overlap. Going sick in the middle of a holiday is two
    // facts and neither one replaces the other.
    it('gives back everything on the day, not just the first', () => {
        const both = [...list, away({ id: 'a4', kind: 'sick', starts_on: '2026-08-26', ends_on: '2026-08-26' })]
        expect(absencesOn(both, 'e1', '2026-08-26')).toHaveLength(2)
    })

    it('leaves out anything that was turned down', () => {
        const declined = [away({ status: 'declined' })]
        expect(absencesOn(declined, 'e1', '2026-08-25')).toEqual([])
    })

})

// The Timesheet cell asks this and the mail and PDF rank the same way, so a
// sick day put inside a holiday reads sick on the screen and in what is sent.
describe('the whole day that names a day', () => {
    it('takes sick over a holiday it sits inside, whichever came first', () => {
        const holiday = away({ id: 'h' })
        const sick = away({ id: 's', kind: 'sick', starts_on: '2026-08-25', ends_on: '2026-08-25' })
        expect(wholeDayOn([holiday, sick], 'e1', '2026-08-25').id).toBe('s')
        expect(wholeDayOn([sick, holiday], 'e1', '2026-08-25').id).toBe('s')
        expect(wholeDayOn([holiday, sick], 'e1', '2026-08-26').id).toBe('h')
    })

    it('leaves a part day out, and keeps the first of two of a kind', () => {
        const part = away({ id: 'p', kind: 'sick', can_work_to: '14:00' })
        expect(wholeDayOn([part, away({ id: 'h' })], 'e1', '2026-08-25').id).toBe('h')
        expect(wholeDayOn([away({ id: '1' }), away({ id: '2' })], 'e1', '2026-08-25').id).toBe('1')
        expect(wholeDayOn([part], 'e1', '2026-08-25')).toBeNull()
    })
})

describe('two stretches running into each other', () => {
    const existing = [away()]

    it('spots an overlap', () => {
        const same = { id: 'a9', employee_id: 'e1', starts_on: '2026-08-26', ends_on: '2026-08-30' }
        expect(overlappingAbsence(existing, same)?.id).toBe('a1')
    })

    it('is happy either side of it', () => {
        const after = { id: 'a9', employee_id: 'e1', starts_on: '2026-08-29', ends_on: '2026-08-30' }
        expect(overlappingAbsence(existing, after)).toBe(null)
    })

    it('does not find itself', () => {
        expect(overlappingAbsence(existing, away())).toBe(null)
    })

    it('leaves other people out of it', () => {
        const other = { id: 'a9', employee_id: 'e2', starts_on: '2026-08-25', ends_on: '2026-08-25' }
        expect(overlappingAbsence(existing, other)).toBe(null)
    })
})

describe('absenceProblem', () => {
    const form = { employeeId: 'e1', startsOn: '2026-08-24', endsOn: '2026-08-28', hours: '' }

    it('is happy with a filled in one', () => {
        expect(absenceProblem(form)).toBe('')
    })

    it('wants somebody to put it against', () => {
        expect(absenceProblem({ ...form, employeeId: '' })).toContain('who')
    })

    it('wants a first day', () => {
        expect(absenceProblem({ ...form, startsOn: '' })).toContain('first day')
    })

    it('catches a last day before the first', () => {
        expect(absenceProblem({ ...form, endsOn: '2026-08-01' })).toContain('before')
    })

    it('takes a single day with no last day', () => {
        expect(absenceProblem({ ...form, endsOn: '' })).toBe('')
    })

})

describe('a week of hours as typed', () => {
    it('takes nothing, 0 and a whole week', () => {
        for (const value of ['', null, '0', '37.5', '168']) expect(holidayHoursProblem(value)).toBe('')
    })

    it('refuses what is not a number, or will not fit in a week', () => {
        expect(holidayHoursProblem('.')).toContain('number')
        expect(holidayHoursProblem('169')).toContain('168')
        expect(holidayHoursProblem(-1)).toContain('168')
    })
})

describe('the list', () => {
    const list = [
        away({ id: 'a1', starts_on: '2026-08-24', ends_on: '2026-08-28' }),
        away({ id: 'a2', starts_on: '2026-09-10', ends_on: '2026-09-10' }),
        away({ id: 'a3', starts_on: '2026-07-01', ends_on: '2026-07-05' }),
    ]

    it('reads newest first', () => {
        expect(sortAbsences(list).map(a => a.id)).toEqual(['a2', 'a1', 'a3'])
    })

    it('finds what is coming next', () => {
        expect(nextAbsence(list, 'e1', '2026-08-23').id).toBe('a1')
        expect(nextAbsence(list, 'e1', '2026-08-29').id).toBe('a2')
    })

    // Still away today counts as next. Somebody in the middle of a holiday is
    // the one thing you most want to see on the list.
    it('counts one they are in the middle of', () => {
        expect(nextAbsence(list, 'e1', '2026-08-26').id).toBe('a1')
    })

    it('says nothing when it is all behind them', () => {
        expect(nextAbsence(list, 'e1', '2026-12-01')).toBe(null)
    })
})

describe('a request is not time off yet', () => {
    const rows = [
        { id: 'a', employee_id: 'e1', kind: 'holiday', starts_on: '2026-09-14', ends_on: '2026-09-16', status: 'requested' },
        { id: 'b', employee_id: 'e1', kind: 'holiday', starts_on: '2026-10-01', ends_on: '2026-10-03', status: 'approved' },
        { id: 'c', employee_id: 'e1', kind: 'day_off', starts_on: '2026-09-20', ends_on: '2026-09-20', status: 'declined' },
    ]

    it('leaves a day nobody has answered alone', () => {
        // Drawing it as away would tell the whole team she has the day before
        // anybody said yes.
        expect(absenceOn(rows, 'e1', '2026-09-15')).toBeNull()
    })

    it('still draws one that was approved', () => {
        expect(absenceOn(rows, 'e1', '2026-10-02')?.id).toBe('b')
    })

    it('still ignores one that was declined', () => {
        expect(absenceOn(rows, 'e1', '2026-09-20')).toBeNull()
    })
})

describe('holiday hours a week', () => {
    const rows = [
        { employee_id: 'e1', week_start: '2026-12-20', hours: '20.00' },
        { employee_id: 'e1', week_start: '2026-12-27', hours: 0 },
    ]

    it('is the week\'s own figure, as a number', () => {
        expect(holidayHoursFor(rows, 'e1', '2026-12-20')).toBe(20)
    })

    it('is null until somebody enters it, and 0 when they entered 0', () => {
        expect(holidayHoursFor(rows, 'e1', '2026-12-27')).toBe(0)
        expect(holidayHoursFor(rows, 'e1', '2027-01-03')).toBeNull()
        expect(holidayHoursFor(rows, 'e2', '2026-12-20')).toBeNull()
        expect(holidayHoursFor(null, 'e1', '2026-12-20')).toBeNull()
    })
})

describe('the weeks a holiday touches', () => {
    // 18 December 2026 is a Friday and 4 January 2027 a Monday.
    it('is every Sunday to Saturday it has a day in', () => {
        expect(weeksOfHoliday('2026-12-18', '2027-01-04')).toEqual([
            { weekStart: '2026-12-13', days: 2 },
            { weekStart: '2026-12-20', days: 7 },
            { weekStart: '2026-12-27', days: 7 },
            { weekStart: '2027-01-03', days: 2 },
        ])
    })

    it('is one week for a single day, and none with no dates', () => {
        expect(weeksOfHoliday('2026-12-30')).toEqual([{ weekStart: '2026-12-27', days: 1 }])
        expect(weeksOfHoliday('')).toEqual([])
        expect(weeksOfHoliday('2026-12-30', '2026-12-29')).toEqual([])
    })
})

describe('the weeks left with no holiday', () => {
    const long = away({ starts_on: '2026-12-18', ends_on: '2027-01-04' })

    it('is every week of one that is deleted', () => {
        expect(weeksLeftWithoutHoliday([long], long))
            .toEqual(['2026-12-13', '2026-12-20', '2026-12-27', '2027-01-03'])
    })

    it('keeps a week another approved holiday of theirs still covers', () => {
        const other = away({ id: 'a2', starts_on: '2026-12-31', ends_on: '2026-12-31' })
        expect(weeksLeftWithoutHoliday([long, other], long))
            .toEqual(['2026-12-13', '2026-12-20', '2027-01-03'])
    })

    it('does not count a request, somebody else\'s or a sick day', () => {
        const day = { starts_on: '2026-12-31', ends_on: '2026-12-31' }
        const none = [
            away({ id: 'a2', ...day, status: 'requested' }),
            away({ id: 'a3', ...day, employee_id: 'e2' }),
            away({ id: 'a4', ...day, kind: 'sick' }),
        ]
        expect(weeksLeftWithoutHoliday([long, ...none], long)).toHaveLength(4)
    })

    it('is only the weeks dropped when the dates change', () => {
        const shorter = { ...long, ends_on: '2026-12-26' }
        expect(weeksLeftWithoutHoliday([long], long, shorter)).toEqual(['2026-12-27', '2027-01-03'])
    })

    it('is every week when it stops being a holiday', () => {
        expect(weeksLeftWithoutHoliday([long], long, { ...long, kind: 'unpaid' })).toHaveLength(4)
    })

    it('is nothing for one that was not an approved holiday', () => {
        expect(weeksLeftWithoutHoliday([], away({ status: 'requested' }))).toEqual([])
        expect(weeksLeftWithoutHoliday([], away({ kind: 'sick' }))).toEqual([])
    })
})

describe('what is said before hours are taken away', () => {
    const rows = [
        { employee_id: 'e1', week_start: '2026-12-27', hours: 20 },
        { employee_id: 'e1', week_start: '2027-01-03', hours: 0 },
    ]

    it('names each week that has hours, and what it holds', () => {
        expect(removedHoursWords(rows, 'e1', ['2026-12-27']))
            .toBe('20.00 hours in the week of 27 Dec will be removed too.')
        expect(removedHoursWords(rows, 'e1', ['2026-12-20', '2026-12-27', '2027-01-03']))
            .toBe('20.00 hours in the week of 27 Dec and 0.00 hours in the week of 3 Jan will be removed too.')
    })

    it('is nothing when none of them has any', () => {
        expect(removedHoursWords(rows, 'e1', ['2026-12-20'])).toBe('')
        expect(removedHoursWords(rows, 'e2', ['2026-12-27'])).toBe('')
    })
})

describe('a week two holidays share', () => {
    const one = away({ id: 'a1', starts_on: '2026-12-21', ends_on: '2026-12-22' })
    const two = away({ id: 'a2', starts_on: '2026-12-26', ends_on: '2026-12-28' })

    it('is one another approved holiday of theirs has a day in', () => {
        expect(sharedHolidayWeek([one, two], 'e1', '2026-12-20', 'a1')).toBe(true)
        expect(sharedHolidayWeek([one, two], 'e1', '2026-12-27', 'a2')).toBe(false)
    })

    it('takes no notice of a request, a sick day or somebody else', () => {
        const others = [{ ...two, status: 'requested' }, { ...two, kind: 'sick' }, { ...two, employee_id: 'e2' }]
        expect(sharedHolidayWeek([one, ...others], 'e1', '2026-12-20', 'a1')).toBe(false)
    })
})
