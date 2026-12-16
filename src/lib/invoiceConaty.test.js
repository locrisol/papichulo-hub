import { describe, it, expect } from 'vitest'
import { recognisesConaty, readConatyInvoice, packOf, conatyDate } from '@/lib/invoiceConaty'
import { recognisesSysco } from '@/lib/invoiceSysco'
import { recognisesHenderson } from '@/lib/invoiceHenderson'
import { readDocument, documentBlocks, creditedInvoice, READERS } from '@/lib/invoiceImport'

// **Five real documents, as the reader sees them.**
//
// The coordinates are the real ones, read out of the real PDFs by the same
// engine the app uses: [y, x, width, text], y down the page. Two of them
// (T23971 and T26155) came out of a different print path: every word is its own
// run, "3" and "rd" are two pieces, "NETT" and ":" are two, and the euro sign is
// part of the figure. The rest hand back whole cells with the sign on its own.
//
// **Nothing that identifies the business is in here.** The account number is
// invented and the address, the delivery name, the bank and VAT details and the
// name of whoever ordered are left out. Codes, descriptions, quantities, prices
// and totals are kept, because the arithmetic is what is pinned: the lines add
// up to the net, and net plus VAT is the total.

function fromRows(rows, page = 1) {
    return rows.map(([y, x, width, str]) => ({ page, str, x, y, width, height: 8 }))
}

const INV_T21351 = fromRows([
    [75.7, 25.0, 80.0, "conatycatering.com"],
    [30.7, 446.6, 16.2, "Date"],
    [30.7, 493.5, 71.3, "27th November, 2026"],
    [49.5, 446.6, 28.4, "Number"],
    [49.5, 539.3, 25.4, "T21351"],
    [68.2, 446.6, 29.9, "Acc. No."],
    [68.2, 541.8, 22.9, "M9999"],
    [87.7, 446.6, 15.4, "O.N."],
    [87.7, 520.3, 44.5, "WEB-266932"],
    [122.2, 242.3, 111.0, "Invoice Copy"],
    [258.0, 15.0, 36.2, "Item Code"],
    [258.0, 75.6, 41.3, "Description"],
    [258.0, 417.4, 12.6, "Qty"],
    [258.0, 445.2, 18.4, "Price"],
    [258.0, 487.4, 17.3, "Total"],
    [258.0, 537.7, 34.7, "VAT Code"],
    [278.2, 15.0, 33.4, "03080653"],
    [278.2, 75.6, 161.4, "CHIPOTLE CHILLIES IN ADODO SAUCE 2.8KG"],
    [278.2, 417.4, 4.2, "2"],
    [278.2, 445.2, 4.2, "€"],
    [278.2, 449.4, 18.8, "14.50"],
    [278.2, 487.4, 4.2, "€"],
    [278.2, 491.6, 18.8, "29.00"],
    [278.2, 552.9, 4.2, "3"],
    [297.0, 15.0, 33.4, "03071154"],
    [297.0, 75.6, 239.3, "BLANCO NINO (50001) PRECUT UNFRIED TORTILLA CHIPS 1KG X 3"],
    [297.0, 417.4, 4.2, "4"],
    [297.0, 445.2, 4.2, "€"],
    [297.0, 449.4, 18.8, "19.08"],
    [297.0, 487.4, 4.2, "€"],
    [297.0, 491.6, 18.8, "76.32"],
    [297.0, 552.9, 4.2, "4"],
    [315.7, 15.0, 33.4, "03914183"],
    [315.7, 75.6, 131.7, "SWEET POTATO FRIES 10MM X 10KG"],
    [315.7, 417.4, 4.2, "1"],
    [315.7, 445.2, 4.2, "€"],
    [315.7, 449.4, 18.8, "38.15"],
    [315.7, 487.4, 4.2, "€"],
    [315.7, 491.6, 18.8, "38.15"],
    [315.7, 552.9, 4.2, "3"],
    [335.2, 15.0, 33.4, "03011133"],
    [335.2, 75.6, 107.0, "FROZEN GUACAMOLE X 500G"],
    [335.2, 417.4, 4.2, "6"],
    [335.2, 445.2, 4.2, "€"],
    [335.2, 449.4, 14.6, "4.39"],
    [335.2, 487.4, 4.2, "€"],
    [335.2, 491.6, 18.8, "26.34"],
    [335.2, 552.9, 4.2, "3"],
    [354.0, 15.0, 33.4, "02003383"],
    [354.0, 75.6, 126.9, "COCA COLA CANS 330ML X 24 DRS"],
    [354.0, 417.4, 4.2, "1"],
    [354.0, 445.2, 4.2, "€"],
    [354.0, 449.4, 18.8, "15.14"],
    [354.0, 487.4, 4.2, "€"],
    [354.0, 491.6, 18.8, "15.14"],
    [354.0, 552.9, 4.2, "1"],
    [372.7, 15.0, 33.4, "03800003"],
    [372.7, 75.6, 197.3, "DRS COCA COLA CANS 330ML X 24 15C PER UNIT DRS"],
    [372.7, 417.4, 4.2, "1"],
    [372.7, 445.2, 4.2, "€"],
    [372.7, 449.4, 14.6, "3.60"],
    [372.7, 487.4, 4.2, "€"],
    [372.7, 491.6, 14.6, "3.60"],
    [372.7, 552.9, 4.2, "3"],
    [391.5, 15.0, 33.4, "02012550"],
    [391.5, 75.6, 149.6, "COCA COLA ZERO CANS 330ML X 24 DRS"],
    [391.5, 417.4, 4.2, "1"],
    [391.5, 445.2, 4.2, "€"],
    [391.5, 449.4, 18.8, "13.00"],
    [391.5, 487.4, 4.2, "€"],
    [391.5, 491.6, 18.8, "13.00"],
    [391.5, 552.9, 4.2, "1"],
    [411.0, 15.0, 33.4, "03800007"],
    [411.0, 75.6, 220.0, "DRS COCA COLA ZERO CANS 330ML X 24 15C PER UNIT DRS"],
    [411.0, 417.4, 4.2, "1"],
    [411.0, 445.2, 4.2, "€"],
    [411.0, 449.4, 14.6, "3.60"],
    [411.0, 487.4, 4.2, "€"],
    [411.0, 491.6, 14.6, "3.60"],
    [411.0, 552.9, 4.2, "3"],
    [429.7, 15.0, 33.4, "02010777"],
    [429.7, 75.6, 153.1, "SAN PELL ORANGE CANS 330ML X 24 DRS"],
    [429.7, 417.4, 4.2, "1"],
    [429.7, 445.2, 4.2, "€"],
    [429.7, 449.4, 18.8, "15.60"],
    [429.7, 487.4, 4.2, "€"],
    [429.7, 491.6, 18.8, "15.60"],
    [429.7, 552.9, 4.2, "1"],
    [448.5, 15.0, 33.4, "03800053"],
    [448.5, 75.6, 205.6, "DRS SAN PELL ORANGE CANS 330ML X 24 15C PER UNIT"],
    [448.5, 417.4, 4.2, "1"],
    [448.5, 445.2, 4.2, "€"],
    [448.5, 449.4, 14.6, "3.60"],
    [448.5, 487.4, 4.2, "€"],
    [448.5, 491.6, 14.6, "3.60"],
    [448.5, 552.9, 4.2, "3"],
    [468.0, 15.0, 33.4, "02005788"],
    [468.0, 75.6, 143.8, "COCA COLA CONTOUR 500ML X 24 DRS"],
    [468.0, 417.4, 4.2, "1"],
    [468.0, 445.2, 4.2, "€"],
    [468.0, 449.4, 18.8, "22.00"],
    [468.0, 487.4, 4.2, "€"],
    [468.0, 491.6, 18.8, "22.00"],
    [468.0, 552.9, 4.2, "1"],
    [486.7, 15.0, 33.4, "03800005"],
    [486.7, 75.6, 196.3, "DRS COCA COLA CONTOUR 500ML X 24 15C PER UNIT"],
    [486.7, 417.4, 4.2, "1"],
    [486.7, 445.2, 4.2, "€"],
    [486.7, 449.4, 14.6, "3.60"],
    [486.7, 487.4, 4.2, "€"],
    [486.7, 491.6, 14.6, "3.60"],
    [486.7, 552.9, 4.2, "3"],
    [505.5, 15.0, 33.4, "02011760"],
    [505.5, 75.6, 166.4, "COCA COLA ZERO CONTOUR 500ML X 24 DRS"],
    [505.5, 417.4, 4.2, "1"],
    [505.5, 445.2, 4.2, "€"],
    [505.5, 449.4, 18.8, "19.16"],
    [505.5, 487.4, 4.2, "€"],
    [505.5, 491.6, 18.8, "19.16"],
    [505.5, 552.9, 4.2, "1"],
    [524.2, 15.0, 33.4, "03800009"],
    [524.2, 75.6, 179.5, "DRS COCA COLA ZERO 500ML X 24 15C PER UNIT"],
    [524.2, 417.4, 4.2, "1"],
    [524.2, 445.2, 4.2, "€"],
    [524.2, 449.4, 14.6, "3.60"],
    [524.2, 487.4, 4.2, "€"],
    [524.2, 491.6, 14.6, "3.60"],
    [524.2, 552.9, 4.2, "3"],
    [543.7, 15.0, 33.4, "02010092"],
    [543.7, 75.6, 178.5, "DEEP RIVER ROCK STILL WATER 500ML X 24 DRS"],
    [543.7, 417.4, 4.2, "1"],
    [543.7, 445.2, 4.2, "€"],
    [543.7, 449.4, 14.6, "7.60"],
    [543.7, 487.4, 4.2, "€"],
    [543.7, 491.6, 14.6, "7.60"],
    [543.7, 552.9, 4.2, "1"],
    [562.5, 15.0, 33.4, "03800012"],
    [562.5, 75.6, 165.7, "DRS DEEP RR STILL 500MLX 24 15C PER UNIT"],
    [562.5, 417.4, 4.2, "1"],
    [562.5, 445.2, 4.2, "€"],
    [562.5, 449.4, 14.6, "3.60"],
    [562.5, 487.4, 4.2, "€"],
    [562.5, 491.6, 14.6, "3.60"],
    [562.5, 552.9, 4.2, "3"],
    [595.5, 15.0, 18.8, "Code"],
    [595.5, 73.2, 22.6, "VAT %"],
    [595.5, 146.1, 23.8, "Goods"],
    [595.5, 222.8, 13.8, "VAT"],
    [596.2, 404.5, 21.9, "NETT:"],
    [596.2, 545.1, 4.2, "€"],
    [596.2, 549.3, 22.9, "283.91"],
    [615.7, 15.0, 4.2, "1"],
    [615.7, 73.2, 25.4, "23.00%"],
    [615.7, 146.1, 4.2, "€"],
    [615.7, 150.3, 18.8, "92.50"],
    [615.7, 222.8, 4.2, "€"],
    [615.7, 227.0, 18.8, "21.28"],
    [615.7, 404.5, 15.9, "VAT:"],
    [615.7, 549.3, 4.2, "€"],
    [615.7, 553.5, 18.8, "21.28"],
    [634.5, 15.0, 4.2, "3"],
    [634.5, 73.2, 25.4, "00.00%"],
    [634.5, 146.1, 4.2, "€"],
    [634.5, 150.3, 22.9, "115.09"],
    [634.5, 222.8, 4.2, "€"],
    [634.5, 227.0, 14.6, "0.00"],
    [634.5, 404.5, 50.4, "TOTAL EURO:"],
    [634.5, 545.1, 4.2, "€"],
    [634.5, 549.3, 22.9, "305.19"],
    [653.2, 15.0, 4.2, "4"],
    [653.2, 73.2, 21.3, "0.00%"],
    [653.2, 146.1, 4.2, "€"],
    [653.2, 150.3, 18.8, "76.32"],
    [653.2, 222.8, 4.2, "€"],
    [653.2, 227.0, 14.6, "0.00"],
])

