import { Fragment, useEffect, useRef, useState } from 'react'
import { shortDate } from '@/lib/dates'
import {
    RANGES, DEFAULT_RANGE, inRange, fromFirstFigure, scaleFor, aside, segments, isMissing,
    labelIndices, chartHeight, barSlot, barAt, barReach,
} from '@/lib/reportChart'
import { segmentTrack, segmentButton } from '@/lib/controlStyles'
import { rankSuppliers } from '@/lib/reportCharts'
import { num, fmtPct } from '@/lib/format'

// A week by week chart for the report.
//
// No chart library, the same call the rest of the app made: this is one
// viewBox, four grid lines and a handful of paths, against about a hundred
// kilobytes on a bundle that already warns about its size.
//
// It is SVG rather than divs, unlike the week taken bars, because a line
// through fifty two points is real geometry. Everything else stays HTML: the
// range buttons, the key and the tooltip are all ordinary elements, so they
// wrap and reflow on a phone without any arithmetic.
//
// It draws at the size it is actually shown at, rather than into a fixed
// viewBox stretched to fit.
//
// A stretched viewBox scales everything in it, lettering and line widths
// included. At 760 wide on a page 1500 wide that is a factor of two: ten pixel
// labels arriving as twenty, a two pixel line as four, and a packaging band
// four hundred euro tall disappearing underneath the white edge that was
// supposed to separate it from labour. On a phone the same chart scaled the
// other way and the labels went to five pixels.
//
// So the width is measured and the viewBox matches it. One pixel is one pixel
// at any width, and the chart is short on a phone and wide on a laptop rather
// than the same picture blown up. The height follows the width, to a ceiling:
// see chartHeight.

const PAD = { left: 58, right: 14, top: 12, bottom: 30 }

// The target line and its words. Red 700, 6.5 to 1 on the white, so the words
// read at ten pixels.
const TARGET_INK = '#B42318'
// Narrow enough that a laptop does not get a chart half a screen tall, and the
// least a phone can show without the weeks running together.
const MIN_W = 300

