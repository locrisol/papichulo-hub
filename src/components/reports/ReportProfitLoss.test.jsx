// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ReportProfitLoss from '@/components/reports/ReportProfitLoss'

// Each delivery platform's line on the report page. His words, 27 September:
// under the percentage, say what it was worked out against and that it runs
// Monday to Sunday, "as that's the way the cost reports comes". Invented
// figures.

vi.mock('@/context/confirm', () => ({ useConfirm: () => async () => true }))

const row = {
    platform: { id: 'p1', name: 'Deliveroo' },
    statement: 300, statementTaken: 1200, weekTaken: 1100, rate: 25, cost: 275, typed: true,
}

function draw(props = {}) {
    render(
        <ReportProfitLoss
            section={{ items: [] }}
            figures={{ net: 10000, deliveryTotal: 275, overhead: 0, overheadPct: 0 }}
            rows={[row]}
            statement="Monday 21 to Sunday 27 September"
            waiting={false}
            canEdit={false}
            {...props}
        />,
    )
}

describe('a delivery platform on the report page', () => {
    it('says what its percentage was taken against, and over which days', () => {
        draw()
        expect(screen.getByText(
            '25.00% is what it kept of the €1,200.00 it took Monday 21 to Sunday 27 September, the days its statement covers. '
            + 'The same share of the €1,100.00 it took this week, Sunday to Saturday, is €275.00.',
        )).toBeInTheDocument()
    })

    // His, 12 October: beside the percentage it showed this week's Sunday to
    // Saturday, which read as if the percentage were of that.
    it('shows beside the percentage the Monday to Sunday it was worked out against', () => {
        draw()
        expect(screen.getByText('€1,200.00 taken Mon to Sun')).toBeInTheDocument()
        expect(screen.queryByText('€1,100.00 taken')).toBeNull()
    })

    it('says so far while the Sunday is still to come', () => {
        draw({ waiting: true })
        expect(screen.getByText(/it took Monday 21 to Sunday 27 September so far, the days its statement covers/)).toBeInTheDocument()
    })

    it('says what the total\'s share is of', () => {
        draw()
        expect(screen.getByText('The share beside it is of this week\'s net sales.')).toBeInTheDocument()
    })
})

// His, 7 October: like the mail, only what moved, the rest folded.
describe('the fixed overheads on the report page', () => {
    const item = (id, label, amount, carried) => ({ id, kind: 'overhead', label, amount, carried_from: carried })
    const items = [
        item('o1', 'Rent', 1300, 1200),
        item('o2', 'Rates', 200, 200),
        item('o3', 'Insurance', 50, 50),
        item('o4', 'Alarm', 20, null),
    ]
    const show = () => draw({
        section: { items },
        figures: { net: 10000, deliveryTotal: 275, standing: 1570, overhead: 1845, overheadPct: 18.45 },
    })

    it('shows a line that changed or is new, and folds the rest', () => {
        show()
        expect(screen.getByText('Changed this week, was €1,200.00. The report will say so.')).toBeInTheDocument()
        expect(screen.getByText('New this week. The report will say so.')).toBeInTheDocument()
        expect(screen.getByText('2 lines the same as last week')).toBeInTheDocument()
    })

    // It had the delivery costs in it, so it did not add up to its lines.
    it('totals the overheads only, and takes delivery off on its own line', () => {
        show()
        const row = label => screen.getByText(label).closest('[class*="border-b"]')
        expect(row('Total fixed overhead')).toHaveTextContent('€1,570.00')
        expect(row('Less fixed overhead')).toHaveTextContent('€1,570.00')
        expect(row('Less third party delivery')).toHaveTextContent('€275.00')
    })

    it('says so when nothing moved', () => {
        draw({
            section: { items: [item('o2', 'Rates', 200, 200)] },
            figures: { net: 10000, deliveryTotal: 0, standing: 200, overhead: 200, overheadPct: 2 },
        })
        expect(screen.getByText('No change from last week')).toBeInTheDocument()
        expect(screen.getByText('1 line the same as last week')).toBeInTheDocument()
    })
})

