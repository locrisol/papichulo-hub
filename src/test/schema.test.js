import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { photoPath } from '@/lib/photo'
import { ALLERGEN_KEYS } from '@/lib/allergens'
import { STAFF_WEEKS } from '@/lib/roster'

// What supabase/schema.sql must hold that no comparison with live can catch.
//
// The fold is checked by dumping live and a database built from the file and
// comparing them object by object. Both dumps cover public, so anything the
// design puts on a table outside it is invisible to that check, and the two
// triggers on auth.users went missing in the September rewrite without it
// saying a word. Live kept them; a new database, a restore or db:local would
// not have had them.
const schema = readFileSync('supabase/schema.sql', 'utf8')

describe('a database built from schema.sql', () => {
    // Without it a new login has no users row, so get_my_role() is null, every
    // policy refuses them, and they see "Your login is switched off" with no
    // row on the Users page for anybody to give a role to.
    it('gives a new login its users row', () => {
        expect(schema).toContain(
            'CREATE OR REPLACE TRIGGER "on_auth_user_created" AFTER INSERT ON "auth"."users" '
            + 'FOR EACH ROW EXECUTE FUNCTION "public"."handle_new_user"();',
        )
    })

    // Before, not after. The users row points at the login, and the check on
    // that key would refuse the delete before an after trigger could clear it.
    it('takes the users row away before the login goes', () => {
        expect(schema).toContain(
            'CREATE OR REPLACE TRIGGER "on_auth_user_deleted" BEFORE DELETE ON "auth"."users" '
            + 'FOR EACH ROW EXECUTE FUNCTION "public"."handle_delete_user"();',
        )
    })
})

// A store manager's own holiday or day off is an owner's to answer, and the
// database refuses their own answer. Their own part of a day is not: the mail
// tells nobody about it, so nobody else would ever answer it. Since 1 October.
describe('who answers a store manager\'s own time off', () => {
    const start = schema.indexOf('CREATE OR REPLACE FUNCTION "public"."absence_answer_guard"()')
    const guard = schema.slice(start, schema.indexOf('end $$;', start))

    it('is an owner, for a whole day', () => {
        expect(start, 'absence_answer_guard is not in schema.sql').toBeGreaterThan(-1)
        expect(guard).toContain("raise exception 'You cannot answer your own request. An owner has to.'")
    })

    it('is the manager, for their own part of a day', () => {
        expect(guard).toContain('and old.can_work_from is null')
        expect(guard).toContain('and old.can_work_to is null')
    })
})

// The columns the allergen answer depends on. Each one had a default and no
// NOT NULL, and the app reads an empty one as none or as false: an allergen
// left empty by a script or a spreadsheet pasted into the table editor read as
// not present, a MIX whose is_mix was empty was never opened up, and a dish or
// category with is_active empty dropped off the sheet. Since 1 October.
describe('what the allergen answer depends on', () => {
    // One column's line inside one table, from schema.sql.
    function columnLine(table, column) {
        const start = schema.indexOf(`CREATE TABLE IF NOT EXISTS "public"."${table}" (`)
        expect(start, `${table} is not in schema.sql`).toBeGreaterThan(-1)
        const body = schema.slice(start, schema.indexOf(');', start))
        const line = body.split('\n').find(l => l.trim().startsWith(`"${column}" `))
        expect(line, `${table}.${column} is not in schema.sql`).toBeTruthy()
        return line
    }

    it.each([
        ...ALLERGEN_KEYS.map(key => ['product_allergens', key]),
        ['products', 'is_mix'],
        ['products', 'is_active'],
        ['menu_items', 'is_active'],
        ['menu_categories', 'is_active'],
    ])('%s.%s cannot be empty', (table, column) => {
        expect(columnLine(table, column)).toMatch(/NOT NULL/)
    })
})

describe('today, to the database', () => {
    // The database's own date is UTC, and the app writes the date the phone
    // shows. From midnight to one in the morning in summer those are two days,
    // so waste an employee had just logged vanished from their own list the
    // moment it was saved. Live agreed with the file, so only this would say.
    it('is the date in Ireland, never the server date', () => {
        const code = schema.split('\n').filter(line => !line.trim().startsWith('--')).join('\n')
        expect(code).not.toMatch(/current_date/i)
    })
})

// The policies on one table, each as its whole statement.
const policiesOn = table => schema.match(
    new RegExp(String.raw`CREATE POLICY "\w+" ON "public"\."${table}"[^;]*;`, 'g'),
) || []

// One view's definition, from its CREATE to the end of its where clause.
const viewNamed = name => {
    const start = schema.indexOf(`CREATE OR REPLACE VIEW "public"."${name}"`)
    return start < 0 ? '' : schema.slice(start, schema.indexOf(';', start))
}

// Read only, and only for people signed in. A view over one table is one the
// database would otherwise write through as its owner. See 021.
const readOnlyForStaff = name => {
    expect(schema).toMatch(new RegExp(String.raw`revoke all on public\.${name}\s+from anon, authenticated, public;`))
    expect(schema).toMatch(new RegExp(String.raw`grant select on public\.${name}\s+to authenticated;`))
}

describe('what staff are given of their restaurant', () => {
    // A row policy picks rows and cannot pick columns. So the only way to give
    // staff their restaurant without its money and its mail addresses is a
    // view that leaves them out, and no policy on the table for them at all.
    const view = viewNamed('staff_restaurants')

    it('has the hours and rules My shifts needs', () => {
        for (const column of ['opening_hours', 'break_rules', 'roster_rules', 'watch_city_events']) {
            expect(view, `staff_restaurants has no ${column}`).toContain(`"${column}"`)
        }
    })

    it('leaves out the cost targets, the default rate and the mail addresses', () => {
        for (const column of [
            'food_cost_target', 'labour_cost_target', 'packaging_cost_target', 'hourly_rate',
            'report_recipients', 'timesheet_recipients', 'mail_from', 'pay_period_start',
        ]) {
            expect(view, `staff_restaurants hands over ${column}`).not.toContain(column)
        }
    })

    it('gives an employee no way to read the table itself', () => {
        const forStaff = policiesOn('restaurants').filter(p => p.includes("'employee'"))
        expect(forStaff).toEqual([])
    })

    it('can be read by people signed in and changed by nobody', () => {
        readOnlyForStaff('staff_restaurants')
    })
})

describe('what staff are given of their own record on the team', () => {
    // The row carries what they cost per hour and whatever a manager wrote
    // about them in Notes. My shifts finds them through roster_colleagues, so
    // no policy on the table answers to the person it is about.
    it('gives nobody below a manager a read of the employees table', () => {
        const policies = policiesOn('employees')
        expect(policies.length, 'found no policies on employees to check').toBeGreaterThan(0)
        const forStaff = policies.filter(p => p.includes('"auth"."uid"') || p.includes("'employee'"))
        expect(forStaff).toEqual([])
    })
})

