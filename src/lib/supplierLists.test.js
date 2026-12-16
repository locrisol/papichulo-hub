import { describe, it, expect } from 'vitest'
import {
    readHendersonList, readConatyList, listReaderFor, listReaderForText, compareDocuments,
    stillMissing, CONATY_NEEDS_ACCOUNT, LIST_READERS, readPortalList,
} from '@/lib/supplierDocuments'

// The three website lists as pasted on 13 December 2026: Henderson's invoice
// page, its credit page and Conaty's account list. Numbers, dates and values
// are the real ones; the account numbers and PO numbers are swapped for
// stand ins.
const HENDERSON_ACCOUNT = '9900002'
const CONATY_ACCOUNT = 'M9900'

// Number, date, total. Newest first, as the page shows them, so the number
// that went from 898573 to 2087 is in the right place.
const HENDERSON_INVOICES = [
    ['226557', '09/12/2026', '372.19'],
    ['216603', '04/12/2026', '115.22'],
    ['207508', '01/12/2026', '523.05'],
    ['194226', '25/11/2026', '203.60'],
    ['191379', '24/11/2026', '383.71'],
    ['184327', '20/11/2026', '162.78'],
    ['175139', '17/11/2026', '265.51'],
    ['153603', '08/11/2026', '731.91'],
    ['143356', '03/11/2026', '502.19'],
    ['140652', '02/11/2026', '245.23'],
    ['131650', '28/10/2026', '161.96'],
    ['124101', '25/10/2026', '325.64'],
    ['111240', '19/10/2026', '234.29'],
    ['103950', '15/10/2026', '169.09'],
    ['95819', '12/10/2026', '118.03'],
    ['88382', '08/10/2026', '280.91'],
    ['72286', '01/10/2026', '245.18'],
    ['60882', '27/09/2026', '166.05'],
    ['48617', '21/09/2026', '63.44'],
    ['45870', '20/09/2026', '294.96'],
    ['41429', '17/09/2026', '140.51'],
    ['30569', '13/09/2026', '228.65'],
    ['26250', '10/09/2026', '207.64'],
    ['18000', '07/09/2026', '195.66'],
    ['13620', '04/09/2026', '174.23'],
    ['2087', '31/08/2026', '142.56'],
    ['898573', '28/08/2026', '67.44'],
    ['888274', '24/08/2026', '143.06'],
    ['879878', '19/08/2026', '155.87'],
    ['873365', '16/08/2026', '151.17'],
    ['864983', '11/08/2026', '117.82'],
    ['862842', '10/08/2026', '147.51'],
    ['860724', '09/08/2026', '197.23'],
    ['852482', '04/08/2026', '250.03'],
    ['843983', '30/07/2026', '99.16'],
    ['837463', '27/07/2026', '349.16'],
    ['825023', '20/07/2026', '185.95'],
    ['821588', '17/07/2026', '196.00'],
    ['814584', '14/07/2026', '265.13'],
    ['810913', '10/07/2026', '258.38'],
    ['801637', '06/07/2026', '123.75'],
    ['795105', '02/07/2026', '197.37'],
    ['788434', '29/06/2026', '270.16'],
    ['782082', '25/06/2026', '195.58'],
    ['777181', '23/06/2026', '74.64'],
    ['771957', '21/06/2026', '136.99'],
    ['767816', '18/06/2026', '264.86'],
    ['759974', '15/06/2026', '128.78'],
    ['752841', '11/06/2026', '196.88'],
    ['744976', '08/06/2026', '166.15'],
]

const HENDERSON_CREDITS = [
    ['207302', '01/12/2026', '119.58'],
    ['33013', '14/09/2026', '72.92'],
    ['606489', '02/04/2026', '94.96'],
    ['573854', '17/03/2026', '1.67'],
    ['517310', '17/02/2026', '21.90'],
    ['215338', '12/09/2025', '44.61'],
]

const INVOICE_PAGE = [
    'Invoice Number\tDate\tAccount\tPO Number\tTotal\tActions',
    ...HENDERSON_INVOICES.map(([n, d, v], i) => `${n}\t${d}\t${HENDERSON_ACCOUNT}\t00${3000000 + i}\t€${v}\tView`),
].join('\n')

const CREDIT_PAGE = [
    'Credit Number\tDate\tAccount\tTotal\tActions',
    ...HENDERSON_CREDITS.map(([n, d, v]) => `${n}\t${d}\t${HENDERSON_ACCOUNT}\t€${v}\tView`),
].join('\n')

