import { describe, it, expect } from 'vitest'
import { recognisesHenderson, readHendersonInvoice } from '@/lib/invoiceHenderson'
import { recognisesSysco, readSyscoInvoice } from '@/lib/invoiceSysco'
import { readDocument, documentBlocks, pricesLooseByItem, creditedInvoice } from '@/lib/invoiceImport'

// **Six real documents, as the reader sees them.**
//
// The coordinates are the real ones, read out of the real PDFs by the same
// engine the app uses: [y, x, width, text], y down the page. Henderson's pages
// are a fixed pitch grid, so a description and the pack size beside it arrive
// as one run, and a sales order prints its second block ("PAGE 2") on the same
// sheet, which is why every document has a second heading row and no code under
// it.
//
// **Nothing that identifies the business is in here.** The account number is
// invented and the address, phone and VAT number are left out. Codes,
// descriptions, prices and totals are kept, because the arithmetic is what is
// pinned: the lines add up to the goods, and goods, deposit and VAT add up to
// the invoice total.

function fromRows(rows, page = 1) {
    return rows.map(([y, x, width, str]) => ({ page, str, x, y, width, height: 8 }))
}

const INV_191379 = fromRows([
    [107.5, 67.5, 18, "PAGE"],
    [107.5, 99, 58.5, "1 Sales Order"],
    [107.5, 166.5, 31.5, "INVOICE"],
    [107.5, 229.5, 22.5, "(EUR)"],
    [154.2, 265.5, 90, "ACCOUNT NO. 99900001"],
    [161.9, 265.5, 49.5, "INVOICE NO."],
    [161.9, 355.5, 27, "191379"],
    [177.5, 265.5, 40.5, "YOUR REF."],
    [177.5, 319.5, 40.5, "003491723"],
    [224.2, 67.5, 112.5, "TAX POINT DATE 24/11/2026"],
    [239.8, 81, 22.5, "CASES"],
    [239.8, 117, 22.5, "UNITS"],
    [239.8, 153, 72, "DEPT DESCRIPTION"],
    [239.8, 292.5, 18, "SIZE"],
    [239.8, 346.5, 18, "CODE"],
    [239.8, 378, 13.5, "WSP"],
    [239.8, 418.5, 18, "DISC"],
    [239.8, 459, 22.5, "VALUE"],
    [239.8, 504, 13.5, "VAT"],
    [255.3, 67.5, 72, "Foodservice Main"],
    [263.1, 67.5, 72, "----------------"],
    [270.9, 99, 4.5, "2"],
    [270.9, 157.5, 4.5, "A"],
    [270.9, 175.5, 157.5, "TURTLE BEANS BLACK IN WAT 6 X 2.5KG"],
    [270.9, 342, 27, "623472"],
    [270.9, 396, 22.5, "23.33"],
    [270.9, 481.5, 22.5, "46.66"],
    [270.9, 513, 4.5, "A"],
    [278.7, 99, 4.5, "1"],
    [278.7, 157.5, 4.5, "A"],
    [278.7, 175.5, 72, "RAPESEED OIL BIB"],
    [278.7, 292.5, 31.5, "1 X 20L"],
    [278.7, 342, 27, "445897"],
    [278.7, 396, 22.5, "51.42"],
    [278.7, 481.5, 22.5, "51.42"],
    [278.7, 513, 4.5, "A"],
    [286.4, 99, 4.5, "4"],
    [286.4, 157.5, 4.5, "A"],
    [286.4, 175.5, 103.5, "DRSP WATER STILL VOLVIC"],
    [286.4, 292.5, 76.5, "24 X 500ML 700078"],
    [286.4, 396, 22.5, "12.35"],
    [286.4, 481.5, 22.5, "49.40"],
    [286.4, 513, 4.5, "B"],
    [294.2, 99, 4.5, "3"],
    [294.2, 157.5, 4.5, "A"],
    [294.2, 175.5, 99, "MAYO VEGAN RICH SAUCES"],
    [294.2, 292.5, 40.5, "1 X 10LTR"],
    [294.2, 342, 27, "450217"],
    [294.2, 396, 22.5, "37.36"],
    [294.2, 477, 27, "112.08"],
    [294.2, 513, 4.5, "A"],
    [302.0, 99, 4.5, "1"],
    [302.0, 157.5, 4.5, "A"],
    [302.0, 175.5, 58.5, "JARRITOS LIME"],
    [302.0, 292.5, 76.5, "24 X 370ML 350015"],
    [302.0, 396, 22.5, "44.86"],
    [302.0, 481.5, 22.5, "44.86"],
    [302.0, 513, 4.5, "B"],
    [309.8, 99, 4.5, "2"],
    [309.8, 157.5, 4.5, "A"],
    [309.8, 175.5, 94.5, "DRSP WATER VOLVIC 1.5"],
    [309.8, 292.5, 76.5, "12 X 1.5LT 700080"],
    [309.8, 396, 22.5, "12.61"],
    [309.8, 481.5, 22.5, "25.22"],
    [309.8, 513, 4.5, "B"],
    [317.6, 121.5, 4.5, "2"],
    [317.6, 157.5, 4.5, "A"],
    [317.6, 175.5, 108, "CRSD GREEN MEX TOMATILLO"],
    [317.6, 292.5, 40.5, "6 X 2.8KG"],
    [317.6, 342, 27, "223578"],
    [317.6, 396, 22.5, "10.35"],
    [317.6, 481.5, 22.5, "20.70"],
    [317.6, 513, 4.5, "A"],
    [340.9, 67.5, 81, "Foodservice Frozen"],
    [348.7, 67.5, 81, "------------------"],
    [356.5, 99, 4.5, "1"],
    [356.5, 157.5, 4.5, "F"],
    [356.5, 175.5, 63, "CHURROS STICKS"],
    [356.5, 292.5, 31.5, "2 X 2KG"],
    [356.5, 342, 27, "982466"],
    [356.5, 396, 22.5, "12.97"],
    [356.5, 481.5, 22.5, "12.97"],
    [356.5, 513, 4.5, "A"],
    [379.8, 364.5, 22.5, "GOODS"],
    [379.8, 481.5, 27, "363.31"],
    [387.6, 445.5, 63, "--------------"],
    [395.4, 364.5, 22.5, "TOTAL"],
    [395.4, 481.5, 27, "363.31"],
    [403.2, 445.5, 63, "=============="],
    [418.7, 67.5, 18, "PAGE"],
    [418.7, 99, 58.5, "2 Sales Order"],
    [418.7, 166.5, 31.5, "INVOICE"],
    [418.7, 229.5, 22.5, "(EUR)"],
    [465.4, 265.5, 90, "ACCOUNT NO. 99900001"],
    [473.2, 265.5, 49.5, "INVOICE NO."],
    [473.2, 355.5, 27, "191379"],
    [488.8, 265.5, 40.5, "YOUR REF."],
    [488.8, 319.5, 40.5, "003491723"],
    [535.5, 67.5, 112.5, "TAX POINT DATE 24/11/2026"],
    [551.0, 81, 22.5, "CASES"],
    [551.0, 117, 22.5, "UNITS"],
    [551.0, 153, 72, "DEPT DESCRIPTION"],
    [551.0, 292.5, 18, "SIZE"],
    [551.0, 346.5, 18, "CODE"],
    [551.0, 378, 13.5, "WSP"],
    [551.0, 418.5, 18, "DISC"],
    [551.0, 459, 22.5, "VALUE"],
    [551.0, 504, 13.5, "VAT"],
    [566.6, 67.5, 99, "Deposit Return Scheme:"],
    [574.4, 67.5, 40.5, "Indicator"],
    [574.4, 117, 49.5, "Description"],
    [574.4, 189, 27, "Charge"],
    [574.4, 243, 18, "Unit"],
    [574.4, 283.5, 22.5, "Value"],
    [582.1, 76.5, 4.5, "#"],
    [582.1, 117, 54, "DRS RECHARGE"],
    [582.1, 198, 18, "0.15"],
    [582.1, 252, 9, "96"],
    [582.1, 283.5, 22.5, "14.40"],
    [589.9, 76.5, 4.5, "*"],
    [589.9, 117, 54, "DRS RECHARGE"],
    [589.9, 198, 18, "0.25"],
    [589.9, 252, 9, "24"],
    [589.9, 288, 18, "6.00"],
    [597.7, 265.5, 40.5, "---------"],
    [605.5, 283.5, 22.5, "20.40"],
    [613.3, 265.5, 40.5, "========="],
    [628.8, 108, 13.5, "VAT"],
    [628.8, 162, 13.5, "VAT"],
    [628.8, 193.5, 31.5, "TAXABLE"],
    [628.8, 261, 13.5, "VAT"],
    [628.8, 292.5, 31.5, "INVOICE"],
    [636.6, 103.5, 18, "CODE"],
    [636.6, 157.5, 18, "RATE"],
    [636.6, 202.5, 22.5, "VALUE"],
    [636.6, 252, 22.5, "VALUE"],
    [636.6, 301.5, 22.5, "VALUE"],
    [644.4, 103.5, 4.5, "A"],
    [644.4, 153, 22.5, "0.00%"],
    [644.4, 198, 27, "243.83"],
    [644.4, 256.5, 18, "0.00"],
    [644.4, 297, 27, "243.83"],
    [652.2, 103.5, 4.5, "B"],
    [652.2, 148.5, 27, "20.00%"],
    [652.2, 198, 27, "119.48"],
    [652.2, 256.5, 18, "0.00"],
    [652.2, 297, 27, "119.48"],
    [660.0, 180, 144, "---------- ---------- ----------"],
    [667.7, 103.5, 22.5, "TOTAL"],
    [667.7, 198, 27, "363.31"],
    [667.7, 256.5, 18, "0.00"],
    [667.7, 297, 27, "363.31"],
    [675.5, 180, 144, "========== ========== =========="],
    [691.1, 337.5, 58.5, "TAXABLE TOTAL"],
    [691.1, 481.5, 27, "363.31"],
    [698.9, 355.5, 40.5, "DRS TOTAL"],
    [698.9, 486, 22.5, "20.40"],
    [706.6, 355.5, 40.5, "VAT TOTAL"],
    [706.6, 490.5, 18, "0.00"],
    [714.4, 445.5, 63, "--------------"],
    [722.2, 337.5, 58.5, "INVOICE TOTAL"],
    [722.2, 481.5, 27, "383.71"],
])
const INV_140652 = fromRows([
    [107.5, 67.5, 18, "PAGE"],
    [107.5, 99, 58.5, "1 Sales Order"],
    [107.5, 166.5, 31.5, "INVOICE"],
    [107.5, 229.5, 22.5, "(EUR)"],
    [154.2, 265.5, 90, "ACCOUNT NO. 99900001"],
    [161.9, 265.5, 49.5, "INVOICE NO."],
    [161.9, 355.5, 27, "140652"],
    [169.7, 355.5, 27, "526982"],
    [177.5, 265.5, 40.5, "YOUR REF."],
    [177.5, 319.5, 40.5, "003366139"],
    [224.2, 67.5, 112.5, "TAX POINT DATE 02/11/2026"],
    [239.8, 81, 22.5, "CASES"],
    [239.8, 117, 22.5, "UNITS"],
    [239.8, 153, 72, "DEPT DESCRIPTION"],
    [239.8, 292.5, 18, "SIZE"],
    [239.8, 346.5, 18, "CODE"],
    [239.8, 378, 13.5, "WSP"],
    [239.8, 418.5, 18, "DISC"],
    [239.8, 459, 22.5, "VALUE"],
    [239.8, 504, 13.5, "VAT"],
    [255.3, 67.5, 72, "Foodservice Main"],
    [263.1, 67.5, 72, "----------------"],
    [270.9, 99, 4.5, "1"],
    [270.9, 157.5, 4.5, "A"],
    [270.9, 175.5, 72, "RAPESEED OIL BIB"],
    [270.9, 292.5, 31.5, "1 X 20L"],
    [270.9, 342, 27, "445897"],
    [270.9, 396, 22.5, "50.59"],
    [270.9, 481.5, 22.5, "50.59"],
    [270.9, 513, 4.5, "A"],
    [278.7, 121.5, 4.5, "3"],
    [278.7, 157.5, 4.5, "A"],
    [278.7, 175.5, 99, "SKD JALAPENOS IN ADOBO"],
    [278.7, 292.5, 40.5, "6 X 2.8KG"],
    [278.7, 342, 27, "000098"],
    [278.7, 396, 22.5, "16.25"],
    [278.7, 481.5, 22.5, "48.75"],
    [278.7, 513, 4.5, "A"],
    [286.4, 121.5, 4.5, "4"],
    [286.4, 157.5, 4.5, "A"],
    [286.4, 175.5, 108, "CRSD GREEN MEX TOMATILLO"],
    [286.4, 292.5, 40.5, "6 X 2.8KG"],
    [286.4, 342, 27, "223578"],
    [286.4, 396, 22.5, "10.35"],
    [286.4, 481.5, 22.5, "41.40"],
    [286.4, 513, 4.5, "A"],
    [294.2, 99, 4.5, "2"],
    [294.2, 157.5, 4.5, "A"],
    [294.2, 175.5, 157.5, "TURTLE BEANS BLACK IN WAT 6 X 2.5KG"],
    [294.2, 342, 27, "623472"],
    [294.2, 396, 22.5, "23.33"],
    [294.2, 481.5, 22.5, "46.66"],
    [294.2, 513, 4.5, "A"],
    [302.0, 99, 4.5, "1"],
    [302.0, 157.5, 4.5, "A"],
    [302.0, 175.5, 81, "JARRITOS PINEAPPLE"],
    [302.0, 292.5, 76.5, "24 X 370ML 350019"],
    [302.0, 396, 22.5, "44.86"],
    [302.0, 481.5, 22.5, "44.86"],
    [302.0, 513, 4.5, "B"],
    [309.8, 67.5, 81, "Foodservice Frozen"],
    [317.6, 67.5, 81, "------------------"],
    [325.4, 99, 4.5, "1"],
    [325.4, 157.5, 4.5, "F"],
    [325.4, 175.5, 63, "CHURROS STICKS"],
    [325.4, 292.5, 31.5, "2 X 2KG"],
    [325.4, 342, 27, "982466"],
    [325.4, 396, 22.5, "12.97"],
    [325.4, 481.5, 22.5, "12.97"],
    [325.4, 513, 4.5, "A"],
    [348.7, 364.5, 22.5, "GOODS"],
    [348.7, 481.5, 27, "245.23"],
    [356.5, 445.5, 63, "--------------"],
    [364.3, 364.5, 22.5, "TOTAL"],
    [364.3, 481.5, 27, "245.23"],
    [372.0, 445.5, 63, "=============="],
    [387.6, 108, 13.5, "VAT"],
    [387.6, 162, 13.5, "VAT"],
    [387.6, 193.5, 31.5, "TAXABLE"],
    [387.6, 261, 13.5, "VAT"],
    [387.6, 292.5, 31.5, "INVOICE"],
    [395.4, 103.5, 18, "CODE"],
    [395.4, 157.5, 18, "RATE"],
    [395.4, 202.5, 22.5, "VALUE"],
    [395.4, 252, 22.5, "VALUE"],
    [395.4, 301.5, 22.5, "VALUE"],
    [403.2, 103.5, 4.5, "A"],
    [403.2, 153, 22.5, "0.00%"],
    [403.2, 198, 27, "200.37"],
    [403.2, 256.5, 18, "0.00"],
    [403.2, 297, 27, "200.37"],
    [410.9, 103.5, 4.5, "B"],
    [410.9, 148.5, 27, "20.00%"],
    [410.9, 202.5, 22.5, "44.86"],
    [410.9, 256.5, 18, "0.00"],
    [410.9, 301.5, 22.5, "44.86"],
    [418.7, 180, 144, "---------- ---------- ----------"],
    [426.5, 103.5, 22.5, "TOTAL"],
    [426.5, 198, 27, "245.23"],
    [426.5, 256.5, 18, "0.00"],
    [426.5, 297, 27, "245.23"],
    [434.3, 180, 144, "========== ========== =========="],
    [442.1, 67.5, 18, "PAGE"],
    [442.1, 99, 58.5, "2 Sales Order"],
    [442.1, 166.5, 31.5, "INVOICE"],
    [442.1, 229.5, 22.5, "(EUR)"],
    [488.8, 265.5, 90, "ACCOUNT NO. 99900001"],
    [496.5, 265.5, 49.5, "INVOICE NO."],
    [496.5, 355.5, 27, "140652"],
    [504.3, 355.5, 27, "526982"],
    [512.1, 265.5, 40.5, "YOUR REF."],
    [512.1, 319.5, 40.5, "003366139"],
    [558.8, 67.5, 112.5, "TAX POINT DATE 02/11/2026"],
    [574.4, 81, 22.5, "CASES"],
    [574.4, 117, 22.5, "UNITS"],
    [574.4, 153, 72, "DEPT DESCRIPTION"],
    [574.4, 292.5, 18, "SIZE"],
    [574.4, 346.5, 18, "CODE"],
    [574.4, 378, 13.5, "WSP"],
    [574.4, 418.5, 18, "DISC"],
    [574.4, 459, 22.5, "VALUE"],
    [574.4, 504, 13.5, "VAT"],
    [589.9, 337.5, 58.5, "TAXABLE TOTAL"],
    [589.9, 481.5, 27, "245.23"],
    [597.7, 355.5, 40.5, "VAT TOTAL"],
    [597.7, 490.5, 18, "0.00"],
    [605.5, 445.5, 63, "--------------"],
    [613.3, 337.5, 58.5, "INVOICE TOTAL"],
    [613.3, 481.5, 27, "245.23"],
])
const INV_153603 = fromRows([
    [107.5, 67.5, 18, "PAGE"],
    [107.5, 99, 58.5, "1 Sales Order"],
    [107.5, 166.5, 31.5, "INVOICE"],
    [107.5, 229.5, 22.5, "(EUR)"],
    [154.2, 265.5, 90, "ACCOUNT NO. 99900001"],
    [161.9, 265.5, 49.5, "INVOICE NO."],
    [161.9, 355.5, 27, "153603"],
    [169.7, 355.5, 27, "554616"],
    [177.5, 265.5, 40.5, "YOUR REF."],
    [177.5, 319.5, 40.5, "003399229"],
    [224.2, 67.5, 112.5, "TAX POINT DATE 08/11/2026"],
    [239.8, 81, 22.5, "CASES"],
    [239.8, 117, 22.5, "UNITS"],
    [239.8, 153, 72, "DEPT DESCRIPTION"],
    [239.8, 292.5, 18, "SIZE"],
    [239.8, 346.5, 18, "CODE"],
    [239.8, 378, 13.5, "WSP"],
    [239.8, 418.5, 18, "DISC"],
    [239.8, 459, 22.5, "VALUE"],
    [239.8, 504, 13.5, "VAT"],
    [255.3, 67.5, 72, "Foodservice Main"],
    [263.1, 67.5, 72, "----------------"],
    [270.9, 99, 4.5, "6"],
    [270.9, 157.5, 4.5, "A"],
    [270.9, 175.5, 157.5, "TURTLE BEANS BLACK IN WAT 6 X 2.5KG"],
    [270.9, 342, 27, "623472"],
    [270.9, 396, 22.5, "23.33"],
    [270.9, 477, 27, "139.98"],
    [270.9, 513, 4.5, "A"],
    [278.7, 99, 4.5, "1"],
    [278.7, 157.5, 4.5, "A"],
    [278.7, 175.5, 99, "SKD JALAPENOS IN ADOBO"],
    [278.7, 292.5, 40.5, "6 X 2.8KG"],
    [278.7, 342, 27, "000098"],
    [278.7, 396, 22.5, "97.51"],
    [278.7, 481.5, 22.5, "97.51"],
    [278.7, 513, 4.5, "A"],
    [286.4, 99, 4.5, "1"],
    [286.4, 157.5, 4.5, "A"],
    [286.4, 175.5, 108, "CRSD GREEN MEX TOMATILLO"],
    [286.4, 292.5, 40.5, "6 X 2.8KG"],
    [286.4, 342, 27, "223578"],
    [286.4, 396, 22.5, "62.10"],
    [286.4, 481.5, 22.5, "62.10"],
    [286.4, 513, 4.5, "A"],
    [294.2, 99, 4.5, "2"],
    [294.2, 157.5, 4.5, "A"],
    [294.2, 175.5, 72, "RAPESEED OIL BIB"],
    [294.2, 292.5, 31.5, "1 X 20L"],
    [294.2, 342, 27, "445897"],
    [294.2, 396, 22.5, "51.42"],
    [294.2, 477, 27, "102.84"],
    [294.2, 513, 4.5, "A"],
    [302.0, 99, 4.5, "5"],
    [302.0, 157.5, 4.5, "A"],
    [302.0, 175.5, 99, "MAYO VEGAN RICH SAUCES"],
    [302.0, 292.5, 40.5, "1 X 10LTR"],
    [302.0, 342, 27, "450217"],
    [302.0, 396, 22.5, "37.36"],
    [302.0, 477, 27, "186.80"],
    [302.0, 513, 4.5, "A"],
    [309.8, 99, 4.5, "2"],
    [309.8, 157.5, 4.5, "A"],
    [309.8, 175.5, 94.5, "DRSP WATER VOLVIC 1.5"],
    [309.8, 292.5, 76.5, "12 X 1.5LT 700080"],
    [309.8, 396, 22.5, "12.61"],
    [309.8, 481.5, 22.5, "25.22"],
    [309.8, 513, 4.5, "B"],
    [317.6, 99, 4.5, "1"],
    [317.6, 157.5, 4.5, "A"],
    [317.6, 175.5, 63, "JARRITOS MANGO"],
    [317.6, 292.5, 76.5, "24 X 370ML 350017"],
    [317.6, 396, 22.5, "42.76"],
    [317.6, 481.5, 22.5, "42.76"],
    [317.6, 513, 4.5, "B"],
    [325.4, 99, 4.5, "1"],
    [325.4, 157.5, 4.5, "A"],
    [325.4, 175.5, 63, "JARRITOS GUAVA"],
    [325.4, 292.5, 76.5, "24 X 370ML 350024"],
    [325.4, 396, 22.5, "42.76"],
    [325.4, 481.5, 22.5, "42.76"],
    [325.4, 513, 4.5, "B"],
    [333.1, 99, 4.5, "1"],
    [333.1, 157.5, 4.5, "A"],
    [333.1, 175.5, 135, "STIR IT UP PROMOTION EURO EACH"],
    [333.1, 342, 27, "998878"],
    [333.1, 400.5, 18, "0.00"],
    [333.1, 486, 18, "0.00"],
    [333.1, 513, 4.5, "A"],
    [356.5, 67.5, 81, "Foodservice Frozen"],
    [364.3, 67.5, 81, "------------------"],
    [372.0, 99, 4.5, "2"],
    [372.0, 157.5, 4.5, "F"],
    [372.0, 175.5, 63, "CHURROS STICKS"],
    [372.0, 292.5, 31.5, "2 X 2KG"],
    [372.0, 342, 27, "982466"],
    [372.0, 396, 22.5, "12.97"],
    [372.0, 481.5, 22.5, "25.94"],
    [372.0, 513, 4.5, "A"],
    [395.4, 364.5, 22.5, "GOODS"],
    [395.4, 481.5, 27, "725.91"],
    [403.2, 445.5, 63, "--------------"],
    [410.9, 364.5, 22.5, "TOTAL"],
    [410.9, 481.5, 27, "725.91"],
    [418.7, 445.5, 63, "=============="],
    [434.3, 67.5, 18, "PAGE"],
    [434.3, 99, 58.5, "2 Sales Order"],
    [434.3, 166.5, 31.5, "INVOICE"],
    [434.3, 229.5, 22.5, "(EUR)"],
    [481.0, 265.5, 90, "ACCOUNT NO. 99900001"],
    [488.8, 265.5, 49.5, "INVOICE NO."],
    [488.8, 355.5, 27, "153603"],
    [496.5, 355.5, 27, "554616"],
    [504.3, 265.5, 40.5, "YOUR REF."],
    [504.3, 319.5, 40.5, "003399229"],
    [551.0, 67.5, 112.5, "TAX POINT DATE 08/11/2026"],
    [566.6, 81, 22.5, "CASES"],
    [566.6, 117, 22.5, "UNITS"],
    [566.6, 153, 72, "DEPT DESCRIPTION"],
    [566.6, 292.5, 18, "SIZE"],
    [566.6, 346.5, 18, "CODE"],
    [566.6, 378, 13.5, "WSP"],
    [566.6, 418.5, 18, "DISC"],
    [566.6, 459, 22.5, "VALUE"],
    [566.6, 504, 13.5, "VAT"],
    [582.1, 67.5, 99, "Deposit Return Scheme:"],
    [589.9, 67.5, 40.5, "Indicator"],
    [589.9, 117, 49.5, "Description"],
    [589.9, 189, 27, "Charge"],
    [589.9, 243, 18, "Unit"],
    [589.9, 283.5, 22.5, "Value"],
    [597.7, 76.5, 4.5, "*"],
    [597.7, 117, 54, "DRS RECHARGE"],
    [597.7, 198, 18, "0.25"],
    [597.7, 252, 9, "24"],
    [597.7, 288, 18, "6.00"],
    [605.5, 265.5, 40.5, "---------"],
    [613.3, 288, 18, "6.00"],
    [621.0, 265.5, 40.5, "========="],
    [636.6, 108, 13.5, "VAT"],
    [636.6, 162, 13.5, "VAT"],
    [636.6, 193.5, 31.5, "TAXABLE"],
    [636.6, 261, 13.5, "VAT"],
    [636.6, 292.5, 31.5, "INVOICE"],
    [644.4, 103.5, 18, "CODE"],
    [644.4, 157.5, 18, "RATE"],
    [644.4, 202.5, 22.5, "VALUE"],
    [644.4, 252, 22.5, "VALUE"],
    [644.4, 301.5, 22.5, "VALUE"],
    [652.2, 103.5, 4.5, "A"],
    [652.2, 153, 22.5, "0.00%"],
    [652.2, 198, 27, "615.17"],
    [652.2, 256.5, 18, "0.00"],
    [652.2, 297, 27, "615.17"],
    [660.0, 103.5, 4.5, "B"],
    [660.0, 148.5, 27, "20.00%"],
    [660.0, 198, 27, "110.74"],
    [660.0, 256.5, 18, "0.00"],
    [660.0, 297, 27, "110.74"],
    [667.7, 180, 144, "---------- ---------- ----------"],
    [675.5, 103.5, 22.5, "TOTAL"],
    [675.5, 198, 27, "725.91"],
    [675.5, 256.5, 18, "0.00"],
    [675.5, 297, 27, "725.91"],
    [683.3, 180, 144, "========== ========== =========="],
    [698.9, 337.5, 58.5, "TAXABLE TOTAL"],
    [698.9, 481.5, 27, "725.91"],
    [706.6, 355.5, 40.5, "DRS TOTAL"],
    [706.6, 490.5, 18, "6.00"],
    [714.4, 355.5, 40.5, "VAT TOTAL"],
    [714.4, 490.5, 18, "0.00"],
    [722.2, 445.5, 63, "--------------"],
    [730.0, 337.5, 58.5, "INVOICE TOTAL"],
    [730.0, 481.5, 27, "731.91"],
])
const CREDIT_207302 = fromRows([
    [107.5, 67.5, 18, "PAGE"],
    [107.5, 99, 58.5, "1 Sales Order"],
    [107.5, 166.5, 27, "CREDIT"],
    [154.2, 265.5, 90, "ACCOUNT NO. 99900001"],
    [161.9, 265.5, 49.5, "INVOICE NO."],
    [161.9, 355.5, 27, "207302"],
    [177.5, 265.5, 40.5, "YOUR REF."],
    [177.5, 319.5, 40.5, "003491723"],
    [224.2, 67.5, 112.5, "TAX POINT DATE 01/12/2026"],
    [239.8, 81, 22.5, "CASES"],
    [239.8, 117, 22.5, "UNITS"],
    [239.8, 153, 72, "DEPT DESCRIPTION"],
    [239.8, 292.5, 18, "SIZE"],
    [239.8, 346.5, 18, "CODE"],
    [239.8, 400.5, 13.5, "WSP"],
    [239.8, 432, 18, "DISC"],
    [239.8, 477, 58.5, "VALUE VAT DRS"],
    [255.3, 126, 220.5, "*** CREDIT AGAINST INVOICE 191379 ON 01/12/26 ***"],
    [263.1, 67.5, 72, "Foodservice Main"],
    [270.9, 67.5, 72, "----------------"],
    [278.7, 94.5, 9, "-2"],
    [278.7, 175.5, 99, "MAYO VEGAN RICH SAUCES"],
    [278.7, 292.5, 40.5, "1 X 10LTR"],
    [278.7, 342, 27, "450217"],
    [278.7, 391.5, 22.5, "37.36"],
    [278.7, 472.5, 27, "-74.72"],
    [278.7, 508.5, 4.5, "A"],
    [286.4, 94.5, 9, "-1"],
    [286.4, 175.5, 58.5, "JARRITOS LIME"],
    [286.4, 292.5, 76.5, "24 X 370ML 350015"],
    [286.4, 391.5, 22.5, "44.86"],
    [286.4, 472.5, 27, "-44.86"],
    [286.4, 508.5, 4.5, "B"],
    [309.8, 364.5, 22.5, "GOODS"],
    [309.8, 477, 31.5, "-119.58"],
    [317.6, 445.5, 63, "--------------"],
    [325.4, 364.5, 22.5, "TOTAL"],
    [325.4, 477, 31.5, "-119.58"],
    [333.1, 445.5, 63, "=============="],
    [348.7, 108, 13.5, "VAT"],
    [348.7, 162, 13.5, "VAT"],
    [348.7, 193.5, 31.5, "TAXABLE"],
    [348.7, 261, 13.5, "VAT"],
    [348.7, 292.5, 31.5, "INVOICE"],
    [356.5, 103.5, 18, "CODE"],
    [356.5, 157.5, 18, "RATE"],
    [356.5, 202.5, 22.5, "VALUE"],
    [356.5, 252, 22.5, "VALUE"],
    [356.5, 301.5, 22.5, "VALUE"],
    [364.3, 103.5, 4.5, "A"],
    [364.3, 153, 22.5, "0.00%"],
    [364.3, 198, 27, "-74.72"],
    [364.3, 256.5, 18, "0.00"],
    [364.3, 297, 27, "-74.72"],
    [372.0, 103.5, 4.5, "B"],
    [372.0, 148.5, 27, "20.00%"],
    [372.0, 198, 27, "-44.86"],
    [372.0, 256.5, 18, "0.00"],
    [372.0, 297, 27, "-44.86"],
    [379.8, 180, 144, "---------- ---------- ----------"],
    [387.6, 103.5, 22.5, "TOTAL"],
    [387.6, 193.5, 31.5, "-119.58"],
    [387.6, 256.5, 18, "0.00"],
    [387.6, 292.5, 31.5, "-119.58"],
    [395.4, 180, 144, "========== ========== =========="],
    [410.9, 337.5, 58.5, "TAXABLE TOTAL"],
    [410.9, 477, 31.5, "-119.58"],
    [418.7, 355.5, 40.5, "VAT TOTAL"],
    [418.7, 490.5, 18, "0.00"],
    [426.5, 445.5, 63, "--------------"],
    [434.3, 337.5, 58.5, "INVOICE TOTAL"],
    [434.3, 477, 31.5, "-119.58"],
])

