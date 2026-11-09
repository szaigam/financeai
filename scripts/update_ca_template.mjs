import fs from 'node:fs';
import { readSheets } from '../apps/api/dist/src/modules/statements/spreadsheet.js';
import { toXlsx } from '../apps/api/dist/src/modules/platform/files.js';

const filePath = 'C:/Users/SYED/.gemini/antigravity/brain/a9b24f62-6d5c-4ad7-8cb6-13765e9a632e/.user_uploaded/media_1793862518891_44341468.xlsx';
const buf = fs.readFileSync(filePath);
const sheets = readSheets('FinAI_CA_Complete_Financial_Upload_Template.xlsx', buf.toString('base64'), 'base64');

console.log('Read sheets:', sheets.length);

const trialBalanceRows = [
  { code: '1001', name: 'Cash and Cash Equivalents', debit: '600000', credit: '0' },
  { code: '1200', name: 'Accounts Receivable', debit: '177000', credit: '0' },
  { code: '1400', name: 'Raw Material Inventory', debit: '120000', credit: '0' },
  { code: '1500', name: 'Plant and Machinery', debit: '500000', credit: '0' },
  { code: '1590', name: 'Accumulated Depreciation', debit: '0', credit: '45000' },
  { code: '2001', name: 'Accounts Payable', debit: '0', credit: '118000' },
  { code: '2100', name: 'GST Payable (Net)', debit: '0', credit: '4000' },
  { code: '2101', name: 'GST Input Tax Credit', debit: '480500', credit: '0' },
  { code: '2500', name: 'Term Loan Principal', debit: '0', credit: '900000' },
  { code: '3001', name: 'Share Capital', debit: '0', credit: '1000000' },
  { code: '3100', name: 'Retained Earnings Opening', debit: '0', credit: '425000' },
  { code: '4001', name: 'Sales Revenue', debit: '0', credit: '1520500' },
  { code: '5001', name: 'Cost of Goods Sold', debit: '800000', credit: '0' },
  { code: '6100', name: 'Travel Expenses', debit: '100000', credit: '0' },
  { code: '6200', name: 'Salaries & Payroll', debit: '600000', credit: '0' },
  { code: '6201', name: 'Office Rent', debit: '500000', credit: '0' },
  { code: '6500', name: 'Depreciation Expense', debit: '45000', credit: '0' },
  { code: '7001', name: 'Interest Expense', debit: '90000', credit: '0' },
];

const totalDebits = trialBalanceRows.reduce((sum, r) => sum + Number(r.debit), 0);
const totalCredits = trialBalanceRows.reduce((sum, r) => sum + Number(r.credit), 0);
console.log(`TB Balanced Check: Debits=${totalDebits}, Credits=${totalCredits}, Difference=${totalDebits - totalCredits}`);

const updatedSheets = sheets.map((s) => {
  if (s.name === 'Trial_Balance') {
    const header = s.rows[0];
    const newRows = [header];
    for (const acc of trialBalanceRows) {
      newRows.push([
        'ABC-DEMO',
        'ABC-ENT-01',
        'FY2024-25',
        '2025-03-31',
        acc.code,
        acc.name,
        '0',
        '0',
        acc.debit,
        acc.credit,
        acc.debit,
        acc.credit,
        'INR',
        'ABC_TB.xlsx',
        'TB',
        `TB-${acc.code}`,
        'VERIFIED',
      ]);
    }
    return { name: s.name, rows: newRows };
  }
  return { name: s.name, rows: s.rows };
});

const newXlsxBuf = toXlsx(updatedSheets);

// Write to the user uploaded path
fs.writeFileSync(filePath, newXlsxBuf);
console.log('Updated user uploaded file:', filePath);

// Write to public folder if it exists
if (!fs.existsSync('apps/web/public')) {
  fs.mkdirSync('apps/web/public', { recursive: true });
}
fs.writeFileSync('apps/web/public/FinAI_CA_Complete_Financial_Upload_Template.xlsx', newXlsxBuf);
fs.writeFileSync('FinAI_CA_Complete_Financial_Upload_Template.xlsx', newXlsxBuf);
console.log('Saved template to apps/web/public and root!');