// Date, time, type, docket, order, value.
const CONATY_RECORDS = [
    ['12/12/26', '07:39:34', 'Invoice', 'T28421', 'WEB-271817', '10.70'],
    ['11/12/26', '23:47:02', 'Invoice', 'T28356', 'WEB-272242', '202.61'],
    ['11/12/26', '00:17:50', 'Invoice', 'T27789', 'WEB-271817', '38.48'],
    ['10/12/26', '12:37:52', 'Invoice', 'T27260', 'WEB-271033', '45.80'],
    ['10/12/26', '12:37:36', 'Invoice', 'T27259', 'WEB-271033', '22.46'],
    ['10/12/26', '08:50:12', 'Credit Note', 'T1083', 'WEB-271033', '-28.36'],
    ['09/12/26', '22:34:34', 'Invoice', 'T27031', 'WEB-271033', '17.00'],
    ['09/12/26', '22:33:45', 'Invoice', 'T27027', 'WEB-271368', '122.51'],
    ['09/12/26', '22:33:40', 'Invoice', 'T27026', 'WEB-271366', '85.27'],
    ['09/12/26', '14:09:24', 'Invoice', 'T26741', 'WEB-270203', '22.95'],
    ['09/12/26', '00:57:58', 'Invoice', 'T26661', 'WEB-271033', '369.34'],
    ['08/12/26', '11:37:36', 'Invoice', 'T26155', 'WEB-270203', '70.40'],
    ['07/12/26', '23:09:01', 'Invoice', 'T26040', 'WEB-270622', '170.24'],
    ['07/12/26', '04:32:34', 'Invoice', 'T25606', 'WEB-270203', '37.52'],
    ['07/12/26', '00:26:50', 'Invoice', 'T25605', 'WEB-270203', '382.62'],
    ['05/12/26', '09:13:40', 'Invoice', 'T25194', 'WEB-269785', '45.80'],
    ['04/12/26', '22:47:45', 'Invoice', 'T25074', 'WEB-269774', '99.56'],
    ['03/12/26', '00:33:48', 'Invoice', 'T23973', 'WEB-268873', '61.00'],
    ['03/12/26', '00:19:33', 'Invoice', 'T23971', 'WEB-268874', '221.27'],
    ['01/12/26', '09:12:42', 'Invoice', 'N685731', '', '0.00'],
    ['30/11/26', '23:36:22', 'Invoice', 'T22854', 'WEB-268046', '433.45'],
    ['29/11/26', '23:56:49', 'Invoice', 'T22338', 'WEB-267685', '114.35'],
    ['28/11/26', '12:54:25', 'Invoice', 'T22009', 'WEB-266932', '20.70'],
    ['27/11/26', '00:17:37', 'Invoice', 'T21351', 'WEB-266932', '305.19'],
    ['27/11/26', '00:17:22', 'Invoice', 'T21349', 'WEB-266933', '37.86'],
    ['12/11/26', '08:15:08', 'Credit Note', 'D128259', 'SAMPLES', '0.00'],
    ['05/11/26', '20:21:08', 'Invoice', 'D1547861', 'SAMPLES', '0.00'],
]

const CONATY_PAGE = [
    'Date issued\tTransaction Type\tDocket Number\tOrder Number\tOrder Value\tDownload',
    ...CONATY_RECORDS.flatMap(([d, t, type, docket, order, v]) => [d, t, `${type}\t${docket}\t${order}\t€${v}\tDownload`]),
    'Showing 1 to 27 of 27 (1 Pages)',
].join('\n')

