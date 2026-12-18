import { sheetLayout, shareName, wrapLines, AWAY } from '@/lib/rosterShare'
import { kindColours } from '@/lib/diary'
import { loadJsPdf, rgb, embedHubFont } from '@/lib/pdfPage'
import { CHANGED_HOURS_WASH, CHANGED_HOURS_EDGE } from '@/lib/controlStyles'

// The week as a PDF, for printing and putting on the wall.
//
// Landscape A4, because a week is seven columns wide and portrait makes each
// one about two centimetres. Drawn with the same layout the picture uses, so
// the two agree about where everything sits.
//
// Everything comes off weekTable, the same shape the screen reads.
const GREEN = [24, 47, 36]
// The opening hours row, the same warm tint as the picture.
const HOURS_ROW = [240, 232, 224]
const INK = [17, 24, 39]
const RED = [185, 28, 28]
// The week's own total, which is not one of the seven days beside it.
const ACCENT = [194, 65, 12]
const YELLOW = [253, 230, 138]
// The line round the yellow, and the only reason it exists is that this sheet
// gets printed on whatever is in the office. In black and white the yellow
// becomes a tint you have to hunt for, and the mark on an opening or a closing
// time is the one thing here that nothing else says twice. An outline is a
// shape rather than a colour, so it survives the trip.
const YELLOW_EDGE = [180, 140, 20]
// Different hours this day, the same violet as the picture and the screens.
const VIOLET_WASH = rgb(CHANGED_HOURS_WASH)
const VIOLET_EDGE = rgb(CHANGED_HOURS_EDGE)
const VIOLET_INK = [76, 29, 149]
// How tall the yellow box round a time is at the usual lettering, and the gap
// kept between two shifts on one day.
const MARK_H = 10.2
const STACK_GAP = 1
// The least a day's breaks half keeps when two shifts borrow from it: room for
// its one line of small print.
const BREAK_FLOOR = 8

// Three weights, because a printed week is read by its lines before it is read
// by its words. The eye follows a column down and a person across, and it can
// only do that if those two are heavier than the hairline inside a row.
//
//   ROW   between one person and the next, and under each band at the top
//   DAY   between one day and the next
//   SOFT  between somebody's times and their breaks, which are one thing
const RULE_ROW = { rgb: [120, 113, 100], width: 1.1 }
const RULE_DAY = { rgb: [168, 161, 149], width: 0.7 }
const RULE_SOFT = { rgb: [225, 220, 212], width: 0.4 }