describe('what staff are given of the menu', () => {
    // The selling price, the VAT, how much of each thing goes into a dish, and
    // the allergen rows behind the customer page. No staff screen reads any of
    // it, and the customer page reads the public_ views, which leave the money
    // and the quantities out.
    it.each(['menu_items', 'menu_item_components', 'product_allergens', 'menu_categories'])(
        'gives nobody below a manager a read of %s',
        table => {
            const policies = policiesOn(table)
            expect(policies.length, `found no policies on ${table} to check`).toBeGreaterThan(0)
            expect(policies.filter(p => p.includes("'employee'"))).toEqual([])
        },
    )
})

describe('what staff are given of the suppliers', () => {
    // The ones still in use, so they can ring the rep about a delivery. A
    // switched off supplier's contacts and notes are no use on the floor, and
    // is_active can be empty, which the app reads as switched off too.
    it('gives an employee only the suppliers still in use', () => {
        const select = policiesOn('suppliers')
            .find(p => p.startsWith('CREATE POLICY "suppliers_select"')) || ''
        expect(select, 'found no suppliers_select').toContain("'employee'")
        expect(select).toMatch(/= 'employee'::"text"\) AND \("is_active" IS TRUE\)/)
    })
})

describe('what staff are given of the stock takes', () => {
    // The count in progress, which is the only one they can open. Every closed
    // one carries what the stock was worth, and the lines of an old count
    // follow from this, because their rule asks this table as the employee.
    it('gives an employee only the count in progress', () => {
        const select = policiesOn('stock_takes')
            .find(p => p.startsWith('CREATE POLICY "stock_takes_select"')) || ''
        expect(select, 'found no stock_takes_select').toContain("'employee'")
        expect(select).not.toMatch(/ARRAY\[[^\]]*'employee'/)
        expect(select).toMatch(/= 'employee'::"text"\) AND \("restaurant_id" = \( SELECT "public"\."get_my_restaurant_id"\(\) \)\) AND \(\("status"\)::"text" = 'in_progress'::"text"\)/)
    })

    // A reopened count is one staff can read again, so what it was worth has
    // to go when it opens, however it is reopened. The Summary page clears it
    // itself; this is for the SQL editor and a tab left open on the old site.
    it('clears what a count was worth when it is reopened', () => {
        const trigger = schema.match(/CREATE OR REPLACE TRIGGER "stock_takes_reopened_clears_value" [^;]*;/)?.[0] || ''
        expect(trigger, 'found no trigger clearing the value on reopen').toContain('BEFORE UPDATE OF "status" ON "public"."stock_takes"')
        expect(trigger).toContain(`WHEN (((("new"."status")::"text" = 'in_progress'::"text") AND (("old"."status")::"text" IS DISTINCT FROM 'in_progress'::"text")))`)
        const start = schema.indexOf('CREATE OR REPLACE FUNCTION "public"."stock_take_reopened_clears_value"()')
        expect(schema.slice(start, schema.indexOf('$$;', start))).toContain('new.total_value := null;')
    })
})

describe('what staff are given of their delivery problems', () => {
    // The notes they took at the door, through my_claims. Once a manager
    // matches one to a line it carries what it was worth and what came back,
    // and a row policy cannot hide a column, so no policy on the table lets
    // an employee read it. Raising one is still theirs.
    const view = viewNamed('my_claims')

    it('leaves out the money and the invoice it was matched to', () => {
        expect(view, 'my_claims is not in schema.sql').toContain('"invoice_line_claims"')
        for (const column of ['amount', 'credited_amount', 'invoice_id', 'invoice_line_id', 'credit_invoice_id', 'counted_week']) {
            expect(view, `my_claims hands over ${column}`).not.toContain(`"c"."${column}"`)
        }
    })

    it('gives each person their own, at their own restaurant', () => {
        expect(view).toMatch(/"c"\."raised_by" = \( SELECT "auth"\."uid"\(\) \)/)
        expect(view).toMatch(/"c"\."restaurant_id" = \( SELECT "public"\."get_my_restaurant_id"\(\) \)/)
    })

    it('gives an employee no read of the table itself', () => {
        const reads = policiesOn('invoice_line_claims').filter(p => !p.includes('FOR INSERT'))
        expect(reads.length, 'found no policies on invoice_line_claims to check').toBeGreaterThan(0)
        expect(reads.filter(p => p.includes("'employee'"))).toEqual([])
    })

    it('can be read by people signed in and changed by nobody', () => {
        readOnlyForStaff('my_claims')
    })
})

describe('what staff are given of the swap requests', () => {
    // Their own, whole, because the cards on My shifts are about them. Of
    // everybody else's, only which shifts somebody has asked about, for the
    // mark on the week: not who asked whom, the hours or the message.
    it('gives an employee only the requests they are part of', () => {
        const read = policiesOn('shift_requests')
            .find(p => p.startsWith('CREATE POLICY "shift_requests_read"')) || ''
        expect(read, 'found no shift_requests_read').toContain('"from_employee_id" = ( SELECT "public"."get_my_employee_id"() )')
        expect(read).toContain('"to_employee_id" = ( SELECT "public"."get_my_employee_id"() )')
        expect(read).toContain(`ARRAY['owner'::"text", 'store_manager'::"text"]`)
        // Before, anybody at the restaurant read every request there.
        expect(read).not.toMatch(/OR \("restaurant_id" = \( SELECT "public"\."get_my_restaurant_id"\(\) \)\)\)\);$/)
    })

    it('marks the shifts asked about with nothing else of the request', () => {
        const view = viewNamed('roster_asks')
        expect(view, 'roster_asks is not in schema.sql').toContain('"shift_requests"')
        const columns = [...view.slice(0, view.indexOf('FROM')).matchAll(/"r"\."(\w+)"/g)].map(m => m[1])
        expect(columns).toEqual(['give_shift_id', 'take_shift_id', 'status'])
        expect(view).toContain(`ARRAY['asked'::"text", 'accepted'::"text"]`)
        expect(view).toMatch(/"r"\."restaurant_id" = \( SELECT "public"\."get_my_restaurant_id"\(\) \)/)
        readOnlyForStaff('roster_asks')
    })
})

describe('what staff are given of the roster', () => {
    // The week as it went out, through roster_published, which gives the note
    // a manager writes on a shift only to the person on it. The table itself
    // carries every colleague's note and every draft, so every rule on it asks
    // for a manager.
    it('gives nobody below a manager a read of roster_shifts', () => {
        const policies = policiesOn('roster_shifts')
        expect(policies.length, 'found no policies on roster_shifts to check').toBeGreaterThan(0)
        expect(policies.filter(p => !p.includes('"public"."get_my_role"()') || p.includes("'employee'"))).toEqual([])
    })
})

