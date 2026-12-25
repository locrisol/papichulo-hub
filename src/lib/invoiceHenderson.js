// Reading Henderson's invoices and credit notes.
//
// A second reader beside invoiceSysco, giving the same document shape, so no
// screen knows there are two. What is different is the paper.
//
// **Their pages are a printer's fixed pitch grid, not a table.** Every
// character sits on a multiple of one width, and the PDF hands the text back
// in runs that merge across columns: "TURTLE BEANS BLACK IN WAT 6 X 2.5KG" is
// one run, and "24 X 500ML 700078" is a pack size and a code. So each row is
// rebuilt as characters at their place on the grid, and the columns are read
// off that document's own heading row. The pitch is measured from the text,
// never written down here. A credit note's headings sit further right than an
// invoice's, which is the reason the columns are never fixed.
//
// **A number belongs to the column its last character is in or after.** The
// figures do not sit under their headings: a price ends well to the right of
// "WSP", and the heading's left edge is the only thing that holds on every
// document seen.
//
// **Two prices on one paper.** A CASES line is charged at the case price (WSP).
// A UNITS line is a tin out of a case, priced per tin: 16.25 for a tin of
// jalapenos, six to the case, so 97.50 a case against the 97.51 a whole case
// costs. The line carries `items` so the matching allows for each tin having
// its own half cent.
//
// **A credit prints the line's whole amount where a UNITS line has its price.**
// 2 cases and 2 tins at 52.50 is 14 tins at 3.75, so the price per tin is the
// value over the tins, and it has to come out in whole cents. A credit of one
// tin, or one that does print the price per tin, reads the same as an invoice.
//
// **A deposit is checked, not trusted.** The drinks that carry one start
// DRSP; containers times 0.15 (500 ml or less) or 0.25 must come to the DRS
// TOTAL printed, or the deposit is unread and the document does not go in. A
// credit may also mark the line with the rate, # for 0.15 and * for 0.25,
// which has to be the rate worked out. An invoice does not print it.
//
// Anything not seen on a real Henderson document yet (a discount, a line with
// both cases and units on an invoice) stops the import rather than being
// guessed at.

import { num, round2, round4 } from '@/lib/format'
import {
    rowsOf, money, paperDate, readPackSize, packItems, looksLikePackSize, mend, shareVat,
} from '@/lib/invoiceSysco'

const HEADING = /CASES\s+UNITS\s+DEPT\s+DESCRIPTION\s+SIZE\s+CODE\s+WSP\s+DISC\s+VALUE\s+VAT(?:\s+DRS)?/
const SALES_ORDER = /SALES ORDER\s+(INVOICE|CREDIT)/

const DEPARTMENTS = { A: 'ambient', F: 'frozen', C: 'chilled' }
const BANDS = { MAIN: 'ambient', FROZEN: 'frozen', CHILLED: 'chilled' }

const DEPOSIT_SMALL = 0.15
const DEPOSIT_LARGE = 0.25
const SMALL_CONTAINER = 0.5
// Their marks in the DRS column of a line, and the rate each stands for.
const DEPOSIT_MARKS = { '#': DEPOSIT_SMALL, '*': DEPOSIT_LARGE }

const tidy = text => mend(text).replace(/\s+/g, ' ').trim()
const noZeros = text => String(text).replace(/^0+(?=\d)/, '')

// ---------------------------------------------------------------------------
// The grid
// ---------------------------------------------------------------------------

// The width of one character: the most common width per character over the
// document. 4.5 on every document seen, and measured so a change of print size
// does not break it.
function pitchOf(items) {
    const counts = new Map()
    for (const item of items || []) {
        const n = [...String(item.str ?? '')].length
        if (n < 2 || !(item.width > 0)) continue
        const p = Math.round((item.width / n) * 100) / 100
        counts.set(p, (counts.get(p) || 0) + 1)
    }
    let best = null
    for (const [p, n] of counts) if (!best || n > best.n) best = { p, n }
    return best?.p || 4.5
}

function gridOf(items) {
    const xs = (items || []).map(i => i.x)
    return { x0: xs.length ? Math.min(...xs) : 0, pitch: pitchOf(items) }
}

// One row as text, each character at its place on the grid.
function textOf(row, grid) {
    const chars = []
    for (const item of row.items) {
        const start = Math.max(0, Math.round((item.x - grid.x0) / grid.pitch))
        ;[...String(item.str ?? '')].forEach((ch, k) => { chars[start + k] = ch })
    }
    return Array.from(chars, ch => ch ?? ' ').join('')
}

