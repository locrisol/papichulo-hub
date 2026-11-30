// What the brand's versions say about one product at one restaurant: whether
// what the restaurant buys is what the brand recommends. His design of 3 and
// 4 October 2026. And the places a stock take lists it under.

export const PLACES = ['Freezer', 'Cold Room', 'Dry', 'Packaging', 'Cleaning']

// Where a stock take lists a product at a restaurant, its one place first.
//
// `kept` is the restaurant's restaurant_kept_in rows: at most one for this
// product, saying where this restaurant keeps it when that is not the
// product's own section (see lib/keptHere). A product is kept and counted in
// one place (his, 29 November 2026).
//
// `counted` is the places a stock take already has lines for this product
// in. A count from before then can have it in two, and a place changed while
// a count is open would otherwise hide what was counted there and the shelf
// would be counted again somewhere else. A line is never hidden while it is
// in the total.
export function placesFor(product, kept = [], counted = []) {
    const row = (kept || []).find(k => k.product_id === product?.id)
    const own = row?.section || product?.section || 'Other'
    const places = [...new Set([own, ...(counted || [])].filter(Boolean))]
    // The one place first, any others in the order the store is walked.
    return places.sort((a, b) => (a === own ? -1 : b === own ? 1 : rank(a) - rank(b)))
}

function rank(place) {
    const at = PLACES.indexOf(place)
    return at === -1 ? PLACES.length : at
}

// What a version is called: its own name, or the product's with its code.
export function versionLabel(version, product, supplierName = '') {
    if (version?.name) return version.name
    const code = version?.supplier_code ? ` ${version.supplier_code}` : ''
    const from = supplierName ? `${supplierName}${code}` : code.trim()
    return [product?.name || 'This product', from].filter(Boolean).join(', ')
}

// Whether recipes cost this product from its recommended set, the dearest
// of it (his decision of 18 October 2026), so that nobody chooses its price
// by hand: the Recommended list does. The same rule as set_cost_row in
// schema.sql, which refuses such a product.
export function costsFromTheList(product, versions = []) {
    return product?.recommends === 'versions'
        && (versions || []).some(v => v.product_id === product.id && v.is_recommended && v.is_active !== false)
}

// Whether the version a restaurant costs from is one the brand recommends.
//
// `price` is the restaurant's preferred price, which is what it buys and
// costs from. Null when there is nothing to say: a MIX, made here; a product
// the restaurant does not buy, which is not judged (his answer, 3 October).
//
//   any        the brand recommends nothing in particular
//   none       the brand has not recommended a version yet
//   good       it buys a recommended version
//   fallback   it buys one of the fallbacks, numbered by where it comes
//   not        it buys another; `instead` is what the brand recommends
export function recommendationAt(product, versions = [], price = null) {
    if (!product || product.is_mix || !price) return null
    if (product.recommends === 'any') return { tone: 'any', label: 'Any version' }
    const mine = (versions || []).filter(v => v.product_id === product.id && v.is_active !== false)
    const recommended = mine.filter(v => v.is_recommended)
    if (!recommended.length) return { tone: 'none', label: 'None recommended' }
    const bought = mine.find(v => v.id === price.version_id)
    if (bought?.is_recommended) return { tone: 'good', label: 'Recommended' }
    if (bought?.fallback_rank != null) {
        const place = mine.filter(v => !v.is_recommended && v.fallback_rank != null)
            .sort((a, b) => a.fallback_rank - b.fallback_rank)
            .findIndex(v => v.id === bought.id)
        return { tone: 'fallback', label: `Fallback ${place + 1}`, instead: recommended }
    }
    return { tone: 'not', label: 'Not recommended', instead: recommended }
}
