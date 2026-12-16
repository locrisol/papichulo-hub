// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor, fireEvent } from '@testing-library/react'
import { mockSupabase, renderWithRouter } from '@/test/helpers'

// The supplier picker on the page that reads a supplier's own list.
//
// Asked for once the list was being used: only a supplier whose list the Hub
// can actually read should be pickable, and the rest shown as not available
// rather than hidden, so they are there the day a reader is written for them.

let db = mockSupabase({})
// The real everyRow, paging through the mock the way it pages through the API.
vi.mock('@/lib/supabase', async importOriginal => ({
    everyRow: (await importOriginal()).everyRow,
    supabase: new Proxy({}, { get: (_, k) => db[k] }),
}))

vi.mock('@/context/restaurant', () => ({
    useRestaurant: () => ({ activeRestaurant: { id: 'r1', name: 'Point Campus' }, loading: false }),
}))

const { default: SupplierDocumentsPage } = await import('./SupplierDocumentsPage')

const SUPPLIERS = [
    { id: 's1', name: 'Sherpack' },
    { id: 's2', name: 'Sysco Ireland' },
    { id: 's3', name: 'Musgrave' },
]

beforeEach(() => {
    db = mockSupabase({
        suppliers: { data: SUPPLIERS, error: null },
        invoices: { data: [], error: null },
        supplier_documents: { data: [], error: null },
    })
})

describe('picking whose list it is', () => {
    it('offers every supplier and only lets the one it can read be picked', async () => {
        renderWithRouter(<SupplierDocumentsPage />)

        const sysco = await screen.findByRole('option', { name: 'Sysco Ireland' })
        expect(sysco).not.toBeDisabled()
        expect(screen.getByRole('option', { name: 'Sherpack (not available yet)' })).toBeDisabled()
        expect(screen.getByRole('option', { name: 'Musgrave (not available yet)' })).toBeDisabled()
        expect(screen.getByText('Only the list from Sysco Ireland can be read so far.')).toBeInTheDocument()
    })

    // One supplier to choose from is no choice at all.
    it('picks it already when there is only one', async () => {
        renderWithRouter(<SupplierDocumentsPage />)

        await waitFor(() => expect(screen.getByLabelText('Supplier')).toHaveValue('s2'))
    })
})

// The audit of 28 September. A read of every invoice in one go stops at a
// thousand, so the newest documents, the ones just imported, showed as not in
// the Hub on a pasted list.
describe('checking a pasted list against what is held', () => {
    it('finds a document held after the first thousand invoices', async () => {
        const older = Array.from({ length: 1000 }, (_, i) => ({
            id: `old${i}`, supplier_id: 's9', invoice_number: String(9000000 + i), invoice_date: '2026-01-05',
        }))
        db = mockSupabase({
            suppliers: { data: SUPPLIERS, error: null },
            invoices: {
                data: [
                    ...older,
                    { id: 'a', supplier_id: 's2', invoice_number: '45448455', invoice_date: '2026-08-23', total_amount: 163.03, document_type: 'invoice' },
                    { id: 'b', supplier_id: 's2', invoice_number: '45612214', invoice_date: '2026-09-14', total_amount: 102.43, document_type: 'invoice' },
                    { id: 'c', supplier_id: 's2', invoice_number: 'C45620001', invoice_date: '2026-09-15', total_amount: -102.43, document_type: 'credit' },
                ],
                error: null,
            },
            supplier_documents: { data: [], error: null },
        })
        renderWithRouter(<SupplierDocumentsPage />)
        await waitFor(() => expect(screen.getByLabelText('Supplier')).toHaveValue('s2'))

        const paste = [
            '9900001\t45448455\t\t2026-08-23\tInvoice\t€163.03\tView',
            '9900001\t45612214\t\t2026-09-14\tInvoice\t€102.43\tView',
            '9900001\tC45620001\t45612214\t2026-09-15\tCredit\t-€102.43\tView',
        ].join('\n')
        fireEvent.change(screen.getByLabelText(/paste it here/), { target: { value: paste } })

        // Twice each: the phone cards and the table are both in the page.
        expect(await screen.findAllByText('In the Hub')).toHaveLength(6)
        expect(screen.queryByText('Not in the Hub', { selector: 'span' })).toBeNull()
    })
})