// Where each heading starts, from the heading row itself.
function columnsOf(text) {
    const m = HEADING.exec(text)
    if (!m) return null
    const found = {}
    let from = m.index
    for (const name of ['CASES', 'UNITS', 'DEPT', 'DESCRIPTION', 'SIZE', 'CODE', 'WSP', 'DISC', 'VALUE', 'VAT', 'DRS']) {
        const at = text.indexOf(name, from)
        if (at < 0 || at > m.index + m[0].length) continue
        found[name] = at
        from = at + name.length
    }
    return found
}

// Words in a stretch of the row, with the column each one ends in.
function wordsIn(text, from, to = text.length) {
    const out = []
    const re = /\S+/g
    const part = text.slice(from, to)
    let m
    while ((m = re.exec(part))) out.push({ text: m[0], start: from + m.index, end: from + m.index + m[0].length - 1 })
    return out
}

const rowsWithText = items => {
    const grid = gridOf(items)
    return rowsOf(items).map(row => ({ page: row.page, y: row.y, text: textOf(row, grid) }))
}

// Is this one of theirs? The line table's own heading, on a sales order.
export function recognisesHenderson(items) {
    const rows = rowsWithText(items)
    return rows.some(r => HEADING.test(r.text)) && rows.some(r => SALES_ORDER.test(r.text.toUpperCase()))
}

// ---------------------------------------------------------------------------
// A line
// ---------------------------------------------------------------------------

// One row of the table, or null if it carries no code. A row that does and
// cannot be read comes back as { blocked } with the reason in plain words.
function readLine(text, cols, storage, kind) {
    // The code is the first six digits on its own after the size starts. The
    // price can sit left of its own heading (a credit's does), so the figures
    // are what comes after the code rather than after WSP.
    const tail = text.slice(cols.SIZE)
    const code = /(?:^|\s)(\d{6})(?=\s|$)/.exec(tail)
    if (!code) return null
    const codeAt = cols.SIZE + code.index + code[0].length - 6
    // A long name runs on into the size column ("STIR IT UP PROMOTION EURO EACH"),
    // and what is there is a pack size only if it looks like one.
    const sizeSaid = tidy(text.slice(cols.SIZE, codeAt))
    // Names are cut at 25 characters on paper, so a space just before the size
    // column means the size column starts a new thing.
    const runsOn = sizeSaid && !looksLikePackSize(sizeSaid) && text[cols.SIZE - 1] !== ' '
    const size = runsOn ? '' : sizeSaid
    const description = tidy(text.slice(cols.DESCRIPTION, runsOn ? codeAt : cols.SIZE))
    const dept = tidy(text.slice(cols.DEPT, cols.DESCRIPTION)).toUpperCase()

    const front = wordsIn(text, 0, cols.DEPT)
    let cases = null
    let units = null
    for (const w of front) {
        const n = money(w.text)
        if (n == null) return { blocked: `A quantity on code ${code[1]} could not be read.` }
        if (w.end >= cols.UNITS) units = n
        else cases = n
    }

    const figures = { WSP: [], DISC: [], VALUE: [], VAT: [], DRS: [] }
    for (const w of wordsIn(text, codeAt + 6)) {
        const name = ['WSP', 'DISC', 'VALUE', 'VAT', 'DRS'].filter(c => cols[c] != null && cols[c] <= w.end).pop() || 'WSP'
        figures[name].push(w.text)
    }

    // One of their two marks, on a credit, is all the deposit column is allowed
    // to hold.
    const mark = figures.DRS.join(' ')
    const strange = mark !== '' && (kind !== 'credit' || !Object.hasOwn(DEPOSIT_MARKS, mark))
    const both = cases != null && units != null
    if (figures.DISC.length || strange || (both && kind !== 'credit')) {
        return { blocked: `Code ${code[1]} has ${figures.DISC.length ? 'a discount' : strange ? 'something in the deposit column' : 'both cases and units'} on it, which has not been seen on a Henderson invoice yet, so it is not read.` }
    }
    const wsp = money(figures.WSP.join(''))
    const value = money(figures.VALUE.join(''))
    const vatCode = figures.VAT.join('')
    if ((cases == null && units == null) || wsp == null || value == null || figures.VALUE.length > 1 || figures.WSP.length > 1) {
        return { blocked: `The quantity or the figures on code ${code[1]} could not be read.` }
    }

    const pack = size ? readPackSize(size) : null
    const items = units != null ? packItems(size) : null
    if (units != null && !(items > 0)) {
        return { blocked: `Code ${code[1]} is sold by the tin but its pack size is not one the Hub can read, so it is not read.` }
    }

    // What the quantity counts and what one of them costs: cases at the case
    // price, or tins at the price per tin.
    let qty = units != null ? units : cases
    let price = wsp
    if (units != null && kind === 'credit') {
        if (Math.abs(wsp) === Math.abs(value)) {
            if (both && Math.sign(cases) !== Math.sign(units)) {
                return { blocked: `The cases and units on code ${code[1]} do not go the same way, so it is not read.` }
            }
            qty = (cases ?? 0) * items + units
            const cents = Math.round(value * 100)
            if (cents * qty < 0) {
                return { blocked: `The quantity and the amount on code ${code[1]} do not go the same way, so it is not read.` }
            }
            if (!qty || cents % qty !== 0) {
                return { blocked: `The amount on code ${code[1]} does not divide into a price per tin, so it is not read.` }
            }
            price = cents / qty / 100
        } else if (both) {
            return { blocked: `Code ${code[1]} has both cases and units and a price that is not the line's amount, so it is not read.` }
        }
    }

    const line = {
        code: code[1],
        description,
        vat_code: vatCode || null,
        pack_size: size || null,
        pack,
        cases: cases ?? 0,
        units: units ?? 0,
        // A tin priced up to the case it came from, to four places so the
        // half cent on each tin is kept.
        price_per_case: units != null ? round4(price * items) : price,
        value,
        storage: DEPARTMENTS[dept] || storage || null,
    }
    if (units != null) line.items = items
    if (mark && depositRate(line) !== DEPOSIT_MARKS[mark]) {
        return { blocked: `Code ${code[1]} is marked ${mark} for a deposit, which does not match what is on the line, so it is not read.` }
    }
    return { line, qty, price }
}

