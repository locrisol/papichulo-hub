import { describe, it, expect } from 'vitest'
import { FIXED_SUPPLIERS, OTHER_SUPPLIER_COLOURS, OTHER_SUPPLIER_GREY, fixedColours } from '@/lib/supplierColours'

describe('the supplier colours', () => {
    it('are the seven he picked, all different', () => {
        expect(FIXED_SUPPLIERS.map(f => f.colour)).toEqual(['#2060AF', '#D1312B', '#2E7C34', '#D97800'])
        expect(OTHER_SUPPLIER_COLOURS).toEqual(['#7B3D7E', '#008C8F'])
        expect(OTHER_SUPPLIER_GREY).toBe('#6A6B6B')
        const all = [...FIXED_SUPPLIERS.map(f => f.colour), ...OTHER_SUPPLIER_COLOURS, OTHER_SUPPLIER_GREY]
        expect(new Set(all).size).toBe(7)
    })

    it('finds the fixed colour by name, and gives none to anyone else', () => {
        const got = fixedColours([
            { key: 'a', name: 'Sysco Ireland' }, { key: 'b', name: 'Deli Meats Ireland' },
            { key: 'c', name: 'Henderson Foodservice' }, { key: 'd', name: 'Conaty' },
            { key: 'e', name: 'Another Supplier' }, { key: 'f', name: undefined },
        ])
        expect(Object.fromEntries(got)).toEqual({ a: '#2060AF', b: '#D1312B', c: '#2E7C34', d: '#D97800' })
    })

    it('gives a colour to the first of two that match, and passes the next one on', () => {
        const got = fixedColours([
            { key: 'a', name: 'Sysco Henderson Ltd' }, { key: 'b', name: 'Sysco Ireland' },
            { key: 'c', name: 'Henderson Foodservice' },
        ])
        expect(got.get('a')).toBe('#2060AF')
        expect(got.has('b')).toBe(false)
        expect(got.get('c')).toBe('#2E7C34')
    })
})
