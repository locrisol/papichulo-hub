import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/auth'
import { can, ADMIN_ONLY } from '@/lib/access'
import { useRestaurant } from '@/context/restaurant'
import SalesPlatformsModal from '@/components/settings/SalesPlatformsModal'
import SalesTendersModal from '@/components/settings/SalesTendersModal'
import CostTargetModal from '@/components/costs/CostTargetModal'
import OpeningHoursModal from '@/components/settings/OpeningHoursModal'
import SpecialDaysModal from '@/components/settings/SpecialDaysModal'
import PlacesNearUsModal from '@/components/settings/PlacesNearUsModal'
import BreakRulesModal from '@/components/settings/BreakRulesModal'
import RosterRulesModal from '@/components/settings/RosterRulesModal'
import { todayISO, weekStartOf, shortDate, stampDate, stampDateTime, fullDate } from '@/lib/dates'
import { REPRINT_EVERY_MONTHS } from '@/lib/allergenSheet'
import { anchorOf, periodOf, periodWords } from '@/lib/payPeriod'
import { resolveTarget, describeTargets } from '@/lib/costTargets'
import { friendlyError } from '@/lib/errors'
import { loadDayNotes, comingUp, summaryOf } from '@/lib/specialDays'
import { DEFAULT_BREAK_RULES, BANK_HOLIDAY, openingHoursComplete } from '@/lib/roster'
import { DEFAULT_RULES } from '@/lib/workRules'
import { numberField } from '@/lib/numberInput'
import { card, rowButton, labelClass, hintClass, secondaryButton, fieldClass } from '@/lib/controlStyles'
import ErrorBanner from '@/components/ui/ErrorBanner'
import PageHeader from '@/components/ui/PageHeader'
import SaveState from '@/components/ui/SaveState'
import LockedField from '@/components/ui/LockedField'

// Restaurant settings.
//
// Cost targets are set through the same modal the cost dashboard uses, so there
// is one place a target is ever changed and the two screens cannot drift apart.
//
// A target is never edited in place. Each change is a new row with a start week,
// so a change made today does not rewrite how June was judged. That is why the
// hourly rate is one of the few things saved straight onto the restaurant here:
// it is copied onto every labour entry when it is saved, so past weeks already
// keep what was really paid.

const TARGET_TYPES = [
    { key: 'food', label: 'Food cost', column: 'food_cost_target' },
    { key: 'labour', label: 'Labour cost', column: 'labour_cost_target' },
    { key: 'packaging', label: 'Packaging and cleaning', column: 'packaging_cost_target' },
    // Of what each delivery platform took, not of net sales: what a platform
    // keeps is judged against its own takings.
    { key: 'delivery', label: 'Delivery platforms', column: 'delivery_cost_target' },
]