// ---------------------------------------------------------------------------
// The deposit
// ---------------------------------------------------------------------------

// The charge on each container of a line: nothing unless it starts DRSP, and
// null where a drink's pack cannot be counted.
function depositRate(line) {
    if (!/^DRSP\b/i.test(line.description)) return 0
    if (!(line.pack?.count > 0) || line.units || !line.pack.unit) return null
    return line.pack.unit === 'Litre' && line.pack.size <= SMALL_CONTAINER + 1e-9 ? DEPOSIT_SMALL : DEPOSIT_LARGE
}

// Containers times that charge, with the sign of the document.
function depositOn(line, kind) {
    const rate = depositRate(line)
    if (!rate) return rate
    const count = line.pack.count
    return round2(Math.abs(num(line.cases)) * count * rate) * (kind === 'credit' ? -1 : 1)
}

// ---------------------------------------------------------------------------
// A document
// ---------------------------------------------------------------------------

const AMOUNT = '(-?\\d[\\d,]*\\.\\d\\d)'
const label = name => new RegExp(`^\\s*${name}\\s+${AMOUNT}\\s*$`)
const GOODS = label('GOODS')
const DRS_TOTAL = label('DRS TOTAL')
const VAT_TOTAL = label('VAT TOTAL')
const INVOICE_TOTAL = label('INVOICE TOTAL')
const VAT_ROW = new RegExp(`^\\s*([A-Z])\\s+(-?\\d+(?:\\.\\d+)?)%\\s+${AMOUNT}\\s+${AMOUNT}\\s+${AMOUNT}\\s*$`)

