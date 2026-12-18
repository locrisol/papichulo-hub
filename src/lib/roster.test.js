import { describe, it, expect } from 'vitest'
import {
    toMinutes, toTime, shiftMinutes, shiftHours, breakFor, breakLabel, hoursForDay, shiftEdges,
    endLabel, shiftsOverlap, findOverlaps, totals, publishState, fmtHours, hoursForDate,
    timelineRange, staffAt, staffPerSlot, weekRows, dayTotals, tint, DEFAULT_BREAK_RULES,
    hourLabelStep, dayBreakLabels, endMinutes, closeMinutes, STAFF_WEEKS, staffWeekRange, publishQuestion,
    hoursChange, shiftTouchesChange, changeWords, shiftChangeNote, isClosedWeekday, openingHoursComplete,
} from '@/lib/roster'

const shift = (starts_at, ends_at, extra = {}) => ({
    shift_date: '2026-08-24', starts_at, ends_at, employee_id: 'e1', ...extra,
})

describe('toMinutes and toTime', () => {
    it('reads a time', () => {
        expect(toMinutes('09:30')).toBe(570)
        expect(toMinutes('09:30:00')).toBe(570)
        expect(toMinutes('00:00')).toBe(0)
    })

    it('says minus one rather than NaN for rubbish, so a total cannot be poisoned', () => {
        expect(toMinutes('')).toBe(-1)
        expect(toMinutes(null)).toBe(-1)
        expect(toMinutes('half nine')).toBe(-1)
    })

    it('writes a time back', () => {
        expect(toTime(570)).toBe('09:30')
        expect(toTime(0)).toBe('00:00')
        expect(toTime(1439)).toBe('23:59')
    })

    it('wraps rather than printing a 25th hour', () => {
        expect(toTime(1500)).toBe('01:00')
        expect(toTime(-60)).toBe('23:00')
    })
})

describe('shiftMinutes', () => {
    it('measures an ordinary shift', () => {
        expect(shiftMinutes('08:30', '21:30')).toBe(780)
    })

    it('treats an end before the start as the next day', () => {
        expect(shiftMinutes('22:00', '02:00')).toBe(240)
    })

    it('treats the same time as a full day round rather than nothing', () => {
        expect(shiftMinutes('09:00', '09:00')).toBe(1440)
    })

    it('is nought when a time is missing, not NaN', () => {
        expect(shiftMinutes('', '17:00')).toBe(0)
        expect(shiftMinutes('09:00', null)).toBe(0)
    })
})

describe('shiftHours', () => {
    // The roster page used to work this out by subtracting one time from the
    // other, which makes a Saturday close minus twenty hours, and breakFor
    // then hands back the wrong break for it. Nothing covered the case.
    it('a shift that crosses midnight is four hours, not minus twenty', () => {
        expect(shiftHours(shift('22:00', '02:00'))).toBe(4)
    })

    it('and the break it earns is the one for four hours', () => {
        const rules = [
            { hours: 8, operator: 'gte', minutes: 60 },
            { hours: 6, operator: 'gte', minutes: 30 },
            { hours: 4.5, operator: 'gt', minutes: 15 },
        ]
        expect(breakFor(shiftHours(shift('22:00', '02:00')), rules)).toBe(0)
        expect(breakFor(shiftHours(shift('18:00', '02:00')), rules)).toBe(60)
    })


    // The week from the spreadsheet this replaces. It comes to 43.50 there,
    // and to 40.50 if the breaks are taken off. The sheet is right.
    it("matches Leandro's week from the sheet, with breaks left in", () => {
        const week = [
            shift('08:30', '21:30'),
            shift('08:30', '15:00'),
            shift('08:30', '21:30'),
            shift('08:30', '15:00'),
            shift('08:30', '13:00'),
        ]
        const total = week.reduce((t, s) => t + shiftHours(s), 0)
        expect(total).toBe(43.5)
    })

    it("matches Majo's week", () => {
        const week = [
            shift('09:30', '21:30'), shift('14:30', '21:30'), shift('15:00', '21:30'),
            shift('09:00', '21:30'), shift('15:00', '21:30'),
        ]
        expect(week.reduce((t, s) => t + shiftHours(s), 0)).toBe(44.5)
    })

    it("matches María's week", () => {
        const week = [
            shift('09:30', '21:30'), shift('13:00', '21:30'),
            shift('13:00', '21:30'), shift('10:00', '15:00'),
        ]
        expect(week.reduce((t, s) => t + shiftHours(s), 0)).toBe(34)
    })
})