export default function RestaurantPage() {
    const { user } = useAuth()
    const { activeRestaurant, setActiveRestaurant } = useRestaurant()

    const [formData, setFormData] = useState({
        hourly_rate: '',
        recipe_gap_percent: '',
        mail_from: '',
        google_calendar_id: '',
        pay_period_start: '',
        allergen_sheet_every_months: '',
    })

    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)
    // When the last write landed. There is no Save button on this page any
    // more, so this line is the only thing that says it happened. The same
    // three words the Timesheet and the Report use, because it is the same
    // promise.
    const [savedAt, setSavedAt] = useState(null)
    // Kept apart from the page's error above. That one is for something that
    // would not load, which belongs at the top of the page because there is
    // nothing else up there to read. This is for a save that would not go
    // through, and that belongs beside the button you pressed: at the foot of
    // a form on a phone, the top of the page is not on the screen at all.
    const [formProblem, setFormProblem] = useState('')
    const [overrides, setOverrides] = useState([])
    const [showPlatformsModal, setShowPlatformsModal] = useState(false)
    const [showTendersModal, setShowTendersModal] = useState(false)
    const [showHoursModal, setShowHoursModal] = useState(false)
    const [showSpecialModal, setShowSpecialModal] = useState(false)
    // The days set from today on, for the Special days card, with the
    // restaurant they were read for. Until a read for this restaurant lands the
    // card says Loading rather than Nothing set, or another restaurant's days.
    const [dayNotes, setDayNotes] = useState({ id: null, notes: null, failed: false })
    const [daysRefresh, setDaysRefresh] = useState(0)
    const [showPlacesModal, setShowPlacesModal] = useState(false)
    const [showBreaksModal, setShowBreaksModal] = useState(false)
    const [showRulesModal, setShowRulesModal] = useState(false)
    const [editingTarget, setEditingTarget] = useState(null)
    const [refresh, setRefresh] = useState(0)

    const week = weekStartOf(todayISO())

    useEffect(() => {
        if (!activeRestaurant) return
        // The fetch sets a loading state before it starts, which is one render
        // this rule would rather avoid. The alternative is to leave it,
        // and then a change of restaurant keeps the previous one's figures
        // on screen under the new one's heading until the answer arrives.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setFormData({
            hourly_rate: parseFloat(activeRestaurant.hourly_rate).toFixed(2) || '',
            recipe_gap_percent: activeRestaurant.recipe_gap_percent == null
                ? '5'
                : String(Number(activeRestaurant.recipe_gap_percent)),
            mail_from: activeRestaurant.mail_from || '',
            google_calendar_id: activeRestaurant.google_calendar_id || '',
            pay_period_start: activeRestaurant.pay_period_start || '',
            allergen_sheet_every_months: String(activeRestaurant.allergen_sheet_every_months ?? REPRINT_EVERY_MONTHS),
        })
    }, [activeRestaurant])

    useEffect(() => {
        if (!activeRestaurant) return

        // All of them, not just what applies today. Without the full list there
        // is no way to work out when one target really ended.
        async function load() {
            const { data, error: e1 } = await supabase
                .from('cost_target_overrides')
                .select('*')
                .eq('restaurant_id', activeRestaurant.id)

            if (e1) setError(friendlyError(e1))
            else setOverrides(data || [])
        }
        load()
    }, [activeRestaurant, refresh])

    // Read again when the Special days dialog closes, since the card is a
    // summary of what that dialog holds, and it is also how a failed read is
    // tried again ("Open them to try again"). The card is hidden behind the
    // dialog, and closing waits for any save, so the read on close always comes
    // after the write. A reply that comes back after the
    // restaurant was switched is dropped.
    const restaurantId = activeRestaurant?.id
    useEffect(() => {
        if (!restaurantId) return
        let live = true
        async function loadDays() {
            const { notes, error: e1 } = await loadDayNotes(supabase, restaurantId, todayISO())
            if (live) setDayNotes({ id: restaurantId, notes: e1 ? null : notes, failed: !!e1 })
        }
        loadDays()
        return () => { live = false }
    }, [restaurantId, daysRefresh])

    // **It saves when you leave a box, the way the Timesheet and the Report do.**
    //
    // There used to be one Save button at the foot of the page. He set the pay
    // period, went to the Timesheet to use it and it was not there: the change
    // had been typed and never sent, and nothing on the screen said so. A form
    // that can hold a change nobody asked it to hold is a form that will lose
    // one, so it does not hold them any more.
    //
    // One field at a time, and only when it really changed. The locked fields
    // are keyed on what the database holds, so a save makes them lock again,
    // and that is the confirmation: the box going back to grey is the screen
    // saying it went.
    async function save(patch, field) {
        const current = activeRestaurant?.[field]
        const next = patch[field]
        if ((current ?? null) === (next ?? null)) return

        setSaving(true)
        setFormProblem('')

        const { data, error: e1 } = await supabase
            .from('restaurants')
            .update(patch)
            .eq('id', activeRestaurant.id)
            .select()
            .single()

        setSaving(false)
        if (e1) { setFormProblem(friendlyError(e1)); return }
        setActiveRestaurant(data)
        setSavedAt(new Date())
    }

    // Enough of each setting to see at a glance whether it has been done,
    // without opening the dialog to find out.
    // Seven days, and the bank holiday hours are the eighth entry rather than
    // an eighth day. Counting the lot said "Open 8 days a week", which is the
    // kind of sentence nobody reads twice and everybody notices once.
    const hours = activeRestaurant?.opening_hours || {}
    const openDays = Object.entries(hours)
        .filter(([day, d]) => day !== BANK_HOLIDAY && d?.open && d?.close).length
    const bankHours = hours[BANK_HOLIDAY]
    const bankSummary = bankHours?.open && bankHours?.close
        ? ` Bank holidays ${bankHours.open} to ${bankHours.close}. These apply to every bank holiday automatically.`
        : ' No bank holiday hours set, so bank holidays use the usual hours.'
    const openingSummary = openDays === 0
        ? 'Not set yet. Until they are, the roster cannot mark opening or closing shifts.'
        : `Open ${openDays} ${openDays === 1 ? 'day' : 'days'} a week.${openingHoursComplete(activeRestaurant?.opening_hours) ? '' : ' Some days still need hours, or to be marked closed.'}${bankSummary}`

    const daysHere = dayNotes.id === restaurantId ? dayNotes : null
    const specialSummary = daysHere?.notes
        && summaryOf(comingUp(daysHere.notes, activeRestaurant?.opening_hours, todayISO()))

    const ladder = activeRestaurant?.break_rules?.length
        ? [...activeRestaurant.break_rules].sort((a, b) => b.hours - a.hours)
        : DEFAULT_BREAK_RULES
    // The same words the dialog uses, so the summary and the thing it
    // summarises do not describe the same rule two different ways. It read
    // "8h up gives 60 min", which is not a sentence anybody says.
    const breakSummary = ladder
        .map(r => `${r.operator === 'gt' ? 'more than' : 'at least'} ${r.hours}h gives ${r.minutes} min`)
        .join(', ')

    // How many checks are switched on, so it is obvious at a glance whether
    // anybody has been through them.
    const rules = { ...DEFAULT_RULES, ...(activeRestaurant?.roster_rules || {}) }
    const warnCount = ['dailyRest', 'weeklyRest', 'daysOff', 'maxWeek'].filter(k => rules[k]?.on).length
    const blockCount = ['visaCap', 'underAge'].filter(k => rules[k]?.on).length
    const rulesSummary = `${warnCount} of 4 rest and hours warnings on, and ${blockCount} of 2 checks that stop the week being published. It also sets availability and time off warnings, holiday notice, food safety warnings and the roster grid.`

    // What is in force this week for one target, and how long it runs.
    function targetSummary(type) {
        const timeline = describeTargets(overrides, type.key, week)
        const current = timeline.find(t => t.status === 'current')
        const upcoming = timeline.filter(t => t.status === 'upcoming')
        // Nothing, not NaN, when the restaurant was read before the column
        // existed: the Hub keeps the row it read when it opened, and the
        // delivery target arrived in a migration while it was open.
        const raw = activeRestaurant?.[type.column]
        const fallback = raw == null || raw === '' ? null : Number(raw)
        const value = resolveTarget(overrides, type.key, week, fallback)
        return { current, upcoming, value, count: timeline.length }
    }

    return (
        <>
            <PageHeader
                title="Restaurant settings"
                subtitle={[
                    `Cost targets and settings for ${activeRestaurant?.name || ''}`,
                    activeRestaurant?.updated_at && `Last updated: ${stampDateTime(activeRestaurant.updated_at)}`,
                ].filter(Boolean).join(' · ')}
            />

            {error && <ErrorBanner className="mb-4">{error}</ErrorBanner>}

            {/* Two columns once there is room for them. On the left is what
                you change most, the targets and the pay rate, finishing with
                Save settings. On the right is the setup you touch once and
                leave alone. It stacks back into one column on a phone. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div>
                    {/* Cost targets. Changed through the same modal the dashboard uses,
                        so a target is only ever set in one place. */}
                    <div className={`${card} p-6 mb-4`}>
                        <h3 className="text-sm font-semibold text-gray-900">Cost targets</h3>
                        <p className="text-xs text-muted mt-1 mb-4">
                            What each target is for the week of {shortDate(week)}. Setting a new one starts from the week you
                            choose, so past weeks keep the target that was really in force at the time.
                        </p>

                        <div className="border border-border rounded-lg divide-y divide-border">
                            {TARGET_TYPES.map(type => {
                                const s = targetSummary(type)
                                return (
                                    // The name and the figure on one line, the
                                    // sentence about it underneath.
                                    //
                                    // This was a single row with the wording on
                                    // the left carrying min-w-0 and the figure
                                    // and button pinned flex-shrink-0 on the
                                    // right. Since only the left was allowed to
                                    // give way, on a phone it gave way to about
                                    // one word, and "The restaurant default.
                                    // Nothing has been set for a particular
                                    // week" came out reading straight down the
                                    // page. Same fault as the actions list on
                                    // the weekly report, same fix.
                                    <div key={type.key} className="px-4 py-3">
                                        <div className="flex items-center justify-between gap-3">
                                            <p className="text-sm font-medium text-gray-900">{type.label}</p>
                                            <div className="flex items-center gap-3 flex-shrink-0">
                                                <span className="font-serif text-xl font-bold text-gray-900">
                                                    {s.value != null ? `${s.value}%` : '—'}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingTarget(type.key)}
                                                    className={rowButton('edit')}
                                                >
                                                    Change
                                                </button>
                                            </div>
                                        </div>
                                        <p className="text-xs text-muted mt-1">
                                            {s.current ? (
                                                s.current.until
                                                    ? `Running since the week of ${shortDate(s.current.from)}, until the week of ${shortDate(s.current.until)}`
                                                    : `Running since the week of ${shortDate(s.current.from)}`
                                            ) : (
                                                'The restaurant default. Nothing has been set for a particular week'
                                            )}
                                        </p>
                                        {s.upcoming.length > 0 && (
                                            <p className="text-xs text-muted mt-0.5">
                                                {s.upcoming.length === 1
                                                    ? `Changes to ${s.upcoming[s.upcoming.length - 1].value}% from the week of ${shortDate(s.upcoming[s.upcoming.length - 1].from)}`
                                                    : `${s.upcoming.length} more changes already set for later weeks`}
                                            </p>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </div>

                    {/* How far recipes can drift from what we pay before the
                        weekly report lists them, and since 19 October how far a
                        dish's total cost may rise at a price paid off the
                        Recommended list before the report names it. Beside the targets because it
                        is the same kind of line: a figure somebody chose that
                        decides what gets called out. Saved straight onto the
                        restaurant and read by the next report written, which is
                        right for it: a report that has gone out froze the one
                        it was checked against. */}
                    <div className={`${card} p-6 mb-4`}>
                        <h3 className="text-sm font-semibold text-gray-900 mb-4">Prices on the weekly report</h3>
                        <label className={labelClass} htmlFor="recipe-gap">
                            List a product when the price recipes use is this far from what we last paid (%)
                        </label>
                        <div className="sm:w-32">
                            <input
                                id="recipe-gap"
                                {...numberField({
                                    value: formData.recipe_gap_percent,
                                    onChange: v => setFormData({ ...formData, recipe_gap_percent: v }),
                                })}
                                onBlur={() => {
                                    const gap = parseFloat(formData.recipe_gap_percent)
                                    if (isNaN(gap) || gap < 0 || gap > 100) return
                                    // The database hands a numeric back as text, so
                                    // "5.00" and 5 are the same answer.
                                    if (Number(activeRestaurant?.recipe_gap_percent) === gap) return
                                    save({ recipe_gap_percent: gap }, 'recipe_gap_percent')
                                }}
                                className={fieldClass}
                            />
                        </div>
                        <p className={hintClass}>
                            Higher or lower. The product stays on every weekly report until the gap is back
                            within this. The same figure says when something bought off the Recommended list
                            puts a dish&apos;s whole cost up by too much.
                        </p>
                    </div>

                    {/* Everything saved straight onto the restaurant row, each box
                        as it is left. */}
                    <div>
                        <div className={`${card} p-6 mb-4`}>
                            <h3 className="text-sm font-semibold text-gray-900 mb-4">Pay</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelClass} htmlFor="hourly-rate">
                                        Hourly rate (€)
                                    </label>
                                    <input
                                        id="hourly-rate"
                                        {...numberField({
                                            value: formData.hourly_rate,
                                            onChange: v => setFormData({ ...formData, hourly_rate: v }),
                                        })}
                                        onBlur={() => {
                                            // A half typed rate is not a rate. Leaving the box
                                            // empty means somebody is still thinking, so nothing
                                            // is written until there is a figure.
                                            const rate = parseFloat(formData.hourly_rate)
                                            if (isNaN(rate)) return
                                            save({ hourly_rate: rate }, 'hourly_rate')
                                        }}
                                        className={fieldClass}
                                    />
                                    {/* Safe to change without a date, because the rate is
                                        copied onto each labour entry when it is saved. */}
                                    <p className={hintClass}>
                                        The average rate used to work out labour cost. Changing it does not alter weeks already
                                        entered, since each one keeps the rate it was saved with.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className={`${card} p-6 mb-4`}>
                            <h3 className="text-sm font-semibold text-gray-900 mb-4">Pay period</h3>
                            <label className={labelClass} htmlFor="pay-period-start">
                                A day the pay period started on
                            </label>
            {/* One date, and it never has to be touched again. The pay run is
                always a fortnight, so every other period is worked out from
                this by counting in fourteens, forwards or backwards. Pick any
                period start anybody can name, however long ago.

                **Locked once it is set**, and this is the one with the most to
                lose of the three on this page. Changing it does not move one
                figure, it moves every period boundary there has ever been, so
                a stray keystroke silently puts every set of hours in a
                different fortnight. Keyed on what the database holds, so
                saving it locks it again, and the box going back to grey is how
                the screen says it went. */}
                            <LockedField
                                key={activeRestaurant?.pay_period_start || 'none'}
                                label="Pay period start"
                                value={activeRestaurant?.pay_period_start}
                                display={activeRestaurant?.pay_period_start
                                    ? fullDate(anchorOf(activeRestaurant.pay_period_start))
                                    : ''}
                            >
                                <div className="sm:w-48">
                                    <input
                                        id="pay-period-start"
                                        type="date"
                                        className={fieldClass}
                                        value={formData.pay_period_start}
                                        onChange={e => setFormData({ ...formData, pay_period_start: e.target.value })}
                                        onBlur={() => save(
                                            { pay_period_start: anchorOf(formData.pay_period_start) || null },
                                            'pay_period_start',
                                        )}
                                    />
                                </div>
                            </LockedField>
                            <p className={hintClass}>
                                {formData.pay_period_start ? (
                                    <>
                                        Saved as {fullDate(anchorOf(formData.pay_period_start))}, the Sunday of
                                        that week. The period covering today is{' '}
                                        <strong className="font-semibold text-gray-900">
                                            {periodWords(periodOf(todayISO(), formData.pay_period_start)?.start)}
                                        </strong>.
                                    </>
                                ) : (
                                    <>
                                        The Timesheet sends its hours a pay period at a time, so it cannot send
                                        anything until this is set. Any period start will do, however long ago.
                                    </>
                                )}
                            </p>
                        </div>

                        <div className={`${card} p-6 mb-4`}>
                            <h3 className="text-sm font-semibold text-gray-900 mb-4">Email</h3>
                            <label className={labelClass} htmlFor="mail-from">
                                Sent from
                            </label>
                            {/* **What decides the lock is the row, not the box.**
                                formData is filled in by an effect, so on the
                                first render it is still empty and a lock reading
                                it snapshots "nothing to protect" and never
                                closes again. The key is what makes it lock again
                                once a new value has really been saved.

                                Locked once it is set, like an overhead line on the
                                report. An address that is already working is not
                                something to leave a cursor sitting in: changing it
                                needs a matching alias or relay rule in Google, and a
                                stray keystroke here would send the next report from
                                an address that Google quietly rewrites, which looks
                                like nothing at all going wrong. */}
                            {/* Keyed on what the database holds rather than on what
                                is in the box, so the field locks itself again once a
                                new address has really been saved, and a box you are
                                still typing into is left alone. */}
                            <LockedField
                                key={activeRestaurant?.mail_from || 'none'}
                                label="Sending address" value={activeRestaurant?.mail_from}
                            >
                                <input
                                    id="mail-from"
                                    type="email"
                                    inputMode="email"
                                    autoComplete="off"
                                    value={formData.mail_from}
                                    onChange={e => setFormData({ ...formData, mail_from: e.target.value })}
                                    onBlur={() => save({ mail_from: formData.mail_from.trim() || null }, 'mail_from')}
                                    placeholder="name@papichulo.ie"
                                    className={fieldClass}
                                />
                            </LockedField>
                            {/* The address only. The name in front of it is this
                                restaurant own name, so renaming it renames the sender
                                and there is no second place to keep in step. */}
                            <p className={hintClass}>
                                The address Papi Chulo Hub emails come from for this restaurant.
                                Leave it empty and they come from the account the Hub sends with.
                                Replies never come back here: they go to whoever sent it, with
                                everyone else copied.
                            </p>
                        </div>

                        <div className={`${card} p-6 mb-4`}>
                            <h3 className="text-sm font-semibold text-gray-900 mb-4">Calendar</h3>
                            <label className={labelClass} htmlFor="google-calendar-id">
                                Google calendar
                            </label>
                            {/* Locked once it is set, the same as the sending
                                address above it. Two fields doing the same job
                                side by side should not behave differently, and
                                this one is pasted once and then never touched.
                                The failure it guards against is the quiet one:
                                a stray keystroke that still leaves a valid id
                                sends everything to the wrong calendar, and the
                                events already on the right one are only tidied
                                up as each entry happens to be saved again. */}
                            <LockedField
                                key={activeRestaurant?.google_calendar_id || 'none'}
                                label="Google calendar" value={activeRestaurant?.google_calendar_id}
                            >
                                <input
                                    id="google-calendar-id"
                                    type="text"
                                    autoComplete="off"
                                    value={formData.google_calendar_id}
                                    onChange={e => setFormData({ ...formData, google_calendar_id: e.target.value })}
                                    onBlur={() => save(
                                        { google_calendar_id: formData.google_calendar_id.trim() || null },
                                        'google_calendar_id',
                                    )}
                                    placeholder="something@group.calendar.google.com"
                                    className={fieldClass}
                                />
                            </LockedField>
                            {/* The whole of what a new restaurant needs. Somebody
                                makes it a calendar, shares it the way the other two
                                are shared, and pastes the id here. There is nothing
                                to verify and nothing an administrator has to set up
                                per restaurant, which is the thing the email could
                                never manage. */}
                            <p className={hintClass}>
                                Where catering, meetings and promotions for this restaurant are
                                written. Find its calendar ID in Google calendar under Settings,
                                Integrate calendar. Leave it empty to keep them in the Hub only.
                            </p>
                        </div>

                        {/* How long a printed allergen sheet stays up when
                            nothing on it changes. His ask of 29 September: the
                            Public Allergens page and the weekly report say when
                            a new one is due, every so many months, and straight
                            away when anything on it has changed. Printing it
                            there is what stamps the date shown here. */}
                        <div className={`${card} p-6 mb-4`}>
                            <h3 className="text-sm font-semibold text-gray-900 mb-4">Allergen sheet</h3>
                            <label className={labelClass} htmlFor="allergen-sheet-months">
                                Print a new allergen sheet every (months)
                            </label>
                            {/* Sized by the wrapper, because fieldClass is
                                full width and a second width on the box itself
                                would be decided by stylesheet order. */}
                            <div className="sm:w-32">
                                <input
                                    id="allergen-sheet-months"
                                    {...numberField({
                                        value: formData.allergen_sheet_every_months,
                                        onChange: v => setFormData({ ...formData, allergen_sheet_every_months: v }),
                                        whole: true,
                                    })}
                                    onBlur={() => {
                                        // 1 to 24, the same as the database
                                        // allows. Anything else is somebody
                                        // still typing, so nothing is written.
                                        const months = parseInt(formData.allergen_sheet_every_months, 10)
                                        if (isNaN(months) || months < 1 || months > 24) return
                                        save({ allergen_sheet_every_months: months }, 'allergen_sheet_every_months')
                                    }}
                                    className={fieldClass}
                                />
                            </div>
                            <p className={hintClass}>
                                {activeRestaurant?.allergen_sheet_printed_at
                                    ? `Last printed ${stampDate(activeRestaurant.allergen_sheet_printed_at)}. `
                                    : 'Not printed from the Hub yet. '}
                                From 1 to 24. Any change to the sheet makes a new one due straight away.
                            </p>
                        </div>

                        {/* Above the button row rather than inside it. As a sibling of the
                            button it sat beside it on one line, which squeezes both on a
                            phone and is not where the eye goes after a press. */}
                        {formProblem && (
                          <ErrorBanner className="mb-3">{formProblem}</ErrorBanner>
                        )}

                        {/* The same three words the Timesheet and the Report
                            use, because it is the same promise: there is no
                            Save button, it writes when you leave a box, and
                            this line is what says so. **Not saved** is the
                            state that matters, so it is the loud one. */}
                        <SaveState
                            problem={!!formProblem}
                            saving={saving}
                            savedAt={savedAt}
                            idle="Saves as you leave each box"
                        />
                    </div>
                </div>

                <div>
                    {/* Which places this restaurant is near, and how near.
                        This replaced a single switch called Forecasting, which
                        turned on a screen that predicted takings from one
                        venue. Nothing predicts anything now: it says what is
                        on and when, and the manager decides what that is
                        worth. */}
                    <div className={`${card} p-6 mb-4`}>
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                            <div>
                                <h3 className="text-sm font-semibold text-gray-900">Places near us</h3>
                                <p className="text-xs text-muted mt-1">
                                    Events near this restaurant, shown on the roster and the calendar.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowPlacesModal(true)}
                                className={secondaryButton}
                            >
                                Manage places
                            </button>
                        </div>
                    </div>

                    {/* Sales platforms management */}
                    <div className={`${card} p-6 mb-4`}>
                        {/* Same shape as Opening hours below, which already had
                            the gap and the wrap. Without them the sentence was
                            squeezed against a button that refuses to wrap, and
                            on a phone it came out a word per line. */}
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                            <div>
                                <h3 className="text-sm font-semibold text-gray-900">Sales platforms</h3>
                                <p className="text-xs text-muted mt-1">
                                    The online and corporate platforms used for sales entry.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowPlatformsModal(true)}
                                className={secondaryButton}
                            >
                                Manage platforms
                            </button>
                        </div>
                    </div>

                    {/* Opening hours and break rules.

                        Both are here rather than on the roster because they are
                        properties of a restaurant, not of a week. Both are also
                        the two things the roster cannot work out for itself:
                        what counts as an opening or closing shift, and what
                        break somebody has earned. */}
                    <div className={`${card} p-6 mb-4`}>
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                            <div>
                                <h3 className="text-sm font-semibold text-gray-900">Opening hours</h3>
                                <p className="text-xs text-muted mt-1">
                                    {openingSummary}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowHoursModal(true)}
                                className={secondaryButton}
                            >
                                Set hours
                            </button>
                        </div>
                    </div>

                    {/* One-off days, under the usual week they depart from. The
                        same rows the roster's day Options writes. */}
                    <div className={`${card} p-6 mb-4`}>
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                            <div>
                                <h3 className="text-sm font-semibold text-gray-900">Special days</h3>
                                <p className="text-xs text-muted mt-1">
                                    {daysHere?.failed
                                        ? 'The special days could not be read. Open them to try again.'
                                        : specialSummary
                                            ? [specialSummary.set, specialSummary.unset].filter(Boolean).join(' ')
                                            : 'Loading...'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowSpecialModal(true)}
                                className={secondaryButton}
                            >
                                Set special days
                            </button>
                        </div>
                    </div>

                    <div className={`${card} p-6 mb-4`}>
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                            <div>
                                <h3 className="text-sm font-semibold text-gray-900">Break rules</h3>
                                <p className="text-xs text-muted mt-1">
                                    {breakSummary}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowBreaksModal(true)}
                                className={secondaryButton}
                            >
                                Set breaks
                            </button>
                        </div>
                    </div>

                    <div className={`${card} p-6 mb-4`}>
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                            <div>
                                <h3 className="text-sm font-semibold text-gray-900">Roster rules</h3>
                                <p className="text-xs text-muted mt-1">
                                    {rulesSummary}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowRulesModal(true)}
                                className={secondaryButton}
                            >
                                Set rules
                            </button>
                        </div>
                    </div>

                    {/* The till receipt rows.

                        Super Admin only, and the database says so too rather
                        than this just being a hidden button. Changing these
                        changes the shape of every day entered afterwards. */}
                    {can(user, ADMIN_ONLY) && (
                        <div className={`${card} p-6`}>
                            <div className="flex items-center justify-between gap-4 flex-wrap">
                                <div>
                                    <h3 className="text-sm font-semibold text-gray-900">Till receipt lines</h3>
                                    <p className="text-xs text-muted mt-1">
                                        The lines on the sales screens, in the order the till prints them. Add one when
                                        the till starts taking money a new way, retire one when it stops.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowTendersModal(true)}
                                    className={secondaryButton}
                                >
                                    Manage lines
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {editingTarget && (
                <CostTargetModal
                    targetType={editingTarget}
                    restaurantId={activeRestaurant.id}
                    weekStart={week}
                    currentValue={targetSummary(TARGET_TYPES.find(t => t.key === editingTarget)).value}
                    onClose={() => setEditingTarget(null)}
                    onSaved={() => setRefresh(n => n + 1)}
                />
            )}

            {showPlatformsModal && (
                <SalesPlatformsModal
                    onClose={() => setShowPlatformsModal(false)}
                />
            )}

            {showTendersModal && (
                <SalesTendersModal
                    onClose={() => setShowTendersModal(false)}
                />
            )}

            {showPlacesModal && (
                <PlacesNearUsModal
                    onClose={() => setShowPlacesModal(false)}
                    onChange={() => setRefresh(n => n + 1)}
                />
            )}

            {showHoursModal && <OpeningHoursModal onClose={() => setShowHoursModal(false)} />}
            {showSpecialModal && (
                <SpecialDaysModal
                    onClose={() => { setShowSpecialModal(false); setDaysRefresh(n => n + 1) }}
                />
            )}
            {showBreaksModal && <BreakRulesModal onClose={() => setShowBreaksModal(false)} />}
            {showRulesModal && <RosterRulesModal onClose={() => setShowRulesModal(false)} />}
        </>
    )
}