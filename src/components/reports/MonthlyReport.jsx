import { fmtMoney } from '@/lib/format'
import { weekNumber, shortDate, monthName } from '@/lib/dates'
import { bankHolidaysBetween, BANK_HOLIDAY_INK } from '@/lib/bankHolidays'
import { mailMissing, isOwnSection } from '@/lib/weeklyReport'
import { monthOf, monthWords, sentAgain, monthOnlineItems } from '@/lib/monthReport'
import { card, badge, pageTitle, pageSubtitle } from '@/lib/controlStyles'
import BackButton from '@/components/ui/BackButton'
import Notice from '@/components/ui/Notice'
import ErrorBanner from '@/components/ui/ErrorBanner'
import SaveState from '@/components/ui/SaveState'
import PublishBar from '@/components/reports/PublishBar'
import Recipients from '@/components/reports/Recipients'
import ReportSectionHead from '@/components/reports/ReportSectionHead'
import ReportComments from '@/components/reports/ReportComments'
import ReportCorporateSales from '@/components/reports/ReportCorporateSales'
import CostCard from '@/components/reports/CostCard'
import AddSection from '@/components/reports/AddSection'
import ReportProfitLoss from '@/components/reports/ReportProfitLoss'
import ReportOnlineSales from '@/components/reports/ReportOnlineSales'
import WeekChart from '@/components/reports/WeekChart'
import PageChart from '@/components/reports/PageChart'