const INV_T23971 = fromRows([
    [75.7, 25.0, 80.0, "conatycatering.com"],
    [32.2, 446.6, 16.9, "Date"],
    [32.2, 491.6, 4.6, "3"],
    [32.2, 496.2, 7.3, "rd"],
    [32.2, 505.6, 36.8, "December"],
    [32.2, 541.9, 22.8, ", 2026"],
    [51.0, 446.6, 29.5, "Number"],
    [51.0, 538.9, 4.8, "T"],
    [51.0, 543.7, 21.0, "23971"],
    [69.7, 446.6, 14.3, "Acc"],
    [69.7, 460.9, 2.5, "."],
    [69.7, 464.9, 10.3, "No"],
    [69.7, 475.2, 2.5, "."],
    [69.7, 540.9, 6.8, "M"],
    [69.7, 547.7, 17.1, "9999"],
    [89.2, 446.6, 5.8, "O"],
    [89.2, 452.1, 2.5, "."],
    [89.2, 454.6, 5.7, "N"],
    [89.2, 460.3, 2.5, "."],
    [89.2, 517.6, 16.8, "WEB"],
    [89.2, 534.4, 30.4, "-268874"],
    [124.5, 240.7, 63.6, "Invoice"],
    [124.5, 308.6, 46.2, "Copy"],
    [259.5, 15.0, 16.2, "Item"],
    [259.5, 33.0, 19.3, "Code"],
    [259.5, 76.3, 42.4, "Description"],
    [259.5, 413.2, 13.3, "Qty"],
    [259.5, 441.5, 18.9, "Price"],
    [259.5, 484.2, 18.2, "Total"],
    [259.5, 536.6, 14.9, "VAT"],
    [259.5, 553.3, 19.3, "Code"],
    [279.7, 15.0, 33.6, "03071154"],
    [279.7, 76.3, 31.2, "BLANCO"],
    [279.7, 109.6, 19.1, "NINO"],
    [279.7, 130.7, 27.2, "(50001)"],
    [279.7, 160.0, 30.0, "PRECUT"],
    [279.7, 192.1, 32.4, "UNFRIED"],
    [279.7, 226.7, 35.7, "TORTILLA"],
    [279.7, 264.5, 22.7, "CHIPS"],
    [279.7, 289.2, 3.1, "1"],
    [279.7, 292.3, 10.4, "KG"],
    [279.7, 304.8, 5.1, "X"],
    [279.7, 312.0, 4.6, "3"],
    [279.7, 413.2, 4.8, "4"],
    [279.7, 441.5, 23.9, "€19.08"],
    [279.7, 484.2, 24.7, "€76.32"],
    [279.7, 552.2, 4.8, "4"],
    [298.5, 15.0, 36.7, "03975408"],
    [298.5, 76.3, 20.5, "FARM"],
    [298.5, 98.9, 25.4, "FRITES"],
    [298.5, 126.4, 24.2, "EXTRA"],
    [298.5, 152.7, 21.9, "CRISP"],
    [298.5, 176.7, 7.8, "10"],
    [298.5, 184.5, 13.5, "MM"],
    [298.5, 200.2, 17.5, "SKIN"],
    [298.5, 219.8, 11.4, "ON"],
    [298.5, 233.3, 5.1, "X"],
    [298.5, 240.5, 7.8, "10"],
    [298.5, 248.3, 10.4, "KG"],
    [298.5, 413.2, 4.6, "2"],
    [298.5, 441.5, 23.4, "€18.76"],
    [298.5, 484.2, 24.0, "€37.52"],
    [298.5, 552.3, 4.6, "3"],
    [317.2, 15.0, 31.8, "03071151"],
    [317.2, 76.3, 31.2, "BLANCO"],
    [317.2, 109.6, 19.1, "NINO"],
    [317.2, 130.7, 36.7, "(15001) 6''"],
    [317.2, 169.6, 19.8, "SOFT"],
    [317.2, 191.5, 35.7, "TORTILLA"],
    [317.2, 229.3, 22.2, "WRAP"],
    [317.2, 253.6, 5.1, "X"],
    [317.2, 260.8, 12.7, "144"],
    [317.2, 413.2, 4.6, "2"],
    [317.2, 441.5, 23.9, "€12.50"],
    [317.2, 484.2, 25.3, "€25.00"],
    [317.2, 552.3, 4.6, "3"],
    [336.7, 15.0, 37.3, "02003383"],
    [336.7, 76.3, 21.7, "COCA"],
    [336.7, 100.1, 20.6, "COLA"],
    [336.7, 122.8, 21.0, "CANS"],
    [336.7, 145.9, 14.0, "330"],
    [336.7, 159.9, 11.0, "ML"],
    [336.7, 173.0, 5.1, "X"],
    [336.7, 180.3, 9.3, "24"],
    [336.7, 191.7, 15.1, "DRS"],
    [336.7, 413.2, 3.1, "1"],
    [336.7, 441.5, 21.7, "€15.14"],
    [336.7, 484.2, 21.7, "€15.14"],
    [336.7, 553.1, 3.1, "1"],
    [355.5, 15.0, 37.6, "03800003"],
    [355.5, 76.3, 15.1, "DRS"],
    [355.5, 93.4, 21.7, "COCA"],
    [355.5, 117.3, 20.6, "COLA"],
    [355.5, 140.0, 21.0, "CANS"],
    [355.5, 163.1, 14.0, "330"],
    [355.5, 177.1, 11.0, "ML"],
    [355.5, 190.2, 5.1, "X"],
    [355.5, 197.4, 18.9, "24 15"],
    [355.5, 216.3, 5.5, "C"],
    [355.5, 223.9, 14.1, "PER"],
    [355.5, 240.2, 18.1, "UNIT"],
    [355.5, 260.3, 15.1, "DRS"],
    [355.5, 413.2, 3.1, "1"],
    [355.5, 441.5, 20.8, "€3.60"],
    [355.5, 484.2, 20.8, "€3.60"],
    [355.5, 552.3, 4.6, "3"],
    [374.2, 15.0, 35.3, "02012550"],
    [374.2, 76.3, 21.7, "COCA"],
    [374.2, 100.1, 20.6, "COLA"],
    [374.2, 122.8, 19.8, "ZERO"],
    [374.2, 144.7, 21.0, "CANS"],
    [374.2, 167.8, 14.0, "330"],
    [374.2, 181.8, 11.0, "ML"],
    [374.2, 194.9, 5.1, "X"],
    [374.2, 202.2, 9.3, "24"],
    [374.2, 213.6, 15.1, "DRS"],
    [374.2, 413.2, 3.1, "1"],
    [374.2, 441.5, 23.9, "€13.00"],
    [374.2, 484.2, 23.9, "€13.00"],
    [374.2, 553.1, 3.1, "1"],
    [393.0, 15.0, 37.0, "03800007"],
    [393.0, 76.3, 15.1, "DRS"],
    [393.0, 93.4, 21.7, "COCA"],
    [393.0, 117.3, 20.6, "COLA"],
    [393.0, 140.0, 19.8, "ZERO"],
    [393.0, 161.9, 21.0, "CANS"],
    [393.0, 185.0, 14.0, "330"],
    [393.0, 199.0, 11.0, "ML"],
    [393.0, 212.1, 5.1, "X"],
    [393.0, 219.3, 18.9, "24 15"],
    [393.0, 238.2, 5.5, "C"],
    [393.0, 245.8, 14.1, "PER"],
    [393.0, 262.0, 18.1, "UNIT"],
    [393.0, 282.2, 15.1, "DRS"],
    [393.0, 413.2, 3.1, "1"],
    [393.0, 441.5, 20.8, "€3.60"],
    [393.0, 484.2, 20.8, "€3.60"],
    [393.0, 552.3, 4.6, "3"],
    [412.5, 15.0, 36.3, "02005745"],
    [412.5, 76.3, 25.8, "SPRITE"],
    [412.5, 104.2, 21.0, "CANS"],
    [412.5, 127.2, 11.4, "NO"],
    [412.5, 140.7, 25.8, "SUGAR"],
    [412.5, 168.7, 14.0, "330"],
    [412.5, 182.7, 11.0, "ML"],
    [412.5, 195.8, 5.1, "X"],
    [412.5, 203.0, 9.3, "24"],
    [412.5, 214.4, 15.1, "DRS"],
    [412.5, 413.2, 3.1, "1"],
    [412.5, 441.5, 23.0, "€11.44"],
    [412.5, 484.2, 23.0, "€11.44"],
    [412.5, 553.1, 3.1, "1"],
    [431.2, 15.0, 36.0, "03800148"],
    [431.2, 76.3, 15.1, "DRS"],
    [431.2, 93.4, 25.8, "SPRITE"],
    [431.2, 121.3, 21.0, "CANS"],
    [431.2, 144.4, 14.0, "330"],
    [431.2, 158.4, 11.0, "ML"],
    [431.2, 171.5, 5.1, "X"],
    [431.2, 178.8, 18.9, "24 15"],
    [431.2, 197.7, 5.5, "C"],
    [431.2, 205.3, 14.1, "PER"],
    [431.2, 221.5, 18.1, "UNIT"],
    [431.2, 413.2, 3.1, "1"],
    [431.2, 441.5, 20.8, "€3.60"],
    [431.2, 484.2, 20.8, "€3.60"],
    [431.2, 552.3, 4.6, "3"],
    [450.0, 15.0, 35.7, "02061324"],
    [450.0, 76.3, 15.6, "SAN"],
    [450.0, 94.0, 17.8, "PELL"],
    [450.0, 113.9, 61.8, "POMERGRANATE"],
    [450.0, 177.8, 4.8, "&"],
    [450.0, 184.7, 31.5, "ORANGE"],
    [450.0, 218.3, 16.2, "CAN"],
    [450.0, 236.6, 14.0, "330"],
    [450.0, 250.6, 11.0, "ML"],
    [450.0, 263.7, 5.1, "X"],
    [450.0, 270.9, 9.3, "24"],
    [450.0, 282.3, 15.1, "DRS"],
    [450.0, 413.2, 3.1, "1"],
    [450.0, 441.5, 23.1, "€15.73"],
    [450.0, 484.2, 23.1, "€15.73"],
    [450.0, 553.1, 3.1, "1"],
    [469.5, 15.0, 37.3, "03800058"],
    [469.5, 76.3, 15.1, "DRS"],
    [469.5, 93.4, 15.6, "SAN"],
    [469.5, 111.2, 17.8, "PELL"],
    [469.5, 131.1, 56.9, "POMEGRANATE"],
    [469.5, 190.1, 21.0, "CANS"],
    [469.5, 213.2, 14.0, "330"],
    [469.5, 227.2, 11.0, "ML"],
    [469.5, 240.3, 5.1, "X"],
    [469.5, 247.5, 18.9, "24 15"],
    [469.5, 266.4, 5.5, "C"],
    [469.5, 274.0, 14.1, "PER"],
    [469.5, 290.3, 18.1, "UNIT"],
    [469.5, 413.2, 3.1, "1"],
    [469.5, 441.5, 20.8, "€3.60"],
    [469.5, 484.2, 20.8, "€3.60"],
    [469.5, 552.3, 4.6, "3"],
    [502.5, 15.0, 19.3, "Code"],
    [502.5, 73.7, 14.9, "VAT"],
    [502.5, 90.5, 7.6, "%"],
    [502.5, 151.6, 23.8, "Goods"],
    [502.5, 222.4, 14.9, "VAT"],
    [503.2, 404.5, 20.3, "NETT"],
    [503.2, 424.5, 2.5, ":"],
    [503.2, 542.5, 29.7, "€208.55"],
    [522.0, 15.0, 3.2, "1"],
    [522.0, 73.7, 27.8, "23.00%"],
    [522.0, 151.6, 23.3, "€55.31"],
    [522.0, 222.4, 23.5, "€12.72"],
    [522.0, 404.5, 14.9, "VAT"],
    [522.0, 419.1, 2.5, ":"],
    [522.0, 548.7, 23.5, "€12.72"],
    [540.7, 15.0, 4.8, "3"],
    [540.7, 73.7, 28.1, "00.00%"],
    [540.7, 151.6, 24.9, "€76.92"],
    [540.7, 222.4, 21.0, "€0.00"],
    [540.7, 404.5, 24.5, "TOTAL"],
    [540.7, 430.8, 20.7, "EURO"],
    [540.7, 451.5, 2.5, ":"],
    [540.7, 544.1, 28.2, "€221.27"],
    [560.2, 15.0, 5.1, "4"],
    [560.2, 73.7, 23.3, "0.00%"],
    [560.2, 151.6, 24.7, "€76.32"],
    [560.2, 222.4, 21.0, "€0.00"],
])

