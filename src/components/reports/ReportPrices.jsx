import { Fragment, useState } from 'react'
import { fmtMoney, namesList } from '@/lib/format'
import { shortDate, dayLabel } from '@/lib/dates'
import { CLAIM_KINDS } from '@/lib/invoiceClaims'
import { backByReason, decisionsFrom, weeklyWords, fromAnotherSupplier } from '@/lib/invoiceReport'
import { canJoinCodes, canBuyBoth } from '@/lib/priceEvents'
import SupplierBadge from '@/components/ui/SupplierBadge'
import {
    badge, rowButton, compactField, tableHeadRow, tableHeadCell,
} from '@/lib/controlStyles'

// Prices and suppliers, on the weekly report.
//
// Agreed on 25 September 2026 from four drawings: four figures an owner reads
// in five seconds, then a card for each kind of thing with every row still
// listed, the things somebody has to decide in a box on top, and the whole
// ledger folded away underneath for anybody checking against the paper.
//
// Everything it says is worked out in invoiceReport.js, and on a report that
// has gone out it is read from what was frozen, so the page and the mail can
// never tell the week two ways.

const TILE = {
    down: 'bg-green-50 border-green-200',
    up: 'bg-red-50 border-red-200',
    warn: 'bg-amber-50 border-amber-200',
    back: 'bg-app-bg border-border',
    quiet: 'bg-white border-border',
}

const PILL = {
    up: 'bg-red-50 text-red-700 border-red-200',
    down: 'bg-green-50 text-green-700 border-green-200',
    warn: 'bg-amber-50 text-amber-800 border-amber-200',
    grey: 'bg-gray-100 text-gray-700 border-gray-300',
}

const signed = n => `${n > 0 ? '+' : ''}${fmtMoney(n)}`
const pct = n => (n == null ? '' : `${n > 0 ? '+' : ''}${Number(n).toFixed(1)}%`)
// Two places, always. Four was the precision prices are kept at, and on a
// report it only made every figure harder to read (his word, 26 September).
const priceText = value => fmtMoney(value)
const toneOf = n => (n > 0.004 ? 'up' : n < -0.004 ? 'down' : 'quiet')

const WHY = {
    pack: 'The invoice does not say how many are in a case, so there is no price for one.',
    weight: 'Recipes count it by weight and it is sold one at a time, so nothing on the invoice says what one weighs.',
    units: 'The price the Hub has and the invoice are not counted the same way. Check the price on the product.',
}