// The monthly report: a calendar month, the 1st to its last day (his, 1
// December 2026), read from the month's own days. See monthReport.js for the
// rules: what a split week gives the month, why each delivery platform is one
// figure typed for the month, and why the overheads are typed once a month.
//
// No list of the weeks it touches (his, 5 December 2026). Only a week sent
// again after the month went out is said, since that is the one thing about
// the weeks that asks for something to be done.
//
// The same report page drives it, so the comments, sections, publish bar, who
// gets it and the send are a weekly report's own, and it is drawn with a
// weekly report's own parts (his, 16 November 2026). Only what it shows is
// here: money, his pick, because the prices, checklists, paperwork and actions
// are about one week or one day and do not add up.
export default function MonthlyReport({
    report, restaurantName, sections, figures, weeks = [], history = [], specs = {}, taken = {}, delivery = [],
    blockers, warnings, canEdit, canWrite, saving, savedAt, writeFailed, mailed, error,
    owners, extras, extrasEditable, commentsOf, on,
}) {
    const month = monthOf(report.week_start)
    const name = monthName(month.start)
    const sent = report.status === 'published'
    const again = sent && figures.month?.weeks ? sentAgain(figures.month.weeks, weeks) : []
    const platforms = figures.platforms || []
    const online = platforms.filter(p => p.bucket === 'online_platform')
    const corporate = platforms.filter(p => p.bucket === 'catering')

    const comments = section => (
        <ReportComments
            items={commentsOf(section)}
            canEdit={canEdit}
            onAdd={note => on.addComment(section.id, note)}
            onSave={on.saveComment}
            onRemove={on.removeItem}
            label={isOwnSection(section) ? 'Notes' : 'Comments'}
        />
    )
    const head = (section, note) => (
        <ReportSectionHead
            section={section}
            canEdit={canEdit}
            onRename={on.renameSection}
            onRemove={on.removeSection}
            note={note}
        />
    )

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                    <BackButton to="/reports" className="mb-2">All reports</BackButton>
                    <h2 className={pageTitle}>Monthly report</h2>
                    <p className={pageSubtitle}>
                        {month.label} &middot; {monthWords(month.start)} &middot; {restaurantName}
                    </p>
                    {bankHolidaysBetween(month.start, month.end).map(holiday => (
                        <p key={holiday.date} className="text-xs font-bold mt-1" style={{ color: BANK_HOLIDAY_INK }}>
                            {holiday.name}, {shortDate(holiday.date)}
                        </p>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 flex-shrink-0 self-start">
                    {canEdit && <SaveState problem={writeFailed} saving={saving} savedAt={savedAt} />}
                    <span className={`${badge} ${report.status === 'draft' || mailMissing(report)
                        ? 'bg-accent-light text-accent-ink'
                        : 'bg-green-50 text-green-700'}`}>
                        {report.status === 'draft'
                            ? (report.send_count > 0 ? 'Reopened' : 'Draft')
                            : mailMissing(report) ? 'Not sent' : 'Sent'}
                    </span>
                </div>
            </div>

            {error && <ErrorBanner>{error}</ErrorBanner>}

            <PublishBar
                report={report}
                blockers={blockers}
                warnings={warnings}
                canWrite={canWrite}
                busy={saving}
                mailed={mailed}
                onPublish={on.publish}
                onReopen={on.reopen}
                onTest={on.testSend}
                onSend={on.sendUnsent}
            />

            <Recipients
                owners={owners}
                extras={extras}
                canEdit={extrasEditable}
                busy={saving}
                onChange={on.changeRecipients}
            />

            {again.length > 0 && (
                <Notice tone="warn">
                    {again.length === 1 ? `Week ${weekNumber(again[0])} was` : `Weeks ${again.map(weekNumber).join(' and ')} were`}{' '}
                    sent again after this report went out. Reopen this report and send it again to bring it up to date.
                </Notice>
            )}

            {sections.map(section => {
                if (section.key === 'sales_costs') {
                    return (
                        <div key={section.id} className={card}>
                            {head(section, monthWords(month.start))}
                            <div className="p-4 sm:p-5">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                                    <div className="rounded-lg border border-border bg-app-bg p-4">
                                        <p className="text-xs font-bold text-muted uppercase tracking-wider mb-2">Net sales</p>
                                        <p className="font-serif text-3xl font-bold text-sidebar leading-none tabular-nums">
                                            {fmtMoney(figures.net)}
                                        </p>
                                        <p className="text-sm text-muted mt-2 tabular-nums">{fmtMoney(figures.gross)} gross</p>
                                    </div>
                                    <div className="rounded-lg border border-border bg-app-bg p-4">
                                        <p className="text-xs font-bold text-muted uppercase tracking-wider mb-2">Trading days</p>
                                        <p className="font-serif text-3xl font-bold text-sidebar leading-none tabular-nums">
                                            {figures.tradingDays}
                                        </p>
                                        <p className="text-sm text-muted mt-2">
                                            {figures.tradingDays === month.days ? 'Open every day' : `of the ${month.days} days`}
                                        </p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                    <CostCard label="Food" figure={figures.food} share={figures.foodPct}
                                        shareGross={figures.foodPctGross} target={figures.targets?.food} />
                                    <CostCard label="Labour" figure={figures.labour} share={figures.labourPct}
                                        shareGross={figures.labourPctGross} target={figures.targets?.labour} />
                                    <CostCard label="Packaging and cleaning" figure={figures.packaging} share={figures.packagingPct}
                                        shareGross={figures.packagingPctGross} target={figures.targets?.packaging} />
                                </div>

                                <p className="text-xs text-muted mt-4">
                                    The till, the invoices dated in {name} and the hours worked in it, read
                                    {sent ? ' when this report was sent.' : ' as they stand today, and frozen when it is sent.'}
                                </p>

                                {/* The comments on the costs, under them (his,
                                    13 November 2026), the same as a week. */}
                                {comments(section)}

                                {specs.sales && (
                                    <div className="mt-4">
                                        <WeekChart rows={history} {...specs.sales} />
                                        <p className="text-xs text-muted mt-2">{specs.sales.caption}</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    )
                }

                if (section.key === 'profit_loss') {
                    return (
                        <div key={section.id} className={card}>
                            {head(section, name)}
                            <div className="p-4 sm:p-5">
                                <ReportProfitLoss
                                    section={section}
                                    figures={figures}
                                    rows={delivery}
                                    canEdit={canEdit}
                                    month={name}
                                    onSaveDelivery={on.saveDelivery}
                                    onSaveOverhead={on.saveOverhead}
                                    onAddOverhead={on.addOverhead}
                                    onRenameOverhead={on.renameOverhead}
                                    onRemoveOverhead={on.removeItem}
                                />
                                <PageChart spec={specs.earnings} rows={history} />
                                {comments(section)}
                            </div>
                        </div>
                    )
                }

                if (section.key === 'online_sales') {
                    return (
                        <div key={section.id} className={card}>
                            {head(section, name)}
                            <div className="p-4 sm:p-5">
                                <PageChart spec={specs.online} rows={history} />
                                <ReportOnlineSales
                                    section={{ ...section, items: monthOnlineItems(figures.month?.online) }}
                                    platforms={online}
                                    taken={taken}
                                    net={figures.net}
                                    weekStart={month.start}
                                    canEdit={false}
                                    month={name}
                                />
                                {comments(section)}
                            </div>
                        </div>
                    )
                }

                if (section.key === 'corporate_sales') {
                    const notes = new Map(section.items.filter(i => i.kind === 'comment' && i.key).map(i => [i.key, i]))
                    return (
                        <div key={section.id} className={card}>
                            {head(section, name)}
                            <div className="p-4 sm:p-5">
                                <PageChart spec={specs.corporate} rows={history} />
                                <ReportCorporateSales
                                    platforms={corporate}
                                    taken={taken}
                                    notes={notes}
                                    canEdit={canEdit}
                                    onSaveNote={(platform, note) => on.savePlatformNote(section.id, platform, note)}
                                />
                                {comments(section)}
                            </div>
                        </div>
                    )
                }

                // A section of his own: notes, nothing else.
                return (
                    <div key={section.id} className={card}>
                        {head(section)}
                        <div className="p-4 sm:p-5">
                            {comments(section)}
                            {!canEdit && commentsOf(section).length === 0 && (
                                <p className="text-sm text-muted">Nothing written for {name}.</p>
                            )}
                        </div>
                    </div>
                )
            })}

            {canEdit && <AddSection onAdd={on.addSection} />}
        </div>
    )
}