// One series: a key into the rows, what to call it, what colour, and whether it
// is drawn as a line on top or an area in the stack.
//
// `shareOf` is what the figure is quoted against when somebody hovers, and a
// series can carry its own. On most charts one base does for all of them, a
// cost against net sales. On the delivery costs it cannot: what is worth
// knowing about Deliveroo's bill is what share of Deliveroo's own takings it
// was, not what share of the bill it was.
// `suppliers` turns on the supplier colours: every supplier paid in the year,
// and the colours go by name for four of them and by size over the weeks shown
// for two more, so those two follow the range picked (see rankSuppliers).
// `target` is a dashed line across the chart, { value, label }: the 30% a
// platform is meant to keep under, on the delivery chart.
export default function WeekChart({
    rows, series: allSeries, stacked: allStacked = [], bars = false, shareOf, format, formatAxis, zero = true, empty,
    target = null, suppliers = null,
}) {
    const [range, setRange] = useState(DEFAULT_RANGE)
    const [at, setAt] = useState(null)
    const box = useRef(null)
    const [W, setW] = useState(MIN_W)

    // Measured rather than assumed. The sidebar, the restaurant switcher and
    // the phone all give this a different width, and a chart is the one thing
    // on the page that cannot lay itself out without knowing which.
    useEffect(() => {
        const el = box.current
        if (!el || typeof ResizeObserver === 'undefined') return

        const watch = new ResizeObserver(([entry]) => {
            setW(Math.max(MIN_W, Math.round(entry.contentRect.width)))
        })
        watch.observe(el)
        return () => watch.disconnect()
    }, [])

    const weeks = inRange(fromFirstFigure(rows, allSeries.map(s => s.key)), range)
    const view = suppliers ? rankSuppliers(weeks, suppliers) : null
    const shown = view ? view.rows : weeks
    const series = view ? view.series : allSeries
    const stacked = view ? view.stacked : allStacked
    const lines = series.filter(s => !stacked.includes(s.key))

    const anything = shown.some(row => allSeries.some(s => !isMissing(row[s.key])))
    if (shown.length === 0 || !anything) {
        return <p className="text-sm text-muted italic">{empty || 'Nothing to show yet.'}</p>
    }

    const H = chartHeight(W)
    const iw = W - PAD.left - PAD.right
    const ih = H - PAD.top - PAD.bottom

    const { min, max, ticks } = scaleFor(shown, {
        stacked,
        lines: lines.map(s => s.key),
        zero,
        reach: [...(target ? [target.value] : []), ...(bars ? barReach(shown, stacked) : [])],
    })

    // Bars sit in a slot each; lines run from edge to edge.
    const x = i => (bars
        ? barSlot(i, shown.length, iw, PAD.left).centre
        : shown.length === 1 ? PAD.left + iw / 2 : PAD.left + (i / (shown.length - 1)) * iw)
    const y = v => PAD.top + ih - ((v - min) / (max - min || 1)) * ih


    // Stacked areas, bottom up. Each one is drawn from the top of the one below
    // it, so the bands read as parts of a whole rather than four charts on top
    // of each other.
    //
    // A pale fill with a solid line of its own colour along the top, rather
    // than a solid fill with a white seam between bands. The seam was doing the
    // separating, and a seam can only ever take room away from the band it is
    // separating: a packaging week worth four hundred euro was thinner than its
    // own edge and disappeared. An edge in the band's own colour adds to it
    // instead, so the thinnest band on the chart is still a line you can follow
    // across the year.
    const bands = []
    let floor = shown.map(() => 0)
    for (const key of bars ? [] : stacked) {
        const spec = series.find(s => s.key === key)
        if (!spec) continue
        const tops = shown.map((r, i) => floor[i] + num(r[key]))
        const up = tops.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' L')
        const down = floor.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).reverse().join(' L')
        bands.push({ key, colour: spec.colour, area: `M${up} L${down} Z`, top: `M${up}` })
        floor = tops
    }

    // A label every so often, so they never collide however many weeks are on.
    const fits = Math.max(2, Math.floor(iw / 62))
    const labelled = new Set(labelIndices(shown.length, fits))

    // Stacked bars, bottom up. A block that is a credit bigger than the
    // supplier's invoices goes under the floor instead of off the top.
    const blocks = []
    if (bars) {
        const w = barSlot(0, shown.length, iw).width
        shown.forEach((r, i) => {
            let up = 0
            let down = 0
            for (const key of stacked) {
                const spec = series.find(sp => sp.key === key)
                const v = num(r[key])
                if (!spec || v === 0) continue
                const from = v > 0 ? up : down
                const to = from + v
                if (v > 0) up = to
                else down = to
                blocks.push({
                    key: `${i}-${key}`, colour: spec.colour,
                    x: x(i) - w / 2, w,
                    y: Math.min(y(from), y(to)), h: Math.abs(y(from) - y(to)),
                })
            }
        })
    }

    function pointerWeek(event) {
        const svg = event.currentTarget.querySelector('svg')
        if (!svg) return
        const rect = svg.getBoundingClientRect()
        const mx = event.clientX - rect.left
        const i = bars
            ? barAt(mx, shown.length, iw, PAD.left)
            : Math.round(((mx - PAD.left) / iw) * (shown.length - 1))
        setAt(Math.max(0, Math.min(shown.length - 1, i)))
    }

    const hovered = at == null ? null : shown[at]

    return (
        <figure className="m-0">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    {series.map(s => (
                        <span key={s.key} className="inline-flex items-center gap-1.5">
                            <span
                                className={bars
                                    ? 'rounded-sm flex-shrink-0 w-3 h-3'
                                    : `rounded-full flex-shrink-0 ${s.heavy ? 'w-5 h-[3.5px]' : 'w-4 h-[2px]'}`}
                                style={{ background: s.colour }}
                                aria-hidden="true"
                            />
                            {s.label}
                        </span>
                    ))}
                </div>

                <div className={segmentTrack}>
                    {RANGES.map(r => (
                        <button
                            key={r.key}
                            type="button"
                            onClick={() => { setRange(r.key); setAt(null) }}
                            aria-pressed={range === r.key}
                            className={segmentButton(range === r.key, true)}
                        >
                            <span className="sm:hidden">{r.short}</span>
                            <span className="hidden sm:inline">{r.label}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div
                ref={box}
                className="relative"
                onMouseMove={pointerWeek}
                onMouseLeave={() => setAt(null)}
                onTouchStart={e => pointerWeek({ ...e, clientX: e.touches[0].clientX, currentTarget: e.currentTarget })}
                onTouchMove={e => pointerWeek({ ...e, clientX: e.touches[0].clientX, currentTarget: e.currentTarget })}
                onTouchEnd={() => setAt(null)}
            >
                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    width={W}
                    height={H}
                    className="block max-w-full"
                    role="img"
                    aria-label={`${series.map(s => s.label).join(', ')}, week by week`}
                >
                    {ticks.map(value => (
                        <g key={value}>
                            <line
                                x1={PAD.left} y1={y(value)} x2={W - PAD.right} y2={y(value)}
                                stroke="#E8E3DB" strokeWidth="1"
                            />
                            <text
                                x={PAD.left - 8} y={y(value) + 4}
                                textAnchor="end" fontSize="10" fill="#6B6459"
                            >
                                {(formatAxis || format)(value)}
                            </text>
                        </g>
                    ))}

                    {target && (
                        <g>
                            <line
                                x1={PAD.left} y1={y(target.value)} x2={W - PAD.right} y2={y(target.value)}
                                stroke={TARGET_INK} strokeWidth="1.5" strokeDasharray="5 4"
                            />
                            <text
                                x={W - PAD.right} y={y(target.value) - 5}
                                textAnchor="end" fontSize="10" fontWeight="600" fill={TARGET_INK}
                            >
                                {target.label}
                            </text>
                        </g>
                    )}

                    {bands.map(b => (
                        <g key={b.key}>
                            <path d={b.area} fill={b.colour} fillOpacity="0.3" stroke="none" />
                            <path
                                d={b.top}
                                fill="none"
                                stroke={b.colour}
                                strokeWidth="1.75"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                            />
                        </g>
                    ))}

                    {blocks.map(b => (
                        <rect
                            key={b.key} x={b.x} y={b.y} width={b.w} height={b.h}
                            fill={b.colour} stroke="#fff" strokeWidth="1"
                        />
                    ))}

                    {lines.map(s => {
                        const runs = segments(shown, s.key)
                        const last = runs[runs.length - 1]
                        const tip = last && last[last.length - 1]
                        return (
                            <g key={s.key}>
                                {runs.map(run => (
                                    run.length === 1 ? (
                                        // A week on its own between two gaps. A
                                        // path of one point draws nothing, so it
                                        // gets a dot or it disappears.
                                        <circle
                                            key={run[0].i}
                                            cx={x(run[0].i)} cy={y(run[0].value)}
                                            r={s.heavy ? 3 : 2.5} fill={s.colour}
                                        />
                                    ) : (
                                        <path
                                            key={run[0].i}
                                            d={`M${run.map(pt => `${x(pt.i).toFixed(1)},${y(pt.value).toFixed(1)}`).join(' L')}`}
                                            fill="none"
                                            stroke={s.colour}
                                            strokeWidth={s.heavy ? 3.25 : 1.6}
                                            strokeLinejoin="round"
                                            strokeLinecap="round"
                                        />
                                    )
                                ))}
                                {tip && (
                                    <circle
                                        cx={x(tip.i)} cy={y(tip.value)}
                                        r={s.heavy ? 4 : 3} fill={s.colour}
                                        stroke="#fff" strokeWidth="1.5"
                                    />
                                )}
                            </g>
                        )
                    })}

                    {shown.map((r, i) => (
                        labelled.has(i) && (
                            <text
                                key={r.week} x={x(i)} y={H - 10}
                                textAnchor="middle" fontSize="9.5" fill="#6B6459"
                            >
                                {shortDate(r.week)}
                            </text>
                        )
                    ))}

                    {at != null && bars && (
                        <rect
                            x={x(at) - barSlot(at, shown.length, iw).slot / 2} y={PAD.top}
                            width={barSlot(at, shown.length, iw).slot} height={ih}
                            fill="#182F24" opacity="0.06"
                        />
                    )}
                    {at != null && !bars && (
                        <line
                            x1={x(at)} y1={PAD.top} x2={x(at)} y2={PAD.top + ih}
                            stroke="#182F24" strokeWidth="1" strokeDasharray="3 3" opacity="0.45"
                        />
                    )}
                </svg>

                {hovered && (
                    <div
                        className="absolute top-1 pointer-events-none rounded-lg bg-sidebar text-white text-xs px-3 py-2 shadow-lg whitespace-nowrap"
                        style={{
                            left: `${(x(at) / W) * 100}%`,
                            transform: `translateX(${at < shown.length / 2 ? '8px' : 'calc(-100% - 8px)'})`,
                        }}
                    >
                        <p className="font-bold border-b border-white/20 pb-1 mb-1">
                            Week of {shortDate(hovered.week)}
                        </p>
                        {(bars
                            // Top of the bar first, as it reads on the chart, and
                            // only the suppliers that had something that week.
                            // Other stays when a credit inside it cancels a bill
                            // to nothing, so the two suppliers are still named.
                            ? [...series].reverse().filter(s => num(hovered[s.key]) !== 0
                                || (s.key === 'sp_other' && hovered.otherParts?.length > 0))
                            : series).map(s => (
                            <Fragment key={s.key}>
                                <p className="flex items-center justify-between gap-4">
                                    <span className="inline-flex items-center gap-1.5">
                                        {/* The ring, because the darker supplier colours
                                            are lost against the dark green tooltip. */}
                                        <span
                                            className="w-2 h-2 rounded-sm flex-shrink-0 ring-1 ring-white/70"
                                            style={{ background: s.colour }}
                                            aria-hidden="true"
                                        />
                                        {s.label}
                                    </span>
                                    <span className="font-bold tabular-nums">
                                        {isMissing(hovered[s.key]) ? (
                                            <span className="font-normal opacity-60">not written up</span>
                                        ) : (
                                            <>
                                                {format(num(hovered[s.key]))}
                                                {(s.shareOf || shareOf) && (
                                                    <span className="font-normal opacity-70 ml-1">
                                                        {aside(shown, at, s.key, s.shareOf || shareOf)}
                                                    </span>
                                                )}
                                            </>
                                        )}
                                    </span>
                                </p>
                                {/* Who is in Other, by name, so its block is not a mystery. */}
                                {s.key === 'sp_other' && (hovered.otherParts || []).map(p => (
                                    <p
                                        key={p.key}
                                        className="flex items-center justify-between gap-4 pl-3.5 text-[11px] opacity-80"
                                    >
                                        <span>{p.label}</span>
                                        <span className="tabular-nums">
                                            {format(p.amount)}
                                            {num(hovered[shareOf]) !== 0 && (
                                                <span className="opacity-70 ml-1">
                                                    {fmtPct((p.amount / num(hovered[shareOf])) * 100)}
                                                </span>
                                            )}
                                        </span>
                                    </p>
                                ))}
                            </Fragment>
                        ))}
                        {bars && shareOf && (
                            <p className="flex items-center justify-between gap-4 border-t border-white/20 mt-1 pt-1">
                                <span>All suppliers</span>
                                <span className="font-bold tabular-nums">{format(num(hovered[shareOf]))}</span>
                            </p>
                        )}
                    </div>
                )}
            </div>
        </figure>
    )
}
