import { describe, it, expect } from 'vitest'
import { otherUses, sameQuantity, amountSpread, dishMove } from '@/lib/sameAmount'

const CATEGORIES = [
  { id: 'cat-b', name: 'Burritos', sort_order: 0, is_active: true },
  { id: 'cat-s', name: 'Sides', sort_order: 1, is_active: true },
  { id: 'cat-x', name: 'Old Specials', sort_order: 2, is_active: false },
]
const DISHES = [
  { id: 'd-this', name: 'Beef Burrito', category_id: 'cat-b', sort_order: 0, is_active: true, selling_price: 10, vat_rate: 0 },
  { id: 'd-chicken', name: 'Chicken Burrito', category_id: 'cat-b', sort_order: 1, is_active: true, selling_price: 10, vat_rate: 0 },
  { id: 'd-bean', name: 'Bean Burrito', category_id: 'cat-b', sort_order: 1, is_active: true, selling_price: 10, vat_rate: 0 },
  { id: 'd-nachos', name: 'Nachos', category_id: 'cat-s', sort_order: 0, is_active: true, selling_price: 8, vat_rate: 0 },
  { id: 'd-soup', name: 'Soup', category_id: 'cat-x', sort_order: 0, is_active: true, selling_price: 6, vat_rate: 0 },
  // d-gone is switched off, so the page never reads it.
]
const PRODUCTS = [
  { id: 'beans', name: 'Black Beans', unit: 'KG', is_mix: false, is_active: true },
  { id: 'rice', name: 'Rice', unit: 'KG', is_mix: false, is_active: true },
  { id: 'refried', name: 'Refried Beans', unit: 'KG', is_mix: true, is_active: true, batch_yield: 1 },
]
const COMPONENTS = [
  { id: 'k-this', menu_item_id: 'd-this', product_id: 'beans', quantity: '0.0600', no_quantity: false },
  { id: 'k-nachos', menu_item_id: 'd-nachos', product_id: 'beans', quantity: '0.0900', no_quantity: false },
  { id: 'k-chicken', menu_item_id: 'd-chicken', product_id: 'beans', quantity: '0.0750', no_quantity: false },
  { id: 'k-bean', menu_item_id: 'd-bean', product_id: 'beans', quantity: '0.0500', no_quantity: false },
  { id: 'k-bean-opt', menu_item_id: 'd-bean', product_id: 'beans', quantity: '0.0400', no_quantity: false, choice_group: 'Side' },
  { id: 'k-soup', menu_item_id: 'd-soup', product_id: 'beans', quantity: '0.0300', no_quantity: false },
  { id: 'k-gone', menu_item_id: 'd-gone', product_id: 'beans', quantity: '0.0300', no_quantity: false },
  { id: 'k-rice', menu_item_id: 'd-chicken', product_id: 'rice', quantity: '0.2000', no_quantity: false },
]
const RECIPES = [
  { id: 'r1', mix_product_id: 'refried', ingredient_product_id: 'beans', quantity: 1 },
  { id: 'r2', mix_product_id: 'refried', ingredient_product_id: 'rice', quantity: 1 },
]

const ask = (extra = {}) => otherUses({
  productId: 'beans', dishId: 'd-this', menuItems: DISHES, categories: CATEGORIES,
  components: COMPONENTS, products: PRODUCTS, recipeLines: RECIPES, ...extra,
})

describe('sameQuantity', () => {
  it('is the same at four places, as the column is', () => {
    expect(sameQuantity('0.0750', 0.075)).toBe(true)
    expect(sameQuantity(0.07500001, 0.075)).toBe(true)
    expect(sameQuantity(0.075, 0.0751)).toBe(false)
  })
})

describe('amountSpread', () => {
  it('names the smallest and the largest', () => {
    expect(amountSpread([0.09, 0.05, 0.075], 'KG')).toBe('50 g to 90 g')
  })

  it('says one amount once when they all agree', () => {
    expect(amountSpread(['0.0600', 0.06], 'KG')).toBe('60 g')
  })

  it('is empty with nothing to span', () => {
    expect(amountSpread([], 'KG')).toBe('')
  })
})

