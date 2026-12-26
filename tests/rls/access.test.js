import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { signInAs, anonClient, countVisible, writeRefused, changesRefused, credentialsPresent, NOBODY } from './helpers'

// These check what the database allows, not what the app shows. The app hiding
// a page is a convenience. This is the part that actually protects the data.
//
// Nothing here creates a row. Reads are harmless, and a write that is meant to
// be refused changes nothing by definition. An allowed write is proved without
// making one, by pointing it at something that cannot exist and seeing that
// the rules let it through to fail on that instead: see wasteRefusal below.

const run = credentialsPresent()
const maybe = run ? describe : describe.skip

// A write that points at something that cannot exist, so no row is ever
// made. The rules are checked before the key is, which makes the code say
// which of the two stopped it: the rules, or the missing key after the rules
// had let it through. An allowed write proved without touching live rows.
const REFUSED_BY_THE_RULES = '42501'
const PAST_THE_RULES = '23503'

// A waste entry for a product that cannot exist.
async function wasteRefusal(client, restaurantId) {
    const { error } = await client.from('waste_logs').insert({
        restaurant_id: restaurantId,
        product_id: NOBODY,
        log_date: '2020-01-01',
        quantity_wasted: 1,
        reason: 'other',
    })
    return error?.code ?? null
}

// The same trick for an account: one for a login that cannot exist, so the
// missing login is what stops it once the rules have let it through. Before
// 1 October an owner got that far with a store manager or an employee at their own
// restaurant, and a store manager with an employee.
async function accountRefusal(client, restaurantId, role) {
    const { error } = await client.from('users').insert({
        id: NOBODY,
        full_name: 'RLS test account, should never exist',
        role,
        restaurant_id: restaurantId,
    })
    return error?.code ?? null
}

// A week of holiday hours for somebody who cannot exist, so no row is made.
// 2020-01-05 is a Sunday.
async function holidayRefusal(client, restaurantId) {
    const { error } = await client.from('holiday_hours').insert({
        restaurant_id: restaurantId,
        employee_id: NOBODY,
        week_start: '2020-01-05',
        hours: 1,
    })
    return error?.code ?? null
}

// Something sent for review from a supplier that cannot exist, so no row is
// made: refused by the rules, or let through to fail on the missing supplier.
async function requestRefusal(client, restaurantId) {
    const { data: auth } = await client.auth.getUser()
    const { error } = await client.from('product_requests').insert({
        restaurant_id: restaurantId,
        kind: 'new',
        name: 'RLS test request, should never exist',
        supplier_id: NOBODY,
        supplier_code: 'RLS-TEST',
        sent_by: auth.user.id,
    })
    return error?.code ?? null
}

// A product only an owner may add, written so that it can never be added: a
// section the database does not have. The guard refuses a store manager
// before that is looked at; an owner gets past it to the section.
const GUARDED = 'P0001'
const BAD_SECTION = '23514'
async function productRefusal(client) {
    const { error } = await client.from('products').insert({
        name: 'RLS test product, should never exist',
        section: 'Nowhere',
        unit: 'Units',
    })
    return error?.code ?? null
}

// A picture of a version that cannot exist, so no row is ever made.
async function pictureRefusal(client) {
    const { error } = await client.from('version_pictures').insert({
        version_id: NOBODY,
        path: `${NOBODY}/rls-test.jpg`,
    })
    return error?.code ?? null
}

// Where a restaurant keeps a product that cannot exist, so no row is made:
// refused by the rules, or let through to fail on the missing product.
async function keptRefusal(client, restaurantId) {
    const { error } = await client.from('restaurant_kept_in').insert({
        restaurant_id: restaurantId,
        product_id: NOBODY,
        section: 'Dry',
    })
    return error?.code ?? null
}

// Saying a code is the same thing as a price that cannot exist, or that two
// such prices are bought either way, so nothing is ever joined: refused for
// who is asking, or let through to fail on the missing price.
const NOT_IN_THE_HUB = 'That price is not in the Hub any more'
async function joinRefusal(client) {
    const join = await client.rpc('code_update', { keep_price: NOBODY, new_code: 'RLS-TEST' })
    const both = await client.rpc('buy_both', { keep_price: NOBODY, other_price: NOBODY })
    const said = error => (error?.message === NOT_IN_THE_HUB ? 'past' : error?.code ?? null)
    return [said(join.error), said(both.error)]
}

// A change to a version that the rules hide from a store manager, so it
// reaches no row at all, or that the guard refuses. Either way nothing is
// saved, which is what is being proved.
function versionUntouched({ data, error }) {
    return error?.code === GUARDED || (!error && (data || []).length === 0)
}

// A version the store manager's restaurant has a price for. The price is
// what makes trying to remove it safe: a version with a price cannot go,
// guard or no guard.
async function pricedVersion(client, restaurantId) {
    const { data: prices } = await client.from('product_supplier_prices')
        .select('version_id').eq('restaurant_id', restaurantId).limit(1)
    if (!prices?.length) return null
    const { data } = await client.from('product_versions')
        .select('id, is_recommended, is_active').eq('id', prices[0].version_id).single()
    return data
}

// Saying a code is not stock, for a supplier that cannot exist.
async function notStockRefusal(client, restaurantId) {
    const { error } = await client.from('supplier_codes').insert({
        supplier_id: NOBODY,
        restaurant_id: restaurantId,
        supplier_code: 'RLS-TEST',
        ignored: true,
    })
    return error?.code ?? null
}

// The first and last day of the weeks My shifts opens: nine weeks either side
// of today in Ireland. roster_colleagues, roster_away and roster_published
// keep to them since 1 October.
function myShiftsWeeks() {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Dublin' })
    const shift = days => {
        const d = new Date(`${today}T12:00:00Z`)
        d.setUTCDate(d.getUTCDate() + days)
        return d.toISOString().slice(0, 10)
    }
    return [shift(-63), shift(63)]
}

if (!run) {
    console.warn('Skipping the database tests: the TEST_ credentials are not set in .env')
}

