// Shared formatting helpers used across the app.

// Currency: € with thousands separators and exactly 2 decimals.
// e.g. 2355.11 → "€2,355.11", 8 → "€8.00", null → "—"
//
// The minus goes before the € rather than after it, so a till that is three
// euro short reads "-€3.00" and not "€-3.00".
//
// The number is formatted first and the sign decided from what came out, which
// is what stops "-€0.00" appearing. Adding decimals in binary leaves a
// remainder, so a day that balances exactly can come out at minus two
// ten-thousandths of a cent: nothing at all, but enough to carry a minus sign.
// If it rounds away to zero it is not negative.
//
// The rounding is left to toLocaleString rather than done here. Math.round on
// the cents gets 1.005 wrong, because 1.005 times 100 is 100.49999999999999 in
// binary and rounds down to €1.00.
export function fmtMoney(n) {
  if (n == null || isNaN(n)) return '—'
  const value = Number(n)
  const text = Math.abs(value).toLocaleString('en-IE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const roundsToNothing = /^[0.,\s]*$/.test(text)
  return (value < 0 && !roundsToNothing ? '-' : '') + '€' + text
}

// Money is shown to two decimals everywhere, a unit price too (his rule of
// 21 October 2026): "don't use more than two decimals when displaying numbers
// related to money". Until then a unit price was shown to four, €0.3033 for a
// tortilla. What is shown is all that is rounded: prices are kept to four
// decimals and every cost is worked out from those, so a dish with thirty
// tortillas in it is still costed at 30 x 0.3033, not at 30 x 0.30.

// Quantity: up to 3 decimals, trailing zeros stripped, with thousands
// separators. e.g. 11.799999 → "11.8", 1200 → "1,200", 100 → "100"
export function fmtQty(n) {
  const rounded = parseFloat(Number(n).toFixed(3))
  return rounded.toLocaleString('en-IE', { maximumFractionDigits: 3 })
}
// An amount of a product the way a kitchen says it: KG as grams and Litre as
// ml, anything else in its own unit. e.g. (0.075, 'KG') → "75 g",
// (0.25, 'Litre') → "250 ml", (3, 'Units') → "3 Units", nothing → "—"
//
// What is stored is always in the product's own unit, so 0.075 KG is what the
// database holds for 75 g. The dish's ingredient list, the remove question and
// Other dishes all show amounts this way, because a column of
// "0.075 KG, 0.06 KG, 0.09 KG" is harder to compare than 75 g, 60 g and 90 g.
// Grams and ml are rounded through fmtQty, so 0.07 KG comes out at 70 g and not
// 70.00000000000001. Any other unit keeps all four places the column stores,
// so a sixteenth of a unit still reads 0.0625 and not 0.063.
export function fmtAmount(quantity, unit) {
  if (quantity == null || quantity === '' || isNaN(quantity)) return '—'
  const n = Number(quantity)
  if (unit === 'KG') return `${fmtQty(n * 1000)} g`
  if (unit === 'Litre') return `${fmtQty(n * 1000)} ml`
  const shown = parseFloat(n.toFixed(4)).toLocaleString('en-IE', { maximumFractionDigits: 4 })
  return `${shown} ${unit || ''}`.trim()
}

// A percentage. e.g. 28.4 → "28.4%", null → "—"
//
// Fourteen places were doing this by hand and they did not agree. Two precisions,
// and three of them used a hyphen for "no answer" where everything else uses an
// em dash, which on a screen full of figures reads as a minus sign rather than
// as a blank.
export function fmtPct(n, places = 1) {
  if (n == null || isNaN(n)) return '—'
  return `${Number(n).toFixed(places)}%`
}

// Whatever came out of the database, as a number we can add up.
//
// This was written out eleven times across the app in two spellings, one using
// Number and one using parseFloat with an extra check for the empty string.
// They behave identically: Number('') is 0, so the extra branch never did
// anything. The point of it is that nothing coming back from Postgres is
// trusted to be a number, because a numeric column arrives as a string, an
// empty box arrives as '', and a missing row arrives as null. All three have to
// add up to zero rather than to NaN, because one NaN makes a whole week's total
// disappear.
export function num(v) {
  if (v == null) return 0
  const n = Number(v)
  return isNaN(n) ? 0 : n
}

// A figure rounded to the cent, as a number to keep or add up, not to show.
//
// Eight lib files had a copy each, under five names, all the same sum. Kept the
// same sum here, so nothing already worked out and saved comes out different.
// It is the plain Math.round on the cents, so 1.005 comes out at 1, which is
// why fmtMoney leaves its rounding to toLocaleString instead.
export function round2(n) {
  return Math.round(num(n) * 100) / 100
}

// The same to four places, which is what unit prices are stored at.
export function round4(n) {
  return Math.round(num(n) * 10000) / 10000
}

// Names the way a sentence says them: "Lime", "Lime and Salt", "Lime, Salt
// and Cream". For a message that names what is wrong rather than counting it.
export function namesList(names) {
  const list = names || []
  return list.length < 2
    ? list.join('')
    : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}