export default function ReportPrices({
    section, canDecide, canEdit, busy, jobs, onCostFrom, onMakeUsual, onRenumber, onGiveReason, onPutOnList,
    onBuyBoth,
}) {
    if (!section) return null
    const t = section.totals || {}
    const decisions = canDecide ? decisionsFrom(section) : []

    return (
        <div>
            {/* Where it came from, before anything else: only a document read
                line by line says anything about a price. See readFrom. */}
            {/* Once Not checked lists the typed suppliers, this says only
                what was read. A report sent before it keeps the whole line. */}
            {section.readFrom && (
                <ReadFrom words={section.notChecked && section.readFrom.readWords
                    ? section.readFrom.readWords
                    : section.readFrom.words}
                />
            )}

            {decisions.length > 0 && (
                <Decisions
                    items={decisions}
                    busy={busy}
                    onCostFrom={onCostFrom}
                    onMakeUsual={onMakeUsual}
                    onRenumber={onRenumber}
                    onGiveReason={onGiveReason}
                    onBuyBoth={onBuyBoth}
                />
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
                <Tile
                    tone={toneOf(t.moves)}
                    label="Same product, new price"
                    value={section.moves.length ? signed(t.moves) : 'None'}
                    sub={section.moves.length
                        ? `${section.moves.length} ${section.moves.length === 1 ? 'product' : 'products'}, `
                            + (t.movesUp && t.movesDown ? `${t.movesUp} up and ${t.movesDown} down`
                                : t.movesUp ? (t.movesUp === 1 ? 'up' : 'all up') : (t.movesDown === 1 ? 'cheaper' : 'all cheaper'))
                        : 'Every code cost what it did'}
                />
                {/* The card that replaced the two about switching (19 October
                    2026). A report sent before it keeps the old tile. */}
                {section.offList ? (
                    <Tile
                        tone={toneOf(t.offList)}
                        label="Not what we should be buying"
                        value={t.offListCount ? signed(t.offList) : 'None'}
                        sub={t.offListCount
                            ? `${t.offListCount} ${t.offListCount === 1 ? 'product' : 'products'}`
                                + (t.offListDishes ? `, ${t.offListDishes} ${t.offListDishes === 1 ? 'dish' : 'dishes'} over ${section.threshold}%` : '')
                            : 'Everything was on the Recommended list'}
                    />
                ) : (
                    <Tile
                        tone={toneOf(t.switches)}
                        label="Bought as something else"
                        value={section.switches.length ? signed(t.switches) : 'None'}
                        sub={section.switches.length
                            ? `${section.switches.length} ${section.switches.length === 1 ? 'product' : 'products'}`
                            : 'Everything was the usual one'}
                    />
                )}
                <Tile
                    tone={t.recipes ? 'warn' : 'quiet'}
                    label="Recipes out of line"
                    value={String(t.recipes || 0)}
                    sub={t.cannot
                        ? `and ${t.cannot} that cannot be compared`
                        : section.recipesOff
                            ? `${section.threshold}% or more off what we pay`
                            : `more than ${section.threshold}% off what we pay`}
                />
                <Tile
                    tone={section.back.length || t.owedCount ? 'back' : 'quiet'}
                    label="Came back"
                    value={fmtMoney(t.back)}
                    sub={`${section.back.length} credit ${section.back.length === 1 ? 'note' : 'notes'}`
                        + (t.owedCount ? `, ${t.owedCount} still owed` : '')}
                />
            </div>

            <WeekInShort section={section} />

            {section.usualShop && <UsualShop shop={section.usualShop} read={section.readFrom} />}

            {section.offList
                ? <OffList rows={section.offList} threshold={section.threshold} />
                : <NotRecommended rows={section.notRecommended} />}
            <Waiting rows={section.waiting} total={t.waiting} />
            <NotChecked rows={section.notChecked} total={t.notChecked} />

            <Moves moves={section.moves} doubtful={section.doubtful || []} />
            <Elsewhere rows={section.elsewhere || []} />
            {!section.offList && <Switches switches={section.switches} />}
            {section.recipesOff
                ? <RecipesOff recipes={section.recipesOff} cannot={section.recipes.filter(r => r.state === 'cannot')} checkedOn={section.checkedOn} threshold={section.threshold} />
                : <Recipes recipes={section.recipes} checkedOn={section.checkedOn} threshold={section.threshold} />}
            <Back
                back={section.back}
                reasons={section.reasons}
                owed={section.owed}
                earlier={section.earlier || []}
                total={t.back}
                canEdit={canEdit}
                jobs={jobs}
                busy={busy}
                onPutOnList={onPutOnList}
            />
            <NewCodes codes={section.newCodes} />
            <Ledger section={section} />
        </div>
    )
}

// ---------------------------------------------------------------------------
// The things somebody has to decide
// ---------------------------------------------------------------------------

function Decisions({ items, busy, onCostFrom, onMakeUsual, onRenumber, onGiveReason, onBuyBoth }) {
    return (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 sm:px-4 mb-4">
            <p className="text-sm font-bold text-amber-800">
                {items.length} {items.length === 1 ? 'thing' : 'things'} to decide
            </p>
            <div className="mt-1">
                {items.map(item => (
                    <Decision
                        key={`${item.kind}:${item.productId || item.id}:${item.code || ''}`}
                        item={item}
                        busy={busy}
                        onCostFrom={onCostFrom}
                        onMakeUsual={onMakeUsual}
                        onRenumber={onRenumber}
                        onGiveReason={onGiveReason}
                        onBuyBoth={onBuyBoth}
                    />
                ))}
            </div>
            <p className="text-xs text-amber-800 mt-2">
                Nothing here has to be answered this week. Anything left is on next week&apos;s report too.
            </p>
        </div>
    )
}

function Decision({ item, busy, onCostFrom, onMakeUsual, onRenumber, onGiveReason, onBuyBoth }) {
    const [reason, setReason] = useState('')
    const key = `${item.kind}:${item.productId || item.id}:${item.code || ''}`
    // Each button has its own key, so the one pressed is the one that says so.
    const saving = action => busy === `${key}:${action}`

    let words
    let buttons
    if (item.kind === 'recipe') {
        const more = item.gap > 0
        words = (
            <>
                <b>{item.name}.</b> Recipes cost it at {fmtMoney(item.recipe)} {item.unit} and
                {item.averaged
                    ? ` it averaged ${fmtMoney(item.paid)} over the last ${item.averaged.deliveries} deliveries`
                    : ` the last one, on ${shortDate(item.paidOn)}, was ${fmtMoney(item.paid)}`}
                : {Math.abs(item.gap).toFixed(0)}% {more ? 'more' : 'less'} than recipes say.
            </>
        )
        buttons = (
            <button type="button" disabled={!!busy} onClick={() => onCostFrom(item, `${key}:cost`)} className={rowButton('good')}>
                {saving('cost') ? 'Saving...' : `Cost from ${fmtMoney(item.paid)} ${item.unit}`}
            </button>
        )
    } else if (item.kind === 'usual') {
        // Another supplier names both and what it would be worth a week, where
        // the one that was bought names neither (14 December 2026).
        const across = fromAnotherSupplier(item) && !(item.renumbered && canJoinCodes(item))
        const weekly = weeklyWords(item)
        words = across ? (
            <>
                <b>{item.name}.</b> The last three deliveries were from {item.supplier} ({item.bought}, code {item.code}),
                not {item.usualSupplier}, where recipes cost it from. {item.supplier} charges {fmtMoney(item.per)} {item.unit} and{' '}
                {item.usualFrom === 'recipes' ? `recipes cost it at ${fmtMoney(item.usualPer)}` : `${item.usualSupplier} ${fmtMoney(item.usualPer)}`}
                {weekly ? `, ${weekly}` : ''}. Is it the usual one now?
            </>
        ) : (
            <>
                <b>{item.name}.</b> The last three deliveries were {item.bought} (code {item.code}), not the
                one recipes cost from. {item.renumbered && canJoinCodes(item)
                    ? 'It looks like a code update.'
                    : `Is it the usual one now? The Hub has it at ${fmtMoney(item.rowPer)} ${item.unit}.`}
            </>
        )
        buttons = (
            <>
                {item.renumbered && canJoinCodes(item) && (
                    <button type="button" disabled={!!busy} onClick={() => onRenumber(item, `${key}:renumber`)} className={rowButton('good')}>
                        {saving('renumber') ? 'Saving...' : 'Same thing, this is a code update'}
                    </button>
                )}
                {canBuyBoth(item) && (
                    <button type="button" disabled={!!busy} onClick={() => onBuyBoth(item, `${key}:both`)} className={rowButton('good')}>
                        {saving('both') ? 'Saving...' : 'Same thing, we usually buy both'}
                    </button>
                )}
                <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => onMakeUsual(item, `${key}:usual`)}
                    className={rowButton(item.renumbered && canJoinCodes(item) ? 'plain' : 'good')}
                >
                    {saving('usual') ? 'Saving...' : 'Make it the usual one'}
                </button>
            </>
        )
    } else if (item.kind === 'renumbered') {
        words = (
            <>
                <b>{item.name}.</b> {item.bought} (code {item.code}) looks like {item.usualName}
                {item.usualCode ? ` (code ${item.usualCode})` : ''} under {item.newer ? 'a newer' : 'an older'} code
                {item.change == null ? '.' : item.change === 0 ? ', at the same price.' : `, ${pct(item.change)} ${item.unit}.`}
            </>
        )
        buttons = (
            <>
                <button type="button" disabled={!!busy} onClick={() => onRenumber(item, `${key}:renumber`)} className={rowButton('good')}>
                    {saving('renumber') ? 'Saving...' : 'Same thing, this is a code update'}
                </button>
                {canBuyBoth(item) && (
                    <button type="button" disabled={!!busy} onClick={() => onBuyBoth(item, `${key}:both`)} className={rowButton('good')}>
                        {saving('both') ? 'Saving...' : 'Same thing, we usually buy both'}
                    </button>
                )}
            </>
        )
    } else {
        words = (
            <>
                <b>{item.what}</b>, {fmtMoney(item.unexplained)} back on {shortDate(item.date)}
                {item.number ? ` (${item.number})` : ''}. Nothing was logged at the door, so the report
                cannot say why.
            </>
        )
        buttons = (
            <>
                <label className="sr-only" htmlFor={`reason-${item.id}`}>Why it came back</label>
                <div>
                    <select
                        id={`reason-${item.id}`}
                        value={reason}
                        onChange={e => setReason(e.target.value)}
                        className={compactField}
                    >
                        <option value="">Why?</option>
                        {/* Something else says what in a note at the door, and
                            there is no note here, so it would be no reason at all. */}
                        {CLAIM_KINDS.filter(kind => kind.value !== 'something_else').map(kind => (
                            <option key={kind.value} value={kind.value}>{kind.label}</option>
                        ))}
                    </select>
                </div>
                <button
                    type="button"
                    disabled={!!busy || !reason}
                    onClick={() => onGiveReason(item, reason, `${key}:reason`)}
                    className={rowButton('good')}
                >
                    {saving('reason') ? 'Saving...' : 'Give the reason'}
                </button>
            </>
        )
    }

    return (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] items-center py-2.5 border-t border-amber-200 first:border-t-0">
            <p className="text-sm text-gray-900">{words}</p>
            <div className="flex flex-wrap gap-2 sm:justify-end">{buttons}</div>
        </div>
    )
}

// ---------------------------------------------------------------------------
// The four figures
// ---------------------------------------------------------------------------

// The figure never wraps: a line may break after a minus sign, and on a phone
// "-€106.82" came out as the minus over the money. One step smaller below sm,
// where a tile is half a phone wide, so even "-€1,106.82" fits on its line.
function Tile({ tone, label, value, sub }) {
    return (
        <div className={`rounded-lg border px-3 py-2.5 ${TILE[tone] || TILE.quiet}`}>
            <p className="text-xs font-bold text-muted uppercase tracking-wider">{label}</p>
            <p className="font-serif text-xl sm:text-2xl font-bold text-gray-900 tabular-nums mt-1 leading-tight whitespace-nowrap">{value}</p>
            <p className="text-xs text-muted mt-1">{sub}</p>
        </div>
    )
}

// ---------------------------------------------------------------------------
// The week in short
// ---------------------------------------------------------------------------

// One row for each kind of thing, his choice on 26 September (A on the page).
//
// The sentences it replaced ran a supplier's long description, a product name
// and a percentage together three to a line. Here a label says what kind of
// thing it is, each product is a chip with its change, and the money sits on
// the right. Only the Hub's own name is used; the supplier's words are in the
// card underneath, where there is room for them.
const KIND = {
    down: 'bg-green-50 text-green-700 border-green-200',
    up: 'bg-red-50 text-red-700 border-red-200',
    grey: 'bg-gray-100 text-gray-700 border-gray-300',
    warn: 'bg-amber-50 text-amber-800 border-amber-200',
    back: 'bg-green-50/60 text-green-800 border-green-200',
}