const INV_T26155 = fromRows([
    [75.7, 25.0, 80.0, "conatycatering.com"],
    [32.2, 446.6, 16.9, "Date"],
    [32.2, 492.0, 4.6, "8"],
    [32.2, 496.6, 6.9, "th"],
    [32.2, 505.6, 36.8, "December"],
    [32.2, 541.9, 22.8, ", 2026"],
    [51.0, 446.6, 29.5, "Number"],
    [51.0, 538.7, 4.8, "T"],
    [51.0, 543.6, 21.2, "26155"],
    [69.7, 446.6, 14.3, "Acc"],
    [69.7, 460.9, 2.5, "."],
    [69.7, 464.9, 10.3, "No"],
    [69.7, 475.2, 2.5, "."],
    [69.7, 540.9, 6.8, "M"],
    [69.7, 547.7, 17.1, "9999"],
    [89.2, 446.6, 5.8, "O"],
    [89.2, 452.1, 2.5, "."],
    [89.2, 454.6, 5.7, "N"],
    [89.2, 460.3, 2.5, "."],
    [89.2, 517.4, 16.8, "WEB"],
    [89.2, 534.2, 30.6, "-270203"],
    [124.5, 240.7, 63.6, "Invoice"],
    [124.5, 308.6, 46.2, "Copy"],
    [259.5, 15.0, 16.2, "Item"],
    [259.5, 33.0, 19.3, "Code"],
    [259.5, 87.5, 42.4, "Description"],
    [259.5, 379.8, 13.3, "Qty"],
    [259.5, 413.4, 18.9, "Price"],
    [259.5, 464.2, 18.2, "Total"],
    [259.5, 531.0, 14.9, "VAT"],
    [259.5, 547.7, 19.3, "Code"],
    [279.7, 15.0, 37.1, "03080652"],
    [279.7, 87.5, 36.2, "CRUSHED"],
    [279.7, 125.8, 25.1, "GREEN"],
    [279.7, 153.0, 34.6, "MEXICAN"],
    [279.7, 189.7, 47.3, "TOMATILLOS"],
    [279.7, 239.1, 11.2, "2.8"],
    [279.7, 250.3, 10.4, "KG"],
    [279.7, 379.8, 4.8, "4"],
    [279.7, 413.4, 23.6, "€10.35"],
    [279.7, 464.2, 24.5, "€41.40"],
    [279.7, 546.7, 4.6, "3"],
    [298.5, 15.0, 37.2, "03080653"],
    [298.5, 87.5, 37.0, "CHIPOTLE"],
    [298.5, 126.6, 32.9, "CHILLIES"],
    [298.5, 161.6, 7.7, "IN"],
    [298.5, 171.3, 27.5, "ADODO"],
    [298.5, 200.9, 25.4, "SAUCE"],
    [298.5, 228.4, 11.2, "2.8"],
    [298.5, 239.6, 10.4, "KG"],
    [298.5, 379.8, 4.6, "2"],
    [298.5, 413.4, 23.9, "€14.50"],
    [298.5, 464.2, 25.5, "€29.00"],
    [298.5, 546.7, 4.6, "3"],
    [331.5, 15.0, 19.3, "Code"],
    [331.5, 74.7, 14.9, "VAT"],
    [331.5, 91.4, 7.6, "%"],
    [331.5, 153.8, 23.8, "Goods"],
    [331.5, 226.9, 14.9, "VAT"],
    [332.2, 404.5, 20.3, "NETT"],
    [332.2, 424.5, 2.5, ":"],
    [332.2, 546.8, 25.4, "€70.40"],
    [351.7, 15.0, 4.8, "3"],
    [351.7, 74.7, 28.1, "00.00%"],
    [351.7, 153.8, 25.4, "€70.40"],
    [351.7, 226.9, 21.0, "€0.00"],
    [351.7, 404.5, 14.9, "VAT"],
    [351.7, 419.1, 2.5, ":"],
    [351.7, 551.3, 21.0, "€0.00"],
    [370.5, 404.5, 24.5, "TOTAL"],
    [370.5, 430.8, 20.7, "EURO"],
    [370.5, 451.5, 2.5, ":"],
    [370.5, 546.8, 25.4, "€70.40"],
])

