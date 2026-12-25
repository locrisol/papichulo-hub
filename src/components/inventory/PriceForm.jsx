// The add and edit form for one supplier price on a product.
//
// A supplier sells the same thing in more than one way, so a price is either for
// a full case or for a loose unit, and purchase_type says which. That choice
// changes what you have to fill in, which is why the form splits on it rather
// than showing every box at once:
//   case   price per case and units per case, and the price per unit is worked
//          out from those two
//   loose  the price per unit typed straight in
//
// The database has a check constraint on purchase_type allowing only those two.
//
// previewPerUnit shows the division as you type. It is only a preview, the real
// value is worked out again on save, but seeing it immediately catches a units
// per case that was entered wrong, which otherwise quietly moves the cost of
// every dish the product goes into.
import { fmtMoney } from '@/lib/format'
import { labelClass, fieldClass, fieldError, lockedField, primaryButton, secondaryButton } from '@/lib/controlStyles'
import { numberField } from '@/lib/numberInput'
import { perUnitPreview, needsCode } from '@/lib/productPrice'
import ErrorBanner from '@/components/ui/ErrorBanner'

// The boxes on their own, with no form around them.
//
// Split out because the product form asks the same questions now: adding a
// product and saying who you buy it from used to be three trips, and one of
// them was hunting the product back down in a list. Two copies of these boxes
// would have drifted the first time either was touched.
// lockSupplier and lockCode show the supplier and the code as they are and do
// not let them be changed: a new size for a version that is already there is
// that version's supplier and code, and a different code would be a different
// version. Apart, because a version with no code has none to lock, and a box
// locked empty would leave a supplier that needs codes with no way to save.
export function PriceFields({ formData, onChange, errors = {}, suppliers, unit, lockSupplier = false, lockCode = false }) {
  const isCase = formData.purchase_type === 'case'
  const previewPerUnit = perUnitPreview(formData)

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div>
          <label className={labelClass}>Supplier</label>
          <select
            value={formData.supplier_id}
            onChange={e => onChange('supplier_id', e.target.value)}
            disabled={lockSupplier}
            className={lockSupplier ? `${lockedField} w-full px-3 py-2.5 text-base` : fieldClass}
          >
            <option value="">Pick a supplier</option>
            {suppliers.map(s => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          {errors.supplier_id && <p className={fieldError}>{errors.supplier_id}</p>}
        </div>

        <div>
          <label className={labelClass}>Purchase type</label>
          <div className="flex gap-4 mt-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                checked={formData.purchase_type === 'case'}
                onChange={() => onChange('purchase_type', 'case')}
                className="w-4 h-4 accent-accent"
              />
              <span className="text-sm text-gray-700">Case</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                checked={formData.purchase_type === 'loose'}
                onChange={() => onChange('purchase_type', 'loose')}
                className="w-4 h-4 accent-accent"
              />
              <span className="text-sm text-gray-700">Loose</span>
            </label>
          </div>
        </div>
      </div>

      <div className="mb-4">
        <label className={labelClass}>
          {needsCode(formData.supplier_id, suppliers) || !formData.supplier_id ? 'Supplier code' : 'Supplier code (this supplier works without codes)'}
        </label>
        <input
          type="text"
          value={formData.supplier_code}
          onChange={e => onChange('supplier_code', e.target.value)}
          placeholder="e.g. CHKN-BRS-5KG"
          readOnly={lockCode}
          className={lockCode ? `${lockedField} w-full px-3 py-2.5 text-base` : fieldClass}
        />
        {errors.supplier_code && (
          <p className={fieldError}>{errors.supplier_code}</p>
        )}
      </div>

      {isCase ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <div>
            <label className={labelClass}>Price per case (€)</label>
            <input
              {...numberField({
                value: formData.price_per_case,
                onChange: v => onChange('price_per_case', v),
              })}
              className={fieldClass}
            />
            {errors.price_per_case && <p className={fieldError}>{errors.price_per_case}</p>}
          </div>
          <div>
            <label className={labelClass}>
              Units per case ({unit || '...'})
            </label>
            <input
              {...numberField({
                value: formData.units_per_case,
                onChange: v => onChange('units_per_case', v),
              })}
              className={fieldClass}
            />
            {errors.units_per_case && <p className={fieldError}>{errors.units_per_case}</p>}
          </div>
          <div className="sm:col-span-2">
            <p className="text-xs text-muted">
              {previewPerUnit !== null
                ? `Calculated cost per ${unit}: ${fmtMoney(previewPerUnit)}`
                : `Cost per ${unit || 'unit'} will be calculated automatically when you fill both fields.`}
            </p>
          </div>
        </div>
      ) : (
        <div className="mb-4">
          <label className={labelClass}>
            Price per {unit || 'unit'} (€)
          </label>
          <input
            {...numberField({
              value: formData.price_per_unit,
              onChange: v => onChange('price_per_unit', v),
            })}
            className={fieldClass}
          />
          {errors.price_per_unit && <p className={fieldError}>{errors.price_per_unit}</p>}
        </div>
      )}

    </>
  )
}

// The add and edit form for one supplier price on a product.
//
// The database has a check constraint on purchase_type allowing only case and
// loose, and the arithmetic behind both lives in lib/productPrice.
export default function PriceForm({
  problem,
  formData, onChange, onSubmit, onCancel, submitLabel, errors, suppliers, unit, saving = false, lockSupplier = false, lockCode = false,
}) {
  return (
    <form onSubmit={onSubmit}>
      <PriceFields
        formData={formData}
        onChange={onChange}
        errors={errors}
        suppliers={suppliers}
        unit={unit}
        lockSupplier={lockSupplier}
        lockCode={lockCode}
      />

      {/* Beside the button that caused it. A message written at the top of
          the page is off the screen when you press Save at the foot of a form
          on a phone, and inside a dialog it is behind the dialog, where it is
          never seen at all. */}
      {problem && (
        <ErrorBanner className="mb-3">{problem}</ErrorBanner>
      )}

      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className={secondaryButton}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className={primaryButton()}
        >
          {saving ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  )
}