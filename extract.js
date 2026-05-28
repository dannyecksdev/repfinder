// RepFinder - Sheet Extractor
// Usage: node extract.js "SHEET_ID" "Sheet Tab Name"
// Example: node extract.js "1YjUW3H2ZUndYpYsy6hHAGc8I1cjPh5pbtMD4PMq8_s4" "MAIN SPREDSHEET(Daily update!)"

const https = require('https');

// ============================================================
// PASTE YOUR KEYS HERE
// ============================================================
const GOOGLE_API_KEY = 'AIzaSyCa7X-Xtx8e4FaW-QLstHX_WX6nMkn6FPA';
const SUPABASE_URL = 'https://bvmdnjybuuwoffqdgprc.supabase.co'; // e.g. https://xxxx.supabase.co
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2bWRuanlidXV3b2ZmcWRncHJjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk5MTU1NDQsImV4cCI6MjA5NTQ5MTU0NH0.saLfP_QWDntCtLIUfRtTe4SEq48uBWHmnzxsLjNfAHM';
// ============================================================

const SHEET_ID = process.argv[2];
const TAB_NAME = process.argv[3] || 'Sheet1';

if (!SHEET_ID) {
  console.error('Usage: node extract.js "SHEET_ID" "Tab Name"');
  process.exit(1);
}

