import { useState, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { useRestaurant } from '@/context/restaurant'
import { useAuth } from '@/context/auth'
import { useConfirm } from '@/context/confirm'
import { friendlyError } from '@/lib/errors'
import { can, RESTAURANT_CONFIG } from '@/lib/access'
import { todayISO, weekStartOf, weekDates, addDays, shortDate, weekMonthLabel, DAY_NAMES, dayName } from '@/lib/dates'
import { rosterNearby, NEARBY_FAILED, rowsOn, PAIRING_COLUMNS } from '@/lib/nearby'
import { fmtMoney } from '@/lib/format'
import { primaryButton, secondaryButton, cardEdge, cardHeader, badge, segmentTrack, segmentButton, changedHours } from '@/lib/controlStyles'
import JumpButton from '@/components/ui/JumpButton'
import DateStepper from '@/components/ui/DateStepper'
import {
    onTheRoster, whoCanWorkOn, nextSortOrder, employeeProblem, employeeNote, employeeRow, EMPTY_EMPLOYEE,
} from '@/lib/team'
import { fullDayRun, fullDayWords, closedTheNightBefore } from '@/lib/workRun'
import {
    hoursForDate, hoursChange, openingHoursComplete, totals, publishState, findOverlaps, fmtHours, shortTime, breakFor, shiftHours, publishQuestion,
} from '@/lib/roster'
import { checkWeek, findingsByEmployee, aboutThisWeek, overlapFindings } from '@/lib/workRules'
import { openGaps, cannotAnswer } from '@/lib/timeOff'
import { emailTheAnswer, emailTheShiftDecision } from '@/lib/rosterMail'
import { absenceRange } from '@/lib/absences'
import { saveHolidayHours } from '@/lib/holidayHours'
import TimeOffDeskModal from '@/components/roster/TimeOffDeskModal'
import { writesFor, requestsOnShift, shiftIdsOf, windowsFit, LIVE_STATES } from '@/lib/shiftRequests'
import RosterDay from '@/components/roster/RosterDay'
import ChangedHoursMark from '@/components/roster/ChangedHoursMark'
import RosterWeek from '@/components/roster/RosterWeek'
import ShareWeekButton from '@/components/roster/ShareWeekButton'
import OpeningHoursModal from '@/components/settings/OpeningHoursModal'
import SpecialDaysModal from '@/components/settings/SpecialDaysModal'
import BreakRulesModal from '@/components/settings/BreakRulesModal'
import RosterRulesModal from '@/components/settings/RosterRulesModal'
import ShiftDialog from '@/components/roster/ShiftDialog'
import TimeOffDialog from '@/components/roster/TimeOffDialog'
import WeeklyExtrasModal from '@/components/roster/WeeklyExtrasModal'
import WeekExtrasModal from '@/components/roster/WeekExtrasModal'
import RequestDeskModal from '@/components/roster/RequestDeskModal'
import DayNoteDialog from '@/components/roster/DayNoteDialog'
import Modal from '@/components/ui/Modal'
import EmployeeForm from '@/components/team/EmployeeForm'
import ErrorBanner from '@/components/ui/ErrorBanner'
import FoldingList from '@/components/roster/FoldingList'
import Notice from '@/components/ui/Notice'
import PageHeader from '@/components/ui/PageHeader'
import FeedTrouble from '@/components/nearby/FeedTrouble'
import { atRestaurant, canChangeEntry } from '@/lib/diary'
import DiaryDialog from '@/components/diary/DiaryDialog'
import DiaryEntryModal from '@/components/diary/DiaryEntryModal'
import { useRecountBadges } from '@/context/badges'

// Building the week.
//
// A day at a time, because that is how a roster is actually built: you think
// about Thursday, not about the whole week at once. The week summary that goes
// out to the staff is a separate view of the same shifts.
//
// A week is a draft until it is published, and publishing is a week at a time,
// never a shift on its own. Half a roster going out is worse than none.
export default function RosterPage() {
    const recountBadges = useRecountBadges()
    const { activeRestaurant } = useRestaurant()
    const { user } = useAuth()
    const confirm = useConfirm()
    // These are the restaurant's settings, shown to the same people who get
    // Restaurant settings (a store manager or a super admin), which is why
    // Special days sits with them. The ones kept on the restaurant row only
    // ever refused an owner, with a message about a setting that could not be
    // found.
    const configures = can(user, RESTAURANT_CONFIG)

    const [employees, setEmployees] = useState([])
    const [positions, setPositions] = useState([])
    const [shifts, setShifts] = useState([])
    const [dayNotes, setDayNotes] = useState([])
    const [absences, setAbsences] = useState([])
    // What holiday pays, by restaurant and week, so one week's figures can never
    // be shown or typed over on another. Null is a week that could not be read.
    const [holidays, setHolidays] = useState({})
    // The same, up to the moment, for whatever has to read it straight after a
    // save and cannot wait for the screen to be drawn again.
    const holidaysNow = useRef({})
    // The last save of holiday hours, done or on its way, how many there have
    // been, how many are still going, and how many were refused.
    const hoursSaving = useRef(Promise.resolve())
    const hoursWrites = useRef({ made: 0, going: 0, refused: 0 })
    // A request somebody is waiting on, with all of their shifts inside its
    // dates rather than only this week's, because a holiday does not stop on a
    // Saturday any more than a rest does.
    const [answering, setAnswering] = useState(null)
    const [savingOff, setSavingOff] = useState(false)
    // Everything waiting, whatever week it is for. The count on the menu is
    // restaurant wide, so a strip that only knew about this week left you with
    // a number and nowhere to click.
    const [allWaiting, setAllWaiting] = useState([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    const [weekStart, setWeekStart] = useState(weekStartOf(todayISO()))
    const [dayIndex, setDayIndex] = useState(() => new Date(todayISO() + 'T00:00:00').getDay())
    const [editingShift, setEditingShift] = useState(null)
    const [editingDay, setEditingDay] = useState(null)
    const [nearbyOn, setNearbyOn] = useState([])
    // Kept apart from the listings so a place with nothing on this week still
    // draws its row. See ownRows.
    const [nearbyPlaces, setNearbyPlaces] = useState([])
    // The pairings themselves, for saying when a feed has stopped answering.
    const [nearbyPairings, setNearbyPairings] = useState([])
    // Whether the events nearby could not be read. Its own line rather than
    // the page's error, which every save clears and the next failure writes
    // over, and then the week has no Arena row and nothing saying why.
    const [nearbyFailed, setNearbyFailed] = useState(false)
    const [diary, setDiary] = useState([])
    const [restaurants, setRestaurants] = useState([])
    const [editingDiary, setEditingDiary] = useState(null)
    const [viewingDiary, setViewingDiary] = useState(null)
    const [weekExtrasOpen, setWeekExtrasOpen] = useState(false)
    const [priorHours, setPriorHours] = useState({})
    // The week either side. Only the rest checks read it: a break between two
    // shifts does not stop on a Saturday night, so they cannot be worked out
    // from seven days alone.
    const [nearbyShifts, setNearbyShifts] = useState([])
    // What two people have agreed between them and are waiting on.
    const [requests, setRequests] = useState([])
    // The shifts those requests name where they are not in the week on screen.
    // Kept out of `shifts` deliberately: the week is the week, and a swap for a
    // fortnight's time is not part of it. These are only so the desk can say
    // what a request is about and which week to open to deal with it.
    const [otherShifts, setOtherShifts] = useState([])
    const [deskOpen, setDeskOpen] = useState(false)
    // The week, not the day.
    //
    // The day was the default because the roster is built a day at a time: you
    // think about Thursday, not about the whole week at once. That is true
    // while you are building it and wrong every other time you open the page,
    // which is to look something up. His call, 20 September.
    const [view, setView] = useState('week')
    const [settingsOpen, setSettingsOpen] = useState(null)
    // The time off form, and what it opens on: nothing from the button above
    // the week, a person and a day from the shift form, or one piece of time
    // off tapped on the roster (his, 17 October).
    const [timeOff, setTimeOff] = useState(null)
    const [addingPerson, setAddingPerson] = useState(false)
    const [personForm, setPersonForm] = useState(EMPTY_EMPLOYEE)

    const today = todayISO()
    const restaurantId = activeRestaurant?.id
    const dates = weekDates(weekStart)
    const date = dates[dayIndex]
    const holidayKey = `${restaurantId}|${weekStart}`
    const holidayRows = holidays[holidayKey] || null
    const holidaysFailed = holidays[holidayKey] === null

    // The asks. Nothing about the roster waits on them, so they are fetched on
    // their own and a failure here leaves the week on screen rather than
    // taking it down.
    //
    // Two questions, and only one of them is about this week.
    //
    // **Everything still going somewhere, whatever week it is for.** Two people
    // agreeing a swap for a fortnight's time were invisible from every week but
    // that one, so the count on the menu said there was something to approve and
    // the roster in front of you said there was not. Time off was fixed this way
    // in the same place and the swaps were missed.
    //
    // **Everything about this week's shifts, whatever its state.** That half is
    // genuinely week shaped: it is what marks a cell as already asked about.
    //
    // The restaurant filter is belt and braces. A policy already keeps this to
    // your own, and saying it here means a bug in a policy cannot quietly widen
    // what a manager is looking at.
    async function loadRequests(weekShifts) {
        const ids = (weekShifts || []).map(s => s.id)
        const wanted = [
            `status.in.(${LIVE_STATES.join(',')})`,
            ...(ids.length > 0
                ? [`give_shift_id.in.(${ids.join(',')})`, `take_shift_id.in.(${ids.join(',')})`]
                : []),
        ]

        const { data } = await supabase.from('shift_requests').select('*')
            .eq('restaurant_id', restaurantId)
            .or(wanted.join(','))
            .order('created_at', { ascending: false })

        const asks = data || []
        setRequests(asks)

        // The shifts those requests name, where the week does not already have
        // them. Without these the desk can count a swap it cannot describe.
        const missing = shiftIdsOf(asks).filter(id => !ids.includes(id))
        if (missing.length === 0) { setOtherShifts([]); return }

        const { data: rows } = await supabase.from('roster_shifts')
            .select('id, employee_id, shift_date, starts_at, ends_at, break_minutes')
            .in('id', missing)
        setOtherShifts(rows || [])
    }

    useEffect(() => {
        if (!restaurantId) return
        load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restaurantId, weekStart])

    function keepHolidays(change) {
        holidaysNow.current = change(holidaysNow.current)
        setHolidays(holidaysNow.current)
    }

    // What each person's holiday pays in the week on screen.
    const readHolidayHours = () => supabase.from('holiday_hours').select('employee_id, week_start, hours')
        .eq('restaurant_id', restaurantId)
        .eq('week_start', weekStart)

    // quiet means fetch again without blanking the screen.
    //
    // Adding a shift used to throw you back to the top of the page, and the
    // reason was here rather than anywhere near the scroll. Refetching set
    // loading, loading swapped the whole grid for a one line "Loading..."
    // paragraph, the page collapsed to a few hundred pixels, and the browser
    // clamped the scroll to the top of what was left. The content came back a
    // moment later and the position did not.
    //
    // So the full loading state is only for the first arrival, when there is
    // genuinely nothing to look at. Everything after it swaps the data
    // underneath what is already on screen.
    async function load({ quiet = false } = {}) {
        // A quiet load follows something done here, which the sidebar's
        // Roster count may have to follow too.
        if (quiet) recountBadges()
        if (!quiet) setLoading(true)
        setError('')

        // A save still going may land after this reading, and so would one made
        // while the rest of the week is coming in.
        let seen = hoursWrites.current.going ? -1 : hoursWrites.current.made

        const [
            empRes, posRes, shiftRes, noteRes, eventRes, nearRes, diaryRes, placeRes, offRes, askRes, paidRes,
        ] = await Promise.all([
            supabase.from('employees').select('*').eq('restaurant_id', restaurantId),
            supabase.from('positions').select('*').eq('restaurant_id', restaurantId).order('sort_order'),
            supabase.from('roster_shifts').select('*')
                .eq('restaurant_id', restaurantId)
                .gte('shift_date', addDays(weekStart, -7)).lte('shift_date', addDays(weekStart, 13)),
            supabase.from('day_notes').select('*')
                .eq('restaurant_id', restaurantId)
                .gte('note_date', weekStart).lte('note_date', addDays(weekStart, 6)),
            // What is on near us. A concert at half six is the reason half the
            // week is rostered the way it is, so it belongs on the grid rather
            // than in somebody's head.
            //
            // Everything in the window, sorted out below rather than in the
            // query. This used to ask with no restaurant test at all, so Dun
            // Laoghaire got the Arena listings Point Campus had synced, forty
            // minutes away and nothing to do with its week. What decides now is
            // which places this restaurant is near, and that is one list read
            // once rather than a clause repeated on four screens.
            //
            // Overlapping the week rather than starting in it, the same as the
            // diary below: a market that began last Thursday still covers
            // Monday and a date range on event_date alone would miss it.
            supabase.from('events').select('*')
                .lte('event_date', addDays(weekStart, 6))
                .or(`ends_on.gte.${weekStart},and(ends_on.is.null,event_date.gte.${weekStart})`)
                .order('event_time'),
            supabase.from('restaurant_places')
                .select(PAIRING_COLUMNS)
                .eq('restaurant_id', restaurantId)
                .order('sort_order'),
            // The diary: catering, meetings, promotions. Overlapping the
            // week rather than starting in it, the same reason the absences
            // below are asked for that way: a discount week that began last
            // Thursday still covers Monday.
            //
            // No restaurant clause on the query, and that part was right: a
            // group wide promotion carries no restaurant at all and a clause
            // would drop it. What was missing is the sort afterwards. The
            // policy answers whether you may read an entry, which is not the
            // same question as whether it belongs to the restaurant you have
            // switched to, and for a super admin the two answers differ. See
            // atRestaurant.
            supabase.from('diary_entries').select('*')
                .lte('starts_on', addDays(weekStart, 6))
                .or(`ends_on.gte.${weekStart},and(ends_on.is.null,starts_on.gte.${weekStart})`)
                .order('starts_on'),
            // For the diary dialog, which has to name every restaurant an entry
            // could be put on rather than only the one whose week is open.
            supabase.from('restaurants').select('id, name, google_calendar_id, sort_order')
                .eq('is_active', true).order('sort_order'),
            // Anything overlapping the week, which is not the same as anything
            // starting in it. A fortnight off that began last Thursday still
            // covers Monday and would be missed by a date range on starts_on.
            supabase.from('absences').select('*')
                .eq('restaurant_id', restaurantId)
                .lte('starts_on', addDays(weekStart, 6)).gte('ends_on', weekStart),
            // Not week bound. A holiday asked for in October is waiting on an
            // answer whatever week happens to be on screen.
            supabase.from('absences').select('*')
                .eq('restaurant_id', restaurantId)
                .eq('status', 'requested')
                .order('created_at'),
            readHolidayHours(),
        ])

        // Read again once the saves are in, so older figures are never put back
        // over newer ones.
        let paid = paidRes
        while (seen !== hoursWrites.current.made) {
            await hoursSaving.current
            seen = hoursWrites.current.made
            paid = await readHolidayHours()
        }

        if (empRes.error) { setError(friendlyError(empRes.error)); setLoading(false); return }
        if (shiftRes.error) { setError(friendlyError(shiftRes.error)); setLoading(false); return }

        setEmployees(empRes.data || [])
        setPositions(posRes.data || [])
        // Three weeks came back and only the middle one is the roster. The
        // other two are here so a break can be measured across the join.
        const fetched = shiftRes.data || []
        const weekLast = addDays(weekStart, 6)
        setShifts(fetched.filter(s => s.shift_date >= weekStart && s.shift_date <= weekLast))
        setNearbyShifts(fetched.filter(s => s.shift_date < weekStart || s.shift_date > weekLast))
        loadRequests(fetched.filter(s => s.shift_date >= weekStart && s.shift_date <= weekLast))
        setDayNotes(noteRes.data || [])
        // One pass, so the roster and the calendar cannot disagree about which
        // listing belongs to which shop. See lib/nearby. A cancelled night
        // comes off here, the way a cancelled diary job does, and a read that
        // failed draws no Arena row rather than a quiet one.
        const near = rosterNearby(eventRes, nearRes, activeRestaurant)
        setNearbyOn(near.rows)
        setNearbyPlaces(near.places)
        setNearbyPairings(near.pairings)
        setNearbyFailed(Boolean(near.failed))
        setDiary((diaryRes.data || []).filter(e => atRestaurant(e, restaurantId)))
        setRestaurants(placeRes.data || [])
        setAbsences(offRes.data || [])
        setAllWaiting(askRes.data || [])
        keepHolidays(was => ({
            ...was, [`${restaurantId}|${weekStart}`]: paid.error ? null : paid.data || [],
        }))
        if (paid.error) {
            setError(`The holiday hours could not be read, so none can be typed or shared. ${friendlyError(paid.error)}`)
        }
        setLoading(false)

        // The weeks behind this one, for the forty eight hour average. It is an
        // average over four months rather than a ceiling on any one week, so
        // there is no way to check it without looking back. Fetched after the
        // screen has drawn, because nothing on it waits for this.
        const rules = { ...activeRestaurant?.roster_rules }
        if (rules?.maxWeek?.on) {
            const back = addDays(weekStart, -7 * (rules.maxWeek.lookbackWeeks || 17))
            const { data } = await supabase.from('roster_shifts')
                .select('employee_id, shift_date, starts_at, ends_at')
                .eq('restaurant_id', restaurantId)
                .gte('shift_date', back).lt('shift_date', weekStart)

            const byPerson = {}
            for (const s of data || []) {
                const week = weekStartOf(s.shift_date)
                if (!byPerson[s.employee_id]) byPerson[s.employee_id] = {}
                byPerson[s.employee_id][week] = (byPerson[s.employee_id][week] || 0) + shiftHours(s)
            }
            setPriorHours(Object.fromEntries(
                Object.entries(byPerson).map(([id, weeks]) => [id, Object.values(weeks)]),
            ))
        } else {
            setPriorHours({})
        }
    }

    // The people working that week, and anybody else with a shift in it. See
    // onTheRoster: a shift after somebody's last day used to have no row, so it
    // counted in every total and nobody could open it. The checks below say
    // what is wrong with it.
    const roster = onTheRoster(employees, dates, shifts)

    const employeesById = Object.fromEntries(employees.map(e => [e.id, e]))
    // Whoever is signed in, as somebody on the team list, when they are on it.
    // A store manager on the roster does not answer their own time off. See
    // cannotAnswer.
    const meEmployeeId = employees.find(e => e.user_id && e.user_id === user?.id)?.id || null
    const noteFor = d => dayNotes.find(n => n.note_date === d) || null
    const hoursOn = d => hoursForDate(activeRestaurant?.opening_hours, noteFor(d), d)

    // Time off nobody has answered, and hours a freed day left behind that
    // nobody has picked up. Both are read off the absences themselves, so
    // neither can go stale and there is nothing to tick off.
    const timeOffWaiting = allWaiting
    const gaps = openGaps(absences, shifts, dates)
    const dayShifts = shifts.filter(s => s.shift_date === date)
    const dayHours = hoursForDate(activeRestaurant?.opening_hours, noteFor(date), date)
    // Whether the day opens or closes at other than the weekday's own time, for
    // the marks on the tabs, the day heading and the shifts.
    const changeOn = d => hoursChange(activeRestaurant?.opening_hours, noteFor(d), d)
    const dayChange = changeOn(date)
    const dayChanged = Boolean(dayChange.opening || dayChange.closing)
    // The hours in as few characters as will do, for a tab on a phone: 9-23,
    // or 9:30-22:30 when there are minutes in it.
    const tabTime = t => shortTime(t).replace(/^0/, '').replace(/:00$/, '')

    const week = totals(shifts, employeesById)
    const day = totals(dayShifts, employeesById)

    // How much of the week each person already has.
    //
    // The day view showed their hours for that day, which the shift block
    // beside it is already saying. What you actually want while placing one is
    // how much they have had this week, because that is the number you are
    // trying not to overshoot.
    const weekHoursByEmployee = {}
    for (const s of shifts) {
        weekHoursByEmployee[s.employee_id] = (weekHoursByEmployee[s.employee_id] || 0) + shiftHours(s)
    }

    // Who closed the night before, and the whole of what they did yesterday.
    //
    // The row says only that they closed. The hover says the shift, because
    // "closed last night" is a different weight of fact depending on whether it
    // was four hours or twelve, and that is the bit you want before deciding to
    // open them this morning.
    //
    // Both lists, because the day before the first day of the week is in the
    // week before, which is why those are fetched at all.
    const closedLastNight = closedTheNightBefore([...shifts, ...nearbyShifts], date, hoursOn)
    // How many full days in a row each of them is on, said as a finding rather
    // than as another line under their name.
    //
    // A finding because that is what the triangle already opens, so this
    // arrives with the fold, the count on the badge and the banner for nothing.
    // Both shift lists, since a run that started last week is in the week
    // before, and hoursOn because a full day means open to close.
    const fullDayNotes = []
    for (const e of roster) {
        const words = fullDayWords(
            fullDayRun([...shifts, ...nearbyShifts], e.id, date, { hoursFor: hoursOn }),
        )
        if (words) {
            fullDayNotes.push({
                level: 'warn', kind: 'fullDayRun', employeeId: e.id, name: e.full_name, text: words,
            })
        }
    }

    const state = publishState(shifts)
    const clashes = findOverlaps(shifts)

    // Opening a request fetches every shift of theirs inside its dates, not
    // just this week's. A fortnight off crosses two weeks and the roster only
    // ever holds one.
    async function openTimeOff(request) {
        const { data } = await supabase.from('roster_shifts').select('*')
            .eq('employee_id', request.employee_id)
            .gte('shift_date', request.starts_on).lte('shift_date', request.ends_on)
            .order('shift_date').order('starts_at')
        setAnswering({ request, shifts: data || [] })
    }

    // Telling them the answer, by email, with the record attached.
    //
    // After the save and never awaited. An answer that is written down is
    // written down, and a mail server having a bad morning is not a reason to
    // hold a manager on a spinner or to make them wonder whether it went
    // through.
    function told(request, status, cleared) {
        emailTheAnswer({
            absence: { ...request, status, decided_at: new Date().toISOString() },
            employeeName: employeesById[request.employee_id]?.full_name || 'Somebody',
            restaurant: activeRestaurant,
            answeredBy: user?.full_name || '',
            cleared,
        })
    }

    // Answering a request, in one call to the database.
    //
    // It was two from here: take the shifts off, then mark the request. If
    // they had taken the request back after this page loaded, the second
    // write matched nothing and said nothing, so the shifts were gone with no
    // record of what they were. Two managers answering the same request was
    // last write wins, and a no could quietly become a yes.
    //
    // answer_time_off locks the request, refuses one that is no longer
    // waiting, and takes the shifts off and writes the answer together or not
    // at all. Approving with shifts to clear writes down what they were, so the
    // week can go on asking for cover until somebody is on them.
    async function answerTimeOff(request, answer, clearing = []) {
        setError('')
        // The strip does not offer it, and the database refuses it too.
        if (cannotAnswer(request, meEmployeeId, user?.role)) {
            setError('You cannot answer your own request. An owner has to.')
            return
        }

        setSavingOff(true)

        const { data, error: err } = await supabase.rpc('answer_time_off', {
            request_id: request.id,
            answer,
            clear_shift_ids: clearing.map(s => s.id),
        })

        setSavingOff(false)
        setAnswering(null)
        load({ quiet: true })
        // After load, which clears the message as it starts. Answered by
        // somebody else or taken back is the usual reason, and the list it
        // came from is out of date either way.
        if (err) { setError(friendlyError(err)); return }

        told(request, answer, data?.cleared_shifts || [])
    }

    const approveTimeOff = (request, clearing) => answerTimeOff(request, 'approved', clearing)
    const declineTimeOff = request => answerTimeOff(request, 'declined')

    const findings = checkWeek({
        shifts,
        employees: roster,
        weekDates: dates,
        rules: activeRestaurant?.roster_rules,
        priorHoursByEmployee: priorHours,
        absences,
        nearbyShifts,
    })
    const blocks = findings.filter(f => f.level === 'block')
    const warnings = findings.filter(f => f.level === 'warn')

    // The same findings again, filed under the person they are about, so the
    // grid can put them on the row rather than leaving them in a banner you
    // have scrolled past. Double bookings join them here and only here: they
    // already have their own line above, and saying it twice in the same place
    // would read as two problems.
    //
    // Paperwork does not come down here. A permit or a food safety certificate
    // is a standing fact about the person, the same on Monday as on Friday, and
    // it stays in the banner at the top. Beside a name on a row of shifts it
    // made the row's warning mean two things at once, so a number beside
    // somebody had to be opened to find out whether the week was wrong or the
    // filing was.
    const alerts = findingsByEmployee([
        ...aboutThisWeek(findings), ...overlapFindings(clashes, employeesById), ...fullDayNotes,
    ])

    // Two people have agreed it and it is waiting on somebody to say yes.
    // Every week, not this one, which is what the count on the menu has always
    // meant and what the button beside it did not.
    const agreed = requests.filter(r => r.status === 'accepted')

    // The same checks, run against a week that does not exist yet. It is how
    // the desk can say what a swap would break rather than finding out after.
    const checkShifts = list => checkWeek({
        shifts: list,
        employees: roster,
        weekDates: dates,
        rules: activeRestaurant?.roster_rules,
        priorHoursByEmployee: priorHours,
        absences,
        nearbyShifts,
    })

    // Saying yes, and it is the only thing in the app that rewrites a week
    // that has already gone out.
    //
    // published_at is left exactly as it was on purpose. The swap is the roster
    // now, and dropping the week back to a draft would tell everybody the thing
    // they just agreed had been undone.
    async function approveRequest(request) {
        setError('')
        // The desk does not offer Approve for this, and this is the last
        // place to stop it: the writes below keep whatever sits either side of
        // the hours named, so hours outside the shift would be hours invented.
        if (!windowsFit(request, id => shifts.find(s => s.id === id) || null)) {
            setError('The hours asked for are no longer within the shift, so this cannot be approved.')
            return
        }

        setSaving(true)
        const plan = writesFor(request, shifts, activeRestaurant?.break_rules)
        // The writes go one at a time, so a refusal can come after some of
        // them have landed. Fetching again shows the week as it now is rather
        // than as it was planned. The message is set after, because load
        // clears it as it starts.
        const fail = problem => {
            setSaving(false)
            load({ quiet: true })
            setError(friendlyError(problem))
        }

        if (plan.removes.length > 0) {
            const { error: err } = await supabase.from('roster_shifts')
                .delete().in('id', plan.removes)
            if (err) return fail(err)
        }

        for (const row of plan.updates) {
            const { error: err } = await supabase.from('roster_shifts').update({
                employee_id: row.employee_id,
                shift_date: row.shift_date,
                starts_at: row.starts_at,
                ends_at: row.ends_at,
                break_minutes: row.break_minutes,
                break_is_manual: row.break_is_manual,
            }).eq('id', row.id)
            if (err) return fail(err)
        }

        if (plan.inserts.length > 0) {
            const { error: err } = await supabase.from('roster_shifts').insert(
                plan.inserts.map(row => ({ ...row, restaurant_id: restaurantId, created_by: user?.id })),
            )
            if (err) return fail(err)
        }

        const { error: err } = await supabase.from('shift_requests').update({
            status: 'approved',
            decided_at: new Date().toISOString(),
            decided_by: user?.id,
        }).eq('id', request.id)
        if (err) return fail(err)

        setSaving(false)
        // Last, after every write above has gone through. Both of them are
        // being told the roster has changed, and it has to have changed first.
        emailTheShiftDecision(request.id)
        load({ quiet: true })
    }

    async function refuseRequest(request) {
        setSaving(true)
        const { error: err } = await supabase.from('shift_requests').update({
            status: 'refused',
            decided_at: new Date().toISOString(),
            decided_by: user?.id,
        }).eq('id', request.id)
        setSaving(false)
        if (err) { setError(friendlyError(err)); return }
        // A no is worth as much as a yes here. Two people agreed something
        // between them and are both waiting to find out whether it counts.
        emailTheShiftDecision(request.id)
        recountBadges()
        loadRequests(shifts)
    }

    // One person's holiday hours for one week, typed on the week. It marks no
    // day away, and it leaves the shifts and what has been published alone.
    // One after another, so a correction typed while the first figure is still
    // being saved cannot land before it.
    function saveHoliday(employeeId, week, value) {
        // Here rather than in the writing, so a save waiting its turn does not
        // wipe what was said about the one before it.
        setError('')
        hoursWrites.current.made += 1
        hoursWrites.current.going += 1
        const run = hoursSaving.current.then(() => writeHoliday(employeeId, week, value))
        hoursSaving.current = run.catch(() => {}).finally(() => { hoursWrites.current.going -= 1 })
        return run
    }

    // The week's figures once every save has landed, for sharing it. Null when
    // one of those waited for was refused, since what was typed is then not
    // what is kept.
    async function savedHolidayRows() {
        const refused = hoursWrites.current.refused
        await hoursSaving.current
        if (hoursWrites.current.refused !== refused) return null
        return holidaysNow.current[holidayKey] || null
    }

    async function writeHoliday(employeeId, week, value) {
        const failed = await saveHolidayHours({
            restaurantId, employeeId, weeks: [{ weekStart: week, hours: value }],
        })
        if (failed) {
            hoursWrites.current.refused += 1
            // Named, since the week on screen may have moved on by now.
            const name = employeesById[employeeId]?.full_name || 'Somebody'
            setError(`${name}'s holiday hours for the week of ${shortDate(week)} were not saved. ${friendlyError(failed)}`)
            return false
        }

        const key = `${restaurantId}|${week}`
        keepHolidays(was => {
            if (!was[key]) return was
            const others = was[key].filter(r => r.employee_id !== employeeId)
            return {
                ...was,
                [key]: value === ''
                    ? others
                    : [...others, { employee_id: employeeId, week_start: week, hours: Number(value) }],
            }
        })
        return true
    }

    async function saveShift(row) {
        setSaving(true)
        setError('')

        // A shift changed after the week went out goes back to being unpublished
        // on its own, so the screen can say there are changes the staff have not
        // been told about rather than pretending the roster is still current.
        const payload = { ...row, restaurant_id: restaurantId, published_at: null }
        const { error: err } = row.id
            ? await supabase.from('roster_shifts').update(payload).eq('id', row.id)
            : await supabase.from('roster_shifts').insert({ ...payload, created_by: user?.id })

        setSaving(false)
        if (err) { setError(friendlyError(err)); return }

        setEditingShift(null)
        load({ quiet: true })
    }

    // Dragging puts the shift in without asking anything. The position comes
    // from the person's record and the break from the rules, which is what they
    // would have been anyway, and stopping to confirm that on every drag would
    // make dragging slower than typing.
    async function dragShift({ employeeId, startsAt, endsAt }) {
        setSaving(true)
        setError('')

        // shiftHours, not the difference, because a shift can cross midnight.
        // Subtracting straight makes 22:00 to 02:00 minus twenty hours, and
        // breakFor then hands back the wrong break for it.
        const hours = shiftHours({ starts_at: startsAt, ends_at: endsAt })
        const { error: err } = await supabase.from('roster_shifts').insert({
            restaurant_id: restaurantId,
            employee_id: employeeId,
            shift_date: date,
            starts_at: startsAt,
            ends_at: endsAt,
            break_minutes: breakFor(hours, activeRestaurant?.break_rules),
            created_by: user?.id,
        })

        setSaving(false)
        if (err) setError(friendlyError(err))
        else load({ quiet: true })
    }

    // Dragging an edge saves straight away, the same as dragging a new shift
    // does. The break is worked out again from the new length, since that is
    // the whole reason it is not typed by hand.
    async function resizeShift(shift, startsAt, endsAt) {
        setError('')
        // shiftHours, not the difference, because a shift can cross midnight.
        // Subtracting straight makes 22:00 to 02:00 minus twenty hours, and
        // breakFor then hands back the wrong break for it.
        const hours = shiftHours({ starts_at: startsAt, ends_at: endsAt })
        const { error: err } = await supabase.from('roster_shifts').update({
            starts_at: startsAt,
            ends_at: endsAt,
            break_minutes: breakFor(hours, activeRestaurant?.break_rules),
            published_at: null,
        }).eq('id', shift.id)

        if (err) setError(friendlyError(err))
        else load({ quiet: true })
    }

    async function addPerson(e) {
        e.preventDefault()
        if (employeeProblem(personForm, todayISO())) return
        setSaving(true)

        const { error: err } = await supabase.from('employees').insert({
            restaurant_id: restaurantId,
            ...employeeRow(personForm),
            sort_order: nextSortOrder(employees),
            created_by: user?.id,
        })

        setSaving(false)
        if (err) { setError(friendlyError(err)); return }

        setAddingPerson(false)
        setPersonForm(EMPTY_EMPLOYEE)
        load({ quiet: true })
    }

    async function removeShift(shift) {
        const { error: err } = await supabase.from('roster_shifts').delete().eq('id', shift.id)
        if (err) { setError(friendlyError(err)); return }
        setEditingShift(null)
        load({ quiet: true })
    }

    // The whole week at once, never a shift on its own. Half a roster is worse
    // than none, and somebody seeing three of their five shifts will plan
    // around the three.
    async function publish() {
        // Everything still wrong with the week, in one dialog, with Publish
        // anyway as the answer to it. A block is the law about the employer
        // rather than guidance, so it turns the dialog red, but it can still be
        // got past by somebody who has read what they are getting past.
        // See publishQuestion.
        const ok = await confirm(publishQuestion({
            weekStart,
            shiftCount: shifts.length,
            hours: week.hours,
            blocks,
            warnings,
            clashCount: clashes.length,
        }))
        if (!ok) return

        setSaving(true)
        const { error: err } = await supabase
            .from('roster_shifts')
            .update({ published_at: new Date().toISOString() })
            .eq('restaurant_id', restaurantId)
            .gte('shift_date', weekStart)
            .lte('shift_date', addDays(weekStart, 6))

        setSaving(false)
        if (err) setError(friendlyError(err))
        else load({ quiet: true })
    }

    const stateBadge = {
        empty: { text: 'Nothing rostered', cls: 'bg-gray-100 text-gray-600' },
        draft: { text: 'Draft', cls: 'bg-amber-50 text-amber-700' },
        changed: { text: 'Unpublished changes', cls: 'bg-red-50 text-red-700' },
        published: { text: 'Published', cls: 'bg-green-50 text-green-700' },
    }[state]

    if (!restaurantId) return <p className="text-sm text-muted">Pick a restaurant first.</p>

    return (
        <div className="w-full">
            <PageHeader title="Roster" subtitle={weekMonthLabel(weekStart)} />

            <ErrorBanner className="mb-4">{error}</ErrorBanner>

            {/* A feed that has stopped answering, said here because this is
                where its silence would pass for a quiet week. */}
            <FeedTrouble pairings={nearbyPairings} restaurant={activeRestaurant} className="mb-4" />
            <ErrorBanner className="mb-4">{nearbyFailed ? NEARBY_FAILED : null}</ErrorBanner>

            {/* Week picker and what the week comes to. */}
            <div className={`${cardEdge} bg-white p-3 mb-4 flex flex-wrap items-center gap-3`}>
                <DateStepper
                    onBack={() => setWeekStart(addDays(weekStart, -7))}
                    onNext={() => setWeekStart(addDays(weekStart, 7))}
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

                {/* Wraps on a phone, and only pushed to the far right once
                    there is a far right to push it to. ml-auto on a row that
                    could not wrap sent Publish clean off the edge of the
                    screen. */}
                <div className="flex flex-wrap items-center justify-between gap-4 w-full sm:w-auto sm:ml-auto">
                    <div className="text-right">
                        <p className="font-serif text-xl font-bold text-gray-900 leading-none">{fmtHours(week.hours)}</p>
                        <p className="text-[0.625rem] text-muted uppercase tracking-wider mt-0.5">Hours</p>
                    </div>
                    <div className="text-right">
                        <p className="font-serif text-xl font-bold text-gray-900 leading-none">{fmtMoney(week.cost)}</p>
                        <p className="text-[0.625rem] text-muted uppercase tracking-wider mt-0.5">Cost</p>
                    </div>
                    <span className={`${badge} ${stateBadge.cls}`}>{stateBadge.text}</span>
                    <button
                        type="button"
                        onClick={publish}
                        disabled={saving || state === 'empty' || state === 'published'}
                        className={`${primaryButton('md')} whitespace-nowrap`}
                    >
                        Publish
                    </button>
                </div>
            </div>

            {blocks.length > 0 && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg p-3 mb-3">
                    <FoldingList
                        title={`${blocks.length === 1 ? 'One thing has to be fixed' : `${blocks.length} things have to be fixed`} before this week can be published`}
                        items={blocks}
                    />
                </div>
            )}

            {warnings.length > 0 && (
                <Notice tone="warn" className="mb-3">
                    <FoldingList
                        title={warnings.length === 1 ? 'One warning' : `${warnings.length} warnings`}
                        items={warnings}
                    />
                </Notice>
            )}

            {/* Somebody is waiting on an answer. Above the roster rather than
                on a page of its own, because the answer depends on the week and
                this is the week. */}
            {timeOffWaiting.length > 0 && (
                <Notice tone="warn" className="mb-3">
                    <p className="font-semibold mb-1.5">
                        {timeOffWaiting.length === 1
                            ? 'One time off request is waiting'
                            : `${timeOffWaiting.length} time off requests are waiting`}
                    </p>
                    <div className="space-y-1.5">
                        {timeOffWaiting.map(a => (
                            <div key={a.id} className="flex items-center justify-between gap-3 flex-wrap">
                                <span className="text-xs text-amber-800">
                                    {employeesById[a.employee_id]?.full_name || 'Somebody'}
                                    {' asked for '}
                                    {absenceRange(a, d => `${dayName(d)} ${shortDate(d)}`)}
                                </span>
                                <span className="flex gap-1.5 flex-shrink-0">
                                    {weekStartOf(a.starts_on) !== weekStart && (
                                        <button
                                            type="button"
                                            onClick={() => setWeekStart(weekStartOf(a.starts_on))}
                                            className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-50"
                                        >
                                            Open that week
                                        </button>
                                    )}
                                    {/* Their own, for a store manager on the
                                        roster. The owners were mailed it,
                                        because it is theirs to answer. */}
                                    {cannotAnswer(a, meEmployeeId, user?.role) ? (
                                        <span className="px-3 py-1.5 text-xs font-semibold text-amber-900">
                                            Waiting for an owner to approve
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => openTimeOff(a)}
                                            className={primaryButton('sm')}
                                        >
                                            Review
                                        </button>
                                    )}
                                </span>
                            </div>
                        ))}
                    </div>
                </Notice>
            )}

            {/* Hours a freed day left behind. Each line goes as soon as anybody
                is rostered over it, so there is nothing to tick off. */}
            {gaps.length > 0 && (
                <Notice tone="warn" className="mb-3">
                    <p className="font-semibold mb-1">
                        {gaps.length === 1 ? 'One shift needs covering' : `${gaps.length} shifts need covering`}
                    </p>
                    <ul className="text-xs text-amber-800 space-y-0.5">
                        {gaps.map((g, i) => (
                            <li key={i}>
                                {dayName(g.date)} {shortDate(g.date)}, {shortTime(g.starts_at)} to{' '}
                                {shortTime(g.ends_at)}, was {employeesById[g.employeeId]?.full_name || 'somebody'}'s
                            </li>
                        ))}
                    </ul>
                </Notice>
            )}

            {clashes.length > 0 && (
                <ErrorBanner className="mb-4">
                    {clashes.length === 1 ? 'One person is' : `${clashes.length} people are`} rostered in two places at
                    once this week: {clashes.map(([a]) => employeesById[a.employee_id]?.full_name).join(', ')}.
                </ErrorBanner>
            )}

            {/* Until every weekday has hours or is marked closed, the roster
                cannot tell an opening or closing shift from any other, or a
                changed day from a usual one. Only for whoever can open the
                dialog; staff never see it. */}
            {configures && activeRestaurant && !openingHoursComplete(activeRestaurant.opening_hours) && (
                <Notice tone="warn" className="mb-3">
                    <p className="font-semibold mb-1">Set the opening hours</p>
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <span className="text-xs text-amber-800">
                            The roster cannot tell opening and closing shifts until every day has its hours, or is marked closed.
                        </span>
                        <button
                            type="button"
                            onClick={() => setSettingsOpen('hours')}
                            className={primaryButton('sm')}
                        >
                            Set the opening hours
                        </button>
                    </div>
                </Notice>
            )}

            {/* Day tabs. */}
            {view === 'day' && <>
            <div className="flex gap-1 mb-4 overflow-x-auto">
                {dates.map((d, i) => {
                    const count = shifts.filter(s => s.shift_date === d).length
                    const note = noteFor(d)
                    const change = changeOn(d)
                    const changed = Boolean(change.opening || change.closing)
                    const tabHours = hoursOn(d)
                    return (
                        <button
                            key={d}
                            type="button"
                            onClick={() => setDayIndex(i)}
                            aria-pressed={i === dayIndex}
                            className={`flex-1 min-w-16 px-2 py-2 rounded-lg border transition-colors ${
                                i === dayIndex
                                    ? 'bg-sidebar border-sidebar text-white'
                                    : 'bg-white border-border text-gray-700 hover:border-gray-400'
                            }`}
                        >
                            <span className="block text-[0.625rem] font-bold uppercase tracking-wider opacity-80">
                                {changed && <ChangedHoursMark className="mr-0.5" />}
                                {DAY_NAMES[i]}
                            </span>
                            <span className={`block text-sm font-semibold ${d === today && i !== dayIndex ? 'text-accent-ink' : ''}`}>
                                {new Date(d + 'T00:00:00').getDate()}
                            </span>
                            {/* The day's hours under the date, which is what
                                the tab used to say the shift count for. The
                                count was the less useful of the two once the
                                hours could differ from day to day. Short
                                enough for a phone, and violet with the
                                diamond when they are not the usual ones, so
                                the strip of tabs shows which days to check.

                                The diamond sits by the day's name rather than
                                in front of the hours, and the hours may break
                                after the dash: a tab on a phone has about 48
                                pixels for this line, and "12:30-22:30" with a
                                diamond in front ran into the next tab. */}
                            <span
                                className={`block text-[0.625rem] leading-tight ${
                                    changed
                                        ? `font-bold rounded px-0.5 ${changedHours.cell}`
                                        : 'opacity-80'
                                }`}
                            >
                                {note?.is_closed || (change.usuallyClosed && !tabHours)
                                    ? 'Closed'
                                    : tabHours ? `${tabTime(tabHours.open)}-\u200B${tabTime(tabHours.close)}` : '—'}
                            </span>
                            <span className="sr-only">
                                {count === 1 ? '1 shift' : `${count} shifts`}
                            </span>
                        </button>
                    )
                })}
            </div>

            {/* The day being built. */}
            <div className={`${cardEdge} bg-white mb-4 overflow-hidden`}>
                <div className={`${cardHeader} flex items-center justify-between gap-3`}>
                    <span>{DAY_NAMES[dayIndex]} {shortDate(date)}</span>
                    <span className="flex items-center gap-3 normal-case tracking-normal">
                        {/* Full white and the size of the words beside it.
                            It was a quiet white at eighty percent and xs,
                            which is the hours being the thing you want to
                            find on this bar. A different day also says so. */}
                        <span
                            className={`text-sm font-semibold inline-flex items-center gap-1.5 ${
                                dayChanged ? `rounded px-2 py-0.5 ${changedHours.cell}` : 'text-white'
                            }`}
                        >
                            {dayChanged && <ChangedHoursMark />}
                            {noteFor(date)?.is_closed || (dayChange.usuallyClosed && !dayHours)
                                ? 'Restaurant closed'
                                : dayHours
                                    ? `Open ${shortTime(dayHours.open)} to ${shortTime(dayHours.close)}`
                                    : 'No hours set'}
                        </span>
                        <button
                            type="button"
                            onClick={() => setEditingDay({ date })}
                            className="px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 transition-colors text-xs"
                        >
                            Options
                        </button>
                    </span>
                </div>
                <div className="px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs border-b border-border">
                    <span className="text-muted">
                        <b className="text-gray-900">{fmtHours(day.hours)}</b> hours
                    </span>
                    <span className="text-muted">
                        <b className="text-gray-900">{fmtMoney(day.cost)}</b>
                    </span>
                    {noteFor(date)?.note && (
                        <span className="text-red-700 font-semibold">{noteFor(date).note}</span>
                    )}
                </div>
            </div>
            </>}

            {/* Day or week, and the settings you reach for while building
                the week. They were a link in the corner and three trips to the
                settings screen, which is three trips too many when the reason
                you want the break rules is that the roster in front of you is
                giving somebody the wrong break. */}
            <div className={`${cardEdge} bg-white p-2 mb-4 flex flex-wrap items-center gap-2`}>
                <div className={segmentTrack} role="group" aria-label="Roster view">
                    {['day', 'week'].map(v => (
                        <button
                            key={v}
                            type="button"
                            onClick={() => setView(v)}
                            aria-pressed={view === v}
                            className={segmentButton(view === v)}
                        >
                            {v}
                        </button>
                    ))}
                </div>

                <div className="flex flex-wrap gap-2 ml-auto">
                    {/* Only here when there is something in it. A button that
                        says nought is a button people stop reading. */}
                    {agreed.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setDeskOpen(true)}
                            className={`${primaryButton()} whitespace-nowrap`}
                        >
                            {agreed.length} {agreed.length === 1 ? 'shift swap' : 'shift swaps'} to approve
                        </button>
                    )}
                    <button type="button" onClick={() => { setPersonForm(EMPTY_EMPLOYEE); setAddingPerson(true) }} className={secondaryButton}>
                        Add staff
                    </button>
                    {/* Reached from here as well as from the team list, because
                        finding out somebody is off sick happens while you are
                        looking at the week rather than while you are on the
                        team screen. */}
                    <button type="button" onClick={() => setTimeOff({})} className={secondaryButton}>
                        Time off
                    </button>
                    {configures && (
                        <>
                            <button type="button" onClick={() => setSettingsOpen('hours')} className={secondaryButton}>
                                Opening hours
                            </button>
                            {/* Reached from here as well as from Restaurant
                                settings, because Christmas gets planned while
                                looking at the roster weeks. */}
                            <button type="button" onClick={() => setSettingsOpen('special')} className={secondaryButton}>
                                Special days
                            </button>
                            <button type="button" onClick={() => setSettingsOpen('breaks')} className={secondaryButton}>
                                Break rules
                            </button>
                            <button type="button" onClick={() => setSettingsOpen('rules')} className={secondaryButton}>
                                Roster rules
                            </button>
                            <button type="button" onClick={() => setSettingsOpen('weekly')} className={secondaryButton}>
                                Every week
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Sharing sits on the week rather than in the toolbar, because it
                is the last thing you do rather than one of the things you reach
                for while building. */}
            {view === 'week' && (
                <div className={`${cardEdge} bg-white p-3 mb-4 flex flex-wrap items-center justify-between gap-3`}>
                    {/* The sharing is off until the week is published, and
                        this says why rather than leaving three dead buttons
                        with no explanation.

                        It used to ask you to publish first and then let you
                        share anyway, which is the weakest kind of advice: the
                        one thing it was there to stop was two versions of a
                        week going round, and it stopped nothing. */}
                    <p className={`text-xs ${state === 'published' ? 'text-muted' : 'text-amber-800 font-medium'}`}>
                        {state === 'published'
                            ? holidaysFailed
                                ? 'The holiday hours could not be read, so the week cannot be shared.'
                                : 'This week is published. Send it out.'
                            : state === 'changed'
                                ? 'This week has unpublished changes. Publish again to share it.'
                                : state === 'empty'
                                    ? 'Nothing on this week yet.'
                                    : 'Not published yet. Publish the week to share it.'}
                    </p>
                    <ShareWeekButton
                        dates={dates}
                        employees={roster}
                        shifts={shifts}
                        dayNotes={dayNotes}
                        nearby={nearbyOn}
                        nearbyPlaces={nearbyPlaces}
                        diary={diary}
                        openingHours={activeRestaurant?.opening_hours}
                        absences={absences}
                        holidayRows={holidayRows}
                        savedHolidayRows={savedHolidayRows}
                        standingNote={activeRestaurant?.roster_note}
                        restaurantName={activeRestaurant?.name}
                        weekStart={weekStart}
                        disabled={state !== 'published' || !holidayRows}
                    />
                </div>
            )}

            {loading ? (
                <p className="text-sm text-muted">Loading...</p>
            ) : view === 'week' ? (
                <RosterWeek
                    shiftMark={shift => (
                        requestsOnShift(requests, shift.id).length > 0
                            ? <span className="ml-1 text-accent-ink" title="Somebody has asked about this">*</span>
                            : null
                    )}
                    dates={dates}
                    employees={roster}
                    shifts={shifts}
                    positions={positions}
                    dayNotes={dayNotes}
                    nearby={nearbyOn}
                    nearbyPlaces={nearbyPlaces}
                    diary={diary}
                    onOpenDiary={entry => setViewingDiary(entry)}
                    onOpenWeekExtras={() => setWeekExtrasOpen(true)}
                    openingHours={activeRestaurant?.opening_hours}
                    standingNote={activeRestaurant?.roster_note}
                    today={today}
                    alerts={alerts}
                    absences={absences}
                    holidayRows={holidayRows}
                    onSaveHoliday={saveHoliday}
                    onOpenShift={shift => {
                        setDayIndex(dates.indexOf(shift.shift_date))
                        setEditingShift({ shift })
                    }}
                    onNewShift={(employeeId, d) => {
                        setDayIndex(dates.indexOf(d))
                        setEditingShift({ shift: { employee_id: employeeId } })
                    }}
                    onOpenDay={d => setEditingDay({ date: d, only: 'extras' })}
                    onOpenTimeOff={absence => setTimeOff({ absence })}
                />
            ) : (
                <RosterDay
                    employees={roster}
                    weekHours={weekHoursByEmployee}
                    closedLastNight={closedLastNight}
                    shifts={dayShifts}
                    positions={positions}
                    date={date}
                    alerts={alerts}
                    absences={absences}
                    dayHours={dayHours}
                    dayNote={noteFor(date)}
                    change={dayChange}
                    gridHours={activeRestaurant?.roster_rules?.gridHours}
                    breakRules={activeRestaurant?.break_rules}
                    onResizeShift={resizeShift}
                    nearby={rowsOn(nearbyOn, date)}
                    diary={diary}
                    onOpenDiary={entry => setViewingDiary(entry)}
                    onDragShift={dragShift}
                    onOpenTimeOff={absence => setTimeOff({ absence })}
                    onOpenShift={shift => setEditingShift({ shift })}
                    onNewShift={({ employeeId, startsAt, endsAt }) => setEditingShift({
                        shift: { employee_id: employeeId, starts_at: startsAt, ends_at: endsAt },
                    })}
                />
            )}

            {editingShift && (
                <ShiftDialog
                    shift={editingShift.shift}
                    date={date}
                    employees={whoCanWorkOn(roster, date, editingShift.shift?.employee_id)}
                    dayHours={dayHours}
                    change={dayChange}
                    breakRules={activeRestaurant?.break_rules}
                    onSave={saveShift}
                    onRemove={removeShift}
                    onClose={() => setEditingShift(null)}
                    onTimeOff={employeeId => {
                        setTimeOff({ employeeId: employeeId || editingShift.shift?.employee_id, date })
                        setEditingShift(null)
                    }}
                    saving={saving}
                />
            )}

            {/* The same form as the team list, so somebody starting on Monday
                can be put on Monday's roster without leaving the screen. */}
            {addingPerson && (
                <Modal title="Add someone" onClose={() => setAddingPerson(false)}>
                    <EmployeeForm
                        formData={personForm}
                        onChange={(field, value) => setPersonForm(f => ({ ...f, [field]: value }))}
                        onSubmit={addPerson}
                        onCancel={() => setAddingPerson(false)}
                        submitLabel="Add"
                        saving={saving}
                        problem={employeeProblem(personForm, todayISO())}
                        note={employeeNote(personForm, todayISO())}
                        positions={positions.filter(p => p.is_active)}
                        users={[]}
                        employees={employees}
                    />
                </Modal>
            )}

            {timeOff && (
                <TimeOffDialog
                    employees={roster}
                    initialEmployeeId={timeOff.employeeId || roster[0]?.id}
                    initialDate={timeOff.date}
                    initialAbsence={timeOff.absence}
                    restaurantId={restaurantId}
                    userId={user?.id}
                    onClose={() => setTimeOff(null)}
                    beforeRead={() => hoursSaving.current}
                    onChanged={() => load({ quiet: true })}
                />
            )}

            {settingsOpen === 'weekly' && <WeeklyExtrasModal onClose={() => setSettingsOpen(null)} />}

            {weekExtrasOpen && (
                <WeekExtrasModal
                    startOn={weekStart}
                    canStepWeeks={false}
                    restaurant={activeRestaurant}
                    onClose={() => setWeekExtrasOpen(false)}
                    onSaved={() => { setWeekExtrasOpen(false); load({ quiet: true }) }}
                />
            )}
            {settingsOpen === 'hours' && <OpeningHoursModal onClose={() => setSettingsOpen(null)} />}
            {/* The week on screen reads the notes for its own seven days, so a
                day just closed or given other hours is fetched again, quietly,
                as soon as the write lands. Waiting for the dialog to close
                could read the week before the days were saved. */}
            {settingsOpen === 'special' && (
                <SpecialDaysModal
                    onChanged={() => load({ quiet: true })}
                    onClose={() => setSettingsOpen(null)}
                />
            )}
            {settingsOpen === 'breaks' && <BreakRulesModal onClose={() => setSettingsOpen(null)} />}
            {settingsOpen === 'rules' && <RosterRulesModal onClose={() => setSettingsOpen(null)} />}

            {deskOpen && (
                <RequestDeskModal
                    requests={agreed}
                    shifts={shifts}
                    otherShifts={otherShifts}
                    employees={roster}
                    breakRules={activeRestaurant?.break_rules}
                    dayNotes={dayNotes}
                    openingHours={activeRestaurant?.opening_hours}
                    check={checkShifts}
                    saving={saving}
                    onApprove={async request => { await approveRequest(request); setDeskOpen(false) }}
                    onRefuse={refuseRequest}
                    onGoToWeek={date => {
                        // The desk is left open on purpose. Stepping the week
                        // refetches everything underneath it, so the request
                        // that was a line of text a moment ago comes back with
                        // an Approve on it, which is the whole point of the
                        // button. Closing it would put the manager back where
                        // they started with one more click to make.
                        setWeekStart(weekStartOf(date))
                        setView('week')
                    }}
                    onClose={() => setDeskOpen(false)}
                />
            )}

            {editingDay && (
                <DayNoteDialog
                    date={editingDay.date}
                    note={noteFor(editingDay.date)}
                    only={editingDay.only}
                    restaurantId={restaurantId}
                    userId={user?.id}
                    usualHours={activeRestaurant?.opening_hours}
                    usualExtras={activeRestaurant?.usual_extras}
                    onClose={() => setEditingDay(null)}
                    onSaved={() => { setEditingDay(null); load({ quiet: true }) }}
                />
            )}

            {answering && (
                <TimeOffDeskModal
                    request={answering.request}
                    employee={employeesById[answering.request.employee_id]}
                    shifts={answering.shifts}
                    rules={activeRestaurant?.roster_rules}
                    today={todayISO()}
                    hoursOn={hoursOn}
                    saving={savingOff}
                    onApprove={approveTimeOff}
                    onDecline={declineTimeOff}
                    onOpenWeek={() => {
                        setWeekStart(weekStartOf(answering.request.starts_on))
                        setAnswering(null)
                    }}
                    onClose={() => setAnswering(null)}
                />
            )}

            {/* Read first, the same as everything else on these screens, and
                edited from a button inside it. A promotion running across the
                week opens from the band it is drawn as, so a date that turns
                out to be wrong is fixed where it is wrong. */}
            {viewingDiary && (
                <DiaryEntryModal
                    entry={viewingDiary}
                    restaurants={restaurants}
                    /* The route is managers and above, but that is not the
                       same as being able to change every entry drawn here. An
                       owner's group promotion is on every roster and is not a
                       store manager's to change; the database refuses it. */
                    canEdit={canChangeEntry(user, viewingDiary)}
                    onEdit={() => { setEditingDiary(viewingDiary); setViewingDiary(null) }}
                    onClose={() => setViewingDiary(null)}
                />
            )}

            {editingDiary && (
                <DiaryDialog
                    entry={editingDiary}
                    date={editingDiary.starts_on}
                    restaurants={restaurants}
                    onClose={() => setEditingDiary(null)}
                    onSaved={() => { setEditingDiary(null); load({ quiet: true }) }}
                />
            )}
        </div>
    )
}