// How many chips a row shows before it says how many more there are.
const CHIPS = 4

function WeekInShort({ section }) {
    const t = section.totals || {}
    const moves = section.moves || []
    const doubtful = section.doubtful || []
    // Absent on a report frozen before 14 December 2026.
    const elsewhere = section.elsewhere || []
    const switches = section.switches || []
    const recipes = section.recipes || []
    const reasons = section.reasons || []
    const owed = section.owed || []
    // Absent on a report frozen before 1 October.
    const earlier = section.earlier || []

    const movesKind = !moves.length ? 'grey' : t.movesUp && t.movesDown ? 'grey' : t.movesUp ? 'up' : 'down'
    const movesLabel = !moves.length ? 'Same code'
        : t.movesUp && t.movesDown ? 'New price, same code'
            : t.movesUp ? 'Dearer, same code' : 'Cheaper, same code'

    const away = elsewhere.filter(x => !x.cannot)
    // Mixed, it only says another supplier; all one way, which way.
    const awayKind = t.elsewhereUp && t.elsewhereDown ? 'grey' : t.elsewhereUp ? 'up' : 'down'
    const awayLabel = t.elsewhereUp && t.elsewhereDown ? 'Another supplier'
        : t.elsewhereUp ? 'Dearer, another supplier' : 'Cheaper, another supplier'

    const compared = [...switches].filter(x => !x.cannot)
    const offList = section.offList ? section.offList.filter(x => !x.quiet) : null
    const off = recipes.filter(r => r.state !== 'cannot')
    const cannot = recipes.filter(r => r.state === 'cannot')
    const shownOff = section.recipesOff
        ? section.recipesOff.map(r => ({ key: `${r.kind}:${r.id}`, name: r.name, change: r.change }))
        : off.map(r => ({ key: r.productId, name: r.name, change: r.gap }))

    return (
        <div className="mt-4 rounded-lg border border-border overflow-hidden">
            <ShortRow
                kind={movesKind}
                label={movesLabel}
                quiet={moves.length || doubtful.length ? null : 'Every code cost what it did'}
                money={moves.length ? signed(t.moves) : null}
                under="this week"
            >
                {moves.slice(0, CHIPS).map(m => <Chip key={m.key} name={m.name} change={m.change} />)}
                {moves.length > CHIPS && <More count={moves.length - CHIPS} />}
                {doubtful.map(m => <Chip key={m.key} name={m.name} note="check the invoice" tone="warn" />)}
            </ShortRow>

            {elsewhere.length > 0 && (
                <ShortRow
                    kind={away.length ? awayKind : 'grey'}
                    label={away.length ? awayLabel : 'Another supplier'}
                    money={away.length ? signed(t.elsewhere) : null}
                    under="against the usual supplier"
                >
                    {elsewhere.slice(0, CHIPS).map(x => (x.cannot
                        ? <Chip key={x.key} name={x.name} note="can't compare" tone="grey" />
                        : <Chip key={x.key} name={x.name} change={x.change} />))}
                    {elsewhere.length > CHIPS && <More count={elsewhere.length - CHIPS} />}
                </ShortRow>
            )}

            {offList ? (
                <ShortRow
                    kind="grey"
                    label="Not on the list"
                    quiet={offList.length ? null : 'Everything was on the Recommended list'}
                    money={offList.length ? signed(t.offList) : null}
                    under="against the list"
                >
                    {offList.slice(0, CHIPS).map(x => (x.change == null
                        ? <Chip key={x.productId} name={x.name} note="no price to compare" tone="grey" />
                        : <Chip key={x.productId} name={x.name} change={x.change} />))}
                    {offList.length > CHIPS && <More count={offList.length - CHIPS} />}
                </ShortRow>
            ) : (
                <ShortRow
                    kind="grey"
                    label="Bought instead"
                    quiet={switches.length ? null : 'Everything was the usual one'}
                    money={compared.length ? signed(t.switches) : null}
                    under="against the usual"
                >
                    {compared.slice(0, CHIPS).map(x => (
                        <Chip key={`${x.productId}:${x.code}`} name={x.name} change={x.change} />
                    ))}
                    {switches.length > Math.min(CHIPS, compared.length) && (
                        <More count={switches.length - Math.min(CHIPS, compared.length)} />
                    )}
                </ShortRow>
            )}

            {/* The dishes and mix recipes since 22 October 2026, the
                ingredients on a report sent before. */}
            <ShortRow
                kind={shownOff.length ? 'warn' : 'grey'}
                label="Recipes off"
                quiet={shownOff.length || cannot.length ? null : `Every recipe is within ${section.threshold}% of what was paid`}
                money={String(shownOff.length)}
            >
                {shownOff.slice(0, CHIPS).map(r => <Chip key={r.key} name={r.name} change={r.change} />)}
                {shownOff.length > CHIPS && <More count={shownOff.length - CHIPS} />}
                {cannot.map(r => <Chip key={r.productId} name={r.name} note="can't compare" tone="grey" />)}
            </ShortRow>

            <ShortRow
                kind={section.back.length ? 'back' : 'grey'}
                label="Came back"
                quiet={reasons.length || owed.length || earlier.length ? null : 'Nothing came back this week'}
                money={fmtMoney(t.back)}
                under={`${section.back.length} credit ${section.back.length === 1 ? 'note' : 'notes'}`}
            >
                {reasons.map(r => (
                    <span key={r.kind} className={`${badge} border bg-white text-gray-700 border-gray-300`}>
                        <i className="inline-block w-2 h-2 mr-1.5 rounded-sm" style={{ background: r.colour }} />
                        {r.label} <b className="tabular-nums">{fmtMoney(r.money)}</b>
                    </span>
                ))}
                {owed.length > 0 && (
                    <span className={`${badge} border ${KIND.warn}`}>
                        {t.owed ? `${fmtMoney(t.owed)} still owed` : `${owed.length} still owed`}
                    </span>
                )}
                {/* Off, as the card says, not back: an open claim comes off
                    before anything is credited, and in this row beside the
                    credit notes it read as money received. */}
                {earlier.length > 0 && (
                    <span className={`${badge} border ${KIND.grey}`}>
                        {fmtMoney(t.earlier)} off for an earlier week
                    </span>
                )}
            </ShortRow>
        </div>
    )
}

function ShortRow({ kind, label, quiet, money, under, children }) {
    return (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[10rem_minmax(0,1fr)_auto] gap-x-3 gap-y-2 items-center px-3 py-2.5 border-b border-border last:border-b-0">
            <span className={`${badge} border justify-self-start ${KIND[kind] || KIND.grey}`}>{label}</span>
            <div className="col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto flex flex-wrap gap-1.5 min-w-0">
                {quiet ? <span className="text-sm text-muted">{quiet}</span> : children}
            </div>
            <div className="text-right col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto">
                {money != null && <p className="text-sm font-bold tabular-nums text-gray-900">{money}</p>}
                {money != null && under && <p className="text-xs text-muted">{under}</p>}
            </div>
        </div>
    )
}

function Chip({ name, change, note, tone }) {
    if (note) {
        return <span className={`${badge} border ${KIND[tone] || KIND.grey}`}>{name}, {note}</span>
    }
    return (
        <span className={`${badge} border bg-white text-gray-800 border-gray-300`}>
            {name}{' '}
            <b className={`tabular-nums ${change > 0 ? 'text-red-700' : change < 0 ? 'text-green-700' : 'text-gray-600'}`}>
                {change > 0 ? '+' : ''}{Math.round(change)}%
            </b>
        </span>
    )
}

