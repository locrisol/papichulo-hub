// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { drawWeek } from '@/lib/rosterImage'
import { weekTable } from '@/lib/rosterShare'

// Proof that it draws at all.
//
// It shipped broken once: a helper was called while the sheet was still being
// measured, before that helper existed, so the whole thing threw before a
// single pixel was drawn and the button said only "Could not make the
// picture." Nothing here checks what it looks like, which a test cannot do
// honestly. It checks that it runs, and that everything the week can hold has
// been through it at least once.
//
// jsdom has no canvas, so the context is a stand in that records nothing and
// measures every string as if each letter were seven across. That is enough to
// exercise the wrapping and the layout, which is where the arithmetic is.

function fakeCanvas() {
    const calls = { fillText: [], fillRect: 0, fills: [], inks: [], shapes: [] }
    // The colour and font in force, so a test can ask what colour a piece of
    // text or a shape was drawn in.
    const state = { fillStyle: '', font: '' }

    // Only the three that say anything are real. Everything else a canvas can
    // be asked to do is answered with a no op, through a proxy rather than a
    // list, so the next rounded corner or gradient added to the drawing does
    // not break this test instead of the thing it is testing.
    const real = {
        fillRect: () => { calls.fillRect += 1 },
        fillText: (text) => {
            calls.fillText.push(String(text))
            calls.inks.push({ text: String(text), fill: state.fillStyle, font: state.font })
        },
        fill: () => { calls.shapes.push(state.fillStyle) },
        measureText: t => ({ width: String(t).length * 7 }),
    }
    const c = new Proxy(real, {
        get: (target, key) => (key in target ? target[key] : key in state ? state[key] : () => {}),
        set: (_, key, value) => {
            if (key === 'fillStyle') calls.fills.push(String(value))
            if (key in state) state[key] = String(value)
            return true
        },
    })

    return { canvas: { width: 0, height: 0, getContext: () => c }, calls }
}

const DATES = [
    '2026-09-20', '2026-09-21', '2026-09-22', '2026-09-23',
    '2026-09-24', '2026-09-25', '2026-09-26',
]

const table = weekTable({
    dates: DATES,
    employees: [{ id: 'e1', full_name: 'Majo', hourly_rate: 12 }],
    shifts: [
        { id: 'a', employee_id: 'e1', shift_date: DATES[5], starts_at: '09:00', ends_at: '13:00', break_minutes: 0 },
        { id: 'b', employee_id: 'e1', shift_date: DATES[5], starts_at: '17:30', ends_at: '21:00', break_minutes: 0 },
    ],
    dayNotes: [{ note_date: DATES[2], extras: [{ name: 'Feedr', time: '12:10' }] }],
    events: [{ id: 'v1', name: 'Westlife 25, The Anniversary World Tour', event_date: DATES[0], event_time: '18:00' }],
    diary: [
        {
            id: 'p1', kind: 'promotion', scope: 'all_sites', status: 'confirmed',
            title: '20% Discount Mega Mucho Box', labels: ['Students'],
            starts_on: DATES[2], ends_on: DATES[6], starts_at: null,
        },
        {
            id: 'c1', kind: 'catering', scope: 'all_sites', status: 'confirmed',
            title: 'MUFG Investor Services', labels: [],
            starts_on: DATES[2], ends_on: null, starts_at: '13:00',
        },
    ],
    openingHours: { 0: { open: '10:00', close: '21:00' }, 2: { open: '09:00', close: '21:00' }, 5: { open: '09:00', close: '21:00' } },
    restaurantName: 'Point Campus',
    standingNote: 'Closing shifts do not have a set end time.',
    today: DATES[0],
})

