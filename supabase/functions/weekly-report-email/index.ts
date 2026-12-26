// The weekly report email.
//
// The app posts which report. It does not post who to send it to, and it does
// not post the figures for a report that has been published: both are read in
// here, off the database, so nothing that reaches this function can decide who
// gets mail under our name or what a published report claims the week was.
//
// The one thing it does take from the browser is the figures and chart links
// for a **test** send, and only for a test, because a draft has no frozen
// figures to read. A send that is not a test, of a report that is not
// published, is refused. A test never goes to the owners.
//
// Deploy it the ordinary way:
//
//   supabase functions deploy weekly-report-email
//
// There is a logged in person behind every call, so leave JWT verification on.
// It uses the same secrets the time off mail does and needs nothing of its own:
//
//   GMAIL_USER          the Workspace address that does the sending
//   GMAIL_APP_PASSWORD  an app password on that account, 2 step must be on
//   RESEND_API_KEY      used only when the two above are not set
//   MAIL_FROM           who it comes from
//   APP_URL             where the link points
//   APP_URL_ALSO        optional, the other addresses the app may say it is on
//   SMTP_HOST           optional, smtp.gmail.com unless set. Point it at
//                       smtp-relay.gmail.com to send as any address on the
//                       domain rather than only as the account that logged in
//   SMTP_PORT           optional, 465
//   MAIL_REDIRECT_TO    optional. While it is set, every mail goes to that
//                       one address instead of the people it was for, with a
//                       band across the top naming them. Clear it to go live.
//
// **Reply-To is not a secret here.** The time off mail uses MAIL_REPLY_TO, one
// address for everything. This one sets it per report, to whoever published it,
// because owners reply to these and the reply has to reach the manager who
// wrote the week up rather than a shared inbox nobody reads. That is also why
// the manager is not added as a recipient: they wrote it, they do not need it.
//
// email.js sits in this folder because only what is inside a function's own
// folder gets deployed with it, the same as ics.js and the time off words.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { reportEmail } from './email.js'
import { changesSince } from './changes.js'
import { senderFor, heldNotice, deliverable, isJustTheGoodbye, replyToFor, switchedOff, whatToSend, correctionSend } from './email.js'
import {
    timesheetEmail, personPeriod, peopleFor, addDays, hoursPdfPath, permissionList, dublinToday, DEFAULT_GRACE,
    weekAsSent, earlierSends, isPeriodStart, SEND_SHAPE, dayWords,
} from './timesheet.js'
import { base64, mimeParts, headersFor } from './mime.js'

function serviceKey() {
    for (const name of ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SB_SECRET_KEY']) {
        const value = Deno.env.get(name)
        if (value) return value
    }
    throw new Error('No service key. Set SUPABASE_SERVICE_ROLE_KEY in the function secrets.')
}

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS, 'Content-Type': 'application/json' },
    })

type Attachment = {
    filename: string,
    content: string,
    encoding: 'base64',
    contentType: string,
}
type Mail = {
    to: string[], from: string, replyTo?: string, subject: string,
    html: string, text: string, attachments?: Attachment[],
}

// One Workspace account sends for both restaurants and the restaurant's own
// name goes in front of the address. Google rewrites the ADDRESS on a mail
// whose sender is not the account that authenticated, but it leaves the display
// name alone, so this is how one mailbox and one app password can still say
// which restaurant a mail is about. It is also the only place the restaurant
// appears in the header, since the address is the same for both.
const from = (restaurantName?: string, address?: string | null) =>
    senderFor(
        Deno.env.get('MAIL_FROM') || Deno.env.get('GMAIL_USER') || 'Papi Chulo Hub <onboarding@resend.dev>',
        restaurantName,
        address,
    )

// Through the restaurant's own Workspace account. The domain is already set up
// for Google, so this needs nothing added to DNS and no third party holding a
// key that can send as us.

// 465 by default, which is TLS from the first byte. See the connection below.
const smtpPort = Number(Deno.env.get('SMTP_PORT') || 465)

