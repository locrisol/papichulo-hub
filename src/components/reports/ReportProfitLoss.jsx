import { useState } from 'react'
import { fmtMoney, fmtPct } from '@/lib/format'
import { numberField } from '@/lib/numberInput'
import { wasChanged, startsOpen, figureGaps } from '@/lib/weeklyReport'
import {
    primaryButton, removeButton, secondaryButton, denseField, fieldClass, lockedField,
} from '@/lib/controlStyles'
import { useConfirm } from '@/context/confirm'
import AddButton from '@/components/ui/AddButton'

// The weekly profit and loss.
//
// Two kinds of line, and the difference between them is the whole design.
//
// The fixed overheads barely move. Rent is the same every week and typing it
// again every Monday is fifty chances a year to typo it, so each line carries
// what it was set to last week and sits locked. Opening one is a deliberate
// press, and a line that was opened and changed says so on the report, because
// an overhead that moved without explanation is the thing an owner will ask
// about.
//
// The exception is a line nothing carried into: the first report a restaurant
// writes, and any line added later. There is nothing for a lock to protect
// there, so it is open from the start and stays open while that week is being
// written.
//
// Third party delivery is the opposite. It changes every week and there is no
// rate that would hold, because promotions, penalties and goodwill credits all
// land in it. So it is typed, one euro figure per platform, and never locked.
//
// What is typed is the platform's own statement, which runs Monday to Sunday,
// a day behind our week. The cost that goes into the week is worked out from
// it: the share the platform kept over its statement's week, applied to what
// it took in ours. See statementWeek in weeklyReport.
//
// There is nowhere to type a delivery total. It is the platform lines added up,
// so it cannot say something the lines do not.
//
// Still to come: a chart per platform on the delivery costs, so what each one
// keeps can be watched week to week rather than read one week at a time. Forty
// three percent is only alarming once you can see it was thirty eight in May.

// Every line in this section is the same shape: something on the left naming
// it, figures and controls on the right, and occasionally a sentence
// underneath. The two halves stack on a phone and sit on one line from sm up.
//
// This used to be a single wrapping flex row, which is not a layout, it is a
// hope. Whether a row broke depended on how long the platform happened to be
// called and how wide its figure was, so Deliveroo and Uber Eats wrapped
// differently in the same list: the percentage ended up under the name on one
// and beside the box on the other. Two blocks that stack cannot do that.
function Row({ left, right, extra, tint }) {
    return (
        <div className={`py-2.5 px-3 border-b border-border last:border-b-0 ${tint || ''}`}>
            <div className="sm:flex sm:items-center sm:gap-3">
                <div className="flex items-center gap-2 min-w-0 sm:flex-1">{left}</div>
                <div className="flex items-center justify-end gap-3 mt-2 sm:mt-0">{right}</div>
            </div>
            {extra && <div className="mt-1.5">{extra}</div>}
        </div>
    )
}

// The money box on a row. Stretches on a phone, where nothing else is competing
// for the line and a box you have to aim at is a box you mistype into. Natural
// width above that.
//
// The width is on a wrapper, moneyCell, because denseField already says
// w-full and two widths on one box are settled by stylesheet order.
const moneyCell = 'flex-1 sm:flex-none sm:w-28'
const moneyBox = `${denseField} text-right tabular-nums`

// An open line has the orange edge, swapped in for denseField's own border
// rather than laid on top of it. The locked one is the same size, so opening
// and shutting a line does not move the column.
const openMoneyBox = moneyBox.replace('border-border', 'border-accent')
const lockedMoneyBox = `${lockedField} w-full px-2 py-1.5 text-base pointer-fine:text-sm text-right `
    + 'tabular-nums font-semibold'

