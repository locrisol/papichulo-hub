// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { personWeek } from '@/lib/timesheet'
import TimesheetPhone from '@/components/timesheet/TimesheetPhone'

const WEEK = '2026-10-25'          // Sunday
const DATES = ['2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31']
const aoife = { id: 'e1', full_name: 'Aoife', hourly_rate: 16.5 }
const holiday = {
    id: 'a1', employee_id: 'e1', kind: 'holiday', status: 'approved', starts_on: '2026-10-27', ends_on: '2026-10-27',
}

function phone(holidayRows = []) {
    const rows = [personWeek({
        person: aoife, weekStart: WEEK, absences: [holiday], holidayRows, restaurantRate: 15, today: '2026-11-02',
    })]
    render(<TimesheetPhone rows={rows} dates={DATES} onOpenDay={vi.fn()} />)
}

describe('a holiday on a phone', () => {
    it('says while the week has no hours, on the row and on the day', () => {
        phone()
        expect(screen.getByText('no hours yet')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Holiday, no hours yet$/ })).toBeInTheDocument()
    })

    it('says nothing once they are in, 0 included', () => {
        phone([{ employee_id: 'e1', week_start: WEEK, hours: 0 }])
        expect(screen.queryByText('no hours yet')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Holiday$/ })).toBeInTheDocument()
    })
})