describe('what staff are given of the products', () => {
    // The columns a count and the Waste page use, through staff_products. The
    // notes, the weight loss, what one piece weighs and how often it is counted
    // are for the Products page, and a row policy cannot hide a column.
    it('gives the columns staff screens use and no others', () => {
        const view = viewNamed('staff_products')
        expect(view, 'staff_products is not in schema.sql').toContain('"public"."products"')
        const columns = [...view.slice(0, view.indexOf('FROM')).matchAll(/"p"\."(\w+)"/g)].map(m => m[1])
        expect(columns.sort()).toEqual([
            'batch_yield', 'category', 'held_for', 'id', 'is_active', 'is_mix', 'name', 'section', 'unit',
        ])
        expect(view).toContain('( SELECT "public"."get_my_role"() ) IS NOT NULL')
        readOnlyForStaff('staff_products')
    })

    it('gives an employee no read of the table itself', () => {
        const policies = policiesOn('products')
        expect(policies.length, 'found no policies on products to check').toBeGreaterThan(0)
        expect(policies.filter(p => p.includes("'employee'"))).toEqual([])
    })
})

describe('what staff are given of the diary', () => {
    // What is on, through staff_diary, without where each entry is on Google
    // or who wrote it. The Google ids are what the calendar function acts on,
    // and neither is on any staff screen.
    it('leaves out the Google ids and who wrote it', () => {
        const view = viewNamed('staff_diary')
        expect(view, 'staff_diary is not in schema.sql').toContain('"public"."diary_entries"')
        for (const column of ['google_event_ids', 'created_by', 'created_at', 'updated_at']) {
            expect(view.slice(0, view.indexOf('FROM')), `staff_diary hands over ${column}`).not.toContain(`"d"."${column}"`)
        }
        expect(view).toContain('( SELECT "public"."get_my_restaurant_id"() ) = ANY ("d"."restaurant_ids")')
        expect(view).toContain('( SELECT "public"."get_my_role"() ) IS NOT NULL')
        readOnlyForStaff('staff_diary')
    })

    // His, 15 October: an entry still at Enquiry has not been decided, so the
    // group's and the restaurant's stay off staff screens until it is. Their
    // own private ones are theirs whatever they are.
    it('leaves out an enquiry, except a private entry of their own', () => {
        const view = viewNamed('staff_diary')
        expect(view).toContain(`AND ("d"."status" <> 'enquiry'::"text")) OR (("d"."scope" = 'private'::"text")`)
    })

    // Their own private entries stay, and answer only to who wrote them.
    // Nothing else in the table answers to anybody below a manager.
    it('gives an employee no read of the group or site entries in the table', () => {
        const select = policiesOn('diary_entries')
            .find(p => p.startsWith('CREATE POLICY "diary_entries_select"')) || ''
        const shared = select.slice(0, select.indexOf(`("scope" = 'private'::"text")`))
        expect(shared, 'found no shared scopes in diary_entries_select').toContain(`'all_sites'`)
        expect(shared).not.toContain('IS NOT NULL')
        expect(shared).toContain(`("scope" = 'all_sites'::"text") AND (( SELECT "public"."get_my_role"() ) = ANY (ARRAY['super_admin'::"text", 'owner'::"text", 'store_manager'::"text"]))`)
        expect(shared).toContain(`(( SELECT "public"."get_my_role"() ) = ANY (ARRAY['owner'::"text", 'store_manager'::"text"])) AND (( SELECT "public"."get_my_restaurant_id"() ) = ANY ("restaurant_ids"))`)
    })
})

describe('how far back and ahead staff see the team', () => {
    // My shifts steps eight weeks either way. Outside that, staff are not told
    // who left long ago, whose time off was last year, or a colleague's leaving
    // date months before it matters. The views give a week more than the page
    // opens, so a week at the edge is never cut short.
    const sqlDays = view => {
        const found = [...view.matchAll(/'Europe\/Dublin'::"text"\)\)::"date" [-+] (\d+)\)/g)].map(m => Number(m[1]))
        expect(found.length, `no window in ${view.slice(0, 60)}`).toBeGreaterThan(0)
        return Math.min(...found)
    }

    const WINDOWED = ['roster_colleagues', 'roster_away', 'roster_published']

    it.each(WINDOWED)('%s covers every week My shifts opens', name => {
        // The far edge of the furthest week, from any day of this one.
        expect(sqlDays(viewNamed(name))).toBeGreaterThanOrEqual(STAFF_WEEKS * 7 + 6)
    })

    // One number for all three. A shift is no use without the names on it and
    // who is off that day, and a wider window on one of them only hands over
    // more than the page can show.
    it('gives the team, its time off and the published week the same weeks', () => {
        const each = WINDOWED.map(name => [...viewNamed(name)
            .matchAll(/'Europe\/Dublin'::"text"\)\)::"date" [-+] (\d+)\)/g)].map(m => Number(m[1])))
        each.forEach((days, i) => expect(days.length, `no window in ${WINDOWED[i]}`).toBeGreaterThanOrEqual(2))
        const days = each.flat()
        expect(new Set(days).size, `the views do not agree: ${days.join(', ')}`).toBe(1)
    })

    // roster_published goes by the day each shift was when it went out, which
    // is a CASE on whether it has changed since, so the window is on that and
    // not on the day the draft has moved it to.
    it('roster_published has the window the right way round, on the day as it went out', () => {
        const view = viewNamed('roster_published')
        const where = view.slice(view.lastIndexOf('WHERE'))
        const day = String.raw`\(\(\("now"\(\) AT TIME ZONE 'Europe\/Dublin'::"text"\)\)::"date"`
        const asItWent = String.raw`CASE\s+WHEN \("s"\."published_at" IS NOT NULL\) THEN "s"\."shift_date"\s+`
            + String.raw`ELSE \(\("s"\."published_as" ->> 'shift_date'::"text"\)\)::"date"\s+END`
        expect(where).toMatch(new RegExp(String.raw`${asItWent} >= ${day} - \d+\)`))
        expect(where).toMatch(new RegExp(String.raw`${asItWent} <= ${day} \+ \d+\)`))
    })

    // The number of days is not enough on its own. Written the wrong way
    // round, the same number keeps out everybody on the team this week and
    // staff see only their own row. Somebody counts from the day they start
    // to the day they leave, and time off while any of it is inside.
    it.each([
        ['roster_colleagues', '"e"."started_on" <=', '"e"."ended_on" >='],
        ['roster_away', '"starts_on" <=', '"ends_on" >='],
    ])('%s has the window the right way round', (name, starts, ends) => {
        const view = viewNamed(name)
        const where = view.slice(view.lastIndexOf('WHERE'))
        const day = String.raw`\(\(\("now"\(\) AT TIME ZONE 'Europe\/Dublin'::"text"\)\)::"date"`
        const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        expect(where).toMatch(new RegExp(String.raw`\(${escape(starts)} ${day} \+ \d+\)\)`))
        expect(where).toMatch(new RegExp(String.raw`\(${escape(ends)} ${day} - \d+\)\)`))
    })

    it('keeps has_login the last column of roster_colleagues', () => {
        const view = viewNamed('roster_colleagues')
        expect(view.slice(0, view.indexOf('FROM ("public"."employees"')).trim()).toMatch(/AS "has_login"$/)
    })

    it('never tells staff a leaving date beyond the weeks they can open', () => {
        const view = viewNamed('roster_colleagues')
        expect(view).toMatch(/CASE\s+WHEN \("e"\."ended_on" <= /)
    })
})