// One standing cost. Locked until somebody opens it, unless it has never been
// set, in which case it is open from the start and stays open. On the first
// report every line is like that, and so is any line added afterwards.
function OverheadLine({ item, net, canEdit, onSave, onRename, onRemove, isNew = false, span = 'week' }) {
    const confirm = useConfirm()
    const never = startsOpen(item)
    const [open, setOpen] = useState(false)
    const [renaming, setRenaming] = useState(false)
    const [draft, setDraft] = useState(String(item.amount ?? ''))
    const [label, setLabel] = useState(item.label || '')

    const editing = canEdit && (never || open)

    const amount = Number(item.amount) || 0
    const share = net > 0 ? (amount / net) * 100 : null
    const changed = wasChanged(item)

    // Every overhead line can be renamed and dropped. The list the Hub offers
    // on a first report is a starting point, not a rule: a restaurant with no
    // equipment lease should not carry an empty line for it every week, and one
    // paying an alarm company should be able to say so.
    async function drop() {
        const ok = await confirm({
            title: `Remove ${item.label}?`,
            message: 'It goes from this week and stops carrying into the weeks after. Reports already sent '
                + 'keep their own copy and do not change.',
            confirmLabel: 'Remove',
        })
        if (ok) onRemove(item.id)
    }

    async function commitLabel() {
        setRenaming(false)
        const next = label.trim()
        if (!next || next === item.label) { setLabel(item.label || ''); return }
        await onRename(item.id, next)
    }

    async function commit() {
        // A line that has never been set stays open. Locking it the moment the
        // first figure is typed would mean pressing Open again to fix a typo,
        // which is the opposite of what the first report needs.
        if (!never) setOpen(false)
        // A line never typed, the way a monthly report's start, saves whatever
        // is typed, nought included: nought is an answer there, and with the
        // amount read as Number(null) || 0 a typed 0 looked like no change and
        // was never saved, so the month stayed held for it.
        if (item.amount == null) {
            if (draft === '') return
            await onSave(item.id, Number(draft))
            return
        }
        const next = draft === '' ? 0 : Number(draft)
        if (Math.abs(next - amount) < 0.005) return
        await onSave(item.id, next)
    }

    const left = renaming ? (
        <div className="flex-1 min-w-0">
            <input
                value={label}
                onChange={e => setLabel(e.target.value)}
                onBlur={commitLabel}
                onKeyDown={e => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') { setLabel(item.label || ''); setRenaming(false) }
                }}
                autoFocus
                aria-label="What this line is called"
                className={denseField}
            />
        </div>
    ) : canEdit ? (
        <button
            onClick={() => { setLabel(item.label || ''); setRenaming(true) }}
            title="Rename this line"
            className="flex-1 min-w-0 text-left text-sm text-gray-800 hover:text-accent-ink transition-colors"
        >
            {item.label}
        </button>
    ) : (
        <span className="flex-1 min-w-0 text-sm text-gray-800">{item.label}</span>
    )

    const right = (
        <>
            <div className={moneyCell}>
                {editing ? (
                    <input
                        {...numberField({ value: draft, onChange: setDraft, decimals: 2 })}
                        autoFocus={open}
                        placeholder="0.00"
                        onBlur={commit}
                        onKeyDown={e => {
                            if (e.key === 'Enter') e.currentTarget.blur()
                            if (e.key === 'Escape') { setDraft(String(item.amount ?? '')); setOpen(false) }
                        }}
                        aria-label={item.label}
                        className={openMoneyBox}
                    />
                ) : (
                    // The same box, disabled and greyed, rather than the figure
                    // as loose text. A field that turns into a line of writing
                    // when it is locked reads as a different thing from the one
                    // you typed into, and the eye has to find the column again
                    // every time one is opened and shut.
                    <input
                        type="text"
                        value={fmtMoney(amount)}
                        disabled
                        readOnly
                        aria-label={item.label}
                        className={lockedMoneyBox}
                    />
                )}
            </div>

            <span className="w-12 text-right text-xs tabular-nums text-muted">{fmtPct(share, 2)}</span>

            {canEdit && !editing && (
                <button
                    onClick={() => { setDraft(String(item.amount ?? '')); setOpen(true) }}
                    className="flex items-center gap-1 text-xs font-semibold text-muted hover:text-accent-ink transition-colors"
                    aria-label={`Edit ${item.label}`}
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="w-3.5 h-3.5">
                        <rect x="4" y="10" width="16" height="11" rx="2" />
                        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                    </svg>
                    Edit
                </button>
            )}

            {canEdit && (
                <button
                    onClick={drop}
                    aria-label={`Remove ${item.label}`}
                    className={removeButton}
                >
                    &times;
                </button>
            )}
        </>
    )

    return (
        <Row
            tint={changed || isNew ? 'bg-accent-light/40' : ''}
            left={left}
            right={right}
            extra={(changed || isNew) && (
                <span className="text-xs text-accent-ink">
                    {changed
                        ? `Changed this ${span}, was ${fmtMoney(item.carried_from)}. The report will say so.`
                        : `New this ${span}. The report will say so.`}
                </span>
            )}
        />
    )
}

