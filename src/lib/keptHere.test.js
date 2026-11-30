import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeQuery } from '@/test/helpers'

// Where a restaurant keeps a product. Invented products.

let queries
const db = {
    from: vi.fn(table => {
        const q = makeQuery({ data: null, error: null })
        queries.push({ table, q })
        return q
    }),
}
vi.mock('@/lib/supabase', async () => ({
    ...(await vi.importActual('@/lib/supabase')),
    supabase: new Proxy({}, { get: (_, k) => db[k] }),
}))

const { ownPlace, keptAt, saveKeptHere } = await import('./keptHere')

const TACOS = { id: 'p1', section: 'Freezer' }

beforeEach(() => { queries = [] })

describe('where a product is kept', () => {
    it("is the product's own section until the restaurant says otherwise", () => {
        expect(ownPlace(TACOS)).toBe('Freezer')
        expect(keptAt(TACOS, null)).toBe('Freezer')
    })

    it("is the restaurant's own when it has said", () => {
        expect(keptAt(TACOS, { section: 'Dry' })).toBe('Dry')
    })

    // One place (his, 29 November 2026): a row from before then that still
    // carries other places says only its own.
    it('is one place, whatever else an old row carries', () => {
        expect(keptAt(TACOS, { section: 'Dry', also_in: ['Cold Room'] })).toBe('Dry')
    })
})

describe('saving where a restaurant keeps it', () => {
    // Made new rather than changed: until 017, an older row could still carry
    // the new place among its others, and changing only its place was refused.
    it("makes the restaurant's row again, with only its place, when it is not the product's own", async () => {
        const { error } = await saveKeptHere({ restaurantId: 'r1', product: TACOS, kept: 'Cold Room' })
        expect(error).toBeNull()
        const [gone, made] = queries
        expect(gone.table).toBe('restaurant_kept_in')
        expect(gone.q.delete).toHaveBeenCalled()
        expect(gone.q.eq).toHaveBeenCalledWith('restaurant_id', 'r1')
        expect(gone.q.eq).toHaveBeenCalledWith('product_id', 'p1')
        expect(made.table).toBe('restaurant_kept_in')
        expect(made.q.insert).toHaveBeenCalledWith({ restaurant_id: 'r1', product_id: 'p1', section: 'Cold Room' })
    })

    it('makes nothing when the old row could not be taken away', async () => {
        db.from.mockImplementationOnce(table => {
            const q = makeQuery({ data: null, error: { message: 'Failed to fetch' } })
            queries.push({ table, q })
            return q
        })
        const { error } = await saveKeptHere({ restaurantId: 'r1', product: TACOS, kept: 'Cold Room' })
        expect(error).toEqual({ message: 'Failed to fetch' })
        expect(queries).toHaveLength(1)
    })

    // So the product goes back to following its own section.
    it("takes the row away when it is the product's own again", async () => {
        await saveKeptHere({ restaurantId: 'r1', product: TACOS, kept: 'Freezer' })
        expect(queries).toHaveLength(1)
        const [{ q }] = queries
        expect(q.delete).toHaveBeenCalled()
        expect(q.eq).toHaveBeenCalledWith('restaurant_id', 'r1')
        expect(q.eq).toHaveBeenCalledWith('product_id', 'p1')
        expect(q.insert).not.toHaveBeenCalled()
    })
})