describe('breakFor', () => {
    it('gives an hour from eight hours up', () => {
        expect(breakFor(8, DEFAULT_BREAK_RULES)).toBe(60)
        expect(breakFor(13, DEFAULT_BREAK_RULES)).toBe(60)
    })

    it('gives half an hour from six', () => {
        expect(breakFor(6, DEFAULT_BREAK_RULES)).toBe(30)
        expect(breakFor(7.5, DEFAULT_BREAK_RULES)).toBe(30)
    })

    it('gives a quarter of an hour above four and a half, but not at it', () => {
        // The rung that proves the operators matter. 08:30 to 13:00 is exactly
        // four and a half hours and the sheet says No break.
        expect(breakFor(4.5, DEFAULT_BREAK_RULES)).toBe(0)
        expect(breakFor(4.51, DEFAULT_BREAK_RULES)).toBe(15)
        expect(breakFor(5, DEFAULT_BREAK_RULES)).toBe(15)
    })

    it('gives nothing to a short shift', () => {
        expect(breakFor(3, DEFAULT_BREAK_RULES)).toBe(0)
        expect(breakFor(0, DEFAULT_BREAK_RULES)).toBe(0)
    })

    it('sorts a ladder typed in the wrong order rather than trusting it', () => {
        const muddled = [
            { hours: 4.5, operator: 'gt', minutes: 15 },
            { hours: 8, operator: 'gte', minutes: 60 },
            { hours: 6, operator: 'gte', minutes: 30 },
        ]
        expect(breakFor(9, muddled)).toBe(60)
        expect(breakFor(6.5, muddled)).toBe(30)
    })

    it('falls back to the default ladder when a restaurant has none', () => {
        expect(breakFor(9, null)).toBe(60)
        expect(breakFor(9, [])).toBe(60)
    })

    it('lets a restaurant write its own', () => {
        const own = [{ hours: 5, operator: 'gte', minutes: 20 }]
        expect(breakFor(5, own)).toBe(20)
        expect(breakFor(4.9, own)).toBe(0)
        expect(breakFor(12, own)).toBe(20)
    })
})

describe('breakLabel', () => {
    it('names the break or says there is none', () => {
        expect(breakLabel(30)).toBe('30 minutes')
        expect(breakLabel(0)).toBe('No break')
    })
})

describe('hoursForDay', () => {
    const hours = {
        0: { open: '10:00', close: '21:00' },
        1: { open: '09:00', close: '21:00' },
        3: { open: null, close: null },
    }

    it('finds the day', () => {
        // 2026-08-24 is a Monday.
        expect(hoursForDay(hours, '2026-08-24').open).toBe('09:00')
        // 2026-08-23 is a Sunday.
        expect(hoursForDay(hours, '2026-08-23').open).toBe('10:00')
    })

    it('is nothing for a day that was never set', () => {
        // Tuesday, absent from the object.
        expect(hoursForDay(hours, '2026-08-25')).toBe(null)
        // Wednesday, present but empty.
        expect(hoursForDay(hours, '2026-08-26')).toBe(null)
    })

    it('is nothing when the restaurant has no hours at all', () => {
        expect(hoursForDay(null, '2026-08-24')).toBe(null)
    })
})

describe('shiftEdges and endLabel', () => {
    const day = { open: '09:00', close: '21:00' }

    it('marks a shift that starts before the doors open', () => {
        expect(shiftEdges(shift('08:30', '17:00'), day).opening).toBe(true)
        expect(shiftEdges(shift('09:00', '17:00'), day).opening).toBe(false)
    })

    it('marks a shift that runs past closing', () => {
        expect(shiftEdges(shift('14:00', '21:30'), day).closing).toBe(true)
        expect(shiftEdges(shift('14:00', '21:00'), day).closing).toBe(false)
    })

    it('marks nothing when the hours were never set', () => {
        expect(shiftEdges(shift('05:00', '23:00'), null)).toEqual({ opening: false, closing: false })
    })

    it('prints Closing instead of a time somebody could leave on', () => {
        expect(endLabel(shift('14:00', '21:30'), day)).toBe('Closing')
    })

    it('prints the real time when it is not a closing shift', () => {
        expect(endLabel(shift('09:00', '17:00'), day)).toBe('17:00')
        expect(endLabel(shift('09:00', '17:00:00'), day)).toBe('17:00')
    })

    it('prints the time when there are no hours to compare against', () => {
        expect(endLabel(shift('09:00', '21:30'), null)).toBe('21:30')
    })

    // Dragging a shift to the right edge of the day makes one that ends at
    // 00:00, and that is the end of the night, not the start of the day. Read
    // as nought it printed 17:00 to 00:00 on a roster that never prints a
    // closing time.
    it('reads a finish at midnight or after as that night', () => {
        const saturday = { open: '12:00', close: '23:00' }
        expect(endLabel(shift('17:00', '00:00:00'), saturday)).toBe('Closing')
        expect(endLabel(shift('18:00', '01:30'), saturday)).toBe('Closing')
        expect(shiftEdges(shift('17:00', '00:00'), saturday).closing).toBe(true)
    })

    // A late night for a concert, saved as closing at one in the morning.
    // Read as one in the afternoon, every shift that day was a closing one.
    it('reads a store that closes after midnight the same way', () => {
        const late = { open: '12:00', close: '01:00' }
        expect(endLabel(shift('12:00', '17:00'), late)).toBe('17:00')
        expect(endLabel(shift('18:00', '00:00'), late)).toBe('00:00')
        expect(endLabel(shift('18:00', '01:30'), late)).toBe('Closing')
    })
})

describe('endMinutes and closeMinutes', () => {
    it('is the end in minutes from the start of the shift\'s own day', () => {
        expect(endMinutes(shift('09:00', '17:00'))).toBe(17 * 60)
        expect(endMinutes(shift('17:00', '00:00'))).toBe(24 * 60)
        expect(endMinutes(shift('22:00', '02:00:00'))).toBe(26 * 60)
    })

    it('puts a close at or before opening on the night after', () => {
        expect(closeMinutes({ open: '09:00', close: '21:00' })).toBe(21 * 60)
        expect(closeMinutes({ open: '12:00', close: '00:00' })).toBe(24 * 60)
        expect(closeMinutes({ open: '12:00', close: '01:00' })).toBe(25 * 60)
    })
})