describe('drawing a week', () => {
    it('draws one without throwing', () => {
        const { canvas } = fakeCanvas()
        expect(() => drawWeek(canvas, table)).not.toThrow()
        expect(canvas.width).toBeGreaterThan(0)
        expect(canvas.height).toBeGreaterThan(0)
    })

    it('names every row, so no band is a strip of colour nobody labelled', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, table)
        for (const label of ['OPENING HOURS', 'ONGOING', 'ALSO ON']) {
            expect(calls.fillText, label).toContain(label)
        }
    })

    // The sheet has to say what the screen says, or a manager reading the grid
    // and somebody reading the picture are reading two different Thursdays.
    it('names a place that has a band of its own', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, {
            ...table,
            headlines: [{
                name: '3Arena',
                kind: 'arena',
                perDay: DATES.map((_, i) => (
                    i === 0 ? [{ name: 'Westlife', time: '18:00', kind: 'arena', checked: true }] : []
                )),
            }],
            headlineHeights: undefined,
        })
        expect(calls.fillText).toContain('3ARENA')
        expect(calls.fillText.join(' ')).toContain('Westlife')
    })

    it('writes the band out rather than cutting it short', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, table)
        const written = calls.fillText.join(' ')
        expect(written).toContain('20% Discount Mega Mucho Box')
        expect(written).toContain('[Students]')
    })

    // The fault he found on a real sheet, and the reason the day carries its
    // breaks rather than each shift carrying its own.
    it('says No break once for a split day that earns none', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, table)
        expect(calls.fillText.filter(t => t === 'No break')).toHaveLength(1)
    })

    it('draws a week with nothing in it at all', () => {
        const bare = weekTable({
            dates: DATES, employees: [], shifts: [], openingHours: {}, today: DATES[0],
        })
        const { canvas } = fakeCanvas()
        expect(() => drawWeek(canvas, bare)).not.toThrow()
    })
})

// Different hours on the picture. The violet is the owner's approved mark and
// the usual hours are never printed, only the day's own.
describe('different hours on the picture', () => {
    const week = notes => weekTable({
        dates: DATES,
        employees: [{ id: 'e1', full_name: 'Majo', hourly_rate: 12 }],
        shifts: [{ id: 'a', employee_id: 'e1', shift_date: DATES[4], starts_at: '12:00', ends_at: '17:00', break_minutes: 0 }],
        dayNotes: notes,
        openingHours: { 4: { open: '12:00', close: '21:00' } },
        today: DATES[0],
    })
    const early = week([{ note_date: DATES[4], opens_at: '12:00', closes_at: '17:00' }])

    it('prints only the changed day own hours, never the usual ones', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, early)
        expect(calls.fillText).toContain('12:00 to 17:00')
        expect(calls.fillText.join(' ')).not.toContain('21:00')
        expect(calls.fillText.join(' ').toLowerCase()).not.toContain('usual')
    })

    it('draws the violet on a changed day and the closing shift in it', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, early)
        expect(calls.fills).toContain('#EDE9FE')
        // The shift's finish sits on the early close, so it is in violet ink;
        // its start did not change, so it is not.
        const ink = text => calls.inks.filter(i => i.text === text).map(i => i.fill)
        expect(ink('17:00')).toContain('#4c1d95')
        expect(ink('12:00')).not.toContain('#4c1d95')
    })

    // Both ends violet in a column too narrow for them: the letters shrink and
    // both diamonds stay, since in grey the diamond is what tells violet from
    // yellow.
    it('keeps both diamonds when both ends are violet and the column is tight', () => {
        const both = weekTable({
            dates: DATES,
            employees: [{ id: 'e1', full_name: 'Majo', hourly_rate: 12 }],
            shifts: [{ id: 'a', employee_id: 'e1', shift_date: DATES[4], starts_at: '09:00', ends_at: '22:00', break_minutes: 0 }],
            dayNotes: [{ note_date: DATES[4], opens_at: '12:00', closes_at: '17:00' }],
            openingHours: { 4: { open: '09:00', close: '21:00' } },
            today: DATES[0],
        })
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, both)
        // The key's diamond, the hours cell's, and one at each end of the shift.
        expect(calls.shapes.filter(f => f === '#7C3AED')).toHaveLength(4)
        const closing = calls.inks.find(i => i.text === 'Closing')
        expect(closing.fill).toBe('#4c1d95')
        expect(closing.font).not.toMatch(/\b13px/)
    })

    it('draws no violet at all in a normal week', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, week([]))
        expect(calls.fills).not.toContain('#EDE9FE')
    })

    it('says in the key what the violet means', () => {
        const { canvas, calls } = fakeCanvas()
        drawWeek(canvas, week([]))
        expect(calls.fillText).toContain('opening or closing shift')
        expect(calls.fillText).toContain('different hours this day, check the time')
    })
})
