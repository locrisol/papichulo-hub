import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/auth'
import { friendlyError } from '@/lib/errors'
import { todayISO, weekStartOf, weekDates, addDays, shortDate, fullDate, DAY_NAMES, dayName } from '@/lib/dates'
import { bankHolidayFor, BANK_HOLIDAY_INK, BANK_HOLIDAY_WASH } from '@/lib/bankHolidays'
import { card, cardEdge, badge, rowButton, segmentTrack, segmentButton, changedHours } from '@/lib/controlStyles'
import JumpButton from '@/components/ui/JumpButton'
import ErrorBanner from '@/components/ui/ErrorBanner'
import Notice from '@/components/ui/Notice'
import PageHeader from '@/components/ui/PageHeader'
import {
    hoursForDate, isClosedWeekday, endLabel, shortTime, breakLabel, fmtHours, shiftHours, weekRows, toTime, staffWeekRange,
    hoursChange, shiftTouchesChange, shiftChangeNote,
} from '@/lib/roster'
import { weekSpan, freeEnds, dayShape } from '@/lib/presence'
import { wholeDayOn } from '@/lib/absences'
import { openGaps } from '@/lib/timeOff'
import { AWAY } from '@/lib/rosterShare'
import { isWorkingOn, sortEmployees, NO_COLOUR } from '@/lib/team'
import {
    LIVE_STATES, stateOf, waitingOn, requestsOnShift, hoursWords, isWholeShift, shiftIdsOf,
    requestDate, canTakeBack,
} from '@/lib/shiftRequests'
import { emailTheShiftAsk, emailTheShiftAnswer } from '@/lib/rosterMail'
import DateStepper from '@/components/ui/DateStepper'
import RosterWeek from '@/components/roster/RosterWeek'
import DiaryChip from '@/components/diary/DiaryChip'
import DiaryEntryModal from '@/components/diary/DiaryEntryModal'
import { calendarItems, itemsByDate, showsOnRoster, atRestaurant } from '@/lib/diary'
import { rosterNearby, NEARBY_FAILED, STAFF_PAIRING_COLUMNS } from '@/lib/nearby'
import PresenceGrid from '@/components/roster/PresenceGrid'
import ChangedHoursMark from '@/components/roster/ChangedHoursMark'
import ShiftRequestDialog from '@/components/roster/ShiftRequestDialog'
import TimeOffRequestDialog from '@/components/roster/TimeOffRequestDialog'
import TimeOffCard from '@/components/roster/TimeOffCard'
import { useRecountBadges } from '@/context/badges'

// The staff side of the roster. One page.
//
// It was going to be four: my shifts, the whole week, who is free, and requests.
// It is one because they are all the same act. To ask somebody to take your
// Wednesday you have to look at Wednesday, and to know what to offer back you
// have to look at their week, so a page that shows you your own shifts and then
// makes you go somewhere else to do anything about them is a page that gets you
// halfway.
//
// So there is a week, and a switch: Mine or Everyone.
//
//   Mine       a day at a time, big times, built for one hand in a kitchen.
//              It is the reading view and it is the one that opens.
//   Everyone   the real week. On a computer it is the manager's own table with
//              the private parts taken out, so the roster everybody argues
//              about is literally the same object. On a phone it is a grid of
//              bars, because the table is 64rem wide and a phone is 23.
//
// Published only, and at their own restaurant: the week as it went out, from
// roster_published, with a shift changed since still shown as it was. A
// manager on the roster can read the drafts on the table, and they are not
// what went out.