describe('shiftsOverlap', () => {
    it('spots two shifts running into each other', () => {
        expect(shiftsOverlap(shift('09:00', '15:00'), shift('14:00', '21:00'))).toBe(true)
    })

    it('allows a split shift that touches end to start', () => {
        expect(shiftsOverlap(shift('09:00', '13:00'), shift('13:00', '21:00'))).toBe(false)
    })

    it('allows a proper split shift with a gap', () => {
        expect(shiftsOverlap(shift('09:00', '12:00'), shift('17:00', '21:00'))).toBe(false)
    })

    it('spots one shift sitting inside another', () => {
        expect(shiftsOverlap(shift('09:00', '21:00'), shift('12:00', '14:00'))).toBe(true)
    })

    it('ignores shifts on different days', () => {
        const a = shift('09:00', '15:00')
        const b = { ...shift('09:00', '15:00'), shift_date: '2026-08-25' }
        expect(shiftsOverlap(a, b)).toBe(false)
    })
})

describe('findOverlaps', () => {
    it('finds a clash for one person', () => {
        const clashes = findOverlaps([shift('09:00', '15:00'), shift('14:00', '21:00')])
        expect(clashes).toHaveLength(1)
    })

    it('does not mind two different people at the same time', () => {
        const a = shift('09:00', '15:00')
        const b = { ...shift('09:00', '15:00'), employee_id: 'e2' }
        expect(findOverlaps([a, b])).toEqual([])
    })

    it('finds nothing in a clean week', () => {
        expect(findOverlaps([shift('09:00', '13:00'), shift('13:00', '21:00')])).toEqual([])
        expect(findOverlaps([])).toEqual([])
        expect(findOverlaps(null)).toEqual([])
    })
})

describe('totals', () => {
    const people = { e1: { hourly_rate: 12 }, e2: { hourly_rate: 15 } }

    it('adds the hours and the money', () => {
        const week = [shift('09:00', '17:00'), { ...shift('09:00', '14:00'), employee_id: 'e2' }]
        const out = totals(week, people)
        expect(out.hours).toBe(13)
        expect(out.cost).toBe(8 * 12 + 5 * 15)
    })

    it('counts the hours of somebody with no rate, and adds no cost for them', () => {
        const week = [{ ...shift('09:00', '17:00'), employee_id: 'e3' }]
        const out = totals(week, people)
        expect(out.hours).toBe(8)
        expect(out.cost).toBe(0)
    })

    it('is nought for an empty week', () => {
        expect(totals([], people)).toEqual({ hours: 0, cost: 0 })
        expect(totals(null, people)).toEqual({ hours: 0, cost: 0 })
    })
})

describe('publishState', () => {
    const draft = shift('09:00', '17:00')
    const live = shift('09:00', '17:00', { published_at: '2026-08-20T10:00:00Z' })

    it('knows an empty week', () => {
        expect(publishState([])).toBe('empty')
    })

    it('knows a draft', () => {
        expect(publishState([draft, draft])).toBe('draft')
    })

    it('knows a published week', () => {
        expect(publishState([live, live])).toBe('published')
    })

    it('has an answer for a week changed after it went out', () => {
        // The one that matters: the staff are looking at something older than
        // what is on screen.
        expect(publishState([live, draft])).toBe('changed')
    })
})

describe('fmtHours', () => {
    it('always shows two decimals, the way the sheet does', () => {
        expect(fmtHours(8)).toBe('8.00')
        expect(fmtHours(8.5)).toBe('8.50')
        expect(fmtHours(43.5)).toBe('43.50')
        expect(fmtHours(44.5)).toBe('44.50')
    })

    it('reads nothing as nought', () => {
        expect(fmtHours(0)).toBe('0.00')
        expect(fmtHours(null)).toBe('0.00')
        expect(fmtHours(undefined)).toBe('0.00')
    })

    it('does not print a floating point tail', () => {
        expect(fmtHours(0.1 + 0.2)).toBe('0.30')
    })
})

describe('staffAt and staffPerSlot', () => {
    const day = [
        shift('09:00', '17:00'),
        { ...shift('12:00', '21:00'), employee_id: 'e2' },
        { ...shift('12:00', '14:00'), employee_id: 'e3' },
    ]

    it('counts who is on at a moment', () => {
        expect(staffAt(day, toMinutes('09:30'))).toBe(1)
        expect(staffAt(day, toMinutes('13:00'))).toBe(3)
        expect(staffAt(day, toMinutes('18:00'))).toBe(1)
    })

    it('counts somebody in on the minute they start', () => {
        expect(staffAt(day, toMinutes('09:00'))).toBe(1)
    })

    it('counts somebody out on the minute they finish', () => {
        // Seventeen hundred is when the first one leaves, so only the late two.
        expect(staffAt(day, toMinutes('17:00'))).toBe(1)
    })

    it('is nobody outside the day', () => {
        expect(staffAt(day, toMinutes('06:00'))).toBe(0)
        expect(staffAt(day, toMinutes('23:00'))).toBe(0)
        expect(staffAt([], toMinutes('12:00'))).toBe(0)
    })

    it('walks a whole day in slots', () => {
        const counts = staffPerSlot(day, toMinutes('09:00'), toMinutes('11:00'), 30)
        expect(counts).toEqual([1, 1, 1, 1])
    })

    it('gives one entry per slot and no more', () => {
        const counts = staffPerSlot(day, 0, 1440, 30)
        expect(counts).toHaveLength(48)
    })
})