// His, 15 October: there was a Record the list button, and pasting the list
// was always meant to be recording it.
describe('recording the list', () => {
    const upserts = () => db.from.mock.results
        .filter((r, i) => db.from.mock.calls[i][0] === 'supplier_documents')
        .flatMap(r => r.value.upsert?.mock?.calls.map(c => c[0]) || [])

    async function paste(lines) {
        renderWithRouter(<SupplierDocumentsPage />)
        await waitFor(() => expect(screen.getByLabelText('Supplier')).toHaveValue('s2'))
        fireEvent.change(screen.getByLabelText(/paste it here/), { target: { value: lines.join('\n') } })
    }

    it('records a pasted list by itself, once', async () => {
        await paste([
            '9900001\t45448455\t\t2026-08-23\tInvoice\t€163.03\tView',
            '9900001\t45612214\t\t2026-09-14\tInvoice\t€102.43\tView',
        ])
        expect(await screen.findByText('2 documents recorded.')).toBeInTheDocument()
        expect(upserts()).toHaveLength(1)
        expect(upserts()[0].map(r => r.document_id)).toEqual(['45448455', '45612214'])
        expect(screen.queryByRole('button', { name: /Record/ })).toBeNull()
        await new Promise(r => setTimeout(r, 900))
        expect(upserts()).toHaveLength(1)
    })

    it('waits for a press when the paste has more than one account number', async () => {
        await paste([
            '9900001\t45448455\t\t2026-08-23\tInvoice\t€163.03\tView',
            '9900002\t45612214\t\t2026-09-14\tInvoice\t€102.43\tView',
        ])
        const anyway = await screen.findByRole('button', { name: 'Record it anyway' })
        await new Promise(r => setTimeout(r, 900))
        expect(upserts()).toHaveLength(0)
        fireEvent.click(anyway)
        await waitFor(() => expect(upserts()).toHaveLength(1))
    })
})

