// The colour each supplier wears, on every chart that draws one.
//
// Here and nowhere else, so a supplier looks the same on the weekly report's
// spending chart and on a product's price history. Both import from this file.

// His pick of 16 December 2026. Four suppliers always wear the same colour, found
// by name so they look the same in every range, on the page and in the mail:
// Sysco blue, Deli Meats red, Henderson green, Conaty orange. Of the rest, the
// first two drawn take the purple, then the teal. Each colour is at least 3 to 1
// against white, and the closest pair of the seven (Other included) is 22 apart
// (CIEDE2000) under normal sight and 9.7 or more under deuteranopia, protanopia
// and tritanopia (Machado 2009). They are not to be reshuffled to suit a brand.
export const FIXED_SUPPLIERS = [
    { match: /\bsysco\b/i, colour: '#2060AF' },
    { match: /\bdeli meats\b/i, colour: '#D1312B' },
    { match: /\bhenderson\b/i, colour: '#2E7C34' },
    { match: /\bconaty\b/i, colour: '#D97800' },
]
export const OTHER_SUPPLIER_COLOURS = ['#7B3D7E', '#008C8F']

// Every other supplier, past the purple and the teal, shares one grey. On the
// report it is the "Other" block; on the price chart it is the third plain line.
export const OTHER_SUPPLIER_GREY = '#6A6B6B'

// Who wears the four. `suppliers` is [{ key, name }], most deserving first: the
// biggest spender over the weeks shown on the report, the latest to invoice on a
// price chart. Each colour goes to the first one whose name matches and has no
// colour yet, so two Syscos give it to the first, and a name holding two of the
// words cannot keep the second from the supplier it belongs to. Both charts call
// this, so they cannot hand the colours out two different ways.
// Returns a Map of key to colour, for those that got one.
export function fixedColours(suppliers) {
    const colourOf = new Map()
    for (const fixed of FIXED_SUPPLIERS) {
        const first = (suppliers || []).find(s => !colourOf.has(s.key) && fixed.match.test(s.name || ''))
        if (first) colourOf.set(first.key, fixed.colour)
    }
    return colourOf
}