// One platform: its statement typed as it came, the share it kept over the
// statement's own week, and what that comes to for ours.
//
// The box is the statement and only the statement. The cost for the week is
// said underneath in words, with the two takings it came from, so nobody has to
// take the arithmetic on trust.
function DeliveryLine({ row, statement, waiting, canEdit, onSave }) {
    const { platform } = row
    const [draft, setDraft] = useState(row.statement == null ? '' : String(row.statement))

    async function commit() {
        if (draft === '' && row.statement == null) return
        const next = draft === '' ? 0 : Number(draft)
        if (row.statement != null && Math.abs(next - row.statement) < 0.005) return
        await onSave(platform, next)
    }

    // A report sent before the statement week existed says what it said then.
    const said = row.legacy
        ? null
        : !row.typed
            ? `Type its statement for ${statement}.`
            : row.rate == null
                ? `Nothing taken ${statement}, so the statement counts as it stands.`
                // The percentage first and what it was taken against, since
                // that is the figure people ask about. His words, 27
                // September: "the percentage is calculated against X amount
                // and done Monday to Sunday as that's the way the cost reports
                // comes like".
                : `${fmtPct(row.rate, 2)} is what it kept of the ${fmtMoney(row.statementTaken)} it took ${statement}`
                    + `${waiting ? ' so far' : ''}, the days its statement covers. The same share of the `
                    + `${fmtMoney(row.weekTaken)} it took this week, Sunday to Saturday, is ${fmtMoney(row.cost)}.`

    return (
        <Row
            left={
                <>
                    <span className="flex-1 min-w-0 text-sm text-gray-800">{platform.name}</span>
                    {/* What the percentage beside it is worked out against,
                        the statement's Monday to Sunday. It showed this
                        week's Sunday to Saturday, which read as if the
                        percentage were of that (his, 12 October). The week's
                        own figure is in the sentence underneath. */}
                    <span className="text-xs tabular-nums text-muted whitespace-nowrap">
                        {row.legacy
                            ? `${fmtMoney(row.weekTaken)} taken`
                            : `${fmtMoney(row.statementTaken)} taken Mon to Sun`}
                    </span>
                </>
            }
            right={
                <>
                    {canEdit ? (
                        <div className={moneyCell}>
                            <input
                                {...numberField({ value: draft, onChange: setDraft, decimals: 2 })}
                                onBlur={commit}
                                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                                placeholder="Statement"
                                aria-label={`What ${platform.name}'s statement came to`}
                                className={moneyBox}
                            />
                        </div>
                    ) : (
                        <span className="flex-1 sm:flex-none sm:w-28 text-right text-sm tabular-nums font-semibold text-gray-900">
                            {fmtMoney(row.cost)}
                        </span>
                    )}
                    <span className={`w-14 text-right text-sm tabular-nums font-bold ${
                        row.rate == null ? 'text-muted' : 'text-gray-900'}`}>
                        {fmtPct(row.rate, 2)}
                    </span>
                </>
            }
            extra={said && (
                <span className={`text-xs ${row.typed ? 'text-muted' : 'text-accent-ink'}`}>{said}</span>
            )}
        />
    )
}