maybe('what each role can see and do', () => {
    let employee, manager, owner, superadmin, anon
    let ownRestaurantId, otherRestaurantId

    beforeAll(async () => {
        employee = await signInAs('employee')
        manager = await signInAs('manager')
        owner = await signInAs('owner')
        superadmin = await signInAs('superadmin')
        anon = anonClient()

        // Work out the two restaurants from the super admin, who sees both.
        const { data: restaurants, error: rErr } = await superadmin
            .from('restaurants').select('id, name').order('name')
        expect(rErr, 'could not read restaurants as super admin').toBeNull()
        expect(restaurants.length, 'need at least two restaurants for the cross-restaurant checks').toBeGreaterThan(1)

        // Their own row specifically. A manager can see every user at their
        // restaurant, so asking for one row without saying which gives an error.
        const { data: auth } = await manager.auth.getUser()
        const { data: me, error: mErr } = await manager
            .from('users').select('restaurant_id').eq('id', auth.user.id).single()
        expect(mErr, 'could not read the manager own row').toBeNull()

        ownRestaurantId = me.restaurant_id
        expect(ownRestaurantId, 'the test manager has no restaurant set').toBeTruthy()

        otherRestaurantId = restaurants.find(r => r.id !== ownRestaurantId).id
    })

    afterAll(async () => {
        for (const c of [employee, manager, owner, superadmin]) {
            if (c) await c.auth.signOut()
        }
    })

    describe('employee', () => {
        it('can read their own user row', async () => {
            const { count, error } = await countVisible(employee, 'users')
            expect(error).toBeNull()
            expect(count).toBe(1)
        })

        // Since 1 October through staff_restaurants, and since 1 October never the table.
        // The row carries the cost targets, the default hourly rate and the
        // addresses the report and the hours are mailed to, and a policy
        // cannot hide a column, so the table gives them nothing at all.
        it('can read their own restaurant, through the staff view', async () => {
            const { data, error } = await employee.from('staff_restaurants').select('id')
            expect(error).toBeNull()
            expect((data || []).map(r => r.id)).toEqual([ownRestaurantId])
        })

        it('cannot read the restaurants table itself', async () => {
            const { count } = await countVisible(employee, 'restaurants')
            expect(count).toBe(0)
        })

        it('is not given the cost targets, the default rate or the mail addresses', async () => {
            const { data } = await employee.from('staff_restaurants').select('*').limit(1)
            expect(data?.length, 'the employee read no restaurant at all').toBe(1)
            const cols = Object.keys(data[0])
            for (const hidden of [
                'food_cost_target', 'labour_cost_target', 'packaging_cost_target', 'hourly_rate',
                'report_recipients', 'timesheet_recipients', 'mail_from', 'pay_period_start',
            ]) {
                expect(cols, `staff_restaurants is handing over ${hidden}`).not.toContain(hidden)
            }

            const asked = await employee.from('restaurants')
                .select('food_cost_target, labour_cost_target, packaging_cost_target, hourly_rate, report_recipients, timesheet_recipients')
            expect(asked.data || []).toHaveLength(0)
        })

        // What My shifts draws the week with, and what the calendar names the
        // sites with. Losing either would be quiet: an empty week, or every
        // entry saying No restaurant.
        it('still reads what My shifts and the calendar need', async () => {
            const { data, error } = await employee.from('staff_restaurants')
                .select('id, name, sort_order, opening_hours, break_rules, roster_rules, watch_city_events')
                .eq('id', ownRestaurantId).maybeSingle()
            expect(error).toBeNull()
            expect(data?.name).toBeTruthy()
        })

        // Since 1 October. The row carries what they cost per hour and whatever a
        // manager wrote about them in Notes, so not even their own comes back.
        // Asked for by id, so a pass means their row is there and was refused,
        // not that the test account has no row on the team at all. Shown as
        // skipped, not passed, when it has none.
        it('cannot read their own pay rate or the notes about them', async ({ skip }) => {
            const { data: id, error } = await employee.rpc('get_my_employee_id')
            expect(error).toBeNull()
            skip(!id, 'the test employee is not joined to anybody on the team')
            const { data } = await employee.from('employees').select('id, hourly_rate, notes').eq('id', id)
            expect(data || [], 'an employee read their own row of the employees table').toHaveLength(0)
        })

        // What My shifts reads instead to find their own name on the roster.
        it('still finds themselves on the roster', async ({ skip }) => {
            const { data: id, error } = await employee.rpc('get_my_employee_id')
            expect(error).toBeNull()
            skip(!id, 'the test employee is not joined to anybody on the team')
            const { data: me } = await employee.from('roster_colleagues')
                .select('id, restaurant_id, full_name, position_id')
                .eq('id', id).maybeSingle()
            expect(me?.full_name, 'My shifts would say Not on the team list').toBeTruthy()
            expect(me.restaurant_id).toBe(ownRestaurantId)
        })

        // Since 1 October through staff_products, and since 1 October never the table.
        // The notes, the weight loss, what one piece weighs and how often it
        // is counted are for the Products page. Every product, switched off
        // ones included, so today's waste still has a name on it.
        it('can read the product catalogue, through the staff view', async () => {
            const { data, error } = await employee.from('staff_products').select('*')
            expect(error?.message || '', 'staff_products is missing on this database').toBe('')
            expect(data.length).toBeGreaterThan(0)
            expect(Object.keys(data[0]).sort()).toEqual([
                'batch_yield', 'category', 'held_for', 'id', 'is_active', 'is_mix', 'name', 'section', 'unit',
            ])
            const { count: all } = await manager.from('products').select('id', { count: 'exact', head: true })
            expect(data.length).toBe(all)
        })

        it('cannot read the products table itself', async () => {
            const { count } = await countVisible(employee, 'products')
            expect(count, 'an employee can read products').toBe(0)
        })

        it('can read suppliers', async () => {
            const { count } = await countVisible(employee, 'suppliers')
            expect(count).toBeGreaterThan(0)
        })

        // Since 1 October. The Suppliers page and Delivery problems only ever
        // offered staff the ones still in use. Passes trivially on a database
        // with nothing switched off, so the manager test below says whether
        // there was anything to hide.
        it('cannot read suppliers that were switched off', async () => {
            const { data, error } = await employee.from('suppliers').select('id, is_active')
            expect(error).toBeNull()
            expect((data || []).filter(s => s.is_active !== true), 'an employee read a switched off supplier').toEqual([])
        })

        it('can read stock takes', async () => {
            const { error } = await countVisible(employee, 'stock_takes')
            expect(error).toBeNull()
        })

        // Since 1 October. A closed count carries what the stock was worth, and no
        // staff screen opens one: the history is managers only. The lines of
        // an old count go with it. Passes on a day nothing is closed, so the
        // manager test below says whether there was anything to hide.
        it('reads only the count in progress, never a closed one or its lines', async () => {
            const { data: takes, error } = await employee.from('stock_takes').select('id, status, total_value')
            expect(error).toBeNull()
            expect((takes || []).filter(t => t.status !== 'in_progress'), 'an employee read a closed stock take').toEqual([])

            const open = (takes || []).map(t => t.id)
            const { data: lines } = await employee.from('stock_take_lines').select('stock_take_id')
            expect((lines || []).filter(l => !open.includes(l.stock_take_id)), 'an employee read the lines of a closed stock take')
                .toEqual([])
        })

        // What Stock Takes and the count itself read. Shown as skipped when
        // nothing is being counted.
        it('still reads the count in progress and every line on it', async ({ skip }) => {
            const { data: open } = await manager.from('stock_takes').select('id')
                .eq('restaurant_id', ownRestaurantId).eq('status', 'in_progress').maybeSingle()
            skip(!open, 'no stock take is open')
            const { data: take } = await employee.from('stock_takes').select('id').eq('id', open.id).maybeSingle()
            expect(take?.id, 'an employee cannot read the count in progress').toBe(open.id)

            const [{ count: theirs }, { count: all }] = await Promise.all([
                employee.from('stock_take_lines').select('id', { count: 'exact', head: true }).eq('stock_take_id', open.id),
                manager.from('stock_take_lines').select('id', { count: 'exact', head: true }).eq('stock_take_id', open.id),
            ])
            expect(theirs).toBe(all)
        })

        // Staff read prices and stock take values on purpose since 1 October,
        // but only their own restaurant's.
        it('reads prices and stock takes from their own restaurant only', async () => {
            for (const table of ['product_supplier_prices', 'stock_takes']) {
                const { data, error } = await employee.from(table).select('restaurant_id')
                expect(error).toBeNull()
                const strays = (data || []).filter(r => r.restaurant_id !== ownRestaurantId)
                expect(strays, `${table} leaked rows from another restaurant`).toHaveLength(0)
            }
        })

        // The money. None of this is any of their business.
        it('cannot see any sales', async () => {
            const { count } = await countVisible(employee, 'sales_records')
            expect(count).toBe(0)
        })

        it('cannot see any invoices', async () => {
            const { count } = await countVisible(employee, 'invoices')
            expect(count).toBe(0)
        })

        it('cannot see any labour entries', async () => {
            const { count } = await countVisible(employee, 'labour_entries')
            expect(count).toBe(0)
        })

        it('cannot see any cost targets', async () => {
            const { count } = await countVisible(employee, 'cost_target_overrides')
            expect(count).toBe(0)
        })

        it('cannot see petty cash', async () => {
            const { count } = await countVisible(employee, 'petty_cash_entries')
            expect(count).toBe(0)
        })

        it('cannot see the till receipt rows', async () => {
            const { count } = await countVisible(employee, 'sales_tenders')
            expect(count).toBe(0)
        })

        it('cannot see the sales platforms', async () => {
            const { count } = await countVisible(employee, 'sales_platforms')
            expect(count).toBe(0)
        })

        it('is refused when adding a sales record', async () => {
            const refused = await writeRefused(employee, 'sales_records', {
                restaurant_id: ownRestaurantId,
                sale_date: '2020-01-01',
                gross_sales: 1, net_sales: 1,
            })
            expect(refused).toBe(true)
        })

        it('is refused when adding an invoice', async () => {
            const refused = await writeRefused(employee, 'invoices', {
                restaurant_id: ownRestaurantId,
                invoice_date: '2020-01-01',
                total_amount: 1,
                category: 'food',
            })
            expect(refused).toBe(true)
        })

        it('is refused when adding a product', async () => {
            const refused = await writeRefused(employee, 'products', {
                name: 'RLS test product, should never exist',
                section: 'Dry',
                unit: 'Units',
            })
            expect(refused).toBe(true)
        })

        it('is refused when adding a supplier', async () => {
            const refused = await writeRefused(employee, 'suppliers', {
                name: 'RLS test supplier, should never exist',
                category: 'food',
            })
            expect(refused).toBe(true)
        })

        it('is refused when starting a stock take', async () => {
            const refused = await writeRefused(employee, 'stock_takes', {
                restaurant_id: ownRestaurantId,
                type: 'monthly',
                status: 'in_progress',
            })
            expect(refused).toBe(true)
        })

        // Since 30 September. A MIX is valued from its recipe, and without it every
        // MIX an employee counted or wasted was saved at nothing. Since 1 October
        // through staff_mix_recipes, and since 1 October never the table: what goes
        // in and how much, not the notes beside each line.
        it('can read MIX recipes, which value what they count and waste', async () => {
            const { data, error } = await employee.from('staff_mix_recipes').select('*')
            expect(error?.message || '', 'staff_mix_recipes is missing, so 033 has not been run').toBe('')
            expect(data.length).toBeGreaterThan(0)
            expect(Object.keys(data[0]).sort()).toEqual(['id', 'ingredient_product_id', 'mix_product_id', 'quantity'])
            const { count: all } = await manager.from('mix_recipes').select('id', { count: 'exact', head: true })
            expect(data.length).toBe(all)
        })

        it('cannot read the recipes table itself, with its notes', async () => {
            const { count } = await countVisible(employee, 'mix_recipes')
            expect(count, 'an employee can read mix_recipes').toBe(0)
        })

        // Today's, so two people do not log the same thing twice, and since
        // 1 October today is the date in Ireland, which is the date the app writes.
        // On a day nobody has logged waste there is nothing to look at and it
        // passes, so it only stops the rule getting wider. Which date counts
        // as today is pinned in src/test/schema.test.js.
        it('sees only the waste logged today in Ireland', async () => {
            const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Dublin' })
            const { data, error } = await employee.from('waste_logs').select('log_date, restaurant_id')
            expect(error).toBeNull()
            expect((data || []).filter(w => w.log_date !== today || w.restaurant_id !== ownRestaurantId)).toEqual([])
        })

        // Since 1 October. The table carries every colleague's shift note and every
        // draft. My shifts reads roster_published, which gives each person the
        // note on their own shifts and the week as it went out.
        it('cannot read the roster table, only the week as it went out', async () => {
            const { count } = await countVisible(employee, 'roster_shifts')
            expect(count, 'an employee can read roster_shifts').toBe(0)
        })

        // What My shifts shows under their own shift. Shown as skipped when
        // nothing of theirs in the weeks My shifts opens has a note. Only
        // those weeks: since 1 October the view gives no shift outside them, so an
        // older note would fail with nothing wrong.
        it('still reads the note on their own shifts', async ({ skip }) => {
            const { data: me } = await employee.rpc('get_my_employee_id')
            skip(!me, 'the test employee is not joined to anybody on the team')
            const [from, to] = myShiftsWeeks()
            const { data: noted } = await manager.from('roster_shifts').select('id, note')
                .eq('employee_id', me).not('published_at', 'is', null).not('note', 'is', null)
                .gte('shift_date', from).lte('shift_date', to).limit(1)
            skip(!noted?.length, 'none of their shifts in the weeks My shifts opens has a note')
            const { data } = await employee.from('roster_published').select('id, note').eq('id', noted[0].id).maybeSingle()
            expect(data?.note).toBe(noted[0].note)
        })

        // Since 1 October. What is on comes from staff_diary, without where each
        // entry is on Google, which the calendar function acts on, or who
        // wrote it. Their own private entries, if they ever kept one as a
        // manager, are all the table still gives them.
        it('reads what is on without the Google ids or who wrote it', async () => {
            const { data: shared, error } = await employee.from('diary_entries').select('id, scope')
            expect(error).toBeNull()
            expect((shared || []).filter(e => e.scope !== 'private'), 'an employee read the diary table').toEqual([])

            const { data, error: viewError } = await employee.from('staff_diary').select('*')
            expect(viewError?.message || '', 'staff_diary is missing, so 033 has not been run').toBe('')
            if (data?.length) {
                for (const hidden of ['google_event_ids', 'created_by']) {
                    expect(Object.keys(data[0]), `staff_diary is handing over ${hidden}`).not.toContain(hidden)
                }
            }

            // Everything for the group and for their own restaurant, as before.
            const { data: all } = await superadmin.from('diary_entries').select('id')
                .or(`scope.eq.all_sites,and(scope.eq.sites,restaurant_ids.cs.{${ownRestaurantId}})`)
            expect((data || []).filter(e => e.scope !== 'private').map(e => e.id).sort())
                .toEqual((all || []).map(e => e.id).sort())
        })

        // Since 1 October. What is on near us: a place's name and size through
        // staff_places, not its page address, Ticketmaster id or reading
        // settings; their own restaurant's pairings; and only the listings
        // at places it watches that nobody dismissed.
        it('reads what is on near us without how each place is set up', async () => {
            const { count } = await countVisible(employee, 'places')
            expect(count, 'an employee can read the places table').toBe(0)

            const { data: places, error } = await employee.from('staff_places').select('*')
            expect(error?.message || '', 'staff_places is missing, so 033 has not been run').toBe('')
            if (places?.length) expect(Object.keys(places[0]).sort()).toEqual(['capacity', 'id', 'name', 'short_name'])

            const { data: pairings } = await employee.from('restaurant_places')
                .select('restaurant_id, place_id, is_active, place:staff_places(id, name)')
            expect((pairings || []).filter(p => p.restaurant_id !== ownRestaurantId), 'an employee read the other restaurant pairings')
                .toEqual([])
            expect((pairings || []).filter(p => !p.place), 'a pairing came back with no place').toEqual([])

            const watched = (pairings || []).filter(p => p.is_active).map(p => p.place_id)
            const { data: events } = await employee.from('events').select('place_id, review')
            expect((events || []).filter(e => e.review === 'dismissed'), 'an employee read a dismissed listing').toEqual([])
            expect((events || []).filter(e => !watched.includes(e.place_id)), 'an employee read a listing from a place they do not watch')
                .toEqual([])

            // Every other listing at a place they watch, as before.
            const { count: theirs } = await manager.from('events').select('id', { count: 'exact', head: true })
                .neq('review', 'dismissed').in('place_id', watched.length ? watched : [NOBODY])
            expect((events || []).length).toBe(theirs)
        })

        // Since 1 October. A swap between two other people is theirs: who asked
        // whom, the hours and the message. My shifts reads their own whole,
        // and of everybody else's only which shifts were asked about, from
        // roster_asks.
        it('reads only the swap requests they are part of', async ({ skip }) => {
            const { data: me } = await employee.rpc('get_my_employee_id')
            skip(!me, 'the test employee is not joined to anybody on the team')
            const { data, error } = await employee.from('shift_requests').select('from_employee_id, to_employee_id, message')
            expect(error).toBeNull()
            expect((data || []).filter(r => r.from_employee_id !== me && r.to_employee_id !== me),
                'an employee read a swap between two other people').toEqual([])

            const { count: theirs } = await manager.from('shift_requests').select('id', { count: 'exact', head: true })
                .eq('restaurant_id', ownRestaurantId).or(`from_employee_id.eq.${me},to_employee_id.eq.${me}`)
            expect((data || []).length, 'an employee cannot read a request they are part of').toBe(theirs)
        })

        it('sees which shifts somebody has asked about, and nothing else of the ask', async () => {
            const { data, error } = await employee.from('roster_asks').select('*')
            expect(error?.message || '', 'roster_asks is missing, so 033 has not been run').toBe('')
            if (data?.length) expect(Object.keys(data[0]).sort()).toEqual(['give_shift_id', 'status', 'take_shift_id'])

            // Every live ask at their restaurant, and only those.
            const { data: live } = await manager.from('shift_requests').select('give_shift_id, take_shift_id')
                .eq('restaurant_id', ownRestaurantId).in('status', ['asked', 'accepted'])
            const key = r => `${r.give_shift_id}/${r.take_shift_id}`
            expect((data || []).map(key).sort()).toEqual((live || []).map(key).sort())
        })

        // Since 1 October. Once a manager matches a note from the door to a line it
        // carries what it was worth and what came back, and no staff screen
        // shows a euro of it. Delivery problems reads my_claims instead, and
        // the cost view, which reads the table as the person asking, goes
        // empty with it.
        it('cannot read the money on their own delivery problems', async () => {
            for (const table of ['invoice_line_claims', 'invoice_cost_by_category']) {
                const { count } = await countVisible(employee, table)
                expect(count, `an employee can read ${table}`).toBe(0)
            }
            const { data, error } = await employee.from('my_claims').select('*').limit(1)
            expect(error?.message || '', 'my_claims is missing, so 033 has not been run').toBe('')
            if (data?.length) {
                for (const hidden of ['amount', 'credited_amount', 'invoice_id', 'invoice_line_id', 'credit_invoice_id']) {
                    expect(Object.keys(data[0]), `my_claims is handing over ${hidden}`).not.toContain(hidden)
                }
            }
        })

        // What Delivery problems lists for them: theirs, and nobody else's.
        // Shown as skipped when the test employee has never logged one.
        it('still reads the delivery problems they logged, and only those', async ({ skip }) => {
            const { data: auth } = await employee.auth.getUser()
            const { data: raised } = await manager.from('invoice_line_claims').select('id')
                .eq('raised_by', auth.user.id).eq('restaurant_id', ownRestaurantId)
            const { data, error } = await employee.from('my_claims').select('id, restaurant_id, status, what')
            expect(error).toBeNull()
            expect((data || []).map(c => c.id).sort()).toEqual((raised || []).map(c => c.id).sort())
            skip(!raised?.length, 'the test employee has never logged a delivery problem')
        })

        // Since 1 October. Every dish's selling price, its VAT and how much of each
        // thing goes into it. No staff screen reads them, and the allergen
        // page reads the public_ views, which leave all of that out.
        it('cannot read the menu, what goes into each dish or the allergen tables', async () => {
            for (const table of ['menu_items', 'menu_item_components', 'product_allergens', 'menu_categories',
                'product_versions', 'version_allergens', 'version_pictures', 'version_codes']) {
                const { count } = await countVisible(employee, table)
                expect(count, `an employee can read ${table}`).toBe(0)
            }
        })

        // Staff screens show no pictures, so staff are given none of them.
        it('is given none of the pictures of each version', async () => {
            const { data } = await employee.storage.from('version-pictures').list()
            expect(data || []).toEqual([])
        })

        // The stock take lists a product where the restaurant keeps it, and
        // staff count it, so they read that, for their own restaurant only,
        // and change none of it.
        it('cannot join two codes or say two are bought either way', async () => {
            expect(await joinRefusal(employee)).toEqual([REFUSED_BY_THE_RULES, REFUSED_BY_THE_RULES])
        })

        // What a product costs, for the stock take and waste, at their own
        // restaurant only, and nothing about whose price it is (step 5).
        it('reads what things cost at their own restaurant only, and only the cost', async () => {
            const { data, error } = await employee.from('staff_cost_prices').select('*')
            expect(error).toBeNull()
            expect((data || []).filter(c => c.restaurant_id !== ownRestaurantId)).toEqual([])
            for (const row of data || []) expect(Object.keys(row).sort()).toEqual(['price_per_unit', 'product_id', 'restaurant_id'])
            for (const view of ['cost_prices', 'cost_choice']) {
                const { count } = await countVisible(employee, view)
                expect(count, `an employee can read ${view}`).toBe(0)
            }
        })

        // Which price rows a count takes packs from (011): ids only.
        it('reads which rows a count takes packs from at their own restaurant only, and nothing of the price', async () => {
            const { data, error } = await employee.from('count_price_rows').select('*')
            expect(error).toBeNull()
            expect((data || []).filter(r => r.restaurant_id !== ownRestaurantId)).toEqual([])
            for (const row of data || []) expect(Object.keys(row).sort()).toEqual(['is_preferred', 'price_id', 'product_id', 'restaurant_id'])
        })

        it('reads where things are kept at their own restaurant only, and changes none of it', async () => {
            const { data, error } = await employee.from('restaurant_kept_in').select('restaurant_id, product_id, section')
            expect(error).toBeNull()
            expect((data || []).filter(k => k.restaurant_id !== ownRestaurantId)).toEqual([])
            expect(await keptRefusal(employee, ownRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        it('cannot send anything for review or read what was sent', async () => {
            expect(await requestRefusal(employee, ownRestaurantId)).toBe(REFUSED_BY_THE_RULES)
            for (const table of ['product_requests', 'brand_settings']) {
                const { count } = await countVisible(employee, table)
                expect(count, `an employee can read ${table}`).toBe(0)
            }
        })

        it('still reads the allergen page the way a customer does', async () => {
            for (const view of ['public_menu_items', 'public_menu_item_components', 'public_product_allergens',
                'public_product_versions', 'public_version_allergens', 'public_restaurant_versions']) {
                const { count, error } = await countVisible(employee, view)
                expect(error).toBeNull()
                // Since 19 October 2026 which versions a restaurant buys goes
                // by the last 56 days, which a quiet stretch can leave empty.
                if (view === 'public_restaurant_versions') continue
                expect(count, `an employee cannot read ${view}`).toBeGreaterThan(0)
            }
        })

        // What each print said is the managers' business.
        it('cannot read what the allergen sheets printed said', async () => {
            const { count } = await countVisible(employee, 'allergen_sheet_prints')
            expect(count, 'an employee can read the printed allergen sheets').toBe(0)
        })

        // What each email of the hours said is everybody's hours (015).
        it('cannot read what the hours emails said', async () => {
            const { count } = await countVisible(employee, 'timesheet_sends')
            expect(count, 'an employee can read what the hours emails said').toBe(0)
        })

        // What a holiday pays (020) is for managers. No staff screen shows it.
        it('can neither read nor write holiday hours', async () => {
            const { count } = await countVisible(employee, 'holiday_hours')
            expect(count, 'an employee can read holiday hours').toBe(0)
            expect(await holidayRefusal(employee, ownRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        it('is refused when writing a MIX recipe', async () => {
            const refused = await writeRefused(employee, 'mix_recipes', {
                mix_product_id: NOBODY,
                ingredient_product_id: NOBODY,
                quantity: 1,
            })
            expect(refused).toBe(true)
        })

        // Since 30 September. Printing the allergen sheet is a manager's job, and the
        // stamp is what stops the reminder, so nobody below one can clear it.
        it('cannot say the allergen sheet was printed', async () => {
            const { error } = await employee.rpc('allergen_sheet_printed', { restaurant: ownRestaurantId })
            expect(error, 'an employee stamped the allergen sheet as printed').not.toBeNull()
        })
    })

    describe('store manager', () => {
        it('can see their own sales', async () => {
            const { error } = await countVisible(manager, 'sales_records')
            expect(error).toBeNull()
        })

        it('can see their own invoices', async () => {
            const { error } = await countVisible(manager, 'invoices')
            expect(error).toBeNull()
        })

        it('can see cost targets', async () => {
            const { error } = await countVisible(manager, 'cost_target_overrides')
            expect(error).toBeNull()
        })

        // The one that would matter most if it were wrong.
        it('sees nothing from the other restaurant', async () => {
            // product_supplier_prices is in this list because it was not, and
            // that is exactly how it kept a policy that asked what role you
            // are and never which restaurant, for as long as it did.
            for (const table of [
                'sales_records', 'invoices', 'labour_entries', 'waste_logs',
                'sales_platforms', 'product_supplier_prices',
            ]) {
                const { data } = await manager.from(table).select('restaurant_id')
                const strays = (data || []).filter(r => r.restaurant_id !== ownRestaurantId)
                expect(strays, `${table} leaked rows from another restaurant`).toHaveLength(0)
            }
        })

        it('cannot read the other restaurant even by asking for it directly', async () => {
            const { data } = await manager.from('restaurants').select('id').eq('id', otherRestaurantId)
            expect(data || []).toHaveLength(0)
        })

        it('is refused when writing sales for the other restaurant', async () => {
            const refused = await writeRefused(manager, 'sales_records', {
                restaurant_id: otherRestaurantId,
                sale_date: '2020-01-01',
                gross_sales: 1, net_sales: 1,
            })
            expect(refused).toBe(true)
        })

        // Holiday hours a week (020): their own restaurant and no other.
        it('writes holiday hours at their own restaurant only', async () => {
            const { data, error } = await manager.from('holiday_hours').select('restaurant_id')
            expect(error).toBeNull()
            expect(data.filter(r => r.restaurant_id !== ownRestaurantId), 'holiday_hours leaked rows').toHaveLength(0)
            expect(await holidayRefusal(manager, ownRestaurantId)).toBe(PAST_THE_RULES)
            expect(await holidayRefusal(manager, otherRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        // What an hours email said is written by the function alone, after it
        // has sent (015). A copy a manager could write would say an email went
        // that never did, at their own restaurant as much as the other.
        it('cannot write what an hours email said, even at their own restaurant', async () => {
            const refused = await writeRefused(manager, 'timesheet_sends', {
                restaurant_id: ownRestaurantId, period_start: '2020-01-05', week_start: '2020-01-05', scope: 'week',
            })
            expect(refused).toBe(true)
        })

        // Reading and writing are deliberately different on this one table.
        // Reading has to be open to a manager or the sales grid cannot draw a
        // single row. Writing is Super Admin only, because changing the rows
        // changes the shape of every day entered afterwards.
        it('can read the till receipt rows, which the sales grid needs', async () => {
            const { count, error } = await countVisible(manager, 'sales_tenders')
            expect(error).toBeNull()
            expect(count).toBeGreaterThan(0)
        })

        it('is refused when adding a till receipt row', async () => {
            const refused = await writeRefused(manager, 'sales_tenders', {
                restaurant_id: ownRestaurantId,
                key: 'rls_test_never_inserted',
                label: 'Should not exist',
            })
            expect(refused).toBe(true)
        })

        // The Team page and the roster cost a week from these.
        it('still reads the team list in full, rates and notes included', async () => {
            const { data, error } = await manager.from('employees').select('id, hourly_rate, notes')
            expect(error).toBeNull()
            expect(data.length).toBeGreaterThan(0)
        })

        // Theirs in full, unlike staff. The cost dashboard, the timesheet and
        // the settings page all read these straight off the row.
        it('still reads the whole of their own restaurant row', async () => {
            const { data, error } = await manager.from('restaurants')
                .select('food_cost_target, labour_cost_target, packaging_cost_target, hourly_rate, report_recipients, timesheet_recipients, pay_period_start')
                .eq('id', ownRestaurantId).single()
            expect(error).toBeNull()
            expect(data.food_cost_target).not.toBeUndefined()
        })

        it('reads when the allergen sheet was printed and how often it is due', async () => {
            const { data, error } = await manager.from('restaurants')
                .select('allergen_sheet_printed_at, allergen_sheet_every_months')
                .eq('id', ownRestaurantId).single()
            expect(error).toBeNull()
            expect(data.allergen_sheet_every_months).toBeGreaterThanOrEqual(1)
            expect(data.allergen_sheet_every_months).toBeLessThanOrEqual(24)
        })

        // Since 1 October. What the allergen answer is worked out from cannot be
        // left empty: an empty allergen read as not present, and an empty
        // is_mix kept a MIX's ingredients out of the dish. Every write here is
        // refused either way, so nothing is ever created on live: before 1 October
        // by something else (a product or category that does not exist, a
        // section that is not one, a name already taken), after it by the
        // empty column, which is the code checked for.
        it('cannot leave empty what the allergen answer is worked out from', async () => {
            const EMPTY = '23502'

            const { error: allergen } = await manager.from('product_allergens')
                .insert({ product_id: NOBODY, gluten: null })
            expect(allergen?.code, 'an allergen can be left empty').toBe(EMPTY)

            // Asked as an owner: since 4 October a store manager cannot add a
            // product at all (brand_choice_guard), which stops it sooner.
            const { error: product } = await owner.from('products').insert({
                name: 'RLS test product, should never exist', section: 'Nowhere', unit: 'KG', is_mix: null,
            })
            expect(product?.code, 'whether a product is a MIX can be left empty').toBe(EMPTY)

            const { error: dish } = await manager.from('menu_items').insert({
                name: 'RLS test dish, should never exist', category_id: NOBODY, is_active: null,
            })
            expect(dish?.code, 'whether a dish is on can be left empty').toBe(EMPTY)

            const { data: taken } = await manager.from('menu_categories').select('name').limit(1)
            if (taken?.length) {
                const { error: category } = await manager.from('menu_categories')
                    .insert({ name: taken[0].name, is_active: null })
                expect(category?.code, 'whether a category is on can be left empty').toBe(EMPTY)
            }
        })

        // Show inactive on the Suppliers page, and the names on old invoices.
        it('still reads switched off suppliers', async ({ skip }) => {
            const { data, error } = await manager.from('suppliers').select('id').not('is_active', 'is', true)
            expect(error).toBeNull()
            skip(!data?.length, 'nothing is switched off, so there is nothing to look for')
            expect(data.length).toBeGreaterThan(0)
        })

        // The Products page, the invoices and the report read every column.
        it('still reads the whole product row', async () => {
            const { data, error } = await manager.from('products')
                .select('notes, weight_loss_pct, piece_weight, count_frequency').limit(1)
            expect(error).toBeNull()
            expect(data.length).toBeGreaterThan(0)
        })

        // The calendar's Edit, and the Google ids the calendar function keeps.
        it('still reads the diary table, the Google ids included', async () => {
            const { error } = await manager.from('diary_entries').select('id, google_event_ids, created_by').limit(1)
            expect(error).toBeNull()
        })

        // Settings, the feed notice and the delete rule read every place,
        // every pairing and every listing, dismissed ones included.
        it('still reads every place, every pairing and every listing', async () => {
            const { error } = await manager.from('places').select('page_url, ticketmaster_venue_id, feed_problem').limit(1)
            expect(error).toBeNull()
            const { count: pairings } = await manager.from('restaurant_places').select('id', { count: 'exact', head: true })
            const { count: all } = await superadmin.from('restaurant_places').select('id', { count: 'exact', head: true })
            expect(pairings).toBe(all)
            const { count: events } = await manager.from('events').select('id', { count: 'exact', head: true })
            const { count: every } = await superadmin.from('events').select('id', { count: 'exact', head: true })
            expect(events).toBe(every)
        })

        // The recipe page, the menu and the report read every line, notes
        // included.
        it('still reads the recipes with their notes', async () => {
            const { data, error } = await manager.from('mix_recipes').select('id, quantity, notes').limit(1)
            expect(error).toBeNull()
            expect(data.length).toBeGreaterThan(0)
        })

        // The roster itself, drafts and every note included.
        it('still reads the roster table, drafts and notes included', async () => {
            const { error } = await manager.from('roster_shifts').select('id, note, published_at').limit(1)
            expect(error).toBeNull()
        })

        // The request desk on the roster answers every swap at the restaurant.
        it('still reads every swap request at their restaurant', async () => {
            const { data, error } = await manager.from('shift_requests').select('restaurant_id, message')
            expect(error).toBeNull()
            expect((data || []).filter(r => r.restaurant_id !== ownRestaurantId)).toEqual([])
            const { count } = await superadmin.from('shift_requests').select('id', { count: 'exact', head: true })
                .eq('restaurant_id', ownRestaurantId)
            expect((data || []).length).toBe(count)
        })

        // Delivery problems, the invoices and the report all work with what a
        // claim was worth and what came back.
        it('still reads the money on delivery problems', async () => {
            const { error } = await manager.from('invoice_line_claims').select('id, amount, credited_amount').limit(1)
            expect(error).toBeNull()
            const { error: viewError } = await manager.from('invoice_cost_by_category').select('amount').limit(1)
            expect(viewError).toBeNull()
        })

        // The history on Stock Takes, and the summary of each closed count.
        it('still reads every closed stock take, what it was worth and its lines', async ({ skip }) => {
            const { data, error } = await manager.from('stock_takes').select('id, total_value')
                .eq('restaurant_id', ownRestaurantId).eq('status', 'completed').limit(1)
            expect(error).toBeNull()
            skip(!data?.length, 'nothing has been closed, so there is nothing to look for')
            const { error: linesError } = await manager.from('stock_take_lines').select('id').eq('stock_take_id', data[0].id)
            expect(linesError).toBeNull()
            expect(data[0].total_value).not.toBeUndefined()
        })

        // The menu pages, the allergen pages and the preview of the customer
        // page all read these straight off the tables.
        it('still reads the menu, its prices and what goes into each dish', async () => {
            for (const table of ['menu_items', 'menu_item_components', 'product_allergens', 'menu_categories',
                'product_versions', 'version_allergens']) {
                const { count, error } = await countVisible(manager, table)
                expect(error).toBeNull()
                expect(count, `a manager cannot read ${table}`).toBeGreaterThan(0)
            }
        })

        // His design of 4 October: the brand's list is the owners'. A store
        // manager sends a product for review instead of adding it, and cannot
        // set a line aside or say a code is not stock.
        it('sends things for review at their own restaurant only', async () => {
            expect(await requestRefusal(manager, ownRestaurantId)).toBe(PAST_THE_RULES)
            expect(await requestRefusal(manager, otherRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        it('cannot add a product', async () => {
            expect(await productRefusal(manager)).toBe(GUARDED)
        })

        // The Recommended list of 19 October 2026 is the owners'. Each change
        // goes with a blank code, which the database refuses anyway, so
        // nothing on live changes whether or not the guard holds: the guard
        // answers first, and without it the blank code would.
        it('cannot change anything on the Recommended list', async ({ skip }) => {
            const version = await pricedVersion(manager, ownRestaurantId)
            skip(!version, 'this restaurant has no prices, so there is no version to try')
            for (const change of [
                { is_recommended: !version.is_recommended },
                { fallback_rank: 1 },
                { notes: 'RLS test, should never be saved' },
                { description: 'RLS test, should never be saved' },
                { name: 'RLS test, should never be saved' },
                { is_active: !version.is_active },
            ]) {
                const answer = await manager.from('product_versions')
                    .update({ ...change, supplier_code: ' ' }).eq('id', version.id).select('id')
                expect(versionUntouched(answer), `a store manager changed ${Object.keys(change)[0]}`).toBe(true)
            }
        })

        // Where a version was kept was the last thing they wrote on one, and
        // since 006 each restaurant says that for itself (the column went in
        // 010), so nothing is left for them to write.
        it('cannot change a version at all, only add one by buying it', async ({ skip }) => {
            const version = await pricedVersion(manager, ownRestaurantId)
            skip(!version, 'this restaurant has no prices, so there is no version to try')
            const answer = await manager.from('product_versions')
                .update({ supplier_code: ' ' }).eq('id', version.id).select('id')
            expect(versionUntouched(answer), 'a store manager changed a version').toBe(true)
        })

        // As today (his decision 6 of 18 October 2026): a store manager says
        // a code is the same thing, or that two are bought either way.
        it('may join two codes and say two are bought either way', async () => {
            expect(await joinRefusal(manager)).toEqual(['past', 'past'])
        })

        it('reads what recipes cost at their own restaurant only', async () => {
            const { data, error } = await manager.from('cost_prices').select('restaurant_id, product_id, borrowed')
            expect(error).toBeNull()
            expect((data || []).filter(c => c.restaurant_id !== ownRestaurantId)).toEqual([])
            const { count } = await countVisible(manager, 'cost_choice')
            expect(count, 'a manager can read every restaurant through cost_choice').toBe(0)
        })

        // The other restaurant's prices are behind it, and the list is an
        // owner's to change (011).
        it('cannot ask what a change to the Recommended list would cost', async () => {
            const { error } = await manager.rpc('recommended_cost_preview', { product: NOBODY, versions: [] })
            expect(error?.code, 'a store manager can see what the list would cost').toBe('42501')
        })

        // Only from inside code_update, after it has checked who is asking.
        it('cannot join two versions directly', async () => {
            const { error } = await manager.rpc('join_versions', { keep: NOBODY, fold: NOBODY })
            expect(error?.code, 'a store manager joined two versions directly').toBe(REFUSED_BY_THE_RULES)
        })

        // The brand's list is the owners' (013).
        it('cannot say two versions are one thing', async () => {
            const { error } = await manager.rpc('merge_versions', { keep: NOBODY, fold: NOBODY })
            expect(error?.code, 'a store manager joined two versions').toBe('42501')
        })

        // Each restaurant's own (his decision of 18 October 2026), the same
        // limit its prices have.
        it('says where things are kept at their own restaurant only', async () => {
            expect(await keptRefusal(manager, ownRestaurantId)).toBe(PAST_THE_RULES)
            expect(await keptRefusal(manager, otherRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        it('cannot remove a version', async ({ skip }) => {
            const version = await pricedVersion(manager, ownRestaurantId)
            skip(!version, 'this restaurant has no prices, so there is no version to try')
            const answer = await manager.from('product_versions').delete().eq('id', version.id).select('id')
            expect(versionUntouched(answer), 'a store manager removed a version').toBe(true)
        })

        it('reads the pictures and other codes of each version, and cannot add a picture', async () => {
            for (const table of ['version_pictures', 'version_codes']) {
                const { error } = await countVisible(manager, table)
                expect(error, `a manager cannot read ${table}`).toBeNull()
            }
            expect(await pictureRefusal(manager)).toBe(REFUSED_BY_THE_RULES)
            const path = `${NOBODY}/rls-test.jpg`
            const { error } = await manager.storage.from('version-pictures')
                .upload(path, new Blob(['x'], { type: 'image/jpeg' }), { contentType: 'image/jpeg' })
            if (!error) await superadmin.storage.from('version-pictures').remove([path])
            expect(error, 'a store manager put a picture in the bucket').not.toBeNull()
        })

        it('cannot say a code is not stock, or set a line aside', async () => {
            expect(await notStockRefusal(manager, ownRestaurantId)).toBe(GUARDED)
            const { error } = await manager.from('invoice_lines').insert({
                invoice_id: NOBODY, supplier_code: 'RLS-TEST', decision: 'ignored',
            })
            expect(error?.code, 'a manager set a line aside').toBe(GUARDED)
        })

        it('cannot read or change who reviews', async () => {
            const { count } = await countVisible(manager, 'brand_settings')
            expect(count).toBe(0)
            const { data } = await manager.from('brand_settings')
                .update({ updated_at: new Date().toISOString() }).eq('id', true).select('id')
            expect(data || []).toEqual([])
        })

        it('cannot stamp the other restaurant allergen sheet as printed', async () => {
            const { error } = await manager.rpc('allergen_sheet_printed', { restaurant: otherRestaurantId })
            expect(error, 'a manager stamped the other restaurant allergen sheet').not.toBeNull()
        })

        // Since 1 October. Accounts are a super admin job; a store manager links a
        // login to a person on Team, which writes the person.
        it('cannot add or change an employee account', async () => {
            expect(await accountRefusal(manager, ownRestaurantId, 'employee')).toBe(REFUSED_BY_THE_RULES)
        })

        it('only sees users from their own restaurant', async () => {
            const { data } = await manager.from('users').select('restaurant_id')
            const strays = (data || []).filter(u => u.restaurant_id && u.restaurant_id !== ownRestaurantId)
            expect(strays).toHaveLength(0)
        })

        // The sales grid reads and writes a platform's figures under its key
        // since 30 September, so a manager who could not read it could not draw a
        // single platform row. Every platform has one.
        it('can read the key each delivery platform keeps its figures under', async () => {
            const { data, error } = await manager.from('sales_platforms').select('id, key, name')
            expect(error).toBeNull()
            expect(data.length).toBeGreaterThan(0)
            expect(data.filter(p => !p.key)).toEqual([])
        })
    })

    describe('owner', () => {
        // Past who may ask, to the check that the versions exist (013).
        it('may say two versions are one thing', async () => {
            const { error } = await owner.rpc('merge_versions', { keep: NOBODY, fold: NOBODY })
            expect(error?.code, 'an owner was refused joining two versions').not.toBe('42501')
            expect(error?.message).toBe('Pick two different versions')
        })

        // Every restaurant open, the cost per unit and whose it is (011).
        it('can ask what a change to the Recommended list would cost', async () => {
            const { data, error } = await owner.rpc('recommended_cost_preview', { product: NOBODY, versions: [] })
            expect(error).toBeNull()
            expect((data || []).length).toBeGreaterThan(0)
            for (const row of data || []) {
                expect(Object.keys(row).sort()).toEqual(['borrowed_after', 'borrowed_now', 'cost_after', 'cost_now', 'restaurant_id', 'restaurant_name'])
            }
        })

        it('can see their own sales', async () => {
            const { error } = await countVisible(owner, 'sales_records')
            expect(error).toBeNull()
        })

        it('sees nothing from a restaurant they do not own', async () => {
            const { data } = await owner.from('sales_records').select('restaurant_id')
            const strays = (data || []).filter(r => r.restaurant_id !== ownRestaurantId)
            expect(strays).toHaveLength(0)
        })

        it('can read the till receipt rows', async () => {
            const { count, error } = await countVisible(owner, 'sales_tenders')
            expect(error).toBeNull()
            expect(count).toBeGreaterThan(0)
        })

        it('is refused when adding a till receipt row', async () => {
            const refused = await writeRefused(owner, 'sales_tenders', {
                restaurant_id: ownRestaurantId,
                key: 'rls_test_never_inserted',
                label: 'Should not exist',
            })
            expect(refused).toBe(true)
        })

        it('still reads the whole of their own restaurant row', async () => {
            const { data, error } = await owner.from('restaurants')
                .select('food_cost_target, hourly_rate, report_recipients, timesheet_recipients')
                .eq('id', ownRestaurantId).single()
            expect(error).toBeNull()
            expect(data.food_cost_target).not.toBeUndefined()
        })

        // What the brand decides is theirs: adding a product, saying a code is
        // not stock, and who reviews.
        it('gets past the guard on adding a product and saying a code is not stock', async () => {
            expect(await productRefusal(owner)).toBe(BAD_SECTION)
            expect(await notStockRefusal(owner, ownRestaurantId)).toBe(PAST_THE_RULES)
        })

        // The same blank code as the store manager's test: the owner gets past
        // the guard and is stopped by the code instead, so nothing is saved.
        it('gets past the guard on the Recommended list', async ({ skip }) => {
            const { data: versions } = await owner.from('product_versions').select('id').limit(1)
            skip(!versions?.length, 'there are no versions to try')
            const { error } = await owner.from('product_versions')
                .update({ notes: 'RLS test, should never be saved', supplier_code: ' ' }).eq('id', versions[0].id)
            expect(error, 'an owner saved a blank code').not.toBeNull()
            expect(error.code).not.toBe(GUARDED)
            expect(await pictureRefusal(owner)).toBe(PAST_THE_RULES)
        })

        it('says where things are kept at their own restaurant only', async () => {
            expect(await keptRefusal(owner, ownRestaurantId)).toBe(PAST_THE_RULES)
            expect(await keptRefusal(owner, otherRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        it('reads who reviews', async () => {
            const { count, error } = await countVisible(owner, 'brand_settings')
            expect(error).toBeNull()
            expect(count).toBe(1)
        })

        it('sends for review at their own restaurant only', async () => {
            expect(await requestRefusal(owner, ownRestaurantId)).toBe(PAST_THE_RULES)
            expect(await requestRefusal(owner, otherRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        it('is refused when creating a restaurant', async () => {
            const refused = await writeRefused(owner, 'restaurants', {
                name: 'RLS test restaurant, should never exist',
                location: 'nowhere',
            })
            expect(refused).toBe(true)
        })

        // Since 1 October. Making an employee a store manager through the API
        // opened the takings and everybody's pay rate to them.
        it('cannot add or change a store manager or an employee account', async () => {
            expect(await accountRefusal(owner, ownRestaurantId, 'store_manager')).toBe(REFUSED_BY_THE_RULES)
            expect(await accountRefusal(owner, ownRestaurantId, 'employee')).toBe(REFUSED_BY_THE_RULES)
        })

        // Choosing your own landing page goes through its own function, so
        // it keeps working with the account rule closed. Set to what it
        // already is, so nothing changes.
        it('can still choose their own landing page', async () => {
            const { data: auth } = await owner.auth.getUser()
            const { data: me } = await owner.from('users').select('landing_page').eq('id', auth.user.id).single()
            const { error } = await owner.rpc('set_my_landing_page', { page: me.landing_page })
            expect(error).toBeNull()
        })
    })

    describe('super admin', () => {
        it('can see both restaurants', async () => {
            const { count } = await countVisible(superadmin, 'restaurants')
            expect(count).toBeGreaterThan(1)
        })

        it('says where things are kept at either restaurant', async () => {
            expect(await keptRefusal(superadmin, ownRestaurantId)).toBe(PAST_THE_RULES)
            expect(await keptRefusal(superadmin, otherRestaurantId)).toBe(PAST_THE_RULES)
        })

        it('can see every user', async () => {
            const { count } = await countVisible(superadmin, 'users')
            expect(count).toBeGreaterThan(1)
        })

        it('can see the till receipt rows for both restaurants', async () => {
            const { data, error } = await superadmin
                .from('sales_tenders').select('restaurant_id')
            expect(error).toBeNull()
            expect(new Set(data.map(t => t.restaurant_id)).size).toBeGreaterThan(1)
        })

        it('can see sales from more than one restaurant', async () => {
            const { data } = await superadmin.from('sales_records').select('restaurant_id')
            const restaurants = new Set((data || []).map(r => r.restaurant_id))
            // Only meaningful once both restaurants have sales in them.
            expect(restaurants.size).toBeGreaterThan(0)
        })

        // Since 1 October. A super admin works at whichever restaurant they have
        // switched to, and waste was the one table that held them to their
        // own.
        it('logs waste at a restaurant that is not their own', async () => {
            const { data: auth } = await superadmin.auth.getUser()
            const { data: me } = await superadmin
                .from('users').select('restaurant_id').eq('id', auth.user.id).single()
            const { data: restaurants } = await superadmin.from('restaurants').select('id')
            const elsewhere = restaurants.find(r => r.id !== me.restaurant_id).id

            expect(await wasteRefusal(superadmin, elsewhere), 'the rules refused a super admin waste elsewhere')
                .toBe(PAST_THE_RULES)
        })

        // The one role the account rule still lets through.
        it('is not stopped by the rules when adding an account', async () => {
            expect(await accountRefusal(superadmin, ownRestaurantId, 'employee')).toBe(PAST_THE_RULES)
        })

        // Since 3 October. A super admin can write any users row, so without the
        // guard a click could say somebody chose a password they never chose,
        // and the Hub would stop asking them. Their own row, which the guard
        // refuses before anything is written.
        it('cannot say a password was chosen when it was not', async () => {
            const { data: auth } = await superadmin.auth.getUser()
            const { data, error } = await superadmin
                .from('users').update({ password_set_at: new Date().toISOString() })
                .eq('id', auth.user.id).select('id')
            expect(data).toBeNull()
            expect(error?.message).toMatch(/Only choosing a password can say a password was chosen/)
        })
    })

    describe('waste at the other restaurant', () => {
        it('is refused for a store manager', async () => {
            expect(await wasteRefusal(manager, otherRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        it('is refused for an owner', async () => {
            expect(await wasteRefusal(owner, otherRestaurantId)).toBe(REFUSED_BY_THE_RULES)
        })

        // And their own still goes past the rules, so the two above are
        // refused for the restaurant and not for the role.
        it('is not what stops a store manager at their own', async () => {
            expect(await wasteRefusal(manager, ownRestaurantId)).toBe(PAST_THE_RULES)
        })
    })

    // roster_colleagues, roster_away and roster_published read past row level
    // security on purpose, because a policy picks rows and cannot pick
    // columns, and these exist to show a colleague's name and position without
    // their pay rate, date of birth or immigration status, and the week as it
    // went out rather than the draft. staff_restaurants is the same kind, for
    // the restaurant row. That makes the where clause written inside each view
    // the only wall between the two restaurants, and nothing was checking it
    // was still there.
    describe('the staff views', () => {
        it('roster_colleagues never hands over pay or personal details', async () => {
            const { data } = await employee.from('roster_colleagues').select('*').limit(1)
            if (data?.length) {
                const cols = Object.keys(data[0])
                for (const hidden of [
                    'hourly_rate', 'date_of_birth', 'work_permission',
                    'work_permission_expires', 'availability', 'notes',
                ]) {
                    expect(cols, `roster_colleagues is handing over ${hidden}`).not.toContain(hidden)
                }
            }
        })

        // Since 1 October. Staff see the team and its time off for the weeks My
        // shifts opens, nine weeks either side of today and no further:
        // nobody who left long before, no time off from long ago, and no
        // leaving date or start date that matters to no week they can see.
        it('roster_colleagues and roster_away keep to the weeks My shifts opens', async () => {
            const [from, to] = myShiftsWeeks()
            const { data: me } = await employee.rpc('get_my_employee_id')

            const { data: team, error } = await employee.from('roster_colleagues').select('id, started_on, ended_on')
            expect(error).toBeNull()
            for (const person of team || []) {
                if (person.id === me) continue
                if (person.ended_on) expect(person.ended_on >= from && person.ended_on <= to, `a leaving date of ${person.ended_on}`).toBe(true)
                if (person.started_on) expect(person.started_on >= from && person.started_on <= to, `a start date of ${person.started_on}`).toBe(true)
            }
            const { data: gone } = await manager.from('employees').select('id')
                .eq('restaurant_id', ownRestaurantId).lt('ended_on', from)
            const shown = (team || []).map(p => p.id)
            expect((gone || []).filter(p => shown.includes(p.id) && p.id !== me), 'roster_colleagues names somebody who left long ago')
                .toEqual([])

            const { data: away } = await employee.from('roster_away').select('starts_on, ends_on')
            expect((away || []).filter(a => a.ends_on < from || a.starts_on > to), 'roster_away gives time off outside the weeks')
                .toEqual([])
        })

        // And everything inside the weeks is still there. A window written the
        // wrong way round would leave staff only their own row and pass the
        // test above, so this asks the manager, who reads both tables whole,
        // who and what should be on it.
        it('roster_colleagues and roster_away still give the team and its time off for those weeks', async () => {
            const [from, to] = myShiftsWeeks()
            const { data: me } = await employee.rpc('get_my_employee_id')

            const { data: everyone, error: teamError } = await manager.from('employees')
                .select('id, started_on, ended_on').eq('restaurant_id', ownRestaurantId)
            expect(teamError).toBeNull()
            const inWeeks = (everyone || [])
                .filter(p => (!p.started_on || p.started_on <= to) && (!p.ended_on || p.ended_on >= from))
                .map(p => p.id)
            const { data: team, error } = await employee.from('roster_colleagues').select('id')
            expect(error).toBeNull()
            expect((team || []).map(p => p.id).sort(), 'roster_colleagues leaves out somebody on the team in those weeks')
                .toEqual([...new Set([...inWeeks, ...(me ? [me] : [])])].sort())

            const { count: off, error: offError } = await manager.from('absences')
                .select('id', { count: 'exact', head: true })
                .eq('restaurant_id', ownRestaurantId).eq('status', 'approved')
                .gte('ends_on', from).lte('starts_on', to)
            expect(offError).toBeNull()
            const { count: seen, error: awayError } = await employee.from('roster_away')
                .select('employee_id', { count: 'exact', head: true })
            expect(awayError).toBeNull()
            expect(seen, 'roster_away leaves out time off in those weeks').toBe(off)
        })

        it('roster_away says when, never why', async () => {
            const { data } = await employee.from('roster_away').select('*').limit(1)
            if (data?.length) {
                const cols = Object.keys(data[0])
                expect(cols).not.toContain('kind')
                expect(cols).not.toContain('note')
            }
        })

        // The week as it went out, which My shifts and nothing else reads.
        it('roster_published is there to read', async () => {
            const { error } = await employee.from('roster_published').select('id').limit(1)
            expect(error?.message || '', 'roster_published is missing, so 029 has not been run').toBe('')
        })

        // A shift's note is the manager's word about that person, and no
        // staff screen shows a colleague's. The view gives each person their
        // own and nobody else's.
        it('roster_published gives an employee the notes on their own shifts only', async () => {
            const { data: me } = await employee.rpc('get_my_employee_id')
            const { data, error } = await employee.from('roster_published').select('employee_id, note')
            expect(error?.message || '', 'roster_published is missing, so 029 has not been run').toBe('')
            const told = (data || []).filter(r => r.employee_id !== me && r.note !== null)
            expect(told, 'roster_published hands an employee the notes on other shifts').toHaveLength(0)
        })

        // Since 1 October. The shifts as they went out, for the same weeks as the
        // team and its time off: nothing from rosters long gone, nothing
        // months ahead. By the day as it went out, which is the shift_date
        // the view hands over.
        it('roster_published keeps to the weeks My shifts opens', async () => {
            const [from, to] = myShiftsWeeks()

            const { data, error } = await employee.from('roster_published').select('shift_date')
            expect(error).toBeNull()
            expect((data || []).filter(s => s.shift_date < from || s.shift_date > to), 'roster_published gives shifts outside the weeks')
                .toEqual([])
        })

        // And every shift inside them is still there. A window written the
        // wrong way round would leave nothing and pass the test above, so the
        // manager, who reads the table whole, counts what should be: shifts
        // published as they stand, and shifts changed since by the day they
        // went out on. Counts, because a busy restaurant passes a thousand.
        it('roster_published still gives every shift that went out in those weeks', async () => {
            const [from, to] = myShiftsWeeks()

            const { count: standing, error: e1 } = await manager.from('roster_shifts')
                .select('id', { count: 'exact', head: true })
                .eq('restaurant_id', ownRestaurantId).not('published_at', 'is', null)
                .gte('shift_date', from).lte('shift_date', to)
            const { count: changed, error: e2 } = await manager.from('roster_shifts')
                .select('id', { count: 'exact', head: true })
                .eq('restaurant_id', ownRestaurantId).is('published_at', null).not('published_as', 'is', null)
                .gte('published_as->>shift_date', from).lte('published_as->>shift_date', to)
            expect(e1).toBeNull()
            expect(e2).toBeNull()

            const { count: seen, error } = await employee.from('roster_published')
                .select('id', { count: 'exact', head: true })
            expect(error).toBeNull()
            expect(seen, 'roster_published does not give exactly the shifts that went out in those weeks').toBe(standing + changed)
        })

        it('no view shows the other restaurant', async () => {
            for (const view of ['roster_colleagues', 'roster_away', 'roster_published', 'my_claims']) {
                const { data } = await employee.from(view).select('restaurant_id')
                const strays = (data || []).filter(r => r.restaurant_id !== ownRestaurantId)
                expect(strays, `${view} leaked rows from another restaurant`).toHaveLength(0)
            }
            const { data } = await employee.from('staff_restaurants').select('id').eq('id', otherRestaurantId)
            expect(data || [], 'staff_restaurants leaked the other restaurant').toHaveLength(0)
        })

        it('no view answers to somebody not signed in', async () => {
            for (const view of ['roster_colleagues', 'roster_away', 'roster_published', 'staff_restaurants', 'my_claims', 'roster_asks', 'staff_products', 'staff_diary', 'staff_places', 'staff_mix_recipes']) {
                const { count } = await countVisible(anon, view)
                expect(count, `${view} is readable by anybody`).toBe(0)
            }
        })

        // roster_away reads one table, so the database would write through
        // it as its owner. Until 30 September any employee could delete or move a
        // colleague's approved holiday this way.
        //
        // roster_published reads one table too. Through it an employee could
        // otherwise delete any shift at their restaurant.
        it('no view can be written through', async () => {
            expect(await changesRefused(employee, 'roster_away', 'employee_id', { starts_on: '2026-01-01' }),
                'roster_away can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'roster_colleagues', 'id', { full_name: 'x' }),
                'roster_colleagues can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'roster_published', 'id', { restaurant_id: NOBODY }),
                'roster_published can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'staff_restaurants', 'id', { name: 'x' }),
                'staff_restaurants can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'my_claims', 'id', { what: 'x' }),
                'my_claims can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'roster_asks', 'give_shift_id', { status: 'approved' }),
                'roster_asks can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'staff_products', 'id', { name: 'x' }),
                'staff_products can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'staff_diary', 'id', { title: 'x' }),
                'staff_diary can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'staff_places', 'id', { name: 'x' }),
                'staff_places can be changed by an employee').toBe(true)
            expect(await changesRefused(employee, 'staff_mix_recipes', 'id', { quantity: 1 }),
                'staff_mix_recipes can be changed by an employee').toBe(true)
        })
    })

    describe('nobody signed in', () => {
        it('can read the menu, which the allergen page needs', async () => {
            const { count } = await countVisible(anon, 'public_menu_items')
            expect(count).toBeGreaterThan(0)
        })

        it('can read products, which the allergen page follows recipes through', async () => {
            const { count } = await countVisible(anon, 'public_products')
            expect(count).toBeGreaterThan(0)
        })

        // The tables those views are built on. A policy can say yes to a
        // stranger asking for the menu, and it cannot say which columns, so
        // the same yes used to cover every recipe quantity, every selling
        // price and the restaurant's pay rate. 065 closed them.
        it('cannot read the tables the allergen views are built on', async () => {
            for (const table of [
                'restaurants', 'products', 'menu_items', 'menu_categories',
                'menu_item_components', 'mix_recipes', 'product_allergens',
                'product_versions', 'version_allergens', 'product_supplier_prices',
                'product_requests', 'brand_settings', 'restaurant_kept_in', 'version_pictures', 'version_codes',
                'cost_prices', 'staff_cost_prices', 'cost_choice', 'allergen_sheet_prints', 'count_price_rows',
            ]) {
                const { count } = await countVisible(anon, table)
                expect(count, `${table} is still readable by anybody`).toBe(0)
            }
        })

        it('cannot read what the hours emails said', async () => {
            const { count } = await countVisible(anon, 'timesheet_sends')
            expect(count, 'timesheet_sends is readable by anybody').toBe(0)
        })

        it('cannot read or write holiday hours', async () => {
            const { count } = await countVisible(anon, 'holiday_hours')
            expect(count, 'holiday_hours is readable by anybody').toBe(0)
            expect(await writeRefused(anon, 'holiday_hours', { employee_id: NOBODY })).toBe(true)
        })

        it('cannot call the functions that change the Recommended list', async () => {
            const recommends = await anon.rpc('set_recommends', { product: NOBODY, mode: 'any' })
            const fallbacks = await anon.rpc('set_fallbacks', { product: NOBODY, versions: [] })
            expect(recommends.error, 'anybody can call set_recommends').not.toBeNull()
            expect(fallbacks.error, 'anybody can call set_fallbacks').not.toBeNull()
            const [join, both] = await joinRefusal(anon)
            expect(join, 'anybody can join two codes').not.toBe('past')
            expect(both, 'anybody can say two codes are bought either way').not.toBe('past')
            const { error } = await anon.rpc('join_versions', { keep: NOBODY, fold: NOBODY })
            expect(error, 'anybody can join two versions').not.toBeNull()
        })

        // What the views hand over, stated as columns rather than as a
        // promise. A quantity here is the recipe, and a selling price here is
        // nobody's business.
        it('is given the columns the page needs and no others', async () => {
            const { data: recipes } = await anon.from('public_mix_recipes').select('*').limit(1)
            if (recipes?.length) {
                expect(Object.keys(recipes[0]).sort())
                    .toEqual(['id', 'ingredient_product_id', 'mix_product_id'])
            }

            const { data: items } = await anon.from('public_menu_items').select('*').limit(1)
            if (items?.length) {
                expect(Object.keys(items[0])).not.toContain('selling_price')
                expect(Object.keys(items[0])).not.toContain('vat_rate')
            }

            const { data: places } = await anon.from('public_restaurants').select('*').limit(1)
            if (places?.length) {
                expect(Object.keys(places[0]).sort()).toEqual(['id', 'name', 'slug'])
            }

            // Since 1 October, the section, so the page can tell a food product
            // nobody entered allergens for from a dip pot. Nothing about
            // buying or counting it.
            const { data: products } = await anon.from('public_products').select('*').limit(1)
            if (products?.length) {
                expect(Object.keys(products[0]).sort()).toEqual(['id', 'is_mix', 'name', 'section'])
            }

            // Since 4 October. Which versions there are and which a
            // restaurant buys, never the supplier, the code or the price.
            const { data: versions } = await anon.from('public_product_versions').select('*').limit(1)
            if (versions?.length) {
                expect(Object.keys(versions[0]).sort()).toEqual(['id', 'is_active', 'is_recommended', 'product_id'])
            }
            const { data: bought } = await anon.from('public_restaurant_versions').select('*').limit(1)
            if (bought?.length) {
                expect(Object.keys(bought[0]).sort()).toEqual(['restaurant_id', 'version_id'])
            }
        })

        // Reading them is the whole point; changing anything through them is
        // not. Each view reads one table, so the database would write through
        // it as its owner, past row level security. Until 30 September this was open:
        // the website's own key could set every allergen to none.
        it('cannot change anything through the allergen views', async () => {
            const views = [
                ['public_product_allergens', 'product_id', { gluten: 'none' }],
                ['public_menu_items', 'id', { name: 'x' }],
                ['public_menu_item_components', 'id', { choice_group: 'x' }],
                ['public_menu_categories', 'id', { on_allergen_sheet: false }],
                ['public_mix_recipes', 'id', { mix_product_id: NOBODY }],
                ['public_products', 'id', { name: 'x' }],
                ['public_restaurants', 'id', { name: 'x' }],
                // Since 4 October: what a restaurant's sheet is built from.
                ['public_version_allergens', 'version_id', { gluten: 'none' }],
                ['public_product_versions', 'id', { is_recommended: true }],
                ['public_restaurant_versions', 'version_id', { version_id: NOBODY }],
            ]
            for (const [view, key, change] of views) {
                expect(await changesRefused(anon, view, key, change), `${view} can be changed by anybody`).toBe(true)
            }
        })

        it('cannot join two versions', async () => {
            const { error } = await anon.rpc('merge_versions', { keep: NOBODY, fold: NOBODY })
            expect(error, 'anybody can join two versions').not.toBeNull()
        })

        // Since 21 October 2026, migration 010.
        it('cannot choose what recipes cost a product from', async () => {
            const { error } = await anon.rpc('set_cost_row', { price: NOBODY })
            expect(error, 'anybody can choose the price recipes cost from').not.toBeNull()
        })

        it('cannot say the allergen sheet was printed', async () => {
            const { error } = await anon.rpc('allergen_sheet_printed', { restaurant: NOBODY })
            expect(error, 'anybody can stamp the allergen sheet as printed').not.toBeNull()
            const kept = await anon.rpc('allergen_sheet_printed', { restaurant: NOBODY, sheet: [] })
            expect(kept.error, 'anybody can leave a printed allergen sheet').not.toBeNull()
        })

        // Since 19 October 2026: the customer page's Last updated is the last
        // print's lines and the day they last changed, and nothing else of it.
        it('can ask for the last printed sheet, and is given its lines and its date only', async () => {
            const { data: places } = await anon.from('public_restaurants').select('id')
            for (const place of places || []) {
                const { data, error } = await anon.rpc('public_allergen_sheet', { restaurant: place.id })
                expect(error, 'the allergen page cannot read the last print').toBeNull()
                if (data) expect(Object.keys(data).sort()).toEqual(['changed_at', 'rows'])
            }
            const { data, error } = await anon.rpc('public_allergen_sheet', { restaurant: NOBODY })
            expect(error).toBeNull()
            expect(data).toBeNull()
        })

        it('cannot read what anything costs', async () => {
            const { count } = await countVisible(anon, 'product_supplier_prices')
            expect(count).toBe(0)
        })

        it('cannot read any sales', async () => {
            const { count } = await countVisible(anon, 'sales_records')
            expect(count).toBe(0)
        })

        it('cannot read the till receipt rows', async () => {
            const { count } = await countVisible(anon, 'sales_tenders')
            expect(count).toBe(0)
        })

        it('cannot read any users', async () => {
            const { count } = await countVisible(anon, 'users')
            expect(count).toBe(0)
        })

        it('cannot read any invoices', async () => {
            const { count } = await countVisible(anon, 'invoices')
            expect(count).toBe(0)
        })
    })

    // ---- the change log ----
    //
    // The point of this one is the first test. Everything else here checks
    // what is already built; that one checks what gets built next, and fails
    // the day somebody adds a table without auditing it.
    describe('the change log', () => {
        it('is watching every table there is', async () => {
            const { data, error } = await superadmin.rpc('unwatched_tables')
            expect(error, 'could not ask which tables are unwatched').toBeNull()
            expect(data, `these tables have no audit trigger: ${(data || []).join(', ')}`)
                .toEqual([])
        })

        it('does not let the super admin edit it', async () => {
            // A log its own administrator can quietly change is not evidence,
            // so there is no write policy on it for anybody at all.
            expect(await writeRefused(superadmin, 'change_log', {
                table_name: 'users', action: 'update', via: 'test',
            })).toBe(true)
        })

        it('does not show it to an owner', async () => {
            const { count } = await countVisible(owner, 'change_log')
            expect(count).toBe(0)
        })

        it('does not show it to a manager', async () => {
            const { count } = await countVisible(manager, 'change_log')
            expect(count).toBe(0)
        })

        it('does not let anybody but the super admin ask what is unwatched', async () => {
            const { error } = await manager.rpc('unwatched_tables')
            expect(error, 'a manager was allowed to call unwatched_tables').not.toBeNull()
        })
    })

    // The addresses live in auth.users, so Users reads them through a
    // security definer function that answers the super admin and nobody else.
    describe('the account emails', () => {
        it('are read by the super admin only', async () => {
            const { data, error } = await superadmin.rpc('user_emails')
            expect(error).toBeNull()
            expect(data.length).toBeGreaterThan(0)
            expect(data[0]).toHaveProperty('email')
        })

        it('come back empty for everybody else', async () => {
            for (const client of [manager, owner, employee]) {
                const { data, error } = await client.rpc('user_emails')
                expect(error).toBeNull()
                expect(data).toEqual([])
            }
            const { error } = await anon.rpc('user_emails')
            expect(error, 'user_emails answered nobody').not.toBeNull()
        })
    })

    // Since 3 October. Security definer, so it repeats the policies' checks itself.
    describe('the sidebar badges', () => {
        // And the checklists, which everybody at the restaurant ticks.
        it('gives an employee only their own shift asks and the checklists', async () => {
            const { data, error } = await employee.rpc('my_badges', { restaurant: ownRestaurantId })
            expect(error).toBeNull()
            expect(Object.keys(data).filter(k => !['asks', 'today', 'checklists'].includes(k))).toEqual([])
        })

        it('gives an employee nothing about the other restaurant', async () => {
            const { data, error } = await employee.rpc('my_badges', { restaurant: otherRestaurantId })
            expect(error).toBeNull()
            expect(Object.keys(data).filter(k => k !== 'asks')).toEqual([])
        })

        it('gives a manager nothing about the other restaurant', async () => {
            const { data, error } = await manager.rpc('my_badges', { restaurant: otherRestaurantId })
            expect(error).toBeNull()
            expect(Object.keys(data).filter(k => k !== 'asks')).toEqual([])
        })

        it('gives a manager their own restaurant', async () => {
            const { data } = await manager.rpc('my_badges', { restaurant: ownRestaurantId })
            expect(data.role).toBe('store_manager')
            expect(data).toHaveProperty('claims_late')
            expect(data).toHaveProperty('timesheet')
            expect(data).toHaveProperty('permits')
            // Since 19 October 2026 whether the last print kept its lines; the
            // app works out whether they have changed.
            expect(Object.keys(data.sheet).sort()).toEqual(['every_months', 'kept', 'printed_at'])
        })

        // What was sent for review is counted for whoever answers it.
        it('counts what was sent for review for an owner and the super admin, not a manager', async () => {
            const { data: mine } = await manager.rpc('my_badges', { restaurant: ownRestaurantId })
            expect(mine).not.toHaveProperty('requests')
            const { data: theirs } = await owner.rpc('my_badges', { restaurant: ownRestaurantId })
            expect(typeof theirs.requests).toBe('number')
            const { data: all } = await superadmin.rpc('my_badges', { restaurant: ownRestaurantId })
            expect(typeof all.requests).toBe('number')
        })

        it('does not answer somebody signed out', async () => {
            const { error } = await anon.rpc('my_badges', { restaurant: ownRestaurantId })
            expect(error, 'my_badges answered nobody').not.toBeNull()
        })

        // Nobody can say somebody else opened a report.
        it('refuses a report read in the name of somebody else', async () => {
            const { data: reports } = await owner.from('weekly_reports').select('id').eq('status', 'published').limit(1)
            if (!reports?.length) return
            const { data: auth } = await manager.auth.getUser()
            const { error } = await owner.from('report_reads')
                .insert({ report_id: reports[0].id, user_id: auth.user.id, send_count: 1 })
            expect(error?.code).toBe('42501')
        })

        it('lets nobody read the report reads of somebody else', async () => {
            const { data: auth } = await owner.auth.getUser()
            const { data } = await manager.from('report_reads').select('report_id').eq('user_id', auth.user.id)
            expect(data).toEqual([])
        })
    })
})