// The monthly report: overheads typed once a month and folded the way a
// week's are, and each delivery platform one figure typed for the month (his,
// 1 and 5 December 2026).
describe('the profit and loss of a month', () => {
    const item = (id, label, amount, carried) => ({ id, kind: 'overhead', label, amount, carried_from: carried })
    const deliveroo = { id: 'p1', name: 'Deliveroo', sort_order: 0 }
    const justEat = { id: 'p2', name: 'Just Eat', sort_order: 1 }

    it('shows only what changed, folds the rest, and says it of the month', () => {
        draw({
            rows: [],
            month: 'November',
            section: { items: [item('o1', 'Rent', 3750, 3750), item('o2', 'Kiosk cost', 2221.31, 1752.92)] },
            figures: { net: 60000, deliveryTotal: 0, standing: 5971.31, earnings: 10000, earningsPct: 16.67 },
        })
        expect(screen.getByText('Changed this month, was €1,752.92. The report will say so.')).toBeInTheDocument()
        expect(screen.getByText('1 line the same as last month')).toBeInTheDocument()
        expect(screen.queryByText(/before delivery platform costs/)).toBeNull()
        expect(screen.getByText(/16\.67% of net sales/)).toBeInTheDocument()
    })

    it('has a box for each platform, the share it kept, and the delivery in what is left', () => {
        draw({
            month: 'November',
            canEdit: true,
            rows: [
                { platform: deliveroo, amount: 1200, taken: 4000, rate: 30, typed: true },
                { platform: justEat, amount: null, taken: 2000, rate: null, typed: false },
            ],
            section: { items: [item('o1', 'Rent', 3750, 3750)] },
            figures: { net: 60000, deliveryTotal: 1200, standing: 3750, earnings: 10000, earningsPct: 16.67 },
        })
        expect(screen.getByRole('textbox', { name: 'What Deliveroo charged for November' })).toHaveValue('1200')
        expect(screen.getByText('30.00%')).toBeInTheDocument()
        expect(screen.getByText('€4,000.00 taken')).toBeInTheDocument()
        expect(screen.getByText('Type what it charged for November. 0 if nothing.')).toBeInTheDocument()
        expect(screen.getByText(/Type what each platform charged for November/)).toBeInTheDocument()
        expect(screen.queryByText(/statement covers/)).toBeNull()
        expect(screen.getByText('Less third party delivery').closest('[class*="border-b"]')).toHaveTextContent('€1,200.00')
    })

    it('saves a nought typed for a platform never typed', async () => {
        const onSave = vi.fn()
        draw({
            month: 'November',
            canEdit: true,
            onSaveDelivery: onSave,
            rows: [{ platform: justEat, amount: null, taken: 2000, rate: null, typed: false }],
            section: { items: [] },
            figures: { net: 60000, deliveryTotal: 0, standing: 0 },
        })
        const box = screen.getByRole('textbox', { name: 'What Just Eat charged for November' })
        fireEvent.change(box, { target: { value: '0' } })
        fireEvent.blur(box)
        await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith(justEat, 0))
    })

    // A month's lines start untyped, and nought is an answer: it used to look
    // like no change and never save, so the month stayed held for it.
    it('saves a nought typed into a line never typed', async () => {
        const onSave = vi.fn()
        draw({
            rows: [],
            month: 'November',
            canEdit: true,
            onSaveOverhead: onSave,
            section: { items: [item('o9', 'Royalty', null, null)] },
            figures: { net: 60000, deliveryTotal: 0, standing: 0 },
        })
        const box = screen.getByRole('textbox', { name: 'Royalty' })
        fireEvent.change(box, { target: { value: '0' } })
        fireEvent.blur(box)
        await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith('o9', 0))
    })
})