const CREDIT_33013 = fromRows([
    [107.5, 67.5, 18, "PAGE"],
    [107.5, 99, 58.5, "1 Sales Order"],
    [107.5, 166.5, 27, "CREDIT"],
    [154.2, 265.5, 90, "ACCOUNT NO. 99900001"],
    [161.9, 265.5, 49.5, "INVOICE NO."],
    [161.9, 360, 22.5, "33013"],
    [177.5, 265.5, 40.5, "YOUR REF."],
    [177.5, 319.5, 40.5, "003043744"],
    [224.2, 67.5, 112.5, "TAX POINT DATE 14/09/2026"],
    [239.8, 81, 22.5, "CASES"],
    [239.8, 117, 22.5, "UNITS"],
    [239.8, 153, 72, "DEPT DESCRIPTION"],
    [239.8, 292.5, 18, "SIZE"],
    [239.8, 346.5, 18, "CODE"],
    [239.8, 400.5, 13.5, "WSP"],
    [239.8, 432, 18, "DISC"],
    [239.8, 477, 58.5, "VALUE VAT DRS"],
    [255.3, 126, 117, "*** CREDIT AGAINST INVOICE"],
    [255.3, 256.5, 90, "2087 ON 14/09/26 ***"],
    [263.1, 67.5, 72, "Foodservice Main"],
    [270.9, 67.5, 72, "----------------"],
    [278.7, 94.5, 9, "-2"],
    [278.7, 117, 9, "-2"],
    [278.7, 175.5, 157.5, "TURTLE BEANS BLACK IN WAT 6 X 2.5KG"],
    [278.7, 342, 27, "623472"],
    [278.7, 391.5, 22.5, "52.50"],
    [278.7, 472.5, 27, "-52.50"],
    [278.7, 508.5, 4.5, "A"],
    [286.4, 117, 9, "-2"],
    [286.4, 175.5, 108, "CRSD GREEN MEX TOMATILLO"],
    [286.4, 292.5, 40.5, "6 X 2.8KG"],
    [286.4, 342, 27, "223578"],
    [286.4, 391.5, 22.5, "20.42"],
    [286.4, 472.5, 27, "-20.42"],
    [286.4, 508.5, 4.5, "A"],
    [309.8, 364.5, 22.5, "GOODS"],
    [309.8, 481.5, 27, "-72.92"],
    [364.3, 103.5, 4.5, "A"],
    [364.3, 153, 22.5, "0.00%"],
    [364.3, 198, 27, "-72.92"],
    [364.3, 256.5, 18, "0.00"],
    [364.3, 297, 27, "-72.92"],
    [403.2, 337.5, 58.5, "TAXABLE TOTAL"],
    [403.2, 481.5, 27, "-72.92"],
    [410.9, 355.5, 40.5, "VAT TOTAL"],
    [410.9, 490.5, 18, "0.00"],
    [426.5, 337.5, 58.5, "INVOICE TOTAL"],
    [426.5, 481.5, 27, "-72.92"],
])
const CREDIT_517310 = fromRows([
    [107.5, 67.5, 18, "PAGE"],
    [107.5, 99, 58.5, "1 Sales Order"],
    [107.5, 166.5, 27, "CREDIT"],
    [154.2, 265.5, 90, "ACCOUNT NO. 99900001"],
    [161.9, 265.5, 49.5, "INVOICE NO."],
    [161.9, 355.5, 27, "517310"],
    [177.5, 265.5, 40.5, "YOUR REF."],
    [177.5, 319.5, 40.5, "002054676"],
    [224.2, 67.5, 112.5, "TAX POINT DATE 17/02/2026"],
    [239.8, 81, 22.5, "CASES"],
    [239.8, 117, 22.5, "UNITS"],
    [239.8, 153, 72, "DEPT DESCRIPTION"],
    [239.8, 292.5, 18, "SIZE"],
    [239.8, 346.5, 18, "CODE"],
    [239.8, 400.5, 13.5, "WSP"],
    [239.8, 432, 18, "DISC"],
    [239.8, 477, 58.5, "VALUE VAT DRS"],
    [255.3, 126, 220.5, "*** CREDIT AGAINST INVOICE 511575 ON 17/02/26 ***"],
    [263.1, 67.5, 72, "Foodservice Main"],
    [270.9, 67.5, 72, "----------------"],
    [278.7, 94.5, 9, "-1"],
    [278.7, 175.5, 108, "DRSP COCA COLA ZERO CANS"],
    [278.7, 292.5, 76.5, "24 X 330ML 700035"],
    [278.7, 391.5, 22.5, "18.30"],
    [278.7, 472.5, 27, "-18.30"],
    [278.7, 508.5, 4.5, "B"],
    [278.7, 526.5, 4.5, "#"],
    [309.8, 364.5, 22.5, "GOODS"],
    [309.8, 481.5, 27, "-18.30"],
    [348.7, 67.5, 99, "Deposit Return Scheme:"],
    [356.5, 67.5, 40.5, "Indicator"],
    [356.5, 117, 49.5, "Description"],
    [356.5, 189, 27, "Charge"],
    [356.5, 243, 18, "Unit"],
    [356.5, 283.5, 22.5, "Value"],
    [364.3, 76.5, 4.5, "#"],
    [364.3, 117, 54, "DRS RECHARGE"],
    [364.3, 198, 18, "0.15"],
    [364.3, 247.5, 13.5, "-24"],
    [364.3, 283.5, 22.5, "-3.60"],
    [379.8, 283.5, 22.5, "-3.60"],
    [418.7, 103.5, 4.5, "B"],
    [418.7, 148.5, 27, "20.00%"],
    [418.7, 198, 27, "-18.30"],
    [418.7, 256.5, 18, "0.00"],
    [418.7, 297, 27, "-18.30"],
    [457.6, 337.5, 58.5, "TAXABLE TOTAL"],
    [457.6, 481.5, 27, "-18.30"],
    [465.4, 355.5, 40.5, "DRS TOTAL"],
    [465.4, 486, 22.5, "-3.60"],
    [473.2, 355.5, 40.5, "VAT TOTAL"],
    [473.2, 490.5, 18, "0.00"],
    [488.8, 337.5, 58.5, "INVOICE TOTAL"],
    [488.8, 481.5, 27, "-21.90"],
])