function More({ count }) {
    return <span className={`${badge} border border-dashed border-gray-300 text-muted`}>+ {count} more</span>
}

// ---------------------------------------------------------------------------
// The cards
// ---------------------------------------------------------------------------

function Card({ title, sub, empty, children, count }) {
    return (
        <div className="rounded-lg border border-border overflow-hidden mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2.5 bg-app-bg border-b border-border">
                <h3 className="text-sm font-bold text-gray-900">{title}</h3>
                <p className="text-xs text-muted">{sub}</p>
            </div>
            {count ? children : <p className="px-3 py-2.5 text-sm text-muted">{empty}</p>}
        </div>
    )
}

// Each row lays out its own columns, so none of them may size itself to its
// words: an auto last column was as wide as the longest line under the money,
// and Green Peppers' chart sat to the left of every other one. A share each,
// and the words wrap.
function Row({ children }) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-2 sm:gap-4 items-center px-3 py-2.5 border-b border-border last:border-b-0">
            {children}
        </div>
    )
}

// "Read from: Sysco Ireland (18 invoices ...)", the label in bold the way the
// mail sets its headlines.
function ReadFrom({ words }) {
    const at = words.indexOf(': ')
    return (
        <p className="text-sm text-gray-700 mb-3">
            {at === -1 ? words : <><b className="text-gray-900">{words.slice(0, at + 1)}</b> {words.slice(at + 2)}</>}
        </p>
    )
}

function Pill({ tone, children }) {
    return <span className={`${badge} border ${PILL[tone] || PILL.grey}`}>{children}</span>
}

// What a usual week's buying costs at each week's prices, each group on its
// own, against 8 weeks ago (the owners' ask, 27 October 2026). See usualShop.
// Not on a report saved before it.
//
// "X a week at this week's prices, Y on 29 Aug" read as this week's buying
// against an older week's, which it is not: it is the same average week priced
// twice. So the sub says the quantities are the same and each price has a line
// of its own (his pick, 1 November 2026).
function UsualShop({ shop, read }) {
    const readMoney = (read?.read || []).reduce((t, s) => t + s.money, 0)
    const allMoney = readMoney + (read?.typed || []).reduce((t, s) => t + s.money, 0)
    const share = allMoney > 0 ? Math.round((100 * readMoney) / allMoney) : null
    const names = (read?.read || []).map(s => s.name)
    const since = shortDate(shop.since)
    return (
        <Card
            title="Our usual shop"
            sub="Our average week of buying: the same quantities priced at two dates, so only prices move it"
            empty="Nothing has been read line by line yet, so there is no shop to price."
            count={shop.groups.length}
        >
            {shop.groups.map(g => (
                <Row key={g.group}>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">{g.label}</p>
                        <p className="text-xs text-muted">At {since} prices: {fmtMoney(g.was)}</p>
                        <p className="text-xs text-muted">At this week's prices: {fmtMoney(g.now)}</p>
                        <p className="text-xs text-muted">
                            {g.products} {g.products === 1 ? 'product' : 'products'}, averaged over the last {shop.weeks} weeks
                        </p>
                    </div>
                    <ShopLine series={g.series} up={g.money > 0} />
                    <Money change={g.change} effect={g.money} under="a week" />
                    {g.movers.length > 0 && (
                        <p className="sm:col-span-3 text-xs text-muted">
                            Most of it: {g.movers.map((m, i) => (
                                <Fragment key={m.name}>
                                    {i > 0 ? ', ' : ''}{m.name} <span className="whitespace-nowrap">{signed(m.money)}</span>
                                </Fragment>
                            ))}
                        </p>
                    )}
                    {g.elsewhere && <ShopElsewhere words={g.elsewhere.words} />}
                </Row>
            ))}
            {shop.groups.length > 0 && names.length > 0 && (
                <p className="px-3 py-2.5 text-xs text-muted">
                    Only invoices read line by line: {namesList(names)}
                    {share != null && share < 100 ? `, ${share}% of this week's purchases` : ''}. The rest joins once it is read too.
                </p>
            )}
        </Card>
    )
}

// The part of a group's move that came from buying at another supplier, kept
// for the 8 weeks the shop compares over. The words are worked out with the
// figures, "€19.11 a week less (Coca Cola cans, Coca Cola Zero cans)", and the
// mail says the same.
function ShopElsewhere({ words }) {
    const at = words.indexOf(' (')
    return (
        <p className="sm:col-span-3 text-xs text-muted">
            <b className="text-gray-900">From buying at another supplier:</b>{' '}
            {at === -1 ? words : <><span className="whitespace-nowrap">{words.slice(0, at)}</span>{words.slice(at)}</>}
        </p>
    )
}

