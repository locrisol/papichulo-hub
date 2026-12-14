import WeekChart from '@/components/reports/WeekChart'

// One chart on the page, from the spec that also draws it into the mail.
//
// The spec carries the series, the scale and the words; this carries where it
// sits. Spreading it into WeekChart means a chart that gains a series gains it
// in both places, which is the whole reason the specs left the report page. The
// weekly and the monthly report draw theirs with it.
export default function PageChart({ spec, rows }) {
    if (!spec || spec.series.length === 0) return null
    if (spec.platforms && spec.platforms.length === 0) return null
    if (spec.suppliers && spec.suppliers.length === 0) return null

    return (
        <div className="mt-6 mb-5">
            {spec.pageHeading && (
                <p className="text-xs font-bold text-muted uppercase tracking-wider mb-2">
                    {spec.title}
                </p>
            )}
            <WeekChart rows={rows} {...spec} />
            <p className="text-xs text-muted mt-2">{spec.caption}</p>
        </div>
    )
}