// What was typed in on live for Henderson, by day, as at 13 December: date and
// total, no number.
const HENDERSON_TYPED = [
    ['2026-06-03', '140.60'],
    ['2026-06-08', '166.15'],
    ['2026-06-11', '178.88'],
    ['2026-06-12', '219.91'],
    ['2026-06-15', '128.78'],
    ['2026-06-18', '246.86'],
    ['2026-06-21', '136.99'],
    ['2026-06-23', '74.64'],
    ['2026-06-25', '195.58'],
    ['2026-06-29', '253.36'],
    ['2026-07-02', '197.37'],
    ['2026-07-06', '123.75'],
    ['2026-07-10', '258.38'],
    ['2026-07-14', '265.13'],
    ['2026-07-17', '196.00'],
    ['2026-07-20', '185.95'],
    ['2026-07-27', '349.16'],
    ['2026-07-31', '99.16'],
    ['2026-08-05', '250.03'],
    ['2026-08-10', '197.23'],
    ['2026-08-11', '147.51'],
    ['2026-08-12', '117.82'],
    ['2026-08-17', '151.17'],
    ['2026-08-20', '155.87'],
    ['2026-08-24', '143.06'],
    ['2026-08-28', '67.44'],
    ['2026-08-31', '142.56'],
    ['2026-09-04', '174.23'],
    ['2026-09-07', '195.66'],
    ['2026-09-10', '207.64'],
    ['2026-09-13', '228.65'],
    ['2026-09-17', '140.51'],
    ['2026-09-20', '294.96'],
    ['2026-09-21', '63.44'],
    ['2026-09-27', '166.05'],
    ['2026-10-01', '245.18'],
    ['2026-10-08', '280.91'],
    ['2026-10-12', '118.03'],
    ['2026-10-19', '234.29'],
    ['2026-10-25', '325.64'],
    ['2026-10-28', '161.96'],
    ['2026-11-02', '245.23'],
    ['2026-11-03', '502.19'],
    ['2026-11-08', '731.91'],
    ['2026-11-17', '265.51'],
    ['2026-11-20', '162.78'],
    ['2026-11-24', '383.71'],
    ['2026-11-25', '203.60'],
    ['2026-12-01', '523.05'],
    ['2026-12-04', '115.22'],
].map(([date, total], i) => ({
    id: `h${i}`, invoice_number: null, invoice_date: date, total_amount: Number(total),
}))

const byId = rows => Object.fromEntries(rows.map(r => [r.document_id, r]))

describe('Henderson invoices', () => {
    const read = readHendersonList(INVOICE_PAGE)

    it('reads all 50, nothing left over', () => {
        expect(read.rows).toHaveLength(50)
        expect(read.problems).toEqual([])
        expect(read.rows.every(r => r.document_type === 'invoice')).toBe(true)
    })

    it('reads 226557 as 9 December at 372.19', () => {
        expect(byId(read.rows)['226557']).toMatchObject({
            document_date: '2026-12-09', value: 372.19, account_no: HENDERSON_ACCOUNT,
        })
    })

    // The number counter went from 898573 to 2087, so the order they are in
    // is the only order there is.
    it('keeps the numbers as they are, in the order given', () => {
        const ids = read.rows.map(r => r.document_id)
        expect(ids.indexOf('2087')).toBeLessThan(ids.indexOf('898573'))
    })

    it('does not keep the PO number as a reference', () => {
        expect(read.rows.every(r => r.order_reference === null)).toBe(true)
    })

    it('strips leading zeros from a number', () => {
        const one = readHendersonList(`000226557\t09/12/2026\t${HENDERSON_ACCOUNT}\t003575624\t€372.19\tView`)
        expect(one.rows[0].document_id).toBe('226557')
    })

    it('reads without the heading by the number of fields', () => {
        const rows = readHendersonList(INVOICE_PAGE.split('\n').slice(1).join('\n')).rows
        expect(rows).toHaveLength(50)
    })

    it('says a line it cannot read, and a number in the paste twice', () => {
        const text = `${INVOICE_PAGE}\nsomething else\n${INVOICE_PAGE.split('\n')[1]}`
        const { rows, problems } = readHendersonList(text)
        expect(rows).toHaveLength(50)
        expect(problems.map(p => p.why).sort()).toEqual(['twice', 'unreadable'])
    })
})

describe('Henderson credits', () => {
    const read = readHendersonList(CREDIT_PAGE)

    it('reads 6, made negative though the page prints no minus', () => {
        expect(read.rows).toHaveLength(6)
        expect(read.problems).toEqual([])
        expect(read.rows.every(r => r.document_type === 'credit' && r.value < 0)).toBe(true)
    })

    it('runs from 207302 at -119.58 to 215338 at -44.61', () => {
        expect(read.rows[0]).toMatchObject({ document_id: '207302', value: -119.58, document_date: '2026-12-01' })
        expect(read.rows[5]).toMatchObject({ document_id: '215338', value: -44.61, document_date: '2025-09-12' })
    })

    it('carries no reference, because the page names no invoice', () => {
        expect(read.rows.every(r => r.order_reference === null)).toBe(true)
    })
})

describe('Henderson, both pages pasted together', () => {
    it('reads 56, each under its own heading', () => {
        const { rows, problems } = readHendersonList(`${INVOICE_PAGE}\n${CREDIT_PAGE}`)
        expect(rows).toHaveLength(56)
        expect(problems).toEqual([])
        expect(rows.filter(r => r.document_type === 'credit')).toHaveLength(6)
    })

    it('reads the credits first just as well', () => {
        expect(readHendersonList(`${CREDIT_PAGE}\n${INVOICE_PAGE}`).rows).toHaveLength(56)
    })
})

