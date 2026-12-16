// Setting the weekly report email off.
//
// Two jobs, and they are here rather than in the page because both of them are
// slow, both can fail, and neither is allowed to take the report down with it.
//
//   1. draw the five charts and put them somewhere a mail can reach
//   2. ask the function to send it
//
// **Who it goes to is not decided here.** The function works the owners out of
// the accounts for itself. All this posts is which report, and for a test the
// figures the screen is showing, because a draft has none frozen to read.

import { supabase } from '@/lib/supabase'
import { chartToBlob, MAIL_WIDTH } from '@/lib/reportChartImage'
import { chartSpecs, MAIL_CHART_ORDER } from '@/lib/reportCharts'
import { functionError } from '@/lib/errors'

const BUCKET = 'report-charts'

// Which address the app is being used from, so the link in the mail comes back
// to the same place. The function only takes it when it is one it was told to
// expect, so a preview build works and nothing else can put an address of its
// own into a mail that goes out under our name.
const origin = typeof window === 'undefined' ? '' : window.location.origin

// Draw the six and upload them.
//
// The path begins with the report's id, which is what the storage rule checks:
// a manager cannot write a picture into another restaurant's report even by
// typing the path themselves.
//
// Every call gets new files, named with the time it started, and never writes
// over an old one. The address was the same every time before, so a correction
// or a second test could show the chart the first mail had, kept by Gmail or
// the phone under that address. The old files stay where they are: nothing is
// allowed to delete in that bucket, so a remove() here would do nothing.
//
// A chart with nothing to draw is left out rather than uploaded blank, and the
// mail leaves the picture out to match.
export async function uploadCharts({ reportId, rows, onlinePlatforms, corporatePlatforms, deliveryTarget = null, suppliers = [], test = false }) {
    const specs = chartSpecs({ onlinePlatforms, corporatePlatforms, deliveryTarget, suppliers })
    const urls = {}
    const stamp = Date.now()

    for (const key of MAIL_CHART_ORDER) {
        const spec = specs[key]
        if (!spec) continue

        // A platform chart with no platforms has no series worth drawing.
        if (spec.platforms && spec.platforms.length === 0) continue
        // Likewise a supplier chart in a year with no invoices.
        if (spec.suppliers && spec.suppliers.length === 0) continue

        let blob
        try {
            blob = await chartToBlob({
                rows,
                series: spec.series,
                stacked: spec.stacked,
                bars: spec.bars,
                shareOf: spec.shareOf,
                format: spec.format,
                formatAxis: spec.formatAxis,
                zero: spec.zero !== false,
                width: MAIL_WIDTH,
                title: spec.title,
                target: spec.target,
                suppliers: spec.suppliers,
                // Undefined falls back to the default of twelve months.
                range: spec.mailRange,
            })
        } catch (err) {
            // One chart that would not draw is not a reason to stop a report
            // going out. The mail is built to leave a picture out.
            console.warn(`Could not draw the ${key} chart.`, err)
            continue
        }
        if (!blob) continue

        const path = `${reportId}/${test ? 'test-' : ''}${stamp}-${key}.png`
        const { error } = await supabase.storage.from(BUCKET)
            .upload(path, blob, { contentType: 'image/png', upsert: false })

        if (error) {
            console.warn(`Could not upload the ${key} chart.`, error)
            continue
        }

        urls[key] = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
    }

    return urls
}

// Send it. Returns what the function said, so the page can tell somebody how
// many it went to rather than saying "done" and leaving them wondering.
//
// Unlike the time off mail this one IS awaited and its answer IS shown. That
// mail is a side effect of answering a request that is already answered; this
// one is the point. A manager who presses publish and is told nothing has no
// way of knowing whether five people have the week or nobody does.
export async function sendReport({ reportId, test = false, figures, charts }) {
    const { data, error } = await supabase.functions.invoke('weekly-report-email', {
        body: { reportId, test, origin, figures, charts },
    })

    // The function puts its reason in the body, and supabase-js throws away
    // everything but the status unless it is asked.
    if (error) throw new Error(await functionError(error))

    return data || {}
}

// What to tell somebody after a send.
//
// Three facts, all worth saying. How many got it. Whether it was a test. And
// which addresses were skipped, which is the one this was written for: the
// function drops an address that cannot receive rather than letting one
// refusal take the whole send down, and without this that happens in silence.
//
// Silence is the problem. The card on the report names who gets it, so an
// address dropped on the way out makes that card a lie, and the way somebody
// finds out is a fortnight later when an owner mentions they have never had
// one. Said here, it is the same minute.
export function sendWords(result, { test = false } = {}) {
    const sent = result?.sent || 0
    const skipped = result?.skipped || []

    let words
    if (test) {
        words = sent === 0
            ? 'Test not sent. Nobody is on the list.'
            : `Test sent to ${sent} ${sent === 1 ? 'address' : 'addresses'}.`
    } else {
        words = sent === 0
            ? 'Published. Nobody is on the list, so no mail went out.'
            : `Published and sent to ${sent} ${sent === 1 ? 'person' : 'people'}.`
    }

    if (skipped.length > 0) {
        const many = skipped.length > 1
        words += ` ${many ? `${skipped.length} addresses were` : 'One address was'} skipped, because `
            + `${many ? 'they cannot' : 'it cannot'} receive mail: ${skipped.join(', ')}.`
    }

    return words
}
