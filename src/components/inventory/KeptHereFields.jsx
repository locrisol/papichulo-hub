import { PLACES } from '@/lib/brandVersions'
import { labelClass, fieldClass, hintClass } from '@/lib/controlStyles'

// Where the open restaurant keeps a product: the one place the stock take
// lists it under and counts it in. Each restaurant says its own (see
// lib/keptHere), so moving the tortillas here moves nothing at the other one.
// The product's section is a different thing, what the product is, and this
// leaves it alone.
//
// `value` is the place and onChange is given the next one. Used by the
// product form, which saves it with the rest, and by the Versions page, which
// saves each change as it is made.
export default function KeptHereFields({ restaurantName, value, onChange, disabled = false, idPrefix = 'kept' }) {
    const here = restaurantName ? `at ${restaurantName}` : 'here'

    return (
        <div>
            <div className="sm:max-w-[12rem]">
                <label className={labelClass} htmlFor={`${idPrefix}-main`}>Kept {here} in</label>
                <select
                    id={`${idPrefix}-main`}
                    value={value || PLACES[0]}
                    disabled={disabled}
                    onChange={e => onChange(e.target.value)}
                    className={fieldClass}
                >
                    {PLACES.map(place => <option key={place} value={place}>{place}</option>)}
                </select>
            </div>
            <p className={hintClass}>
                Where it is counted on a stock take {here}. Each restaurant sets its own.
            </p>
        </div>
    )
}
