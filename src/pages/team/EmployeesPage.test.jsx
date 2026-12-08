// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { screen, within, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithRouter, tableOf } from '@/test/helpers'

// A super admin setting up the team at Point Campus. The rules let a super
// admin read every account, so what the picker offers is down to the page.

const USERS = [
    { id: 'u1', full_name: 'Maria', role: 'employee', restaurant_id: 'r1', is_active: true },
    { id: 'u2', full_name: 'Ana', role: 'employee', restaurant_id: 'r2', is_active: true },
    { id: 'u3', full_name: 'Bruno', role: 'store_manager', restaurant_id: 'r2', is_active: true },
]

const db = { from: vi.fn(table => tableOf(table === 'users' ? USERS : [])) }

vi.mock('@/lib/supabase', () => ({ supabase: new Proxy({}, { get: (_, k) => db[k] }) }))
vi.mock('@/context/auth', () => ({
    useAuth: () => ({ user: { id: 'me', role: 'super_admin', restaurant_id: 'r1' } }),
}))
vi.mock('@/context/confirm', () => ({ useConfirm: () => () => Promise.resolve(true) }))
vi.mock('@/context/restaurant', () => ({
    useRestaurant: () => ({ activeRestaurant: { id: 'r1', name: 'Point Campus' } }),
}))

const { default: EmployeesPage } = await import('./EmployeesPage')

describe('linking somebody to an account', () => {
    // Picking one from the other restaurant either failed, because they were
    // already linked there, or linked a person here to a login there, whose
    // My shifts then read one restaurant's roster under the other's notes.
    it('offers only the accounts at the restaurant being worked on', async () => {
        renderWithRouter(<EmployeesPage />)
        await userEvent.click(await screen.findByRole('button', { name: 'Add someone' }))

        expect(screen.getByRole('option', { name: 'Maria (Employee)' })).toBeInTheDocument()
        expect(screen.queryByRole('option', { name: 'Ana (Employee)' })).not.toBeInTheDocument()
        expect(screen.queryByRole('option', { name: 'Bruno (Store manager)' })).not.toBeInTheDocument()
    })
})

// His ask of 1 December 2026. A renewal came through and putting the new
// permission in took three edits by hand, one of which (the OREG number) never
// actually happened.
describe('a new permission after a renewal', () => {
    const team = db.from
    // Cleaned up here as well as in the setup file. Without it the fourth test
    // found the earlier pages still in the document (five of them on 5
    // December 2026) and picked up a dialog left open by the one before.
    afterEach(() => { cleanup(); db.from = team })

    const ANA = {
        id: 'e1', restaurant_id: 'r1', full_name: 'Ana', sort_order: 0, started_on: '2025-09-01',
        work_permission: 'stamp2', work_permission_expires: '2026-09-18',
        permission_renewal_applied: '2026-08-25', permission_renewal_reference: 'OREG2026000000000',
    }

    function withTeam(rows) {
        const writes = []
        db.from = vi.fn(table => {
            if (table === 'users') return tableOf(USERS)
            const chain = tableOf(table === 'employees' ? rows : [])
            chain.update = vi.fn(payload => { writes.push(payload); return chain })
            return chain
        })
        return writes
    }

    async function editAna() {
        renderWithRouter(<EmployeesPage />)
        await userEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0])
        return screen.getByRole('dialog', { name: 'Ana' })
    }

    it('puts the new expiry in and takes the renewal date and OREG number off in one save', async () => {
        const writes = withTeam([ANA])
        const dialog = await editAna()

        await userEvent.click(within(dialog).getByRole('button', { name: 'New permission arrived' }))
        expect(within(dialog).getByText(/The renewal applied for on .* and its OREG number come off/)).toBeInTheDocument()
        expect(within(dialog).queryByText('Renewal applied for on')).not.toBeInTheDocument()
        expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()

        await userEvent.type(within(dialog).getByLabelText('New permission expires'), '2028-09-20')
        // Typing the new expiry does not bring an empty renewal box back.
        expect(within(dialog).queryByText('Renewal applied for on')).not.toBeInTheDocument()
        await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

        expect(writes).toHaveLength(1)
        expect(writes[0]).toMatchObject({
            work_permission: 'stamp2',
            work_permission_expires: '2028-09-20',
            permission_renewal_applied: null,
            permission_renewal_reference: null,
        })
    })

    // His answer of 5 December 2026: usually the same stamp, but the button
    // has to allow for a new one.
    it('opens the stamp too, on the old one, and saves a new one', async () => {
        const writes = withTeam([ANA])
        const dialog = await editAna()
        expect(within(dialog).getByLabelText('Permission, locked')).toHaveValue('Stamp 2 (student)')

        await userEvent.click(within(dialog).getByRole('button', { name: 'New permission arrived' }))
        const stamp = within(dialog).getByLabelText('Permission')
        expect(stamp).toHaveValue('stamp2')
        await userEvent.selectOptions(stamp, 'stamp1g')
        expect(within(dialog).getByText('Was Stamp 2 (student).')).toBeInTheDocument()
        await userEvent.type(within(dialog).getByLabelText('New permission expires'), '2028-09-20')
        await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

        expect(writes).toHaveLength(1)
        expect(writes[0]).toMatchObject({ work_permission: 'stamp1g', work_permission_expires: '2028-09-20' })
    })

    it('will not save a new expiry before the old one', async () => {
        const writes = withTeam([ANA])
        const dialog = await editAna()

        await userEvent.click(within(dialog).getByRole('button', { name: 'New permission arrived' }))
        await userEvent.type(within(dialog).getByLabelText('New permission expires'), '2026-09-01')

        expect(within(dialog).getByText(/has to run past the old one's expiry/)).toBeInTheDocument()
        expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
        expect(writes).toHaveLength(0)
    })

    it('puts the renewal back, locked, on Not yet', async () => {
        withTeam([ANA])
        const dialog = await editAna()

        await userEvent.click(within(dialog).getByRole('button', { name: 'New permission arrived' }))
        await userEvent.selectOptions(within(dialog).getByLabelText('Permission'), 'stamp1g')
        await userEvent.type(within(dialog).getByLabelText('New permission expires'), '2028-09-20')
        await userEvent.click(within(dialog).getByRole('button', { name: 'Not yet' }))

        expect(within(dialog).getByLabelText('Permission, locked')).toHaveValue('Stamp 2 (student)')
        expect(within(dialog).getByLabelText('Permission expiry, locked')).toHaveValue('18/09/2026')
        expect(within(dialog).getByLabelText('Renewal date, locked')).toHaveValue('25/08/2026')
        expect(within(dialog).getByLabelText('Application reference, locked')).toHaveValue('OREG2026000000000')
        expect(within(dialog).getByRole('button', { name: 'New permission arrived' })).toBeInTheDocument()
    })

    it('is not offered to somebody with no renewal on file', async () => {
        withTeam([{ ...ANA, permission_renewal_applied: null, permission_renewal_reference: null }])
        const dialog = await editAna()
        expect(within(dialog).queryByRole('button', { name: 'New permission arrived' })).not.toBeInTheDocument()
    })
})