describe('Conaty', () => {
    const read = readConatyList(CONATY_PAGE, { accountNo: CONATY_ACCOUNT })

    it('reads 24 rows, with the heading and the footer skipped', () => {
        expect(read.rows).toHaveLength(24)
        expect(read.problems).toEqual([])
    })

    it('reads the credit T1083 at -28.36', () => {
        expect(byId(read.rows).T1083).toMatchObject({
            document_type: 'credit', value: -28.36, document_date: '2026-12-10',
        })
    })

    it('reads the date from the line before, as dd/mm/yy', () => {
        expect(byId(read.rows).T28421).toMatchObject({ document_date: '2026-12-12', value: 10.7 })
        expect(byId(read.rows).T21349.document_date).toBe('2026-11-27')
    })

    it('leaves out the three 0.00 rows and names them', () => {
        expect(read.skipped.map(s => s.documentId)).toEqual(['N685731', 'D128259', 'D1547861'])
        expect(read.rows.map(r => r.document_id)).not.toContain('N685731')
    })

    // Four invoices share WEB-271033, and a credit that names only the order
    // finds its invoice through the list rows that carry it.
    it('keeps the web order on an invoice, and nothing on a credit', () => {
        const rows = byId(read.rows)
        expect(rows.T26661).toMatchObject({ document_type: 'invoice', order_reference: 'WEB-271033' })
        expect(rows.T28421.order_reference).toBe('WEB-271817')
        expect(rows.T1083.order_reference).toBeNull()
    })

    it('keeps no order for a sample or an empty one', () => {
        const odd = readConatyList('05/11/26\n20:21:08\nInvoice\tT1\tSAMPLES\t€5.00\tDownload\n05/11/26\n20:21:09\nInvoice\tT2\t\t€6.00\tDownload', { accountNo: CONATY_ACCOUNT })
        expect(odd.rows.map(r => r.order_reference)).toEqual([null, null])
    })

    it('takes the account from the one linked at this restaurant', () => {
        expect(read.rows.every(r => r.account_no === CONATY_ACCOUNT)).toBe(true)
    })

    it('says to import an invoice first when no account is linked', () => {
        const none = readConatyList(CONATY_PAGE, {})
        expect(none.rows).toEqual([])
        expect(none.notice).toBe(CONATY_NEEDS_ACCOUNT)
    })

    it('reads a record that came on one line, and an invoice with no order', () => {
        const one = readConatyList('12/12/26\t07:39:34\tInvoice\tT28421\t\t€10.70\tDownload', { accountNo: CONATY_ACCOUNT })
        expect(one.rows).toHaveLength(1)
        expect(one.rows[0].document_id).toBe('T28421')
    })

    it('says a record with no date line rather than dropping it', () => {
        const lost = readConatyList('Invoice\tT28421\tWEB-271817\t€10.70\tDownload', { accountNo: CONATY_ACCOUNT })
        expect(lost.rows).toEqual([])
        expect(lost.problems).toHaveLength(1)
    })
})

describe('whose list a paste is', () => {
    it('knows each from its own headings or rows', () => {
        expect(listReaderForText(INVOICE_PAGE)?.format).toBe('henderson')
        expect(listReaderForText(CREDIT_PAGE)?.format).toBe('henderson')
        expect(listReaderForText(CONATY_PAGE)?.format).toBe('conaty')
        expect(listReaderForText('2017891\t45448455\t\t2026-08-23\tInvoice\t€163.03\tView')?.format).toBe('sysco')
    })

    it('has no answer for something else', () => {
        expect(listReaderForText('hello')).toBeNull()
        expect(listReaderForText('')).toBeNull()
    })

    it('is picked by supplier name, and each has an example that reads', () => {
        expect(listReaderFor({ name: 'Henderson Foodservice' })?.format).toBe('henderson')
        expect(listReaderFor({ name: 'Conaty Foods' })?.format).toBe('conaty')
        expect(listReaderFor({ name: 'Sysco Ireland' })?.read).toBe(readPortalList)
        for (const r of LIST_READERS) {
            expect(r.read(r.example, { accountNo: CONATY_ACCOUNT }).rows).toHaveLength(1)
            expect(r.recognises(r.example)).toBe(true)
        }
    })

    it('says what each list puts in the reference, and only Sysco names the credited invoice', () => {
        expect(LIST_READERS.map(r => [r.format, r.sendsReference, r.creditNames])).toEqual([
            ['sysco', ['invoice', 'credit'], true], ['henderson', [], false], ['conaty', ['invoice'], false],
        ])
    })

    it('recognises a paste with leading spaces and spaces for tabs', () => {
        const spaced = text => text.split('\n').map(l => '   ' + l.replace(/\t/g, '   ')).join('\n')
        expect(listReaderForText(spaced(INVOICE_PAGE))?.format).toBe('henderson')
        expect(listReaderForText(spaced(CREDIT_PAGE))?.format).toBe('henderson')
        expect(listReaderForText(spaced(CONATY_PAGE))?.format).toBe('conaty')
        expect(listReaderForText(spaced('2017891\t45448455\t\t2026-08-23\tInvoice\t€163.03\tView'))?.format).toBe('sysco')
    })

    it('reads the space separated paste too', () => {
        const spaced = text => text.split('\n').map(l => '  ' + l.replace(/\t/g, '   ')).join('\n')
        expect(readHendersonList(spaced(INVOICE_PAGE)).rows).toHaveLength(50)
        expect(readConatyList(spaced(CONATY_PAGE), { accountNo: CONATY_ACCOUNT }).rows).toHaveLength(24)
    })
})

