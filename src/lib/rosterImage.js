// The week drawn as a picture, for the WhatsApp group.
//
// Drawn rather than photographed. There is no html2canvas in this project and
// adding one would be about two hundred kilobytes to take a screenshot of a
// table that is already too wide for a phone. Drawing it means the picture is
// made to be read in a chat rather than being a photograph of a laptop screen.
//
// Everything comes off weekTable, the same shape the screen reads, so the
// picture cannot say something the roster did not.

import { sheetLayout, wrapLines, AWAY } from '@/lib/rosterShare'
import { kindColours } from '@/lib/diary'
import { BANK_HOLIDAY_ON_DARK, BANK_HOLIDAY_WASH } from '@/lib/bankHolidays'
import { CHANGED_HOURS_WASH, CHANGED_HOURS_EDGE } from '@/lib/controlStyles'

const INK = '#111827'
const MUTED = '#6b7280'
// Three weights, the same as the sheet. A picture in a chat is looked at rather
// than read, so what tells you how the week is spread is the lines before it is
// the words: heavier between one person and the next than inside a person's own
// row, and the days divided all the way down.
const RULE = '#d8d3ca'
const RULE_ROW = '#787164'
const RULE_DAY = '#a8a195'
// The week's own total, which is not one of the seven days beside it.
const ACCENT = '#c2410c'
// A shade lighter, for the line inside a person's own row.
const FAINT = '#ece8e2'
const GREEN = '#182F24'
const CREAM = '#f7f5f0'
// The opening hours row. A warm tint rather than the grey slate it was, so the
// row reads as the one thing on the sheet that says when the doors are open.
const HOURS_ROW = '#F0E8E0'
const RED = '#b91c1c'
// The same yellow the spreadsheet uses on an opening or a closing time.
const YELLOW = '#fde68a'
// The line round it, so the mark survives being printed in black and white, or
// looked at on a screen with the brightness down in a bright kitchen.
const YELLOW_EDGE = '#b48c14'
// Different hours this day: the violet the screens use, and a deeper ink for
// the words on it so they hold up in a chat that shrinks the picture.
const VIOLET_WASH = CHANGED_HOURS_WASH
const VIOLET_EDGE = CHANGED_HOURS_EDGE
const VIOLET_INK = '#4c1d95'

// Three device pixels to the point.
//
// Two was not enough. A chat app resizes what it is given, so the picture that
// arrives is always smaller than the one that was sent, and starting with more
// is the only part of that we control.
//
// The other half is the sheet being narrower than a screen would want, which is
// in the layout: what decides whether the small print survives a resize is not
// the pixel count, it is how big the text is next to the whole width.
const SCALE = 3

const FONT = (size, weight = '400') =>
    `${weight} ${size}px "DM Sans", system-ui, -apple-system, sans-serif`