// The Henderson and Conaty website lists, 14 December.
describe('the Henderson and Conaty lists', () => {
    const upserts = () => db.from.mock.results
        .filter((r, i) => db.from.mock.calls[i][0] === 'supplier_documents')
        .flatMap(r => r.value.upsert?.mock?.calls.map(c => c[0]) || [])

    const HENDERSON = [
        'Invoice Number\tDate\tAccount\tPO Number\tTotal\tActions',
        '226557\t09/12/2026\t9900002\t003575624\t€372.19\tView',
        '216603\t04/12/2026\t9900002\t003549389\t€115.22\tView',
    ].join('\n')

    const CONATY = [
        'Date issued\tTransaction Type\tDocket Number\tOrder Number\tOrder Value\tDownload',
        '12/12/26', '07:39:34', 'Invoice\tT28421\tWEB-271817\t€10.70\tDownload',
        '01/12/26', '09:12:42', 'Invoice\tN685731\t\t€0.00\tDownload',
        'Showing 1 to 2 of 2 (1 Pages)',
    ].join('\n')

    function open(accounts = [], invoices = []) {
        db = mockSupabase({
            suppliers: { data: [{ id: 's2', name: 'Sysco Ireland' }, { id: 's4', name: 'Henderson' }, { id: 's5', name: 'Conaty' }], error: null },
            invoices: { data: invoices, error: null },
            supplier_documents: { data: [], error: null },
            supplier_accounts: { data: accounts, error: null },
        })
        renderWithRouter(<SupplierDocumentsPage />)
    }

    const paste = value => fireEvent.change(screen.getByLabelText(/paste it here/), { target: { value } })

    it('picks Henderson from the headings and records without an order reference', async () => {
        open()
        await screen.findByRole('option', { name: 'Henderson' })
        paste(HENDERSON)
        await waitFor(() => expect(screen.getByLabelText('Supplier')).toHaveValue('s4'))
        expect(await screen.findByText('2 documents recorded.')).toBeInTheDocument()
        expect(upserts()[0].every(r => !('order_reference' in r))).toBe(true)
        expect(screen.queryByText('Against')).toBeNull()
    })

    it('warns and records nothing when another supplier is picked', async () => {
        open()
        await screen.findByRole('option', { name: 'Henderson' })
        fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 's2' } })
        paste(HENDERSON)
        expect(await screen.findByText('This looks like a Henderson list.')).toBeInTheDocument()
        await new Promise(r => setTimeout(r, 900))
        expect(upserts()).toHaveLength(0)
    })

    it('asks for a Conaty invoice first when no account is linked', async () => {
        open()
        await screen.findByRole('option', { name: 'Conaty' })
        paste(CONATY)
        expect(await screen.findByText(/Import one Conaty invoice first/)).toBeInTheDocument()
    })

    it('reads Conaty with its account and says which 0.00 rows were left out', async () => {
        open([{ supplier_id: 's5', account_no: 'M9900' }])
        await screen.findByRole('option', { name: 'Conaty' })
        paste(CONATY)
        expect(await screen.findByText('1 document recorded.')).toBeInTheDocument()
        expect(screen.getByText('N685731')).toBeInTheDocument()
        expect(upserts()[0].map(r => r.document_id)).toEqual(['T28421'])
    })

    it('saves a web order on a Conaty invoice and no key on its credit', async () => {
        open([{ supplier_id: 's5', account_no: 'M9900' }])
        await screen.findByRole('option', { name: 'Conaty' })
        paste([
            '10/12/26', '08:50:12', 'Credit Note\tT1083\tWEB-271033\t€-28.36\tDownload',
            '09/12/26', '00:57:58', 'Invoice\tT26661\tWEB-271033\t€369.34\tDownload',
        ].join('\n'))
        expect(await screen.findByText('2 documents recorded.')).toBeInTheDocument()
        const sent = upserts()
        const invoice = sent.flat().find(r => r.document_id === 'T26661')
        const credit = sent.flat().find(r => r.document_id === 'T1083')
        expect(invoice.order_reference).toBe('WEB-271033')
        expect('order_reference' in credit).toBe(false)
        // Separate calls, or the credit's missing key would be set to null.
        expect(sent).toHaveLength(2)
    })

    it('puts the invoice a held credit is against on its row', async () => {
        open([{ supplier_id: 's5', account_no: 'M9900' }], [
            { id: 'i1', supplier_id: 's5', invoice_number: 'T26661', invoice_date: '2026-12-09', total_amount: 369.34, document_type: 'invoice' },
            { id: 'c1', supplier_id: 's5', invoice_number: 'T1083', invoice_date: '2026-12-10', total_amount: -28.36, document_type: 'credit', credit_of_invoice_id: 'i1' },
        ])
        await screen.findByRole('option', { name: 'Conaty' })
        paste('10/12/26\n08:50:12\nCredit Note\tT1083\tWEB-271033\t€-28.36\tDownload')
        expect(await screen.findByText('1 document recorded.')).toBeInTheDocument()
        expect(upserts()[0][0]).toMatchObject({ document_id: 'T1083', order_reference: 'T26661' })
    })

    it('does not offer Record it anyway while the wrong supplier is picked', async () => {
        open()
        await screen.findByRole('option', { name: 'Henderson' })
        fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 's2' } })
        paste(HENDERSON.replace('9900002', '9900001') + '\n' + 'x\t09/12/2026\t9900003\t1\t€1.00\tView'.replace('x', '226558') + '\n226559\t09/12/2026\t9900004\t1\t€1.00\tView')
        const anyway = await screen.findByRole('button', { name: 'Record it anyway' })
        expect(anyway).toBeDisabled()
    })

    it('keeps the Sysco layout, with its Against column', async () => {
        open()
        await screen.findByRole('option', { name: 'Sysco Ireland' })
        paste('9900001\tC45620001\t45612214\t2026-09-15\tCredit\t-€102.43\tView')
        expect(await screen.findByText('Against')).toBeInTheDocument()
    })
})