describe('hoursForDate', () => {
    const week = { 1: { open: '09:00', close: '21:00' } }

    it('uses the usual week when the day is ordinary', () => {
        expect(hoursForDate(week, null, '2026-08-24')).toEqual({ open: '09:00', close: '21:00' })
    })

    it('lets a one off day win outright', () => {
        const note = { opens_at: '12:00:00', closes_at: '23:00:00' }
        expect(hoursForDate(week, note, '2026-08-24')).toEqual({ open: '12:00', close: '23:00' })
    })

    it('ignores a half filled override rather than inventing the other half', () => {
        expect(hoursForDate(week, { opens_at: '12:00' }, '2026-08-24').open).toBe('09:00')
    })

    it('is nothing at all on a closed day', () => {
        expect(hoursForDate(week, { is_closed: true }, '2026-08-24')).toBe(null)
    })

    it('uses the bank holiday hours when the day is ticked as one', () => {
        const withBh = { ...week, bh: { open: '12:00', close: '18:00' } }
        expect(hoursForDate(withBh, { is_bank_holiday: true }, '2026-08-24'))
            .toEqual({ open: '12:00', close: '18:00' })
    })

    it('lets a one off day beat the bank holiday hours', () => {
        // A bank holiday with something unusual on it is still something
        // unusual, so what was typed for the day wins.
        const withBh = { ...week, bh: { open: '12:00', close: '18:00' } }
        const note = { is_bank_holiday: true, opens_at: '14:00', closes_at: '23:00' }
        expect(hoursForDate(withBh, note, '2026-08-24')).toEqual({ open: '14:00', close: '23:00' })
    })

    it('falls back to the usual day when a bank holiday has no hours of its own', () => {
        expect(hoursForDate(week, { is_bank_holiday: true }, '2026-08-24'))
            .toEqual({ open: '09:00', close: '21:00' })
    })

    it('closed beats everything, bank holiday included', () => {
        const withBh = { ...week, bh: { open: '12:00', close: '18:00' } }
        expect(hoursForDate(withBh, { is_bank_holiday: true, is_closed: true }, '2026-08-24')).toBe(null)
    })

    // His call, after finding the tick three screens deep in the day view and
    // not remembering it was there. The ten Irish public holidays are worked
    // out from the date, so a restaurant with bank holiday hours set keeps them
    // on every one whether or not anybody ticked it.
    describe('a public holiday nobody ticked', () => {
        // Monday 26 October 2026 is the October bank holiday. The usual week
        // here says nothing about a Monday, so the figures cannot be confused.
        const october = { ...week, 1: { open: '09:00', close: '21:00' }, bh: { open: '12:00', close: '18:00' } }

        it('keeps the bank holiday hours anyway', () => {
            expect(hoursForDate(october, null, '2026-10-26')).toEqual({ open: '12:00', close: '18:00' })
        })

        it('leaves an ordinary Monday alone', () => {
            expect(hoursForDate(october, null, '2026-10-19')).toEqual({ open: '09:00', close: '21:00' })
        })

        // Which is what makes it safe to apply on its own: a restaurant that
        // never filled the bank holiday hours in keeps exactly what it had.
        it('changes nothing where there are no bank holiday hours', () => {
            expect(hoursForDate(week, null, '2026-10-26')).toEqual({ open: '09:00', close: '21:00' })
        })

        it('still lets a one off day beat it', () => {
            const note = { opens_at: '14:00', closes_at: '23:00' }
            expect(hoursForDate(october, note, '2026-10-26')).toEqual({ open: '14:00', close: '23:00' })
        })

        it('is still nothing at all when the day is closed', () => {
            expect(hoursForDate(october, { is_closed: true }, '2026-10-26')).toBe(null)
        })
    })
})