export function readHendersonInvoice(items) {
    const rows = rowsWithText(items)
    if (!rows.some(r => HEADING.test(r.text))) return null

    const first = text => {
        for (const r of rows) {
            const m = text.exec(r.text.toUpperCase())
            if (m) return m[1]
        }
        return null
    }
    const kind = first(SALES_ORDER) === 'CREDIT' ? 'credit' : 'invoice'
    const number = first(/INVOICE NO\.\s*(\d+)/)
    const accountNo = first(/ACCOUNT NO\.\s*(\d+)/)
    const date = paperDate(first(/TAX POINT DATE\s+(\d{1,2}\/\d{1,2}\/\d{4})/) || '')
    const yourRef = first(/YOUR REF\.\s*(\S+)/)
    const against = first(/CREDIT AGAINST INVOICE\s+(\d+)/)

    const problems = []
    const blocks = []
    const built = []

    // ---- the lines, band by band ------------------------------------------
    let cols = null
    let inTable = false
    let storage = null
    for (const row of rows) {
        if (HEADING.test(row.text)) { cols = columnsOf(row.text); inTable = !!cols; continue }
        if (/^\s*PAGE\s+\d+\s+SALES ORDER/i.test(row.text) || /^\s*GOODS\s/.test(row.text)) { inTable = false; continue }
        if (!inTable) continue
        // The note of the invoice a credit is against, whose number is six
        // digits and would otherwise be taken for a code.
        if (/CREDIT AGAINST INVOICE/i.test(row.text)) continue

        const band = /^\s*FOODSERVICE\s+(\w+)\s*$/i.exec(row.text)
        if (band) { storage = BANDS[band[1].toUpperCase()] || null; continue }

        const got = readLine(row.text, cols, storage, kind)
        if (!got) continue
        if (got.blocked) { blocks.push(got.blocked); continue }
        built.push(got)
    }

    const lines = built.map((b, i) => ({ ...b.line, line_no: i + 1 }))

    // ---- the foot ----------------------------------------------------------
    const amount = pattern => {
        for (const r of rows) {
            const m = pattern.exec(r.text)
            if (m) return money(m[1])
        }
        return null
    }
    const goodsTotal = amount(GOODS)
    const drsTotal = amount(DRS_TOTAL)
    const vat = amount(VAT_TOTAL)
    const payable = amount(INVOICE_TOTAL)
    const codes = rows.map(r => VAT_ROW.exec(r.text)).filter(Boolean).map(m => ({
        code: m[1], rate: Number(m[2]), taxable: money(m[3]), vat: money(m[4]),
    }))

    // ---- the deposit: lines against the DRS TOTAL ---------------------------
    const shares = lines.map(l => depositOn(l, kind))
    const counted = shares.some(s => s == null) ? null : round2(shares.reduce((t, s) => t + s, 0))
    const deposits = counted == null ? null
        : drsTotal == null ? (counted === 0 ? 0 : null)
            : Math.abs(drsTotal) === Math.abs(counted) ? counted : null
    lines.forEach((l, i) => { l.deposit = deposits == null ? 0 : shares[i] })

    shareVat(lines, codes)

    // ---- the checks ----------------------------------------------------------
    const valuesGot = round2(lines.reduce((t, l) => t + num(l.value), 0))
    const costGot = round2(lines.reduce((t, l) => t + num(l.value) + num(l.vat) + num(l.deposit), 0))
    // Every letter used, against what the VAT table says was taxable under it.
    const codesAgree = lines.every(l => codes.some(c => c.code === l.vat_code))
        && codes.every(c => round2(lines.filter(l => l.vat_code === c.code)
            .reduce((t, l) => t + num(l.value), 0)) === round2(c.taxable))
    const printedAdds = goodsTotal != null && payable != null
        && round2(goodsTotal + num(deposits ?? drsTotal) + num(vat)) === round2(payable)

    const bad = built
        .map((b, i) => ({ line_no: i + 1, code: b.line.code, qty: b.qty, price: b.price, value: b.line.value }))
        .filter(x => round2(x.qty * x.price) !== round2(x.value))

    const checks = {
        values: {
            expected: goodsTotal,
            got: valuesGot,
            ok: goodsTotal != null && deposits !== null && goodsTotal === valuesGot,
        },
        payable: {
            expected: payable,
            got: costGot,
            codes: codesAgree,
            ok: payable != null && round2(payable) === costGot && codesAgree && printedAdds,
        },
        lines: { ok: bad.length === 0, bad },
    }
    checks.ok = checks.values.ok && checks.payable.ok && checks.lines.ok

    if (!number) problems.push({ why: 'no_number' })
    if (!date) problems.push({ why: 'no_date' })
    if (!accountNo) problems.push({ why: 'no_account' })
    if (!lines.length) problems.push({ why: 'no_lines' })
    if (!checks.values.ok) problems.push({ why: 'values', ...checks.values })
    if (!checks.payable.ok) problems.push({ why: 'payable', ...checks.payable })
    if (!checks.lines.ok) problems.push({ why: 'lines', bad })

    return {
        format: 'henderson',
        kind,
        // Leading zeros are not part of the number; a code on a line keeps its own.
        number: number ? noZeros(number) : null,
        date,
        accountNo: accountNo || null,
        // On a credit, the invoice it is against, which is what pairs the two.
        orderReference: against ? noZeros(against) : null,
        // Their purchase order reference, kept to show.
        yourRef: yourRef || null,
        // Their purchase order, so a credit that does not name its invoice can
        // still be paired by it and the codes on it (see creditedInvoice).
        order: yourRef || null,
        goodsTotal: goodsTotal == null ? null : round2(goodsTotal + num(deposits)),
        deposits,
        vat,
        payable,
        pages: Math.max(...rows.map(r => r.page), 0),
        lines,
        checks,
        problems,
        blocks,
    }
}