describe('what staff are given of what is on near us', () => {
    // A place as the roster and the calendar draw it: its name, the short one
    // and how many it holds. Not the page address, the Ticketmaster id, how it
    // is read or what went wrong, which are for Settings and the feed notice.
    it('gives the place without how it is set up', () => {
        const view = viewNamed('staff_places')
        expect(view, 'staff_places is not in schema.sql').toContain('"public"."places"')
        const columns = [...view.slice(0, view.indexOf('FROM')).matchAll(/"p"\."(\w+)"/g)].map(m => m[1])
        expect(columns.sort()).toEqual(['capacity', 'id', 'name', 'short_name'])
        readOnlyForStaff('staff_places')
    })

    // Only the employee side narrows. places_delete_only_when_unused reads
    // restaurant_places and events as the manager deleting, so a manager who
    // could not see the other restaurant's pairings could delete its place.
    it('gives an employee no read of the places table, and a manager all of it', () => {
        const select = policiesOn('places').find(p => p.startsWith('CREATE POLICY "places_select"')) || ''
        expect(select, 'found no places_select').not.toContain('IS NOT NULL')
        expect(select).toContain(`ARRAY['super_admin'::"text", 'owner'::"text", 'store_manager'::"text"]`)
    })

    it('gives an employee only their own restaurant\'s pairings, and a manager every one', () => {
        const select = policiesOn('restaurant_places').find(p => p.startsWith('CREATE POLICY "restaurant_places_select"')) || ''
        expect(select, 'found no restaurant_places_select').not.toContain('IS NOT NULL')
        expect(select).toMatch(/^CREATE POLICY "restaurant_places_select" [^;]*\(\( SELECT "public"\."get_my_role"\(\) \) = ANY \(ARRAY\['super_admin'::"text", 'owner'::"text", 'store_manager'::"text"\]\)\) OR/)
        expect(select).toContain(`= 'employee'::"text") AND ("restaurant_id" = ( SELECT "public"."get_my_restaurant_id"() ))`)
    })

    // His, 15 October: staff were seeing listings nobody had decided on yet.
    // Only kept ones, or ones from a feed trusted as it stands.
    it('gives an employee only kept or trusted listings, and none from a place they do not watch', () => {
        const policies = policiesOn('events').filter(p => p.includes('FOR SELECT'))
        expect(policies.filter(p => p.includes('IS NOT NULL')), 'a read of every listing for anybody signed in').toEqual([])
        const staff = policies.find(p => p.includes("'employee'")) || ''
        expect(staff, 'found no read of events for staff').toContain(`"review" = ANY (ARRAY['trusted'::"text", 'kept'::"text"])`)
        expect(staff).toMatch(/FROM "public"\."restaurant_places" "rp"\s+WHERE \(\("rp"\."place_id" = "events"\."place_id"\) AND \("rp"\."restaurant_id" = \( SELECT "public"\."get_my_restaurant_id"\(\) \)\) AND "rp"\."is_active"\)/)
    })
})

describe('what staff are given of the recipes', () => {
    // What goes into a MIX and how much, which values what they count and log
    // as waste (his decision of 29 September), through staff_mix_recipes. Not
    // the notes beside each line, which no staff screen shows.
    it('gives the quantities without the notes', () => {
        const view = viewNamed('staff_mix_recipes')
        expect(view, 'staff_mix_recipes is not in schema.sql').toContain('"public"."mix_recipes"')
        const columns = [...view.slice(0, view.indexOf('FROM')).matchAll(/"r"\."(\w+)"/g)].map(m => m[1])
        expect(columns.sort()).toEqual(['id', 'ingredient_product_id', 'mix_product_id', 'quantity'])
        expect(view).toContain('( SELECT "public"."get_my_role"() ) IS NOT NULL')
        readOnlyForStaff('staff_mix_recipes')
    })

    it('gives an employee no read of the table itself', () => {
        const policies = policiesOn('mix_recipes')
        expect(policies.length, 'found no policies on mix_recipes to check').toBeGreaterThan(0)
        expect(policies.filter(p => p.includes("'employee'"))).toEqual([])
    })
})

describe('a switched off account', () => {
    // get_my_role() answers nothing for an account that is not active, which
    // is how every rule refuses a leaver the night after their last day. A
    // rule that only asks auth.uid() skips that check.
    it('reads none of its own private diary entries', () => {
        const select = policiesOn('diary_entries')
            .find(p => p.startsWith('CREATE POLICY "diary_entries_select"')) || ''
        // Private is the last of the three scopes in the rule.
        const own = select.slice(select.indexOf(`("scope" = 'private'::"text")`))
        expect(own, 'found no private scope in diary_entries_select').toContain('"auth"."uid"')
        expect(own).toContain('( SELECT "public"."get_my_role"() ) IS NOT NULL')
    })
})

describe('the nightly photo job', () => {
    // It keeps a photo while its round is open, and finds the round from the
    // third folder of the path. Pinned against where the app puts the photo,
    // so the round cannot move in the path without a test saying the job
    // would then delete photos still waiting to be submitted. Live would agree
    // with the file either way, so no comparison would notice.
    it('keeps an open round\'s photos, looking for the round where the app puts it', () => {
        const round = 'b3f1c2d4-0000-4000-8000-000000000001'
        expect(photoPath('R1', 'round', round).split('/')[2]).toBe(round)

        const due = schema.slice(schema.indexOf('function public.checklist_photos_due()'))
        expect(due.slice(0, due.indexOf('$$;')))
            .toMatch(/r\.id::text = split_part\(o\.name, '\/', 3\)\s+and r\.ended_at is null/)
    })
})

describe('places say how their last read went', () => {
    // read-listings writes it when a page cannot be read, and the settings row
    // shows it. Without the column a page failing every Monday only kept an
    // old date with nothing saying why.
    it('has a column for what went wrong reading a page', () => {
        const table = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS "public"."places"'))
        expect(table.slice(0, table.indexOf(');'))).toContain('"read_problem" "text"')
    })
})