describe('hoursChange', () => {
    const week = {
        1: { open: '12:00', close: '23:00' },
        bh: { open: '12:00', close: '18:00' },
    }
    const monday = '2026-08-24'

    it('says nothing on an ordinary day', () => {
        const change = hoursChange(week, null, monday)
        expect(change.opening).toBe(null)
        expect(change.closing).toBe(null)
        expect(change.closed).toBe(false)
        expect(changeWords(change)).toBe('')
    })

    it('marks an earlier close', () => {
        const change = hoursChange(week, { opens_at: '12:00', closes_at: '17:00' }, monday)
        expect(change).toEqual({
            hours: { open: '12:00', close: '17:00' }, usual: { open: '12:00', close: '23:00' },
            opening: null, closing: 'earlier', closed: false, usuallyClosed: false,
        })
        expect(changeWords(change)).toBe('closes 17:00')
    })

    it('marks a later open and an earlier open', () => {
        expect(hoursChange(week, { opens_at: '14:00', closes_at: '23:00' }, monday).opening).toBe('later')
        const earlier = hoursChange(week, { opens_at: '10:00', closes_at: '23:00' }, monday)
        expect(earlier.opening).toBe('earlier')
        expect(changeWords(earlier)).toBe('opens 10:00')
    })

    it('marks both ends', () => {
        const change = hoursChange(week, { opens_at: '10:00:00', closes_at: '17:00:00' }, monday)
        expect(change.opening).toBe('earlier')
        expect(change.closing).toBe('earlier')
        expect(changeWords(change)).toBe('opens 10:00, closes 17:00')
    })

    it('reads a close past midnight as later', () => {
        const change = hoursChange(week, { opens_at: '12:00', closes_at: '01:00' }, monday)
        expect(change.closing).toBe('later')
        expect(changeWords(change)).toBe('closes 01:00')
    })

    it('marks a closed day', () => {
        const change = hoursChange(week, { is_closed: true }, monday)
        expect(change.closed).toBe(true)
        expect(change.hours).toBe(null)
        expect(change.opening).toBe(null)
        expect(change.closing).toBe(null)
        expect(changeWords(change)).toBe('')
    })

    it('marks a bank holiday on hours that differ from the weekday', () => {
        const change = hoursChange(week, { is_bank_holiday: true }, monday)
        expect(change.closing).toBe('earlier')
        expect(change.opening).toBe(null)
    })

    // A real public holiday with no note at all. The usual must still be the
    // Monday's own hours, not the bank holiday hours the day is running on.
    it('marks an unticked public holiday on its bank holiday hours', () => {
        const change = hoursChange(week, null, '2026-10-26')
        expect(change.usual).toEqual({ open: '12:00', close: '23:00' })
        expect(change.closing).toBe('earlier')
        expect(changeWords(change)).toBe('closes 18:00')
    })

    it('does not mark a bank holiday on the same hours as the weekday', () => {
        const same = { ...week, bh: { open: '12:00', close: '23:00' } }
        const change = hoursChange(same, null, '2026-10-26')
        expect(change.opening).toBe(null)
        expect(change.closing).toBe(null)
    })

    it('marks nothing when the weekday has no hours set', () => {
        const change = hoursChange({}, { opens_at: '10:00', closes_at: '17:00' }, monday)
        expect(change.usual).toBe(null)
        expect(change.opening).toBe(null)
        expect(change.closing).toBe(null)
        expect(shiftTouchesChange(shift('10:00:00', '17:00:00'), change)).toEqual({ opening: false, closing: false })
    })
})

describe('shiftTouchesChange', () => {
    const week = { 1: { open: '12:00', close: '23:00' } }
    const monday = '2026-08-24'
    const earlyClose = hoursChange(week, { opens_at: '12:00', closes_at: '17:00' }, monday)
    const earlyOpen = hoursChange(week, { opens_at: '10:00', closes_at: '23:00' }, monday)

    it('touches the closing end of a shift ending exactly at the new close', () => {
        expect(shiftTouchesChange(shift('12:00:00', '17:00:00'), earlyClose).closing).toBe(true)
    })

    it('leaves a shift ending a minute before the new close alone', () => {
        expect(shiftTouchesChange(shift('12:00:00', '16:59:00'), earlyClose).closing).toBe(false)
    })

    it('touches a shift that runs on to the usual close', () => {
        expect(shiftTouchesChange(shift('12:00:00', '20:00:00'), earlyClose).closing).toBe(true)
    })

    it('never marks an opening end when only the close changed', () => {
        expect(shiftTouchesChange(shift('09:00:00', '17:00:00'), earlyClose).opening).toBe(false)
    })

    it('touches a shift starting exactly at the usual open on an earlier open day', () => {
        expect(shiftTouchesChange(shift('12:00:00', '20:00:00'), earlyOpen).opening).toBe(true)
    })

    it('leaves a shift starting after the usual open alone', () => {
        expect(shiftTouchesChange(shift('12:30:00', '20:00:00'), earlyOpen).opening).toBe(false)
    })

    it('touches a shift starting before the usual open', () => {
        expect(shiftTouchesChange(shift('09:30:00', '17:00:00'), earlyOpen).opening).toBe(true)
    })

    // A later open: the band runs to the new open, so the person who would
    // usually be opening at 12:00 and somebody in at 13:00 are both reminded.
    it('touches a shift starting before the new open on a later open day', () => {
        const lateOpen = hoursChange(week, { opens_at: '14:00', closes_at: '23:00' }, monday)
        expect(shiftTouchesChange(shift('13:00:00', '20:00:00'), lateOpen).opening).toBe(true)
        expect(shiftTouchesChange(shift('14:00:00', '20:00:00'), lateOpen).opening).toBe(true)
        expect(shiftTouchesChange(shift('14:30:00', '20:00:00'), lateOpen).opening).toBe(false)
    })

    it('does not count a start that is not filled in yet', () => {
        expect(shiftTouchesChange({ starts_at: '', ends_at: '17:00:00' }, earlyOpen).opening).toBe(false)
    })

    it('never marks a closing end when only the open changed', () => {
        expect(shiftTouchesChange(shift('10:00:00', '23:00:00'), earlyOpen).closing).toBe(false)
    })

    it('reads a shift ending after midnight on a day closing later than usual', () => {
        const late = hoursChange(week, { opens_at: '12:00', closes_at: '01:00' }, monday)
        expect(shiftTouchesChange(shift('17:00:00', '00:30:00'), late).closing).toBe(true)
        expect(shiftTouchesChange(shift('12:00:00', '22:00:00'), late).closing).toBe(false)
    })
})

