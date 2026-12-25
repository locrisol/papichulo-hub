import { describe, it, expect } from 'vitest'
import { sizesByVersion } from '@/lib/versionSizes'

const PRODUCT = { id: 'p1', name: 'Rice', recommends: 'versions' }
const v = (id, extra = {}) => ({
    id, product_id: 'p1', name: id, is_active: true, is_recommended: false, fallback_rank: null, ...extra,
})
const price = (id, version_id) => ({ id, version_id })

describe('sizesByVersion', () => {
    it('puts each price under its own version', () => {
        const { cards, leftover } = sizesByVersion(
            PRODUCT,
            [v('a', { is_recommended: true }), v('b')],
            [price('1', 'a'), price('2', 'b'), price('3', 'a')],
        )
        expect(cards.map(c => [c.version.id, c.prices.map(p => p.id)])).toEqual([['a', ['1', '3']], ['b', ['2']]])
        expect(leftover).toEqual([])
    })

    it('goes in the order of the Recommended list, switched off last', () => {
        const { cards } = sizesByVersion(PRODUCT, [
            v('off', { is_active: false }),
            v('other'),
            v('fall', { fallback_rank: 1 }),
            v('set', { is_recommended: true }),
        ], [])
        expect(cards.map(c => c.version.id)).toEqual(['set', 'fall', 'other', 'off'])
    })

    it('keeps a version nobody has priced here, with no prices', () => {
        const { cards } = sizesByVersion(PRODUCT, [v('a')], [])
        expect(cards).toEqual([{ version: v('a'), prices: [] }])
    })

    it('hands back prices whose version is missing or unknown', () => {
        const { leftover } = sizesByVersion(PRODUCT, [v('a')], [price('1', 'a'), price('2', null), price('3', 'zzz')])
        expect(leftover.map(p => p.id)).toEqual(['2', '3'])
    })

    it('ignores versions of another product', () => {
        const { cards } = sizesByVersion(PRODUCT, [v('a'), v('x', { product_id: 'p2' })], [])
        expect(cards.map(c => c.version.id)).toEqual(['a'])
    })
})
