import { describe, it, expect, vi } from 'vitest'
import {
    datesInRun, runProblem, planRun, replacedBy, replacedWords, comingUp, entryWords,
    runWords, summaryOf, saveRun, saveBackToNormal, loadDayNotes, shiftCounts,
    MAX_RUN, TIMES_PROBLEM,
} from '@/lib/specialDays'
import { makeQuery } from '@/test/helpers'

// Christmas 2026 falls on a Friday. 24 Dec is the Thursday before it.
const TODAY = '2026-12-01'

const WEEK = { open: '09:00', close: '21:00' }
const HOURS = { 0: WEEK, 1: WEEK, 2: WEEK, 3: WEEK, 4: WEEK, 5: WEEK, 6: WEEK, bh: { open: '10:00', close: '21:00' } }
// Dun Laoghaire has no hours at all.
const NO_HOURS = null

const note = (extra = {}) => ({ id: 'n1', note_date: '2026-12-24', ...extra })

describe('datesInRun', () => {
    it('is one day when there is no last day', () => {
        expect(datesInRun('2026-12-24', '')).toEqual(['2026-12-24'])
        expect(datesInRun('2026-12-24')).toEqual(['2026-12-24'])
    })

    it('includes both ends', () => {
        expect(datesInRun('2026-12-24', '2026-12-26')).toEqual(['2026-12-24', '2026-12-25', '2026-12-26'])
    })

    it('runs across the end of a month and of a year', () => {
        expect(datesInRun('2026-11-29', '2026-12-02')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])
        expect(datesInRun('2026-12-31', '2027-01-01')).toEqual(['2026-12-31', '2027-01-01'])
    })

    it('is nothing with no first day, or a last day before it', () => {
        expect(datesInRun('', '2026-12-26')).toEqual([])
        expect(datesInRun('2026-12-26', '2026-12-24')).toEqual([])
    })

    it('does not build a list for a slip of the year', () => {
        expect(datesInRun('2026-12-01', '2072-12-01').length).toBeLessThanOrEqual(MAX_RUN + 1)
    })
})

describe('runProblem', () => {
    const ok = { from: '2026-12-24', to: '', closed: true, opensAt: '', closesAt: '' }

    it('has nothing to say about a good run', () => {
        expect(runProblem(ok, TODAY)).toBeNull()
        expect(runProblem({ ...ok, to: '2026-12-26' }, TODAY)).toBeNull()
    })

    it('needs a first day', () => {
        expect(runProblem({ ...ok, from: '' }, TODAY)).toMatch(/first day/i)
    })

    it('refuses a day before today, but not today', () => {
        expect(runProblem({ ...ok, from: '2026-11-30' }, TODAY)).toMatch(/before today/)
        expect(runProblem({ ...ok, from: TODAY }, TODAY)).toBeNull()
    })

    it('refuses a last day before the first', () => {
        expect(runProblem({ ...ok, to: '2026-12-23' }, TODAY)).toMatch(/last day/i)
    })

    it('allows 31 days and refuses 32', () => {
        expect(runProblem({ ...ok, from: '2026-12-01', to: '2026-12-31' }, TODAY)).toBeNull()
        expect(runProblem({ ...ok, from: '2026-12-01', to: '2027-01-01' }, TODAY)).toMatch(/31 days/)
    })

    it('needs both times for different hours', () => {
        const hours = { ...ok, closed: false }
        expect(runProblem(hours, TODAY)).toBe(TIMES_PROBLEM)
        expect(runProblem({ ...hours, opensAt: '10:00' }, TODAY)).toBe(TIMES_PROBLEM)
        expect(runProblem({ ...hours, closesAt: '15:00' }, TODAY)).toBe(TIMES_PROBLEM)
        expect(runProblem({ ...hours, opensAt: '10:00', closesAt: '15:00' }, TODAY)).toBeNull()
    })

    it('does not ask for times on a closed day', () => {
        expect(runProblem({ ...ok, closed: true }, TODAY)).toBeNull()
    })
})