// An item with something changed, for the awkward cases: the function gives a
// replacement item, or a list of them, or nothing to keep it as it is.
function changed(items, fn) {
    return items.flatMap(i => {
        const out = fn(i)
        return out === undefined ? [i] : [].concat(out)
    })
}
const without = (items, pattern) => items.filter(i => !pattern.test(i.str))
const item = (y, x, width, str) => ({ page: 1, str, x, y, width, height: 8 })

describe('knowing whose paper it is', () => {
    it('knows its own invoices and credits', () => {
        expect(recognisesHenderson(INV_191379)).toBe(true)
        expect(recognisesHenderson(CREDIT_207302)).toBe(true)
    })

    // Sysco's heading row says PACK SIZE and Henderson's says SIZE, and the
    // two readers must never read each other's paper.
    it('is not one for Sysco, and Sysco is not one for it', () => {
        const syscoHeads = fromRows([
            [275, 35, 24, 'CODE'], [275, 146, 52, 'DESCRIPTION'], [275, 290, 39, 'PACK SIZE'],
            [279, 346, 16, 'CASE'], [279, 370, 12, 'UNIT'], [275, 410, 23, 'PRICE'], [275, 505, 26, 'VALUE'],
        ])
        expect(recognisesSysco(syscoHeads)).toBe(true)
        expect(recognisesHenderson(syscoHeads)).toBe(false)
        expect(readHendersonInvoice(syscoHeads)).toBeNull()
        expect(recognisesSysco(INV_191379)).toBe(false)
        expect(readSyscoInvoice(INV_191379)).toBeNull()
    })

    it('is nothing at all for a letter from the bank', () => {
        expect(readHendersonInvoice(fromRows([[100, 40, 90, 'A letter from the bank']]))).toBeNull()
    })

    it('is the one the import picks, and Sysco is not priced per item', () => {
        expect(readDocument(INV_191379).format).toBe('henderson')
        expect(pricesLooseByItem('Henderson Group')).toBe(true)
    })
})