describe('otherUses', () => {
  it('leaves this dish out', () => {
    expect(ask().rows.map(r => r.id)).not.toContain('k-this')
  })

  it('goes by menu category, then dish, an ingredient before its options', () => {
    // Bean Burrito and Chicken Burrito share an order number, so by name.
    expect(ask().rows.map(r => r.id)).toEqual(['k-bean', 'k-bean-opt', 'k-chicken', 'k-nachos'])
  })

  it('carries the amount, the category and the choice an option is in', () => {
    const option = ask().rows.find(r => r.id === 'k-bean-opt')
    expect(option).toMatchObject({
      dishName: 'Bean Burrito', categoryName: 'Burritos', quantity: 0.04, choiceGroup: 'Side',
    })
    expect(ask().rows.find(r => r.id === 'k-bean').choiceGroup).toBeNull()
  })

  it('counts a dish off the menu, in a category switched off or switched off itself', () => {
    const uses = ask()
    expect(uses.offMenu).toBe(2)
    expect(uses.rows.map(r => r.dishId)).not.toContain('d-soup')
    expect(uses.rows.map(r => r.dishId)).not.toContain('d-gone')
  })

  it('counts dishes and not rows', () => {
    const twice = [...COMPONENTS, { id: 'k-soup2', menu_item_id: 'd-soup', product_id: 'beans', quantity: 0.1, choice_group: 'X' }]
    expect(ask({ components: twice }).offMenu).toBe(2)
  })

  it('names a dish that uses it without a measure and never offers its row', () => {
    const uses = ask({
      components: [...COMPONENTS, { id: 'k-un', menu_item_id: 'd-nachos', product_id: 'beans', quantity: null, no_quantity: true }],
    })
    // Nachos is measured on another row here, so it is only named when it has none.
    expect(uses.notMeasured).toEqual([])

    const only = ask({
      components: COMPONENTS.filter(c => c.id !== 'k-nachos')
        .concat({ id: 'k-un', menu_item_id: 'd-nachos', product_id: 'beans', quantity: null, no_quantity: true }),
    })
    expect(only.notMeasured).toEqual(['Nachos'])
    expect(only.rows.map(r => r.id)).not.toContain('k-un')
  })

  it('names the recipes that use it, and does not offer their lines', () => {
    expect(ask().recipes).toEqual(['Refried Beans'])
  })

  it('is empty for a product used nowhere else', () => {
    const uses = ask({ productId: 'rice', dishId: 'd-chicken' })
    expect(uses).toEqual({ rows: [], notMeasured: [], offMenu: 0, recipes: ['Refried Beans'] })
  })

  it('leaves out this dish whichever role the product has on it', () => {
    const two = [...COMPONENTS, { id: 'k-this-opt', menu_item_id: 'd-this', product_id: 'beans', quantity: 0.02, choice_group: 'Side' }]
    expect(ask({ components: two }).rows.map(r => r.id)).not.toContain('k-this-opt')
  })
})

describe('dishMove', () => {
  // Beans at €10 a KG: 60 g costs 0.60, 75 g costs 0.75.
  const PRICES = [{ product_id: 'beans', price_per_unit: 10 }, { product_id: 'rice', price_per_unit: 2 }]
  const move = (changes, components, extra = {}) => dishMove({
    dish: DISHES[1], components, changes, products: PRODUCTS, recipeLines: RECIPES, prices: PRICES, ...extra,
  })

  it('works out an ingredient before and after, with the margin', () => {
    const lines = [{ id: 'a', product_id: 'beans', quantity: 0.06 }]
    const { before, after } = move({ a: 0.075 }, lines)
    expect(before.cost).toBeCloseTo(0.6)
    expect(after.cost).toBeCloseTo(0.75)
    expect(before.margin).toBeCloseTo(9.4)
    expect(after.marginPct).toBeCloseTo(92.5)
  })

  it('moves the cost when an option becomes the dearest of its choice', () => {
    const lines = [
      { id: 'a', product_id: 'beans', quantity: 0.02, choice_group: 'Side' },
      { id: 'b', product_id: 'rice', quantity: 0.2, choice_group: 'Side' }, // 0.40, the dearest
    ]
    const { before, after } = move({ a: 0.06 }, lines) // beans now 0.60
    expect(before.cost).toBeCloseTo(0.4)
    expect(after.cost).toBeCloseTo(0.6)
  })

  it('moves nothing when an option stays below the dearest', () => {
    const lines = [
      { id: 'a', product_id: 'beans', quantity: 0.01, choice_group: 'Side' },
      { id: 'b', product_id: 'rice', quantity: 0.2, choice_group: 'Side' },
    ]
    const { before, after } = move({ a: 0.03 }, lines)
    expect(before.cost).toBeCloseTo(0.4)
    expect(after.cost).toBeCloseTo(0.4)
  })

  it('gives no cost and no margin when something cannot be priced', () => {
    const lines = [{ id: 'a', product_id: 'beans', quantity: 0.06 }]
    const { before, after } = move({ a: 0.075 }, lines, { prices: [] })
    expect(before).toEqual({ cost: null, margin: null, marginPct: null })
    expect(after.cost).toBeNull()
    expect(after.marginPct).toBeNull()
  })

  it('costs a row that was not measured at its new amount', () => {
    const lines = [{ id: 'a', product_id: 'beans', quantity: null, no_quantity: true }]
    const { before, after } = move({ a: 0.05 }, lines)
    expect(before.cost).toBe(0)
    expect(after.cost).toBeCloseTo(0.5)
  })

  it('does not change what it was given', () => {
    const lines = [{ id: 'a', product_id: 'beans', quantity: 0.06 }]
    move({ a: 0.075 }, lines)
    expect(lines[0].quantity).toBe(0.06)
  })
})
