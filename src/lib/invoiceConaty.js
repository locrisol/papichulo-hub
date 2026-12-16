// Reading Conaty's invoices and credit notes.
//
// A third reader beside invoiceSysco and invoiceHenderson, giving the same
// document shape. Their paper is a browser's print of a web page, so it is a
// real table: columns are where their titles are.
//
// **Columns come from each document's own title row.** The table is as wide as
// its widest line, so Qty sits at 347, 380, 387, 413 or 417 depending on the
// day. A cell goes to the rightmost title whose left edge is at or before it.
// Left edges, not middles: the end of a long description would otherwise be
// read as a quantity.
//
// **Two renders of the same page.** Most files hand back whole cells ("T21351",
// "€14.50"). Two (T23971, T26155) came out of a different print path where
// every word is its own run, "€" and the figure are one, and "NETT :" has a
// space. Everything below works on pieces and joins them by how far apart they
// are, so both read the same way.
//
// **The deposit is its own line on paper.** Under each drink is a "DRS ... 15C
// PER UNIT" line at 15 cent a container. It is folded into the drink above as
// its deposit, the way Sysco's is kept, or every drink would be filed as
// packaging (23% VAT and no deposit) and every DRS code would be a new product.
// The fold is checked: same quantity as the drink, and the price is the cents
// times the containers in the case. Anything else leaves the deposit unread and
// the document does not go in.
//
// **A credit names only an order.** T1083 says WEB-271033, which four invoices
// share. The order goes in `order`, never `orderReference`; creditedInvoice (in
// invoiceImport) picks the invoice of that order carrying the credited codes.

import { num, round2 } from '@/lib/format'
import {
    rowsOf, cellsOf, findHeading, money, readPackSize, shareVat,
} from '@/lib/invoiceSysco'

const TITLES = [
    ['code', 'Item Code'], ['description', 'Description'], ['qty', 'Qty'],
    ['price', 'Price'], ['total', 'Total'], ['vat', 'VAT Code'],
]

// A little slack for a heading that starts a hair right of its figures.
const SLACK = 1.5
// Where the right hand block (Date, Number, NETT and the rest) starts.
const RIGHT_BLOCK = 400

const MONTHS = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7,
    august: 8, september: 9, october: 10, november: 11, december: 12,
}

// DRS charge per container in cents, as the line says it.
const DRS_RATE = /(\d+)\s*C\s*PER\s*UNIT/i

const tidy = text => String(text ?? '').replace(/\s+/g, ' ').trim()

// Pieces of one row as text: a gap is a space, no gap is none ("3" and "rd").
function joinItems(items) {
    let out = ''
    let end = null
    for (const item of items) {
        if (end != null && item.x - end > 0.6) out += ' '
        out += item.str
        end = item.x + item.width
    }
    return tidy(out)
}

const squash = text => String(text ?? '').replace(/\s+/g, '')