export function drawWeek(canvas, table) {
    const c = canvas.getContext('2d')

    // The events have to be measured before the sheet can be sized, because a
    // day with two acts on it makes that row taller and everything below it
    // moves down.
    // What the three columns either side of the week actually need, measured
    // rather than fixed at the worst case. Every point they give up is a point
    // the seven days get, and the days are where the long things are.
    const widest = (items, size, weight) => {
        c.font = FONT(size, weight)
        return Math.max(0, ...items.filter(Boolean).map(t => c.measureText(String(t)).width))
    }

    const cols = {
        nameCol: Math.min(160, Math.max(90, Math.max(
            widest(table.people.map(p => p.name), 14, '700'),
            widest(['HOURS ON THE DAY'], 12, '700'),
        ) + 24)),
        hoursCol: Math.min(78, Math.max(52, Math.max(
            widest(['HOURS'], 13, '700'),
            widest(table.people.map(p => p.hours), 14, '700'),
        ) + 20)),
        holidayCol: Math.min(62, Math.max(46, Math.max(
            widest(['HOLIDAY'], 13, '700'),
            widest(table.people.map(p => p.holiday), 14, '700'),
        ) + 18)),
    }

    const probe = sheetLayout(table, cols)

    // A card each rather than a line each, and which half is picked out depends
    // on what it is: the time on a delivery, because eleven and three are
    // different problems, and the name on a concert, because what you want to
    // know is which one it is.
    c.font = FONT(12)
    const cardFor = (lead, tail) => ({
        // Counted on the same normalised spacing wrapLines uses, so the two
        // agree about where the picked out half ends. A long tour name runs
        // over three lines and every one of them is still the name.
        leadLen: String(lead).split(/\s+/).filter(Boolean).join(' ').length,
        lines: wrapLines(`${lead}${tail}`, probe.dayCol - 30, t => c.measureText(t).width),
    })

    const CARD_PAD_LINES = 1
    // A band each for the places with a row of their own, measured the same way
    // the deliveries below are.
    const headlineCards = (table.headlines || []).map(one => one.perDay.map(list => list.map(e => ({
        ...cardFor(e.time || e.name, e.time ? ` ${e.name}` : ''),
        colours: kindColours(e.kind),
        checked: e.checked !== false,
    }))))

    const chipsPerDay = (table.extras || []).map(list => list.map(extra => ({
        ...cardFor(extra.time || extra.name, extra.time ? ` ${extra.name}` : ''),
        // The colour it has on screen. Every card on this band used to be
        // slate, so a catering job and a Feedr drop looked identical on the one
        // copy of the week that gets printed and pinned up.
        colours: kindColours(extra.kind),
        checked: extra.checked !== false,
    })))
    const cardLines = cards => cards.reduce((t, x) => t + x.lines.length + CARD_PAD_LINES, 0)

    const noteLines = table.notes.map(
        v => wrapLines(v, probe.dayCol - 12, t => c.measureText(t).width),
    )
    // Each band measured against its own width, which is however many day
    // columns it runs across rather than one of them.
    //
    // c.font directly, the same as the measuring above it. The font helper is
    // declared further down with the rest of the drawing, so calling it here
    // threw before a single pixel was drawn and the button said only that it
    // could not make the picture.
    c.font = FONT(11, '700')
    const bandWords = (table.bands || []).map(band => [
        band.runsIn ? '\u2039' : '', band.label, band.runsOn ? '\u203a' : '',
    ].filter(Boolean).join(' '))
    const bandLines = bandWords.map((words, i) => wrapLines(
        words,
        probe.dayCol * table.bands[i].span - 22,
        t => c.measureText(t).width,
    ))

    const l = sheetLayout(table, {
        ...cols,
        bandLines: bandLines.map(lines => lines.length),
        headlineLines: headlineCards.map(days => Math.max(1, ...days.map(cardLines))),
        deliveryLines: Math.max(1, ...chipsPerDay.map(cardLines)),
        noteLines: Math.max(1, ...noteLines.map(lines => lines.length)),
    })

    canvas.width = l.width * SCALE
    canvas.height = l.height * SCALE
    c.scale(SCALE, SCALE)
    c.textBaseline = 'middle'

    const font = (size, weight = '400') => { c.font = FONT(size, weight) }
    const box = (x, y, w, h, fill) => { c.fillStyle = fill; c.fillRect(x, y, w, h) }
    const rule = (x1, y1, x2, y2, colour = RULE, width = 1) => {
        c.strokeStyle = colour
        c.lineWidth = width
        c.beginPath()
        c.moveTo(x1, y1)
        c.lineTo(x2, y2)
        c.stroke()
    }

    const text = (value, x, y, { align = 'left', colour = INK, max = null } = {}) => {
        c.fillStyle = colour
        c.textAlign = align
        let out = String(value ?? '')
        if (max) {
            while (out && c.measureText(out).width > max) out = out.slice(0, -1)
            if (out.length < String(value ?? '').length) out = out.slice(0, -1) + '…'
        }
        c.fillText(out, x, y)
    }

    // Canvas has roundRect on it now, but not on every browser somebody might
    // open this on, so the path is drawn rather than assumed.
    const roundedPath = (x, y, w, h, r) => {
        c.beginPath()
        c.moveTo(x + r, y)
        c.arcTo(x + w, y, x + w, y + h, r)
        c.arcTo(x + w, y + h, x, y + h, r)
        c.arcTo(x, y + h, x, y, r)
        c.arcTo(x, y, x + w, y, r)
        c.closePath()
    }

    // A diamond drawn as a path, the one mark for different hours everywhere.
    const diamond = (cx, cy, r, colour) => {
        c.beginPath()
        c.moveTo(cx, cy - r)
        c.lineTo(cx + r, cy)
        c.lineTo(cx, cy + r)
        c.lineTo(cx - r, cy)
        c.closePath()
        c.fillStyle = colour
        c.fill()
    }

    // One card drawer for both bands. `ink` is the colour of the half that is
    // picked out; the rest is grey either way.
    const drawCards = (cards, i, bandTop, bandH, ink, edge) => {
        if (cards.length === 0) return

        const lineH = 15
        const padY = 5
        const gap = 6
        const width = l.dayCol - 10

        const heights = cards.map(card => padY * 2 + card.lines.length * lineH)
        const block = heights.reduce((t, v) => t + v, 0) + gap * (cards.length - 1)

        let top = bandTop + bandH / 2 - block / 2
        const x = l.columnX(i) + (l.dayCol - width) / 2
        const centre = x + width / 2

        cards.forEach((card, n) => {
            const own = card.colours
            roundedPath(x, top, width, heights[n], 5)
            c.fillStyle = own?.fill || '#ffffff'
            c.fill()
            c.strokeStyle = own?.edge || edge
            c.lineWidth = 1
            // Dashed means nobody has checked it: a model read it off a page
            // and no person has looked at it yet. The same mark the screen
            // uses, because this is the same week.
            if (card.checked === false) c.setLineDash([4, 3])
            c.stroke()
            c.setLineDash([])
            // The solid tick down the left, the same as a band wears, so the
            // colour survives being looked at from across a kitchen.
            if (own) box(x, top + 1, 3, heights[n] - 2, own.bar)

            let ty = top + padY + lineH / 2
            // How much of the picked out half is already behind us, so a name
            // that runs over three lines keeps its weight on all three.
            let used = 0

            card.lines.forEach(line => {
                const inLead = Math.max(0, Math.min(line.length, card.leadLen - used))
                const head = line.slice(0, inLead)
                const rest = line.slice(inLead)
                used += line.length + 1

                c.font = FONT(12, '700')
                const headW = head ? c.measureText(head).width : 0
                c.font = FONT(12)
                const restW = rest ? c.measureText(rest).width : 0

                c.textAlign = 'left'
                let tx = centre - (headW + restW) / 2
                if (head) {
                    c.font = FONT(12, '700')
                    c.fillStyle = ink
                    c.fillText(head, tx, ty)
                    tx += headW
                }
                if (rest) {
                    c.font = FONT(12)
                    c.fillStyle = MUTED
                    c.fillText(rest, tx, ty)
                }
                ty += lineH
            })

            top += heights[n] + gap
        })
    }

    // A shift written out with the opening or the closing time picked out in
    // yellow behind it, the way the spreadsheet does.
    //
    // Drawn in three pieces rather than as one string, because only one of them
    // is marked and it has to be measured to know how wide the highlight is.
    // Laid out from the left after working out the whole width, so the three
    // together still sit in the middle of the column.
    //
    // An end on a changed time is violet instead: the same box with a diamond
    // at the left of it, so the mark is a shape and not only a colour. The
    // diamond is drawn as a path, because a font glyph is whatever the phone
    // decides it is.
    const marked = (shift, centreX, y) => {
        const kindOf = (touched, edge) => (touched ? 'violet' : edge ? 'yellow' : null)
        const parts = [
            { text: shift.start, mark: kindOf(shift.changedStart, shift.opens) },
            { text: ' - ', mark: null },
            { text: shift.end, mark: kindOf(shift.changedEnd, shift.closes) },
        ]
        // The room inside the mark is in the sums rather than painted over the
        // top. A shift can be marked at both ends, and a box simply drawn wider
        // than the number under it would meet the other one in the middle.
        const MARK_PAD = 4
        const DIAMOND = 11
        parts.forEach(p => { p.diamond = p.mark === 'violet' })
        let widths = []
        const advance = (p, i) => widths[i] + (p.mark ? MARK_PAD * 2 : 0) + (p.diamond ? DIAMOND : 0)
        const sum = () => parts.reduce((t, p, i) => t + advance(p, i), 0)
        // Two violet ends and a long word do not always fit a column. The
        // letters get smaller rather than a diamond going: in a grey print the
        // diamond is the only thing telling a violet box from a yellow one.
        // The caller's font is put back afterwards for the next shift.
        const callerFont = c.font
        for (const size of [13, 12, 11, 10]) {
            c.font = FONT(size, '600')
            widths = parts.map(p => c.measureText(p.text).width)
            if (sum() <= l.dayCol - 6) break
        }
        const total = sum()

        let x = centreX - total / 2
        c.textAlign = 'left'
        parts.forEach((p, i) => {
            const wide = advance(p, i)
            if (p.mark) {
                roundedPath(x, y - 9, wide, 18, 3)
                c.fillStyle = p.mark === 'violet' ? VIOLET_WASH : YELLOW
                c.fill()
                c.strokeStyle = p.mark === 'violet' ? VIOLET_EDGE : YELLOW_EDGE
                c.lineWidth = p.mark === 'violet' ? 1.5 : 1
                c.stroke()
            }
            const inset = p.mark ? MARK_PAD : 0
            if (p.diamond) diamond(x + MARK_PAD + 4, y, 4, VIOLET_EDGE)
            c.fillStyle = p.mark === 'violet' ? VIOLET_INK : INK
            c.fillText(p.text, x + inset + (p.diamond ? DIAMOND : 0), y)
            x += wide
        })
        c.font = callerFont
    }

    box(0, 0, l.width, l.height, CREAM)

    // ---- the title
    let y = l.pad
    font(26, '700')
    text(table.title, l.pad, y + 18)
    font(14)
    text(table.subtitle, l.pad, y + 44, { colour: MUTED })
    y += l.titleH

    // ---- a word on what the yellow means, since a roster on a wall has
    // nobody standing beside it to explain
    //
    // Laid out from the right edge backwards, since the second line of words is
    // the longer and the first has to sit beside it without a gap that depends
    // on how wide a phone's letters are.
    font(11)
    const legendRight = l.width - l.pad
    const changedWords = 'different hours this day, check the time'
    const changedX = legendRight - c.measureText(changedWords).width
    const diamondX = changedX - 6 - 4.5
    const yellowWords = 'opening or closing shift'
    const yellowX = diamondX - 4.5 - 22 - c.measureText(yellowWords).width
    // A long restaurant name would run into the key, so then the key drops to
    // the line of the dates, which is short.
    font(26, '700')
    const titleRight = l.pad + c.measureText(table.title).width
    font(11)
    const keyY = titleRight > yellowX - 22 - 12 ? l.pad + 44 : l.pad + 15
    // Edged like the boxes it explains, so it still matches them in grey.
    c.fillStyle = YELLOW
    c.fillRect(yellowX - 22, keyY - 7, 14, 14)
    c.strokeStyle = YELLOW_EDGE
    c.lineWidth = 1
    c.strokeRect(yellowX - 22, keyY - 7, 14, 14)
    text(yellowWords, yellowX, keyY, { colour: MUTED })
    diamond(diamondX, keyY, 4.5, VIOLET_EDGE)
    text(changedWords, changedX, keyY, { colour: MUTED })

    // ---- the days
    const headTop = y
    box(l.pad, y, l.width - l.pad * 2, l.headH, GREEN)
    font(13, '700')
    text('STAFF', l.pad + 12, y + l.headH / 2, { colour: '#ffffff' })
    table.head.forEach((h, i) => {
        const x = l.columnX(i) + l.dayCol / 2
        font(13, '700')
        text(h.day.toUpperCase(), x, y + 15, { align: 'center', colour: '#ffffff' })
        font(11)
        text(h.label, x, y + 31, { align: 'center', colour: 'rgba(255,255,255,0.75)' })
        // Gold on the green, the same as every screen shows it.
        if (h.holiday) {
            font(11, '700')
            text(h.holiday.toUpperCase(), x, y + 47, { align: 'center', colour: BANK_HOLIDAY_ON_DARK })
        }
    })
    font(13, '700')
    if (l.holidayCol) {
        text('HOLIDAY', l.holidayCentreX, y + l.headH / 2, { align: 'center', colour: '#ffffff' })
    }
    text('HOURS', l.hoursCentreX, y + l.headH / 2, { align: 'center', colour: '#ffffff' })
    const gridTop = y + l.headH
    y += l.headH

    // ---- the store's own hours
    box(l.pad, y, l.width - l.pad * 2, l.metaH, HOURS_ROW)
    font(12, '700')
    text('OPENING HOURS', l.pad + 12, y + l.metaH / 2, { colour: INK })
    font(13, '700')
    table.storeHours.forEach((v, i) => {
        // The whole column, a row at a time. Painted per row rather than as one
        // tall rectangle because rows paint their own backgrounds after this
        // point and would cover it.
        if (table.head[i]?.holiday) box(l.columnX(i), y, l.dayCol, l.metaH, BANK_HOLIDAY_WASH)
        const centre = l.columnX(i) + l.dayCol / 2
        if (table.head[i]?.change) {
            // Only the day's own hours. The usual ones are on the screens and
            // saying them here would be two sets of hours on one cell.
            box(l.columnX(i) + 2, y + 2, l.dayCol - 4, l.metaH - 4, VIOLET_WASH)
            c.strokeStyle = VIOLET_EDGE
            c.lineWidth = 2
            c.strokeRect(l.columnX(i) + 3, y + 3, l.dayCol - 6, l.metaH - 6)
            const room = l.dayCol - 10 - 14
            font(13, '700')
            const shown = Math.min(c.measureText(v).width, room)
            const left = centre - (shown + 14) / 2
            diamond(left + 4.5, y + l.metaH / 2, 4.5, VIOLET_EDGE)
            text(v, left + 14, y + l.metaH / 2, { colour: VIOLET_INK, max: room })
            return
        }
        text(v, centre, y + l.metaH / 2, {
            align: 'center', colour: v === 'Closed' ? RED : INK, max: l.dayCol - 10,
        })
    })
    // The same weight that separates one person from the next, so the bands at
    // the top read as their own things rather than as shading behind the week.
    rule(l.pad, y + l.metaH, l.width - l.pad, y + l.metaH, RULE_ROW, 2)
    y += l.metaH

    let bandsTop = 0
    let bandsBottom = 0

    // ---- what runs across the week, as one bar each
    //
    // A discount week is one thing, so it is drawn once across the days it
    // covers rather than as a chip repeated on each of them. The arrows say it
    // began before this week or carries on after it, which a bar clipped at the
    // edge of the sheet cannot say on its own.
    if (l.bandsH) {
        box(l.pad, y, l.width - l.pad * 2, l.bandsH, '#ffffff')
        font(11, '700')
        // Named like every other row. A blank left column read as a strip of
        // colour nobody had labelled, on a sheet where OPENING HOURS, EVENTS and
        // ALSO ON all say what they are.
        text('ONGOING', l.pad + 12, y + l.bandsH / 2, { colour: '#475569' })

        bandsTop = y
        let bandY = y + 3
        table.bands.forEach((band, i) => {
            const colours = kindColours(band.kind)
            const height = l.bandHeights[i]
            const x = l.columnX(band.start)
            const w = l.dayCol * band.span
            // Filled, then a line round it, then the solid tick down the
            // left. Without the outline a pale fill on a white sheet gave no
            // answer to the one thing the band is for, which is when it stops.
            roundedPath(x + 2, bandY, w - 4, height - 4, 4)
            c.fillStyle = colours.fill
            c.fill()
            c.strokeStyle = colours.edge
            c.lineWidth = 1
            c.stroke()
            box(x + 2, bandY, 3, height - 4, colours.bar)
            bandLines[i].forEach((line, n) => {
                text(line, x + 9, bandY + 11 + n * 14, { colour: colours.ink })
            })
            bandY += height
        })
        bandsBottom = y + l.bandsH
        rule(l.pad, y + l.bandsH, l.width - l.pad, y + l.bandsH, RULE_ROW, 2)
        y += l.bandsH
    }

    // ---- the one place big enough for a row of its own
    //
    // Named after the place rather than "Events", and in its own colour rather
    // than the app's orange, which is catering's and was the reason this was
    // folded away in the first place.
    ;(table.headlines || []).forEach((one, i) => {
        const bandH = l.headlineHeights[i]
        if (!bandH) return
        const colours = kindColours(one.kind)
        box(l.pad, y, l.width - l.pad * 2, bandH, colours.fill)
        font(11, '700')
        text(one.name.toUpperCase(), l.pad + 12, y + bandH / 2, { colour: colours.ink })
        headlineCards[i].forEach((cards, d) => drawCards(cards, d, y, bandH, colours.ink, colours.edge))
        rule(l.pad, y + bandH, l.width - l.pad, y + bandH, RULE_ROW, 2)
        y += bandH
    })

    // ---- everything else the day has on, written out in full rather than cut
    // short. One band, because what is on next door used to have a second one
    // in the app's own orange, which put it in the same colour as catering.
    if (l.deliveriesH) {
        box(l.pad, y, l.width - l.pad * 2, l.deliveriesH, '#f1f5f9')
        font(11, '700')
        text('ALSO ON', l.pad + 12, y + l.deliveriesH / 2, { colour: '#475569' })
        chipsPerDay.forEach((cards, i) => drawCards(cards, i, y, l.deliveriesH, '#1e293b', '#cbd5e1'))
        rule(l.pad, y + l.deliveriesH, l.width - l.pad, y + l.deliveriesH, RULE_ROW, 2)
        y += l.deliveriesH
    }

    // ---- the people
    const rowEdges = []

    table.people.forEach((person, row) => {
        const top = y
        box(l.pad, y, l.width - l.pad * 2, l.shiftH + l.breakH, row % 2 ? '#ffffff' : '#fcfbf9')

        // Down the middle of the whole row, breaks included, rather than of
        // the shift half of it. Against the times alone they sat high and the
        // row looked top heavy.
        const middle = y + (l.shiftH + l.breakH) / 2

            font(14, '700')
        text(person.name, l.pad + 12, middle, { max: l.nameCol - 20 })
        text(person.hours, l.hoursCentreX, middle, { align: 'center' })
        if (l.holidayCol && person.holiday) {
            text(person.holiday, l.holidayCentreX, middle, { align: 'center', colour: '#4a7fb5' })
        }

        // Where each day's times end and its breaks begin: the middle of the
        // row, unless the day has two shifts. Two were drawn 15 apart in yellow
        // boxes 18 tall, so a box sat on the line under it (his, 10 October). A
        // day with two takes what it needs from the breaks half, which only
        // ever holds one short line, and the step is a box and a pixel.
        const STEP = 19
        const splits = person.days.map(day => {
            const stack = day.shifts.length
            if (stack < 2) return l.shiftH
            const needed = stack * 18 + (stack - 1) * 1 + 2
            return l.shiftH + Math.min(Math.max(0, l.breakH - 12), Math.max(0, needed - l.shiftH))
        })

        person.days.forEach((day, i) => {
            const x = l.columnX(i) + l.dayCol / 2
            const split = splits[i]
            if (table.head[i]?.holiday) {
                box(l.columnX(i), top, l.dayCol, l.shiftH + l.breakH, BANK_HOLIDAY_WASH)
            }

            // A day they are not about, filled and said in one word. Which kind
            // of not about is deliberately not here: the manager sees that on
            // screen, and a roster on a wall does not need to say who was sick.
            // Only when nobody is on. A shift on a day somebody does not
            // usually work is still a shift they are doing, and once it is on
            // the roster it is an ordinary day.
            if (day.away && day.shifts.length === 0) {
                box(l.columnX(i), top, l.dayCol, l.shiftH + l.breakH, AWAY.fill)
                font(11, '700')
                text(AWAY.label, x, top + (l.shiftH + l.breakH) / 2, {
                    align: 'center', colour: AWAY.ink, max: l.dayCol - 8,
                })
            }

            font(13, '600')
            day.shifts.forEach((s, n) => {
                marked(s, x, y + split / 2 + (n - (day.shifts.length - 1) / 2) * STEP)
            })
            font(10)
            const stack = day.breaks.length
            day.breaks.forEach((words, n) => {
                // In the middle of the break half rather than hard against the
                // line above it, which left the row bottom heavy.
                text(words, x, y + split + (l.shiftH + l.breakH - split) / 2 + (n - (stack - 1) / 2) * 11, {
                    align: 'center', colour: RED, max: l.dayCol - 8,
                })
            })
        })

        // A hairline between somebody's times and their breaks. A person is one
        // row made of two, and drawn with one weight the sheet reads as twice
        // as many rows as it has people.
        //
        // A day at a time, so a blocked day is not divided into two halves it
        // does not have. Nobody is on, so there is no break to separate from
        // anything, and a line through it only says there might have been.
        person.days.forEach((day, i) => {
            if (day.away) return
            rule(l.columnX(i), top + splits[i], l.columnX(i) + l.dayCol, top + splits[i], FAINT)
        })

        // Recorded rather than drawn. A row paints its own background and a
        // blocked day paints its own block, and both go down after the line
        // above them, so the line disappeared under them.
        if (row === 0) rowEdges.push(top)
        y += l.shiftH + l.breakH
        rowEdges.push(y)
    })

    // Now, over everything, so nothing can paint them out.
    for (const edge of rowEdges) rule(l.pad, edge, l.width - l.pad, edge, RULE_ROW, 2)

    // ---- anything the manager wants read
    if (table.notes.some(Boolean)) {
        box(l.pad, y, l.width - l.pad * 2, l.notesH, '#fef2f2')
        font(11, '700')
        text('NOTES', l.pad + 12, y + l.notesH / 2, { colour: RED })
        font(12, '600')
        noteLines.forEach((lines, i) => {
            const x = l.columnX(i) + l.dayCol / 2
            const top = y + l.notesH / 2 - ((lines.length - 1) * 15) / 2
            lines.forEach((line, n) => {
                text(line, x, top + n * 15, { align: 'center', colour: RED })
            })
        })
    }
    y += l.notesH

    // ---- what each day came to
    box(l.pad, y, l.width - l.pad * 2, l.totalH, GREEN)
    font(12, '700')
    text('HOURS ON THE DAY', l.pad + 12, y + l.totalH / 2, { colour: '#ffffff' })
    font(14, '700')
    table.dayHours.forEach((h, i) => {
        text(h, l.columnX(i) + l.dayCol / 2, y + l.totalH / 2, { align: 'center', colour: '#ffffff' })
    })
    // The week's total in its own cell. It is the one number on the sheet
    // anybody is asked about, and sitting in the same green as the seven days
    // beside it, it read as an eighth day.
    box(l.hoursX, y, l.hoursCol, l.totalH, ACCENT)
    text(table.totalHours, l.hoursCentreX, y + l.totalH / 2, { align: 'center', colour: '#ffffff' })
    const gridBottom = y + l.totalH
    y += l.totalH

    // ---- the lines between the days, drawn last and in one pass
    //
    // They run from the day names all the way to the total at the bottom, so
    // every band between them is divided the same way. Per row they only ever
    // covered the people, which left the store hours, the events and what each
    // day came to floating in seven unmarked spaces.
    const edges = []
    // The six inside the week, which are the only ones the bands interrupt.
    const betweenDays = new Set()
    for (let i = 0; i <= 7; i++) {
        edges.push(l.columnX(i))
        if (i > 0 && i < 7) betweenDays.add(l.columnX(i))
    }
    if (l.holidayCol) edges.push(l.holidayX)
    edges.push(l.hoursX)
    for (const x of edges) {
        // White over the two green bands, because a cream rule on dark green is
        // no rule at all.
        rule(x, headTop, x, gridTop, 'rgba(255,255,255,0.3)')

        // Only the dividers between one weekday and the next stop at the
        // bands. A bar running Tuesday to Saturday cut into five by them reads
        // as five things again, which is what the band was drawn to stop.
        //
        // The edges of the week are a different job and they carry on: the one
        // before Sunday closes the names off, and the ones after Saturday hold
        // Holiday and Hours apart. Those are the sides of a table rather than
        // marks inside it, and a table with no right hand side looks unfinished
        // whatever is in the row.
        if (bandsBottom && betweenDays.has(x)) {
            rule(x, gridTop, x, bandsTop, RULE_DAY)
            rule(x, bandsBottom, x, gridBottom - l.totalH, RULE_DAY)
        } else {
            rule(x, gridTop, x, gridBottom - l.totalH, RULE_DAY)
        }

        rule(x, gridBottom - l.totalH, x, gridBottom, 'rgba(255,255,255,0.3)')
    }

    // ---- messages
    if (table.messages.length || table.standing) {
        y += 8
        font(12)
        table.messages.forEach((m, i) => {
            text(m, l.pad, y + 8 + i * 22, { colour: MUTED, max: l.width - l.pad * 2 })
        })
        // The standing line gets a band rather than the faintest text on the
        // picture. It is what explains the yellow and why a closing shift has
        // no finishing time, and it is tinted to match the mark it is about.
        if (table.standing) {
            const noteY = y + table.messages.length * 22
            box(l.pad, noteY, l.width - l.pad * 2, 26, '#fef8e1')
            rule(l.pad, noteY, l.width - l.pad, noteY, YELLOW_EDGE, 1)
            font(12, '500')
            text(table.standing, l.pad + 10, noteY + 13, {
                colour: '#6b5310', max: l.width - l.pad * 2 - 20,
            })
        }
    }

    return canvas
}

// The picture as a file, ready to hand to the share sheet.
//
// PNG rather than JPEG. A table is flat colour and sharp edges, which is what
// PNG is for and what JPEG makes a mess of: the small red break text would come
// out with a halo round every letter.
export function weekImageBlob(table) {
    const canvas = document.createElement('canvas')
    drawWeek(canvas, table)
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
}