describe('invoice 191379, deposits on two drinks', () => {
    const doc = readHendersonInvoice(INV_191379)

    it('reads the header', () => {
        expect(doc).toMatchObject({
            format: 'henderson', kind: 'invoice', number: '191379', date: '2026-11-24',
            accountNo: '99900001', orderReference: null, yourRef: '003491723',
        })
    })

    it('reads all eight lines from the first block and none from the second', () => {
        expect(doc.lines).toHaveLength(8)
        expect(doc.lines.map(l => l.code)).toEqual([
            '623472', '445897', '700078', '450217', '350015', '700080', '223578', '982466',
        ])
    })

    // The description and the pack arrive as one run, and a pack and a code as
    // another. Both are split on the grid.
    it('splits a merged description from its pack, and a pack from its code', () => {
        expect(doc.lines[0]).toMatchObject({
            description: 'TURTLE BEANS BLACK IN WAT', pack_size: '6 X 2.5KG', cases: 2, units: 0,
            price_per_case: 23.33, value: 46.66, vat_code: 'A', storage: 'ambient',
        })
        expect(doc.lines[2]).toMatchObject({ description: 'DRSP WATER STILL VOLVIC', pack_size: '24 X 500ML', code: '700078' })
        expect(doc.lines[7]).toMatchObject({ description: 'CHURROS STICKS', storage: 'frozen' })
    })

    it('puts a deposit on the drinks that carry one, 0.15 up to half a litre and 0.25 above', () => {
        expect(doc.lines[2].deposit).toBe(14.4)
        expect(doc.lines[5].deposit).toBe(6)
        expect(doc.lines.filter(l => l.deposit).length).toBe(2)
        expect(doc.deposits).toBe(20.4)
    })

    it('adds up to the invoice', () => {
        expect(doc).toMatchObject({ vat: 0, payable: 383.71 })
        expect(doc.checks.values).toMatchObject({ expected: 363.31, got: 363.31, ok: true })
        expect(doc.checks.payable.ok).toBe(true)
        expect(doc.checks.lines.ok).toBe(true)
        expect(doc.checks.cases).toBeUndefined()
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })
})