const CREDIT_T1083 = fromRows([
    [75.7, 25.0, 80.0, "conatycatering.com"],
    [30.7, 446.6, 16.2, "Date"],
    [30.7, 493.2, 71.6, "10th December, 2026"],
    [49.5, 446.6, 28.4, "Number"],
    [49.5, 543.5, 21.3, "T1083"],
    [68.2, 446.6, 29.9, "Acc. No."],
    [68.2, 541.8, 22.9, "M9999"],
    [87.7, 446.6, 15.4, "O.N."],
    [87.7, 520.3, 44.5, "WEB-271033"],
    [122.2, 249.3, 97.0, "Credit Note"],
    [258.0, 15.0, 36.2, "Item Code"],
    [258.0, 84.9, 41.3, "Description"],
    [258.0, 387.2, 12.6, "Qty"],
    [258.0, 419.3, 18.4, "Price"],
    [258.0, 468.0, 17.3, "Total"],
    [258.0, 533.2, 34.7, "VAT Code"],
    [278.2, 15.0, 33.4, "00574623"],
    [278.2, 84.9, 181.8, "AMBIENT 12'' SANTA MARIA TORTILLA WRAP X 100"],
    [278.2, 387.2, 6.7, "-1"],
    [278.2, 419.3, 4.2, "€"],
    [278.2, 423.5, 18.8, "28.36"],
    [278.2, 468.0, 4.2, "€"],
    [278.2, 472.1, 21.3, "-28.36"],
    [278.2, 548.5, 4.2, "3"],
    [311.2, 15.0, 18.8, "Code"],
    [311.2, 81.3, 22.6, "VAT %"],
    [311.2, 157.3, 23.8, "Goods"],
    [311.2, 236.3, 13.8, "VAT"],
    [312.0, 404.5, 21.9, "NETT:"],
    [312.0, 546.8, 4.2, "€"],
    [312.0, 551.0, 21.3, "-28.36"],
    [330.7, 404.5, 15.9, "VAT:"],
    [330.7, 553.5, 4.2, "€"],
    [330.7, 557.6, 14.6, "0.00"],
    [350.2, 404.5, 50.4, "TOTAL EURO:"],
    [350.2, 546.8, 4.2, "€"],
    [350.2, 551.0, 21.3, "-28.36"],
    [388.6, 23.2, 203.9, "as per rep item arrived opened and damaged as per rep"],
])

