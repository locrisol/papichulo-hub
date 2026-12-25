import { useState } from 'react'
import { fmtMoney } from '@/lib/format'
import { versionLabel } from '@/lib/brandVersions'
import { card, badge, captionClass, rowButton } from '@/lib/controlStyles'
import SupplierBadge from '@/components/ui/SupplierBadge'
import ErrorBanner from '@/components/ui/ErrorBanner'

// One version on the Versions page: what it is called, who sells it, the codes
// it goes by, where it stands on the Recommended list, and every size this
// restaurant buys it in.
//
// A plain card. The page keeps the saving, the questions and the data, and
// hands each of them in, so a size's Edit, Packs and Remove do exactly what
// they did on the old Prices page.
//
// With no `version` it is the card of prices that match none of the product's
// versions. That should not happen, the database sets a price's version from
// its supplier and code, but a price that is not shown cannot be edited or
// removed, so it is kept in sight under its own heading.
//
// An owner can say this version is the same thing as another from the same
// supplier (joinWith lists those, empty for anybody else). Pressing it asks
// which one in a panel here; the page does the asking and the joining, since
// it holds the database, and answers true once they are joined.
//
// canAdd is false when the version's supplier is no longer one the Hub buys
// from. The form could not show that supplier, so a new size would be saved
// under a name nobody can see.
export default function VersionCard({
    version, product, supplierName, codes = [], standing, prices, restaurantName, unit, canAdd = true,
    supplierNameOf, isCostRow, costChoice, editingId, onAdd, onEdit, onPacks, onRemove,
    joinWith = [], onJoin, joinBusy = false,
}) {
    const [joining, setJoining] = useState(false)
    // Why a join did not go through, said here beside the buttons.
    const [joinProblem, setJoinProblem] = useState('')
    const everyCode = version ? [version.supplier_code, ...codes].filter(Boolean) : []

    return (
        <div className={`${card} p-4`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="text-base font-bold text-gray-900 break-words">
                        {version ? versionLabel(version, product) : 'Other prices'}
                    </p>
                    {version && (
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted mt-1">
                            <SupplierBadge name={supplierName} />
                            <span>{everyCode.length > 0 ? `code ${everyCode.join(', ')}` : 'No code'}</span>
                        </p>
                    )}
                </div>
                {version && (
                    <div className="flex flex-wrap gap-1">
                        {standing?.tone === 'recommended' && (
                            <span className={`${badge} bg-green-100 text-green-800`}>Recommended</span>
                        )}
                        {standing?.tone === 'fallback' && (
                            <span className={`${badge} bg-blue-50 text-blue-800`}>{standing.label}</span>
                        )}
                        {version.is_active === false && (
                            <span className={`${badge} bg-red-100 text-red-800`}>Switched off</span>
                        )}
                    </div>
                )}
            </div>

            <p className={`${captionClass} mt-4 mb-2`}>Sizes at {restaurantName}</p>
            {prices.length === 0 ? (
                <p className="text-sm text-muted">Not bought at {restaurantName} yet.</p>
            ) : (
                // An inline style, since the box width is the one number here
                // and a phone is simply the case where only one fits. Never
                // wider than the card, or a 320px phone scrolls sideways.
                <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))' }}>
                    {prices.map(p => (
                        <div
                            key={p.id}
                            className={`rounded-lg border p-3 ${isCostRow(p)
                                ? 'border-green-700 bg-green-50'
                                : 'border-border bg-white'}`}
                        >
                            {!version && (
                                <div className="mb-1"><SupplierBadge name={supplierNameOf(p.supplier_id)} /></div>
                            )}
                            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                <span className="text-sm text-gray-900">
                                    {p.purchase_type === 'case'
                                        ? `Case · ${parseFloat(p.units_per_case)} ${unit} @ ${fmtMoney(p.price_per_case)}`
                                        : 'Loose'}
                                </span>
                                <span className="text-base font-semibold text-gray-900 whitespace-nowrap tabular-nums">
                                    {fmtMoney(parseFloat(p.price_per_unit))}{' '}
                                    <span className="text-xs font-normal text-muted">per {unit || 'unit'}</span>
                                </span>
                            </div>

                            {/* Which code, when the version goes by more than one. */}
                            {everyCode.length > 1 && p.supplier_code && (
                                <p className="text-xs text-muted mt-0.5">code {p.supplier_code}</p>
                            )}

                            <div className="mt-1">{costChoice(p, !!version)}</div>

                            <div className="flex flex-wrap gap-3 mt-2 pt-2 border-t border-border">
                                <button onClick={() => onEdit(p)} className={rowButton('edit')}>
                                    {editingId === p.id ? 'Cancel' : 'Edit'}
                                </button>
                                <button onClick={() => onPacks(p)} className={rowButton()}>Packs</button>
                                <button onClick={() => onRemove(p)} className={rowButton('danger')}>Remove</button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {version && canAdd && (
                <div className="flex flex-wrap gap-2 mt-3">
                    <button onClick={() => onAdd(version)} className={rowButton('edit')}>
                        {prices.length ? '+ Another size' : '+ Add a price'}
                    </button>
                </div>
            )}

            {version && joinWith.length > 0 && !joining && (
                <div className="mt-2">
                    <button type="button" onClick={() => { setJoinProblem(''); setJoining(true) }} className={rowButton()}>
                        Same thing as another version
                    </button>
                </div>
            )}
            {version && joining && (
                <div className="mt-3 rounded-lg border border-border bg-app-bg p-3">
                    <p className="text-sm text-gray-900">
                        Which one is it the same thing as? This one joins it.
                    </p>
                    {joinProblem && <ErrorBanner className="mt-2">{joinProblem}</ErrorBanner>}
                    <div className="flex flex-wrap gap-2 mt-2">
                        {joinWith.map(o => (
                            <button
                                key={o.id}
                                type="button"
                                disabled={joinBusy}
                                onClick={async () => {
                                    setJoinProblem('')
                                    const { ok, problem } = await onJoin(version, o)
                                    if (ok) setJoining(false)
                                    else setJoinProblem(problem || '')
                                }}
                                className={`${rowButton('edit')} disabled:opacity-50`}
                            >
                                {o.label}
                            </button>
                        ))}
                        <button type="button" onClick={() => setJoining(false)} className={rowButton()}>
                            Cancel
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}