// denomailer's writer can fail on a socket the far end already dropped, after
// the handler has finished with it. That arrives as an event loop
// UncaughtException rather than a rejected promise anybody awaited, so no try
// around a call can catch it: the isolate dies and the app is told only
// "Failed to send a request to the Edge Function", which reads like the app is
// broken when the mail has already gone.
//
// Caught here, named, and allowed to pass. This hides nothing that a caller
// could have acted on: by the time it fires, the send has either happened or
// thrown somewhere that was caught properly.
globalThis.addEventListener('unhandledrejection', (event) => {
    console.warn('an unawaited failure after sending, ignored:', event.reason)
    event.preventDefault()
})


async function byGmail(mail: Mail, user: string, password: string) {
    const { SMTPClient } = await import('https://deno.land/x/denomailer@1.6.0/mod.ts')

    async function attempt() {
        const client = new SMTPClient({
            connection: {
                // smtp.gmail.com sends only as the account that logged in.
                // smtp-relay.gmail.com will send as any address on the domain,
                // which is what lets a new restaurant have a sender of its own
                // without anybody creating an alias for it in the admin console.
                //
                // A secret rather than a constant so that switch is a setting
                // change and not a deploy.
                //
                // The port decides how the connection is encrypted, because
                // getting those two out of step is a hang rather than an error.
                // 465 is TLS from the first byte. Anything else, 587 in
                // practice, starts in the clear and upgrades with STARTTLS,
                // which is what tls:false means here.
                // **Do not point this at smtp-relay.gmail.com.**
                //
                // The relay decides who may connect by IP address, allow-listed
                // in Workspace admin, and edge functions run on shared rotating
                // IPs, so there is nothing to allow-list. It refuses at EHLO,
                // before authentication, with:
                //
                //     421-4.7.0 Try again later, closing connection. (EHLO)
                //
                // It was set to the relay on 6 September 2026 to let each
                // restaurant send from its own address. The time off mail last
                // arrived the day before and did not work again until it was
                // put back, and every dropped connection in between was this.
                // 421 is a temporary refusal, so the weekly report getting
                // through some of the time was luck, not a difference.
                //
                // smtp.gmail.com only sends as the account that authenticates,
                // so per restaurant senders need a provider that authenticates
                // rather than allow-lists, not this setting.
                hostname: Deno.env.get('SMTP_HOST') || 'smtp.gmail.com',
                port: smtpPort,
                tls: smtpPort === 465,
                auth: { username: user, password },
            },
            // The subject, the sender's name and the To line, put right
            // after denomailer has worked them out and before any of it is
            // written, because it gets all three wrong once there is an
            // accent or more than one recipient. See headersFor in mime.js.
            client: { preprocessors: [headersFor(mail)] },
        })

        // Left out when there is none rather than passed as undefined. A key
        // passed as undefined is what broke the time off mail on this same
        // account. See roster-email.
        const replyTo = replyToFor(mail.replyTo, Deno.env.get('MAIL_REPLY_TO'))

        try {
            await client.send({
                from: mail.from,
                to: mail.to,
                ...(replyTo ? { replyTo } : {}),
                subject: mail.subject,
                // Finished base64 parts rather than content and html, which
                // denomailer would write as quoted printable and lose a full
                // stop wherever one starts a line. See mime.js.
                mimeContent: mimeParts(mail),
                // Left out entirely when there are none. denomailer walks
                // whatever it is given, and an empty array still turns a plain
                // mail into a multipart one for no reason.
                ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
            })
        } finally {
            // Left open, the function is held until it times out. But closing a
            // connection the far end already dropped throws BadResource, and a
            // throw in here replaces whatever went wrong with a useless one: the
            // isolate dies and the app is told only "failed to send a request to
            // the edge function", which is how a plain SMTP refusal came back
            // with no reason attached.
            try {
                await client.close()
            } catch (closing) {
                console.warn('the SMTP connection was already gone', closing)
            }
        }
    }

    // One more go if the first fails, and no more than that.
    //
    // What this answers is a dropped TLS connection to Gmail, seen twice in
    // September, both times after the mail had almost certainly gone out. It
    // cannot be reproduced on demand, so there is nothing clever to do: build a
    // fresh client and try again, and let a second failure be the real one.
    //
    // Every send here is somebody pressing a button, so the worst case of a
    // double send is the same report arriving twice. That is a great deal
    // better than it not arriving while the app says it is broken.
    try {
        await attempt()
    } catch (first) {
        // Tried again rather than believed.
        //
        // A dropped connection says nothing about whether the message was
        // taken, so the only honest moves are to try once more and, if that
        // fails too, to say it did not go. Claiming it went was tried on
        // 13 September and lost a real mail while telling somebody it had sent,
        // which is the worst of the three.
        //
        // A duplicate is possible and is the lesser evil: somebody reading the
        // same request twice is a smaller problem than somebody never reading
        // it and being told they had.
        console.warn('the first attempt to send failed, trying once more:', first)
        try {
            await attempt()
        } catch (second) {
            if (isJustTheGoodbye(second)) {
                throw new Error(
                    'Gmail dropped the connection twice without finishing, so the mail did not go out.')
            }
            throw second
        }
    }
}

