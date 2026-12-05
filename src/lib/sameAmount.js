// Putting one amount of a product on other dishes at once.
//
// Black Beans is on nineteen dishes at four different amounts, and making them
// all the same used to mean opening every dish and editing one row at a time.
// This is the working behind the Other dishes bar in a component's Edit dialog:
// which rows can be offered, whether two amounts are the same, and what a
// change does to a dish's cost and margin. The screen does the asking and the
// writing; nothing here touches the database.

import { menuItemCost, menuMargin } from '@/lib/mixCost'
import { fmtAmount, round4 } from '@/lib/format'

// The amounts are numeric(10,4) in the database, so two amounts are the same
// when they are the same at four places. 0.075 typed in grams comes back as
// 0.0750, and a plain === on the two would call them different.
export function sameQuantity(a, b) {
  return round4(a) === round4(b)
}

// "50 g to 90 g", or just "60 g" when they all agree. Empty when there is
// nothing to span, so a caller can leave the words out.
export function amountSpread(quantities, unit) {
  const list = (quantities || []).map(Number).filter(n => Number.isFinite(n))
  if (list.length === 0) return ''
  const low = Math.min(...list)
  const high = Math.max(...list)
  return sameQuantity(low, high)
    ? fmtAmount(low, unit)
    : `${fmtAmount(low, unit)} to ${fmtAmount(high, unit)}`
}

// A dish is on the menu when it is switched on and so is its category. A dish
// the page never read, because it is switched off, counts as off the menu too:
// the page reads the active ones and every component, so a component whose
// dish is not in the list belongs to one that is off.
function onTheMenu(dish, categories) {
  if (!dish || dish.is_active === false) return false
  const category = (categories || []).find(c => c.id === dish.category_id)
  return Boolean(category) && category.is_active !== false
}

const byOrder = (a, b) => ((a.sort_order ?? 0) - (b.sort_order ?? 0)) || String(a.name).localeCompare(String(b.name))

// Everywhere else a product is used, for the dish being edited.
//
//   rows        the rows that can be offered: another dish on the menu, with a
//               measured amount of this product. Menu items order, category
//               then dish, a dish's ingredient before its options. Each is
//               { id, dishId, dishName, categoryId, categoryName, quantity,
//                 choiceGroup }.
//   notMeasured the names of dishes on the menu that use it without a measure.
//               A deliberate "used, not measured" is never turned into a cost.
//   offMenu     how many dishes off the menu use it. They keep their amounts.
//   recipes     the names of the recipes (MIX products) that use it. A recipe is
//               made by the batch, so its line is not a portion and is only
//               named.
//
// The rows of this dish are never in it, whichever role the product has here,
// so the count shown is the count written.
export function otherUses({
  productId, dishId, menuItems = [], categories = [], components = [], products = [], recipeLines = [],
}) {
  const found = []
  const notMeasured = new Map()
  const offMenu = new Set()

  for (const c of components || []) {
    if (c.product_id !== productId || c.menu_item_id === dishId) continue
    const dish = (menuItems || []).find(d => d.id === c.menu_item_id)

    if (!onTheMenu(dish, categories)) { offMenu.add(c.menu_item_id); continue }

    if (c.no_quantity) { notMeasured.set(dish.id, dish.name); continue }

    const category = categories.find(k => k.id === dish.category_id)
    found.push({
      dish,
      category,
      row: {
        id: c.id,
        dishId: dish.id,
        dishName: dish.name,
        categoryId: category.id,
        categoryName: category.name,
        quantity: Number(c.quantity),
        choiceGroup: c.choice_group || null,
      },
    })
  }

  found.sort((a, b) => (
    byOrder(a.category, b.category)
    || byOrder(a.dish, b.dish)
    || a.dish.id.localeCompare(b.dish.id)
    || Number(Boolean(a.row.choiceGroup)) - Number(Boolean(b.row.choiceGroup))
    || String(a.row.choiceGroup).localeCompare(String(b.row.choiceGroup))
  ))
  const rows = found.map(f => f.row)

  // A dish measured on one row and not on another is measured, so it is not
  // also named as one that is left as it is.
  const measured = new Set(rows.map(r => r.dishId))
  const unmeasured = [...notMeasured.entries()].filter(([id]) => !measured.has(id)).map(([, name]) => name)

  const recipes = [...new Set((recipeLines || [])
    .filter(l => l.ingredient_product_id === productId)
    .map(l => (products || []).find(p => p.id === l.mix_product_id)?.name)
    .filter(Boolean))]
    .sort((a, b) => a.localeCompare(b))

  return {
    rows,
    notMeasured: unmeasured.sort((a, b) => a.localeCompare(b)),
    offMenu: offMenu.size,
    recipes,
  }
}

// What a dish costs and earns a portion before and after some of its rows move
// to a new amount.
//
// changes is { componentId: newQuantity }. Both sides go through menuItemCost
// and menuMargin, the same as the dish's own page, so an option that becomes
// the dearest of its choice moves the cost by the difference and one that stays
// below it moves nothing: only the dearest counts. A dish that cannot be priced
// has no cost before or after, and so no margin.
//
// A row that moves is measured from then on, so a not-measured row being given
// an amount is costed at it.
export function dishMove({ dish, components, changes, products, recipeLines, prices }) {
  const after = (components || []).map(c => (
    c.id in (changes || {}) ? { ...c, quantity: changes[c.id], no_quantity: false } : c
  ))
  const figures = lines => {
    const cost = menuItemCost(lines, products, recipeLines, prices)
    const { margin, marginPct } = menuMargin(dish?.selling_price, dish?.vat_rate, cost)
    return { cost, margin, marginPct }
  }
  return { before: figures(components || []), after: figures(after) }
}