describe('planRun', () => {
    it('closes each day and clears its hours, writing only the three columns', () => {
        const plan = planRun([], { from: '2026-12-25', to: '2026-12-26', closed: true, opensAt: '', closesAt: '' })
        expect(plan).toEqual([
            { date: '2026-12-25', id: null, patch: { is_closed: true, opens_at: null, closes_at: null } },
            { date: '2026-12-26', id: null, patch: { is_closed: true, opens_at: null, closes_at: null } },
        ])
    })

    it('sets the hours and opens the day', () => {
        const [one] = planRun([], { from: '2026-12-24', to: '', closed: false, opensAt: '10:00', closesAt: '15:00' })
        expect(one.patch).toEqual({ is_closed: false, opens_at: '10:00', closes_at: '15:00' })
    })

    it('runs across a month end', () => {
        const plan = planRun([], { from: '2026-12-30', to: '2027-01-02', closed: true })
        expect(plan.map(p => p.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    })

    // The label, the message and the deliveries on a day are not this screen's
    // to touch, so the patch has no key for them to be written under.
    it('leaves a day that has a label alone apart from the three columns', () => {
        const withLabel = note({ note: 'Staff party', message: 'Back door', extras: [{ name: 'Feedr', time: '12:00' }] })
        const [one] = planRun([withLabel], { from: '2026-12-24', closed: true })
        expect(one.id).toBe('n1')
        expect(Object.keys(one.patch).sort()).toEqual(['closes_at', 'is_closed', 'opens_at'])
    })
})

describe('replacedBy', () => {
    const notes = [
        note({ note_date: '2026-12-24', opens_at: '10:00:00', closes_at: '15:00:00' }),
        note({ id: 'n2', note_date: '2026-12-25', is_closed: true }),
        // A label and nothing else is not a day that was set.
        note({ id: 'n3', note_date: '2026-12-26', note: 'Party' }),
    ]

    it('names the days that already have hours or closed', () => {
        expect(replacedBy(notes, ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']))
            .toEqual(['2026-12-24', '2026-12-25'])
    })

    it('is nothing when nothing is set', () => {
        expect(replacedBy([], ['2026-12-24'])).toEqual([])
    })

    // The roster's "Run this day on the bank holiday hours". With those hours
    // set, the day opens on them, so a run over it replaces something.
    it('counts an ordinary day ticked to run on the bank holiday hours', () => {
        const ticked = [note({ note_date: '2026-12-24', is_bank_holiday: true })]
        expect(replacedBy(ticked, ['2026-12-24'], HOURS)).toEqual(['2026-12-24'])
        // No bank holiday hours: the tick changes nothing, so nothing is replaced.
        expect(replacedBy(ticked, ['2026-12-24'], { ...HOURS, bh: undefined })).toEqual([])
    })
})

describe('replacedWords', () => {
    it('names a few days and counts many', () => {
        expect(replacedWords([])).toBe('')
        expect(replacedWords(['2026-12-25'])).toBe('Replaces what was set for Fri 25 Dec.')
        const many = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']
        expect(replacedWords(many)).toBe('Replaces what was set for 5 of these days.')
    })
})

describe('comingUp', () => {
    it('lists what is set, in date order, from today on', () => {
        const list = comingUp([
            note({ id: 'b', note_date: '2026-12-10', is_closed: true, note: 'Works' }),
            note({ id: 'a', note_date: '2026-12-02', opens_at: '12:00:00', closes_at: '23:30:00' }),
            // Yesterday, and a label only: neither is listed.
            note({ id: 'c', note_date: '2026-11-30', is_closed: true }),
            note({ id: 'd', note_date: '2026-12-05', note: 'Just a label' }),
        ], HOURS, TODAY)
        const mine = list.filter(e => e.set)
        expect(mine.map(e => e.id)).toEqual(['a', 'b'])
        expect(mine[0]).toMatchObject({
            date: '2026-12-02', closed: false, hours: { open: '12:00', close: '23:30' }, label: '', holiday: null,
        })
        expect(mine[1]).toMatchObject({ closed: true, hours: null, label: 'Works' })
    })

    it('reads a public holiday on a weekday closed every week as closed', () => {
        // Christmas Day 2026 is a Friday.
        const closedFriday = { ...HOURS, 5: { closed: true }, bh: undefined }
        const christmas = comingUp([], closedFriday, TODAY).find(e => e.date === '2026-12-25')
        expect(christmas).toMatchObject({ set: false, closed: true, hours: null })
        expect(entryWords(christmas)).toBe('Closed')
        // With bank holiday hours set it is still closed: closed every week wins.
        const withBh = comingUp([], { ...HOURS, 5: { closed: true } }, TODAY).find(e => e.date === '2026-12-25')
        expect(entryWords(withBh)).toBe('Closed')
        // Ticked as a bank holiday in Options, it opens on those hours.
        const ticked = comingUp([note({ note_date: '2026-12-25', is_bank_holiday: true, is_closed: false })],
            { ...HOURS, 5: { closed: true } }, TODAY).find(e => e.date === '2026-12-25')
        expect(ticked.closed).toBe(false)
        expect(ticked.hours).toEqual({ open: '10:00', close: '21:00' })
        // Another weekday with no hours at all still says so.
        const noFriday = { ...HOURS, 5: undefined, bh: undefined }
        const plain = comingUp([], noFriday, TODAY).find(e => e.date === '2026-12-25')
        expect(entryWords(plain)).toBe('No hours set')
    })

    it('includes today', () => {
        const list = comingUp([note({ note_date: TODAY, is_closed: true })], HOURS, TODAY)
        expect(list.find(e => e.set).date).toBe(TODAY)
    })

    it('adds the public holidays that are not set, with the bank holiday hours', () => {
        const list = comingUp([], HOURS, TODAY)
        const christmas = list.find(e => e.date === '2026-12-25')
        expect(christmas).toMatchObject({
            id: null, set: false, closed: false, kind: 'bank', holiday: 'Christmas Day',
            hours: { open: '10:00', close: '21:00' },
        })
        expect(list.map(e => e.holiday)).toEqual(['Christmas Day', "St Stephen's Day", "New Year's Day"])
    })

    it('does not list a holiday twice when it is set', () => {
        const list = comingUp([note({ id: 'x', note_date: '2026-12-25', is_closed: true })], HOURS, TODAY)
        const christmas = list.filter(e => e.date === '2026-12-25')
        expect(christmas).toHaveLength(1)
        expect(christmas[0]).toMatchObject({ set: true, closed: true, holiday: 'Christmas Day' })
    })

    // A day with only a label still opens on the holiday hours, and keeps the
    // label on the row.
    it('keeps listing a holiday whose row only has a label', () => {
        const list = comingUp([note({ note_date: '2026-12-25', note: 'Staff meal' })], HOURS, TODAY)
        const christmas = list.find(e => e.date === '2026-12-25')
        expect(christmas).toMatchObject({ set: false, label: 'Staff meal', kind: 'bank' })
    })

    it('says usual hours when no bank holiday hours are set', () => {
        const hours = { ...HOURS }
        delete hours.bh
        const christmas = comingUp([], hours, TODAY).find(e => e.date === '2026-12-25')
        expect(christmas).toMatchObject({ kind: 'usual', hours: WEEK })
    })

    it('has no hours for a restaurant with none set', () => {
        const christmas = comingUp([], NO_HOURS, TODAY).find(e => e.date === '2026-12-25')
        expect(christmas).toMatchObject({ kind: 'none', hours: null, set: false })
    })

    it('looks eight weeks ahead and no further', () => {
        // 1 Jan 2027 is 31 days off, 17 Mar 2027 is well past eight weeks.
        const list = comingUp([], HOURS, TODAY)
        expect(list.some(e => e.date === '2027-03-17')).toBe(false)
        expect(comingUp([], HOURS, TODAY, 20).some(e => e.date === '2027-03-17')).toBe(true)
    })

    it('is empty when nothing is set and no holiday is near', () => {
        expect(comingUp([], HOURS, '2026-06-10', 2)).toEqual([])
    })
})

describe('a day ticked to run on the bank holiday hours', () => {
    const ticked = note({ id: 't1', note_date: '2026-12-24', is_bank_holiday: true, note: 'Christmas Eve' })

    it('is listed as set, opening on the bank holiday hours', () => {
        const entry = comingUp([ticked], HOURS, TODAY).find(e => e.date === '2026-12-24')
        expect(entry).toMatchObject({ set: true, id: 't1', closed: false, kind: 'bank', label: 'Christmas Eve' })
        expect(entryWords(entry)).toBe('Bank holiday hours, 10:00 to 21:00')
        expect(summaryOf(comingUp([ticked], HOURS, TODAY)).set).toBe('Thu 24 Dec 10:00 to 21:00.')
    })

    it('shows its own times once some are set over it', () => {
        const entry = comingUp([{ ...ticked, opens_at: '12:00:00', closes_at: '16:00:00' }], HOURS, TODAY)
            .find(e => e.date === '2026-12-24')
        expect(entry.kind).toBe(null)
        expect(entryWords(entry)).toBe('12:00 to 16:00')
    })

    it('is not listed where no bank holiday hours are set, since it opens as usual', () => {
        expect(comingUp([ticked], { ...HOURS, bh: undefined }, TODAY).some(e => e.date === '2026-12-24')).toBe(false)
    })
})

describe('entryWords', () => {
    const [closed, hours] = comingUp([
        note({ id: 'a', note_date: '2026-12-02', is_closed: true }),
        note({ id: 'b', note_date: '2026-12-03', opens_at: '10:00:00', closes_at: '15:00:00' }),
    ], HOURS, '2026-12-02')

    it('says Closed, or the hours', () => {
        expect(entryWords(closed)).toBe('Closed')
        expect(entryWords(hours)).toBe('10:00 to 15:00')
    })

    it('says what an unset holiday will do', () => {
        const day = date => comingUp([], HOURS, TODAY).find(e => e.date === date)
        expect(entryWords(day('2026-12-25'))).toBe('Bank holiday hours, 10:00 to 21:00')
        const noBank = { ...HOURS }
        delete noBank.bh
        expect(entryWords(comingUp([], noBank, TODAY).find(e => e.date === '2026-12-25'))).toBe('Usual hours, 09:00 to 21:00')
        expect(entryWords(comingUp([], null, TODAY).find(e => e.date === '2026-12-25'))).toBe('No hours set')
    })
})

describe('runWords', () => {
    it('names one day', () => {
        expect(runWords(['2026-12-24'])).toBe('Sets Thu 24 Dec.')
    })

    it('names a few', () => {
        expect(runWords(['2026-12-25', '2026-12-26'])).toBe('Sets 2 days, Fri 25 Dec and Sat 26 Dec.')
    })

    it('gives the two ends of a long run', () => {
        expect(runWords(datesInRun('2026-12-07', '2026-12-18'))).toBe('Sets 12 days, Mon 7 Dec to Fri 18 Dec.')
    })

    it('says nothing for no days', () => {
        expect(runWords([])).toBe('')
    })
})

describe('summaryOf', () => {
    it('says what goes here when nothing is set', () => {
        const { set } = summaryOf(comingUp([], HOURS, '2026-06-10', 2))
        expect(set).toMatch(/^Nothing set\./)
        expect(set).toMatch(/Christmas/)
    })

    it('lists the days set', () => {
        const { set } = summaryOf(comingUp([
            note({ id: 'a', note_date: '2026-12-24', opens_at: '10:00:00', closes_at: '15:00:00' }),
            note({ id: 'b', note_date: '2026-12-25', is_closed: true }),
            note({ id: 'c', note_date: '2026-12-26', is_closed: true }),
        ], HOURS, TODAY))
        expect(set).toBe('Thu 24 Dec 10:00 to 15:00, Fri 25 Dec closed and Sat 26 Dec closed.')
    })

    it('stops at four and counts the rest', () => {
        const notes = ['02', '03', '04', '05', '06', '07'].map(d =>
            note({ id: d, note_date: `2026-12-${d}`, is_closed: true }))
        const { set } = summaryOf(comingUp(notes, HOURS, TODAY, 0))
        expect(set).toBe('Wed 2 Dec closed, Thu 3 Dec closed, Fri 4 Dec closed, Sat 5 Dec closed and 2 more.')
    })

    it('names the holidays that will open on the bank holiday hours', () => {
        const { unset } = summaryOf(comingUp([], HOURS, TODAY, 4))
        expect(unset).toBe("Christmas Day and St Stephen's Day open on bank holiday hours, 10:00 to 21:00.")
    })

    it('uses the singular for one', () => {
        const { unset } = summaryOf(comingUp([note({ note_date: '2026-12-25', is_closed: true })], HOURS, TODAY, 4))
        expect(unset).toBe("St Stephen's Day opens on bank holiday hours, 10:00 to 21:00.")
    })

    it('says nothing about holidays once they are all set', () => {
        const notes = ['25', '26'].map(d => note({ id: d, note_date: `2026-12-${d}`, is_closed: true }))
        expect(summaryOf(comingUp(notes, HOURS, TODAY, 4)).unset).toBe('')
    })

    it('says the usual hours when there are no bank holiday hours', () => {
        const hours = { ...HOURS }
        delete hours.bh
        expect(summaryOf(comingUp([], hours, TODAY, 4)).unset)
            .toBe("Christmas Day and St Stephen's Day open on the usual hours, 09:00 to 21:00.")
    })

    it('says nothing about holidays for a restaurant with no hours', () => {
        expect(summaryOf(comingUp([], NO_HOURS, TODAY, 4)).unset).toBe('')
    })
})

// A database that records what it was asked, and answers the way a real write
// would when it works.
function fakeDb(answers = {}) {
    const queries = []
    return {
        queries,
        from: vi.fn(table => {
            const q = makeQuery(answers[table] || { data: [], error: null })
            queries.push({ table, q })
            return q
        }),
    }
}
const calls = (db, table, method) => db.queries
    .filter(x => x.table === table)
    .flatMap(x => x.q[method].mock.calls)

describe('saveRun', () => {
    const run = { from: '2026-12-25', to: '2026-12-26', closed: true, opensAt: '', closesAt: '' }

    it('writes the whole run in one upsert with the same keys on every day', async () => {
        const db = fakeDb()
        const result = await saveRun(db, { restaurantId: 'r1', userId: 'u1', notes: [], run })
        expect(result).toEqual({ error: null, saved: true })

        const upserts = calls(db, 'day_notes', 'upsert')
        expect(upserts).toHaveLength(1)
        const [rows, options] = upserts[0]
        expect(options).toEqual({ onConflict: 'restaurant_id,note_date' })
        expect(rows.map(r => r.note_date)).toEqual(['2026-12-25', '2026-12-26'])
        for (const row of rows) {
            expect(Object.keys(row).sort()).toEqual(
                ['closes_at', 'is_closed', 'note_date', 'opens_at', 'restaurant_id', 'updated_at', 'updated_by'],
            )
            expect(row).toMatchObject({ restaurant_id: 'r1', is_closed: true, opens_at: null, closes_at: null, updated_by: 'u1' })
        }
    })

    it('then sets the sales rows that exist, and inserts none', async () => {
        const db = fakeDb()
        await saveRun(db, { restaurantId: 'r1', userId: 'u1', notes: [], run })
        expect(calls(db, 'sales_records', 'update')).toEqual([[{ is_closed: true }]])
        expect(calls(db, 'sales_records', 'in')).toEqual([['sale_date', ['2026-12-25', '2026-12-26']]])
        expect(calls(db, 'sales_records', 'insert')).toEqual([])
    })

    it('opens the sales rows again for a run of different hours', async () => {
        const db = fakeDb()
        await saveRun(db, {
            restaurantId: 'r1', userId: 'u1', notes: [],
            run: { from: '2026-12-24', closed: false, opensAt: '10:00', closesAt: '15:00' },
        })
        expect(calls(db, 'sales_records', 'update')).toEqual([[{ is_closed: false }]])
        expect(calls(db, 'day_notes', 'upsert')[0][0][0]).toMatchObject({ opens_at: '10:00', closes_at: '15:00', is_closed: false })
    })

    it('stops at a failed write and does not touch sales', async () => {
        const db = fakeDb({ day_notes: { data: null, error: { message: 'no' } } })
        const result = await saveRun(db, { restaurantId: 'r1', userId: 'u1', notes: [], run })
        expect(result).toEqual({ error: { message: 'no' }, saved: false })
        expect(db.queries.some(x => x.table === 'sales_records')).toBe(false)
    })

    it('says the days were saved when only the sales side failed', async () => {
        const db = fakeDb({ sales_records: { data: null, error: { message: 'sales no' } } })
        const result = await saveRun(db, { restaurantId: 'r1', userId: 'u1', notes: [], run })
        expect(result).toEqual({ error: { message: 'sales no' }, saved: true })
    })
})

describe('saveBackToNormal', () => {
    // What the database hands back after the clear: the row as it now is.
    const cleared = extra => ({
        id: 'n1', note_date: '2026-12-25', is_closed: false, opens_at: null, closes_at: null,
        is_bank_holiday: false, note: null, message: null, extras: null, ...extra,
    })

    it('clears the hours, closed and the bank holiday tick, and nothing else', async () => {
        const db = fakeDb({ day_notes: { data: [cleared({ note: 'Staff party' })], error: null } })
        await saveBackToNormal(db, { restaurantId: 'r1', userId: 'u1', note: note({ is_closed: true, note: 'Staff party' }) })
        const [patch] = calls(db, 'day_notes', 'update')[0]
        expect(patch).toMatchObject({ is_closed: false, opens_at: null, closes_at: null, is_bank_holiday: false, updated_by: 'u1' })
        expect(Object.keys(patch).sort())
            .toEqual(['closes_at', 'is_bank_holiday', 'is_closed', 'opens_at', 'updated_at', 'updated_by'])
    })

    it('deletes the row when the cleared row has nothing left on it', async () => {
        const db = fakeDb({ day_notes: { data: [cleared()], error: null } })
        const result = await saveBackToNormal(db, {
            restaurantId: 'r1', userId: 'u1', note: note({ is_closed: true, note_date: '2026-12-25' }),
        })
        expect(result).toEqual({ error: null, saved: true })
        expect(calls(db, 'day_notes', 'delete')).toHaveLength(1)
    })

    // Decided from the row the database hands back, not from the list read
    // when the dialog opened: a delivery added on the roster since must stay.
    it('keeps a row that has something on it now, even if it had nothing when read', async () => {
        const db = fakeDb({ day_notes: { data: [cleared({ extras: [{ name: 'Feedr', time: '12:00' }] })], error: null } })
        await saveBackToNormal(db, { restaurantId: 'r1', userId: 'u1', note: note({ is_closed: true }) })
        expect(calls(db, 'day_notes', 'delete')).toEqual([])
    })

    it('always opens the sales day, closed or not when it was read', async () => {
        const db = fakeDb({ day_notes: { data: [cleared()], error: null } })
        await saveBackToNormal(db, {
            restaurantId: 'r1', userId: 'u1', note: note({ note_date: '2026-12-25', opens_at: '10:00:00', closes_at: '15:00:00' }),
        })
        expect(calls(db, 'sales_records', 'update')).toEqual([[{ is_closed: false }]])
        expect(calls(db, 'sales_records', 'eq')).toContainEqual(['sale_date', '2026-12-25'])
        expect(calls(db, 'sales_records', 'insert')).toEqual([])
    })

    it('stops at a failed clear and touches nothing else', async () => {
        const db = fakeDb({ day_notes: { data: null, error: { message: 'no' } } })
        const result = await saveBackToNormal(db, { restaurantId: 'r1', userId: 'u1', note: note({ is_closed: true }) })
        expect(result).toEqual({ error: { message: 'no' }, saved: false })
        expect(calls(db, 'day_notes', 'delete')).toEqual([])
        expect(db.queries.some(x => x.table === 'sales_records')).toBe(false)
    })
})

describe('reading', () => {
    it('asks for this restaurant from today on', async () => {
        const db = fakeDb({ day_notes: { data: [note()], error: null } })
        const { notes, error } = await loadDayNotes(db, 'r1', TODAY)
        expect(error).toBeNull()
        expect(notes).toHaveLength(1)
        expect(calls(db, 'day_notes', 'gte')).toEqual([['note_date', TODAY]])
        expect(calls(db, 'day_notes', 'eq')).toEqual([['restaurant_id', 'r1']])
    })

    it('counts the shifts on each day', async () => {
        const db = fakeDb({ roster_shifts: { data: [
            { shift_date: '2026-12-25' }, { shift_date: '2026-12-25' }, { shift_date: '2026-12-26' },
        ], error: null } })
        const { counts } = await shiftCounts(db, 'r1', ['2026-12-25', '2026-12-26'])
        expect(counts).toEqual({ '2026-12-25': 2, '2026-12-26': 1 })
    })

    it('does not ask when there are no days', async () => {
        const db = fakeDb()
        expect(await shiftCounts(db, 'r1', [])).toEqual({ counts: {}, error: null })
        expect(db.from).not.toHaveBeenCalled()
    })
})
