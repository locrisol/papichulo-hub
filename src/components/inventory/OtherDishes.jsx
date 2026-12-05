import { useState } from 'react'
import { ModalSectionBar } from '@/components/ui/ModalSection'
import { checkbox, secondaryButton, badge, captionClass } from '@/lib/controlStyles'
import { marginTone } from '@/lib/mixCost'
import { sameQuantity, amountSpread } from '@/lib/sameAmount'
import { fmtAmount, fmtMoney, fmtPct, namesList } from '@/lib/format'

// Other dishes, in the Edit dialog of one component.
//
// The same product is usually on a good many dishes, and getting them all to
// one amount used to mean opening each dish. This is a closed bar under Notes
// that lists them, with what each has now, and lets the owner tick the ones
// that should have the amount typed above as well. It only draws and reports
// ticks: the page owns the ticks and does the saving, so that one press of
// Save can write this dish and the ticked ones together.
//
// Display only on purpose. What a dish costs after the change comes in through
// moveOf, worked out by the page from the prices of the restaurant that is open,
// so this file never has to know how a dish is costed.
//
// A row is a component, not a dish: a product can be an ingredient on a dish
// and one of its options as well, and each of those has its own amount. They
// sit together under the dish's name, told apart by the choice chip.

// Rows of one dish are next to each other, so a heading is only drawn when the
// category changes.
function groupByCategory(rows) {
  const groups = []
  for (const row of rows) {
    const last = groups[groups.length - 1]
    if (last && last.id === row.categoryId) last.rows.push(row)
    else groups.push({ id: row.categoryId, name: row.categoryName, rows: [row] })
  }
  return groups
}

// What the dish costs and earns, before and after, on one line that wraps on a
// phone. Nothing is said about the margin when there is no cost to take it off.
function MoveLine({ amount, move, restaurantName, first }) {
  if (!move || !first) {
    return <span className="block text-xs text-gray-700 mt-1">to {amount}</span>
  }
  const { before, after } = move
  if (after.cost === null) {
    return (
      <span className="block text-xs text-gray-700 mt-1">
        to {amount}
        <span className="text-muted"> · no cost at {restaurantName}</span>
      </span>
    )
  }
  return (
    <span className="text-xs text-gray-700 mt-1 flex flex-wrap gap-x-2">
      <span>to {amount}</span>
      <span>
        · cost {before.cost === null ? '—' : `${fmtMoney(before.cost)} to `}{fmtMoney(after.cost)}
      </span>
      <span>
        · margin {before.marginPct === null ? '' : `${fmtPct(before.marginPct)} to `}
        <span className={`font-semibold ${marginTone(after.marginPct)}`}>{fmtPct(after.marginPct)}</span>
      </span>
    </span>
  )
}