describe('Henderson against what was typed in on live', () => {
    const rows = readHendersonList(`${INVOICE_PAGE}\n${CREDIT_PAGE}`).rows
    const status = compareDocuments(rows, HENDERSON_TYPED, { dayOff: true }).status

    it('shows 103950 as missing, and the invoice not typed yet', () => {
        expect(status.get('103950').status).toBe('missing')
        expect(status.get('226557').status).toBe('missing')
    })

    it('finds every other invoice typed in, the day late ones to the cent', () => {
        const typed = rows.filter(r => r.document_type === 'invoice'
            && !['103950', '226557'].includes(r.document_id))
        expect(typed.map(r => status.get(r.document_id).status)).toEqual(typed.map(() => 'by_hand'))
        for (const id of ['843983', '852482', '860724', '862842', '864983', '873365', '879878']) {
            expect(status.get(id).differs).toBeUndefined()
        }
    })

    it('does not pair 862842 with the day before\'s total', () => {
        expect(status.get('862842').invoice.total_amount).toBe(147.51)
        expect(status.get('860724').invoice.total_amount).toBe(197.23)
    })

    it('leaves the credits as not in the Hub until they are imported', () => {
        expect(status.get('207302').status).toBe('missing')
    })

    it('lists 103950 among the missing, with the credits and 226557', () => {
        const missing = compareDocuments(rows, HENDERSON_TYPED, { dayOff: true }).missing.map(r => r.document_id)
        expect(missing).toContain('103950')
        expect(missing).toHaveLength(8)
    })

    it('is told apart from Sysco, where a day off is a different document', () => {
        const off = compareDocuments(rows, HENDERSON_TYPED).status
        expect(off.get('862842').status).not.toBe('missing')
        expect(off.get('862842').invoice.total_amount).not.toBe(147.51)
    })
})

describe('a total typed a day late', () => {
    const portal = [
        { document_id: 'A', document_date: '2026-08-09', document_type: 'invoice', value: 197.23, order_reference: null },
        { document_id: 'B', document_date: '2026-08-10', document_type: 'invoice', value: 147.51, order_reference: null },
    ]
    const typed = [
        { id: 't1', invoice_number: null, invoice_date: '2026-08-10', total_amount: 197.23 },
        { id: 't2', invoice_number: null, invoice_date: '2026-08-11', total_amount: 147.51 },
    ]

    it('is matched after the same day, not before', () => {
        const s = compareDocuments(portal, typed, { dayOff: true }).status
        expect(s.get('A')).toMatchObject({ status: 'by_hand', invoice: { id: 't1' } })
        expect(s.get('B')).toMatchObject({ status: 'by_hand', invoice: { id: 't2' } })
        expect(s.get('B').differs).toBeUndefined()
    })

    it('is not matched at all when the list does not ask for it', () => {
        const s = compareDocuments(portal.slice(0, 1), [typed[1]]).status
        expect(s.get('A').status).toBe('missing')
    })

    it('reaches Still to download by supplier', () => {
        const recorded = portal.map(r => ({ ...r, supplier_id: 's9', value: String(r.value) }))
        const held = typed.map(t => ({ ...t, supplier_id: 's9' }))
        expect(stillMissing(recorded, held, { dayOff: id => id === 's9' })).toEqual([])
        expect(stillMissing(recorded, held).length).toBeGreaterThan(0)
    })
})
