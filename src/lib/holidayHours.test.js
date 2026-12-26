import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeQuery } from '@/test/helpers'

let asked
let answers
const db = {
    from: vi.fn(table => {
        const q = makeQuery(answers.shift() || { data: null, error: null })
        asked.push({ table, q })
        return q
    }),
}
vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))

const { saveHolidayHours } = await import('./holidayHours')

beforeEach(() => { asked = []; answers = [] })

const who = { restaurantId: 'r1', employeeId: 'e1', userId: 'u1' }

describe('saving holiday hours', () => {
    it('writes one row a week, over whatever that week had', async () => {
        const failed = await saveHolidayHours({
            ...who,
            weeks: [{ weekStart: '2026-12-20', hours: '20' }, { weekStart: '2026-12-27', hours: 7.5 }],
        })
        expect(failed).toBeNull()
        expect(asked).toHaveLength(1)
        expect(asked[0].table).toBe('holiday_hours')
        expect(asked[0].q.upsert).toHaveBeenCalledWith([
            { restaurant_id: 'r1', employee_id: 'e1', week_start: '2026-12-20', hours: 20, created_by: 'u1' },
            { restaurant_id: 'r1', employee_id: 'e1', week_start: '2026-12-27', hours: 7.5, created_by: 'u1' },
        ], { onConflict: 'employee_id,week_start' })
    })

    // 0 is an answer and is kept. An emptied box is not one.
    it('keeps a 0 and takes an emptied week away', async () => {
        await saveHolidayHours({
            ...who,
            weeks: [{ weekStart: '2026-12-20', hours: 0 }, { weekStart: '2026-12-27', hours: '' }],
        })
        expect(asked[0].q.upsert.mock.calls[0][0]).toMatchObject([{ week_start: '2026-12-20', hours: 0 }])
        expect(asked[1].q.delete).toHaveBeenCalled()
        expect(asked[1].q.eq).toHaveBeenCalledWith('employee_id', 'e1')
        expect(asked[1].q.in).toHaveBeenCalledWith('week_start', ['2026-12-27'])
    })

    it('writes nothing for no weeks', async () => {
        expect(await saveHolidayHours({ ...who, weeks: [] })).toBeNull()
        expect(asked).toHaveLength(0)
    })

    it('gives back what went wrong, and stops there', async () => {
        const error = { message: 'no' }
        answers = [{ data: null, error }]
        const failed = await saveHolidayHours({
            ...who,
            weeks: [{ weekStart: '2026-12-20', hours: 4 }, { weekStart: '2026-12-27', hours: '' }],
        })
        expect(failed).toBe(error)
        expect(asked).toHaveLength(1)
    })
})
