'use strict';
const ExcelJS = require('exceljs');

const SHEET = 'nahdi sales out';
const REQUIRED = ['JP_Prod_Name', 'Region', 'JP_Code', 'JP_Cat_Name', 'JP_BU', 'JP_PROD_TYPE', 'Sum of Units', 'Month', 'Year'];

function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return v;
  if (v instanceof Date) return v;
  if ('result' in v) return v.result === undefined ? null : cellValue(v.result);
  if ('richText' in v) return v.richText.map(t => t.text).join('');
  if ('text' in v) return v.text;
  if ('error' in v) return null;
  return null;
}
const num = v => {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const str = v => (v === null || v === undefined ? '' : String(v).trim());

async function parseWorkbook(buffer, fileName) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets.find(w => w.name.trim().toLowerCase() === SHEET);
  if (!ws) {
    const names = wb.worksheets.map(w => w.name).join(', ');
    throw new UserError(`Sheet "Nahdi Sales Out" not found. Sheets in this file: ${names}.`);
  }
  const header = {};
  ws.getRow(1).eachCell((c, col) => { const h = str(cellValue(c.value)); if (h) header[h] = col; });
  const missing = REQUIRED.filter(c => !header[c]);
  if (missing.length) throw new UserError(`Missing columns: ${missing.join(', ')}. Nothing was changed.`);

  const get = (row, name) => (header[name] ? cellValue(row.getCell(header[name]).value) : null);
  const products = [], pIndex = new Map(), agg = new Map(), regions = new Set();
  let read = 0, recalculated = 0;

  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const name = str(get(row, 'JP_Prod_Name'));
    const region = str(get(row, 'Region')).toUpperCase();
    const year = num(get(row, 'Year')), month = num(get(row, 'Month'));
    if (!name || !region || !year || month < 1 || month > 12) return;
    read++;
    if (!pIndex.has(name)) {
      pIndex.set(name, products.length);
      products.push([name, str(get(row, 'JP_Code')).replace(/\.0$/, ''), str(get(row, 'JP_Cat_Name')), str(get(row, 'JP_BU')), str(get(row, 'JP_PROD_TYPE'))]);
    }
    regions.add(region);
    const units = num(get(row, 'Sum of Units'));
    let sv = get(row, 'Sales Out Value'), nv = get(row, 'Net Sale Value');
    if (sv === null || sv === '') { sv = units * num(get(row, 'Front Price')); recalculated++; } else sv = num(sv);
    if (nv === null || nv === '') { nv = units * num(get(row, 'Net price')); } else nv = num(nv);
    const key = `${pIndex.get(name)}|${region}|${year}|${month}`;
    if (!agg.has(key)) agg.set(key, [pIndex.get(name), region, year, month, 0, 0, 0]);
    const a = agg.get(key); a[4] += units; a[5] += sv; a[6] += nv;
  });

  if (!agg.size) throw new UserError('No usable rows found in "Nahdi Sales Out".');
  const r = [...regions].sort();
  const rIndex = new Map(r.map((x, i) => [x, i]));
  const rows = [...agg.values()].map(a => [a[0], rIndex.get(a[1]), a[2], a[3], Math.round(a[4]), +a[5].toFixed(2), +a[6].toFixed(2)]);
  const years = [...new Set(rows.map(x => x[2]))].sort();
  const cy = years[years.length - 1];
  const latestMonth = Math.max(...rows.filter(x => x[2] === cy && x[4] > 0).map(x => x[3]));
  const cyNet = rows.filter(x => x[2] === cy).reduce((s, x) => s + x[6], 0);

  return {
    dataset: { p: products, r, rows, src: fileName, at: new Date().toISOString().slice(0, 10) },
    summary: { fileName, rowsRead: read, rowsKept: rows.length, products: products.length, regions: r, years, latestMonth, currentYear: cy, currentYearNet: cyNet, recalculated }
  };
}

class UserError extends Error {}
module.exports = { parseWorkbook, UserError };