// Fetch from Google Sheets API with full grid data (gets hyperlinks)
async function fetchSheetData(sheetId, tabName) {
  const encodedTab = encodeURIComponent(tabName);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?includeGridData=true&ranges=${encodedTab}&key=${GOOGLE_API_KEY}`;

  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error('Failed to parse Google Sheets response'));
        }
      });
    }).on('error', reject);
  });
}

// Extract the actual hyperlink URL from a cell (handles both plain URLs and hyperlinks)
function extractLink(cell) {
  if (!cell) return null;
  // Check for hyperlink
  if (cell.hyperlink) return cell.hyperlink;
  // Check for plain URL in cell value
  const val = cell.formattedValue || '';
  if (val.startsWith('http')) return val;
  return null;
}

// Extract price as a number from messy strings like "$42", "¥229.00", "42$", "USD 42"
function extractPrice(val) {
  if (!val) return null;
  const str = String(val).replace(/,/g, '');
  const match = str.match(/[\d]+\.?[\d]*/);
  return match ? parseFloat(match[0]) : null;
}

// Detect if a price is CNY or USD based on symbols
function detectCurrency(val) {
  if (!val) return 'usd';
  const str = String(val);
  if (str.includes('¥') || str.includes('CNY') || str.includes('cny')) return 'cny';
  return 'usd';
}

// Try to detect the category from section header rows
function detectCategory(rows, rowIndex) {
  // Look backwards for the last section header
  for (let i = rowIndex - 1; i >= 0; i--) {
    const row = rows[i];
    if (!row || !row.values) continue;
    const firstCell = row.values[0]?.formattedValue || '';
    // Section headers are usually all caps and don't have prices
    if (
      firstCell.length > 2 &&
      firstCell === firstCell.toUpperCase() &&
      !firstCell.includes('$') &&
      !firstCell.includes('¥') &&
      firstCell !== 'PHOTO' &&
      firstCell !== 'NAME'
    ) {
      return firstCell.trim();
    }
  }
  return 'UNCATEGORIZED';
}

// Normalize a raw row into our clean schema
function normalizeRow(row, category, sourceSheet) {
  if (!row.values || row.values.length < 2) return null;

  const cells = row.values;

  // Try to find name, price, link columns
  // Most sheets follow: PHOTO | NAME | (CW) | PRICE | LINK
  let name = null;
  let priceUsd = null;
  let priceCny = null;
  let link = null;
  let photoUrl = null;
  let qcRating = null;

  // Find name: first non-empty text cell that isn't a URL
  for (let i = 0; i < Math.min(cells.length, 5); i++) {
    const val = cells[i]?.formattedValue || '';
    if (val && !val.startsWith('http') && val !== 'PHOTO' && val !== 'NAME' && val.length > 1) {
      if (!name) {
        name = val.replace(/\n/g, ' ').trim();
      }
    }
  }

  // Find price columns
  for (let i = 0; i < cells.length; i++) {
    const val = cells[i]?.formattedValue || '';
    if (val.includes('$') || val.includes('¥') || val.includes('USD') || val.includes('CNY')) {
      const price = extractPrice(val);
      if (price) {
        if (detectCurrency(val) === 'cny') {
          priceCny = price;
        } else {
          priceUsd = price;
        }
      }
    }
  }

  // Find link: check all cells for hyperlinks or URLs
  for (let i = 0; i < cells.length; i++) {
    const extracted = extractLink(cells[i]);
    if (extracted && extracted.startsWith('http')) {
      // Skip photo/image links
      if (extracted.includes('drive.google') || extracted.includes('imgur') || extracted.includes('.jpg') || extracted.includes('.png') || extracted.includes('.webp')) {
        if (!photoUrl) photoUrl = extracted;
      } else {
        if (!link) link = extracted;
      }
    }
  }

  // Find QC rating: look for patterns like "10/10", "9/10", "8/10"
  for (let i = 0; i < cells.length; i++) {
    const val = cells[i]?.formattedValue || '';
    if (/^\d+\/\d+$/.test(val.trim())) {
      qcRating = val.trim();
      break;
    }
  }

  // Skip rows that are clearly headers or empty
  if (!name) return null;
  if (name === 'NAME' || name === 'PHOTO' || name.toUpperCase() === name && name.length > 20) return null;
  if (!priceUsd && !priceCny && !link) return null;

  return {
    name,
    category: category || 'UNCATEGORIZED',
    price_usd: priceUsd,
    price_cny: priceCny,
    link,
    photo_url: photoUrl,
    qc_rating: qcRating,
    source_sheet: sourceSheet
  };
}

// Push a batch of items to Supabase
async function pushToSupabase(items) {
  const body = JSON.stringify(items);

  return new Promise((resolve, reject) => {
    const urlObj = new URL(`${SUPABASE_URL}/rest/v1/items`);

    const options = {
      hostname: urlObj.hostname,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Prefer': 'return=minimal'
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(true);
        } else {
          reject(new Error(`Supabase error ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function main() {
  console.log(`\nRepFinder Extractor`);
  console.log(`Sheet ID: ${SHEET_ID}`);
  console.log(`Tab: ${TAB_NAME}`);
  console.log(`Fetching data...\n`);

  const data = await fetchSheetData(SHEET_ID, TAB_NAME);

  if (!data.sheets || data.sheets.length === 0) {
    console.error('No sheet data found. Check your Sheet ID and tab name.');
    process.exit(1);
  }

  const sheet = data.sheets[0];
  const rows = sheet.data[0]?.rowData || [];

  console.log(`Found ${rows.length} rows. Processing...`);

  const items = [];
  let currentCategory = 'UNCATEGORIZED';

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row.values) continue;

    const firstCell = row.values[0]?.formattedValue || '';
    const secondCell = row.values[1]?.formattedValue || '';

    // Detect category headers (all caps, no price)
    if (
      firstCell.length > 2 &&
      firstCell === firstCell.toUpperCase() &&
      !firstCell.includes('$') &&
      !firstCell.includes('¥') &&
      firstCell !== 'PHOTO' &&
      !secondCell.includes('$')
    ) {
      currentCategory = firstCell.trim();
      continue;
    }

    const item = normalizeRow(row, currentCategory, TAB_NAME);
    if (item) items.push(item);
  }

  console.log(`Extracted ${items.length} valid items.`);

  if (items.length === 0) {
    console.log('No items found. The sheet structure may need manual review.');
    process.exit(0);
  }

  // Push in batches of 100
  const batchSize = 100;
  let pushed = 0;

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    await pushToSupabase(batch);
    pushed += batch.length;
    console.log(`Pushed ${pushed}/${items.length} items...`);
  }

  console.log(`\nDone! ${items.length} items added to Supabase.`);
  console.log(`Category breakdown:`);

  const categories = {};
  items.forEach(item => {
    categories[item.category] = (categories[item.category] || 0) + 1;
  });
  Object.entries(categories).sort((a, b) => b[1] - a[1]).forEach(([cat, count]) => {
    console.log(`  ${cat}: ${count} items`);
  });
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
