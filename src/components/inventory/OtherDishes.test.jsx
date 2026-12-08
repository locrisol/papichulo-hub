// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OtherDishes from './OtherDishes'

// The Other dishes bar on its own: what it lists, what Select all ticks and
// what a ticked dish says. The page owns the ticks, so this holds them the way
// the page does.

const ROWS = [
    { id: 'k1', dishId: 'd1', dishName: 'Bean Burrito', categoryId: 'c1', categoryName: 'Burritos', quantity: 0.05, choiceGroup: null },
    { id: 'k2', dishId: 'd2', dishName: 'Chicken Burrito', categoryId: 'c1', categoryName: 'Burritos', quantity: 0.075, choiceGroup: null },
    { id: 'k3', dishId: 'd3', dishName: 'Nachos', categoryId: 'c2', categoryName: 'Sides', quantity: 0.09, choiceGroup: 'Topping' },
]
const USES = { rows: ROWS, notMeasured: [], offMenu: 0, recipes: [] }
const THIS = {
    name: 'Beef Burrito', quantity: 0.06,
    move: {
        before: { cost: 2.95, margin: 6, marginPct: 63.1 },
        after: { cost: 3.05, margin: 6.5, marginPct: 64.2 },
    },
}

function Holder({ uses = USES, quantity = 0.075, startTicked = [], moveOf, onTick }) {
    const [ticked, setTicked] = useState(new Set(startTicked))
    return (
        <OtherDishes
            unit="KG"
            quantity={quantity}
            thisDish={THIS}
            uses={uses}
            ticked={ticked}
            onTick={next => { setTicked(next); onTick?.(next) }}
            moveOf={moveOf || (() => THIS.move)}
            restaurantName="Point Campus"
        />
    )
}

const openBar = me => me.click(screen.getByRole('button', { name: /Other dishes/ }))

describe('the Other dishes bar, closed', () => {
    it('says how many dishes and what amounts they have, and lists nothing', () => {
        render(<Holder />)
        expect(screen.getByText('3 more dishes, 50 g to 90 g')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Other dishes/ })).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByText('Chicken Burrito')).toBeNull()
    })

    it('counts dishes and not rows', () => {
        const twice = [...ROWS, { ...ROWS[0], id: 'k4', choiceGroup: 'Side', quantity: 0.04 }]
        render(<Holder uses={{ ...USES, rows: twice }} />)
        expect(screen.getByText('3 more dishes, 40 g to 90 g')).toBeInTheDocument()
    })

    it('draws nothing when no other dish can be offered', () => {
        const { container } = render(<Holder uses={{ ...USES, rows: [] }} />)
        expect(container).toBeEmptyDOMElement()
    })
})

describe('the Other dishes bar, open', () => {
    it('has this dish first, ticked and locked, with its before and after', async () => {
        const me = userEvent.setup()
        render(<Holder />)
        await openBar(me)

        const mine = screen.getByRole('checkbox', { name: 'Beef Burrito (this dish)' })
        expect(mine).toBeChecked()
        expect(mine).toBeDisabled()
        const line = screen.getAllByText(/to 75 g/)[0].parentElement.textContent
        expect(line).toContain('€2.95 to €3.05')
        expect(line).toContain('63.1% to 64.2%')
    })

    it('says what is about to happen and who pays for what', async () => {
        const me = userEvent.setup()
        render(<Holder />)
        await openBar(me)
        expect(screen.getByText(/Tick the dishes that should have 75 g as well\. The rest keep their amount\./)).toBeInTheDocument()
        expect(screen.getByText(/Amounts are the same at every restaurant; costs are at Point Campus\./)).toBeInTheDocument()
    })

    it('groups by category, with each dish\'s amount and the choice it is an option of', async () => {
        const me = userEvent.setup()
        render(<Holder />)
        await openBar(me)
        expect(screen.getByText('Burritos')).toBeInTheDocument()
        expect(screen.getByText('Sides')).toBeInTheDocument()
        expect(screen.getByText('50 g')).toBeInTheDocument()
        expect(screen.getByText('90 g')).toBeInTheDocument()
        expect(screen.getByText('Topping')).toBeInTheDocument()
    })

    it('shows a dish already at the amount ticked, greyed and locked', async () => {
        const me = userEvent.setup()
        render(<Holder />)
        await openBar(me)
        const already = screen.getByRole('checkbox', { name: 'Chicken Burrito' })
        expect(already).toBeChecked()
        expect(already).toBeDisabled()
        expect(screen.getByText('Already 75 g')).toBeInTheDocument()
    })

    it('says nothing about cost until a dish is ticked', async () => {
        const me = userEvent.setup()
        render(<Holder />)
        await openBar(me)
        // Only this dish has one.
        expect(screen.getAllByText(/cost €/)).toHaveLength(1)
        await me.click(screen.getByRole('checkbox', { name: 'Bean Burrito' }))
        expect(screen.getAllByText(/cost €/)).toHaveLength(2)
    })

    it('colours the margin after, red below 60 and amber from 60 to 65', async () => {
        const me = userEvent.setup()
        render(<Holder startTicked={['k1']} moveOf={() => ({
            before: { cost: 4, margin: 4, marginPct: 50 },
            after: { cost: 3.9, margin: 4.1, marginPct: 56 },
        })} />)
        await openBar(me)
        expect(screen.getByText('56.0%')).toHaveClass('text-red-600')
        expect(screen.getByText('64.2%')).toHaveClass('text-amber-700')
    })

    it('gives this dish no before and after once it already has the amount', async () => {
        const me = userEvent.setup()
        render(<Holder quantity={0.06} />)
        await openBar(me)
        const mine = screen.getByRole('checkbox', { name: 'Beef Burrito (this dish)' }).parentElement
        expect(mine).toHaveTextContent('60 g')
        expect(mine).not.toHaveTextContent(/cost/)
    })

    it('keeps the amount beside a long name, on the right', async () => {
        const me = userEvent.setup()
        render(<Holder />)
        await openBar(me)
        const amount = screen.getByText('50 g')
        expect(amount).toHaveClass('shrink-0')
        expect(amount.parentElement).not.toHaveClass('flex-wrap')
    })

    it('locks every tick while it saves', async () => {
        const me = userEvent.setup()
        render(<OtherDishes
            unit="KG" quantity={0.075} thisDish={THIS} uses={USES} ticked={new Set(['k1'])}
            onTick={() => {}} moveOf={() => THIS.move} restaurantName="Point Campus" saving
        />)
        await openBar(me)
        expect(screen.getByRole('checkbox', { name: 'Bean Burrito' })).toBeDisabled()
        expect(screen.getByRole('button', { name: 'Select all' })).toBeDisabled()
    })

    it('says so when a dish has no cost to show', async () => {
        const me = userEvent.setup()
        render(<Holder startTicked={['k1']} moveOf={() => ({
            before: { cost: null, margin: null, marginPct: null },
            after: { cost: null, margin: null, marginPct: null },
        })} />)
        await openBar(me)
        expect(screen.getByText(/no cost at Point Campus/)).toBeInTheDocument()
    })
})

