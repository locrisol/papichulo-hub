// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { weekPdf } from '@/lib/rosterPdf'
import { weekTable } from '@/lib/rosterShare'

// Proof that it builds at all.
//
// The picture shipped broken once, from a helper called before it existed, and
// this file has the same shape of risk: a long function that draws in order
// and would throw on the first thing out of place. Nothing here checks what the
// page looks like, which a test cannot do honestly. It checks that a week with
// everything in it goes all the way through and comes out as a PDF.
//
// jsPDF runs in jsdom, so this is the real library and the real drawing, not a
// stand in. Saving is the only part stubbed out, since a test has no business
// putting a file anywhere.

const DATES = [
    '2026-09-20', '2026-09-21', '2026-09-22', '2026-09-23',
    '2026-09-24', '2026-09-25', '2026-09-26',
]

const full = weekTable({
    dates: DATES,
    employees: [
        { id: 'e1', full_name: 'Majo', hourly_rate: 12 },
        { id: 'e2', full_name: 'Georgiana', hourly_rate: 12 },
    ],
    shifts: [
        // A split day, which is the one that printed No break twice.
        { id: 'a', employee_id: 'e1', shift_date: DATES[5], starts_at: '09:00', ends_at: '13:00', break_minutes: 0 },
        { id: 'b', employee_id: 'e1', shift_date: DATES[5], starts_at: '17:30', ends_at: '21:00', break_minutes: 0 },
        { id: 'c', employee_id: 'e2', shift_date: DATES[2], starts_at: '09:30', ends_at: '15:00', break_minutes: 15 },
    ],
    dayNotes: [
        { note_date: DATES[2], extras: [{ name: 'Feedr', time: '12:10' }], note: 'Deep Cleaning Day' },
        { note_date: DATES[3], message: 'Stock take after close.' },
    ],
    events: [{ id: 'v1', name: 'Westlife 25, The Anniversary World Tour', event_date: DATES[0], event_time: '18:00' }],
    diary: [
        {
            id: 'p1', kind: 'promotion', scope: 'all_sites', status: 'confirmed',
            title: '20% Discount Mega Mucho Box', labels: ['Students'],
            starts_on: DATES[2], ends_on: DATES[6], starts_at: null,
        },
        {
            id: 'p2', kind: 'promotion', scope: 'all_sites', status: 'confirmed',
            title: '50% Discount Hungry Man', labels: ['Students'],
            starts_on: '2026-09-14', ends_on: DATES[1], starts_at: null,
        },
        {
            id: 'c1', kind: 'catering', scope: 'all_sites', status: 'confirmed',
            title: 'MUFG Investor Services', labels: [],
            starts_on: DATES[2], ends_on: null, starts_at: '13:00',
        },
    ],
    openingHours: {
        0: { open: '10:00', close: '21:00' },
        2: { open: '09:00', close: '21:00' },
        5: { open: '09:00', close: '21:00' },
    },
    restaurantName: 'Point Campus',
    standingNote: 'Closing shifts do not have a set end time.',
    today: DATES[0],
})

describe('building the PDF', () => {
    it('gets a whole week all the way through', async () => {
        const doc = await weekPdf(full, 'Point Campus', DATES[0], { save: false })
        expect(doc).toBeTruthy()
    })

    // A band that began before this week and one that runs past the end of it
    // are the two the arrows exist for, and both are in the week above.
    it('copes with a band clamped at either edge of the week', async () => {
        await expect(weekPdf(full, 'Point Campus', DATES[0], { save: false })).resolves.toBeTruthy()
    })

    it('builds a week with nothing in it at all', async () => {
        const bare = weekTable({
            dates: DATES, employees: [], shifts: [], openingHours: {}, today: DATES[0],
        })
        await expect(weekPdf(bare, 'Point Campus', DATES[0], { save: false })).resolves.toBeTruthy()
    })
})

// His, 10 October: the PDF in DM Sans, the same as the picture.
describe('the font', () => {
    it('is DM Sans when the files can be had', async () => {
        const { readFileSync } = await import('node:fs')
        const fetchFile = async url => ({
            ok: true,
            arrayBuffer: async () => {
                const b = readFileSync(`public${url}`)
                return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
            },
        })
        const doc = await weekPdf(full, 'Point Campus', DATES[0], { save: false, fetchFile })
        expect(Object.keys(doc.getFontList())).toContain('DMSans')
        expect(doc.output()).toContain('/FontFile2')
    })

    // A sheet in the wrong font is better than no sheet on a phone with no signal.
    // A fresh copy, since the files fetched above are kept once they arrive.
    it('falls back to Helvetica and still makes the PDF when they cannot', async () => {
        vi.resetModules()
        const { weekPdf: fresh } = await import('@/lib/rosterPdf')
        const fetchFile = async () => ({ ok: false, status: 404 })
        const doc = await fresh(full, 'Point Campus', DATES[0], { save: false, fetchFile })
        expect(doc.output()).not.toContain('/FontFile2')
    })
})

// Different hours on the PDF. jsPDF writes plain text and colours into the
// page, so the output can be read for them. The colour is the wash #EDE9FE as
// the three fractions jsPDF writes for it, to two places.
describe('different hours on the PDF', () => {
    // Helvetica, so the words sit in the page as plain text and can be read.
    const noFont = async () => ({ ok: false, status: 404 })
    // A fresh copy, since the fonts fetched in the tests above are kept.
    const freshPdf = async () => { vi.resetModules(); return import('@/lib/rosterPdf') }
    const VIOLET_FILL = '0.93 0.91 1. rg'
    // The violet lettering, #4c1d95. Once for the hours cell and once for the
    // shift's finish, which sits on the early close.
    const VIOLET_INK = '0.298 0.114 0.584 rg'
    const count = (out, bit) => out.split(bit).length - 1
    const week = notes => weekTable({
        dates: DATES,
        employees: [{ id: 'e1', full_name: 'Majo', hourly_rate: 12 }],
        shifts: [{ id: 'a', employee_id: 'e1', shift_date: DATES[4], starts_at: '12:00', ends_at: '17:00', break_minutes: 0 }],
        dayNotes: notes,
        openingHours: { 4: { open: '12:00', close: '21:00' } },
        today: DATES[0],
    })

    it('prints only the changed day own hours and draws the violet', async () => {
        const { weekPdf: fresh } = await freshPdf()
        const doc = await fresh(
            week([{ note_date: DATES[4], opens_at: '12:00', closes_at: '17:00' }]),
            'Point Campus', DATES[0], { save: false, fetchFile: noFont },
        )
        const out = doc.output()
        expect(out).toContain('(12:00 to 17:00)')
        expect(out).not.toContain('21:00')
        expect(out.toLowerCase()).not.toContain('usual')
        expect(out).toContain(VIOLET_FILL)
        expect(count(out, VIOLET_INK)).toBeGreaterThanOrEqual(2)
    })

    it('draws no violet in a normal week, and still has the key', async () => {
        const { weekPdf: fresh } = await freshPdf()
        const doc = await fresh(week([]), 'Point Campus', DATES[0], { save: false, fetchFile: noFont })
        const out = doc.output()
        expect(out).not.toContain(VIOLET_FILL)
        expect(count(out, VIOLET_INK)).toBe(0)
        expect(out).toContain('(different hours this day, check the time)')
    })
})