describe('a weekday marked closed every week', () => {
    // Sunday is closed, Monday is the only weekday with hours.
    const week = { 0: { closed: true }, 1: { open: '12:00', close: '23:00' }, bh: { open: '12:00', close: '18:00' } }
    const sunday = '2026-08-23'

    it('has no hours, and says so', () => {
        expect(hoursForDay(week, sunday)).toBe(null)
        expect(hoursForDate(week, null, sunday)).toBe(null)
        expect(isClosedWeekday(week, sunday)).toBe(true)
        expect(isClosedWeekday(week, '2026-08-24')).toBe(false)
        expect(isClosedWeekday(null, sunday)).toBe(false)
    })

    it('marks nothing without a note or bank holiday hours', () => {
        const change = hoursChange(week, null, sunday)
        expect(change).toEqual({
            hours: null, usual: null, opening: null, closing: null, closed: false, usuallyClosed: true,
        })
        expect(changeWords(change)).toBe('')
    })

    it('marks both ends when a note opens it for the day', () => {
        const change = hoursChange(week, { opens_at: '10:00:00', closes_at: '17:00:00' }, sunday)
        expect(change).toEqual({
            hours: { open: '10:00', close: '17:00' }, usual: null,
            opening: 'earlier', closing: 'later', closed: false, usuallyClosed: true,
        })
        expect(changeWords(change)).toBe('opens 10:00, closes 17:00')
    })

    it('marks both ends when a bank holiday opens it on the bank holiday hours', () => {
        const change = hoursChange(week, { is_bank_holiday: true }, sunday)
        expect(change.hours).toEqual({ open: '12:00', close: '18:00' })
        expect(change.opening).toBe('earlier')
        expect(change.closing).toBe('later')
    })

    it('stays closed on a public holiday only the calendar knows about', () => {
        // 26 October 2026 is a bank holiday Monday.
        const closedMonday = { 1: { closed: true }, bh: { open: '12:00', close: '18:00' } }
        expect(hoursForDate(closedMonday, null, '2026-10-26')).toBe(null)
        const change = hoursChange(closedMonday, null, '2026-10-26')
        expect(change).toEqual({
            hours: null, usual: null, opening: null, closing: null, closed: false, usuallyClosed: true,
        })
        // Weekdays with hours still take the bank holiday hours.
        const openMonday = { 1: { open: '09:00', close: '21:00' }, bh: { open: '12:00', close: '18:00' } }
        expect(hoursForDate(openMonday, null, '2026-10-26')).toEqual({ open: '12:00', close: '18:00' })
    })

    it('opens on the bank holiday hours when the day was ticked as one', () => {
        const closedMonday = { 1: { closed: true }, bh: { open: '12:00', close: '18:00' } }
        const change = hoursChange(closedMonday, { is_bank_holiday: true }, '2026-10-26')
        expect(change.hours).toEqual({ open: '12:00', close: '18:00' })
        expect(change.opening).toBe('earlier')
        expect(change.closing).toBe('later')
        expect(changeWords(change)).toBe('opens 12:00, closes 18:00')
    })

    it('is still closed when a note says so', () => {
        const change = hoursChange(week, { is_closed: true }, sunday)
        expect(change.closed).toBe(true)
        expect(change.usuallyClosed).toBe(true)
        expect(changeWords(change)).toBe('')
    })

    it("touches a shift against the day's own hours only", () => {
        const change = hoursChange(week, { opens_at: '10:00', closes_at: '17:00' }, sunday)
        expect(shiftTouchesChange(shift('10:00:00', '14:00:00'), change)).toEqual({ opening: true, closing: false })
        expect(shiftTouchesChange(shift('10:30:00', '14:00:00'), change)).toEqual({ opening: false, closing: false })
        expect(shiftTouchesChange(shift('12:00:00', '17:00:00'), change)).toEqual({ opening: false, closing: true })
        expect(shiftTouchesChange(shift('12:00:00', '16:59:00'), change).closing).toBe(false)
    })

    it('reads a close past midnight as that night', () => {
        const change = hoursChange(week, { opens_at: '18:00', closes_at: '01:00' }, sunday)
        expect(shiftTouchesChange(shift('20:00:00', '00:30:00'), change).closing).toBe(false)
        expect(shiftTouchesChange(shift('20:00:00', '01:00:00'), change).closing).toBe(true)
    })

    it('leaves a missing key alone, as unknown', () => {
        const change = hoursChange({ 1: week[1] }, { opens_at: '10:00', closes_at: '17:00' }, sunday)
        expect(change.usuallyClosed).toBe(false)
        expect(change.opening).toBe(null)
        expect(change.closing).toBe(null)
    })
})

describe('openingHoursComplete', () => {
    const hours = { open: '09:00', close: '17:00' }
    const full = { 0: { closed: true }, 1: hours, 2: hours, 3: hours, 4: hours, 5: hours, 6: hours }

    it('is true when every weekday has hours or is closed', () => {
        expect(openingHoursComplete(full)).toBe(true)
    })

    it('does not need the bank holiday key', () => {
        expect(openingHoursComplete({ ...full, bh: { open: '12:00', close: '18:00' } })).toBe(true)
    })

    it('is false for nothing, a missing weekday, or a half filled one', () => {
        expect(openingHoursComplete(null)).toBe(false)
        expect(openingHoursComplete({})).toBe(false)
        const missing = { ...full }
        delete missing[3]
        expect(openingHoursComplete(missing)).toBe(false)
        expect(openingHoursComplete({ ...full, 3: { open: '09:00' } })).toBe(false)
        expect(openingHoursComplete({ ...full, 3: { closed: false } })).toBe(false)
    })
})