// "3rd December, 2026" to 2026-12-03.
export function conatyDate(text) {
    const m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s*,?\s*(\d{4})$/.exec(tidy(text))
    if (!m) return null
    const month = MONTHS[m[2].toLowerCase()]
    const day = Number(m[1])
    if (!month || day < 1 || day > 31) return null
    return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// The pack, written the Sysco way
// ---------------------------------------------------------------------------

// Whether this is a weight or a volume the pack reader knows ("KG", "ML"), as
// against "MM" on a cut of chips, which is a size and not a pack.
const isUnit = word => !!word && !!readPackSize(`1${word}`)?.unit

// "1KG X 3" is 3 X 1KG. "330ML X 24" is 24 X 330ML. "X 500G" is 1 X 500G. "10MM X
// 10KG" is 1 X 10KG. A tortilla wrap's "6''" is not a pack. Null where the
// description says nothing the reader can use.
export function packOf(description) {
    const said = tidy(description).toUpperCase()
        .replace(DRS_RATE, '')
        .replace(/\s+DRS$/, '')
        .trim()

    // An X not inside a word, though "500MLX 24" is a size run into it.
    const tail = /(?:(?<![A-Z])|(?<=\d[A-Z]{1,3}))X\s*(\d+(?:\.\d+)?)\s*([A-Z]{0,4})$/.exec(said)
    if (tail) {
        const left = /(\d+(?:\.\d+)?)\s*([A-Z]{0,4})\s*$/.exec(said.slice(0, tail.index))
        const [right, rightUnit] = [tail[1], tail[2]]
        let pack = null
        if (!left) {
            pack = isUnit(rightUnit) ? `1 X ${right}${rightUnit}` : (rightUnit ? null : right)
        } else if (isUnit(left[2]) && !rightUnit) {
            pack = `${right} X ${left[1]}${left[2]}`
        } else if (!left[2] && !rightUnit) {
            pack = `${left[1]} X ${right}`
        } else if (!left[2] && isUnit(rightUnit)) {
            pack = `${left[1]} X ${right}${rightUnit}`
        } else if (left[2] && !isUnit(left[2]) && isUnit(rightUnit)) {
            pack = `1 X ${right}${rightUnit}`
        } else if (left[2] && !isUnit(left[2]) && !rightUnit) {
            // "26OZ X 450": a size of the thing, then how many in the case.
            pack = right
        }
        return pack && readPackSize(pack) ? pack : null
    }

    const single = /(?:^|\s)(\d+(?:\.\d+)?)\s*([A-Z]{1,4})$/.exec(said)
    if (single && isUnit(single[2])) return `1 X ${single[1]}${single[2]}`
    return null
}

// ---------------------------------------------------------------------------
// Rows and columns
// ---------------------------------------------------------------------------

// The title row of a table, with where each title starts, or null.
function titlesOf(row) {
    const cells = cellsOf(row)
    const found = {}
    for (const [key, name] of TITLES) {
        const at = findHeading(cells, name)
        if (!at) return null
        found[key] = at.left
    }
    return found
}

// The title a figure sits under: the rightmost whose left is at or before it.
function columnOf(cols, x) {
    let best = null
    for (const [key] of TITLES) {
        if (cols[key] <= x + SLACK && (best == null || cols[key] >= cols[best])) best = key
    }
    return best
}

function splitRow(row, cols) {
    const out = {}
    for (const [key] of TITLES) out[key] = []
    for (const item of row.items) {
        const key = columnOf(cols, item.x)
        if (key) out[key].push(item)
    }
    return out
}

export function recognisesConaty(items) {
    const rows = rowsOf(items)
    // Their name, their table titles and their foot ("TOTAL EURO").
    return rows.some(r => titlesOf(r))
        && (items || []).some(i => /conaty/i.test(i.str))
        && rows.some(r => /^TOTAL\s*EURO/i.test(joinItems(r.items.filter(i => i.x >= RIGHT_BLOCK))))
}

// ---------------------------------------------------------------------------
// A line
// ---------------------------------------------------------------------------

function readLine(row, cols) {
    const parts = splitRow(row, cols)
    const code = squash(joinItems(parts.code))
    if (!/^\d{8}$/.test(code)) {
        // A figure in the money columns with no code is a line that was not
        // understood, not a note.
        const figures = [...parts.qty, ...parts.price, ...parts.total]
        return figures.length ? { blocked: 'A line on it has no item code the Hub can read, so it is not read.' } : null
    }
    const description = joinItems(parts.description)
    const qty = money(squash(joinItems(parts.qty)))
    const price = money(squash(joinItems(parts.price)))
    const total = money(squash(joinItems(parts.total)))
    if (qty == null || price == null || total == null) {
        return { blocked: `The quantity or the figures on code ${code} could not be read.` }
    }
    return { code, description, qty, price, total, vat_code: squash(joinItems(parts.vat)) || null }
}

// ---------------------------------------------------------------------------
// A document
// ---------------------------------------------------------------------------

export function readConatyInvoice(items) {
    const rows = rowsOf(items)
    const titleAt = rows.findIndex(r => titlesOf(r))
    if (titleAt < 0) return null

    // ---- the header, above the table -----------------------------------------
    const head = rows.slice(0, titleAt)
    const labelled = pattern => {
        for (const row of head) {
            const m = pattern.exec(joinItems(row.items.filter(i => i.x >= 440)))
            if (m) return m[1]
        }
        return null
    }
    const number = squash(labelled(/^Number\s+(.+)$/i) || '') || null
    const accountNo = squash(labelled(/^Acc\s*\.?\s*No\s*\.?\s+(.+)$/i) || '') || null
    const order = squash(labelled(/^O\s*\.?\s*N\s*\.?\s+(.+)$/i) || '') || null
    const date = conatyDate(labelled(/^Date\s+(.+)$/i) || '')
    // Any heading with "Credit Note" in it is a credit; one with neither word
    // is not guessed at.
    const heading = head.map(r => joinItems(r.items)).find(t => /credit note|^invoice\b/i.test(t) && t.length < 40) || ''
    const kind = /credit note/i.test(heading) ? 'credit' : /^invoice\b/i.test(heading) ? 'invoice' : null

    // ---- the lines -----------------------------------------------------------
    const blocks = []
    if (!kind) blocks.push('The document does not say whether it is an invoice or a credit note, so it is not read.')
    const raw = []
    const table = []
    let cols = null
    let inLines = false
    let footer = false

    for (const row of rows.slice(titleAt)) {
        const titles = titlesOf(row)
        if (titles) { cols = titles; inLines = true; footer = false; continue }
        const left = joinItems(row.items.filter(i => i.x < RIGHT_BLOCK))
        if (inLines && /^Code\s*VAT\s*%/i.test(left)) { inLines = false; footer = true }
        if (inLines) {
            const got = readLine(row, cols)
            if (!got) continue
            if (got.blocked) { blocks.push(got.blocked); continue }
            raw.push(got)
            continue
        }
        if (!footer) continue
        // A row of the VAT table: code, rate, goods, VAT.
        const cells = row.items.filter(i => i.x < RIGHT_BLOCK)
        const m = /^(\d{1,2})\s+(\d+(?:\.\d+)?)%\s*(.*)$/.exec(joinItems(cells))
        if (m) {
            const [taxable, vat] = m[3].split(/\s+/).map(s => money(s)).filter(n => n != null)
            if (taxable != null && vat != null) table.push({ code: m[1], rate: Number(m[2]), taxable, vat })
        }
    }

    // ---- the foot ------------------------------------------------------------
    const footRows = rows.slice(titleAt).filter(r => !titlesOf(r))
    const amount = pattern => {
        for (const row of footRows) {
            const m = pattern.exec(squash(joinItems(row.items.filter(i => i.x >= RIGHT_BLOCK))))
            if (m) return money(m[1])
        }
        return null
    }
    const nett = amount(/^NETT:?(.+)$/i)
    const vat = amount(/^VAT:(.+)$/i)
    const payable = amount(/^TOTALEURO:?(.+)$/i)

    // ---- fold each DRS line into the drink above -----------------------------
    let depositsOk = true
    const kept = []
    for (const r of raw) {
        const codeSays = /^038/.test(r.code)
        const wordsSay = /^DRS\b/i.test(r.description)
        if (codeSays !== wordsSay) {
            blocks.push('A deposit line on this invoice is not laid out as usual, so it is not read.')
            depositsOk = false
            continue
        }
        const isDrs = codeSays && wordsSay
        if (!isDrs) {
            kept.push({ ...r, deposit: 0, folded: false })
            continue
        }
        const drink = kept[kept.length - 1]
        const cents = DRS_RATE.exec(r.description)
        const count = drink ? readPackSize(packOf(drink.description))?.count : null
        const priced = cents && count > 0
            && Math.abs(r.price - round2(Number(cents[1]) / 100 * count)) < 0.005
        if (!drink || drink.folded || drink.qty !== r.qty || !priced) { depositsOk = false; continue }
        drink.deposit = r.total
        drink.folded = true
    }
    const deposits = depositsOk ? round2(kept.reduce((t, l) => t + l.deposit, 0)) : null

    const lines = kept.map((k, i) => {
        const pack = packOf(k.description)
        return {
            line_no: i + 1,
            code: k.code,
            description: k.description,
            vat_code: k.vat_code,
            pack_size: pack,
            pack: pack ? readPackSize(pack) : null,
            cases: k.qty,
            units: 0,
            price_per_case: k.price,
            value: k.total,
            deposit: deposits == null ? 0 : k.deposit,
            storage: null,
        }
    })

    // A credit can print the table's header and no rows. Taxed lines then have
    // to be code 1 at 23% to the cent, or the VAT cannot be placed.
    if (!table.length && vat != null && vat !== 0) {
        const taxed = raw.filter(r => r.vat_code === '1')
        const taxable = round2(taxed.reduce((t, r) => t + r.total, 0))
        const only = raw.every(r => ['1', '3', '4'].includes(r.vat_code))
        if (only && taxed.length && round2(taxable * 0.23) === round2(vat)) {
            table.push({ code: '1', rate: 23, taxable, vat })
            for (const code of ['3', '4']) {
                const mine = raw.filter(r => r.vat_code === code)
                if (mine.length) table.push({ code, rate: 0, taxable: round2(mine.reduce((t, r) => t + r.total, 0)), vat: 0 })
            }
        } else {
            blocks.push('This credit note has VAT on it but no VAT table, so the Hub cannot tell which lines it is on.')
        }
    }

    // The VAT table is in whole codes and the DRS lines are in it (code 3), so
    // each code's goods are counted over every printed line.
    shareVat(lines, table)

    // ---- the checks ----------------------------------------------------------
    const everyPrinted = round2(raw.reduce((t, r) => t + r.total, 0))
    const valuesGot = round2(lines.reduce((t, l) => t + num(l.value), 0))
    const costGot = round2(lines.reduce((t, l) => t + num(l.value) + num(l.vat) + num(l.deposit), 0))

    // A credit prints no VAT table when nothing on it is taxed: then the VAT
    // printed must be nothing, and every code must be one that is not taxed.
    const codesAgree = table.length
        ? raw.every(r => table.some(c => c.code === r.vat_code))
            && table.every(c => round2(raw.filter(r => r.vat_code === c.code)
                .reduce((t, r) => t + r.total, 0)) === round2(c.taxable))
        : vat === 0 && raw.every(r => ['3', '4'].includes(r.vat_code))
    const printedAdds = nett != null && vat != null && payable != null
        && round2(nett + vat) === round2(payable)

    const bad = raw
        .map((r, i) => ({ line_no: i + 1, code: r.code, qty: r.qty, price: r.price, value: r.total }))
        .filter(x => round2(x.qty * x.price) !== round2(x.value))

    const checks = {
        values: {
            expected: nett == null || deposits == null ? nett : round2(nett - deposits),
            got: valuesGot,
            ok: nett != null && deposits !== null && everyPrinted === nett && round2(nett - deposits) === valuesGot,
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

    // A credit that pays out, or an invoice that pays back, is read wrong.
    if (kind && payable != null && (kind === 'credit' ? payable > 0 : payable < 0)) {
        blocks.push(`The amount payable is ${payable < 0 ? 'negative' : 'positive'} on ${kind === 'credit' ? 'a credit note' : 'an invoice'}, so it is not read.`)
    }

    const problems = []
    if (!number) problems.push({ why: 'no_number' })
    if (!date) problems.push({ why: 'no_date' })
    if (!accountNo) problems.push({ why: 'no_account' })
    if (!lines.length) problems.push({ why: 'no_lines' })
    if (!checks.values.ok) problems.push({ why: 'values', ...checks.values })
    if (!checks.payable.ok) problems.push({ why: 'payable', ...checks.payable })
    if (!checks.lines.ok) problems.push({ why: 'lines', bad })

    return {
        format: 'conaty',
        kind,
        number,
        date,
        accountNo,
        // Their order, not an invoice: a credit names only this, and
        // creditedInvoice finds the invoice from it and the codes.
        orderReference: null,
        order,
        goodsTotal: nett,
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
