import { useState, useEffect, useRef, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/auth'
import { useConfirm } from '@/context/confirm'
import { useRestaurant } from '@/context/restaurant'
import { useRecountBadges } from '@/context/badges'
import { friendlyError } from '@/lib/errors'
import { can, RESTAURANT_CONFIG } from '@/lib/access'
import { weekStartOf, weekDates, addDays, shortDate, fullDate, toISODate, lastWeekStart, weekFromLink } from '@/lib/dates'
import { periodOf } from '@/lib/payPeriod'
import { fmtMoney } from '@/lib/format'
import { settleTime, noLength } from '@/lib/clock'
import {
    personWeek, weekTotals, unanswered, cameFromTill, labourPercent, STATE_KEYS,
    withGuests, whose, statesFor, guestName, guestNameProblem, weekAsSent, earlierSends, changeNames,
} from '@/lib/timesheet'
import { resolveTarget } from '@/lib/costTargets'
import {
    kindLabel as absenceLabel, takesHours, holidayHoursFor, weeksOfHoliday, weeksLeftWithoutHoliday,
    removedHoursWords,
} from '@/lib/absences'
import { saveHolidayHours } from '@/lib/holidayHours'
import {
    card, cardEdge, pageTitle, segmentTrack, segmentButton, dateField, secondaryButton,
    primaryButton, rowButton,
} from '@/lib/controlStyles'
import JumpButton from '@/components/ui/JumpButton'
import DateStepper from '@/components/ui/DateStepper'
import ErrorBanner from '@/components/ui/ErrorBanner'
import Notice from '@/components/ui/Notice'
import SaveState from '@/components/ui/SaveState'
import TimesheetWeek from '@/components/timesheet/TimesheetWeek'
import TimesheetPhone from '@/components/timesheet/TimesheetPhone'
import TimesheetDay from '@/components/timesheet/TimesheetDay'
import TimesheetDays from '@/components/timesheet/TimesheetDays'
import DayStrip from '@/components/timesheet/DayStrip'
import TouchBar from '@/components/timesheet/TouchBar'
import DayEditModal from '@/components/timesheet/DayEditModal'
import ImportDialog from '@/components/timesheet/ImportDialog'
import SendDialog from '@/components/timesheet/SendDialog'
import GuestDialog from '@/components/timesheet/GuestDialog'

// What people actually worked.
//
// This replaces the Labour page, which held one total a day at one rate for
// everybody and could not say who. The table it wrote to is still there and
// still read, frozen, for the eight months before this existed: see the
// labour_by_day view. Nothing writes to it any more.
//
// Two views of the same week, the way the roster has Day and Week. The wide
// grid is his spreadsheet and it is what a computer and a big tablet get. The
// phone gets hours with a day opening to be typed, because fourteen clock times
// will not go across four hundred pixels.
//
// The second view is the reading, where a shift that ran long is a bar
// sticking out rather than a subtraction. On a computer it is the Day view, a
// day at a time with the whole team on it. On a phone it is All days, every
// day of the week at once with only the people who were in, because picking
// a day and reading it a screen at a time was the slow way round on a phone
// (his call of 20 October 2026). Both are drawn and the width decides which
// shows, the same as the week, so a rotation does not reload anything.

const VIEWS = [
    { id: 'week', label: 'Week' },
    { id: 'day', label: 'Day', phoneLabel: 'All days' },
]

// A start and a finish at the same time read as 24 hours, so it is never
// saved. See noLength.
const SAME_TIME = 'A shift cannot start and finish at the same time.'

// Nobody added by hand, one array so the rows are not worked out again for it.
const NONE = []

// A list of people, read out the way somebody would say it.
function names(waiting) {
    const all = waiting.map(w => w.person.full_name)
    if (all.length <= 1) return all.join('')
    return `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`
}

export default function TimesheetPage() {
    const { user } = useAuth()
    const confirm = useConfirm()
    const { activeRestaurant, setActiveRestaurant } = useRestaurant()
    // Sending the hours is a store manager's, the same as sending the report.
    // The mail function refuses an owner, and the list it goes to is kept on
    // the restaurant row, which an owner cannot change. An owner still gets
    // the dialog, for the PDF.
    const sends = can(user, RESTAURANT_CONFIG)
    // The sidebar counts last week not finished and a pay period not sent,
    // so it is asked again after every save, the till's file and a send.
    const recountBadges = useRecountBadges()

    // Last week, not this one. A timesheet is filled in once the week has
    // finished and the till's report exists for it, so opening on the week that
    // is still running means stepping back every single time. The roster is the
    // other way round and opens on this week, because a roster is written
    // forwards. Same button, opposite jobs. A link can ask for another week
    // (?week=), the way the Reports list sends a manager to the one it needs.
    const [weekStart, setWeekStart] = useState(() => weekFromLink(new URLSearchParams(window.location.search).get('week')) || lastWeekStart())
    const [pickerDate, setPickerDate] = useState(weekStart)
    const [view, setView] = useState('week')
    const [openDay, setOpenDay] = useState(weekStart)
    // Which person and day the phone has open to be typed. Held as ids rather
    // than as the row, so it survives the rows being worked out again after a
    // save and does not go stale halfway through.
    const [editing, setEditing] = useState(null)
    const [importing, setImporting] = useState(false)
    const [sending, setSending] = useState(false)
    // Bumped to ask for the week again. Setting weekStart to the value it
    // already holds is a no-op, so it cannot be used to reload: the same trap
    // the Labour page carried a note about.
    const [refresh, setRefresh] = useState(0)
    useEffect(() => { if (refresh) recountBadges() }, [refresh, recountBadges])

    const [people, setPeople] = useState([])
    // The whole team, leavers and starters included, which a name for somebody
    // from another restaurant is checked against: the PDF covers a fortnight,
    // and a name somebody on it has would make her and them one line.
    const [team, setTeam] = useState([])
    // Somebody from another restaurant added by hand who has nothing saved yet.
    // She is a row of empty boxes until a time is typed, the same as anybody,
    // and goes when the week or the restaurant changes rather than on every
    // reload: a refused save reloads the week, and she must not vanish then.
    const [pending, setPending] = useState({ key: '', names: [] })
    // The dialog that adds somebody from another restaurant, or changes the
    // name of one: null, { adding: true } or { person }.
    const [naming, setNaming] = useState(null)
    const [entries, setEntries] = useState([])
    // A cell nobody has saved anything into yet.
    //
    // The boxes are controlled, so their value comes from an entry. A cell with
    // no entry had nothing to hold what was being typed, React put the empty
    // value straight back on every keystroke, and **nothing could be typed into
    // an empty cell at all**. One pending row per person per day, which is as
    // many as anybody can be typing into at once, and it becomes a real entry
    // the moment there is a start time to save.
    const [drafts, setDrafts] = useState({})
    // What is being typed into a row that already exists, kept beside those
    // rows rather than written into them.
    //
    // **`entries` is what the database has and nothing else.** It used to hold
    // whatever was in the boxes, which made the check that skips a box nobody
    // changed compare the new figure against itself: type a time out in full,
    // seconds and all, and what the mask shows is exactly what the value
    // settles to, so the two matched and the write never happened. No save, no
    // error, nothing. Six digits typed in full is how he types every time, so
    // it was most of them.
    const [typing, setTyping] = useState({})
    // The cell somebody is typing into, as person|date.
    //
    // A clock in is saved the moment its box is left, a moment before the
    // clock out is typed, so for that moment every day typed by hand is a
    // clock in with no clock out. Said above the week, that warning would push
    // the grid down and back up on every cell. So the banner leaves the cell
    // being typed into alone, and says it once somebody has moved on without
    // the clock out. The cell itself says it either way, where nothing moves.
    const [workingOn, setWorkingOn] = useState(null)
    const [absences, setAbsences] = useState([])
    const [holidayRows, setHolidayRows] = useState([])
    // The last save of holiday hours, done or on its way.
    const hoursSaving = useRef(Promise.resolve())
    const [shifts, setShifts] = useState([])
    // Whether the till's report covering this week has been read in. It decides
    // one thing: a rostered shift with nothing against it is a question on a
    // week nobody has imported and an answer on a week somebody has.
    const [imported, setImported] = useState(false)
    // When this week's hours were last mailed out, so the screen can say so
    // rather than leaving somebody to wonder whether they sent it.
    const [filedAt, setFiledAt] = useState(null)
    // What each email that carried this week said (timesheet_sends), so a
    // change since can be said in red straight away. `failed` when it could
    // not be read: said quietly, and never a block.
    const [copies, setCopies] = useState({ rows: [], failed: false })
    // What the week took, and what it is meant to cost. Only for the one figure
    // the old Labour page was read for: what the day's hours came to as a share
    // of what the day sold.
    const [sales, setSales] = useState({})
    const [overrides, setOverrides] = useState([])

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    // A write that was refused, kept apart from `error` on purpose.
    //
    // A refused write reloads the week, so the figure on screen goes back to
    // what is stored. Reloading starts by clearing the error, which wiped the
    // one line saying why a moment after it appeared: the time snapped back and
    // the screen said nothing at all. This one survives the reload it causes
    // and clears when something saves.
    const [problem, setProblem] = useState('')
    const [saving, setSaving] = useState(false)
    // When the last write landed. The report page says the same thing in the
    // same words, and this screen saves the same way: there is no Save button
    // on either of them, so this line is the only thing that says it happened.
    const [savedAt, setSavedAt] = useState(null)

    const grid = useRef(null)
    // Which restaurant and week the state holds, so a context re-render does
    // not reload and wipe what is being typed. Same guard the Labour page had.
    const loadedKey = useRef(null)

    const restaurantId = activeRestaurant?.id
    const dates = weekDates(weekStart)
    const weekEnd = addDays(weekStart, 6)

    // The pay period this week falls in. Null until somebody sets the date it
    // counts from, which the send dialog says rather than leaving a dead
    // button. The grid itself never changes: the Hub works in weeks and only
    // what leaves the building is a fortnight.
    const period = useMemo(
        () => periodOf(weekStart, activeRestaurant?.pay_period_start),
        [weekStart, activeRestaurant?.pay_period_start],
    )
    const restaurantRate = Number(activeRestaurant?.hourly_rate ?? 0)

    useEffect(() => {
        if (!restaurantId) return
        const key = `${restaurantId}:${weekStart}:${refresh}`
        if (loadedKey.current === key) return

        async function load() {
            setLoading(true)
            setError('')

            const [team, worked, away, holidays, rostered, week, takings, targets, kept] = await Promise.all([
                supabase.from('employees')
                    .select('id, full_name, hourly_rate, sort_order, started_on, ended_on')
                    .eq('restaurant_id', restaurantId)
                    .order('sort_order'),
                supabase.from('timesheet_entries')
                    .select('*')
                    .eq('restaurant_id', restaurantId)
                    .gte('work_date', weekStart).lte('work_date', weekEnd),
                supabase.from('absences')
                    .select('*')
                    .eq('restaurant_id', restaurantId)
                    .lte('starts_on', weekEnd).gte('ends_on', weekStart),
                supabase.from('holiday_hours')
                    .select('employee_id, week_start, hours')
                    .eq('restaurant_id', restaurantId)
                    .eq('week_start', weekStart),
                supabase.from('roster_shifts')
                    .select('id, employee_id, shift_date, starts_at, ends_at')
                    .eq('restaurant_id', restaurantId)
                    .gte('shift_date', weekStart).lte('shift_date', weekEnd),
                supabase.from('timesheet_weeks')
                    .select('imported_at, filed_at')
                    .eq('restaurant_id', restaurantId)
                    .eq('week_start', weekStart)
                    .maybeSingle(),
                supabase.from('sales_records')
                    .select('sale_date, net_sales, is_closed')
                    .eq('restaurant_id', restaurantId)
                    .gte('sale_date', weekStart).lte('sale_date', weekEnd),
                supabase.from('cost_target_overrides')
                    .select('target_type, override_value, effective_from, effective_until, created_at')
                    .eq('restaurant_id', restaurantId),
                supabase.from('timesheet_sends')
                    .select('week_start, scope, sent_at, shape, people, held')
                    .eq('restaurant_id', restaurantId)
                    .eq('week_start', weekStart)
                    .order('sent_at', { ascending: false }),
            ])

            const failed = team.error || worked.error || away.error || holidays.error || rostered.error
            if (failed) { setError(friendlyError(failed)); setLoading(false); return }

            // Somebody who left before this week, or starts after it, is not on
            // it. A leaver still shows on the weeks they worked, which is the
            // whole point of keeping the date rather than a flag.
            setPeople((team.data || []).filter(p => (
                (!p.ended_on || p.ended_on >= weekStart)
                && (!p.started_on || p.started_on <= weekEnd)
            )))
            setTeam(team.data || [])
            setEntries(worked.data || [])
            setDrafts({})
            setTyping({})
            setAbsences(away.data || [])
            setHolidayRows(holidays.data || [])
            setShifts(rostered.data || [])
            setImported(Boolean(week.data?.imported_at))
            setFiledAt(week.data?.filed_at || null)
            setCopies({ rows: kept.data || [], failed: Boolean(kept.error) })
            setSales(Object.fromEntries((takings.data || []).map(d => [d.sale_date, d])))
            setOverrides(targets.data || [])
            loadedKey.current = key
            setLoading(false)
        }

        load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restaurantId, weekStart, refresh])

    // Somebody added by hand belongs to the week she was added on, so the
    // list is kept with the week it was made for and read only on that week.
    const weekKey = `${restaurantId}:${weekStart}`
    const pendingGuests = pending.key === weekKey ? pending.names : NONE
    function setPendingGuests(change) {
        setPending(was => {
            const names = was.key === weekKey ? was.names : []
            return { key: weekKey, names: typeof change === 'function' ? change(names) : change }
        })
    }

    // What is saved, with whatever is being typed over the top of it, plus the
    // cells that have nothing saved in them yet. The grid cannot tell the three
    // apart and does not need to.
    const shown = useMemo(
        () => [
            ...entries.map(e => (typing[e.id] ? { ...e, ...typing[e.id] } : e)),
            ...Object.values(drafts),
        ],
        [entries, typing, drafts],
    )

    // The team, then anybody from another restaurant: with rows saved, with a
    // time being typed, or just added and still empty.
    const everyone = useMemo(
        () => withGuests(people, shown, pendingGuests),
        [people, shown, pendingGuests],
    )

    const rows = useMemo(() => everyone.map(person => personWeek({
        person, weekStart, entries: shown, absences, shifts, holidayRows,
        restaurantRate, imported,
    })), [everyone, weekStart, shown, absences, shifts, holidayRows, restaurantRate, imported])

    // **Whether this week has changed since an email carried it** (his, 9
    // November 2026: once the owners have a week, a change to it is "a bigger
    // issue"). Saved rows only, never what is being typed, laid over the
    // latest real copy by the same code the send dialog and the email use. A
    // change and a change back is no change, so putting it back takes the
    // red away.
    const sentWeek = useMemo(() => {
        if (!period || (!filedAt && !copies.rows.length)) return null
        const now = weekAsSent({ team, entries, absences, holidayRows, periodStart: period.start, weekStart })
        return earlierSends({ weeks: [{ weekStart, now }], sends: copies.rows, filed: { [weekStart]: filedAt } })[0]
    }, [period, filedAt, copies, team, entries, absences, holidayRows, weekStart])
    const changedSince = sentWeek?.changes?.length ? sentWeek.changes : []

    const totals = weekTotals(rows)
    const waiting = unanswered(rows)
    // The three things the banner can say, each about its own people.
    const unsaid = waiting.filter(w => w.days.length)
    const changed = waiting.filter(w => w.changed.length)
    const noClockOut = waiting.filter(w => w.open.some(date => `${w.person.id}|${date}` !== workingOn))

    // The share of the day's sales the day's hours came to, and the target it
    // is judged against. Both the same as the cost dashboard uses, so a week is
    // not green on one screen and amber on the other.
    const percent = labourPercent(totals.perDay, sales)
    const target = resolveTarget(overrides, 'labour', weekStart, Number(activeRestaurant?.labour_cost_target) || null)

    // Looked up fresh each render, so the dialog is always showing what the
    // rows hold rather than a copy taken when it opened.
    const open = editing && (() => {
        const row = rows.find(r => r.person.id === editing.personId)
        const cell = row?.days.find(d => d.date === editing.date)
        return row && cell ? { row, cell } : null
    })()

    // ---- writing -----------------------------------------------------------

    // Every write on this page ends here, whether it worked or not.
    //
    // One place that clears the saving flag and stamps the time, so a handler
    // written later cannot save something and leave the screen saying nothing
    // happened. The report page has the same rule for the same reason, and
    // this screen needs it more: it writes when you leave a box rather than
    // when you press anything.
    function finish(failed, said) {
        setSaving(false)
        if (failed || said) {
            setProblem(said || friendlyError(failed))
            return true
        }
        setProblem('')
        setSavedAt(new Date())
        recountBadges()
        return false
    }

    const keyFor = (person, cell) => `${person.id}|${cell.date}`

    // Typing only moves what is on screen. Nothing reaches the database until
    // the box is left, so a half typed time is never saved and a week is not
    // written thirty times while somebody thinks.
    function type(person, cell, entry, field, value) {
        setWorkingOn(keyFor(person, cell))
        if (entry.id) {
            setTyping(was => ({ ...was, [entry.id]: { ...was[entry.id], [field]: value } }))
            return
        }
        // Nothing saved here yet, so it goes in the draft for this cell. This
        // is the line that was missing: without it the box had nowhere to put
        // what was typed and went straight back to empty.
        const key = keyFor(person, cell)
        setDrafts(was => ({
            ...was,
            [key]: {
                ...(was[key] || { starts_at: '', ends_at: '' }),
                id: null,
                ...whose(person),
                work_date: cell.date,
                kind: 'worked',
                source: 'typed',
                [field]: value,
            },
        }))
    }

    // Done typing in one box: what the database says about it takes over again.
    // Only that box, because the other one may still be being typed into.
    function stopTyping(id, field) {
        setTyping(was => {
            if (!was[id] || !(field in was[id])) return was
            const mine = { ...was[id] }
            delete mine[field]
            const next = { ...was }
            if (Object.keys(mine).length) next[id] = mine
            else delete next[id]
            return next
        })
    }

    function forget(person, cell) {
        const key = keyFor(person, cell)
        setDrafts(was => {
            if (!(key in was)) return was
            const next = { ...was }
            delete next[key]
            return next
        })
    }

    async function settle(person, cell, entry, field, raw) {
        const value = settleTime(raw) || null
        setError('')

        // An entry that exists is updated, or deleted once both ends are empty.
        // Unless it carries a note: then it is a day somebody said something
        // about, the times were the part that was wrong, and throwing the
        // sentence away because a time was rubbed out would lose the only
        // thing on that row anybody wrote.
        if (entry.id) {
            const next = { ...entry, [field]: value }
            if (!next.starts_at && !next.ends_at) {
                // **A shift the till reported is emptied, never deleted.**
                //
                // Changing one of those times by hand is marked as a correction
                // and the week waits for a comment. Rubbing both of them out
                // used to escape that: the row went, nothing was left to carry
                // the mark, and on a week whose report has been read in nothing
                // asked. The week would go to the accountant lighter than the
                // report she is holding with nothing saying why, which is a
                // small change asking for an explanation and a big one not.
                //
                // Same for a row carrying a comment: the times were the part
                // that was wrong, and throwing the sentence away with them
                // would lose the only thing on that row anybody wrote.
                if (entry.note || cameFromTill(entry)) {
                    // The box lets go of its copy once the row is back, so
                    // the emptied pair can leave the cell (see spansToDraw).
                    return save(entry.id, { starts_at: null, ends_at: null, ...changedByHand(entry) }, field)
                }
                return remove(entry)
            }
            // Against what the database has, never against what is in the
            // box. The box already holds what was typed.
            const stored = entries.find(e => e.id === entry.id) || entry
            if (stored[field] === value) { stopTyping(entry.id, field); return }
            // Refused like a write the database said no to, with the figure
            // put back. See noLength.
            if (noLength(next.starts_at, next.ends_at)) {
                finish(null, SAME_TIME)
                stopTyping(entry.id, field)
                return
            }
            return save(entry.id, { [field]: value, ...changedByHand(entry) }, field)
        }

        const draft = drafts[keyFor(person, cell)] || {}
        const start = field === 'starts_at' ? value : draft.starts_at
        const end = field === 'ends_at' ? value : draft.ends_at

        // Nothing typed at all, so there is nothing to keep.
        if (!start && !end) { forget(person, cell); return }

        // Left in the boxes to be put right, since nothing was saved to go
        // back to.
        if (noLength(start, end)) { finish(null, SAME_TIME); return }

        // A row needs a start. Typing the out time first is legitimate and
        // rare, so the draft holds it and waits rather than inventing one.
        if (!start) {
            setDrafts(was => ({ ...was, [keyFor(person, cell)]: { ...draft, id: null, ...whose(person), work_date: cell.date, kind: 'worked', source: 'typed', ends_at: end } }))
            return
        }

        forget(person, cell)
        await create({
            ...whose(person),
            work_date: cell.date,
            starts_at: start,
            ends_at: end || null,
            source: 'typed',
        })
    }

    // A time that came off the till and is being moved by hand stops being a
    // till time. **His rule, and it is the right one**: a week typed from
    // nothing is what it looks like, and so is a week off the clock, but a
    // clock time somebody has edited looks exactly like a clock time and only
    // they know what happened. So it is marked, it has to say why before the
    // week can go anywhere, and a later import of the same file never quietly
    // puts the old figure back.
    function changedByHand(entry) {
        return entry.source === 'import' ? { source: 'corrected' } : {}
    }

    // An end dragged in the day view. It is the same act as typing over a time,
    // so it goes through the same door: a till time moved this way is corrected
    // like any other, and the week then wants a comment saying why.
    //
    // Dragging lands on a five minute mark, which means the seconds go to
    // nought. That is right for a correction: the second the clock recorded is
    // the thing being corrected away from, and the exact figure is typed in the
    // grid or in the day's own dialog.
    async function correct(person, cell, entry, startsAt, endsAt) {
        if (!entry?.id) return
        setError('')
        await save(entry.id, {
            starts_at: settleTime(startsAt),
            ends_at: settleTime(endsAt),
            ...changedByHand(entry),
        })
    }

    // Who the hours go to, kept on the restaurant so the same people get next
    // week's without anybody retyping them. The context holds the row every
    // screen reads, so it is updated here rather than left stale until a
    // reload.
    async function keepRecipients(list) {
        const { data, error: failed } = await supabase.from('restaurants')
            .update({ timesheet_recipients: list })
            .eq('id', restaurantId)
            .select()
            .maybeSingle()

        if (failed) return friendlyError(failed)
        // A write the rules turn away changes no row and comes back with no
        // error, so it only counts as kept when the row comes back.
        if (!data) return 'That could not be saved, so nothing has changed.'
        setActiveRestaurant(data)
        return ''
    }

    async function create(row) {
        setSaving(true)
        const { data, error: failed } = await supabase.from('timesheet_entries')
            .insert({ ...row, restaurant_id: restaurantId, created_by: user?.id })
            .select()
        if (finish(failed)) return
        // The same trap the nearby keep fell into: a write that changed nothing
        // reads as success unless the rows come back.
        if (!data?.length) { finish(null, 'That could not be saved, so nothing has changed.'); return }
        setEntries(was => [...was, data[0]])
    }

    async function save(id, patch, typed) {
        setSaving(true)
        const { data, error: failed } = await supabase.from('timesheet_entries')
            .update(patch).eq('id', id).select()

        // **A refused save must not leave its figure on the screen.** Typing
        // moves the cell before anything is written, so a database that says no
        // used to leave the new time sitting there looking saved, with one line
        // of red above the fold that scrolls away. The week is read again, so
        // what is on the screen is what is in the database, which is the only
        // thing this page is allowed to show.
        if (finish(failed)) { setRefresh(n => n + 1); return }
        if (!data?.length) {
            finish(null, 'That could not be saved, so nothing has changed.')
            setRefresh(n => n + 1)
            return
        }
        setEntries(was => was.map(e => (e.id === id ? data[0] : e)))
        // The row that came back is the truth now, so the box stops holding
        // its own copy of it.
        if (typed) stopTyping(id, typed)
    }

    // Says whether it went, so something doing more than one thing can stop
    // half way rather than carry on as though it had.
    async function remove(entry) {
        setSaving(true)
        const { error: failed } = await supabase.from('timesheet_entries').delete().eq('id', entry.id)
        if (finish(failed)) { setRefresh(n => n + 1); return false }
        setEntries(was => was.filter(e => e.id !== entry.id))
        setTyping(was => {
            if (!was[entry.id]) return was
            const next = { ...was }
            delete next[entry.id]
            return next
        })
        return true
    }

    // A letter sets the state of the whole day. Holiday and off sick are
    // absences rather than timesheet rows, because that is where the app has
    // always kept them: somebody filling in Friday afternoon is recording that
    // she was off sick, not asking for leave.
    async function setState(person, cell, key) {
        // A figure the hours box has just sent is let land first.
        await hoursSaving.current
        const state = STATE_KEYS.find(s => s.key === key)
        if (!state) return
        setError('')

        // **Refused before anything is touched.** Holiday and sick are absences,
        // which need somebody on this team, so for somebody from another
        // restaurant the times would be deleted below and then the absence
        // refused, losing the day. Her days off are her own restaurant's.
        if (!statesFor(person).includes(state)) {
            finish(null, 'Only Training can be marked for somebody from another restaurant. '
                + 'Their holiday, sick days and trials are kept by their own restaurant.')
            return
        }

        if (state.absence) {
            // **A day with times on it asks first.** Marking it deletes them,
            // and one letter is a small thing to delete a shift with: a stray
            // s in a box, or a tap on the touch bar, which acts on the last box
            // that had the cursor even after you have moved on. The x on a cell
            // already asks before it deletes times, and settle() never deletes
            // a till shift at all, so this was the one way round both.
            //
            // A day with only a comment, or a training mark and no times yet,
            // has nothing on it the question would be about.
            //
            // A time still being typed goes first, and is never asked about.
            // It is not saved, so there is nothing to delete, and the question
            // takes the focus off its box, which would save it as a real clock
            // in a moment before the day is marked.
            forget(person, cell)
            const saved = cell.entries.filter(e => e.id)
            const timed = saved.filter(e => e.starts_at || e.ends_at)
            if (timed.length) {
                const label = state.label.toLowerCase()
                const ok = await confirm({
                    title: `Mark this day as ${label}?`,
                    message: `${person.full_name}, ${fullDate(cell.date)}. `
                        + (timed.some(cameFromTill)
                            ? "The times from the till's report will be deleted, so this day will "
                                + 'no longer match the report.'
                            : timed.length === 1
                                ? 'The clock in and out times will be deleted.'
                                : 'All the times on this day will be deleted.'),
                    confirmLabel: `Mark as ${label}`,
                    tone: 'danger',
                })
                if (!ok) return
            }

            // Stops at the first one that will not go. Carrying on would leave
            // the day half changed: the absence in and a shift still counted
            // underneath it.
            for (const entry of saved) {
                if (!(await remove(entry))) return
            }
            setSaving(true)
            const { data, error: failed } = await supabase.from('absences').insert({
                restaurant_id: restaurantId,
                employee_id: person.id,
                kind: state.value,
                starts_on: cell.date,
                ends_on: cell.date,
                status: 'approved',
                created_by: user?.id,
                decided_by: user?.id,
                decided_at: new Date().toISOString(),
            }).select()
            if (finish(failed)) return
            if (data?.length) setAbsences(was => [...was, data[0]])
            return
        }

        // Training and a trial are worked time, so they keep whatever times are
        // there and only change what the day is called. With no times yet the
        // row is the mark and nothing else: it used to be given midnight to get
        // past the database, which put 00:00 in a box somebody then had to
        // clear before they could type the real one.
        const first = cell.entries[0]
        if (first) return save(first.id, { kind: state.value })
        await create({
            ...whose(person),
            work_date: cell.date,
            starts_at: null,
            kind: state.value,
            source: 'typed',
        })
    }

    // Asked first, both ways round. **Time off is not a timesheet record**: it
    // is the same row the roster and the team page read, and deleting it here
    // takes it off those as well. Worth a sentence before it goes.
    async function clear(person, cell) {
        setError('')

        await hoursSaving.current

        if (cell.absence) {
            // A holiday takes with it the hours of any week it leaves with no
            // holiday in it. Both reads are of everything this person has, not
            // just this week's: another holiday of theirs may still cover one.
            let gone = []
            let hoursWords = ''
            if (takesHours(cell.absence.kind)) {
                const weeks = weeksOfHoliday(cell.absence.starts_on, cell.absence.ends_on).map(w => w.weekStart)
                const [off, paid] = await Promise.all([
                    supabase.from('absences').select('*').eq('employee_id', person.id),
                    supabase.from('holiday_hours')
                        .select('employee_id, week_start, hours')
                        .eq('employee_id', person.id)
                        .in('week_start', weeks),
                ])
                // Deleted without seeing them, its hours would go on being
                // paid with no holiday to show for them.
                if (off.error || paid.error) {
                    finish(null, 'The holiday hours could not be read, so this holiday has not been deleted. Try again. '
                        + friendlyError(off.error || paid.error))
                    return
                }
                gone = weeksLeftWithoutHoliday(off.data, cell.absence)
                    .filter(w => holidayHoursFor(paid.data, person.id, w) !== null)
                hoursWords = removedHoursWords(paid.data, person.id, gone)
            }

            const ok = await confirm({
                title: 'Delete this time off?',
                message: `${absenceLabel(cell.absence.kind)} for ${person.full_name}, `
                    + `${fullDate(cell.absence.starts_on)}`
                    + `${cell.absence.ends_on !== cell.absence.starts_on ? ` to ${fullDate(cell.absence.ends_on)}` : ''}. `
                    + 'It goes from the roster and the team page too, not just from here.'
                    + (hoursWords ? ` ${hoursWords}` : ''),
                confirmLabel: 'Delete',
                tone: 'danger',
            })
            if (!ok) return

            setSaving(true)
            const { error: failed } = await supabase.from('absences').delete().eq('id', cell.absence.id)
            if (finish(failed)) return
            setAbsences(was => was.filter(a => a.id !== cell.absence.id))

            if (!gone.length) return
            const kept = await saveHolidayHours({
                restaurantId,
                employeeId: person.id,
                weeks: gone.map(w => ({ weekStart: w, hours: '' })),
            })
            if (kept) {
                finish(null, 'The time off is deleted, but its holiday hours are still saved. '
                    + `Remove them in the roster's Holiday column. ${friendlyError(kept)}`)
                return
            }
            setHolidayRows(was => was.filter(r => !(r.employee_id === person.id && gone.includes(r.week_start))))
            return
        }

        if (!cell.entries.length) { forget(person, cell); return }

        // A day can hold a reason and no times at all, and being asked whether
        // to delete "these times" when there are none is the kind of question
        // somebody answers yes to without reading.
        const typed = cell.entries.some(e => e.starts_at)
        const ok = await confirm({
            title: typed ? 'Delete these times?' : 'Delete what is written here?',
            message: `${person.full_name}, ${fullDate(cell.date)}. `
                + `${!typed ? 'What was written about this day goes'
                    : cell.entries.length === 1 ? 'The clock in and out go' : 'Both shifts go'} for good.`,
            confirmLabel: 'Delete',
            tone: 'danger',
        })
        if (!ok) return

        for (const entry of cell.entries) await remove(entry)
        forget(person, cell)
    }

    // What somebody's holiday pays in the week on screen, typed in the day's
    // own dialog. An emptied box takes the week's figure away. Says whether it
    // was kept, so the box can go back if it was not.
    // One after another, and the latest held on to: Delete pressed straight
    // after typing has to wait for the figure the box sent on being left, or
    // the hours land after the holiday has gone.
    function setHolidayHours(person, value) {
        const run = hoursSaving.current.then(() => writeHolidayHours(person, value))
        hoursSaving.current = run.catch(() => {})
        return run
    }

    async function writeHolidayHours(person, value) {
        setSaving(true)
        const failed = await saveHolidayHours({
            restaurantId,
            employeeId: person.id,
            weeks: [{ weekStart, hours: value }],
        })
        if (finish(failed)) return false

        setHolidayRows(was => {
            const others = was.filter(r => !(r.employee_id === person.id && r.week_start === weekStart))
            return value === ''
                ? others
                : [...others, { employee_id: person.id, week_start: weekStart, hours: Number(value) }]
        })
        return true
    }

    // Why a shift is what it is, in his words, going out with the week. Saved
    // when the box is left rather than on every key, the same as a time.
    //
    // **A note with no times is a row of its own.** That is the second way of
    // answering a rostered shift, which the report block has always asked for
    // and nothing could give: a shift swapped after the roster went up, or
    // somebody who did not turn up, was not a holiday and not a sick day and
    // had nowhere at all to be written down. The database took a start time
    // away from it, and this is what fills it in.
    async function setNote(person, cell, entry, text) {
        const note = String(text || '').trim() || null

        if (entry?.id) {
            if (note === (entry.note ?? null)) return

            // **Rubbing out the last thing on a row takes the row with it.**
            //
            // A row with no times and no comment says nothing at all, and the
            // database refuses one, so clearing the comment on a day that never
            // had times came back as "that value is not one this field
            // accepts", which is a sentence about a column and not about
            // anything he did.
            //
            // Two rows are not nothing and stay: a day marked as training or a
            // trial before the times were typed, and a till shift somebody
            // emptied, which is a correction still waiting to be explained.
            const bare = !entry.starts_at && !entry.ends_at
                && entry.kind === 'worked' && !cameFromTill(entry)
            if (!note && bare) return remove(entry)

            return save(entry.id, { note })
        }

        // An empty box on a day with nothing on it is nothing to save.
        if (!note) return

        // Whatever was half typed into the boxes goes in with it rather than
        // being thrown away.
        const draft = drafts[keyFor(person, cell)] || {}
        forget(person, cell)
        await create({
            ...whose(person),
            work_date: cell.date,
            starts_at: settleTime(draft.starts_at) || null,
            ends_at: settleTime(draft.ends_at) || null,
            note,
            source: 'typed',
        })
    }

    function addSpan(person, cell) {
        // A second span appears as an empty pair. It only becomes a row once
        // somebody types a start into it, which is the same path a first span
        // takes and means an abandoned one leaves nothing behind.
        setDrafts(was => ({
            ...was,
            [keyFor(person, cell)]: {
                id: null,
                ...whose(person),
                work_date: cell.date,
                starts_at: '',
                ends_at: '',
                kind: 'worked',
                source: 'typed',
            },
        }))
    }

    // Somebody from another restaurant, added by hand on a week with no till
    // report for her (his, 9 November 2026). She is a row of empty boxes until
    // a time is typed, and a row in the database from then on. Says why not,
    // or nothing when she was added.
    function addGuest(next) {
        const name = guestName(next)
        // Already on this week: there is nothing to add.
        if (rows.some(r => r.person.guest && r.person.full_name === name)) return ''
        const problem = guestNameProblem(name, { team })
        if (problem) return problem
        setPendingGuests(was => [...was, name])
        return ''
    }

    // Her name, changed on every day of the pay period, or of the week when no
    // pay period is set, so the PDF never shows her as two people. **Checked
    // against every name from another restaurant in that stretch first**:
    // two of them given one name become one person for good.
    async function renameGuest(person, next) {
        const name = guestName(next)
        if (name === person.full_name) return ''
        setError('')

        const from = period?.start || weekStart
        const to = period?.end || weekEnd
        const { data: there, error: unread } = await supabase.from('timesheet_entries')
            .select('id, person_name, source, note')
            .eq('restaurant_id', restaurantId)
            .is('employee_id', null)
            .gte('work_date', from).lte('work_date', to)
        if (unread) return friendlyError(unread)

        const others = [...(there || []).map(e => guestName(e.person_name)), ...pendingGuests]
            .filter(n => n && n !== person.full_name)
        const problem = guestNameProblem(name, { team, guests: others })
        if (problem) return problem

        const hers = (there || []).filter(e => guestName(e.person_name) === person.full_name)
        if (hers.length) {
            setSaving(true)
            const { data, error: failed } = await supabase.from('timesheet_entries')
                .update({ person_name: name })
                .in('id', hers.map(e => e.id))
                .select()
            if (finish(failed)) { setRefresh(n => n + 1); return friendlyError(failed) }
            // A write the rules turn away changes no row and says nothing, so
            // it only counts when every row comes back.
            if ((data || []).length !== hers.length) {
                const why = 'That could not be saved, so nothing has changed.'
                finish(null, why)
                setRefresh(n => n + 1)
                return why
            }
            const saved = new Map(data.map(e => [e.id, e]))
            setEntries(was => was.map(e => saved.get(e.id) || e))
        }

        // What is on screen under her old name follows her: a time half typed,
        // a name added by hand, and the day open on a phone.
        const before = person.id
        const after = `guest:${name}`
        setDrafts(was => Object.fromEntries(Object.entries(was).map(([key, draft]) => (
            key.startsWith(`${before}|`)
                ? [`${after}|${key.slice(before.length + 1)}`, { ...draft, person_name: name }]
                : [key, draft]
        ))))
        setPendingGuests(was => was.map(n => (n === person.full_name ? name : n)))
        setEditing(was => (was?.personId === before ? { ...was, personId: after } : was))
        setWorkingOn(null)
        return ''
    }

    // The touch bar acts on whatever box has the cursor, so it needs to turn a
    // DOM element back into the person and the day it belongs to.
    function stateFromBar(box, key) {
        if (!box) return
        const row = rows[Number(box.dataset.r)]
        const cell = row?.days[Number(box.dataset.d)]
        if (cell) setState(row.person, cell, key)
    }

    function goToWeek(date) {
        const start = weekStartOf(date)
        setWeekStart(start)
        setPickerDate(start)
        if (openDay < start || openDay > addDays(start, 6)) setOpenDay(start)
    }

    if (!restaurantId) {
        return <p className="text-sm text-muted">Pick a restaurant first.</p>
    }

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className={pageTitle}>Timesheet</h2>
                <div className={segmentTrack}>
                    {VIEWS.map(v => (
                        <button
                            key={v.id}
                            type="button"
                            onClick={() => setView(v.id)}
                            className={segmentButton(view === v.id, true)}
                        >
                            {v.phoneLabel ? (
                                <>
                                    <span className="md:hidden">{v.phoneLabel}</span>
                                    <span className="hidden md:inline">{v.label}</span>
                                </>
                            ) : v.label}
                        </button>
                    ))}
                </div>
            </div>

            {(error || problem) && <ErrorBanner className="mb-3">{error || problem}</ErrorBanner>}

            <div className={`${cardEdge} bg-white p-3 mb-4 flex flex-wrap items-center gap-3`}>
                <DateStepper
                    onBack={() => goToWeek(addDays(weekStart, -7))}
                    onNext={() => goToWeek(addDays(weekStart, 7))}
                    backLabel="Previous week"
                    nextLabel="Next week"
                    jump={(
                        <JumpButton
                            isCurrent={weekStart === lastWeekStart()}
                            unit="lastWeek"
                            onClick={() => goToWeek(lastWeekStart())}
                        />
                    )}
                    weekStart={weekStart}
                />

                {/* Pick any date; it snaps to that week's Sunday. The same
                    control Weekly Sales and the cost dashboard have beside
                    their arrows, and named the same, for the same job: going
                    back two months is eight presses of an arrow or one of
                    these. The roster has none, because a roster is worked a
                    week at a time and never far from today. */}
                <input
                    type="date"
                    aria-label="Jump to week"
                    className={`${dateField} w-full sm:w-auto`}
                    value={pickerDate}
                    onChange={e => e.target.value && goToWeek(e.target.value)}
                />

                {/* What the week comes to, and where it stands. Everything the
                    bar says sits together on the left of the two buttons, and
                    the two buttons sit together at the end of it: the same
                    shape the report's publish bar has, for the same reason.
                    The send used to stand between the upload and these figures
                    with a line of its own underneath, which left the one green
                    thing on the page in the middle of the row and riding above
                    the button beside it, because a caption made its half of
                    the row taller than the other half. */}
                <div className="ml-auto text-right">
                    <p className="text-sm font-bold text-gray-900 tabular-nums">
                        {totals.hours.toFixed(2)} h &middot; {fmtMoney(totals.cost)}
                    </p>
                    {/* The same three states the report shows, in the same
                        words, because it is the same promise: no Save button,
                        it writes when you leave a box, and this line is what
                        says so. Whether it has gone to the accountant is the
                        other half of where the week stands, so it is on the
                        same line rather than captioning a button. */}
                    {/* **Not saved** is the state that matters and it was
                        the one this line could not say. The words were up at
                        the top of the page, above a table you have scrolled
                        past by the time you are typing into it, so a refused
                        write looked like nothing happening. */}
                    <SaveState problem={!!problem} saving={saving} savedAt={savedAt}>
                        {/* The day it was sent here, read off the timestamp,
                            and never the first ten characters of it: the
                            database gives it back in UTC, so a send just after
                            midnight in summer said the day before. The send
                            dialog already reads it this way. */}
                        <span className="text-muted">
                            {' '}&middot;{' '}
                            {!filedAt ? 'Not sent yet'
                                : changedSince.length
                                    ? <span className="font-semibold text-red-700">Sent {shortDate(toISODate(new Date(filedAt)))}, changed since</span>
                                    : `Sent ${shortDate(toISODate(new Date(filedAt)))}`}
                        </span>
                    </SaveState>
                </div>

                {/* Kept together so they wrap together and share a line, and
                    in the order the week is worked: the till's file goes in,
                    the hours go out. Green rather than the accent, the same as
                    reading the file in, because it is the other end of the
                    same job. */}
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => setImporting(true)}
                        className={secondaryButton}
                    >
                        Upload the till&apos;s report
                    </button>
                    <button
                        type="button"
                        onClick={() => setSending(true)}
                        className={primaryButton('md', 'good')}
                    >
                        {sends ? 'Send the hours' : 'Download the hours'}
                    </button>
                </div>
            </div>

            {/* Red, above everything else on the week: the owners already
                have this week as it was sent. No dialog and no lock (his
                call): the line is said as soon as a saved change makes the
                week differ, and goes when it is put back. */}
            {changedSince.length > 0 && (
                <Notice tone="urgent" className="mb-4">
                    <strong className="font-bold">
                        {sentWeek.scope === 'week'
                            ? `This week was sent on ${shortDate(toISODate(new Date(sentWeek.sentAt)))}, and it has changed since.`
                            : `This week went out with the pay period on ${shortDate(toISODate(new Date(sentWeek.sentAt)))}, and it has changed since.`}
                    </strong>{' '}
                    {changeNames(changedSince)}.{' '}
                    {sentWeek.scope === 'week'
                        ? 'When the pay period goes, the email and the PDF will show these in red, with what each was when sent. A comment on the day goes beside it in the PDF.'
                        : 'Send the pay period again so the accountant has the right hours. The email and the PDF will show the changes in red.'}
                </Notice>
            )}
            {copies.failed && filedAt && (
                <p className="text-xs text-muted mb-4">Could not check whether this week changed since it was sent.</p>
            )}

            {(unsaid.length > 0 || changed.length > 0 || noClockOut.length > 0) && (
                <Notice tone="warn" className="mb-4 space-y-1">
                    {/* Three different things to answer, said separately
                        because they want different answers. A shift nobody
                        has accounted for, a till time somebody moved and has
                        not explained, and a clock in with no clock out. */}
                    {unsaid.length > 0 && (
                        <p>
                            <strong className="font-bold">
                                {names(unsaid)} {unsaid.length === 1
                                    ? 'has a rostered shift' : 'have rostered shifts'} with nothing said about it.
                            </strong>{' '}
                            A report cannot be drafted for this week until each one has times, time
                            off, or a comment saying why nothing was worked. Open the day, or
                            press <strong className="font-bold">+ comment</strong> on the cell.
                        </p>
                    )}
                    {changed.length > 0 && (
                        <p>
                            <strong className="font-bold">
                                {names(changed)} {changed.length === 1
                                    ? 'has hours' : 'have hours'} the till&apos;s report does not have, with nothing
                                said about them.
                            </strong>{' '}
                            Either a time from the till's report was changed, or a shift was added
                            on a day the report does not cover. The accountant will see a different
                            figure, so add a comment saying why.
                        </p>
                    )}
                    {noClockOut.length > 0 && (
                        <p>
                            <strong className="font-bold">
                                {names(noClockOut)} {noClockOut.length === 1 ? 'has' : 'have'} a clock in
                                with no clock out.
                            </strong>{' '}
                            It counts as no hours, so no report can be drafted and the hours
                            cannot be sent until it has one. Enter the clock out time, or clear the
                            clock in and add a comment.
                        </p>
                    )}
                </Notice>
            )}

            {loading ? (
                <p className="text-sm text-muted">Loading...</p>
            ) : view === 'day' ? (
                <>
                {/* All days on a phone, a card each; the Day view from md. */}
                <div className="md:hidden">
                    <TimesheetDays
                        rows={rows}
                        dates={dates}
                        onOpenDay={(person, cell) => setEditing({ personId: person.id, date: cell.date })}
                        onCorrect={correct}
                    />
                </div>
                <div className={`hidden md:block ${card} overflow-hidden`}>
                    <div className="p-2 border-b border-border">
                        <DayStrip dates={dates} picked={openDay} onPick={setOpenDay} />
                    </div>
                    {/* Pressing a block opens the same dialog the grid opens,
                        where a time can be typed to the second. Dragging an end
                        is the quick way to fix a clock-in that is plainly
                        wrong, and both end up in the same place. */}
                    <TimesheetDay
                        rows={rows}
                        date={openDay}
                        onOpenDay={(person, cell) => setEditing({ personId: person.id, date: cell.date })}
                        onCorrect={correct}
                    />
                </div>
                </>
            ) : (
                <>
                <div className={`${card} overflow-hidden`} ref={grid}>
                    {/* The wide grid on anything that can hold it, the hours
                        view on a phone. Both are always rendered and one is
                        hidden, so a rotation does not reload anything. */}
                    <div className="hidden md:block">
                        <TimesheetWeek
                            rows={rows}
                            dates={dates}
                            percent={percent}
                            target={target}
                            onType={type}
                            onSettle={settle}
                            onState={setState}
                            onClear={clear}
                            onAdd={addSpan}
                            onOpen={(person, cell) => setEditing({ personId: person.id, date: cell.date })}
                            onName={person => setNaming({ person })}
                        />
                    </div>
                    <div className="md:hidden">
                        {/* Tapping a day opens it to be typed. It used to
                            jump to the day view, which is a reading and not an
                            entry screen, so a phone had nowhere to type a time
                            at all. */}
                        <TimesheetPhone
                            rows={rows}
                            dates={dates}
                            onOpenDay={(person, cell) => setEditing({ personId: person.id, date: cell.date })}
                            onName={person => setNaming({ person })}
                        />
                    </div>
                    <TouchBar gridRef={grid} onState={stateFromBar} />
                </div>
                {/* Under the week rather than in the bar above it: it adds a
                    line to the grid, and is needed a few times a year. The
                    till's report asks about her by itself; this is for a week
                    typed by hand. */}
                <div className="mt-3">
                    <button type="button" onClick={() => setNaming({ adding: true })} className={rowButton()}>
                        Add somebody from another restaurant
                    </button>
                </div>
                </>
            )}

            {naming && (
                <GuestDialog
                    restaurantId={restaurantId}
                    person={naming.person || null}
                    tillName={naming.person
                        ? entries.find(e => !e.employee_id && guestName(e.person_name) === naming.person.full_name && e.till_name)?.till_name
                        : null}
                    period={period}
                    weekStart={weekStart}
                    weekEnd={weekEnd}
                    sentAt={filedAt}
                    onClose={() => setNaming(null)}
                    onSave={async name => {
                        const why = naming.person ? await renameGuest(naming.person, name) : addGuest(name)
                        if (!why) setNaming(null)
                        return why
                    }}
                />
            )}

            {open && (
                <DayEditModal
                    person={open.row.person}
                    cell={open.cell}
                    onClose={() => setEditing(null)}
                    onType={(entry, field, value) => type(open.row.person, open.cell, entry, field, value)}
                    onSettle={(entry, field, value) => settle(open.row.person, open.cell, entry, field, value)}
                    onState={key => setState(open.row.person, open.cell, key)}
                    onClear={() => { clear(open.row.person, open.cell); setEditing(null) }}
                    onAdd={() => addSpan(open.row.person, open.cell)}
                    onHours={value => setHolidayHours(open.row.person, value)}
                    onNote={(entry, text) => setNote(open.row.person, open.cell, entry, text)}
                />
            )}

            {sending && (
                <SendDialog
                    period={period}
                    restaurant={activeRestaurant}
                    canSend={sends}
                    onClose={() => setSending(false)}
                    onKeepList={keepRecipients}
                    onSent={() => setRefresh(n => n + 1)}
                />
            )}

            {importing && (
                <ImportDialog
                    restaurantId={restaurantId}
                    restaurantName={activeRestaurant?.name}
                    weekStart={weekStart}
                    weekEnd={weekEnd}
                    people={people}
                    team={team}
                    entries={entries}
                    absences={absences}
                    sentAt={filedAt}
                    onClose={() => setImporting(false)}
                    onDone={() => setRefresh(n => n + 1)}
                />
            )}
        </>
    )
}
