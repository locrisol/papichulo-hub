// Where a restaurant keeps a product: each restaurant's own business, so
// Point Campus moving the tortillas to the freezer does not move them at Dun
// Laoghaire (his decision of 18 October 2026). One restaurant_kept_in row
// says it, and only where it is not the product's own section. With no row a
// restaurant keeps the product where its section says, and goes on following
// its section if that changes.
//
// One place, which is where the stock take lists it and where it is counted
// (his, 29 November 2026). Guacamole is counted once, under Freezer, even
// with a tub in the fridge.

import { supabase } from '@/lib/supabase'
import { PLACES } from '@/lib/brandVersions'

// Where every restaurant keeps a product until it says otherwise.
export function ownPlace(product) {
    return product?.section || PLACES[0]
}

// Where this restaurant keeps it: its row's place, or the product's own.
export function keptAt(product, row) {
    return row?.section || ownPlace(product)
}

// Saves where a restaurant keeps a product: a row when it is not the
// product's own place, and no row when it is, so the product goes back to
// following its section. Returns { error }.
export async function saveKeptHere({ restaurantId, product, kept }) {
    if (!kept || kept === ownPlace(product)) {
        const { error } = await supabase.from('restaurant_kept_in')
            .delete().eq('restaurant_id', restaurantId).eq('product_id', product.id)
        return { error }
    }
    const { error } = await supabase.from('restaurant_kept_in')
        .upsert({ restaurant_id: restaurantId, product_id: product.id, section: kept },
            { onConflict: 'restaurant_id,product_id' })
    return { error }
}
