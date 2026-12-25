// The Versions page's cards: this restaurant's prices set under the version
// each one is for.
//
// One code is one version, and a version can be bought in more than one size
// (a 5 kg and a 15 kg case, or a case and loose), so a card holds every price
// the restaurant has for that version. The cards come in the order the
// Recommended list uses (set, fallbacks, others, switched off last), so the
// two screens read the same way down.
//
// A price is meant to have a version always, because the database sets it from
// the supplier and code. One that has none, or one whose version is not among
// the product's, is handed back in `leftover` so the page can still show it.
import { groupsOf } from '@/lib/recommended'

export function sizesByVersion(product, versions = [], prices = []) {
    const groups = groupsOf(product, versions)
    const ordered = [...groups.set, ...groups.fallbacks, ...groups.others, ...groups.off]
    const known = new Set(ordered.map(v => v.id))
    return {
        cards: ordered.map(version => ({
            version,
            prices: (prices || []).filter(p => p.version_id === version.id),
        })),
        leftover: (prices || []).filter(p => !known.has(p.version_id)),
    }
}