// One platform on a monthly report: one figure typed for the month, what it
// charged in commission and fees (his, 5 December 2026), and the share that is
// of what it took in the month. No statement week: a month's days are its own.
function MonthDeliveryLine({ row, month, canEdit, onSave }) {
    const { platform } = row
    const [draft, setDraft] = useState(row.amount == null ? '' : String(row.amount))

    // Nought is an answer, so it is saved; an empty box on a line never typed
    // is not.
    async function commit() {
        if (draft === '' && row.amount == null) return
        const next = draft === '' ? 0 : Number(draft)
        if (row.amount != null && Math.abs(next - row.amount) < 0.005) return
        await onSave(platform, next)
    }

    return (
        <Row
            left={
                <>
                    <span className="flex-1 min-w-0 text-sm text-gray-800">{platform.name}</span>
                    <span className="text-xs tabular-nums text-muted whitespace-nowrap">
                        {fmtMoney(row.taken)} taken
                    </span>
                </>
            }
            right={
                <>
                    {canEdit ? (
                        <div className={moneyCell}>
                            <input
                                {...numberField({ value: draft, onChange: setDraft, decimals: 2 })}
                                onBlur={commit}
                                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                                placeholder="0.00"
                                aria-label={`What ${platform.name} charged for ${month}`}
                                className={row.typed ? moneyBox : openMoneyBox}
                            />
                        </div>
                    ) : (
                        <span className="flex-1 sm:flex-none sm:w-28 text-right text-sm tabular-nums font-semibold text-gray-900">
                            {fmtMoney(row.amount)}
                        </span>
                    )}
                    <span className={`w-14 text-right text-sm tabular-nums font-bold ${
                        row.rate == null ? 'text-muted' : 'text-gray-900'}`}>
                        {fmtPct(row.rate, 2)}
                    </span>
                </>
            }
            extra={!row.typed && canEdit && (
                <span className="text-xs text-accent-ink">Type what it charged for {month}. 0 if nothing.</span>
            )}
        />
    )
}