// A UNITS line is a tin of the case, priced per tin.
describe('invoice 140652, tins by the unit', () => {
    const doc = readHendersonInvoice(INV_140652)
    const by = code => doc.lines.find(l => l.code === code)

    it('prices the case from the tin and keeps the value printed', () => {
        expect(by('000098')).toMatchObject({
            cases: 0, units: 3, items: 6, price_per_case: 97.5, value: 48.75, pack_size: '6 X 2.8KG',
        })
        expect(by('223578')).toMatchObject({ cases: 0, units: 4, items: 6, price_per_case: 62.1, value: 41.4 })
    })

    it('leaves a whole case at the price as printed, with no items', () => {
        expect(by('445897')).toMatchObject({ cases: 1, units: 0, price_per_case: 50.59 })
        expect(by('445897').items).toBeUndefined()
    })

    it('keeps the leading zeros of a code', () => {
        expect(by('000098')).toBeTruthy()
    })

    it('has no deposit and reads clean', () => {
        expect(doc.lines).toHaveLength(6)
        expect(doc).toMatchObject({ deposits: 0, payable: 245.23 })
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })
})

describe('invoice 153603, with the promotion line', () => {
    const doc = readHendersonInvoice(INV_153603)

    it('keeps the line that costs nothing', () => {
        const promo = doc.lines.find(l => l.code === '998878')
        expect(promo).toMatchObject({
            description: 'STIR IT UP PROMOTION EURO', cases: 1, price_per_case: 0, value: 0, pack_size: 'EACH',
        })
        expect(doc.lines).toHaveLength(10)
    })

    it('reads the jalapenos by the case this time, at the printed case price', () => {
        const tins = doc.lines.find(l => l.code === '000098')
        expect(tins).toMatchObject({ cases: 1, units: 0, price_per_case: 97.51 })
        expect(tins.items).toBeUndefined()
    })

    it('has the six euro deposit on the one litre and a half water', () => {
        expect(doc.deposits).toBe(6)
        expect(doc.lines.find(l => l.code === '700080').deposit).toBe(6)
        expect(doc).toMatchObject({ payable: 731.91 })
        expect(doc.checks.ok).toBe(true)
    })
})