// The usual shop at each week end, oldest first, one point a week.
//
// Never drawn closer than SHOP_SPAN of what the shop costs, top to bottom:
// stretched to fill the box, a third of a percent looked like a cliff.
const SHOP_SPAN = 0.04
function ShopLine({ series, up }) {
    if (!series?.length) return null
    const w = 360
    const h = 40
    const pad = 5
    const values = series.map(p => p[1])
    const middle = (Math.min(...values) + Math.max(...values)) / 2
    const half = Math.max((Math.max(...values) - Math.min(...values)) / 2, (middle * SHOP_SPAN) / 2)
    const lo = middle - half
    const hi = middle + half
    const x = i => (series.length === 1 ? w / 2 : pad + (i * (w - pad * 2)) / (series.length - 1))
    const y = v => (hi === lo ? h / 2 : pad + ((hi - v) * (h - pad * 2)) / (hi - lo))
    const last = series.length - 1
    return (
        <div className="w-full max-w-[360px]">
            <svg
                viewBox={`0 0 ${w} ${h}`}
                className={`block w-full h-auto ${up ? 'text-red-700' : hi === lo ? 'text-gray-500' : 'text-green-700'}`}
                role="img"
                aria-label={`The usual shop at each week's prices from ${shortDate(series[0][0])} to ${shortDate(series[last][0])}`}
            >
                <polyline points={series.map((p, i) => `${x(i)},${y(p[1])}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" />
                {series.map((p, i) => (
                    <circle key={p[0]} cx={x(i)} cy={y(p[1])} r={i === last ? 4 : 2.5} fill="currentColor" />
                ))}
            </svg>
            <div className="flex justify-between text-[11px] leading-tight text-muted tabular-nums">
                <span>{shortDate(series[0][0])}</span>
                <span>{shortDate(series[last][0])}</span>
            </div>
        </div>
    )
}

function Money({ change, effect, under }) {
    return (
        <div className="sm:text-right flex sm:block items-center gap-3">
            {change != null && <Pill tone={change > 0 ? 'up' : change < 0 ? 'down' : 'grey'}>{pct(change)}</Pill>}
            <p className="text-sm font-bold tabular-nums whitespace-nowrap text-gray-900 sm:mt-1">{signed(effect)}</p>
            {under && <p className="text-xs text-muted">{under}</p>}
        </div>
    )
}

function Moves({ moves, doubtful }) {
    return (
        <Card
            title="Same product, new price"
            sub="Against the last delivery of the same code"
            empty="Every code cost what it did the last time it came."
            count={moves.length + doubtful.length}
        >
            {moves.map(m => (
                <Row key={m.key}>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">{m.name}</p>
                        <p className="text-xs text-muted">
                            {m.pack ? `${m.pack}, ` : ''}code {m.code} &middot; {shortDate(m.on)}
                            {m.invoice ? `, ${m.invoice}` : ''}
                        </p>
                    </div>
                    <div className="min-w-0">
                        <Spark series={m.series} down={!m.up} />
                        <p className="text-xs text-muted tabular-nums mt-0.5">
                            {m.prices ? m.prices : (
                                <>{priceText(m.was, m.per)} to <b className="text-gray-900">{priceText(m.now, m.per)}</b> {m.per}</>
                            )}
                        </p>
                    </div>
                    <Money change={m.change} effect={m.effect} under={m.split} />
                </Row>
            ))}
            {doubtful.map(m => (
                <div key={m.key} className="px-3 py-2.5 border-b border-border last:border-b-0 bg-amber-50/60">
                    <p className="text-sm text-gray-900">
                        <b>{m.name}</b> was left out: {priceText(m.was, m.per)} to {priceText(m.now, m.per)} {m.per}
                        {' '}on {shortDate(m.on)}{m.invoice ? `, ${m.invoice}` : ''}.
                    </p>
                    <p className="text-xs text-muted">
                        More likely a pack read wrong on one of the two than a real price. Check the invoice.
                    </p>
                </div>
            ))}
        </Card>
    )
}

// What was bought from a supplier other than the usual one's, per unit against
// the usual supplier's last delivery, built the way Same product, new price is.
// Only when there is something in it, and never on a report sent before it
// (14 December 2026). Nothing here moves the usual one: that is a decision.
function Elsewhere({ rows }) {
    if (!rows.length) return null
    return (
        <Card
            title="Same product, another supplier"
            sub="Against the last delivery from the usual supplier"
            empty=""
            count={rows.length}
        >
            {rows.map(r => (
                <Row key={r.key}>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">{r.name}</p>
                        <p className="text-xs text-muted">From {r.supplier}, usually {r.usualSupplier}</p>
                        <p className="text-xs text-muted">
                            {r.code ? `code ${r.code} \u00b7 ` : ''}{shortDate(r.on)}{r.invoice ? `, ${r.invoice}` : ''}
                        </p>
                    </div>
                    {r.cannot ? (
                        <p className="text-xs text-muted">Cannot be compared. {WHY[r.why] || WHY.units}</p>
                    ) : (
                        <div className="min-w-0">
                            <Spark series={r.series} down={!r.up} />
                            <p className="text-xs text-muted tabular-nums mt-0.5">
                                {r.usualSupplier} {priceText(r.was)}{r.usualFrom === 'recipes' ? ' in recipes' : ''} to{' '}
                                <b className="text-gray-900">{r.supplier} {priceText(r.now)}</b> {r.unit}
                            </p>
                        </div>
                    )}
                    {r.cannot
                        ? <div className="sm:text-right"><Pill tone="grey">Cannot compare</Pill></div>
                        : <Money change={r.change} effect={r.effect} under={r.split} />}
                </Row>
            ))}
        </Card>
    )
}

// Drawn only for a report sent before "Not what we should be buying" took its
// place (19 October 2026), so there is nothing on it to decide.
function Switches({ switches }) {
    return (
        <Card
            title="Bought as something else"
            sub="Against the one usually bought, per unit"
            empty="Everything came as the version recipes cost from."
            count={switches.length}
        >
            {switches.map(s => (
                <Row key={`${s.productId}:${s.code}`}>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">{s.name}</p>
                        <p className="text-xs text-muted">
                            {s.bought}, code {s.code} &middot; {shortDate(s.on)}{s.invoice ? `, ${s.invoice}` : ''}
                            {s.deliveries > 1 ? `, ${s.deliveries} deliveries` : ''}
                        </p>
                        {s.since && (
                            <p className="text-xs text-muted">
                                {s.since.usual ? 'It is the usual one now.' : 'The usual one has changed since this week.'}
                            </p>
                        )}
                    </div>
                    {s.cannot ? (
                        <p className="text-xs text-muted">Cannot be compared. {WHY[s.why]}</p>
                    ) : (
                        <Bars
                            first={{ value: s.usualPer, label: s.usualFrom === 'delivery' ? 'usual' : 'recipes', fill: 'bg-sidebar' }}
                            second={{ value: s.per, label: 'this time', fill: 'bg-accent' }}
                            unit={s.unit}
                        />
                    )}
                    {s.cannot
                        ? <div className="sm:text-right"><Pill tone="grey">Cannot compare</Pill></div>
                        : <Money change={s.change} effect={s.effect} />}
                </Row>
            ))}
        </Card>
    )
}

// The dishes and mix recipes that would cost the restaurant's threshold or
// more either way at what was last paid for their ingredients, with the
// ingredients behind each (his, 22 October 2026: recipes, not every
// ingredient a little off). A report sent before draws Recipes below.
function RecipesOff({ recipes, cannot, checkedOn, threshold }) {
    return (
        <Card
            title="Recipes not costing what we pay"
            sub={`Checked ${checkedOn ? shortDate(checkedOn) : 'today'}, ${threshold}% or more either way. On every report until it matches.`}
            empty={`Every dish and mix recipe is within ${threshold}% of what was last paid for its ingredients.`}
            count={recipes.length + cannot.length}
        >
            {recipes.map(r => (
                <div key={`${r.kind}:${r.id}`} className="px-3 py-2.5 border-b border-border last:border-b-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <p className="text-sm font-bold text-gray-900">
                            {r.name}
                            {r.kind === 'mix' && <span className={`${badge} ml-2 bg-gray-100 text-gray-700`}>Mix recipe</span>}
                        </p>
                        <Pill tone="warn">{pct(r.change)} at what we pay</Pill>
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                        {fmtMoney(r.was)} {perWord(r)} in recipes, {fmtMoney(r.now)} at what was paid
                    </p>
                    <ul className="mt-1.5 space-y-0.5">
                        {r.because.map(b => (
                            <li key={b.productId} className="text-sm text-gray-900">
                                {b.name}: {b.costed == null ? '' : `${fmtMoney(b.costed)} to `}{fmtMoney(b.paid)} {b.unit}
                                <span className="text-muted">, {signed(b.effect)} on the {r.kind === 'mix' ? 'recipe' : 'dish'}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
            {cannot.map(r => (
                <p key={r.productId} className="px-3 py-2.5 text-xs text-muted border-b border-border last:border-b-0">
                    <b className="text-gray-900">{r.name}</b> is not compared. {WHY[r.why] || WHY.weight}
                </p>
            ))}
        </Card>
    )
}

// What a recipe's cost is for: a dish's portion, a mix recipe's unit.
const perWord = r => (r.kind === 'mix' ? `a ${String(r.unit || 'unit').toLowerCase()}` : 'a portion')

function Recipes({ recipes, checkedOn, threshold }) {
    return (
        <Card
            title="Recipes not costing what we pay"
            sub={`Checked ${checkedOn ? shortDate(checkedOn) : 'today'}, more than ${threshold}% either way. On every report until it matches.`}
            empty={`Every recipe is within ${threshold}% of what was last paid for the version usually bought.`}
            count={recipes.length}
        >
            {recipes.map(r => (
                <Row key={r.productId}>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">{r.name}</p>
                        <p className="text-xs text-muted">
                            {r.averaged
                                ? `Average of the last ${r.averaged.deliveries} deliveries, since ${shortDate(r.averaged.since)}`
                                : `Last paid on ${shortDate(r.paidOn)}${r.invoice ? `, ${r.invoice}` : ''}${r.code ? `, code ${r.code}` : ''}`}
                        </p>
                        {r.since && (
                            <p className="text-xs text-muted">
                                {r.since.per == null
                                    ? 'Changed since this week.'
                                    : `Since this week, recipes cost it at ${fmtMoney(r.since.per)} ${r.unit}.`}
                            </p>
                        )}
                    </div>
                    {r.state === 'cannot' ? (
                        <p className="text-xs text-muted">{WHY[r.why] || WHY.weight}</p>
                    ) : (
                        <Bars
                            first={{ value: r.recipe, label: 'recipes', fill: 'bg-gray-400' }}
                            second={{ value: r.paid, label: 'paid', fill: 'bg-amber-600' }}
                            unit={r.unit}
                        />
                    )}
                    {r.state === 'cannot' ? (
                        <div className="sm:text-right"><Pill tone="grey">Cannot compare</Pill></div>
                    ) : (
                        <div className="sm:text-right flex sm:block items-center gap-3">
                            <Pill tone="warn">{r.state === 'behind' ? 'Recipes behind' : 'Recipes too high'} {pct(r.gap)}</Pill>
                            <p className="text-sm font-bold tabular-nums text-gray-900 sm:mt-1">
                                {r.effect ? signed(r.effect) : 'Not bought'}
                            </p>
                            <p className="text-xs text-muted">this week</p>
                        </div>
                    )}
                </Row>
            ))}
        </Card>
    )
}

function Back({ back, reasons, owed, earlier = [], total, canEdit, jobs, busy, onPutOnList }) {
    const listed = back.length + owed.length + earlier.length
    return (
        <Card
            title="Came back, and why"
            sub={back.length
                ? `${back.length} credit ${back.length === 1 ? 'note' : 'notes'}, ${fmtMoney(total)}`
                : 'No credit notes this week'}
            empty="Nothing came back this week and nothing is owed."
            count={listed}
        >
            {/* Each reason with its total on top and what came back for it
                underneath, so the reason is said once (his, 4 October). */}
            {backByReason(reasons, back).map(({ reason, rows }) => (
                <Fragment key={reason.kind}>
                    <p className="px-3 py-2 bg-app-bg border-y border-border flex items-center justify-between gap-3 text-sm">
                        <span className="inline-flex items-center gap-2 font-bold text-gray-900">
                            <i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: reason.colour }} />
                            {reason.label}
                        </span>
                        <b className="tabular-nums text-green-700">{fmtMoney(reason.money)}</b>
                    </p>
                    {rows.map(b => (
                        <Row key={`${reason.kind}-${b.id}`}>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-gray-900">{b.what}</p>
                                <p className="text-xs text-muted">
                                    {b.number || 'Credit note'} of {shortDate(b.date)}
                                    {b.against ? `, on ${b.against.number || 'an invoice'} of ${shortDate(b.against.date)}` : ''}
                                </p>
                            </div>
                            <div>
                                {b.whole !== b.money && (
                                    <span className="text-xs text-muted">Part of {fmtMoney(b.whole)}</span>
                                )}
                                {b.given && <span className="text-xs text-muted">Reason given afterwards</span>}
                            </div>
                            <p className="text-sm font-bold tabular-nums text-green-700 sm:text-right">{fmtMoney(b.money)}</p>
                        </Row>
                    ))}
                </Fragment>
            ))}

            {owed.length > 0 && (
                <>
                    <p className="px-3 py-2 bg-app-bg border-y border-border text-xs font-bold text-muted uppercase tracking-wider">
                        Still waiting for a credit
                    </p>
                    {owed.map(o => (
                        <Row key={o.id}>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-gray-900">{o.what}</p>
                                <p className="text-xs text-muted">
                                    Since {shortDate(o.since)}{o.docket ? `, docket ${o.docket}` : ''}
                                </p>
                            </div>
                            <div>
                                <span className={`${badge} border bg-white text-gray-800`} style={{ borderColor: o.colour }}>
                                    {o.label}
                                </span>
                            </div>
                            <p className="text-sm font-bold tabular-nums text-gray-900 sm:text-right">
                                {o.money == null ? 'Not priced yet' : `${fmtMoney(o.money)} owed`}
                            </p>
                        </Row>
                    ))}
                    {canEdit && jobs && (jobs.add.length + jobs.tick.length + jobs.reopen.length + jobs.relabel.length > 0) && (
                        <div className="px-3 py-2.5 flex flex-wrap items-center gap-2 border-t border-border">
                            {/* Says what it does: with nothing to add it only
                                crosses off, puts back and brings words up to date. */}
                            <button type="button" disabled={!!busy} onClick={() => onPutOnList(jobs)} className={rowButton('good')}>
                                {jobs.add.length
                                    ? (busy === 'list' ? 'Adding...' : 'Put these on the support list')
                                    : (busy === 'list' ? 'Saving...' : 'Update the support list')}
                            </button>
                            {jobs.add.length > 0 && <Pill tone="warn">{jobs.add.length} to add</Pill>}
                            {jobs.reopen.length > 0 && <Pill tone="warn">{jobs.reopen.length} to put back</Pill>}
                            {jobs.tick.length > 0 && <Pill tone="down">{jobs.tick.length} to cross off</Pill>}
                            {jobs.relabel.length > 0 && <Pill tone="grey">{jobs.relabel.length} to update</Pill>}
                        </div>
                    )}
                </>
            )}

            {/* Taken off this week for a delivery in an earlier one, because
                that week's report had already gone out. Each says which
                delivery it is from, or the food cost here is lower with
                nothing saying why. */}
            {earlier.length > 0 && (
                <>
                    <p className="px-3 py-2 bg-app-bg border-y border-border text-xs font-bold text-muted uppercase tracking-wider">
                        From an earlier week
                    </p>
                    {earlier.map(e => (
                        <Row key={e.id}>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-gray-900">{e.what}</p>
                                <p className="text-xs text-muted">From the delivery in the week of {shortDate(e.delivered)}</p>
                            </div>
                            <div>
                                <span className={`${badge} border bg-white text-gray-800`} style={{ borderColor: e.colour }}>
                                    {e.label}
                                </span>
                            </div>
                            <p className="text-sm font-bold tabular-nums text-gray-900 sm:text-right">{fmtMoney(e.money)} off</p>
                        </Row>
                    ))}
                </>
            )}
        </Card>
    )
}

// ---------------------------------------------------------------------------
// The brand's recommendations
// ---------------------------------------------------------------------------

const quantity = (cases, loose = 0) => [
    cases ? `${cases} ${cases === 1 ? 'case' : 'cases'}` : '',
    loose ? `${loose} loose` : '',
].filter(Boolean).join(' and ')

// What was bought that the brand does not recommend, each product with two
// boxes: what was bought and what the brand recommends, each at its price per
// unit here (layout D, his pick of 4 October). Absent on a report sent before
// it existed.
// What was bought instead of the Recommended list, against what recipes
// cost it at from the list, and the dishes it pushed past the restaurant's
// limit. A fallback bought on its own, with no dish over, is one quiet line:
// it is what the list says to buy when the others are out.
function OffList({ rows, threshold }) {
    const named = rows.filter(r => !r.quiet)
    const quiet = rows.filter(r => r.quiet)
    return (
        <Card
            title="Not what we should be buying"
            sub={named.length ? `${named.length} ${named.length === 1 ? 'product' : 'products'}` : ''}
            empty="Everything bought was on the Recommended list."
            count={rows.length}
        >
            <ul>
                {named.map(r => (
                    <li key={r.productId} className="px-3 py-3 border-b border-border last:border-b-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <p className="text-sm font-bold text-gray-900">{r.name}</p>
                            {r.costed != null && (
                                <p className="text-sm font-bold tabular-nums text-gray-900">{signed(r.extra)}</p>
                            )}
                        </div>
                        <p className="text-xs text-muted mb-2">
                            {fmtMoney(r.money)} this week{r.from ? `, from ${r.from}` : ''}
                            {r.change != null ? `, ${pct(r.change)} a unit against the list` : ''}
                        </p>
                        <div className="grid sm:grid-cols-2 gap-2">
                            <OffBox
                                label="Bought"
                                tone="not"
                                items={r.bought.map(b => ({
                                    key: `${b.name}:${b.code}`,
                                    name: b.name,
                                    supplier: b.supplier,
                                    facts: [
                                        b.code ? `code ${b.code}` : null,
                                        quantity(b.cases, b.loose),
                                        b.per != null ? `${priceText(b.per)} ${r.unit}` : null,
                                        b.fallback ? `fallback ${b.fallback}` : null,
                                    ],
                                }))}
                            />
                            <OffBox
                                label="Recommended"
                                tone="good"
                                items={r.recommended.map(v => ({
                                    key: `${v.name}:${v.code}`,
                                    name: v.name,
                                    supplier: v.supplier,
                                    facts: [v.code ? `code ${v.code}` : null],
                                }))}
                                foot={r.costed != null
                                    ? `Recipes cost it at ${priceText(r.costed)} ${r.unit}${r.borrowed ? ", the other restaurant's price" : ''}`
                                    : 'No price for it here or at the other restaurant'}
                            />
                        </div>
                        {r.dishes.length > 0 && (
                            <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2.5">
                                <p className="text-xs font-semibold text-red-800">
                                    {r.dishes.length === 1 ? 'A dish' : `${r.dishes.length} dishes`} over {threshold}% at the price paid
                                </p>
                                <ul className="mt-1 space-y-0.5">
                                    {r.dishes.map(d => (
                                        <li key={d.id} className="text-sm text-gray-900">
                                            {d.name}: {fmtMoney(d.was)} to {fmtMoney(d.now)}, <b className="text-red-700">+{d.rise}%</b>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </li>
                ))}
                {quiet.length > 0 && (
                    <li className="px-3 py-2.5 text-sm text-muted">
                        A fallback, as the list allows: {quiet.map(q => `${q.name} (${q.bought.map(b => b.name).join(', ')})`).join('; ')}.
                    </li>
                )}
            </ul>
        </Card>
    )
}

function OffBox({ label, tone, items, foot }) {
    const look = tone === 'good' ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'
    return (
        <div className={`rounded-lg border p-2.5 min-w-0 ${look}`}>
            <p className="text-xs font-semibold text-muted uppercase tracking-wider">{label}</p>
            <ul className="mt-1 space-y-1.5">
                {items.map(item => (
                    <li key={item.key} className="min-w-0">
                        <p className="text-sm text-gray-900 break-words">{item.name}</p>
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted mt-0.5">
                            {item.supplier && <SupplierBadge name={item.supplier} />}
                            {item.facts.filter(Boolean).join(', ')}
                        </p>
                    </li>
                ))}
            </ul>
            {foot && <p className="text-sm font-semibold tabular-nums text-gray-900 mt-2">{foot}</p>}
        </div>
    )
}

function NotRecommended({ rows }) {
    if (!rows) return null
    return (
        <Card
            title="Not as the brand recommends"
            sub={rows.length ? `${rows.length} ${rows.length === 1 ? 'product' : 'products'}` : ''}
            empty="Everything bought was what the brand recommends."
            count={rows.length}
        >
            <ul>
                {rows.map(r => (
                    <li key={r.name} className="px-3 py-3 border-b border-border last:border-b-0">
                        <p className="text-sm font-bold text-gray-900">{r.name}</p>
                        <p className="text-xs text-muted mb-2">{[quantity(r.cases), fmtMoney(r.money)].filter(Boolean).join(', ')}</p>
                        <div className="grid grid-cols-2 gap-2">
                            <BrandBox label="Bought" name={r.bought.name} per={r.bought.per} unit={r.unit} tone="not" />
                            <BrandBox
                                label="Recommended"
                                name={r.recommended.name}
                                per={r.recommended.per}
                                unit={r.unit}
                                tone="good"
                                more={r.others}
                            />
                        </div>
                    </li>
                ))}
            </ul>
        </Card>
    )
}

function BrandBox({ label, name, per, unit, tone, more = 0 }) {
    const look = tone === 'good' ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'
    return (
        <div className={`rounded-lg border p-2.5 min-w-0 ${look}`}>
            <p className="text-xs font-semibold text-muted uppercase tracking-wider">{label}</p>
            <p className="text-sm text-gray-900 mt-0.5 break-words">{name}</p>
            <p className="text-sm font-bold tabular-nums text-gray-900 mt-0.5">
                {per != null ? `${priceText(per)} ${unit}` : <span className="font-normal text-muted">No price here</span>}
            </p>
            {more > 0 && <p className="text-xs text-muted mt-0.5">and {more} more recommended</p>}
        </div>
    )
}

// Bought under a code that is waiting on a review. It does not hold the
// report, so it is said here.
function Waiting({ rows, total }) {
    if (!rows?.length) return null
    return (
        <Card title="Waiting on a review" sub={fmtMoney(total)} count={rows.length}>
            <ul>
                {rows.map(r => (
                    <li key={r.name} className="flex items-baseline justify-between gap-3 px-3 py-2.5 border-b border-border last:border-b-0">
                        <span className="min-w-0">
                            <span className="block text-sm text-gray-900 break-words">{r.name}</span>
                            <span className="block text-xs text-muted">
                                {[quantity(r.cases, r.loose), `sent ${dayLabel(r.sent)}`].filter(Boolean).join(', ')}
                            </span>
                        </span>
                        <span className="text-sm font-bold tabular-nums text-gray-900">{fmtMoney(r.money)}</span>
                    </li>
                ))}
            </ul>
        </Card>
    )
}

// What was spent with suppliers whose invoices are only a total here.
function NotChecked({ rows, total }) {
    if (!rows?.length) return null
    return (
        <Card title="Not checked" sub={fmtMoney(total)} count={rows.length}>
            <ul>
                {rows.map(r => (
                    <li key={r.name} className="flex items-baseline justify-between gap-3 px-3 py-2.5 border-b border-border last:border-b-0">
                        <span className="min-w-0">
                            <span className="block text-sm text-gray-900">{r.name}</span>
                            <span className="block text-xs text-muted">{r.why}</span>
                        </span>
                        <span className="text-sm font-bold tabular-nums text-gray-900">{fmtMoney(r.money)}</span>
                    </li>
                ))}
            </ul>
        </Card>
    )
}

function NewCodes({ codes }) {
    if (!codes?.length) return null
    return (
        <details className="rounded-lg border border-border mt-4 group">
            <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-gray-900 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                New to the Hub: {codes.length} {codes.length === 1 ? 'code' : 'codes'} delivered for the first time
            </summary>
            <ul className="px-3 pb-3 space-y-1">
                {codes.map(c => (
                    <li key={c.code} className="flex flex-wrap justify-between gap-x-3 text-sm">
                        <span className="text-gray-900">{c.name}</span>
                        <span className="text-xs text-muted">
                            code {c.code}, {shortDate(c.on)}{c.matched ? '' : ', not matched yet'}
                        </span>
                    </li>
                ))}
            </ul>
        </details>
    )
}

// ---------------------------------------------------------------------------
// Every line, for checking against the paper
// ---------------------------------------------------------------------------

function Ledger({ section }) {
    const groups = [
        ['Same product, new price', section.moves.map(m => ({
            key: m.key, name: m.name, what: `${m.pack || ''} code ${m.code}, ${shortDate(m.on)} ${m.invoice || ''}`,
            before: `${priceText(m.was, m.per)} ${m.per}`, now: priceText(m.now, m.per), change: pct(m.change), money: signed(m.effect),
        }))],
        ['Same product, another supplier', (section.elsewhere || []).map(x => ({
            key: `else:${x.key}`, name: x.name,
            what: `from ${x.supplier}, ${x.code ? `code ${x.code}, ` : ''}${shortDate(x.on)} ${x.invoice || ''}`,
            before: x.was == null ? '' : `${priceText(x.was)} ${x.unit}`, now: x.cannot ? 'cannot compare' : priceText(x.now),
            change: pct(x.change), money: x.cannot ? '' : signed(x.effect),
        }))],
        ['Not what we should be buying', (section.offList || []).filter(x => !x.quiet).map(x => ({
            key: `off:${x.productId}`, name: x.name, what: `${x.bought.map(b => b.name).join(', ')} instead`,
            before: x.costed == null ? '' : `${fmtMoney(x.costed)} ${x.unit}`, now: '',
            change: pct(x.change), money: x.costed == null ? '' : signed(x.extra),
        }))],
        ['Bought as something else', section.switches.map(s => ({
            key: `${s.productId}:${s.code}`, name: s.name, what: `${s.bought} instead, ${shortDate(s.on)} ${s.invoice || ''}`,
            before: s.usualPer == null ? '' : `${fmtMoney(s.usualPer)} ${s.unit}`, now: s.cannot ? 'cannot compare' : fmtMoney(s.per),
            change: pct(s.change), money: s.cannot ? '' : signed(s.effect),
        }))],
        ['Recipes not costing what we pay', section.recipes.map(r => ({
            key: r.productId, name: r.name, what: `last paid ${shortDate(r.paidOn)} ${r.invoice || ''}`,
            before: `${fmtMoney(r.recipe)} ${r.unit}`, now: r.state === 'cannot' ? 'cannot compare' : fmtMoney(r.paid),
            change: pct(r.gap), money: r.effect ? signed(r.effect) : '',
        }))],
        ['Came back', section.back.map(b => ({
            key: b.id, name: b.what, what: `${b.number || ''} of ${shortDate(b.date)}`,
            before: '', now: '', change: b.parts.map(p => p.label).join(', '), money: fmtMoney(b.money),
        }))],
        ['Still waiting for a credit', section.owed.map(o => ({
            key: o.id, name: o.what, what: `since ${shortDate(o.since)}`,
            before: '', now: '', change: o.label, money: o.money == null ? '' : fmtMoney(o.money),
        }))],
        ['From an earlier week', (section.earlier || []).map(e => ({
            key: e.id, name: e.what, what: `delivery in the week of ${shortDate(e.delivered)}`,
            before: '', now: '', change: e.label, money: fmtMoney(e.money),
        }))],
    ].filter(([, rows]) => rows.length)

    if (!groups.length) return null

    return (
        <details className="rounded-lg border border-border mt-4">
            <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-gray-900 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                Every line this week
            </summary>
            <div className="overflow-x-auto px-2 pb-2">
                <table className="w-full min-w-[720px] text-sm">
                    <thead>
                        <tr className={tableHeadRow}>
                            {['Product', 'What happened', 'Before', 'Now', 'Change', 'This week'].map((h, i) => (
                                <th key={h} className={`${tableHeadCell} px-3 py-2 ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {groups.map(([title, rows]) => (
                            <LedgerGroup key={title} title={title} rows={rows} />
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    )
}

function LedgerGroup({ title, rows }) {
    return (
        <>
            <tr>
                <td colSpan={6} className="px-3 py-2 bg-app-bg text-xs font-bold text-sidebar">{title}</td>
            </tr>
            {rows.map(r => (
                <tr key={r.key} className="border-b border-border align-top">
                    <td className="px-3 py-2 text-gray-900">{r.name}</td>
                    <td className="px-3 py-2 text-xs text-muted">{r.what}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.before}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.now}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.change}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap font-semibold">{r.money}</td>
                </tr>
            ))}
        </>
    )
}

// ---------------------------------------------------------------------------
// The two small drawings
// ---------------------------------------------------------------------------

// The price at each delivery, as steps. Grey dots for the ones before, the
// last one in the colour of which way it went.
// The price at every delivery over the last eight weeks, in steps, because
// it held until the next invoice changed it. Before this week in grey, this
// week in the colour of the move, with the first and last day under it so it
// says how far back it goes. Each chart is scaled to its own prices, so the
// size of a step is the words beside it, not its height.
//
// A report frozen before the eight weeks has two figures a point and the
// first one is the delivery before the week.
export function Spark({ series, down }) {
    if (!series?.length) return null
    // Wider than it was, and drawn to the width of its column up to this, so
    // it is not a small mark in a wide gap on a computer or two thirds of the
    // card on a phone (his screenshots, 15 October). The height follows the
    // width, so the dots stay round.
    const w = 360
    const h = 40
    const pad = 5
    const points = series.map((p, i) => ({ day: p[0], v: p[1], now: p.length > 2 ? p[2] === 1 : i > 0 }))
    const lo = Math.min(...points.map(p => p.v))
    const hi = Math.max(...points.map(p => p.v))
    // Placed by date, not one step per delivery: two deliveries four weeks
    // apart and twelve in the same four weeks read as the time they took.
    const time = points.map(p => new Date(p.day + 'T00:00:00Z').getTime())
    const span = time[time.length - 1] - time[0]
    const x = i => (points.length === 1 ? w / 2
        : span > 0 ? pad + ((time[i] - time[0]) * (w - pad * 2)) / span
            : pad + (i * (w - pad * 2)) / (points.length - 1))
    const y = v => (hi === lo ? h / 2 : pad + ((hi - v) * (h - pad * 2)) / (hi - lo))
    const step = (from, to) => points.slice(from, to + 1)
        .map((p, k) => (k === 0 ? `M${x(from)},${y(p.v)}` : `H${x(from + k)} V${y(p.v)}`)).join(' ')
    const firstNow = points.findIndex(p => p.now)
    const before = firstNow === -1 ? points.length - 1 : Math.max(firstNow - 1, 0)
    const last = points.length - 1

    return (
        <div className="w-full max-w-[360px]">
            <svg
                viewBox={`0 0 ${w} ${h}`}
                className={`block w-full h-auto ${down ? 'text-green-700' : 'text-red-700'}`}
                role="img"
                aria-label={`The price at each delivery from ${shortDate(points[0].day)} to ${shortDate(points[last].day)}`}
            >
                {before > 0 && <path d={step(0, before)} fill="none" stroke="#9CA3AF" strokeWidth="2" />}
                {firstNow !== -1 && <path d={step(before, last)} fill="none" stroke="currentColor" strokeWidth="2" />}
                {points.map((p, i) => (
                    <circle
                        key={`${p.day}-${i}`}
                        cx={x(i)}
                        cy={y(p.v)}
                        r={i === last ? 4 : 2.5}
                        fill={p.now ? 'currentColor' : '#9CA3AF'}
                    />
                ))}
            </svg>
            {points.length > 1 && (
                <div className="flex justify-between text-[11px] leading-tight text-muted tabular-nums">
                    <span>{shortDate(points[0].day)}</span>
                    <span>{shortDate(points[last].day)}</span>
                </div>
            )}
        </div>
    )
}

// Two prices as two bars on one scale, so the gap is seen before it is read.
function Bars({ first, second, unit }) {
    const top = Math.max(first.value || 0, second.value || 0) || 1
    return (
        <div className="grid gap-1 text-xs">
            {[first, second].map(bar => (
                <div key={bar.label} className="flex items-center gap-2 min-w-0">
                    <span className="block w-24 flex-shrink-0">
                        <i className={`block h-2.5 rounded ${bar.fill}`} style={{ width: `${Math.max(4, (100 * (bar.value || 0)) / top)}%` }} />
                    </span>
                    <span className="text-gray-700 tabular-nums whitespace-nowrap">
                        {fmtMoney(bar.value)} {unit}, {bar.label}
                    </span>
                </div>
            ))}
        </div>
    )
}