describe('Select all', () => {
    it('ticks only the dishes that would change, and then reads Clear all', async () => {
        const me = userEvent.setup()
        const onTick = vi.fn()
        render(<Holder onTick={onTick} />)
        await openBar(me)
        await me.click(screen.getByRole('button', { name: 'Select all' }))

        // Chicken Burrito is already at 75 g, so it is not one of the ticks.
        expect([...onTick.mock.calls.at(-1)[0]].sort()).toEqual(['k1', 'k3'])
        expect(screen.getByRole('button', { name: 'Clear all' })).toBeInTheDocument()
    })

    it('clears them again', async () => {
        const me = userEvent.setup()
        const onTick = vi.fn()
        render(<Holder startTicked={['k1', 'k3']} onTick={onTick} />)
        await openBar(me)
        await me.click(screen.getByRole('button', { name: 'Clear all' }))
        expect(onTick.mock.calls.at(-1)[0].size).toBe(0)
    })

    it('clears a tick on a dish that has since come to the amount, too', async () => {
        const me = userEvent.setup()
        const onTick = vi.fn()
        // Chicken Burrito ticked at another amount, now already at 75 g.
        render(<Holder startTicked={['k1', 'k2', 'k3']} onTick={onTick} />)
        await openBar(me)
        await me.click(screen.getByRole('button', { name: 'Clear all' }))
        expect(onTick.mock.calls.at(-1)[0].size).toBe(0)
    })

    it('is off when every dish is already at the amount', async () => {
        const me = userEvent.setup()
        render(<Holder uses={{ ...USES, rows: [ROWS[1]] }} />)
        await openBar(me)
        expect(screen.getByRole('button', { name: 'Select all' })).toBeDisabled()
    })
})

describe('before an amount is typed', () => {
    it('asks for it and ticks nothing', async () => {
        const me = userEvent.setup()
        render(<Holder quantity={null} />)
        await openBar(me)
        expect(screen.getByText(/Type the new amount above first/)).toBeInTheDocument()
        expect(screen.getByRole('checkbox', { name: 'Bean Burrito' })).toBeDisabled()
        expect(screen.getByRole('button', { name: 'Select all' })).toBeDisabled()
    })
})

describe('the lines under the list', () => {
    const uses = { ...USES, notMeasured: ['Quesadilla'], offMenu: 2, recipes: ['Refried Beans'] }

    it('says each one that is true', async () => {
        const me = userEvent.setup()
        render(<Holder uses={uses} />)
        await openBar(me)
        expect(screen.getByText('Used but not measured on Quesadilla, so it is left as it is.')).toBeInTheDocument()
        expect(screen.getByText('Also on 2 dishes that are off the menu. They keep their amounts.')).toBeInTheDocument()
        expect(screen.getByText(/Also in the recipe for Refried Beans\. A recipe is made by the batch/)).toBeInTheDocument()
    })

    it('says none of them when none is true', async () => {
        const me = userEvent.setup()
        render(<Holder />)
        await openBar(me)
        expect(screen.queryByText(/not measured/)).toBeNull()
        expect(screen.queryByText(/off the menu/)).toBeNull()
        expect(screen.queryByText(/recipe/)).toBeNull()
    })
})
