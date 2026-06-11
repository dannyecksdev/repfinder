const https = require('https');
const { GOOGLE_API_KEY } = require('./config');

const SHEET_ID = process.argv[2];
const TAB_NAME  = process.argv[3] || 'Sheet1';

function httpGet(url) {
  return new Promise((res, rej) => {
    const u = new URL(url);
    https.get({ hostname: u.hostname, path: u.pathname + u.search }, r => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => res(JSON.parse(d)));
    }).on('error', rej);
  });
}

function rowHasAnyHyperlink(row) {
  return (row.values || []).some(cell => cell?.hyperlink);
}

async function main() {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?includeGridData=true&ranges=${encodeURIComponent(TAB_NAME)}&key=${GOOGLE_API_KEY}`;
  const data = await httpGet(url);
  const rows = data.sheets[0].data[0]?.rowData || [];

  let found = 0;
  for (let i = 0; i < rows.length && found < 20; i++) {
    const row = rows[i];
    if (!rowHasAnyHyperlink(row)) continue;
    found++;

    const colA = row.values?.[0] || {};
    console.log(`\n─── Row ${i + 1} (match #${found}) ───────────────────────────────`);
    console.log(JSON.stringify(colA, null, 2));
  }
}

main().catch(e => { console.error(e.message); process.exit(1); });