export default function OtherDishes({
  unit, quantity, thisDish, uses, ticked, onTick, moveOf, restaurantName, saving = false,
}) {
  const [open, setOpen] = useState(false)

  const rows = uses.rows
  if (rows.length === 0) return null

  const valid = Number.isFinite(quantity) && quantity > 0
  const amount = valid ? fmtAmount(quantity, unit) : ''
  const dishCount = new Set(rows.map(r => r.dishId)).size
  const spread = amountSpread(rows.map(r => r.quantity), unit)

  // A dish already at the amount has nothing to change. It is shown ticked and
  // greyed so the list reads as "all of these will have it", but it is never in
  // the ticks themselves, so Select all and the Save count only ever hold real
  // changes.
  const changeable = valid ? rows.filter(r => !sameQuantity(r.quantity, quantity)) : []
  const allTicked = changeable.length > 0 && changeable.every(r => ticked.has(r.id))

  function toggle(id) {
    const next = new Set(ticked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onTick(next)
  }

  // Clear all takes every tick, a row already at the amount included: its box
  // is greyed, so a tick left on it could not be taken off by hand, and came
  // back as soon as the amount was changed again.
  function toggleAll() {
    if (allTicked) { onTick(new Set()); return }
    const next = new Set(ticked)
    for (const r of changeable) next.add(r.id)
    onTick(next)
  }

  // Cost and margin are about the dish, so they are said once under its first
  // ticked row and the second row of the same dish only says its own amount.
  const moves = new Map()
  const said = new Set()

  return (
    <div className="mb-4">
      <ModalSectionBar
        title="Other dishes"
        collapsible
        open={open}
        onToggle={() => setOpen(!open)}
        summary={`${dishCount} more ${dishCount === 1 ? 'dish' : 'dishes'}${spread ? `, ${spread}` : ''}`}
      />

      {open && (
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <p className="text-xs text-muted flex-1 min-w-[12rem]">
              {valid
                ? `Tick the dishes that should have ${amount} as well. The rest keep their amount. `
                  + `Amounts are the same at every restaurant; costs are at ${restaurantName}.`
                : 'Type the new amount above first, then tick the dishes that should have it as well.'}
            </p>
            <button
              type="button"
              onClick={toggleAll}
              disabled={saving || changeable.length === 0}
              className={secondaryButton}
            >
              {allTicked ? 'Clear all' : 'Select all'}
            </button>
          </div>

          <div className="rounded-lg border border-border overflow-hidden">
            <p className={`${captionClass} px-3 py-2 bg-gray-50 border-b border-border`}>This dish</p>
            <div className="flex items-start gap-3 px-3 py-2.5">
              <input
                type="checkbox"
                checked
                disabled
                readOnly
                aria-label={`${thisDish.name} (this dish)`}
                className={checkbox}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-x-3">
                  <span className="min-w-0 text-sm text-gray-900 break-words">{thisDish.name}</span>
                  <span className="shrink-0 text-xs text-muted whitespace-nowrap">
                    {thisDish.quantity == null ? 'Not measured' : fmtAmount(thisDish.quantity, unit)}
                  </span>
                </div>
                {valid && !sameQuantity(thisDish.quantity, quantity) && (
                  <MoveLine amount={amount} move={thisDish.move} restaurantName={restaurantName} first />
                )}
              </div>
            </div>

            {groupByCategory(rows).map(group => (
              <div key={group.id}>
                <p className={`${captionClass} px-3 py-2 bg-gray-50 border-y border-border`}>{group.name}</p>
                <div className="divide-y divide-border">
                  {group.rows.map(row => {
                    const already = valid && sameQuantity(row.quantity, quantity)
                    const on = already || (valid && ticked.has(row.id))
                    const showMove = on && !already
                    if (showMove && !moves.has(row.dishId)) moves.set(row.dishId, moveOf(row.dishId))
                    const first = showMove && !said.has(row.dishId)
                    if (showMove) said.add(row.dishId)
                    return (
                      <label
                        key={row.id}
                        className={`flex items-start gap-3 px-3 py-2.5 ${
                          already ? 'bg-gray-50' : 'bg-white cursor-pointer hover:bg-gray-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={saving || !valid || already}
                          onChange={() => toggle(row.id)}
                          aria-label={row.choiceGroup ? `${row.dishName} (${row.choiceGroup})` : row.dishName}
                          className={checkbox}
                        />
                        <span className="flex-1 min-w-0">
                          <span className="flex items-baseline justify-between gap-x-3">
                            <span className={`min-w-0 text-sm break-words ${already ? 'text-muted' : 'text-gray-900'}`}>
                              {row.dishName}
                              {row.choiceGroup && (
                                <span className={`${badge} bg-blue-100 text-blue-800 ml-2 align-middle`}>
                                  {row.choiceGroup}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-xs text-muted whitespace-nowrap">
                              {already ? `Already ${amount}` : fmtAmount(row.quantity, unit)}
                            </span>
                          </span>
                          {showMove && (
                            <MoveLine
                              amount={amount}
                              move={moves.get(row.dishId)}
                              restaurantName={restaurantName}
                              first={first}
                            />
                          )}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {uses.notMeasured.length > 0 && (
            <p className="text-xs text-muted mt-3">
              {uses.notMeasured.length === 1
                ? `Used but not measured on ${namesList(uses.notMeasured)}, so it is left as it is.`
                : `Used but not measured on ${namesList(uses.notMeasured)}, so they are left as they are.`}
            </p>
          )}
          {uses.offMenu > 0 && (
            <p className="text-xs text-muted mt-3">
              {uses.offMenu === 1
                ? 'Also on 1 dish that is off the menu. It keeps its amount.'
                : `Also on ${uses.offMenu} dishes that are off the menu. They keep their amounts.`}
            </p>
          )}
          {uses.recipes.length > 0 && (
            <p className="text-xs text-muted mt-3">
              {uses.recipes.length === 1
                ? `Also in the recipe for ${uses.recipes[0]}. A recipe is made by the batch, so change it on the recipe.`
                : `Also in the recipes for ${namesList(uses.recipes)}. A recipe is made by the batch, so change it on each recipe.`}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
