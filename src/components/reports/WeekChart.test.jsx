// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import WeekChart from '@/components/reports/WeekChart'
import PageChart from '@/components/reports/PageChart'
import { chartSpecs, OTHER_SUPPLIERS } from '@/lib/reportCharts'

afterEach(cleanup)

// The spent with each supplier chart: one stacked bar a week.
const suppliers = [
    { id: 'a', key: 'sp_a', label: 'Sysco' },
    { id: 'b', key: 'sp_b', label: 'Deli Meats' },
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
        expect(fills.filter(f => f === '#2060AF')).toHaveLength(2)
        expect(fills.filter(f => f === '#D1312B')).toHaveLength(1)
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

// Eight suppliers over twenty weeks. Sysco, Deli Meats, Henderson and Conaty wear
// their own colours, Cullen and Sherpack take the purple and teal, and the rest
// are in Other, which the legend and the tooltip have to explain.
describe('WeekChart, Other and the range', () => {
    const names = ['Sysco', 'Deli Meats', 'Henderson', 'Cullen', 'BWG', 'Sherpack', 'Conaty', 'Keelings']
    const pool = names.map((label, i) => ({ id: `s${i}`, key: `sp_s${i}`, label }))
    const weekRows = Array.from({ length: 20 }, (_, i) => {
        const d = new Date(Date.UTC(2026, 6, 5) + i * 7 * 86400000).toISOString().slice(0, 10)
        const row = { week: d, spendTotal: 0 }
        pool.forEach((s, n) => {
            // BWG (4) only buys in the first weeks; Conaty and Keelings only in the last.
            const on = n === 4 ? i < 5 : n >= 6 ? i >= 17 : true
            row[s.key] = on ? (8 - n) * 100 : 0
            row.spendTotal += row[s.key]
        })
        return row
    })
    const spec = chartSpecs({ suppliers: pool }).suppliers

    it('names who is in Other, with the euro and the share, before the total', () => {
        // Over the 20 weeks BWG and Keelings are the two smallest ordinary
        // suppliers, so they are in Other. BWG bought nothing in this week.
        const { container } = render(<WeekChart rows={weekRows} {...spec} />)
        fireEvent.mouseMove(container.querySelector('svg').parentElement, { clientX: 100000 })
        const other = screen.getAllByText('Other').map(el => el.closest('p')).find(Boolean)
        const parts = [screen.getByText('Keelings').closest('p')]
        // The week: 800 + 700 + 600 + 500 + 300 + Conaty 200 + Keelings 100 = 3,200.
        expect(parts[0]).toHaveTextContent('€100.00')
        expect(parts[0]).toHaveTextContent('3.1%')
        expect(other).toHaveTextContent('€100.00')
        expect(other.nextElementSibling).toBe(parts[0])
        const all = screen.getByText('All suppliers').closest('p')
        // Top of the bar first, so Other and its names come ahead of the rest, and the total is last.
        expect(all.parentElement.lastElementChild).toBe(all)
        expect(all).toHaveTextContent('€3,200.00')
    })

    it('shows Other in the legend only when it is in the weeks shown', () => {
        render(<WeekChart rows={weekRows} {...spec} />)
        expect(screen.getAllByText('Other').length).toBeGreaterThan(0)
        cleanup()
        // Five suppliers, none left over, has none.
        const five = pool.filter((_, i) => [0, 1, 2, 3, 5].includes(i))
        const rows5 = weekRows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !['sp_s4', 'sp_s6', 'sp_s7'].includes(k))))
        render(<WeekChart rows={rows5} {...chartSpecs({ suppliers: five }).suppliers} />)
        expect(screen.queryByText('Other')).toBeNull()
    })

    it('gives a supplier absent from the range no legend entry, and Conaty one in every range', () => {
        render(<WeekChart rows={weekRows} {...spec} />)
        // Twelve months holds all 20 weeks: BWG bought, but is third among the
        // ordinary suppliers, so it is inside Other and has no entry of its own.
        expect(screen.getByText('Conaty')).toBeInTheDocument()
        expect(screen.queryByText('BWG')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: /3m|3 months/ }))
        // Three months is the last 13 weeks (7 to 19): BWG bought in weeks 0 to 4 only.
        expect(screen.getByText('Conaty')).toBeInTheDocument()
        expect(screen.queryByText('BWG')).toBeNull()
        expect(screen.queryByText('Keelings')).toBeNull()
        expect(screen.getByText('Other')).toBeInTheDocument()
    })

    it('still names who is in Other when a credit cancels a bill inside it to nothing', () => {
        const zero = weekRows.map(r => ({ ...r, sp_s4: 40, sp_s7: -40, spendTotal: r.spendTotal - r.sp_s4 - r.sp_s7 }))
        const { container } = render(<WeekChart rows={zero} {...spec} />)
        fireEvent.mouseMove(container.querySelector('svg').parentElement, { clientX: 100000 })
        expect(screen.getByText('BWG').closest('p')).toHaveTextContent('€40.00')
        expect(screen.getByText('Keelings').closest('p')).toHaveTextContent('-€40.00')
    })

    it('paints the fixed suppliers, the two others and Other in their colours', () => {
        const { container } = render(<WeekChart rows={weekRows} {...spec} />)
        const fills = new Set([...container.querySelectorAll('svg rect')].map(r => r.getAttribute('fill')))
        for (const c of ['#2060AF', '#D1312B', '#2E7C34', '#D97800', '#7B3D7E', '#008C8F']) expect(fills).toContain(c)
    })

    it('paints Other in its own colour', () => {
        const { container } = render(<WeekChart rows={weekRows} {...spec} />)
        const fills = [...container.querySelectorAll('svg rect')].map(r => r.getAttribute('fill'))
        expect(fills).toContain(OTHER_SUPPLIERS.colour)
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