describe('credit 207302', () => {
    const doc = readHendersonInvoice(CREDIT_207302)

    // The credit's headings sit further right than an invoice's, so the columns
    // are read from its own heading row.
    it('is a credit against the invoice it names', () => {
        expect(doc).toMatchObject({
            kind: 'credit', number: '207302', date: '2026-12-01', orderReference: '191379',
            payable: -119.58, deposits: 0, vat: 0,
        })
    })

    it('reads its lines from its own columns', () => {
        expect(doc.lines).toHaveLength(2)
        expect(doc.lines[0]).toMatchObject({
            code: '450217', cases: -2, price_per_case: 37.36, value: -74.72, vat_code: 'A', storage: 'ambient',
        })
        expect(doc.lines[1]).toMatchObject({ code: '350015', cases: -1, value: -44.86, vat_code: 'B' })
    })

    it('adds up and goes in with nothing to say against it', () => {
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })
})

describe('numbers', () => {
    it('drops the leading zeros of a document number and a credited invoice, not of a code', () => {
        const zeros = changed(CREDIT_207302, i => {
            if (i.str === '207302') return item(i.y, i.x - 9, 36, '0000207302')
            if (i.str.startsWith('*** CREDIT')) return { ...i, width: i.width + 9, str: i.str.replace('191379', '0191379') }
            return undefined
        })
        const doc = readHendersonInvoice(zeros)
        expect(doc.number).toBe('207302')
        expect(doc.orderReference).toBe('191379')
    })
})

