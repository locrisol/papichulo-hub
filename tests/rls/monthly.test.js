import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { signInAs, credentialsPresent, countVisible } from './helpers'

// The monthly report: a row in weekly_reports with weeks 4, a calendar month
// from its week_start, always the 1st (migration 018, his of 1 December 2026;
// four weeks before that, 016). A manager starts it from the Reports list;
// the database never makes one.
//
// These make real rows, so they only run against a local database. They use
// 1 September 2030, a Sunday and a 1st, so a week and a month share the date.

const local = /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.VITE_SUPABASE_URL || '')
const maybe = credentialsPresent() && local ? describe : describe.skip

const addDays = (iso, n) => {
    const d = new Date(`${iso}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
}
const FIRST = '2030-09-01'
const WEEKS = [0, 7, 14, 21].map(n => addDays(FIRST, n))

maybe('the monthly report', () => {
    let manager, owner, employee, restaurantId
    const ids = []

    async function report(row) {
        const { data, error } = await manager.from('weekly_reports')
            .insert({ restaurant_id: restaurantId, ...row }).select('id').single()
        if (data) ids.push(data.id)
        return { data, error }
    }

    beforeAll(async () => {
        manager = await signInAs('manager')
        owner = await signInAs('owner')
        employee = await signInAs('employee')
        const { data: { user } } = await manager.auth.getUser()
        const { data: me } = await manager.from('users').select('restaurant_id').eq('id', user.id).single()
        restaurantId = me.restaurant_id
    })

    afterAll(async () => {
        if (manager && ids.length) await manager.from('weekly_reports').delete().in('id', ids)
    })

    it('keeps a week and a month on the same date, a month only on its 1st, and refuses anything else', async () => {
        expect((await report({ week_start: FIRST, weeks: 1 })).error).toBeNull()
        expect((await report({ week_start: FIRST, weeks: 4 })).error).toBeNull()
        expect((await report({ week_start: FIRST, weeks: 4 })).error?.code).toBe('23505')
        expect((await report({ week_start: addDays(FIRST, 1), weeks: 4 })).error?.code).toBe('23514')
        expect((await report({ week_start: WEEKS[1], weeks: 4 })).error?.code).toBe('23514')
        expect((await report({ week_start: '2030-12-01', weeks: 2 })).error?.code).toBe('23514')
    })

    // His, 1 December 2026: started from the list, never by the database.
    it('makes nothing when weekly reports are sent', async () => {
        for (const w of WEEKS.slice(1)) {
            const { error } = await report({ week_start: w, weeks: 1, status: 'published' })
            expect(error).toBeNull()
        }
        const { error } = await manager.from('weekly_reports').update({ status: 'published' })
            .eq('restaurant_id', restaurantId).eq('week_start', FIRST).eq('weeks', 1)
        expect(error).toBeNull()
        const { data } = await manager.from('weekly_reports').select('id')
            .eq('restaurant_id', restaurantId).eq('weeks', 4).gte('week_start', FIRST)
        // Only the one this test made by hand above.
        expect(data).toHaveLength(1)
    })

    it('has no function left that made one', async () => {
        const { error } = await manager.rpc('make_four_week_reports', { only_restaurant: null, since: '2026-10-04' })
        expect(error).not.toBeNull()
        expect(error.code).not.toBe('42501')
    })

    it('is read by an owner, who cannot write one', async () => {
        const { data } = await owner.from('weekly_reports').select('id').eq('week_start', FIRST).eq('weeks', 4)
        expect(data).toHaveLength(1)
        const { error } = await owner.from('weekly_reports')
            .insert({ restaurant_id: restaurantId, week_start: '2030-12-01', weeks: 4 })
        expect(error).not.toBeNull()
    })

    it('is nothing to somebody on the staff', async () => {
        const { count } = await countVisible(employee, 'weekly_reports')
        expect(count).toBe(0)
    })

    it('tells the badge how many weeks each report covers', async () => {
        const { data, error } = await manager.rpc('my_badges', { restaurant: restaurantId })
        expect(error).toBeNull()
        const ours = (data?.reports || []).filter(r => r.week_start === FIRST)
        expect(ours.map(r => r.weeks).sort()).toEqual([1, 4])
    })
})
