// Writing holiday hours, a week at a time. One place for the three screens that
// type them: the time off dialog, the timesheet and the roster.

import { supabase } from '@/lib/supabase'

const emptied = hours => hours === '' || hours === null || hours === undefined

// `weeks` is [{ weekStart, hours }] for one person. An emptied box takes the
// row away rather than saving 0: no row is not entered, and 0 is somebody
// saying nothing that week. Gives back the error, or null.
// Who typed a week first is the column's own default, so a later correction
// does not rewrite it.
export async function saveHolidayHours({ restaurantId, employeeId, weeks = [] }) {
    const filled = weeks.filter(w => !emptied(w.hours))
    const gone = weeks.filter(w => emptied(w.hours)).map(w => w.weekStart)

    if (filled.length) {
        const { error } = await supabase.from('holiday_hours').upsert(
            filled.map(w => ({
                restaurant_id: restaurantId,
                employee_id: employeeId,
                week_start: w.weekStart,
                hours: Number(w.hours),
            })),
            { onConflict: 'employee_id,week_start' },
        )
        if (error) return error
    }

    if (gone.length) {
        const { error } = await supabase.from('holiday_hours')
            .delete()
            .eq('employee_id', employeeId)
            .in('week_start', gone)
        if (error) return error
    }

    return null
}