// What is on this week, for the phone.
//
// Only the days that have something, because a list of seven headings with
// nothing under five of them is longer and says less. Nothing here is
// pressable: an employee cannot change any of it, and a chip that looks like a
// button and does nothing is worse than a plain label.
function WhatIsOn({ diary, nearby, dates }) {
    const items = calendarItems({ entries: (diary || []).filter(showsOnRoster), nearby })
    const byDate = itemsByDate(items)
    const days = dates.filter(d => (byDate[d] || []).length > 0)

    if (!days.length) return null

    return (
        <div className={`lg:hidden ${cardEdge} bg-white p-3 mb-3`}>
            <p className="text-xs font-bold uppercase tracking-wider text-muted mb-2">What is on</p>
            <div className="flex flex-col gap-2">
                {days.map(date => (
                    <div key={date}>
                        <p className="text-xs font-semibold text-gray-700 mb-1">{fullDate(date)}</p>
                        <div className="flex flex-col gap-1">
                            {byDate[date].map(item => (
                                <DiaryChip key={item.key} item={item} canEdit={false} />
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}

export default function MyShiftsPage() {
    const recountBadges = useRecountBadges()
    const { user } = useAuth()

    const [me, setMe] = useState(null)
    const [shifts, setShifts] = useState([])
    const [colleagues, setColleagues] = useState([])
    const [dayNotes, setDayNotes] = useState([])
    const [diary, setDiary] = useState([])
    const [nearbyOn, setNearbyOn] = useState([])
    const [nearbyPlaces, setNearbyPlaces] = useState([])
    // Whether the events nearby could not be read. Its own line rather than
    // the page's error, which the next thing to go wrong writes over.
    const [nearbyFailed, setNearbyFailed] = useState(false)
    // Read only. Nobody here can change one, and until now nobody here
    // could read one either: the band was a bar with nothing listening to
    // it, which is the same dead control in a different place.
    const [viewingDiary, setViewingDiary] = useState(null)
    const [absences, setAbsences] = useState([])
    const [openingHours, setOpeningHours] = useState(null)
    const [breakRules, setBreakRules] = useState(null)
    const [requests, setRequests] = useState([])
    // Which of this week's shifts somebody has asked about, whoever it is
    // between. Only the shift ids and the status, from roster_asks.
    const [weekAsks, setWeekAsks] = useState([])
    // The shifts a request points at, which are often not in the week on
    // screen. Kept apart from `shifts` on purpose: these are two shifts fetched
    // by id so a card can say what it is about, not a week, and folding them in
    // would put somebody else's Saturday into the grid.
    const [askShifts, setAskShifts] = useState([])
    const [asking, setAsking] = useState(null)
    const [askError, setAskError] = useState('')
    // My own time off, whole rows this time rather than the away view, because
    // these are mine and I am allowed to know why I asked.
    const [myTimeOff, setMyTimeOff] = useState([])
    const [rosterRules, setRosterRules] = useState(null)
    const [askingOff, setAskingOff] = useState(false)
    const [saving, setSaving] = useState(false)
    const [weekStart, setWeekStart] = useState(weekStartOf(todayISO()))
    const [view, setView] = useState('mine')
    const [picked, setPicked] = useState(null)
    const [ready, setReady] = useState(false)
    const [error, setError] = useState('')

    const today = todayISO()
    const dates = weekDates(weekStart)

    // No further than the team and its time off are given to staff, so a
    // week never opens with nobody's name on it. See staffWeekRange.
    const { first: firstWeek, last: lastWeek } = staffWeekRange(today)
    const toWeek = week => setWeekStart(week < firstWeek ? firstWeek : week > lastWeek ? lastWeek : week)
    // A request can be about a shift older than that, one left waiting for
    // months, and a link to its week would open a different one. So a card
    // only offers to open the week when the page can get there.
    const opensOn = date => !!date && weekStartOf(date) >= firstWeek && weekStartOf(date) <= lastWeek

    // The asks, in two halves, and they answer two different questions.
    //
    // **Anything still going somewhere with my name on it, whatever week it is
    // for.** That is the half that was missing. A request is a thing somebody
    // is waiting on an answer to, and it does not stop waiting because the week
    // on screen moved: getting an email about next Saturday and having to work
    // out which week to step to before you can say yes is not an answer.
    //
    // **Anything about this week's shifts, whoever it is between.** That one is
    // genuinely week shaped. It is what marks a cell as already asked about, so
    // two people do not ask the same person for the same shift. It needs only
    // which shifts, so it comes from roster_asks, which has nothing else of the
    // request: a swap between two other people, who asked whom, the hours and
    // the message, is theirs, and since 1 October staff cannot read it at all.
    //
    // Then the shifts those requests name, by id, because a card cannot say
    // what it is about without them and half of them are in another week.
    //
    // Declared above the effect that calls it rather than below. It works
    // either way, a function declaration being hoisted, but the React Compiler
    // reads the file in order and will not optimise a component that uses
    // something before it is written.
    async function loadAsks(weekShifts, meId = me?.id) {
        const ids = (weekShifts || []).map(s => s.id)
        const nothing = Promise.resolve({ data: [] })
        const [mineRes, weekRes] = await Promise.all([
            meId
                ? supabase.from('shift_requests').select('*')
                    .or(`from_employee_id.eq.${meId},to_employee_id.eq.${meId}`)
                    .order('created_at', { ascending: false })
                : nothing,
            ids.length > 0
                ? supabase.from('roster_asks').select('give_shift_id, take_shift_id, status')
                    .or(`give_shift_id.in.(${ids.join(',')}),take_shift_id.in.(${ids.join(',')})`)
                : nothing,
        ])

        const asks = mineRes.data || []
        setRequests(asks)
        setWeekAsks(weekRes.data || [])

        // Only the ones the week does not already have. Nothing is fetched at
        // all on a week where every request happens to be about it, which is
        // most weeks.
        const missing = shiftIdsOf(asks).filter(id => !ids.includes(id))
        if (missing.length === 0) { setAskShifts([]); return }

        // As it went out, the same as the week, so a manager's card says
        // nothing an employee's could not, and a shift changed since is still
        // there to say what the request is about.
        const { data: rows } = await supabase.from('roster_published')
            .select('id, employee_id, shift_date, starts_at, ends_at, break_minutes')
            .in('id', missing)
            .not('published_at', 'is', null)
        setAskShifts(rows || [])
    }

    useEffect(() => {
        let live = true

        async function load() {
            setError('')

            // Which of the names on the roster is me. Everything else follows
            // from this, so nothing is fetched until it is answered.
            //
            // Through the colleagues view, not the employees table. That row
            // carries what they cost per hour and whatever a manager wrote in
            // Notes, and since 1 October staff cannot read it at all.
            const { data: myId, error: idErr } = await supabase.rpc('get_my_employee_id')
            const { data: mine, error: meErr } = myId
                ? await supabase
                    .from('roster_colleagues')
                    .select('id, restaurant_id, full_name, position_id')
                    .eq('id', myId)
                    .maybeSingle()
                : { data: null, error: idErr }

            if (!live) return
            if (meErr) { setError(friendlyError(meErr)); setReady(true); return }
            if (!mine) { setMe(null); setReady(true); return }
            setMe(mine)

            const from = dates[0]
            const to = dates[6]

            const [
                shiftRes, mateRes, noteRes, diaryRes, awayRes, restRes, eventRes, nearRes, offRes,
            ] = await Promise.all([
                // The week as it went out, at their own restaurant.
                //
                // roster_published rather than the table. Changing a shift
                // after the week went out takes it back to a draft, and a
                // draft is not theirs to read, so the shift used to vanish
                // from here until the week was published again. The view
                // gives it as it was when it went out, and never gives a
                // draft, which the table hands a manager: a store manager on
                // the roster saw next week's draft as though it had gone out.
                //
                // Published and their own restaurant are said here as well as
                // in the view, so the page does not lean on how the view is
                // written, and because a super admin's view is every
                // restaurant's.
                //
                // The columns the week shows and nothing else, the same as
                // every other read staff make. The note is a manager's word
                // to the person on the shift, and the view gives it to them
                // on their own shifts and to nobody else.
                supabase.from('roster_published')
                    .select('id, employee_id, shift_date, starts_at, ends_at, break_minutes, note')
                    .eq('restaurant_id', mine.restaurant_id)
                    .not('published_at', 'is', null)
                    .gte('shift_date', from).lte('shift_date', to)
                    .order('shift_date').order('starts_at'),
                supabase.from('roster_colleagues').select('*')
                    .eq('restaurant_id', mine.restaurant_id)
                    .order('sort_order'),
                supabase.from('day_notes').select('*')
                    .eq('restaurant_id', mine.restaurant_id)
                    .gte('note_date', from).lte('note_date', to),
                // What is on: catering, meetings, promotions. This is where
                // somebody working a shift actually looks, so leaving it out of
                // here would mean the one person who has to make the catering
                // is the one person not told about it.
                //
                // No restaurant filter and no filter on who it is for. Both are
                // the scope, and the view reads it: a private entry belongs to
                // whoever wrote it and never comes back to anybody else.
                //
                // staff_diary rather than the table, for a manager too, since
                // nobody changes an entry here. It leaves out where each one
                // is on Google and who wrote it.
                supabase.from('staff_diary').select('*')
                    .lte('starts_on', to)
                    .or(`ends_on.gte.${from},and(ends_on.is.null,starts_on.gte.${from})`)
                    .order('starts_on'),
                // Who is away, with no word about why. That is the whole of
                // what the view hands over and the whole of what anybody here
                // needs: a day greyed out so you do not ask somebody who is in
                // Spain.
                supabase.from('roster_away').select('*')
                    .eq('restaurant_id', mine.restaurant_id)
                    .lte('starts_on', to).gte('ends_on', from),
                // The view rather than the table, which staff cannot read.
                // It is everything this page needs and nothing about money.
                supabase.from('staff_restaurants')
                    .select('opening_hours, break_rules, roster_rules, watch_city_events')
                    .eq('id', mine.restaurant_id).maybeSingle(),
                // What is on near us. Everybody working a concert night needs
                // to know it is happening, and this is the screen they open.
                supabase.from('events').select('*')
                    .lte('event_date', to)
                    .or(`ends_on.gte.${from},and(ends_on.is.null,event_date.gte.${from})`)
                    .order('event_time'),
                // The place without how it is set up, for a manager too,
                // since nothing here shows the feed or the page.
                supabase.from('restaurant_places')
                    .select(STAFF_PAIRING_COLUMNS)
                    .eq('restaurant_id', mine.restaurant_id)
                    .order('sort_order'),
                // My own requests, not week bound. What I asked for in March is
                // still the answer to "did I already ask about this".
                supabase.from('absences').select('*')
                    .eq('employee_id', mine.id)
                    .order('starts_on', { ascending: false })
                    .limit(30),
            ])

            if (!live) return
            if (shiftRes.error) { setError(friendlyError(shiftRes.error)); setReady(true); return }

            setShifts(shiftRes.data || [])
            setColleagues(mateRes.data || [])
            setDayNotes(noteRes.data || [])
            // Sorted here as well as by the policy. An employee has one
            // restaurant and the two answers agree for them today, but the
            // rule belongs in one place rather than in whichever screen
            // happened to need it. See atRestaurant.
            setDiary((diaryRes.data || []).filter(e => atRestaurant(e, mine.restaurant_id)))
            setAbsences(awayRes.data || [])
            setOpeningHours(restRes.data?.opening_hours || null)
            setBreakRules(restRes.data?.break_rules || null)
            setRosterRules(restRes.data?.roster_rules || null)
            // Everything but a cancelled night or one the feed stopped
            // listing, the same as the roster, and nothing rather than a
            // quiet week when the read failed. See rosterNearby and
            // nearbyRows.
            const near = rosterNearby(eventRes, nearRes, restRes.data)
            setNearbyOn(near.rows)
            setNearbyPlaces(near.places)
            setNearbyFailed(Boolean(near.failed))
            setMyTimeOff(offRes.data || [])
            setReady(true)

            // The asks, fetched after the week rather than beside it. Nobody is
            // waiting on this to read their own Tuesday.
            //
            // Two questions, and they are genuinely different. One is "what is
            // waiting on me", which has nothing to do with which week is on
            // screen: somebody gets an email about next Saturday, opens the Hub
            // on a Tuesday, and has to be able to answer it without first
            // working out which week to step to. The other is "has anybody
            // already asked about this shift", which is about this week only and
            // is what marks a cell so two people do not ask the same person
            // twice.
            // `mine` rather than the state, which React has not handed back
            // yet on this pass.
            if (!live) return
            await loadAsks(shiftRes.data || [], mine.id)
        }

        load()
        return () => { live = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, weekStart])

    const noteFor = d => dayNotes.find(n => n.note_date === d) || null
    const hoursOn = d => hoursForDate(openingHours, noteFor(d), d)
    const mateOf = id => colleagues.find(c => c.id === id) || null
    const nameOf = id => mateOf(id)?.full_name || 'Somebody'
    const colourOf = id => mateOf(id)?.position_colour || NO_COLOUR
    // How the day's hours differ from the weekday's own, for the violet mark.
    const changeOn = d => hoursChange(openingHours, noteFor(d), d)
    // Shut by a note, or a weekday marked closed every week that nothing has
    // opened for.
    const closedOn = d => !!noteFor(d)?.is_closed || (!hoursOn(d) && isClosedWeekday(openingHours, d))
    const awayOn = (id, d) => !!wholeDayOn(absences, id, d)

    // Hours somebody was given off after the week went out, that nobody has
    // picked up. The away view carries them, so this needs nothing anybody
    // below a manager is not already allowed to see.
    const freeShifts = openGaps(
        absences.map(a => ({ ...a, status: 'approved' })),
        shifts,
        dates,
    )

    const mineOn = d => shifts.filter(s => s.employee_id === me?.id && s.shift_date === d)
    const othersOn = d => shifts.filter(s => s.employee_id !== me?.id && s.shift_date === d)

    const weekHours = shifts
        .filter(s => s.employee_id === me?.id)
        .reduce((t, s) => t + shiftHours(s), 0)
    const daysOn = dates.filter(d => mineOn(d).length > 0).length

    // Everybody who was on the books this week, in the manager's own order.
    // Somebody who left in June is not a blank row on August's roster.
    const roster = sortEmployees(colleagues).filter(e => dates.some(d => isWorkingOn(e, d)))

    // RosterWeek takes positions as a list and looks the colour up. The staff
    // view never sees that table, so the list is rebuilt out of what the
    // colleagues view already carries rather than asking for it again.
    const positions = []
    for (const mate of colleagues) {
        if (mate.position_id && !positions.some(p => p.id === mate.position_id)) {
            positions.push({ id: mate.position_id, name: mate.position_name, colour: mate.position_colour })
        }
    }

    const rows = weekRows(roster, shifts, dates)
    const span = weekSpan(Object.fromEntries(dates.map(d => [d, hoursOn(d)])), shifts)

    // Everything about this week that is still going somewhere: mine, and
    // whichever shifts anybody else has asked about.
    const liveAsks = [...requests, ...weekAsks].filter(r => LIVE_STATES.includes(r.status))

    // This week's shifts first, then the ones fetched because a request points
    // at them. A card cannot say what it is about without the shift, so a
    // request from another week drew an empty card before these were fetched.
    const shiftById = id => shifts.find(s => s.id === id) || askShifts.find(s => s.id === id) || null

    // Everything with your name on either end, whichever end that is.
    //
    // Not only the live ones. A request that was turned down has to say so
    // somewhere, or the person who sent it goes on believing it is going
    // through and does not turn up. The only one left out is one you took back
    // yourself, since you already know about that.
    //
    // The two halves are treated differently and they have to be. **Anything
    // still going somewhere shows whatever week it is for**, because that is
    // the whole reason these are fetched by name rather than by week now.
    // **Anything already answered shows only while the shift is still to
    // come**, because otherwise every request either of us has ever been part
    // of piles up above the week for ever, and a list that long is a list
    // nobody reads, including the one line in it that mattered.
    //
    // An answered one whose shift cannot be read is left off too.
    // roster_published only gives the weeks this page opens and one more, so
    // a shift from before then is not there, and the card would be a name
    // and a word with nothing under it, for every request ever answered.
    const involving = requests.filter(r => {
        if (r.status === 'withdrawn') return false
        if (r.from_employee_id !== me?.id && r.to_employee_id !== me?.id) return false
        if (LIVE_STATES.includes(r.status)) return true
        const when = requestDate(r, shiftById)
        return !!when && when >= today
    })

    // After an answer: the sidebar's My shifts count follows it.
    async function reload() {
        await loadAsks(shifts)
        recountBadges()
    }

    async function reloadTimeOff() {
        if (!me) return
        const { data } = await supabase.from('absences').select('*')
            .eq('employee_id', me.id)
            .order('starts_on', { ascending: false })
            .limit(30)
        setMyTimeOff(data || [])
    }

    // Only while nobody has answered it. Once it has been decided it is a
    // record of what was decided, and the database refuses anything else.
    //
    // The refusal is a delete that matches nothing, which is not an error, so
    // the row is asked for back. A manager answering it after this page
    // loaded used to leave the page carrying on as if it had been cancelled.
    async function withdrawTimeOff(id) {
        const { data, error: err } = await supabase.from('absences').delete().eq('id', id).select('id')
        if (err) { setError(friendlyError(err)); return }
        if (!data?.length) setError('This request has already been answered, so it cannot be cancelled.')
        reloadTimeOff()
    }

    // A failed ask is said inside the dialog. The page's own line sits behind
    // it, where nobody holding the dialog open would see it.
    async function send(draft) {
        setSaving(true)
        setAskError('')
        // The row comes back because the mail goes out by id and there is no
        // other way for the browser to learn it.
        const { data, error: err } = await supabase.from('shift_requests').insert({
            ...draft,
            restaurant_id: me.restaurant_id,
            created_by: user.id,
        }).select('id').single()
        setSaving(false)
        if (err) { setAskError(friendlyError(err)); return }
        // Not awaited. Asking is the thing that had to happen and it has; the
        // mail is how the other person finds out, and it does not get to fail
        // the ask.
        emailTheShiftAsk(data?.id)
        setAsking(null)
        reload()
    }

    // Yes or no from the person asked. Nothing on the roster moves here: a
    // manager still has to approve it, because approving is what rewrites a
    // published week and staff cannot write one.
    async function answer(request, yes) {
        setSaving(true)
        const { error: err } = await supabase.from('shift_requests')
            .update({ status: yes ? 'accepted' : 'declined', answered_at: new Date().toISOString() })
            .eq('id', request.id)
        setSaving(false)
        if (err) { setError(friendlyError(err)); return }
        // Whoever asked hears either way, and a yes also reaches the managers,
        // because from here it is their turn and nothing has told them.
        emailTheShiftAnswer(request.id)
        reload()
    }

    async function withdraw(request) {
        setSaving(true)
        const { error: err } = await supabase.from('shift_requests')
            .update({ status: 'withdrawn' }).eq('id', request.id)
        setSaving(false)
        if (err) { setError(friendlyError(err)); return }
        reload()
    }

    // Opening a shift starts an ask. Your own goes out, somebody else's comes
    // in, and the dialog is the same one either way.
    function openShift(shift) {
        setAskError('')
        setAsking(shift.employee_id === me.id ? { mine: shift } : { theirs: shift })
    }

    if (!ready) {
        return <p className="text-sm text-muted">Loading...</p>
    }

    // The question of which name is theirs never got an answer, which is not
    // the same as the answer being nobody. Without this a dropped signal on a
    // phone read as an account not linked, and sent them to a manager to fix
    // a setup problem that was not there.
    if (error && !me) {
        return <ErrorBanner className="mb-4">{error}</ErrorBanner>
    }

    // Somebody with a login but no record on the team list. It happens the day
    // an account is made and before the manager joins it up, and a blank page
    // would leave them wondering which of the two is broken.
    if (!me) {
        // The card stays narrow inside a full width page, because it is a
        // paragraph and a paragraph the width of a monitor is unreadable. Its
        // own max-w goes on the card and nowhere else: two max-w classes on one
        // element and the winner is whichever Tailwind happens to emit last.
        return (
            <div className={`${card} p-6 max-w-md`}>
                <h2 className="font-serif text-lg font-bold text-gray-900 mb-2">
                    Not on the team list yet
                </h2>
                <p className="text-sm text-muted">
                    Your account is not linked to anyone on the roster yet, so there are no shifts to
                    show. Ask a manager to link it.
                </p>
            </div>
        )
    }

    return (
        // The same width as every other screen in the app, and through the same
        // component, so it moves when they move. This page was capped at 48rem
        // and was the only one that was, which read as a page that had not
        // finished loading rather than as a choice.
        <>
            <PageHeader title={view === 'mine' ? 'My shifts' : 'The week'} subtitle={me.full_name} />

            <ErrorBanner className="mb-4">{error}</ErrorBanner>
            <ErrorBanner className="mb-4">{nearbyFailed ? NEARBY_FAILED : null}</ErrorBanner>

            {/* Time off, the other thing somebody opens this page to do. At the
                top (his, 17 October), where asking for a day and seeing the
                answer are the first things on the screen rather than below a
                week of shifts. */}
            <TimeOffCard
                requests={myTimeOff}
                onAsk={() => setAskingOff(true)}
                onWithdraw={withdrawTimeOff}
                className="mb-4"
            />

            <div className={`${cardEdge} bg-white p-3 mb-4 flex flex-col sm:flex-row sm:items-center gap-3`}>
                <DateStepper
                    onBack={() => toWeek(addDays(weekStart, -7))}
                    onNext={() => toWeek(addDays(weekStart, 7))}
                    backDisabled={weekStart <= firstWeek}
                    nextDisabled={weekStart >= lastWeek}
                    backLabel="Previous week"
                    nextLabel="Next week"
                    weekStart={weekStart}
                    jump={(
                        <JumpButton
                            isCurrent={weekStart === weekStartOf(today)}
                            onClick={() => setWeekStart(weekStartOf(today))}
                        />
                    )}
                />

                <div className="flex items-center gap-4 sm:ml-auto">
                    <div>
                        <p className="font-serif text-xl font-bold text-gray-900 leading-none">
                            {fmtHours(weekHours)}
                        </p>
                        <p className="text-[0.625rem] text-muted uppercase tracking-wider mt-0.5">Hours</p>
                    </div>
                    <div>
                        <p className="font-serif text-xl font-bold text-gray-900 leading-none">{daysOn}</p>
                        <p className="text-[0.625rem] text-muted uppercase tracking-wider mt-0.5">
                            {daysOn === 1 ? 'Day' : 'Days'}
                        </p>
                    </div>
                </div>
            </div>

            <div className={`${segmentTrack} mb-4`} role="group" aria-label="Whose shifts">
                {[['mine', 'Mine'], ['everyone', 'Everyone']].map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => { setView(key); setPicked(null) }}
                        aria-pressed={view === key}
                        className={segmentButton(view === key)}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {/* Anything still going somewhere, above the week rather than on
                a page of its own. A request is about a shift, and the shift is
                right there, so a separate Requests screen would be a second
                place to look for the same thing. The band is only here when
                there is something in it. */}
            {involving.length > 0 && (
                <div className="space-y-2 mb-4">
                    {involving.map(r => (
                        <RequestCard
                            key={r.id}
                            request={r}
                            meId={me.id}
                            nameOf={nameOf}
                            shiftById={shiftById}
                            hoursOn={hoursOn}
                            changeOn={changeOn}
                            saving={saving}
                            dates={dates}
                            onAnswer={waitingOn(r, me.id, false) === 'answer' ? answer : null}
                            onWithdraw={canTakeBack(r, me.id) ? withdraw : null}
                            onGoToWeek={opensOn(requestDate(r, shiftById)) ? date => toWeek(weekStartOf(date)) : null}
                        />
                    ))}
                </div>
            )}

            {view === 'mine' ? (
                <MyWeek
                    dates={dates}
                    today={today}
                    mineOn={mineOn}
                    othersOn={othersOn}
                    noteFor={noteFor}
                    hoursOn={hoursOn}
                    changeOn={changeOn}
                    closedOn={closedOn}
                    nameOf={nameOf}
                    colourOf={colourOf}
                    onOpenShift={openShift}
                    asksOn={id => requestsOnShift(liveAsks, id)}
                />
            ) : (
                <>
                    {/* The table, above the width it needs. It is the manager's
                        own component in staff mode rather than a copy of it, so
                        the week everybody argues about is one object. */}
                    <div className="hidden lg:block">
                        <RosterWeek
                            staff
                            dates={dates}
                            employees={roster}
                            shifts={shifts}
                            positions={positions}
                            dayNotes={dayNotes}
                            nearby={nearbyOn}
                            nearbyPlaces={nearbyPlaces}
                            diary={diary}
                            onOpenDiary={entry => setViewingDiary(entry)}
                            openingHours={openingHours}
                            absences={absences}
                            today={today}
                            onOpenShift={openShift}
                            shiftMark={shift => (
                                requestsOnShift(liveAsks, shift.id).length > 0
                                    ? <span className="ml-1 text-accent-ink" title="Somebody has asked about this">*</span>
                                    : null
                            )}
                        />
                    </div>

                    {/* The wide roster above carries what is on in its own
                        rows, and the phone has no roster to carry it. Leaving
                        it out here would mean the one person who has to make
                        the catering is the one person never told about it, and
                        a phone is what they are holding. */}
                    <WhatIsOn diary={diary} nearby={nearbyOn} dates={dates} />

                    <div className="lg:hidden">
                        <div className={`${cardEdge} bg-white p-3`}>
                            <PresenceGrid
                                dates={dates}
                                rows={rows}
                                span={span}
                                colourOf={colourOf}
                                meId={me.id}
                                today={today}
                                isAway={awayOn}
                                isClosed={closedOn}
                                changeOn={changeOn}
                                hoursOn={hoursOn}
                                selected={picked}
                                onSelect={(employeeId, date) => setPicked(
                                    picked?.employeeId === employeeId && picked?.date === date
                                        ? null
                                        : { employeeId, date },
                                )}
                            />
                        </div>

                        {picked && (
                            <DayCard
                                picked={picked}
                                dates={dates}
                                shifts={shifts}
                                meId={me.id}
                                span={span}
                                nameOf={nameOf}
                                colourOf={colourOf}
                                hoursOn={hoursOn}
                                changeOn={changeOn}
                                closedOn={closedOn}
                                awayOn={awayOn}
                                onOpenShift={openShift}
                                asksOn={id => requestsOnShift(liveAsks, id)}
                            />
                        )}
                    </div>
                </>
            )}

            {/* Hours going spare this week, because somebody was given the day
                off after the roster was out. No name on them: what matters to
                anybody reading this is that Saturday evening is free, not whose
                it used to be. */}
            {freeShifts.length > 0 && (
                <Notice tone="good" className="mt-4">
                    <p className="font-semibold mb-1">
                        {freeShifts.length === 1
                            ? 'One shift is free this week'
                            : `${freeShifts.length} shifts are free this week`}
                    </p>
                    <ul className="text-xs text-green-800 space-y-0.5">
                        {freeShifts.map((g, i) => (
                            <li key={i}>
                                {dayName(g.date)} {shortDate(g.date)}, {shortTime(g.starts_at)} to {shortTime(g.ends_at)}
                            </li>
                        ))}
                    </ul>
                    <p className="text-xs text-green-800 mt-1.5">Ask a manager if you want one of them.</p>
                </Notice>
            )}

            {askingOff && (
                <TimeOffRequestDialog
                    me={me}
                    rules={rosterRules}
                    onClose={() => setAskingOff(false)}
                    onSaved={() => { setAskingOff(false); reloadTimeOff() }}
                />
            )}

            {asking && (
                <ShiftRequestDialog
                    mine={asking.mine}
                    theirs={asking.theirs}
                    meId={me.id}
                    weekShifts={shifts}
                    employees={roster}
                    absences={absences}
                    dayNotes={dayNotes}
                    openingHours={openingHours}
                    breakRules={breakRules}
                    saving={saving}
                    error={askError}
                    onSend={send}
                    onClose={() => setAsking(null)}
                />
            )}

            {dayNotes.some(n => n.message) && (
                <div className={`${card} p-4 mt-4`}>
                    {dayNotes.filter(n => n.message).map(n => (
                        <p key={n.id} className="text-sm text-gray-700">
                            <span className="font-semibold">{fullDate(n.note_date)}:</span> {n.message}
                        </p>
                    ))}
                </div>
            )}

            {/* No Edit inside it. Nobody on this screen can change a diary
                entry, and the modal says so by not offering. */}
            {viewingDiary && (
                <DiaryEntryModal
                    entry={viewingDiary}
                    restaurants={[]}
                    canEdit={false}
                    onClose={() => setViewingDiary(null)}
                />
            )}
        </>
    )
}

// Your own week, a day at a time.
//
// On a laptop the same list sits in one column and reads perfectly well, so
// there is nothing here a wide screen does differently. The one view that is
// the same shape everywhere.
function MyWeek({
    dates, today, mineOn, othersOn, noteFor, hoursOn, changeOn, closedOn, nameOf, colourOf, onOpenShift, asksOn,
}) {
    return (
        <div className="space-y-3">
            {dates.map((d, i) => {
                const note = noteFor(d)
                const hours = hoursOn(d)
                const change = changeOn(d)
                const working = mineOn(d)
                const others = othersOn(d)
                const isToday = d === today

                // Staff read this and nobody else, so it is the one screen
                // where a bank holiday has to be obvious without a legend: the
                // day is washed gold and named.
                const holiday = bankHolidayFor(d, note)

                return (
                    <div
                        key={d}
                        className={`${cardEdge} overflow-hidden ${
                            closedOn(d) ? 'bg-red-50' : working.length ? 'bg-white' : 'bg-gray-50'
                        }`}
                        style={holiday && !closedOn(d) ? { backgroundColor: BANK_HOLIDAY_WASH } : undefined}
                    >
                        <div className={`px-4 py-2 flex flex-wrap items-center justify-between gap-2 border-b ${
                            isToday ? 'bg-accent-light border-accent/30' : 'bg-white/60 border-border'
                        }`}>
                            <span className="font-semibold text-gray-900">
                                {DAY_NAMES[i]} {fullDate(d)}
                                {isToday && <span className={`${badge} bg-accent text-white ml-2`}>Today</span>}
                                {holiday && (
                                    <span
                                        className="ml-2 text-xs font-bold"
                                        style={{ color: BANK_HOLIDAY_INK }}
                                    >
                                        {holiday.name}
                                    </span>
                                )}
                            </span>
                            <DayHours hours={hours} change={change} closed={closedOn(d)} />
                        </div>

                        <div className="px-4 py-3">
                            {working.length === 0 ? (
                                <p className="text-sm text-muted">Not working.</p>
                            ) : working.map(s => (
                                <div key={s.id} className="mb-2 last:mb-0">
                                    <p className="text-lg font-bold text-gray-900">
                                        <ShiftTimes shift={s} hours={hours} touched={shiftTouchesChange(s, change)} />
                                    </p>
                                    <p className="text-xs text-muted">
                                        {fmtHours(shiftHours(s))} hours · {breakLabel(s.break_minutes)}
                                    </p>
                                    {/* The same note their phone calendar
                                        carries. Only ever their own: the
                                        view gives nobody a colleague's. */}
                                    {s.note && <p className="text-xs text-gray-600 mt-1">{s.note}</p>}
                                    <ChangeNote change={change} shift={s} />
                                    {/* On the shift rather than on a page of
                                        its own, because this is where somebody
                                        is standing when they realise they
                                        cannot do Wednesday. */}
                                    <div className="flex flex-wrap items-center gap-2 mt-2">
                                        <button
                                            type="button"
                                            onClick={() => onOpenShift(s)}
                                            className={rowButton('plain')}
                                        >
                                            Ask somebody to take this shift
                                        </button>
                                        {asksOn(s.id).length > 0 && (
                                            <span className={`${badge} bg-accent-light text-accent-ink`}>
                                                Asked
                                            </span>
                                        )}
                                    </div>
                                </div>
                            ))}

                            {note?.note && <p className="text-xs font-semibold text-red-700 mt-2">{note.note}</p>}

                            {/* Who else is on. Knowing who you are on with is
                                half of reading a roster, and it is the other
                                half of knowing who to ask. */}
                            {others.length > 0 && (
                                <div className="mt-3 pt-3 border-t border-border">
                                    <p className="text-[0.625rem] font-bold text-muted uppercase tracking-wider mb-1.5">
                                        Also working
                                    </p>
                                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                                        {others.map(s => (
                                            <button
                                                key={s.id}
                                                type="button"
                                                onClick={() => onOpenShift(s)}
                                                title={`Ask ${nameOf(s.employee_id)} for this shift`}
                                                className="inline-flex items-center gap-1.5 text-xs text-gray-700 rounded hover:bg-gray-50 px-1 -mx-1 py-0.5"
                                            >
                                                <span
                                                    className="w-1.5 h-4 rounded-full flex-shrink-0"
                                                    style={{ backgroundColor: colourOf(s.employee_id) }}
                                                />
                                                {nameOf(s.employee_id)}
                                                <span className="text-muted">
                                                    <ShiftTimes shift={s} hours={hours} touched={shiftTouchesChange(s, change)} />
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )
            })}
        </div>
    )
}

// A day with a different opening or closing time. A closed day is not one:
// it is red already and gets no violet.
const isChanged = change => Boolean(change && !change.closed && (change.opening || change.closing))

// The day's hours, in ink so it reads at a glance. On a day with different
// hours it goes violet with the diamond, and a closed day is red. The words
// never say what the hours normally are. The text sits in its own element, so
// a plain day is exactly "Open 09:00 to 21:00".
function DayHours({ hours, change, closed }) {
    if (closed) return <span className="text-sm font-semibold text-red-700">Restaurant closed</span>
    if (!hours) return null
    const text = `Open ${hours.open} to ${hours.close}`
    if (!isChanged(change)) return <span className="text-sm font-semibold text-gray-900">{text}</span>
    return (
        <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${changedHours.ink}`}>
            <ChangedHoursMark decorative />
            <span>{text}</span>
            <span className="sr-only">Different hours this day</span>
        </span>
    )
}

// A shift's times. The end that sits on the changed time is violet with the
// diamond, in place of nothing: the amber marks belong to the manager's roster.
// Untouched, it is the plain text, so nothing else about the line moves.
function ShiftTimes({ shift, hours, touched }) {
    const start = shortTime(shift.starts_at)
    const end = endLabel(shift, hours)
    if (!touched?.opening && !touched?.closing) return `${start} to ${end}`
    const mark = (on, text) => (on
        ? <span className={changedHours.mark}><ChangedHoursMark className="mr-0.5" />{text}</span>
        : text)
    return <>{mark(touched.opening, start)} to {mark(touched.closing, end)}</>
}

// The reminder under somebody's own shift, only when it sits on the changed
// time. The wording is shared with the other places that say it.
function ChangeNote({ change, shift }) {
    const words = shiftChangeNote(change, shiftTouchesChange(shift, change))
    if (!words) return null
    return (
        <p className={`text-xs font-semibold rounded border px-2 py-1 mt-1.5 break-words ${changedHours.note}`}>
            {words}
        </p>
    )
}

// What one square on the grid actually says.
//
// The grid is a shape and this is the sentence. It gives the exact times, says
// in words what the bar was showing, and lists everybody else on that day, which
// is the list you are really after: the square you tapped told you Majo finishes
// at three, and this tells you who else does.
function DayCard({
    picked, dates, shifts, meId, span, nameOf, colourOf, hoursOn, changeOn, closedOn, awayOn,
    onOpenShift, asksOn,
}) {
    const { employeeId, date } = picked
    const hours = hoursOn(date)
    const change = changeOn(date)
    const theirs = shifts.filter(s => s.employee_id === employeeId && s.shift_date === date)
    const rest = shifts.filter(s => s.employee_id !== employeeId && s.shift_date === date)
    const shape = dayShape(theirs, span)
    const free = freeEnds(theirs, span)
    const isMe = employeeId === meId

    return (
        <div className={`${cardEdge} bg-white p-4 mt-3`}>
            <p className="font-semibold text-gray-900">
                {isMe ? 'You' : nameOf(employeeId)}
                <span className="text-muted font-normal">
                    {' '}on {DAY_NAMES[dates.indexOf(date)]} {fullDate(date)}
                </span>
            </p>
            {/* A closed day says so in the sentence below, once. */}
            {!closedOn(date) && (
                <div className="mt-0.5">
                    <DayHours hours={hours} change={change} />
                </div>
            )}

            {/* Shut, but somebody is rostered anyway: say so above their
                shifts rather than hiding them, the same as the week view. */}
            {closedOn(date) && (
                <p className="text-sm text-red-700 mt-1">
                    {theirs.length > 0 ? 'The restaurant is closed this day.' : 'The restaurant is closed.'}
                </p>
            )}
            {theirs.length === 0 ? (closedOn(date) ? null : (
                <p className="text-sm text-muted mt-1">
                    {awayOn(employeeId, date) ? AWAY.label + ' all day.' : 'Not working. Free all day.'}
                </p>
            )) : (
                <>
                    {theirs.map(s => (
                        <div key={s.id} className="mt-1">
                            <p className="text-lg font-bold text-gray-900">
                                <ShiftTimes shift={s} hours={hours} touched={shiftTouchesChange(s, change)} />
                                <span className="text-xs font-normal text-muted ml-2 inline-block whitespace-nowrap">
                                    {fmtHours(shiftHours(s))} hours · {breakLabel(s.break_minutes)}
                                </span>
                            </p>
                            {/* Only on your own. Somebody else's shift is
                                theirs to check, and the mark on its time is
                                the whole of what you need to know. */}
                            {isMe && <ChangeNote change={change} shift={s} />}
                        </div>
                    ))}
                    {/* The half day, said out loud. It is the whole reason for
                        looking at somebody else's square. */}
                    {shape === 'early' && free.after && (
                        <p className="text-sm text-accent-ink font-semibold mt-1">
                            Free from {toTime(free.after.from)}.
                        </p>
                    )}
                    {shape === 'late' && free.before && (
                        <p className="text-sm text-accent-ink font-semibold mt-1">
                            Free until {toTime(free.before.to)}.
                        </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 mt-3">
                        {theirs.map(s => (
                            <button
                                key={s.id}
                                type="button"
                                onClick={() => onOpenShift(s)}
                                className={rowButton(isMe ? 'plain' : 'edit')}
                            >
                                {isMe ? 'Ask somebody to take this shift' : 'Ask for this shift'}
                            </button>
                        ))}
                        {theirs.some(s => asksOn(s.id).length > 0) && (
                            <span className={`${badge} bg-accent-light text-accent-ink`}>Asked</span>
                        )}
                    </div>
                </>
            )}

            {rest.length > 0 && (
                <div className="mt-3 pt-3 border-t border-border">
                    <p className="text-[0.625rem] font-bold text-muted uppercase tracking-wider mb-1.5">
                        Also working
                    </p>
                    <div className="space-y-1">
                        {rest.map(s => (
                            <p key={s.id} className="flex items-center gap-2 text-xs text-gray-700">
                                <span
                                    className="w-1.5 h-4 rounded-full flex-shrink-0"
                                    style={{ backgroundColor: colourOf(s.employee_id) }}
                                />
                                <span className="font-medium">
                                    {s.employee_id === meId ? 'You' : nameOf(s.employee_id)}
                                </span>
                                <span className="text-muted ml-auto">
                                    <ShiftTimes shift={s} hours={hours} touched={shiftTouchesChange(s, change)} />
                                </span>
                            </p>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}


// One ask, as it reads to whoever is looking at it.
//
// Two lines, because a request has two halves and either can be empty. The
// second line is missing on a plain cover, which is exactly what a plain cover
// is, and there was no need to invent a word for it.
function RequestCard({ request, meId, nameOf, shiftById, hoursOn, changeOn, dates, saving, onAnswer, onWithdraw, onGoToWeek }) {
    const who = id => (id === meId ? 'You' : nameOf(id))
    const state = stateOf(request.status)
    // A card is above a week it may have nothing to do with, and the date
    // on it is the only thing saying so. Answering works from here either
    // way, which is the point, but somebody deciding whether they can take
    // a Saturday usually wants to see what else they are on that week.
    const when = requestDate(request, shiftById)
    const elsewhere = when && !(dates || []).includes(when)

    const half = (shiftId, from, to, takerId) => {
        const shift = shiftById(shiftId)
        if (!shift) return null
        const whole = isWholeShift(shift, from, to)
        return {
            taker: who(takerId),
            date: shift.shift_date,
            owner: who(shift.employee_id),
            when: hoursWords(shift, from, to, hoursOn(shift.shift_date), isChanged(changeOn(shift.shift_date))),
            changed: isChanged(changeOn(shift.shift_date)),
            whole,
        }
    }

    const halves = [
        half(request.give_shift_id, request.give_from, request.give_to, request.to_employee_id),
        half(request.take_shift_id, request.take_from, request.take_to, request.from_employee_id),
    ].filter(Boolean)

    const mineToAnswer = !!onAnswer

    return (
        <div className={`${cardEdge} p-3 ${mineToAnswer ? 'bg-accent-light' : 'bg-white'}`}>
            <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="text-sm font-semibold text-gray-900">
                    {who(request.from_employee_id)} asked {who(request.to_employee_id)}
                </span>
                <span className={`${badge} ${
                    state.tone === 'yes' ? 'bg-green-100 text-green-800'
                        : state.tone === 'no' ? 'bg-gray-200 text-gray-700'
                            : 'bg-amber-100 text-amber-800'
                }`}>
                    {state.label}
                </span>
            </div>

            {halves.map(part => (
                <p key={part.date + part.when} className="text-sm text-gray-800">
                    <span className="font-medium">{part.taker}</span>
                    {' take'}{part.taker === 'You' ? '' : 's'}{' '}
                    {DAY_NAMES[new Date(part.date + 'T00:00:00').getDay()]} {shortDate(part.date)},{' '}
                    {part.changed && <ChangedHoursMark decorative className={changedHours.ink} />} {part.when}
                    {!part.whole && <span className="text-muted"> (part of it)</span>}
                </p>
            ))}

            {halves.length === 1 && (
                <p className="text-xs text-muted mt-0.5">No shift in return.</p>
            )}

            {request.message && (
                <p className="text-sm text-gray-600 mt-2 italic">{request.message}</p>
            )}

            {elsewhere && (
                <p className="text-xs text-muted mt-2">
                    Not this week.
                    {onGoToWeek && (
                        <>
                            {' '}
                            <button
                                type="button"
                                onClick={() => onGoToWeek(when)}
                                className="underline font-medium text-accent-ink"
                            >
                                Open that week
                            </button>
                        </>
                    )}
                </p>
            )}

            <div className="flex flex-wrap gap-2 mt-3">
                {onAnswer && (
                    <>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => onAnswer(request, true)}
                            className={rowButton('good')}
                        >
                            Yes, I will take it
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => onAnswer(request, false)}
                            className={rowButton('danger')}
                        >
                            No
                        </button>
                    </>
                )}
                {onWithdraw && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => onWithdraw(request)}
                        className={rowButton('plain')}
                    >
                        Cancel request
                    </button>
                )}
            </div>

            {request.status === 'accepted' && (
                <p className="text-xs text-muted mt-2">
                    Agreed. It changes the roster once a manager approves it.
                </p>
            )}
        </div>
    )
}