describe('timelineRange', () => {
    it('gives three hours either side of the store hours by default', () => {
        expect(timelineRange({ open: '09:00', close: '21:00' }, [])).toEqual({ from: 360, to: 1440 })
    })

    it('takes however much either side it is told to', () => {
        expect(timelineRange({ open: '09:00', close: '21:00' }, [], { before: 1, after: 1 }))
            .toEqual({ from: 480, to: 1320 })
        expect(timelineRange({ open: '09:00', close: '18:00' }, [], { before: 0, after: 0 }))
            .toEqual({ from: 540, to: 1080 })
    })

    it('runs on past midnight for a night closing after twelve', () => {
        expect(timelineRange({ open: '09:00', close: '00:30' }, [], { before: 1, after: 1 }).to).toBe(1440)
    })

    it('falls back to a sensible day when there are no hours', () => {
        expect(timelineRange(null, [])).toEqual({ from: 420, to: 1380 })
    })

    it('widens for a shift that starts before the window', () => {
        const early = [{ starts_at: '04:30', ends_at: '12:00' }]
        expect(timelineRange({ open: '09:00', close: '21:00' }, early).from).toBe(240)
    })

    it('widens for a shift that runs past the window', () => {
        const late = [{ starts_at: '18:00', ends_at: '23:30' }]
        expect(timelineRange({ open: '09:00', close: '18:00' }, late, { before: 1, after: 1 }).to)
            .toBe(1440)
    })

    it('never runs off either end of the day', () => {
        const r = timelineRange({ open: '00:00', close: '23:59' }, [])
        expect(r.from).toBe(0)
        expect(r.to).toBe(1440)
    })
})

describe('weekRows and dayTotals', () => {
    const WEEK = ['2026-08-23', '2026-08-24', '2026-08-25']
    const people = [{ id: 'e1', full_name: 'Ana' }, { id: 'e2', full_name: 'Bea' }]
    const week = [
        { ...shift('09:00', '17:00'), shift_date: WEEK[0] },
        { ...shift('18:00', '21:00'), shift_date: WEEK[0] },
        { ...shift('09:00', '13:00'), shift_date: WEEK[1], employee_id: 'e2' },
    ]

    it('gives every person a cell for every day, empty or not', () => {
        const rows = weekRows(people, week, WEEK)
        expect(rows).toHaveLength(2)
        expect(rows[0].days).toHaveLength(3)
        expect(rows[0].days[2].shifts).toEqual([])
    })

    it('adds a person up across the week', () => {
        const rows = weekRows(people, week, WEEK)
        expect(rows[0].hours).toBe(11)
        expect(rows[1].hours).toBe(4)
    })

    it('puts two shifts on one day in order', () => {
        const rows = weekRows(people, [week[1], week[0]], WEEK)
        expect(rows[0].days[0].shifts.map(s => s.starts_at)).toEqual(['09:00', '18:00'])
    })

    it('adds each day up across everybody', () => {
        const by = { e1: { hourly_rate: 10 }, e2: { hourly_rate: 20 } }
        const out = dayTotals(week, WEEK, by)
        expect(out[0].hours).toBe(11)
        expect(out[0].cost).toBe(110)
        expect(out[1].hours).toBe(4)
        expect(out[1].cost).toBe(80)
        expect(out[2].hours).toBe(0)
    })

    it('copes with nobody and nothing', () => {
        expect(weekRows([], [], WEEK)).toEqual([])
        expect(weekRows(null, null, null)).toEqual([])
    })
})