// A plain line of figures: a name, an amount, a share. The totals and the run
// down to what was left. The monthly report draws its lines with it too.
export function FigureRow({ label, hint, amount, share, tint, strong }) {
    return (
        <Row
            tint={tint}
            left={
                <span className={`flex-1 min-w-0 text-sm ${strong ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
                    {label}
                    {hint && <span className="block text-xs font-normal text-muted">{hint}</span>}
                </span>
            }
            right={
                <>
                    <span className={`text-sm tabular-nums text-gray-900 ${strong ? 'font-semibold' : ''}`}>
                        {fmtMoney(amount)}
                    </span>
                    <span className="w-12 text-right text-xs tabular-nums text-muted">
                        {share == null ? '' : fmtPct(share, 2)}
                    </span>
                </>
            }
        />
    )
}

// `month` is the monthly report's month, 'November', for the words. Its
// overheads are typed once a month and fold the way a week's do, only a line
// that changed or is new shown (his, 5 December 2026). Its `rows` are
// monthDelivery's, one figure typed a platform for the month, where a week's
// are deliveryRows' statements.
export default function ReportProfitLoss({
    section, figures, rows = [], statement, waiting, canEdit, month = null,
    onSaveOverhead, onSaveDelivery, onAddOverhead, onRenameOverhead, onRemoveOverhead,
}) {
    const [adding, setAdding] = useState(false)
    const [name, setName] = useState('')

    const overheads = section.items.filter(i => i.kind === 'overhead')
    // The first report a restaurant writes: nothing carried into any line, so
    // there is nothing for a lock to protect.
    const firstTime = overheads.length > 0 && overheads.every(startsOpen)
    // Every line the first time. After that only one that moved or is new,
    // the rest folded, which is what the mail shows. See overheadsToShow.
    const shownOverheads = firstTime ? overheads : overheads.filter(i => startsOpen(i) || wasChanged(i))
    const sameOverheads = overheads.filter(i => !shownOverheads.includes(i))
    // A report frozen before standing was kept has it as the lines added up.
    const standing = figures.standing ?? overheads.reduce((t, i) => t + (Number(i.amount) || 0), 0)
    const legacy = rows.some(r => r.legacy)

    const net = figures.net
    const span = month ? 'month' : 'week'
    const gaps = figureGaps(figures, span)

    return (
        <div>
            {/* DELIVERY */}
            <p className="text-xs font-bold text-muted uppercase tracking-wider mb-1">
                Third party delivery costs
            </p>
            {/* Said once, above the lines, because it is the one thing about
                this section nobody would guess: the figure typed is not the
                figure the week is charged. A month's is. */}
            <p className="text-xs text-muted mb-2">
                {month
                    ? `Type what each platform charged for ${month}, its commission and fees, from its statements
                        or invoices for the month. The share beside it is of what it took in ${month}.`
                    : legacy
                    ? 'The statement each platform sent, as it was entered when this report went out.'
                    : `Type each platform's statement as it came. The platforms bill Monday to Sunday, a day
                        behind our week, so each statement covers ${statement}. The share it kept over those
                        days is applied to what it took in this week, and that is its cost here.`}
            </p>

            <div className="rounded-lg border border-border bg-white overflow-hidden">
                {rows.map(row => (month ? (
                    <MonthDeliveryLine
                        key={row.platform.id}
                        row={row}
                        month={month}
                        canEdit={canEdit}
                        onSave={onSaveDelivery}
                    />
                ) : (
                    <DeliveryLine
                        key={row.platform.id}
                        row={row}
                        statement={statement}
                        waiting={waiting}
                        canEdit={canEdit}
                        onSave={onSaveDelivery}
                    />
                )))}

                {rows.length === 0 && (
                    <p className="px-3 py-3 text-sm text-muted">
                        {month
                            ? `No online platform took anything in ${month}.`
                            : 'No online platforms are set up for this restaurant yet.'}
                    </p>
                )}

                <FigureRow
                    strong
                    tint="bg-app-bg"
                    label="Total"
                    hint={`The share beside it is of this ${span}'s net sales.`}
                    amount={figures.deliveryTotal}
                    share={net > 0 ? (figures.deliveryTotal / net) * 100 : null}
                />
            </div>

            {/* OVERHEADS */}
            <p className="text-xs font-bold text-muted uppercase tracking-wider mt-6 mb-1">
                Fixed overhead
            </p>
            <p className="text-xs text-muted mb-2">
                {month && firstTime
                    ? `This is the first monthly report here, so every line is open. Type each from ${month}'s bills, 0 for any there was none of, and remove any that will never apply. From next month they carry and lock.`
                    : month
                    ? `Locked at what each was last month, and only a line that changed or is new is shown. The rest are folded under the lines the same as last month. Edit one to type ${month}'s bill.`
                    : firstTime
                    ? 'Nothing has been set for this restaurant yet, so every line is open. Fill in what you know, and remove any that will never apply. From next week they carry and lock.'
                    : 'Locked at what each was last week, and only a line that changed or is new is shown. The rest are folded under the lines the same as last week. Edit one to change it, and it carries forward from then on.'}
            </p>

            <div className="rounded-lg border border-border bg-white overflow-hidden">
                {shownOverheads.map(item => (
                    <OverheadLine
                        key={item.id}
                        item={item}
                        net={net}
                        canEdit={canEdit}
                        isNew={!firstTime && startsOpen(item)}
                        span={span}
                        onSave={onSaveOverhead}
                        onRename={onRenameOverhead}
                        onRemove={onRemoveOverhead}
                    />
                ))}

                {/* The rest folded away, the same as the mail, which shows only
                    what moved (his, 7 October): eleven lines the same as last
                    week are eleven lines nobody reads. */}
                {sameOverheads.length > 0 && (
                    <details className="border-b border-border">
                        <summary className="cursor-pointer px-3 py-2.5 text-sm text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                            {sameOverheads.length} {sameOverheads.length === 1 ? 'line' : 'lines'}
                            {` the same as last ${span}`}
                        </summary>
                        <div className="border-t border-border">
                            {sameOverheads.map(item => (
                                <OverheadLine
                                    key={item.id}
                                    item={item}
                                    net={net}
                                    canEdit={canEdit}
                                    onSave={onSaveOverhead}
                                    onRename={onRenameOverhead}
                                    onRemove={onRemoveOverhead}
                                />
                            ))}
                        </div>
                    </details>
                )}

                {/* The overheads only. It used to be figures.overhead, which
                    has the delivery costs in it as well, so the total did not
                    add up to the lines above it and said more than the mail. */}
                <FigureRow
                    strong
                    tint="bg-app-bg"
                    label="Total fixed overhead"
                    hint={!firstTime && shownOverheads.length === 0 && overheads.length > 0 ? `No change from last ${span}` : null}
                    amount={standing}
                    share={net > 0 ? (standing / net) * 100 : null}
                />
            </div>

            {canEdit && (
                <div className="mt-2">
                    {adding ? (
                        <div className="flex flex-wrap gap-2">
                            <div className="flex-1 min-w-[10rem]">
                                <input
                                    value={name}
                                    onChange={e => setName(e.target.value)}
                                    autoFocus
                                    placeholder="What is it called"
                                    className={fieldClass}
                                />
                            </div>
                            <button
                                onClick={async () => {
                                    if (!name.trim()) return
                                    await onAddOverhead(name.trim())
                                    setName('')
                                    setAdding(false)
                                }}
                                className={primaryButton()}
                            >
                                Add
                            </button>
                            <button onClick={() => { setName(''); setAdding(false) }} className={secondaryButton}>
                                Cancel
                            </button>
                        </div>
                    ) : (
                        <AddButton onClick={() => setAdding(true)}>Add a line</AddButton>
                    )}
                </div>
            )}

            {/* WHAT IS LEFT */}
            <p className="text-xs font-bold text-muted uppercase tracking-wider mt-6 mb-2">
                What is left
            </p>

            <div className="rounded-lg border border-border bg-white overflow-hidden">
                <FigureRow label="Net sales" amount={figures.net} share={null} />
                <FigureRow
                    label="Total cost of sales"
                    hint="food, packaging and cleaning, and labour"
                    amount={figures.costOfSales}
                    share={figures.costOfSalesPct}
                />
                <FigureRow
                    strong
                    tint="bg-app-bg"
                    label="Gross profit"
                    amount={figures.grossProfit}
                    share={figures.grossProfitPct}
                />
                <FigureRow
                    label="Less fixed overhead"
                    amount={standing}
                    share={net > 0 ? (standing / net) * 100 : null}
                />
                <FigureRow
                    label="Less third party delivery"
                    amount={figures.deliveryTotal}
                    share={net > 0 ? (figures.deliveryTotal / net) * 100 : null}
                />
            </div>

            <div className="mt-3 rounded-lg bg-sidebar text-white p-4">
                <p className="text-xs font-bold uppercase tracking-wider opacity-75 mb-1">Net earnings</p>
                <p className="font-serif text-3xl font-bold leading-none tabular-nums">
                    {fmtMoney(figures.earnings)}
                </p>
                <p className="text-sm mt-2 tabular-nums opacity-85">
                    {fmtPct(figures.earningsPct, 2)} of net sales
                </p>
            </div>

            {/* Against net, like every other percentage on the report.
                The old spreadsheet printed this one line against gross while
                working everything above it out against net, so a week reading
                13.6% there reads 14.8% here. Nothing about the week changed:
                the two rows had simply been measuring against different
                things, and one denominator throughout is the only way the
                report adds up when read down the page. */}

            {gaps.length > 0 && (
                <div className="mt-4 rounded-lg border border-accent/50 bg-accent-light/50 p-4">
                    <p className="text-sm font-bold text-accent-ink mb-1">
                        These figures are not finished
                    </p>
                    <ul className="text-sm text-accent-ink space-y-1 list-disc pl-5">
                        {gaps.map(gap => <li key={gap}>{gap}</li>)}
                    </ul>
                    <p className="text-xs text-accent-ink/80 mt-2">
                        Once the missing hours and invoices are entered, these figures update on their own.
                    </p>
                </div>
            )}
        </div>
    )
}