// save is an option only so a test can build a page without putting a file on
// somebody's disk. It defaults to saving, because that is what every caller in
// the app wants and a flag nobody passes should do the obvious thing.
export async function weekPdf(table, restaurantName, weekStart, { save = true, fetchFile } = {}) {
    const pdf = new (await loadJsPdf())({ unit: 'pt', format: 'a4', orientation: 'landscape' })
    const pageWidth = pdf.internal.pageSize.getWidth()
    // DM Sans, the same as the picture, or Helvetica if it could not be had.
    // Every width below is measured in whichever it is.
    const FONT = await embedHubFont(pdf, fetchFile)

    // Measured before the sheet is sized, because a day with two acts on it
    // makes that row taller and everything below it moves down.
    pdf.setFont(FONT, 'normal')
    pdf.setFontSize(7)
    // What the three fixed columns actually need, measured rather than guessed.
    //
    // Clamped at both ends. A floor so a week of short names does not leave the
    // heading squashed against its own edge, and a ceiling so one very long
    // name cannot eat the week. Anything longer than the ceiling is shortened
    // the way it always was.
    const widest = (items, size, style) => {
        pdf.setFontSize(size)
        pdf.setFont(FONT, style)
        return Math.max(0, ...items.filter(Boolean).map(t => pdf.getTextWidth(String(t))))
    }

    const nameCol = Math.min(160, Math.max(80,
        Math.max(
            widest(table.people.map(p => p.name), 9, 'bold'),
            widest(['HOURS ON THE DAY'], 8, 'bold'),
        ) + 16))

    const hoursCol = Math.min(78, Math.max(46,
        Math.max(
            widest(['HOURS'], 8, 'bold'),
            widest(table.people.map(p => p.hours), 9, 'bold'),
        ) + 16))

    const holidayCol = Math.min(62, Math.max(40,
        Math.max(
            widest(['HOLIDAY'], 7, 'bold'),
            widest(table.people.map(p => p.holiday), 9, 'bold'),
        ) + 14))

    const cols = { nameCol, hoursCol, holidayCol }

    // Put the font back. Measuring above left it on bold, and everything below
    // wraps by asking how wide its own text is, so leaving it there quietly
    // measured every card in a heavier face than it is drawn in and broke the
    // lines earlier than they needed to break.
    pdf.setFont(FONT, 'normal')
    pdf.setFontSize(7)

    const probe = sheetLayout(table, { width: pageWidth, pad: 24, ...cols })
    // Both bands draw the same card. What differs is which half is picked out:
    // on a delivery it is the time, because eleven and three are different
    // problems, and on a concert it is the name, because what you are looking
    // for is which one it is.
    const cardFor = (lead, tail) => ({
        // How many characters of the wrapped text belong to the half that is
        // picked out, counted on the same normalised spacing wrapLines uses so
        // the two agree about where they are. A long concert name runs over
        // three lines and every one of them is still the name.
        leadLen: String(lead).split(/\s+/).filter(Boolean).join(' ').length,
        lines: wrapLines(`${lead}${tail}`, probe.dayCol - 26, t => pdf.getTextWidth(t)),
    })

    // A card each rather than a line each. Two things on a Wednesday read as
    // one paragraph when they are plain lines, and the time is picked out
    // because a delivery at eleven and a delivery at three are different
    // problems, which is the whole reason these carry a time.
    //
    // The time sits beside the name rather than above it. Above was clearer and
    // cost twice the height, and this band is on a landscape page that already
    // squeezes itself to fit a week of people onto it.
    //
    // Measured in lines because that is the currency the layout works in.
    const CHIP_PAD_LINES = 1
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
    const dayChipLines = chipsPerDay.map(
        chips => chips.reduce((t, c) => t + c.lines.length + CHIP_PAD_LINES, 0),
    )
    const noteLines = table.notes.map(
        v => wrapLines(v, probe.dayCol - 8, t => pdf.getTextWidth(t)),
    )
    // Each band measured against its own width, which is however many day
    // columns it runs across rather than one of them. Without this the words
    // ran out of the bar and across the days beside it.
    pdf.setFontSize(7)
    pdf.setFont(FONT, 'bold')
    const bandWords = (table.bands || []).map(band => [
        band.runsIn ? '‹' : '', band.label, band.runsOn ? '›' : '',
    ].filter(Boolean).join(' '))
    const bandLines = bandWords.map((words, i) => wrapLines(
        words,
        probe.dayCol * table.bands[i].span - 22,
        t => pdf.getTextWidth(t),
    ))

    const l = sheetLayout(table, {
        width: pageWidth,
        pad: 24,
        ...cols,
        bandLines: bandLines.map(lines => lines.length),
        headlineLines: headlineCards.map(days => Math.max(
            1,
            ...days.map(cards => cards.reduce((t, c) => t + c.lines.length + 1, 0)),
        )),
        deliveryLines: Math.max(1, ...dayChipLines),
        noteLines: Math.max(1, ...noteLines.map(lines => lines.length)),
    })

    // The picture can be as tall as it likes. A page cannot, so the rows are
    // squeezed to fit rather than spilling onto a second sheet nobody prints.
    const pageHeight = pdf.internal.pageSize.getHeight()
    const squeeze = Math.min(1, (pageHeight - 24 * 2) / (l.height - 24 * 2))
    const h = value => value * squeeze

    let y = l.pad

    const box = (x, yy, w, hh, colour) => {
        pdf.setFillColor(...colour)
        pdf.rect(x, yy, w, hh, 'F')
    }
    const at = (value, x, yy, { align = 'left', size = 9, style = 'normal', rgb: colour = [17, 24, 39], max = null } = {}) => {
        pdf.setFont(FONT, style)
        pdf.setFontSize(size)
        pdf.setTextColor(...colour)
        let out = String(value ?? '')
        if (max) {
            while (out && pdf.getTextWidth(out) > max) out = out.slice(0, -1)
        }
        pdf.text(out, x, yy, { align })
    }

    // A shift with its opening or closing time picked out in yellow, the way
    // the spreadsheet does. Three pieces rather than one string, because only
    // one of them is marked and it has to be measured to know how wide.
    //
    // `size` is the lettering's, 8 unless a day has two shifts that would not
    // otherwise fit (see below). The box round a time grows and shrinks with it.
    //
    // An end on a changed time is violet and carries a diamond at the left of
    // its box. jsPDF's own fonts have no diamond, so it is a filled shape.
    const diamond = (cx, cy, r, colour) => {
        pdf.setFillColor(...colour)
        pdf.lines([[r, r], [-r, r], [-r, -r], [r, -r]], cx, cy - r, [1, 1], 'F', true)
    }

    const marked = (shift, centreX, yy, wanted = 8) => {
        pdf.setFont(FONT, 'bold')
        const kindOf = (touched, edge) => (touched ? 'violet' : edge ? 'yellow' : null)
        const parts = [
            { text: shift.start, mark: kindOf(shift.changedStart, shift.opens) },
            { text: ' - ', mark: null },
            { text: shift.end, mark: kindOf(shift.changedEnd, shift.closes) },
        ]
        // The room inside the mark, and it is in the sums rather than drawn
        // over the top. A shift can be marked at both ends, so if the box were
        // simply painted wider than the number it sits on, the one round the
        // start and the one round the finish would meet in the middle.
        parts.forEach(p => { p.diamond = p.mark === 'violet' })
        // Two violet ends and a long word do not always fit a column. The
        // letters get smaller rather than a diamond going: in a grey print the
        // diamond is the only thing telling a violet box from a yellow one.
        let size, k, MARK_PAD, DIAMOND, widths, total
        for (const step of [0, 0.5, 1, 1.5]) {
            size = wanted - step
            k = size / 8
            MARK_PAD = 2.4 * k
            DIAMOND = 6 * k
            pdf.setFontSize(size)
            widths = parts.map(p => pdf.getTextWidth(p.text))
            total = parts.reduce((t, p, i) => t + widths[i] + (p.mark ? MARK_PAD * 2 : 0) + (p.diamond ? DIAMOND : 0), 0)
            if (total <= l.dayCol - 4) break
        }
        const advance = (p, i) => widths[i] + (p.mark ? MARK_PAD * 2 : 0) + (p.diamond ? DIAMOND : 0)

        let x = centreX - total / 2
        parts.forEach((p, i) => {
            const wide = advance(p, i)
            if (p.mark) {
                const violet = p.mark === 'violet'
                pdf.setFillColor(...(violet ? VIOLET_WASH : YELLOW))
                pdf.setDrawColor(...(violet ? VIOLET_EDGE : YELLOW_EDGE))
                pdf.setLineWidth(violet ? 0.7 : 0.4)
                // Rounded, the same as the mark on screen.
                pdf.roundedRect(x, yy - 6.9 * k, wide, MARK_H * k, 1.5, 1.5, 'FD')
            }
            if (p.diamond) diamond(x + MARK_PAD + 2 * k, yy - 1.9 * k, 2 * k, VIOLET_EDGE)
            at(p.text, x + (p.mark ? MARK_PAD : 0) + (p.diamond ? DIAMOND : 0), yy, {
                size, style: 'bold', rgb: p.mark === 'violet' ? VIOLET_INK : INK,
            })
            x += wide
        })
    }

    // ---- title
    at(table.title, l.pad, y + h(18), { size: 16, style: 'bold' })
    // The key, laid out from the right edge backwards so the two never touch
    // whatever the font is.
    pdf.setFont(FONT, 'normal')
    pdf.setFontSize(7)
    const changedWords = 'different hours this day, check the time'
    const changedX = pageWidth - l.pad - pdf.getTextWidth(changedWords)
    const diamondX = changedX - 4 - 3
    const yellowWords = 'opening or closing shift'
    const yellowX = diamondX - 3 - 14 - pdf.getTextWidth(yellowWords)
    // A long restaurant name would run into the key, so then the key drops to
    // the line of the dates, which is short.
    pdf.setFont(FONT, 'bold')
    pdf.setFontSize(16)
    const titleRight = l.pad + pdf.getTextWidth(table.title)
    const keyBase = titleRight > yellowX - 13 - 8 ? 36 : 15
    // The square is centred on the same line as the diamond and the words.
    pdf.setFillColor(...YELLOW)
    pdf.setDrawColor(...YELLOW_EDGE)
    pdf.setLineWidth(0.4)
    pdf.rect(yellowX - 13, y + h(keyBase - 2.5) - 4.5, 9, 9, 'FD')
    at(yellowWords, yellowX, y + h(keyBase), { size: 7, rgb: [107, 114, 128] })
    diamond(diamondX, y + h(keyBase - 2.5), 3, VIOLET_EDGE)
    at(changedWords, changedX, y + h(keyBase), { size: 7, rgb: [107, 114, 128] })
    at(table.subtitle, l.pad, y + h(36), { size: 9, rgb: [107, 114, 128] })
    y += h(l.titleH)

    // ---- days
    const headTop = y
    box(l.pad, y, pageWidth - l.pad * 2, h(l.headH), GREEN)
    at('STAFF', l.pad + 8, y + h(l.headH) / 2 + 3, { size: 8, style: 'bold', rgb: [255, 255, 255] })
    const GOLD = [232, 200, 120]
    // The same wash the screen uses, as the numbers a PDF wants.
    const GOLD_WASH = [251, 244, 226]
    table.head.forEach((head, i) => {
        const x = l.columnX(i) + l.dayCol / 2
        at(head.day.toUpperCase(), x, y + h(16), { align: 'center', size: 8, style: 'bold', rgb: [255, 255, 255] })
        at(head.label, x, y + h(30), { align: 'center', size: 7, rgb: [225, 230, 226] })
        // Gold on the green, the same as every screen shows it.
        if (head.holiday) {
            at(head.holiday.toUpperCase(), x, y + h(44), { align: 'center', size: 7, style: 'bold', rgb: GOLD })
        }
    })
    if (l.holidayCol) {
        at('HOLIDAY', l.holidayCentreX, y + h(l.headH) / 2 + 3, {
            align: 'center', size: 8, style: 'bold', rgb: [255, 255, 255],
        })
    }
    at('HOURS', l.hoursCentreX, y + h(l.headH) / 2 + 3, {
        align: 'center', size: 8, style: 'bold', rgb: [255, 255, 255],
    })
    const gridTop = y + h(l.headH)
    y += h(l.headH)

    // ---- the rows about the day
    box(l.pad, y, pageWidth - l.pad * 2, h(l.metaH), HOURS_ROW)
    at('OPENING HOURS', l.pad + 8, y + h(l.metaH) / 2 + 3, { size: 8, style: 'bold', rgb: INK })
    table.storeHours.forEach((v, i) => {
        // The whole column, a row at a time, because rows paint their own
        // backgrounds after this point and would cover one tall rectangle.
        if (table.head[i]?.holiday) box(l.columnX(i), y, l.dayCol, h(l.metaH), GOLD_WASH)
        const centre = l.columnX(i) + l.dayCol / 2
        const baseline = y + h(l.metaH) / 2 + 3
        if (table.head[i]?.change) {
            // Only the day's own hours; the usual ones are on the screens.
            box(l.columnX(i) + 1.5, y + 1.5, l.dayCol - 3, h(l.metaH) - 3, VIOLET_WASH)
            pdf.setDrawColor(...VIOLET_EDGE)
            pdf.setLineWidth(1)
            pdf.rect(l.columnX(i) + 2.5, y + 2.5, l.dayCol - 5, h(l.metaH) - 5, 'S')
            const room = l.dayCol - 8 - 10
            pdf.setFont(FONT, 'bold')
            pdf.setFontSize(8)
            const shown = Math.min(pdf.getTextWidth(v), room)
            const left = centre - (shown + 10) / 2
            diamond(left + 3, baseline - 2.8, 3, VIOLET_EDGE)
            at(v, left + 10, baseline, { size: 8, style: 'bold', rgb: VIOLET_INK, max: room })
            return
        }
        at(v, centre, baseline, {
            align: 'center', size: 8, style: 'bold', rgb: v === 'Closed' ? RED : INK, max: l.dayCol - 8,
        })
    })
    y += h(l.metaH)
    bandRule()

    // The same weight that separates one person from the next, so the bands at
    // the top read as their own things rather than as shading behind the week.
    function bandRule() {
        pdf.setDrawColor(...RULE_ROW.rgb)
        pdf.setLineWidth(RULE_ROW.width)
        pdf.line(l.pad, y, pageWidth - l.pad, y)
        pdf.setLineWidth(0.5)
    }

    // One drawer for both bands.
    function drawCards(cards, i, bandTop, bandH, ink, edge) {
        if (cards.length === 0) return

        // The lettering inside a card does not shrink with the squeeze, so the
        // spacing has a floor under it. Without one, a busy week closes the gap
        // until the lines touch.
        const lineH = Math.max(8.4, h(9))
        const padY = Math.max(1.8, h(2.5))
        const gap = Math.max(2.5, h(3.5))
        const width = l.dayCol - 6

        const heights = cards.map(c => padY * 2 + c.lines.length * lineH)
        const block = heights.reduce((t, v) => t + v, 0) + gap * (cards.length - 1)

        let top = bandTop + h(bandH) / 2 - block / 2
        const x = l.columnX(i) + (l.dayCol - width) / 2
        const centre = x + width / 2

        cards.forEach((card, n) => {
            const own = card.colours
            pdf.setFillColor(...(own ? rgb(own.fill) : [255, 255, 255]))
            pdf.setDrawColor(...(own ? rgb(own.edge) : edge))
            pdf.setLineWidth(0.4)
            // Dashed means nobody has checked it: a model read it off a page
            // and no person has looked at it yet. The same mark the screen
            // uses, because this is the same week.
            if (card.checked === false) pdf.setLineDashPattern([1, 0.8], 0)
            pdf.roundedRect(x, top, width, heights[n], h(3), h(3), 'FD')
            pdf.setLineDashPattern([], 0)
            // The solid tick down the left, the same as a band wears, so the
            // colour survives a black and white printer badly.
            if (own) box(x, top + 0.4, 1.2, heights[n] - 0.8, rgb(own.bar))

            let ty = top + padY + lineH * 0.75
            // How much of the picked out half is already behind us. A long
            // concert name runs over two or three lines, and it used to be
            // checked with "does this line start with the whole name", which is
            // only ever true when the name fits on one. Every card that wrapped
            // came out entirely grey, with none of the colour it has on screen.
            let used = 0

            card.lines.forEach(line => {
                const inLead = Math.max(0, Math.min(line.length, card.leadLen - used))
                const head = line.slice(0, inLead)
                const rest = line.slice(inLead)
                used += line.length + 1

                pdf.setFontSize(7)
                pdf.setFont(FONT, 'bold')
                const headW = head ? pdf.getTextWidth(head) : 0
                pdf.setFont(FONT, 'normal')
                const restW = rest ? pdf.getTextWidth(rest) : 0

                const startX = centre - (headW + restW) / 2
                if (head) at(head, startX, ty, { size: 7, style: 'bold', rgb: ink })
                if (rest) at(rest, startX + headW, ty, { size: 7, rgb: [107, 114, 128] })
                ty += lineH
            })

            top += heights[n] + gap
        })
    }

    let bandsTop = 0
    let bandsBottom = 0

    // ---- what runs across the week, as one bar each
    //
    // A discount week is one thing, so it is drawn once across the days it
    // covers rather than as a chip repeated on each of them. The arrows say it
    // began before this week or carries on after it.
    if (l.bandsH) {
        bandsTop = y
        let bandY = y + h(3)
        table.bands.forEach((band, i) => {
            const colours = kindColours(band.kind)
            const height = h(l.bandHeights[i])
            const x = l.columnX(band.start)
            const w = l.dayCol * band.span
            // Filled, then a line round it, then the solid tick down the left.
            // Without the outline a pale fill on a white sheet gave no answer
            // to the one thing the band is for, which is when it stops.
            pdf.setFillColor(...rgb(colours.fill))
            pdf.setDrawColor(...rgb(colours.edge))
            pdf.setLineWidth(0.4)
            pdf.roundedRect(x + 2, bandY, w - 4, height - h(4), h(3), h(3), 'FD')
            box(x + 2, bandY, 3, height - h(4), rgb(colours.bar))
            bandLines[i].forEach((line, n) => {
                at(line, x + 9, bandY + h(10) + n * h(14), {
                    size: 7, style: 'bold', rgb: rgb(colours.ink),
                })
            })
            bandY += height
        })
        bandsBottom = y + h(l.bandsH)
        y += h(l.bandsH)
        bandRule()
    }

    // ---- the one place big enough for a row of its own
    ;(table.headlines || []).forEach((one, i) => {
        const bandH = l.headlineHeights[i]
        if (!bandH) return
        const colours = kindColours(one.kind)
        box(l.pad, y, pageWidth - l.pad * 2, h(bandH), rgb(colours.fill))
        at(one.name.toUpperCase(), l.pad + 8, y + h(bandH) / 2 + 3, {
            size: 7, style: 'bold', rgb: rgb(colours.ink),
        })
        headlineCards[i].forEach((cards, d) =>
            drawCards(cards, d, y, bandH, rgb(colours.ink), rgb(colours.edge)))
        y += h(bandH)
        bandRule()
    })

    // ---- everything else the day has on. One band, because what is on next
    // door used to have a second one in the app's own orange, which put it in
    // the same colour as catering.
    if (l.deliveriesH) {
        box(l.pad, y, pageWidth - l.pad * 2, h(l.deliveriesH), [241, 245, 249])
        at('ALSO ON', l.pad + 8, y + h(l.deliveriesH) / 2 + 3, {
            size: 7, style: 'bold', rgb: [71, 85, 105],
        })
        chipsPerDay.forEach((cards, i) =>
            drawCards(cards, i, y, l.deliveriesH, [30, 41, 59], [203, 213, 225]))
        y += h(l.deliveriesH)
        bandRule()
    }

    // ---- the people
    pdf.setDrawColor(216, 211, 202)
    pdf.setLineWidth(0.5)

    const rowEdges = []

    table.people.forEach((person, row) => {
        const top = y
        const rowH = h(l.shiftH + l.breakH)
        if (row % 2 === 0) box(l.pad, y, pageWidth - l.pad * 2, rowH, [252, 251, 249])
        table.head.forEach((head, i) => {
            if (head.holiday) box(l.columnX(i), y, l.dayCol, rowH, GOLD_WASH)
        })

        // Down the middle of the whole row, breaks included, rather than of
        // the shift half of it.
        const middle = y + rowH / 2 + 3

        at(person.name, l.pad + 8, middle, { size: 9, style: 'bold', max: l.nameCol - 16 })
        at(person.hours, l.hoursCentreX, middle, { align: 'center', size: 9, style: 'bold' })
        if (l.holidayCol && person.holiday) {
            at(person.holiday, l.holidayCentreX, middle, {
                align: 'center', size: 9, style: 'bold', rgb: [74, 127, 181],
            })
        }

        // Where each day's times end and its breaks begin. The middle of the
        // row, unless the day has two shifts (see below).
        const splits = []

        person.days.forEach((day, i) => {
            const x = l.columnX(i) + l.dayCol / 2

            // The lettering and its yellow box do not shrink with the squeeze,
            // only the space between them did: on a full week two shifts were
            // seven points apart in boxes ten points tall, and drawn on top of
            // each other (his, 10 October). So a day with two takes what it
            // needs from the breaks half, which only ever holds one short line,
            // and the step between them is never less than a box. Only if that
            // is still not enough do its times come down in size.
            const stack = day.shifts.length
            const needed = stack * MARK_H + (stack - 1) * STACK_GAP + 2
            const spare = Math.max(0, h(l.breakH) - BREAK_FLOOR)
            const borrow = stack > 1 ? Math.min(spare, Math.max(0, needed - h(l.shiftH))) : 0
            const split = h(l.shiftH) + borrow
            splits[i] = split

            // The two halves of a row each hold their own things in the
            // middle of themselves: the times in the top half, the breaks in
            // the bottom. The breaks used to sit just under the line dividing
            // them instead, hard against it, which left the row bottom heavy
            // with a gap under the breaks and none above them.
            const timesMiddle = y + split / 2 + 3
            const breaksMiddle = y + split + (rowH - split) / 2 + 2

            // Same as the picture: filled, one word, and no reason on it.
            //
            // The word lines up with the times on the row rather than with the
            // middle of the box behind it. A day that is blocked is still one
            // of seven you read across, and it sat a line lower than every
            // shift beside it.
            // Only when nobody is on. A shift on a day somebody does not
            // usually work is still a shift they are doing, and once it is on
            // the roster it is an ordinary day: same white, same times, nothing
            // to explain. What they usually do is a thing the manager weighed
            // up before putting them on, and it belongs on the screen where
            // that decision gets made rather than on the wall afterwards.
            if (day.away && day.shifts.length === 0) {
                box(l.columnX(i), top, l.dayCol, rowH, AWAY.fillRgb)
                // The middle of the whole cell, not of the top half of it.
                // This one is not divided into times and breaks, so it has no
                // top half to sit in.
                at(AWAY.label, x, top + rowH / 2 + 3, {
                    align: 'center', size: 7, style: 'bold', rgb: AWAY.inkRgb, max: l.dayCol - 6,
                })
            }

            // Somebody on twice in a day has two of each, so the pair is
            // centred as a block rather than the first one being centred and
            // the second hanging off the bottom of it.
            const room = split - 2
            const size = stack > 1 ? Math.min(8, (room - (stack - 1) * STACK_GAP) / (stack * MARK_H / 8)) : 8
            const step = (MARK_H * size) / 8 + STACK_GAP
            day.shifts.forEach((s, n) => {
                marked(s, x, timesMiddle - ((stack - 1) * step) / 2 + n * step, size)
            })
            const breakStack = day.breaks.length
            day.breaks.forEach((words, n) => {
                at(words, x, breaksMiddle - ((breakStack - 1) * h(9)) / 2 + n * h(9), {
                    align: 'center', size: 6, rgb: RED, max: l.dayCol - 6,
                })
            })
        })

        // A hairline between somebody's times and their breaks, and a heavier
        // one under the pair.
        //
        // Drawn a day at a time rather than straight across, so a blocked day
        // is not divided into two halves it does not have. Nobody is on, so
        // there is no break to separate from anything, and a line through it
        // only says there might have been.
        pdf.setDrawColor(...RULE_SOFT.rgb)
        pdf.setLineWidth(RULE_SOFT.width)
        person.days.forEach((day, i) => {
            if (day.away) return
            pdf.line(
                l.columnX(i), top + splits[i],
                l.columnX(i) + l.dayCol, top + splits[i],
            )
        })

        // Recorded rather than drawn. A row paints its own background and a
        // blocked day paints its own block, and both of those go down after
        // the line above them was drawn, so the line disappeared under them.
        // The top of the first row went the same way, under the band above it.
        if (row === 0) rowEdges.push(top)
        y += rowH
        rowEdges.push(y)
    })

    // Now, over everything, so nothing can paint them out.
    pdf.setDrawColor(...RULE_ROW.rgb)
    pdf.setLineWidth(RULE_ROW.width)
    for (const edge of rowEdges) pdf.line(l.pad, edge, pageWidth - l.pad, edge)
    pdf.setLineWidth(0.5)

    // ---- notes
    if (table.notes.some(Boolean)) {
        box(l.pad, y, pageWidth - l.pad * 2, h(l.notesH), [254, 242, 242])
        at('NOTES', l.pad + 8, y + h(l.notesH) / 2 + 3, { size: 7, style: 'bold', rgb: RED })
        noteLines.forEach((lines, i) => {
            const x = l.columnX(i) + l.dayCol / 2
            const top = y + h(l.notesH) / 2 + 3 - ((lines.length - 1) * h(9)) / 2
            lines.forEach((line, n) => {
                at(line, x, top + n * h(9), {
                    align: 'center', size: 7, style: 'bold', rgb: RED,
                })
            })
        })
    }
    y += h(l.notesH)

    // ---- totals
    box(l.pad, y, pageWidth - l.pad * 2, h(l.totalH), GREEN)
    at('HOURS ON THE DAY', l.pad + 8, y + h(l.totalH) / 2 + 3, {
        size: 8, style: 'bold', rgb: [255, 255, 255],
    })
    table.dayHours.forEach((hh, i) => {
        at(hh, l.columnX(i) + l.dayCol / 2, y + h(l.totalH) / 2 + 3, {
            align: 'center', size: 9, style: 'bold', rgb: [255, 255, 255],
        })
    })
    // The week's total in its own colour. It is the one number anybody is asked
    // about, and in the same green as the seven days beside it, it read as an
    // eighth day.
    box(l.hoursX, y, l.hoursCol, h(l.totalH), ACCENT)
    at(table.totalHours, l.hoursCentreX, y + h(l.totalH) / 2 + 3, {
        align: 'center', size: 9, style: 'bold', rgb: [255, 255, 255],
    })
    const gridBottom = y + h(l.totalH)
    y += h(l.totalH)

    // ---- the lines between the days, drawn last and in one pass
    //
    // From the day names down to the total, so every band between them is
    // divided the same way. Per row they only covered the people, which left
    // the store hours, the events and what each day came to floating in seven
    // unmarked spaces.
    const edges = []
    // The six inside the week, which are the only ones the bands interrupt.
    // The edges either side are the sides of a table rather than marks inside
    // it, and a table with no right hand side looks unfinished.
    const betweenDays = new Set()
    for (let i = 0; i <= 7; i++) {
        edges.push(l.columnX(i))
        if (i > 0 && i < 7) betweenDays.add(l.columnX(i))
    }
    if (l.holidayCol) edges.push(l.holidayX)
    edges.push(l.hoursX)
    pdf.setLineWidth(0.5)
    for (const x of edges) {
        // White over the two dark bands, since a cream rule on dark green is no
        // rule at all.
        pdf.setDrawColor(255, 255, 255)
        pdf.line(x, headTop, x, gridTop)
        pdf.line(x, gridBottom - h(l.totalH), x, gridBottom)
        pdf.setDrawColor(...RULE_DAY.rgb)
        pdf.setLineWidth(RULE_DAY.width)
        if (bandsBottom && betweenDays.has(x)) {
            pdf.line(x, gridTop, x, bandsTop)
            pdf.line(x, bandsBottom, x, gridBottom - h(l.totalH))
        } else {
            pdf.line(x, gridTop, x, gridBottom - h(l.totalH))
        }
        pdf.setLineWidth(0.5)
    }

    // ---- messages
    table.messages.forEach((m, i) => {
        at(m, l.pad, y + h(16) + i * h(14), { size: 8, rgb: [107, 114, 128] })
    })
    // Last and lighter, the same as the picture. It is on every roster, so it
    // is the one nobody needs to read twice.
    // The standing note gets a band of its own rather than the lightest line on
    // the page. It is what explains the yellow and why a closing shift has no
    // finishing time, and it is tinted to match the mark it is about.
    if (table.standing) {
        const noteY = y + h(8) + table.messages.length * h(14)
        const noteH = h(20)
        pdf.setFillColor(254, 248, 225)
        pdf.rect(l.pad, noteY, pageWidth - l.pad * 2, noteH, 'F')
        pdf.setDrawColor(...YELLOW_EDGE)
        pdf.setLineWidth(0.5)
        pdf.line(l.pad, noteY, pageWidth - l.pad, noteY)
        at(table.standing, l.pad + 8, noteY + noteH / 2 + 2.5, { size: 8, rgb: [107, 83, 16] })
    }

    if (save) pdf.save(shareName(restaurantName, weekStart, 'pdf'))
    return pdf
}
