import { useState } from 'react'
import Modal from '@/components/ui/Modal'
import CategoryPicker from '@/components/invoices/CategoryPicker'
import { lineCost } from '@/lib/invoiceImport'
import { fmtMoney } from '@/lib/format'
import { labelClass, modalFooter, secondaryButton, primaryButton } from '@/lib/controlStyles'

// Leave this one, asking what the money was spent on first.
//
// A line with no product behind it has only a guessed category, and leaving it
// stops the question while the money stays under the guess. The guess never
// says cleaning, and a supplier who prints no VAT comes out as food every
// time, so cups and lids left out were counted as food.
//
// The guess already stored is picked to start with. The amount is with VAT and
// deposit, because that is what counts in the week.
export default function LeaveLineModal({ row, onClose, onLeave }) {
    const [category, setCategory] = useState(row.stored.category || row.category)

    return (
        <Modal title="Leave this one" onClose={onClose}>
            <div className="px-6 py-4 space-y-4">
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                    <dt className="text-xs text-muted pt-0.5">Supplier</dt>
                    <dd className="text-gray-900 break-words">{row.supplier?.name || 'Unknown supplier'}</dd>
                    <dt className="text-xs text-muted pt-0.5">On the invoice</dt>
                    <dd className="text-gray-900 break-words">{row.line.description}</dd>
                    <dt className="text-xs text-muted pt-0.5">Amount</dt>
                    <dd className="text-gray-900 tabular-nums">{fmtMoney(lineCost(row.line))}</dd>
                </dl>

                <p className="text-sm text-gray-700">
                    The cost still counts in its week, as what you pick here. Only this line is left, and
                    the code is asked about again next time.
                </p>

                <div>
                    <p className={labelClass}>Category</p>
                    <CategoryPicker value={category} onChange={setCategory} />
                </div>
            </div>

            <div className={modalFooter}>
                <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
                <button type="button" onClick={() => onLeave(category)} className={primaryButton()}>
                    Leave this one
                </button>
            </div>
        </Modal>
    )
}
