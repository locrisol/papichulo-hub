// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import ReportComments from '@/components/reports/ReportComments'

vi.mock('@/components/reports/useRemoveCard', () => ({ useRemoveCard: () => () => {} }))

const items = [
    { id: 'a', kind: 'comment', note: 'Food is up because of the chicken price', sort_order: 0 },
    { id: 'b', kind: 'comment', note: 'Two catering jobs on Thursday', sort_order: 1 },
]

function draw(over = {}) {
    return render(
        <ReportComments items={items} canEdit={false} onAdd={() => {}} onSave={() => {}} onRemove={() => {}} {...over} />,
    )
}

// Comments were being missed in the cream of the page (his, 29 November 2026):
// each one is a red card with the word Comment over it, where it was written.
describe('ReportComments', () => {
    it('draws each comment on a red card that says Comment', () => {
        draw()
        for (const item of items) {
            const card = screen.getByText(item.note).closest('.bg-red-50')
            expect(card).not.toBeNull()
            expect(card.textContent).toContain('Comment')
        }
        expect(screen.getAllByText('Comment')).toHaveLength(2)
    })

    // Each card says Comment itself, so the heading over them is only there
    // for whoever is writing.
    it('leaves out the heading over them when nobody can write', () => {
        draw({ label: 'Notes' })
        expect(screen.queryByText('Notes')).toBeNull()
    })

    it('draws nothing for a reader when there is nothing written', () => {
        const { container } = draw({ items: [] })
        expect(container.innerHTML).toBe('')
    })
})
