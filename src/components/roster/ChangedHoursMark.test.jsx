// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import ChangedHoursMark from './ChangedHoursMark'

describe('the diamond for different hours', () => {
    it('is a drawn shape that says what it means', () => {
        render(<ChangedHoursMark />)
        expect(screen.getByRole('img', { name: 'Different hours' })).toBeInTheDocument()
    })

    it('stays quiet when the words are already beside it', () => {
        const { container } = render(<ChangedHoursMark decorative />)
        expect(screen.queryByRole('img')).not.toBeInTheDocument()
        expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    })
})
