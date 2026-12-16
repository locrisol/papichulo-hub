// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import WeekChart from '@/components/reports/WeekChart'
import PageChart from '@/components/reports/PageChart'
import { chartSpecs } from '@/lib/reportCharts'

afterEach(cleanup)

// The spent with each supplier chart: one stacked bar a week.
const suppliers = [
    { id: 'a', key: 'sp_a', label: 'Sysco', colour: '#1F4E5F' },
    { id: 'b', key: 'sp_b', label: 'Deli Meats', colour: '#BC552B' },
]
const rows = [
    { week: '2026-11-22', sp_a: 3000, sp_b: 1000, spendTotal: 4000 },
    { week: '2026-11-29', sp_a: 2000, sp_b: 0, spendTotal: 2000 },
]

describe('WeekChart as stacked bars', () => {
    const spec = chartSpecs({ suppliers }).suppliers

    it('draws a block per supplier that was paid, in the supplier colours, and a legend', () => {
        const { container } = render(<WeekChart rows={rows} {...spec} />)
        const fills = [...container.querySelectorAll('svg rect')].map(r => r.getAttribute('fill'))
        expect(fills.filter(f => f === '#1F4E5F')).toHaveLength(2)
        expect(fills.filter(f => f === '#BC552B')).toHaveLength(1)
        expect(screen.getByText('Sysco')).toBeInTheDocument()
        expect(screen.getByText('Deli Meats')).toBeInTheDocument()
    })

    it('says the euro and the share of the week on hover, biggest block last in the list', () => {
        const { container } = render(<WeekChart rows={rows} {...spec} />)
        fireEvent.mouseMove(container.querySelector('svg').parentElement, { clientX: 0 })
        expect(screen.getByText(/Week of/)).toBeInTheDocument()
        expect(screen.getByText('€3,000.00')).toBeInTheDocument()
        expect(screen.getByText('75.0%')).toBeInTheDocument()
        expect(screen.getByText('€1,000.00')).toBeInTheDocument()
        expect(screen.getByText('25.0%')).toBeInTheDocument()
    })

    it('ends the hover with the week\'s whole bill, under a rule', () => {
        const { container } = render(<WeekChart rows={rows} {...spec} />)
        fireEvent.mouseMove(container.querySelector('svg').parentElement, { clientX: 0 })
        const all = screen.getByText('All suppliers').closest('p')
        expect(all).toHaveClass('border-t')
        expect(all).toHaveTextContent('€4,000.00')
        expect(all.parentElement.lastElementChild).toBe(all)
    })

    it('has no such row on a chart that is not bars', () => {
        const { container } = render(<WeekChart rows={rows} {...chartSpecs().earnings} series={[{ key: 'sp_a', label: 'A', colour: '#000' }]} />)
        fireEvent.mouseMove(container.querySelector('svg').parentElement, { clientX: 0 })
        expect(screen.queryByText('All suppliers')).toBeNull()
    })
})

describe('PageChart for the supplier chart', () => {
    it('puts the title above the legend', () => {
        render(<PageChart spec={chartSpecs({ suppliers }).suppliers} rows={rows} />)
        expect(screen.getByText('Spent with each supplier')).toBeInTheDocument()
    })

    it('shows nothing in a year with no invoices', () => {
        const { container } = render(<PageChart spec={chartSpecs({ suppliers: [] }).suppliers} rows={rows} />)
        expect(container).toBeEmptyDOMElement()
    })
})