describe('tint', () => {
    it('gives back a solid colour, never a transparent one', () => {
        expect(tint('#1f6fd0')).toMatch(/^#[0-9a-f]{6}$/)
    })

    it('is white at no weight and the colour itself at full', () => {
        expect(tint('#1f6fd0', 0)).toBe('#ffffff')
        expect(tint('#1f6fd0', 1)).toBe('#1f6fd0')
    })

    it('lands between the two', () => {
        // Black at a quarter strength is three quarters of the way to white.
        expect(tint('#000000', 0.25)).toBe('#bfbfbf')
    })

    it('falls back to white rather than breaking on rubbish', () => {
        expect(tint(null)).toBe('#ffffff')
        expect(tint('nonsense')).toBe('#ffffff')
        expect(tint('#fff')).toBe('#ffffff')
    })
})

// A day from six in the morning to midnight is eighteen hour labels, and
// eighteen do not fit across the grid, so they ran together as 06:0007:0008:00.
describe('hourLabelStep', () => {
    it('prints every hour on a short stretch', () => {
        expect(hourLabelStep(9 * 60, 17 * 60)).toBe(1)
        expect(hourLabelStep(6 * 60, 18 * 60)).toBe(1)
    })

    it('prints every second one on a long day', () => {
        expect(hourLabelStep(6 * 60, 24 * 60)).toBe(2)
    })

    it('never asks for less than one hour', () => {
        expect(hourLabelStep(600, 600)).toBe(1)
    })
})

describe('what a day of breaks reads as', () => {
    const shift = minutes => ({ id: String(minutes), break_minutes: minutes })

    // A split day is two shifts, and two that each earn nothing came out as
    // "No break" twice. Nothing owed all day is one fact about the day.
    it('says No break once for a split day that earns none', () => {
        expect(dayBreakLabels([shift(0), shift(0)])).toEqual(['No break'])
    })

    // 15 and 15 is thirty minutes owed. Printing it once would hide half.
    it('keeps two real breaks as two', () => {
        expect(dayBreakLabels([shift(15), shift(15)])).toEqual(['15 minutes', '15 minutes'])
    })

    // Which stretch carries the break is the thing somebody needs to know, so
    // the one that earns nothing still says so.
    it('says both when one stretch earns a break and the other does not', () => {
        expect(dayBreakLabels([shift(0), shift(15)])).toEqual(['No break', '15 minutes'])
    })

    it('says nothing at all on a day with no shifts', () => {
        expect(dayBreakLabels([])).toEqual([])
        expect(dayBreakLabels(null)).toEqual([])
    })

    it('reads one shift the way it always did', () => {
        expect(dayBreakLabels([shift(30)])).toEqual(['30 minutes'])
        expect(dayBreakLabels([shift(0)])).toEqual(['No break'])
    })

    it('treats a missing break as none rather than throwing', () => {
        expect(dayBreakLabels([{ id: 'a' }, { id: 'b' }])).toEqual(['No break'])
    })
})

// How far My shifts steps either way. roster_colleagues and roster_away give
// staff nothing outside it, so a week it opens on must be inside what they
// give: schema.test.js checks the two agree.
describe('staffWeekRange', () => {
    it('is eight weeks either side of this week, Sunday to Sunday', () => {
        expect(STAFF_WEEKS).toBe(8)
        // Thursday 1 October 2026, in the week that starts on Sunday 27 September.
        expect(staffWeekRange('2026-10-01')).toEqual({ first: '2026-08-02', last: '2026-11-22' })
    })

    it('is the same whichever day of the week it is asked on', () => {
        expect(staffWeekRange('2026-09-27')).toEqual(staffWeekRange('2026-10-03'))
    })
})

// His, 17 October: publishing a week with warnings asks whether to publish
// anyway, and lists them, since they are folded away above the roster now.
describe('publishQuestion', () => {
    const base = { weekStart: '2026-10-19', shiftCount: 12, hours: 64 }

    it('asks plainly when nothing is wrong', () => {
        const q = publishQuestion(base)
        expect(q.confirmLabel).toBe('Publish the week')
        expect(q.cancelLabel).toBe('Cancel')
        expect(q.tone).toBe('default')
        expect(q.message).not.toContain('Warning')
        expect(q.details).toContainEqual({ label: 'Shifts', value: '12' })
    })

    it('lists the warnings and asks to publish anyway, without turning red', () => {
        const q = publishQuestion({ ...base, warnings: [{ text: 'Ana is over 40 hours.' }] })
        expect(q.message).toContain('Warning:\n• Ana is over 40 hours.')
        expect(q.confirmLabel).toBe('Publish anyway')
        expect(q.cancelLabel).toBe('Go back')
        expect(q.tone).toBe('default')
    })

    it('turns red for something that has to be fixed, listed first', () => {
        const q = publishQuestion({
            ...base,
            blocks: [{ text: 'Leo is under 18 and on after 22:00.' }],
            warnings: [{ text: 'Ana is over 40 hours.' }, { text: 'Ben has no break.' }],
        })
        expect(q.message.indexOf('Has to be fixed')).toBeLessThan(q.message.indexOf('Warnings:'))
        expect(q.tone).toBe('danger')
        expect(q.dangerNote).toContain('legal limits')
    })

    it('turns red for somebody double booked', () => {
        const q = publishQuestion({ ...base, clashCount: 2 })
        expect(q.tone).toBe('danger')
        expect(q.dangerNote).toBe('2 people are double booked. Check this before publishing.')
        expect(q.confirmLabel).toBe('Publish the week')
    })
})

describe('shiftChangeNote', () => {
    const week = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map(d => [d, { open: '12:00', close: '23:00' }]))
    const monday = '2026-08-24'
    const note = (dayNote, s) => {
        const change = hoursChange(week, dayNote, monday)
        return shiftChangeNote(change, shiftTouchesChange(s, change))
    }

    it('names the end that is touched and what to check', () => {
        expect(note({ opens_at: '12:00', closes_at: '17:00' }, shift('12:00', '18:00')))
            .toBe('Different hours this day: the restaurant closes at 17:00. Check your finishing time.')
        expect(note({ opens_at: '10:00', closes_at: '23:00' }, shift('09:00', '15:00')))
            .toBe('Different hours this day: the restaurant opens at 10:00. Check your starting time.')
    })

    it('names both ends and never the usual hours', () => {
        const words = note({ opens_at: '10:00', closes_at: '17:00' }, shift('09:00', '18:00'))
        expect(words).toBe('Different hours this day: the restaurant opens at 10:00 and closes at 17:00. Check your times.')
        expect(words).not.toContain('usual')
    })

    it('is empty for a shift that is not touched, and on a closed day', () => {
        expect(note({ opens_at: '12:00', closes_at: '17:00' }, shift('11:30', '16:00'))).toBe('')
        expect(note({ is_closed: true }, shift('12:00', '18:00'))).toBe('')
    })
})