const INV_T26661 = fromRows([
    [75.7, 25.0, 80.0, "conatycatering.com"],
    [30.7, 446.6, 16.2, "Date"],
    [30.7, 497.3, 67.4, "9th December, 2026"],
    [49.5, 446.6, 28.4, "Number"],
    [49.5, 539.3, 25.4, "T26661"],
    [68.2, 446.6, 29.9, "Acc. No."],
    [68.2, 541.8, 22.9, "M9999"],
    [87.7, 446.6, 15.4, "O.N."],
    [87.7, 520.3, 44.5, "WEB-271033"],
    [122.2, 242.3, 111.0, "Invoice Copy"],
    [258.0, 15.0, 36.2, "Item Code"],
    [258.0, 75.6, 41.3, "Description"],
    [258.0, 417.4, 12.6, "Qty"],
    [258.0, 445.2, 18.4, "Price"],
    [258.0, 487.4, 17.3, "Total"],
    [258.0, 537.7, 34.7, "VAT Code"],
    [278.2, 15.0, 33.4, "01571441"],
    [278.2, 75.6, 145.8, "MONIN SALTED CARAMEL SAUCE 500ML"],
    [278.2, 417.4, 4.2, "3"],
    [278.2, 445.2, 4.2, "€"],
    [278.2, 449.4, 14.6, "7.95"],
    [278.2, 487.4, 4.2, "€"],
    [278.2, 491.6, 18.8, "23.85"],
    [278.2, 552.9, 4.2, "3"],
    [297.0, 15.0, 33.4, "01561380"],
    [297.0, 75.6, 148.0, "MONIN DARK CHOCOLATE SAUCE 500ML"],
    [297.0, 417.4, 4.2, "3"],
    [297.0, 445.2, 4.2, "€"],
    [297.0, 449.4, 14.6, "7.95"],
    [297.0, 487.4, 4.2, "€"],
    [297.0, 491.6, 18.8, "23.85"],
    [297.0, 552.9, 4.2, "3"],
    [315.7, 15.0, 33.4, "01212318"],
    [315.7, 75.6, 110.4, "LYLES GOLDEN SYRUP 7.25KG"],
    [315.7, 417.4, 4.2, "1"],
    [315.7, 445.2, 4.2, "€"],
    [315.7, 449.4, 18.8, "19.00"],
    [315.7, 487.4, 4.2, "€"],
    [315.7, 491.6, 18.8, "19.00"],
    [315.7, 552.9, 4.2, "3"],
    [335.2, 15.0, 33.4, "00314326"],
    [335.2, 75.6, 170.4, "NEWFORGE SLICED GREEN JALAPENOS 2.7KG"],
    [335.2, 417.4, 4.2, "1"],
    [335.2, 445.2, 4.2, "€"],
    [335.2, 449.4, 14.6, "3.71"],
    [335.2, 487.4, 4.2, "€"],
    [335.2, 491.6, 14.6, "3.71"],
    [335.2, 552.9, 4.2, "3"],
    [354.0, 15.0, 33.4, "03071154"],
    [354.0, 75.6, 239.3, "BLANCO NINO (50001) PRECUT UNFRIED TORTILLA CHIPS 1KG X 3"],
    [354.0, 417.4, 4.2, "4"],
    [354.0, 445.2, 4.2, "€"],
    [354.0, 449.4, 18.8, "19.08"],
    [354.0, 487.4, 4.2, "€"],
    [354.0, 491.6, 18.8, "76.32"],
    [354.0, 552.9, 4.2, "4"],
    [372.7, 15.0, 33.4, "03975408"],
    [372.7, 75.6, 184.4, "FARM FRITES EXTRA CRISP 10MM SKIN ON X 10KG"],
    [372.7, 417.4, 4.2, "2"],
    [372.7, 445.2, 4.2, "€"],
    [372.7, 449.4, 18.8, "18.76"],
    [372.7, 487.4, 4.2, "€"],
    [372.7, 491.6, 18.8, "37.52"],
    [372.7, 552.9, 4.2, "3"],
    [391.5, 15.0, 33.4, "00574623"],
    [391.5, 75.6, 181.8, "AMBIENT 12'' SANTA MARIA TORTILLA WRAP X 100"],
    [391.5, 417.4, 4.2, "3"],
    [391.5, 445.2, 4.2, "€"],
    [391.5, 449.4, 18.8, "28.36"],
    [391.5, 487.4, 4.2, "€"],
    [391.5, 491.6, 18.8, "85.08"],
    [391.5, 552.9, 4.2, "3"],
    [411.0, 15.0, 33.4, "03071151"],
    [411.0, 75.6, 194.4, "BLANCO NINO (15001) 6'' SOFT TORTILLA WRAP X 144"],
    [411.0, 417.4, 4.2, "2"],
    [411.0, 445.2, 4.2, "€"],
    [411.0, 449.4, 18.8, "12.50"],
    [411.0, 487.4, 4.2, "€"],
    [411.0, 491.6, 18.8, "25.00"],
    [411.0, 552.9, 4.2, "3"],
    [429.7, 15.0, 33.4, "02005745"],
    [429.7, 75.6, 151.5, "SPRITE CANS NO SUGAR 330ML X 24 DRS"],
    [429.7, 417.4, 4.2, "1"],
    [429.7, 445.2, 4.2, "€"],
    [429.7, 449.4, 18.8, "11.44"],
    [429.7, 487.4, 4.2, "€"],
    [429.7, 491.6, 18.8, "11.44"],
    [429.7, 552.9, 4.2, "1"],
    [448.5, 15.0, 33.4, "03800148"],
    [448.5, 75.6, 162.0, "DRS SPRITE CANS 330ML X 24 15C PER UNIT"],
    [448.5, 417.4, 4.2, "1"],
    [448.5, 445.2, 4.2, "€"],
    [448.5, 449.4, 14.6, "3.60"],
    [448.5, 487.4, 4.2, "€"],
    [448.5, 491.6, 14.6, "3.60"],
    [448.5, 552.9, 4.2, "3"],
    [468.0, 15.0, 33.4, "02010778"],
    [468.0, 75.6, 147.2, "SAN PELL LEMON CANS 330ML X 24 DRS"],
    [468.0, 417.4, 4.2, "1"],
    [468.0, 445.2, 4.2, "€"],
    [468.0, 449.4, 18.8, "15.60"],
    [468.0, 487.4, 4.2, "€"],
    [468.0, 491.6, 18.8, "15.60"],
    [468.0, 552.9, 4.2, "1"],
    [486.7, 15.0, 33.4, "03800054"],
    [486.7, 75.6, 199.8, "DRS SAN PELL LEMON CANS 330ML X 24 15C PER UNIT"],
    [486.7, 417.4, 4.2, "1"],
    [486.7, 445.2, 4.2, "€"],
    [486.7, 449.4, 14.6, "3.60"],
    [486.7, 487.4, 4.2, "€"],
    [486.7, 491.6, 14.6, "3.60"],
    [486.7, 552.9, 4.2, "3"],
    [505.5, 15.0, 33.4, "02075806"],
    [505.5, 75.6, 204.9, "MONSTER ENERGY WHITE ULTRA ZERO 500ML X 24 DRS"],
    [505.5, 417.4, 4.2, "1"],
    [505.5, 445.2, 4.2, "€"],
    [505.5, 449.4, 18.8, "25.16"],
    [505.5, 487.4, 4.2, "€"],
    [505.5, 491.6, 18.8, "25.16"],
    [505.5, 552.9, 4.2, "1"],
    [524.2, 15.0, 33.4, "03800139"],
    [524.2, 75.6, 201.7, "DRS MONSTER ULTRA WHITE 500ML X 24 15C PER UNIT"],
    [524.2, 417.4, 4.2, "1"],
    [524.2, 445.2, 4.2, "€"],
    [524.2, 449.4, 14.6, "3.60"],
    [524.2, 487.4, 4.2, "€"],
    [524.2, 491.6, 14.6, "3.60"],
    [524.2, 552.9, 4.2, "3"],
    [558.0, 15.0, 18.8, "Code"],
    [558.0, 73.2, 22.6, "VAT %"],
    [558.0, 146.1, 23.8, "Goods"],
    [558.0, 222.8, 13.8, "VAT"],
    [558.7, 404.5, 21.9, "NETT:"],
    [558.7, 545.1, 4.2, "€"],
    [558.7, 549.3, 22.9, "357.33"],
    [577.5, 15.0, 4.2, "1"],
    [577.5, 73.2, 25.4, "23.00%"],
    [577.5, 146.1, 4.2, "€"],
    [577.5, 150.3, 18.8, "52.20"],
    [577.5, 222.8, 4.2, "€"],
    [577.5, 227.0, 18.8, "12.01"],
    [577.5, 404.5, 15.9, "VAT:"],
    [577.5, 549.3, 4.2, "€"],
    [577.5, 553.5, 18.8, "12.01"],
    [596.2, 15.0, 4.2, "3"],
    [596.2, 73.2, 25.4, "00.00%"],
    [596.2, 146.1, 4.2, "€"],
    [596.2, 150.3, 22.9, "228.81"],
    [596.2, 222.8, 4.2, "€"],
    [596.2, 227.0, 14.6, "0.00"],
    [596.2, 404.5, 50.4, "TOTAL EURO:"],
    [596.2, 545.1, 4.2, "€"],
    [596.2, 549.3, 22.9, "369.34"],
    [615.7, 15.0, 4.2, "4"],
    [615.7, 73.2, 21.3, "0.00%"],
    [615.7, 146.1, 4.2, "€"],
    [615.7, 150.3, 18.8, "76.32"],
    [615.7, 222.8, 4.2, "€"],
    [615.7, 227.0, 14.6, "0.00"],
])