describe('the change log', () => {
    // Every Ticketmaster sync stamps the place it checked, twice a day and on
    // every manager's visit, and the weekly page read does the same. Logged,
    // that was four places writing "The Hub itself" into Changes all day long
    // to say only that something ran. What went wrong is real news, so it stays.
    const ignoredIn = text => {
        const found = /audit_ignored_columns"?\(\)[\s\S]*?array\[([^\]]*)\]/.exec(text)
        return found ? found[1].split(',').map(v => v.trim().replace(/'/g, '')) : []
    }

    it('does not log a sync that only says when it ran and how many it found', () => {
        for (const text of [schema]) {
            const ignored = ignoredIn(text)
            for (const column of ['updated_at', 'last_seen_at', 'feed_synced_at', 'feed_count', 'last_read_at', 'last_read_count', 'priced_at']) {
                expect(ignored).toContain(column)
            }
            expect(ignored).not.toContain('feed_problem')
            expect(ignored).not.toContain('read_problem')
        }
    })
})

// The Recommended list, 19 October 2026: owners and the super admin keep it,
// store managers read it, and nothing about it reaches staff.
describe('the Recommended list', () => {
    const policy = name => schema.match(new RegExp(String.raw`create policy ${name} on [^;]*;`))?.[0] || ''
    const fn = name => {
        const start = schema.indexOf(`create or replace function public.${name}(`)
        expect(start, `${name} is not in schema.sql`).toBeGreaterThan(-1)
        return schema.slice(start, schema.indexOf('end $$;', start))
    }
    const table = name => {
        const start = schema.indexOf(`create table if not exists public.${name} (`)
        expect(start, `${name} is not in schema.sql`).toBeGreaterThan(-1)
        return schema.slice(start, schema.indexOf(');', start))
    }

    it('never makes a version recommended and a fallback at once, and never two fallbacks one place', () => {
        expect(table('product_versions')).toContain('check (not (is_recommended and fallback_rank is not null))')
        expect(schema).toMatch(/product_versions_one_per_fallback_rank\s+on public\.product_versions \(product_id, fallback_rank\) where fallback_rank is not null/)
    })

    it('keeps the list to owners and the super admin, removing a version as well', () => {
        const guard = fn('brand_choice_guard')
        for (const column of ['fallback_rank', 'notes', 'description', 'is_active', 'name', 'is_recommended']) {
            expect(guard, `a store manager can change ${column}`).toContain(`new.${column} is distinct from old.${column}`)
        }
        expect(guard).toMatch(/tg_op = 'DELETE' then\s+raise exception 'Only an owner can remove a version'/)
        expect(schema).toMatch(/"product_versions_brand_choice" BEFORE INSERT OR UPDATE OR DELETE ON "public"\."product_versions"/)
    })

    it('shows a version\'s pictures to managers, and lets only owners add or take them away', () => {
        expect(policy('version_pictures_select')).toContain("'store_manager'")
        for (const name of ['version_pictures_write', 'version_picture_files_add', 'version_picture_files_remove']) {
            expect(policy(name), `${name} is missing`).toContain("'owner'")
            expect(policy(name), `a store manager can ${name}`).not.toContain('store_manager')
        }
        expect(policy('version_picture_files_read')).toContain("bucket_id = 'version-pictures'")
        expect(policy('version_picture_files_read')).not.toContain('employee')
    })

    it('lets nobody write a version\'s other codes yet', () => {
        const onCodes = schema.match(/create policy \w+ on public\.version_codes[^;]*;/g) || []
        expect(onCodes).toHaveLength(1)
        expect(onCodes[0]).toContain('for select')
        expect(schema).toContain('grant select on table public.version_codes to authenticated;')
    })

    it('lets only people signed in call the functions that change it', () => {
        for (const signature of ['set_recommends(product uuid, mode text)', 'set_fallbacks(product uuid, versions uuid[])']) {
            expect(schema).toContain(`revoke all on function public.${signature} from public, anon, authenticated, service_role;`)
            expect(schema).toContain(`grant execute on function public.${signature} to authenticated;`)
        }
    })

    it('runs those functions as whoever calls them, so the guard decides', () => {
        for (const name of ['set_recommends', 'set_fallbacks']) {
            expect(fn(name), `${name} goes round the rules`).not.toMatch(/security definer/i)
        }
    })

    it('starts cleaning, packaging and drinks with any version, only as they are added', () => {
        expect(schema).toMatch(/"products_default_recommends" BEFORE INSERT ON "public"\."products"/)
        expect(fn('product_default_recommends')).toContain("new.section in ('Cleaning', 'Packaging') or new.category = 'drink'")
    })

    it('stamps when a price changed only when what it costs changes', () => {
        const body = fn('price_priced_at')
        expect(body).toContain('(new.price_per_case, new.price_per_unit, new.units_per_case)')
        expect(body).not.toMatch(/is_preferred|allow_loose_count|supplier_code/)
    })

    // One thing under two codes is one version (step 4, 19 October 2026):
    // nothing copies a version any more, so nothing a level deeper carries a
    // recommendation for a store manager.
    it('never copies a version, and finds one by any of its codes', () => {
        const body = fn('price_version')
        expect(body).not.toMatch(/v\.notes, v\.description|is_recommended/)
        expect(body).toContain('from public.version_codes c')
        expect(fn('brand_choice_guard')).not.toContain('pg_trigger_depth')
    })

    // Where a version was kept was the last thing a store manager wrote on
    // one; they still add versions by buying them, through price_version.
    it('lets only owners and the super admin write versions directly', () => {
        expect(policy('product_versions_write')).toContain("'owner'")
        expect(policy('product_versions_write')).not.toContain('store_manager')
        expect(fn('price_version')).toMatch(/language plpgsql security definer/)
    })
})

// Where each restaurant keeps a product (his decision of 18 October 2026).
describe('where a restaurant keeps a product', () => {
    const policy = name => schema.match(new RegExp(String.raw`create policy ${name} on [^;]*;`))?.[0] || ''
    const start = schema.indexOf('create table if not exists public.restaurant_kept_in (')
    const table = start === -1 ? '' : schema.slice(start, schema.indexOf(');', start))

    // One place (his, 29 November 2026): the section, and nothing else.
    it('is a table of one row per restaurant and product, one of the five places', () => {
        expect(table, 'restaurant_kept_in is not a table in schema.sql').not.toBe('')
        expect(schema).not.toMatch(/create or replace view public\.restaurant_kept_in/)
        expect(table).toContain('unique (restaurant_id, product_id)')
        expect(table).toContain("check (section in ('Freezer', 'Cold Room', 'Dry', 'Packaging', 'Cleaning'))")
        expect(table).not.toContain('also_in')
    })

    it('is read by everybody who counts at their own restaurant, and changed by its managers', () => {
        expect(policy('restaurant_kept_in_select')).toContain("'employee'")
        expect(policy('restaurant_kept_in_select')).toContain('restaurant_id = (select public.get_my_restaurant_id())')
        const write = policy('restaurant_kept_in_write')
        expect(write).toContain("array['owner', 'store_manager']")
        expect(write, 'an employee can change where things are kept').not.toContain('employee')
        expect(write).toContain('restaurant_id = (select public.get_my_restaurant_id())')
        expect(schema).toContain('grant select, insert, update, delete on table public.restaurant_kept_in to authenticated;')
    })
})

// The same thing under a new code, and two codes bought either way.
describe('codes on versions', () => {
    const fn = name => {
        const start = schema.indexOf(`create or replace function public.${name}(`)
        expect(start, `${name} is not in schema.sql`).toBeGreaterThan(-1)
        return schema.slice(start, schema.indexOf('end $$;', start))
    }
    const CODE_UPDATE = 'code_update(keep_price uuid, new_code text, make_main boolean, line_ids uuid[], line_category text)'
    const BUY_BOTH = 'buy_both(keep_price uuid, other_price uuid)'

    it('lets people signed in call code_update and buy_both, and nobody call join_versions', () => {
        for (const signature of [CODE_UPDATE, BUY_BOTH]) {
            expect(schema).toContain(`grant execute on function public.${signature}`)
        }
        expect(schema).toContain('grant execute on function public.join_versions(keep uuid, fold uuid) to service_role;')
        expect(schema).not.toMatch(/grant execute on function public\.join_versions[^;]*authenticated/)
    })

    // They run as the database, so they check who is asking themselves: a
    // manager of the price's own restaurant, an owner there, or the super admin.
    it('checks who is asking before it changes anything', () => {
        for (const name of ['code_update', 'buy_both']) {
            const body = fn(name)
            expect(body).toMatch(/security definer/)
            expect(body).toContain("me not in ('owner', 'store_manager', 'super_admin')")
            expect(body).toContain('restaurant_id is distinct from public.get_my_restaurant_id()')
            expect(body.indexOf("using errcode = '42501'"), `${name} changes something before checking`)
                .toBeLessThan(body.indexOf("set_config('app.joining_codes'"))
        }
    })

    it('lets the guard step aside only inside those two, for that transaction', () => {
        expect(schema).toContain("if current_setting('app.joining_codes', true) = 'on' then")
        const set = schema.match(/set_config\('app\.joining_codes', 'on', (\w+)\)/g) || []
        expect(set.length).toBeGreaterThan(0)
        for (const call of set) expect(call).toContain("'on', true)")
    })

    it('refuses to join two versions whose allergens differ', () => {
        expect(fn('join_versions')).toContain('is distinct from')
        expect(fn('join_versions')).toContain('Make them the same on the Allergens page first')
    })

    it('lets more than one code of a version point at its price', () => {
        expect(schema).not.toContain('supplier_codes_one_per_price')
    })
})

// What recipes cost from (step 5, 19 October 2026).
describe('what recipes cost from', () => {
    const view = name => {
        const start = schema.indexOf(`create or replace view public.${name} as`)
        expect(start, `${name} is not in schema.sql`).toBeGreaterThan(-1)
        return schema.slice(start, schema.indexOf(';', start))
    }
    const fn = name => {
        const start = schema.indexOf(`create or replace function public.${name}(`)
        expect(start, `${name} is not in schema.sql`).toBeGreaterThan(-1)
        return schema.slice(start, schema.indexOf('end $$;', start))
    }

    it('costs a product with a recommended set at the dearest sensible price of it, its own first', () => {
        const body = view('cost_choice')
        expect(body).toContain('v.is_recommended and v.is_active')
        expect(body).toContain('order by s.restaurant_id, s.product_id, s.price_per_unit desc')
        expect(body).toContain('s.price_per_unit <= s.cheapest * 4')
    })

    // Staff get only what their screens use (his rule of 1 October).
    it('gives staff the cost and nothing else, and managers where it comes from', () => {
        expect(view('staff_cost_prices')).toMatch(/select c\.restaurant_id, c\.product_id, c\.price_per_unit\s+from public\.cost_choice c/)
        expect(view('staff_cost_prices')).toContain("'employee'")
        expect(view('cost_prices')).toContain('c.borrowed')
        expect(view('cost_prices')).not.toContain("'employee'")
        for (const name of ['cost_prices', 'staff_cost_prices']) {
            expect(view(name)).toContain('c.restaurant_id = (select public.get_my_restaurant_id())')
            expect(schema).toContain(`grant select on public.${name} to authenticated;`)
        }
        expect(schema).not.toMatch(/grant select on public\.cost_choice/)
    })

    it('keeps the row recipes cost from in line, never after is_preferred alone', () => {
        expect(fn('keep_cost_row')).toContain('c.from_set and c.own_price_id is not null')
        const triggers = schema.match(/create trigger \w+_cost_row[^;]*;/g) || []
        expect(triggers).toHaveLength(3)
        for (const t of triggers) expect(t, t).not.toContain('is_preferred')
        expect(schema).toContain('grant execute on function public.keep_cost_row(restaurant uuid, product uuid) to service_role;')
        expect(schema).not.toMatch(/grant execute on function public\.keep_cost_row[^;]*authenticated/)
    })

    // Migration 010, 21 October 2026. Checked when a change is finished,
    // because keep_cost_row moves the flag in one update that meets the new
    // row before the old one has let go.
    it('lets one price per product at each restaurant be the one recipes cost from', () => {
        expect(schema).toMatch(/add constraint product_supplier_prices_one_preferred\s+exclude using btree \(restaurant_id with =, product_id with =\) where \(is_preferred\)\s+deferrable initially deferred;/)
    })

    // So nothing the app sends marks a second row first and clears the rest
    // after, and it runs as whoever calls it, under the same row rules.
    it('moves it by hand in one call, never for a product the Recommended list decides', () => {
        const body = fn('set_cost_row')
        expect(body).not.toMatch(/security definer/)
        expect(body).toContain('set is_preferred = (id = price)')
        expect(body).toContain("pr.recommends = 'versions'")
        expect(schema).toContain('grant execute on function public.set_cost_row(price uuid) to authenticated;')
        expect(schema).not.toMatch(/grant execute on function public\.set_cost_row[^;]*anon/)
    })
})

// Migration 011, 21 October 2026.
describe('what the recommended list left to finish', () => {
    // Staff count, and may not read versions or prices: ids only.
    it('tells a count which rows to take packs from, and nothing of them', () => {
        const start = schema.indexOf('create or replace view public.count_price_rows as')
        expect(start, 'count_price_rows is not in schema.sql').toBeGreaterThan(-1)
        const view = schema.slice(start, schema.indexOf(';', start))
        expect(view).toMatch(/select p\.restaurant_id, p\.product_id, p\.id as price_id, p\.is_preferred\s+from/)
        expect(view).toContain("pr.recommends = 'versions' and v.is_recommended and v.is_active")
        expect(view).toContain('p.restaurant_id = (select public.get_my_restaurant_id())')
        expect(schema).toContain('grant select on public.count_price_rows to authenticated;')
    })

    // It reads the other restaurant's prices, so it asks who is asking first.
    it('works out what a change to the list would cost for owners only, and hands back the cost', () => {
        const start = schema.indexOf('create or replace function public.recommended_cost_preview(')
        expect(start, 'recommended_cost_preview is not in schema.sql').toBeGreaterThan(-1)
        const body = schema.slice(start, schema.indexOf('end $$;', start))
        expect(body).toMatch(/security definer/)
        expect(body.indexOf("using errcode = '42501'")).toBeLessThan(body.indexOf('return query'))
        expect(body).toContain('s.per <= s.cheapest * 4')
        expect(body).toMatch(/returns table \(restaurant_id uuid, restaurant_name text, cost_now numeric, borrowed_now boolean,\s+cost_after numeric, borrowed_after boolean\)/)
        expect(schema).not.toMatch(/grant execute on function public\.recommended_cost_preview[^;]*anon/)
    })
})

// Step 10, 21 October 2026: what the recommended list left behind.
describe('what is gone', () => {
    it('keeps no places on a version, which each restaurant says for itself', () => {
        const start = schema.indexOf('create table if not exists public.product_versions (')
        const table = schema.slice(start, schema.indexOf(');', start))
        expect(table).not.toMatch(/\n\s+(section|also_in)\s/)
        expect(schema).toContain('create table if not exists public.restaurant_kept_in (')
    })

    it('has no allergens_changed_at, the date the sheet was once judged by', () => {
        expect(schema).not.toContain('allergens_changed_at')
    })

    // Migration 017, 29 November 2026: a product is kept and counted in one
    // place, so nothing says a second.
    it('has no Also in, on a product or at a restaurant', () => {
        expect(schema).not.toContain('also_in')
        expect(schema).not.toContain('products_also_in_known')
    })
})

// Migration 014, 9 November 2026.
describe('somebody from another restaurant', () => {
    const start = schema.indexOf('CREATE TABLE IF NOT EXISTS "public"."timesheet_entries" (')
    const table = schema.slice(start, schema.indexOf(');', start))

    it('keeps what the till called her, last, where 014 put it on live', () => {
        expect(start, 'timesheet_entries is not in schema.sql').toBeGreaterThan(-1)
        expect(table).toMatch(/"updated_at" timestamp with time zone DEFAULT "now"\(\) NOT NULL,\s+(--[^\n]*\n\s+)*"till_name" "text",/)
    })

    it('makes a row one person or the other, and keeps the till name to a typed name', () => {
        expect(table).toContain('CONSTRAINT "timesheet_entries_one_person" CHECK ((("employee_id" IS NULL) OR ("person_name" IS NULL)))')
        expect(table).toMatch(/CONSTRAINT "timesheet_entries_till_name_with_a_typed_name" CHECK \(\s+\("till_name" IS NULL\) OR \(\("employee_id" IS NULL\) AND \("btrim"\("till_name"\) <> ''::"text"\)\)\s+\)/)
        // Still allowed: a typed name and no employee.
        expect(table).toContain('CONSTRAINT "timesheet_entries_has_a_person" CHECK (')
    })

    it('never remembers her as a till name', () => {
        const names = schema.slice(
            schema.indexOf('CREATE TABLE IF NOT EXISTS "public"."timesheet_names" ('),
            schema.indexOf(');', schema.indexOf('CREATE TABLE IF NOT EXISTS "public"."timesheet_names" (')),
        )
        expect(names).toContain('CONSTRAINT "timesheet_names_says_something" CHECK ((("employee_id" IS NOT NULL) <> "ignored"))')
        expect(names).not.toMatch(/person_name|till_name/)
    })

    it('costs her hours at the restaurant rate in labour_by_day, as it always has', () => {
        expect(schema).toContain('COALESCE(("t"."employee_id")::"text", "t"."person_name")')
    })

    it('sends her name with last week\'s rows to the sidebar', () => {
        const at = schema.indexOf('create or replace function public.my_badges(restaurant uuid) returns jsonb')
        const body = schema.slice(at, schema.indexOf('end $$;', at))
        expect(body).toContain("'id', t.id, 'employee_id', t.employee_id, 'person_name', t.person_name, 'work_date', t.work_date,")
    })

    // The newest migration that carries my_badges is what live runs. 020 (the
    // holiday hours) copied it again, from 016's.
    it('is the same badge function in the newest migration as in schema.sql', () => {
        const migration = readFileSync('supabase/migrations/020_holiday_hours_by_week.sql', 'utf8')
        const take = text => {
            const at = text.indexOf('create or replace function public.my_badges(restaurant uuid) returns jsonb')
            return text.slice(at, text.indexOf('end $$;', at))
        }
        expect(take(migration)).toBe(take(schema))
        // The old holiday column is to be dropped, and a function still
        // naming it would stop working that day.
        expect(take(schema)).not.toContain('a.hours')
    })
})

// Migration 015, 9 November 2026.
describe('what each email of the hours said', () => {
    const start = schema.indexOf('create table if not exists public.timesheet_sends (')
    const table = schema.slice(start, schema.indexOf(');', start))
    const migration = readFileSync('supabase/migrations/015_what_the_hours_said.sql', 'utf8')
    const tableIn = text => {
        const at = text.indexOf('create table if not exists public.timesheet_sends (')
        return text.slice(at, text.indexOf(');', at))
    }

    it('is a table of a row a week an email carried, week 1 alone or the pay period', () => {
        expect(start, 'timesheet_sends is not in schema.sql').toBeGreaterThan(-1)
        for (const check of [
            "constraint timesheet_sends_scope_known check (scope in ('week', 'period'))",
            'constraint timesheet_sends_period_on_a_sunday check (extract(dow from period_start) = 0)',
            'constraint timesheet_sends_week_in_its_period check (week_start = period_start or week_start = period_start + 7)',
            "constraint timesheet_sends_alone_is_week_1 check (scope = 'period' or week_start = period_start)",
            "constraint timesheet_sends_people_a_list check (jsonb_typeof(people) = 'array')",
        ]) expect(table).toContain(check)
        // Held mail is kept marked, and never what a later email is compared with.
        expect(table).toContain('held boolean default false not null')
        expect(tableIn(migration)).toBe(table)
    })

    it('is read by managers and above at their own restaurant, and written by nobody through the API', () => {
        const policies = schema.match(/create policy \w+ on public\.timesheet_sends[^;]*;/g) || []
        expect(policies).toHaveLength(1)
        expect(policies[0]).toContain('for select to authenticated')
        expect(policies[0]).toContain("(select public.get_my_role()) = any (array['owner', 'store_manager'])")
        expect(policies[0]).toContain('restaurant_id = (select public.get_my_restaurant_id())')
        expect(schema).toContain('alter table public.timesheet_sends enable row level security;')
        expect(schema).toContain('revoke all on table public.timesheet_sends from anon, authenticated, public;')
        expect(schema).toContain('grant select on table public.timesheet_sends to authenticated;')
        expect(schema).not.toMatch(/grant (insert|update|delete|all)[^;]*public\.timesheet_sends/i)
    })

    it('says filed_at moves on every real send, and where what was sent is kept', () => {
        const words = "'When this week''s hours were last mailed out, on their own (week 1) or in the pay period. It moves on every real send. What each email said is in timesheet_sends.'"
        expect(schema).toContain(`COMMENT ON COLUMN "public"."timesheet_weeks"."filed_at" IS ${words};`)
        expect(migration).toContain(`comment on column public.timesheet_weeks.filed_at is ${words};`)
    })
})

// Migration 020, 26 December 2026: holiday hours a week, one row a person.
describe('holiday hours', () => {
    const migration = readFileSync('supabase/migrations/020_holiday_hours_by_week.sql', 'utf8')
    const block = (sql, from, to = ';') => {
        const start = sql.indexOf(from)
        expect(start, from).toBeGreaterThan(-1)
        return sql.slice(start, sql.indexOf(to, start))
    }

    it('keeps one row a person a week, from a Sunday, with what fits in a week', () => {
        const from = 'create table if not exists public.holiday_hours ('
        const table = block(schema, from, '\n);')
        expect(table).toContain('unique (employee_id, week_start)')
        expect(table).toContain('check (extract(dow from week_start) = 0)')
        expect(table).toContain('check (hours >= 0 and hours <= 168)')
        expect(table).toContain('created_by uuid default auth.uid() references public.users(id)')
        expect(block(migration, from, '\n);')).toBe(table)
    })

    it('is for managers at their own restaurant, and no policy for staff', () => {
        const policies = schema.match(/create policy \w+ on public\.holiday_hours[^;]*;/g) || []
        expect(policies).toHaveLength(1)
        expect(policies[0]).toContain("(select public.get_my_role()) = any (array['owner', 'store_manager'])")
        expect(policies[0]).toContain('restaurant_id = (select public.get_my_restaurant_id())')
        expect(migration).toContain(policies[0])
        for (const sql of [schema, migration]) {
            expect(sql).toContain('alter table public.holiday_hours enable row level security;')
            expect(sql).toContain('revoke all on table public.holiday_hours from anon, authenticated, public;')
            // The hours mail reads it with the service key.
            expect(sql).toContain('grant select, insert, update, delete on table public.holiday_hours to service_role;')
        }
    })

    // Run a second time it must not write over what has been typed since.
    it('copies the approved holidays in without writing over a week', () => {
        const copy = block(migration, 'insert into public.holiday_hours')
        expect(copy).toContain("a.kind = 'holiday' and a.status = 'approved' and a.hours is not null")
        expect(copy).toContain('on conflict (employee_id, week_start) do nothing')
    })
})

// Migration 016, 13 November 2026, and 018, 1 December 2026: the monthly
// report is a calendar month.
describe('the monthly report', () => {
    const start = schema.indexOf('CREATE TABLE IF NOT EXISTS "public"."weekly_reports" (')
    const table = schema.slice(start, schema.indexOf(');', start))
    const migration = readFileSync('supabase/migrations/018_monthly_by_calendar_month.sql', 'utf8')

    it('says how many weeks a report covers, last, where 016 puts it on live', () => {
        expect(table).toMatch(/"previous_figures" "jsonb",\s+"weeks" smallint DEFAULT 1 NOT NULL,/)
        expect(table).toContain('CONSTRAINT "weekly_reports_weeks_known" CHECK (("weeks" = ANY (ARRAY[1, 4])))')
    })

    // His, 1 December 2026: the 1st to the last day, not 28 days from 4 October.
    it('keeps a monthly report on the 1st of its month', () => {
        expect(table).toContain('CONSTRAINT "weekly_reports_month_on_its_first" CHECK ((("weeks" = 1) OR (EXTRACT(day FROM "week_start") = (1)::numeric)))')
        expect(table).not.toContain('weekly_reports_four_weeks_on_the_count')
        expect(migration).toContain('check (weeks = 1 or extract(day from week_start) = 1);')
        expect(migration).toContain('drop constraint if exists weekly_reports_four_weeks_on_the_count;')
    })

    // A week and a month can share a date: 1 November 2026 is both.
    it('keeps one report a week and one a month, even on the same date', () => {
        expect(schema).toContain('ADD CONSTRAINT "weekly_reports_restaurant_id_week_start_weeks_key" UNIQUE ("restaurant_id", "week_start", "weeks");')
        expect(schema).not.toContain('"weekly_reports_restaurant_id_week_start_key"')
    })

    // A manager starts it from the Reports list, the way a week is started.
    it('is never made by the database', () => {
        expect(schema).not.toMatch(/make_four_week_reports|four_weeks_when_sent|weekly_reports_make_four_weeks/)
        expect(migration).toContain('drop trigger if exists weekly_reports_make_four_weeks on public.weekly_reports;')
        expect(migration).toContain('drop function if exists public.four_weeks_when_sent();')
        expect(migration).toContain('drop function if exists public.make_four_week_reports(uuid, date);')
    })

    // Only the empty drafts the old trigger made, and never one sent.
    it('deletes only the four-week drafts nobody sent, and stops on one that was', () => {
        expect(migration).toContain("where weeks = 4 and created_by is null and status = 'draft' and send_count = 0;")
        expect(migration).toContain("where weeks = 4 and created_by is null and (status <> 'draft' or send_count > 0)) then")
        expect(migration).toMatch(/^begin;$/m)
        expect(migration).toMatch(/^commit;$/m)
    })

    it('tells the badge how many weeks each report covers', () => {
        const at = schema.indexOf('create or replace function public.my_badges(restaurant uuid) returns jsonb')
        const body = schema.slice(at, schema.indexOf('end $$;', at))
        expect(body).toContain("jsonb_build_object('week_start', w.week_start, 'weeks', w.weeks, 'status', w.status,")
    })
})