// The same mail as byGmail sends, the hours PDF included. Resend takes an
// attachment's content as base64, which is what the timesheet path builds.
async function byResend(mail: Mail, key: string) {
    const body: Record<string, unknown> = {
        from: mail.from,
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
    }
    const replyTo = replyToFor(mail.replyTo, Deno.env.get('MAIL_REPLY_TO'))
    if (replyTo) body.reply_to = replyTo
    if (mail.attachments?.length) {
        body.attachments = mail.attachments.map(a => ({ filename: a.filename, content: a.content }))
    }

    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`Resend said ${res.status}: ${await res.text()}`)
}

async function send(mail: Mail) {
    const user = Deno.env.get('GMAIL_USER')
    const password = Deno.env.get('GMAIL_APP_PASSWORD')
    if (user && password) return byGmail(mail, user, password)

    const key = Deno.env.get('RESEND_API_KEY')
    if (key) return byResend(mail, key)

    throw new Error('No way to send mail. Set GMAIL_USER and GMAIL_APP_PASSWORD.')
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

    const admin = createClient(
        Deno.env.get('SUPABASE_URL')!,
        serviceKey(),
        { auth: { persistSession: false } },
    )

    try {
        const {
            reportId, kind, periodStart, restaurantId, comment, attachment, scope,
            test = false, origin, figures: posted, charts: postedCharts,
        } = await req.json()
        if (!reportId && kind !== 'timesheet') return json({ error: 'Which report?' }, 400)

        // ---- who is asking ----
        //
        // The token rather than anything in the body. A logged in kitchen
        // porter with this URL should get nowhere, and "who are you" is not a
        // question to let the caller answer.
        const token = (req.headers.get('Authorization') || '').replace('Bearer ', '')
        const { data: whoami } = await admin.auth.getUser(token)
        const caller = whoami?.user
        if (!caller) return json({ error: 'Not signed in.' }, 401)

        const { data: account } = await admin
            .from('users').select('id, full_name, role, restaurant_id, is_active')
            .eq('id', caller.id).maybeSingle()

        // Before the role, because a manager who has left is still a manager
        // on their row. Without this a leaver could still have every
        // colleague's hours mailed to them. See switchedOff in email.js.
        if (account && switchedOff(account)) return json({ error: 'Your account is deactivated.' }, 403)

        if (!account || !['store_manager', 'super_admin'].includes(account.role)) {
            return json({ error: 'Only a manager can send a report.' }, 403)
        }

        // The other mail a finished week produces: the hours, for whoever runs
        // the payroll. It is here rather than in a function of its own so it
        // goes out through the send below, which is the one path in this
        // project that has been sending real mail for weeks. A second copy of
        // that would be a second thing to get wrong in the part of the Hub
        // that has been wrong most often.
        if (kind === 'timesheet') {
            return await sendTimesheet({
                admin, account, caller, send, from,
                periodStart, restaurantId, comment, test, attachment, scope,
            })
        }

        // ---- the report ----
        const { data: report, error: reportError } = await admin
            .from('weekly_reports')
            .select('id, restaurant_id, week_start, status, figures, previous_figures, charts, send_count, sent_to, published_by')
            .eq('id', reportId).maybeSingle()

        if (reportError) throw reportError
        if (!report) return json({ error: 'No such report.' }, 404)

        if (account.role !== 'super_admin' && report.restaurant_id !== account.restaurant_id) {
            return json({ error: 'That report belongs to another restaurant.' }, 403)
        }

        // mail_from came later than the table, and a function can be deployed
        // before the database has it. Asking for a column that is not there
        // does not throw, it returns an error and a null row, and an
        // unchecked null here would have quietly sent a report headed "The
        // restaurant" to every owner. So the error IS checked, and it falls
        // back to the columns that have always existed.
        let { data: restaurant, error: restaurantError } = await admin
            .from('restaurants').select('id, name, report_recipients, mail_from')
            .eq('id', report.restaurant_id).maybeSingle()

        if (restaurantError) {
            console.warn('restaurants.mail_from is missing on this database', restaurantError)
            const again = await admin
                .from('restaurants').select('id, name, report_recipients')
                .eq('id', report.restaurant_id).maybeSingle()
            restaurant = again.data
        }

        const { data: sections } = await admin
            .from('report_sections')
            .select('id, key, title, sort_order, report_items(*)')
            .eq('report_id', report.id)
            .order('sort_order')

        const shaped = (sections || []).map(s => ({
            key: s.key,
            title: s.title,
            sort_order: s.sort_order,
            items: s.report_items || [],
        }))

        // ---- the figures ----
        //
        // A published report reads what was frozen onto it. A draft has nothing
        // frozen, so a test reads what the browser was showing, which is the
        // point of a test: it is the report as it stands right now. A real send
        // of a draft is refused. See whatToSend in email.js.
        const chosen = whatToSend(report, { test, figures: posted, charts: postedCharts })
        if (chosen.refused) return json({ error: chosen.refused }, 409)
        const { figures, charts } = chosen

        if (!figures.net && figures.net !== 0) {
            return json({ error: 'This report has no figures on it yet.' }, 400)
        }

        // ---- what changed, for a correction ----
        //
        // Worked out here rather than taken from the browser, off the copy of
        // the last mail's figures the report keeps for exactly this.
        const changes = correctionSend(report, test)
            ? changesSince(report.previous_figures, figures)
            : []

        // ---- who it goes to ----
        //
        // Owners are worked out from accounts every time rather than kept in a
        // list. A list that has to be maintained is a list that is wrong by
        // March, and the worst thing this mail can do is not reach the person
        // who owns the place. Super admin is left off: that is an account for
        // running the software, not for reading the week.
        async function addressFor(userId: string) {
            const { data } = await admin.auth.admin.getUserById(userId)
            return data?.user?.email || null
        }

        const publisherName = account.full_name || null
        const publisherAddress = caller.email || null

        let to: string[] = []

        // A test goes to the list somebody chose. A publish goes there and to
        // the owners as well.
        //
        // It used to go to the publisher alone, on the grounds that there was
        // no list to get wrong. That was safe and it did not test the thing
        // worth testing, which is whether the list is right. Now it is the same
        // report to the same addresses, with the banner on top saying what it
        // is, so a rehearsal rehearses something.
        //
        // Owners stay out of a test on purpose. They are on the list by role
        // rather than by anybody's decision, and nobody put them there to sit
        // through a rehearsal. The addresses in Settings are chosen, so they
        // are fair game.
        const found: string[] = []
        if (!test) {
            const { data: owners } = await admin
                .from('users').select('id')
                .eq('restaurant_id', report.restaurant_id)
                .eq('role', 'owner')
                .eq('is_active', true)
                // A developer account has a real role on purpose, so role is
                // no way to tell it from a person. See users.is_test.
                .eq('is_test', false)

            for (const owner of owners || []) {
                const address = await addressFor(owner.id)
                if (address) found.push(address)
            }
        }


        // The manager who wrote it up goes on the list too.
        //
        // Two reasons, and the second is the one that is not obvious.
        // They need to see it arrive, because a report that was
        // published but never sent looks identical from the Hub.
        //
        // And it is what makes a reply land in the right place. Every
        // recipient is in To, and Reply-To is the manager, so a client
        // asked to reply to all puts the manager in To and demotes the
        // owners to Cc: the reply goes to the person who wrote the week
        // up, with everybody who read it copied. If the manager were not
        // a recipient they would drop out of the thread the moment an
        // owner replied to all.
        //
        // hub@ is in none of it. Reply-To does not add to From, it
        // replaces it, so the sending address is out of both Reply and
        // Reply All without being asked.
        // Anything dropped is reported back rather than only logged.
        //
        // The card on the report says who gets it, and an address quietly
        // skipped makes that card a lie: it would name somebody who never
        // receives a thing. Saying so on the way out is the only way somebody
        // finds out today rather than in a fortnight.
        const skipped: string[] = []

        const seen = new Set<string>()
        for (const address of [
            publisherAddress,
            ...found,
            ...(restaurant?.report_recipients || []),
        ]) {
            const key = String(address || '').trim().toLowerCase()
            if (!key || seen.has(key)) continue
            // An address that provably cannot receive is dropped rather
            // than attempted. One refusal can take the whole send with it,
            // and the people who should have had it would never know.
            if (!deliverable(key)) {
                console.warn('skipping an address that cannot receive mail:', key)
                seen.add(key)
                skipped.push(String(address).trim())
                continue
            }
            seen.add(key)
            to.push(String(address).trim())
        }

        // An empty list is not a failure. The report is the point and the mail
        // is how it travels; a week written up and frozen with nobody to send
        // it to is still a week written up. It says so and stops.
        if (to.length === 0) {
            // A test leaves sent_to alone. It is the record of where the real
            // thing went, and a rehearsal finding nobody must not erase it.
            if (!test) await admin.from('weekly_reports').update({ sent_to: [] }).eq('id', report.id)
            return json({ sent: 0, why: 'nobody on the list', skipped: skipped.length ? skipped : undefined })
        }

        const allowed = (Deno.env.get('APP_URL_ALSO') || '')
            .split(',').map(v => v.trim().replace(/\/$/, '')).filter(Boolean)
        const asked = String(origin || '').trim().replace(/\/$/, '')
        const appUrl = asked && allowed.includes(asked) ? asked : (Deno.env.get('APP_URL') || '')

        let mail = reportEmail({
            report, restaurant, sections: shaped, figures, charts,
            publisher: publisherName, appUrl, changes, isTest: test,
        })

        // Held while the mail is being set up. Everything above still
        // happens: the figures are frozen, the charts are drawn, the
        // recipients are worked out. Only the last step is diverted, so
        // what lands is the mail those people would have had.
        const redirect = (Deno.env.get('MAIL_REDIRECT_TO') || '').trim()
        const sentTo = redirect ? [redirect] : to
        if (redirect) mail = heldNotice(mail, to)

        await send({
            to: sentTo,
            from: from(restaurant?.name, restaurant?.mail_from),
            // Owners reply to these. Sending from the restaurant account keeps
            // every mail coming from one place; the reply still reaches the
            // person who wrote the week up.
            replyTo: publisherAddress || undefined,
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
        })

        // Who it actually went to, frozen onto the report. The standing list
        // answers who gets these from now on; this answers who got this one,
        // and stops being answerable the moment somebody edits the list.
        // What it actually went to, which while it is held is the one
        // address it was diverted to. Recording the people it was meant
        // for would be a report claiming to have reached owners who never
        // saw it.
        if (!test) {
            await admin.from('weekly_reports').update({ sent_to: sentTo }).eq('id', report.id)
        }

        return json({
            sent: sentTo.length,
            to: test || redirect ? sentTo : undefined,
            held: redirect ? to.length : undefined,
            skipped: skipped.length ? skipped : undefined,
        })
    } catch (err) {
        // Said out loud, because a key that has expired should be findable in
        // the logs. Unlike the time off mail this reason also goes back to the
        // page, since somebody who pressed publish needs to know whether it
        // went out.
        console.error('weekly-report-email', err)
        const why = err instanceof Error ? err.message : String(err)
        return json({ error: why }, 500)
    }
})

