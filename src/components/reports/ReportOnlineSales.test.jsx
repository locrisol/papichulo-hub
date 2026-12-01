// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ReportOnlineSales from './ReportOnlineSales'

// His, 7 October: a platform with nothing to add says so, or the report waits.

vi.mock('@/components/reports/useRemoveCard', () => ({ useRemoveCard: () => vi.fn() }))

const deliveroo = { id: 'p1', name: 'Deliveroo' }

function draw(items = [], canEdit = true) {
    const handlers = {
        onSaveRating: vi.fn(), onSaveNothing: vi.fn(), onAddReview: vi.fn(), onAddRefund: vi.fn(),
        onSaveItem: vi.fn(), onRemoveItem: vi.fn(),
    }
    render(<ReportOnlineSales section={{ items }} platforms={[deliveroo]} taken={{ p1: 500 }} canEdit={canEdit} handlers={handlers} />)
    return handlers
}

describe('no reviews and no refunds', () => {
    it('offers both while there are none, and saves the press for that platform', () => {
        const handlers = draw()
        fireEvent.click(screen.getByRole('switch', { name: /No reviews this week/ }))
        expect(handlers.onSaveNothing).toHaveBeenCalledWith(deliveroo, 'reviews', true)
        fireEvent.click(screen.getByRole('switch', { name: /No refunds this week/ }))
        expect(handlers.onSaveNothing).toHaveBeenCalledWith(deliveroo, 'refunds', true)
    })

    it('shows a press as made, and takes it back', () => {
        const handlers = draw([{ id: 'r', kind: 'rating', key: 'p1', amount: 4.6, meta: { none: { reviews: true } } }])
        const pressed = screen.getByRole('switch', { name: /No reviews this week/ })
        expect(pressed).toHaveAttribute('aria-checked', 'true')
        fireEvent.click(pressed)
        expect(handlers.onSaveNothing).toHaveBeenCalledWith(deliveroo, 'reviews', false)
    })

    it('is not offered once one is entered', () => {
        draw([{ id: 'v', kind: 'review', key: 'p1', meta: { stars: 5, count: 1 } }])
        expect(screen.queryByRole('switch', { name: /No reviews this week/ })).not.toBeInTheDocument()
    })
})

// The monthly report (his, 16 November 2026; a calendar month from 1 December): the same blocks, read only, each
// review and refund of the weeks it owns on its own line.
describe('a month', () => {
    const items = [
        { id: 'r', kind: 'rating', key: 'p1', amount: 4.7, carried_from: 4.4 },
        { id: 'a', kind: 'review', key: 'p1', meta: { stars: 5, count: 3 }, note: '' },
        { id: 'b', kind: 'review', key: 'p1', meta: { stars: 2, count: 1 }, note: 'Cold chips' },
    ]

    it('lists each review on its own line and says how the rating moved over the month', () => {
        render(<ReportOnlineSales section={{ items }} platforms={[deliveroo]} taken={{ p1: 500 }} canEdit={false} month="November" />)
        expect(screen.getByText('× 3')).toBeInTheDocument()
        expect(screen.getByText('× 1')).toBeInTheDocument()
        expect(screen.getByText('Cold chips')).toBeInTheDocument()
        expect(screen.getByText(/up from 4\.4/)).toHaveTextContent('over November')
        expect(screen.getByText('None in November.')).toBeInTheDocument()
    })

    it('asks for nothing: no comment wanted, no buttons, nothing about a week', () => {
        render(<ReportOnlineSales section={{ items }} platforms={[deliveroo]} taken={{ p1: 500 }} canEdit={false} month="November" />)
        expect(screen.queryByText('needs a comment')).not.toBeInTheDocument()
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
        expect(document.body.textContent).not.toMatch(/this week|last week/)
    })
})