describe('what it will not guess at', () => {
    it('stops on a discount, in its own words', () => {
        const rows = [...INV_191379, item(270.9, 441, 22.5, '5.00')]
        const doc = readHendersonInvoice(rows)
        expect(doc.blocks.join(' ')).toMatch(/discount.*not been seen on a Henderson invoice yet/)
        expect(documentBlocks(doc).length).toBeGreaterThan(0)
    })

    it('stops on a line with both cases and units', () => {
        const rows = [...INV_191379, item(270.9, 121.5, 4.5, '1')]
        const doc = readHendersonInvoice(rows)
        expect(doc.blocks.join(' ')).toMatch(/both cases and units/)
    })

    it('stops when the deposit on the drinks is not what the DRS TOTAL says', () => {
        const rows = changed(INV_191379, i => (i.str === '20.40' && i.y === 698.9 ? { ...i, str: '20.55' } : undefined))
        const doc = readHendersonInvoice(rows)
        expect(doc.deposits).toBeNull()
        expect(documentBlocks(doc).join(' ')).toMatch(/container deposit on it could not be read/)
    })

    it('stops when a drink deposit is missing from the foot altogether', () => {
        const rows = without(INV_191379, /^DRS TOTAL$/)
        const doc = readHendersonInvoice(rows)
        expect(doc.deposits).toBeNull()
        expect(documentBlocks(doc).length).toBeGreaterThan(0)
    })

    // A figure on a line that was not read right is caught by the line itself
    // before it is caught by the totals.
    it('names the line when quantity times price is not the value', () => {
        const rows = changed(INV_191379, i => (i.y === 270.9 && i.str === '46.66' ? { ...i, str: '46.67' } : undefined))
        const doc = readHendersonInvoice(rows)
        expect(doc.checks.lines.ok).toBe(false)
        expect(doc.checks.lines.bad[0]).toMatchObject({ line_no: 1, code: '623472', qty: 2, price: 23.33, value: 46.67 })
        expect(documentBlocks(doc).join(' ')).toMatch(/Line 1, 623472: 2 at €23.33 is €46.66, not the €46.67 printed/)
    })

    it('stops when the lines no longer add up to the goods', () => {
        const doc = readHendersonInvoice(without(INV_191379, /^982466$/))
        expect(doc.checks.values.ok).toBe(false)
        expect(documentBlocks(doc).length).toBeGreaterThan(0)
    })

    it('stops when the invoice total is not goods, deposit and VAT', () => {
        const rows = changed(INV_191379, i => (i.str === '383.71' ? { ...i, str: '383.72' } : undefined))
        const doc = readHendersonInvoice(rows)
        expect(doc.checks.payable.ok).toBe(false)
        expect(documentBlocks(doc).join(' ')).toMatch(/amount payable says/)
    })
})

describe('the grid is measured, not written down', () => {
    // The same page printed a little larger: every x and width scaled, so the
    // pitch is not 4.5 and the columns are not where they were.
    it('reads the same document at another size', () => {
        const scaled = INV_191379.map(i => ({ ...i, x: i.x * 1.2, width: i.width * 1.2 }))
        const doc = readHendersonInvoice(scaled)
        expect(doc.lines).toHaveLength(8)
        expect(doc.payable).toBe(383.71)
        expect(doc.checks.ok).toBe(true)
    })
})


describe('a credit that does not name its invoice', () => {
    const bare = without(CREDIT_207302, /^\*\*\* CREDIT AGAINST/)

    it('shows their purchase order as its order as well', () => {
        const doc = readHendersonInvoice(bare)
        expect(doc).toMatchObject({ orderReference: null, order: '003491723', yourRef: '003491723' })
    })

    // Every invoice shares the one purchase order, so it is the codes on the
    // credit that pick the invoice.
    it('pairs with the invoice carrying its codes, in the same batch', () => {
        const credit = readHendersonInvoice(bare)
        expect(creditedInvoice(credit, { batch: [readHendersonInvoice(INV_191379), readHendersonInvoice(INV_140652)] })).toBe('191379')
    })

    it('keeps the invoice the paper names when it prints one', () => {
        expect(readHendersonInvoice(CREDIT_207302).orderReference).toBe('191379')
    })
})