const changed = (rows, fn) => rows.map(i => fn(i) ?? i)
const without = (rows, pattern) => rows.filter(i => !pattern.test(i.str))

describe('T21351', () => {
    const doc = readConatyInvoice(INV_T21351)

    it('reads the header', () => {
        expect(doc).toMatchObject({
            format: 'conaty', kind: 'invoice', number: 'T21351', date: '2026-11-27',
            accountNo: 'M9999', order: 'WEB-266932', orderReference: null,
        })
    })

    it('folds the six deposit lines into the six drinks', () => {
        expect(doc.lines).toHaveLength(10)
        expect(doc.lines.map(l => l.line_no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
        expect(doc.lines.find(l => /^038/.test(l.code))).toBeUndefined()
        expect(doc.lines.filter(l => l.deposit).map(l => l.deposit)).toEqual([3.6, 3.6, 3.6, 3.6, 3.6, 3.6])
        expect(doc.deposits).toBe(21.6)
    })

    it('shares the VAT over the drinks, the only lines taxed', () => {
        expect(doc.vat).toBe(21.28)
        const taxed = doc.lines.filter(l => l.vat)
        expect(taxed).toHaveLength(6)
        expect(taxed.every(l => l.vat_code === '1')).toBe(true)
        expect(doc.lines.filter(l => !l.vat).every(l => ['3', '4'].includes(l.vat_code))).toBe(true)
    })

    it('adds up to what is payable', () => {
        expect(doc).toMatchObject({ goodsTotal: 283.91, payable: 305.19 })
        expect(doc.checks).toMatchObject({
            values: { expected: 262.31, got: 262.31, ok: true },
            payable: { expected: 305.19, got: 305.19, ok: true },
            lines: { ok: true },
            ok: true,
        })
        expect(doc.checks.cases).toBeUndefined()
        expect(documentBlocks(doc)).toEqual([])
    })

    it('reads a line from its own columns', () => {
        expect(doc.lines[0]).toMatchObject({
            code: '03080653', cases: 2, units: 0, price_per_case: 14.5, value: 29, vat_code: '3', pack_size: '1 X 2.8KG',
        })
        expect(doc.lines[4]).toMatchObject({
            code: '02003383', cases: 1, price_per_case: 15.14, value: 15.14, deposit: 3.6, vat_code: '1', pack_size: '24 X 330ML',
        })
    })

    it('writes each pack the Sysco way', () => {
        expect(doc.lines.map(l => l.pack_size)).toEqual([
            '1 X 2.8KG', '3 X 1KG', '1 X 10KG', '1 X 500G',
            '24 X 330ML', '24 X 330ML', '24 X 330ML', '24 X 500ML', '24 X 500ML', '24 X 500ML',
        ])
        expect(doc.lines[1].pack).toMatchObject({ count: 3, size: 1, unit: 'KG' })
    })
})

describe('T23971, the other render', () => {
    const doc = readConatyInvoice(INV_T23971)

    it('joins the pieces of a header', () => {
        expect(doc).toMatchObject({
            kind: 'invoice', number: 'T23971', date: '2026-12-03', accountNo: 'M9999', order: 'WEB-268874',
        })
    })

    it('reads seven lines and the foot', () => {
        expect(doc.lines).toHaveLength(7)
        expect(doc).toMatchObject({ goodsTotal: 208.55, vat: 12.72, payable: 221.27, deposits: 14.4 })
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })

    it('reads the pack out of the pieces', () => {
        expect(doc.lines[0]).toMatchObject({ code: '03071154', cases: 4, price_per_case: 19.08, value: 76.32, pack_size: '3 X 1KG' })
        expect(doc.lines[1].pack_size).toBe('1 X 10KG')
        // 6'' is the size of a wrap, not a pack, and the case is 144 of them.
        expect(doc.lines[2]).toMatchObject({ code: '03071151', pack_size: '144' })
        expect(doc.lines[3]).toMatchObject({ pack_size: '24 X 330ML', deposit: 3.6 })
    })
})

describe('T26155, a narrow table', () => {
    const doc = readConatyInvoice(INV_T26155)

    // The size of a pack ("2.8 KG") sits in the description, well left of Qty,
    // so it is never taken for a quantity.
    it('takes the quantity from its own column', () => {
        expect(doc.lines.map(l => [l.code, l.cases, l.price_per_case, l.value])).toEqual([
            ['03080652', 4, 10.35, 41.4],
            ['03080653', 2, 14.5, 29],
        ])
        expect(doc.lines.map(l => l.pack_size)).toEqual(['1 X 2.8KG', '1 X 2.8KG'])
    })

    it('adds up with no VAT on it', () => {
        expect(doc).toMatchObject({ goodsTotal: 70.4, vat: 0, payable: 70.4, deposits: 0 })
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })
})

describe('credit T1083', () => {
    const doc = readConatyInvoice(CREDIT_T1083)

    it('is a credit that names its order', () => {
        expect(doc).toMatchObject({
            kind: 'credit', number: 'T1083', date: '2026-12-10', order: 'WEB-271033', orderReference: null,
            payable: -28.36, vat: 0, deposits: 0,
        })
    })

    it('has its quantity and value negative and the price as printed', () => {
        expect(doc.lines).toHaveLength(1)
        expect(doc.lines[0]).toMatchObject({ code: '00574623', cases: -1, price_per_case: 28.36, value: -28.36, vat_code: '3' })
    })

    it('goes in, with no VAT table to check against', () => {
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })

    it('is turned into the invoice of its order that carried the wraps', () => {
        const batch = [readConatyInvoice(INV_T26661), doc]
        expect(batch[0]).toMatchObject({ number: 'T26661', order: 'WEB-271033' })
        expect(batch[0].lines.map(l => l.code)).toContain('00574623')
        expect(creditedInvoice(doc, { batch })).toBe('T26661')
    })

    it('does not guess when the batch has no such invoice', () => {
        expect(creditedInvoice(doc, { batch: [readConatyInvoice(INV_T21351), doc] })).toBeNull()
    })
})

describe('a document of two pages', () => {
    // T22854 is the real one: the bank details spill onto page 2 and the page
    // has no lines. Here the foot itself is moved over, which a longer invoice
    // would do.
    const moved = INV_T21351.map(i => (i.y >= 590 ? { ...i, page: 2, y: i.y - 560 } : i))

    it('reads the totals from the second page', () => {
        const doc = readConatyInvoice(moved)
        expect(doc).toMatchObject({ pages: 2, payable: 305.19, vat: 21.28 })
        expect(doc.checks.ok).toBe(true)
    })

    it('reads lines that carry on after the page break, under a repeated title row', () => {
        const rows = INV_T21351.filter(i => i.y >= 258 && i.y < 259)
        const later = INV_T21351.filter(i => i.y >= 505)
            .map(i => ({ ...i, page: 2, y: i.y - 470 }))
            .concat(rows.map(i => ({ ...i, page: 2, y: 20 })))
        const first = INV_T21351.filter(i => i.y < 505)
        const doc = readConatyInvoice([...first, ...later])
        expect(doc.lines).toHaveLength(10)
        expect(doc.checks.ok).toBe(true)
    })
})

describe('what it will not read', () => {
    it('reads a heading with more on it as a credit', () => {
        const doc = readConatyInvoice(changed(CREDIT_T1083, i => (i.str === 'Credit Note' ? { ...i, str: 'Credit Note Copy (Reprint)' } : undefined)))
        expect(doc.kind).toBe('credit')
        expect(documentBlocks(doc)).toEqual([])
    })

    it('does not guess a kind when the heading says neither', () => {
        const doc = readConatyInvoice(changed(CREDIT_T1083, i => (i.str === 'Credit Note' ? { ...i, str: 'Statement' } : undefined)))
        expect(doc.kind).toBeNull()
        expect(documentBlocks(doc).join(' ')).toMatch(/invoice or a credit note/)
    })

    it('stops when the amount payable has the wrong sign for its kind', () => {
        const doc = readConatyInvoice(changed(CREDIT_T1083, i => (i.str === 'Credit Note' ? { ...i, str: 'Invoice' } : undefined)))
        expect(doc.kind).toBe('invoice')
        expect(documentBlocks(doc).join(' ')).toMatch(/negative on an invoice/)
    })

    // A credit for a drink: the VAT is printed, the table has a header and no rows.
    const coke = (vat = '-3.48') => {
        const at = (y, x, w, str) => [y, x, w, str]
        return fromRows([
            [75.7, 25.0, 80.0, 'conatycatering.com'],
            at(30.7, 446.6, 16.2, 'Date'), at(30.7, 493.2, 71.6, '10th December, 2026'),
            at(49.5, 446.6, 28.4, 'Number'), at(49.5, 543.5, 21.3, 'T1084'),
            at(68.2, 446.6, 29.9, 'Acc. No.'), at(68.2, 541.8, 22.9, 'M9999'),
            at(87.7, 446.6, 15.4, 'O.N.'), at(87.7, 520.3, 44.5, 'WEB-271033'),
            at(122.2, 249.3, 97.0, 'Credit Note'),
            at(258.0, 15.0, 36.2, 'Item Code'), at(258.0, 84.9, 41.3, 'Description'), at(258.0, 387.2, 12.6, 'Qty'),
            at(258.0, 419.3, 18.4, 'Price'), at(258.0, 468.0, 17.3, 'Total'), at(258.0, 533.2, 34.7, 'VAT Code'),
            at(278.2, 15.0, 33.4, '02003383'), at(278.2, 84.9, 181.8, 'COCA COLA CANS 330ML X 24 DRS'),
            at(278.2, 387.2, 6.7, '-1'), at(278.2, 419.3, 4.2, '€'), at(278.2, 423.5, 18.8, '15.14'),
            at(278.2, 468.0, 4.2, '€'), at(278.2, 472.1, 21.3, '-15.14'), at(278.2, 548.5, 4.2, '1'),
            at(297.0, 15.0, 33.4, '03800003'), at(297.0, 84.9, 181.8, 'DRS COCA COLA CANS 330ML X 24 15C PER UNIT DRS'),
            at(297.0, 387.2, 6.7, '-1'), at(297.0, 419.3, 4.2, '€'), at(297.0, 423.5, 18.8, '3.60'),
            at(297.0, 468.0, 4.2, '€'), at(297.0, 472.1, 21.3, '-3.60'), at(297.0, 548.5, 4.2, '3'),
            at(330.0, 15.0, 18.8, 'Code'), at(330.0, 81.3, 22.6, 'VAT %'), at(330.0, 157.3, 23.8, 'Goods'), at(330.0, 236.3, 13.8, 'VAT'),
            at(331.0, 404.5, 21.9, 'NETT:'), at(331.0, 546.8, 4.2, '€'), at(331.0, 551.0, 21.3, '-18.74'),
            at(350.0, 404.5, 15.9, 'VAT:'), at(350.0, 553.5, 4.2, '€'), at(350.0, 557.6, 14.6, vat),
            at(370.0, 404.5, 50.4, 'TOTAL EURO:'), at(370.0, 546.8, 4.2, '€'),
            at(370.0, 551.0, 21.3, String(Math.round((-18.74 + Number(vat)) * 100) / 100)),
        ])
    }

    it('places the VAT on a credit with a header and no table rows', () => {
        const doc = readConatyInvoice(coke())
        expect(doc).toMatchObject({ kind: 'credit', vat: -3.48, payable: -22.22, deposits: -3.6 })
        expect(doc.lines).toHaveLength(1)
        expect(doc.lines[0]).toMatchObject({ vat: -3.48, deposit: -3.6 })
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })

    it('says so when that VAT is not 23% of the taxed lines', () => {
        const doc = readConatyInvoice(coke('-3.00'))
        expect(documentBlocks(doc).join(' ')).toMatch(/VAT on it but no VAT table/)
    })

    it('stops on a deposit line laid out only half as usual', () => {
        const codeOnly = readConatyInvoice(changed(INV_T21351, i => (i.str === 'DRS COCA COLA CANS 330ML X 24 15C PER UNIT DRS' ? { ...i, str: 'COCA COLA TAX' } : undefined)))
        expect(codeOnly.deposits).toBeNull()
        expect(documentBlocks(codeOnly).join(' ')).toMatch(/not laid out as usual/)
        const wordsOnly = readConatyInvoice(changed(INV_T21351, i => (i.str === '03800003' ? { ...i, str: '02003399' } : undefined)))
        expect(documentBlocks(wordsOnly).join(' ')).toMatch(/not laid out as usual/)
    })

    it('needs the supplier\'s own name on the page', () => {
        expect(recognisesConaty(without(INV_T21351, /conaty/))).toBe(false)
    })

    it('stops when a deposit does not match its drink', () => {
        const doc = readConatyInvoice(changed(INV_T21351, i => (i.str === '3.60' && i.y > 372 && i.y < 374 ? { ...i, str: '3.50' } : undefined)))
        expect(doc.deposits).toBeNull()
        expect(documentBlocks(doc).join(' ')).toMatch(/container deposit/)
    })

    it('stops when a deposit line has no drink above it', () => {
        const doc = readConatyInvoice(without(INV_T21351, /^02003383$|^COCA COLA CANS 330ML X 24 DRS$/))
        expect(doc.deposits).toBeNull()
        expect(documentBlocks(doc).length).toBeGreaterThan(0)
    })

    it('stops on a misread figure, line by line', () => {
        const doc = readConatyInvoice(changed(INV_T21351, i => (i.str === '76.32' && i.y < 300 ? { ...i, str: '76.30' } : undefined)))
        expect(doc.checks.lines.ok).toBe(false)
        expect(documentBlocks(doc).join(' ')).toMatch(/Line 2, 03071154/)
    })

    it('stops when the VAT does not match the table', () => {
        const doc = readConatyInvoice(changed(INV_T21351, i => (i.str === '21.28' && i.x > 500 ? { ...i, str: '21.00' } : undefined)))
        expect(doc.checks.ok).toBe(false)
    })
})

describe('the pack, written the Sysco way', () => {
    it.each([
        ['BLANCO NINO PRECUT UNFRIED TORTILLA CHIPS 1KG X 3', '3 X 1KG'],
        ['COCA COLA CANS 330ML X 24 DRS', '24 X 330ML'],
        ['DEEP RIVER ROCK STILL WATER 500ML X 24 DRS', '24 X 500ML'],
        ['FROZEN GUACAMOLE X 500G', '1 X 500G'],
        ['GRATED RED CHEDDAR CHEESE (100%) X 2 KG', '1 X 2KG'],
        ['SWEET POTATO FRIES 10MM X 10KG', '1 X 10KG'],
        ['CHIPOTLE CHILLIES IN ADODO SAUCE 2.8KG', '1 X 2.8KG'],
        ['2.5KG X 6', '6 X 2.5KG'],
        ["BLANCO NINO (15001) 6'' SOFT TORTILLA WRAP X 144", '144'],
        ["AMBIENT 12'' SANTA MARIA TORTILLA WRAP X 100", '100'],
        ['KRAFT NO.1 BIOBOX 26OZ X 450', '450'],
        ['SOMETHING WITH NO SIZE', null],
        ["TORTILLA 6''", null],
    ])('%s is %s', (said, pack) => {
        expect(packOf(said)).toBe(pack)
    })
})

describe('the date', () => {
    it('reads the long form', () => {
        expect(conatyDate('27th November, 2026')).toBe('2026-11-27')
        expect(conatyDate('3rd December, 2026')).toBe('2026-12-03')
        expect(conatyDate('1st January, 2027')).toBe('2027-01-01')
        expect(conatyDate('someday')).toBeNull()
    })
})

describe('only its own documents', () => {
    const henderson = fromRows([
        [107.5, 99, 58.5, '1 Sales Order'],
        [107.5, 166.5, 31.5, 'INVOICE'],
        [239.8, 81, 22.5, 'CASES'], [239.8, 117, 22.5, 'UNITS'], [239.8, 153, 72, 'DEPT DESCRIPTION'],
        [239.8, 292.5, 18, 'SIZE'], [239.8, 346.5, 18, 'CODE'], [239.8, 378, 13.5, 'WSP'],
        [239.8, 418.5, 18, 'DISC'], [239.8, 459, 22.5, 'VALUE'], [239.8, 504, 13.5, 'VAT'],
    ])

    it.each([
        ['T21351', INV_T21351], ['T23971', INV_T23971], ['T1083', CREDIT_T1083],
    ])('knows %s and the others do not', (name, rows) => {
        expect(recognisesConaty(rows)).toBe(true)
        expect(recognisesSysco(rows)).toBe(false)
        expect(recognisesHenderson(rows)).toBe(false)
        expect(readDocument(rows)).toMatchObject({ format: 'conaty', number: name })
    })

    it('does not know a Henderson page', () => {
        expect(recognisesConaty(henderson)).toBe(false)
        expect(readConatyInvoice(henderson)).toBeNull()
    })

    it('is a row in the readers, for the supplier named Conaty', () => {
        const row = READERS.find(r => r.format === 'conaty')
        expect(row.supplier.test('Conaty')).toBe(true)
        expect(row.supplier.test('Henderson Foodservice')).toBe(false)
        expect(row.pricesLooseByItem).toBeFalsy()
    })
})