// ---------------------------------------------------------------------------
// The week's hours, for whoever runs the payroll
// ---------------------------------------------------------------------------

// Everything in the mail is read here, off the database, the same rule the
// report follows: the browser says which week and nothing else. What it may
// say is a comment to go at the top, which is somebody's own words and is
// escaped before it is drawn.
//
// The list is the restaurant's own, typed in Settings. Nobody is on it by role.
// An owner is on the report's list whether anybody likes it or not, because a
// report the owner never sees is the failure that matters; this is a working
// list for one job, and the person who does that job is the only one who
// should be on it.
async function sendTimesheet({
    admin, account, caller, send, from, periodStart, restaurantId, comment, test, attachment, scope: asked,
}: {
    admin: ReturnType<typeof createClient>,
    account: { id: string, role: string, restaurant_id: string | null, full_name?: string | null },
    caller: { email?: string | null },
    send: (mail: Mail) => Promise<unknown>,
    from: (name?: string, address?: string | null) => string,
    periodStart?: string,
    restaurantId?: string,
    comment?: string,
    test?: boolean,
    // Only whether there is a PDF. The app still posts the path it uploaded
    // to, and any value at all means yes: the path itself is never used.
    attachment?: unknown,
    // 'week' for week 1 on its own, anything else the whole pay period, so
    // an app that has never heard of a week send still gets what it got.
    scope?: unknown,
}) {
    const period = String(periodStart || '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) return json({ error: 'Which pay period?' }, 400)
    const scope = asked === 'week' ? 'week' : 'period'
    // Week 1 on its own goes with no paper: the PDF is the pay period's.
    if (scope === 'week') attachment = null

    const forRestaurant = restaurantId || account.restaurant_id
    if (!forRestaurant) return json({ error: 'Which restaurant?' }, 400)
    if (account.role !== 'super_admin' && forRestaurant !== account.restaurant_id) {
        return json({ error: 'That pay period belongs to another restaurant.' }, 403)
    }

    // Where the PDF is, if there is one, built from the two things just
    // checked. A super admin's restaurant is not compared with their own, so
    // this is also what makes sure it is an id before it goes anywhere near
    // a path.
    const pdfPath = hoursPdfPath(forRestaurant, period)
    if (!pdfPath) return json({ error: 'Which restaurant?' }, 400)

    // **A pay period is always a fortnight.** His, 23 September 2026: the
    // payroll is run from the whole of it, never from two weeks added together.
    // Since 9 November 2026 week 1 also goes on its own once it has finished,
    // for the owners' records and saying it is not for the payroll yet, and
    // the pay period still goes whole after week 2. Both are read as the
    // fortnight, so week 1 here is the same figures as week 1 there.
    const dates = Array.from({ length: 14 }, (_, i) => addDays(period, i))
    const periodEnd = dates[13]
    // The two Hub weeks it is made of. Everything else in the app still works
    // a week at a time, and these are what it is handed.
    const weeks = [period, addDays(period, 7)]
    // The weeks this email carries.
    const carried = scope === 'week' ? [period] : weeks

    // timesheet_recipients came later than the table, and a function can be
    // deployed before the database has it. Asking for a column that is not
    // there does not throw, it comes back as an error and a null row, and an
    // unchecked null would have sent a week headed "The restaurant" to nobody.
    let { data: restaurant, error: missing } = await admin
        .from('restaurants').select('id, name, mail_from, timesheet_recipients, roster_rules, pay_period_start')
        .eq('id', forRestaurant).maybeSingle()

    if (missing) {
        console.warn('restaurants.timesheet_recipients is missing on this database', missing)
        const again = await admin
            .from('restaurants').select('id, name, mail_from, roster_rules, pay_period_start')
            .eq('id', forRestaurant).maybeSingle()
        restaurant = again.data
    }

    // **The period has to be one.** A mail that says "week 1 of 2" has to be
    // right about which fortnight it is, and the browser only says a date.
    if (!restaurant?.pay_period_start) return json({ error: 'No pay period start date is set.' }, 400)
    if (!isPeriodStart(period, restaurant.pay_period_start)) {
        return json({ error: 'That date does not start a pay period.' }, 400)
    }

    const [team, entries, absences, holidays, marks, copies] = await Promise.all([
        // Where each stands on permission to work as well, for the list
        // everybody employed is on (his, 1 November 2026).
        admin.from('employees')
            .select('id, full_name, sort_order, started_on, ended_on, work_permission, work_permission_expires, permission_renewal_applied')
            .eq('restaurant_id', forRestaurant)
            .order('sort_order'),
        // person_name for somebody from another restaurant, whose rows carry
        // her name and no employee (his, 9 November 2026).
        admin.from('timesheet_entries')
            .select('employee_id, person_name, work_date, starts_at, ends_at, hours, kind, note')
            .eq('restaurant_id', forRestaurant)
            .gte('work_date', period).lte('work_date', periodEnd),
        // The two part day times as well, or somebody who worked until three
        // and went home sick reads as a whole day off sick.
        admin.from('absences')
            .select('employee_id, kind, status, starts_on, ends_on, can_work_from, can_work_to')
            .eq('restaurant_id', forRestaurant)
            .lte('starts_on', periodEnd).gte('ends_on', period),
        // What each week's holiday pays, kept a week at a time.
        admin.from('holiday_hours')
            .select('employee_id, week_start, hours')
            .eq('restaurant_id', forRestaurant)
            .in('week_start', weeks),
        // When each week last went, and what each email said (his, 9
        // November 2026), so this one can say what changed since.
        admin.from('timesheet_weeks')
            .select('week_start, filed_at')
            .eq('restaurant_id', forRestaurant)
            .in('week_start', weeks),
        admin.from('timesheet_sends')
            .select('week_start, scope, sent_at, shape, people, held')
            .eq('restaurant_id', forRestaurant)
            .in('week_start', weeks)
            .order('sent_at', { ascending: false }),
    ])

    // **Every read is checked.** A failed read left unchecked would keep an
    // empty week as what was sent, and the next email would say everybody
    // had been added since.
    const failed = team.error || entries.error || absences.error || holidays.error || marks.error
    if (failed) {
        console.warn('the hours could not be read', failed)
        return json({ error: 'The hours could not be read, so nothing was sent.' }, 500)
    }
    // The copies are the one read allowed to fail, for a pay period: before
    // migration 015 there is no table, and the pay period went whole without
    // one for weeks. Week 1 on its own does not go without, because a week 1
    // nobody can compare with later is the whole point lost.
    const keeps = !copies.error
    if (!keeps) console.warn('timesheet_sends could not be read', copies.error)
    if (scope === 'week' && !keeps) {
        return json({ error: 'The Hub could not keep a copy of week 1, so it was not sent.' }, 500)
    }

    const worked = entries.data || []
    const away = absences.data || []
    const holidayRows = holidays.data || []
    const filed = Object.fromEntries((marks.data || []).map(m => [m.week_start, m.filed_at]))

    // On the day it goes, in Ireland.
    const today = dublinToday()

    // **Week 1 on its own, only when it can be.** Once the pay period has
    // gone, or finished, it goes whole; and not before week 1's Saturday,
    // or every shift after the send would come back in red as added. A test
    // goes any time, because it never counts as sent.
    if (scope === 'week') {
        if (filed[weeks[1]]) {
            return json({ error: 'This pay period has already gone, so week 1 cannot go on its own. Send the pay period again.' }, 400)
        }
        if (today > periodEnd) return json({ error: 'This pay period has finished, so it goes whole.' }, 400)
        if (!test && today <= addDays(period, 6)) {
            return json({ error: `Week 1 has not finished yet. It can go once it ends on ${dayWords(addDays(period, 6))}.` }, 400)
        }
    }

    // Somebody who left before the period, or had not started, is not on it,
    // and somebody from another restaurant with a shift in it is, after the
    // team. The same rule the screen and the PDF use, so the mail and the
    // paper attached to it hold the same people.
    const people = peopleFor(team.data || [], worked, period, periodEnd)

    // Each week as it is now, the way a copy of it is kept, and what changed
    // since the last real email that carried it.
    const asNow = carried.map(weekStart => weekAsSent({
        team: team.data || [], entries: worked, absences: away, holidayRows, periodStart: period, weekStart,
    }))
    const earlier = keeps
        ? earlierSends({ weeks: carried.map((weekStart, i) => ({ weekStart, now: asNow[i] })), sends: copies.data || [], filed })
        : []

    const skipped: string[] = []
    const to: string[] = []
    const seen = new Set<string>()

    // The manager who sent it is on the list, the same as on the report and
    // for the same two reasons: they need to see it arrive, because a week
    // sent and a week not sent look identical from the Hub, and it is what
    // keeps a reply in the right place.
    for (const address of [caller.email, ...(restaurant?.timesheet_recipients || [])]) {
        const key = String(address || '').trim().toLowerCase()
        if (!key || seen.has(key)) continue
        if (!deliverable(key)) {
            console.warn('skipping an address that cannot receive mail:', key)
            seen.add(key)
            skipped.push(String(address).trim())
            continue
        }
        seen.add(key)
        to.push(String(address).trim())
    }

    if (to.length === 0) {
        return json({ sent: 0, why: 'nobody on the list', skipped: skipped.length ? skipped : undefined })
    }

    // A restaurant's own grace setting if it has one, the same as the roster
    // reads it. Week 1 on its own is the week as it is kept, the pay period
    // the whole fortnight.
    let mail = timesheetEmail({
        restaurantName: restaurant?.name,
        periodStart: period,
        people: scope === 'week' ? asNow[0] : personPeriod({ people, entries: worked, absences: away, holidayRows, dates }),
        comment: String(comment || '').trim(),
        test: Boolean(test),
        permissions: permissionList(team.data || [], today, restaurant?.roster_rules?.permissionGrace || DEFAULT_GRACE),
        today,
        // Each person's days are only in the PDF now, and the mail says so
        // when there is one.
        paper: Boolean(attachment),
        scope,
        earlier,
    })

    // **The paper the browser drew, fetched with the service role.**
    //
    // The bucket is private and nothing ever fetches this by url: the bytes go
    // inside the mail. This read goes round the bucket's own policy, so the
    // path is the one built above from the restaurant and the period, never
    // the one in the request. That used to be checked only for starting with
    // the restaurant's id, and '<id>/../' passes that check and then walks out
    // of the folder once it is part of a url.
    const attachments: Attachment[] = []
    if (attachment) {
        const { data: file, error: missing } = await admin.storage
            .from('timesheet-hours').download(pdfPath)

        // He asked for the hours and the paper together, so a mail without it
        // is not the thing he asked to send.
        if (missing || !file) {
            console.warn('the hours PDF could not be read', missing)
            return json({ error: 'The PDF for this period could not be read, so nothing was sent.' }, 500)
        }

        attachments.push({
            filename: `hours-${period}.pdf`,
            content: base64(new Uint8Array(await file.arrayBuffer())),
            encoding: 'base64',
            contentType: 'application/pdf',
        })
    }

    const redirect = (Deno.env.get('MAIL_REDIRECT_TO') || '').trim()
    const sentTo = redirect ? [redirect] : to
    if (redirect) mail = heldNotice(mail, to)

    await send({
        to: sentTo,
        from: from(restaurant?.name, restaurant?.mail_from),
        replyTo: caller.email || undefined,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        attachments: attachments.length ? attachments : undefined,
    })

    // **A copy of what it said, then the weeks marked as sent**, and a test
    // does neither: a rehearsal that said a week had gone would be worse than
    // no mark at all.
    //
    // The copy is a row a week the email carried, with the week as it went,
    // so the next email can say what changed since (his, 9 November 2026).
    // Held mail is kept marked as held and is never what a later email is
    // compared with: nobody on the list got it.
    //
    // The mark moves on a second send, because a week can be corrected and
    // sent again and what matters is when the figures she has were sent. Week
    // 1 on its own marks week 1 alone; the pay period marks both, and week 2
    // marked is what says the pay period has gone. Both are written with the
    // same time, which is how a copy and its mark are known to go together.
    let kept = false
    if (!test) {
        const at = new Date().toISOString()
        if (keeps) {
            const { error: notKept } = await admin.from('timesheet_sends').insert(carried.map((week_start, i) => ({
                restaurant_id: forRestaurant,
                period_start: period,
                week_start,
                scope,
                sent_at: at,
                sent_by: account.id,
                sent_to: sentTo,
                comment: String(comment || '').trim() || null,
                shape: SEND_SHAPE,
                people: asNow[i],
                held: Boolean(redirect),
            })))
            if (notKept) console.warn('the copy of the hours sent could not be kept', notKept)
            kept = !notKept
        }
        const { error: notFiled } = await admin.from('timesheet_weeks').upsert(
            carried.map(week_start => ({
                restaurant_id: forRestaurant,
                week_start,
                filed_at: at,
                filed_by: account.id,
            })),
            { onConflict: 'restaurant_id,week_start' },
        )
        if (notFiled) console.warn('the weeks could not be marked as sent', notFiled)
    }

    return json({
        sent: sentTo.length,
        to: test || redirect ? sentTo : undefined,
        held: redirect ? to.length : undefined,
        skipped: skipped.length ? skipped : undefined,
        scope,
        kept: test ? undefined : kept,
    })
}