// A credit prints the line's whole amount where the price would be.
describe('credit 33013, tins and cases sent back together', () => {
    const doc = readHendersonInvoice(CREDIT_33013)

    it('prices the tin from the amount and the tins it covers', () => {
        expect(doc.lines).toHaveLength(2)
        // Two cases of six and two tins: fourteen at 3.75.
        expect(doc.lines[0]).toMatchObject({
            code: '623472', cases: -2, units: -2, items: 6, price_per_case: 22.5, value: -52.5, deposit: 0,
        })
        expect(doc.lines[1]).toMatchObject({
            code: '223578', cases: 0, units: -2, items: 6, price_per_case: 61.26, value: -20.42, deposit: 0,
        })
    })

    it('adds up and goes in', () => {
        expect(doc).toMatchObject({ kind: 'credit', orderReference: '2087', payable: -72.92, deposits: 0, vat: 0 })
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })

    // The amount printed in both places, or the tins changed.
    const tomatillo = (price, units = '-2') => changed(CREDIT_33013, i => {
        if (i.y !== 286.4) return undefined
        if (i.str === '20.42') return { ...i, str: price[0] }
        if (i.str === '-20.42') return { ...i, str: price[1] }
        return i.str === '-2' ? { ...i, str: units } : undefined
    })

    it('still reads a price per tin where one is printed', () => {
        const doc = readHendersonInvoice(tomatillo(['10.21', '-20.42']))
        expect(doc.lines[1]).toMatchObject({ units: -2, price_per_case: 61.26, value: -20.42 })
        expect(documentBlocks(doc)).toEqual([])
    })

    it('reads a single tin, where the two are the same figure', () => {
        const doc = readHendersonInvoice(tomatillo(['1.67', '-1.67'], '-1'))
        expect(doc.lines[1]).toMatchObject({ units: -1, price_per_case: 10.02, value: -1.67 })
        expect(doc.checks.lines.ok).toBe(true)
    })

    it('still catches a figure read wrong', () => {
        const doc = readHendersonInvoice(tomatillo(['20.42', '-20.43']))
        expect(doc.checks.lines.bad[0]).toMatchObject({ code: '223578', qty: -2, price: 20.42, value: -20.43 })
        expect(documentBlocks(doc).length).toBeGreaterThan(0)
    })

    it('stops when the amount does not divide into whole cents a tin', () => {
        const doc = readHendersonInvoice(tomatillo(['20.43', '-20.43']))
        expect(doc.blocks.join(' ')).toMatch(/223578 does not divide into a price per tin/)
    })

    it('stops when the cases and the units go different ways', () => {
        const rows = changed(CREDIT_33013, i => (i.y === 278.7 && i.x === 117 ? item(i.y, 121.5, 4.5, '2') : undefined))
        expect(readHendersonInvoice(rows).blocks.join(' ')).toMatch(/623472 do not go the same way/)
    })

    it('stops when the quantity and the amount go different ways', () => {
        const doc = readHendersonInvoice(tomatillo(['20.42', '-20.42'], '2'))
        expect(doc.lines.map(l => l.code)).toEqual(['623472'])
        expect(doc.blocks.join(' ')).toMatch(/The quantity and the amount on code 223578 do not go the same way/)
    })

    it('stops on cases and units beside a price that is not the amount', () => {
        const rows = changed(CREDIT_33013, i => (i.str === '52.50' ? { ...i, str: '22.48' } : undefined))
        expect(readHendersonInvoice(rows).blocks.join(' ')).toMatch(/623472 has both cases and units/)
    })

    it('stops on cases and units on an invoice', () => {
        const rows = changed(CREDIT_33013, i => (i.str === 'CREDIT' ? { ...i, width: 31.5, str: 'INVOICE' } : undefined))
        const doc = readHendersonInvoice(rows)
        expect(doc.kind).toBe('invoice')
        expect(doc.blocks.join(' ')).toMatch(/both cases and units.*not been seen/)
    })
})

describe('credit 517310, a deposit marked on the line', () => {
    const doc = readHendersonInvoice(CREDIT_517310)
    const marked = str => changed(CREDIT_517310, i => (i.y === 278.7 && i.str === '#' ? { ...i, str } : undefined))

    it('reads the line and takes the deposit off with it', () => {
        expect(doc.lines).toHaveLength(1)
        expect(doc.lines[0]).toMatchObject({
            code: '700035', cases: -1, units: 0, price_per_case: 18.3, value: -18.3, vat_code: 'B', deposit: -3.6,
        })
        expect(doc).toMatchObject({ orderReference: '511575', deposits: -3.6, payable: -21.9 })
        expect(doc.checks.ok).toBe(true)
        expect(documentBlocks(doc)).toEqual([])
    })

    it('reads the drink with no mark, as an invoice prints it', () => {
        const doc = readHendersonInvoice(marked([]))
        expect(doc.lines[0].deposit).toBe(-3.6)
        expect(documentBlocks(doc)).toEqual([])
    })

    it('stops on the mark for the other rate', () => {
        const doc = readHendersonInvoice(marked('*'))
        expect(doc.blocks.join(' ')).toMatch(/700035 is marked \* for a deposit, which does not match/)
    })

    it('stops on anything else in that column', () => {
        expect(readHendersonInvoice(marked('?')).blocks.join(' ')).toMatch(/700035 has something in the deposit column/)
        expect(readHendersonInvoice(marked('##')).blocks.join(' ')).toMatch(/700035 has something in the deposit column/)
    })

    it('stops on a mark on an invoice, which has not been seen', () => {
        const rows = changed(CREDIT_517310, i => (i.str === 'CREDIT' ? { ...i, width: 31.5, str: 'INVOICE' } : undefined))
        const doc = readHendersonInvoice(rows)
        expect(doc.kind).toBe('invoice')
        expect(doc.blocks.join(' ')).toMatch(/700035 has something in the deposit column.*not been seen/)
    })

    it('stops on a mark on a line that carries no deposit', () => {
        const doc = readHendersonInvoice([...CREDIT_207302, item(278.7, 526.5, 4.5, '#')])
        expect(doc.blocks.join(' ')).toMatch(/450217 is marked # for a deposit, which does not match/)
    })
})

// Their older layout wrote the year in full, and the invoice number in that
// note is six digits under the code column.
describe('the note of the invoice a credit is against', () => {
    it('is not a line', () => {
        const rows = changed(CREDIT_517310, i => (i.str.startsWith('*** CREDIT') ? [
            item(i.y, 166.5, 117, '*** CREDIT AGAINST INVOICE'),
            item(i.y, 301.5, 108, '184100 ON 12/09/2025 ***'),
        ] : undefined))
        const doc = readHendersonInvoice(rows)
        expect(doc.lines.map(l => l.code)).toEqual(['700035'])
        expect(doc.orderReference).toBe('184100')
        expect(documentBlocks(doc)).toEqual([])
    })
})
