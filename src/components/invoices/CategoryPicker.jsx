import { INVOICE_CATEGORIES } from '@/lib/invoiceCategories'

// The four categories side by side, for the typed invoice form and for a line
// being left out.
//
// Buttons rather than a dropdown. A dropdown only shows the colour once the
// choice is already made, and browsers will not colour the options inside one
// in any way that can be relied on. With four buttons all the colours are
// visible while you are choosing, and on a phone it is one tap instead of two.
export default function CategoryPicker({ value, onChange }) {
    return (
        <div role="group" aria-label="Category" className="flex flex-wrap gap-2">
            {INVOICE_CATEGORIES.map(c => (
                <button
                    key={c.value}
                    type="button"
                    onClick={() => onChange(c.value)}
                    aria-pressed={value === c.value}
                    className={`px-3 py-2 rounded-lg border text-sm font-semibold transition-colors ${
                        value === c.value ? c.solid : `${c.soft} hover:brightness-95`
                    }`}
                >
                    {c.label}
                </button>
            ))}
        </div>
    )
}
