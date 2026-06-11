// RepFinder — Sheet Extractor v5
// Core logic: collect every unique product link across all rows,
// then pick the name from a user-specified column (or auto-detect).
// Claude API categorises in batches.
//
// Usage:
//   node extract.js "SHEET_ID" "Tab Name" [--name-col=B] [--preview] [--dry-run]

const https   = require('https');
const readline = require('readline');
const { GOOGLE_API_KEY, SUPABASE_URL, SUPABASE_KEY, ANTHROPIC_API_KEY } = require('./config');

const VALID_CATEGORIES = [
  'SHOES','BOOTS','SLIDES','PANTS','SHORTS','HOODIES','JACKETS',
  'TEES','LONG SLEEVES','SWEATERS','POLOS','SETS','BAGS','BELTS',
  'HATS','ACCESSORIES','OTHER'
];

const SHEET_ID    = process.argv[2];
const TAB_NAME    = process.argv[3] || 'Sheet1';
const PREVIEW     = process.argv.includes('--preview');
const DRY_RUN     = process.argv.includes('--dry-run');
const nameColArg  = (process.argv.find(a => a.startsWith('--name-col=')) || '').split('=')[1];
// Convert letter → 0-based index. --name-col=B → 1. Null means ask/auto.
const NAME_COL_FIXED = nameColArg
  ? nameColArg.toUpperCase().charCodeAt(0) - 65
  : null;

if (!SHEET_ID) {
  console.error('Usage: node extract.js "SHEET_ID" "Tab Name" [--name-col=B] [--preview] [--dry-run]');
  process.exit(1);
}

// ─── HTTP helpers ─────────────────────────────────────────────────────────────

function httpGet(url, extraHeaders = {}) {
  return new Promise((res, rej) => {
    const u = new URL(url);
    https.get({ hostname: u.hostname, path: u.pathname + u.search, headers: extraHeaders }, r => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => { try { res(JSON.parse(d)); } catch(e) { rej(e); } });
    }).on('error', rej);
  });
}

function httpRequest(method, url, headers, body) {
  return new Promise((res, rej) => {
    const u = new URL(url);
    const payload = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, r => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => {
        if (r.statusCode >= 300) return rej(new Error(`HTTP ${r.statusCode}: ${d.slice(0, 200)}`));
        try { res(d ? JSON.parse(d) : null); } catch { res(null); }
      });
    });
    req.on('error', rej);
    if (payload) req.write(payload);
    req.end();
  });
}

// ─── Cell helpers ─────────────────────────────────────────────────────────────

function isJunk(text) {
  const t = text.trim();
  if (t.length < 2) return true;
  if (/^(PHOTO|NAME|LINK|PRICE|QC|SIZE|NOTES?|DESCRIPTION|COLOU?RWAY)$/i.test(t)) return true;
  if (t.startsWith('http')) return true;
  if (/[$¥]/.test(t)) return true;
  // Colourway descriptors in any form: "(2+ colour ways)", "30 colorways", "(1+ coulour ways)" etc.
  if (/^\(\d/.test(t)) return true;
  if (/\d+\+?\s*(colou?r\s*ways?|colou?rways?)/i.test(t)) return true;
  if (/^colou?r\s*ways?$/i.test(t)) return true;
  if (/^\d+\/\d+$/.test(t)) return true;                                   // QC like 9/10
  if (/^(XS|S|M|L|XL|XXL|XXXL|\d{2,3}(cm|mm))$/i.test(t)) return true;   // sizes
  if (/^(sign up|coupon|discord|tiktok|instagram|how to|click|merch|archive)/i.test(t)) return true;
  return false;
}

// Links to known product/agent platforms. Rejects sheet anchors and non-product URLs.
const PRODUCT_DOMAIN = /taobao\.com|weidian\.com|1688\.com|tmall\.com|jd\.com|acbuy\.com|pandabuy\.com|sugargoo\.com|cssbuy\.com|superbuy\.com|kakobuy\.com|cnfans\.com|wegobuy\.com|ytaopal\.com|yoybuy\.com|mulebuy\.com|allchinabuy\.com|hoobuy\.com|baopals\.com/;

function extractProductLink(cell) {
  if (!cell) return null;
  const raw = cell.hyperlink || (cell.formattedValue?.startsWith('http') ? cell.formattedValue : null);
  if (!raw || raw.startsWith('#') || !PRODUCT_DOMAIN.test(raw)) return null;
  return raw;
}

function extractPrices(cells) {
  let usd = null, cny = null;
  for (const cell of cells) {
    const v = String(cell?.formattedValue || '');
    if (v.includes('$') && !usd) { const m = v.match(/(\d[\d,]*\.?\d*)/); if (m) usd = parseFloat(m[1].replace(',', '')); }
    if (v.includes('¥') && !cny) { const m = v.match(/(\d[\d,]*\.?\d*)/); if (m) cny = parseFloat(m[1].replace(',', '')); }
  }
  return { usd, cny };
}

// ─── Core extraction: unique links → products ─────────────────────────────────

// Scans all rows, groups them by product link.
// Returns Map<link, { rows: CellData[][], source: string }>
function buildLinkMap(rowData, source) {
  const map = new Map();
  for (const row of rowData) {
    const cells = row.values || [];
    // Find any product link in this row
    let link = null;
    for (const cell of cells) {
      const l = extractProductLink(cell);
      if (l) { link = l; break; }
    }
    if (!link) continue;
    if (!map.has(link)) map.set(link, { rows: [], source });
    map.get(link).rows.push(cells);
  }
  return map;
}

// Extracts one product from all rows that share a link.
// nameColIndex: 0-based column index to read name from, or null for auto-detect.
function extractProduct(link, rows, nameColIndex, source) {
  let name = null;
  let usd = null, cny = null;
  let photo = null;
  let qc = null;

  for (const cells of rows) {
    // Name: try the specified column first, then fall back to any non-junk cell
    if (nameColIndex !== null) {
      const v = String(cells[nameColIndex]?.formattedValue || '').replace(/\n/g, ' ').trim();
      if (!isJunk(v) && v.length > (name?.length || 0)) name = v;
    } else {
      // Auto: pick the longest non-junk text in the row
      for (const cell of cells) {
        const v = String(cell?.formattedValue || '').replace(/\n/g, ' ').trim();
        if (!isJunk(v) && v.length > (name?.length || 0)) name = v;
      }
    }

    // Prices — take first found across all rows for this link
    const { usd: u, cny: c } = extractPrices(cells);
    if (u && !usd) usd = u;
    if (c && !cny) cny = c;

    // Photo
    if (!photo) {
      for (const cell of cells) {
        const raw = cell?.hyperlink || '';
        if (/\.(jpg|png|webp|jpeg|gif)/i.test(raw) || raw.includes('drive.google')) { photo = raw; break; }
      }
    }

    // QC rating
    if (!qc) {
      for (const cell of cells) {
        const v = String(cell?.formattedValue || '').trim();
        if (/^\d+\/\d+$/.test(v)) { qc = v; break; }
      }
    }
  }

  if (!name) return null;
  return { name, category: null, price_usd: usd, price_cny: cny, link, photo_url: photo, qc_rating: qc, source_sheet: source };
}

// ─── Interactive column prompt ────────────────────────────────────────────────

function askNameColumn() {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(
      'Which column has product names? Enter a letter (A, B, C…) or press Enter to auto-detect: ',
      answer => {
        rl.close();
        const col = answer.trim().toUpperCase();
        if (!col) return resolve(null);
        const idx = col.charCodeAt(0) - 65;
        resolve(idx >= 0 && idx < 26 ? idx : null);
      }
    );
  });
}

// ─── Claude API categorisation ────────────────────────────────────────────────

async function categorizeBatch(names) {
  if (!ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is empty in config.js');
  const numbered = names.map((n, i) => `${i + 1}. ${n}`).join('\n');
  const prompt = `You are categorising rep/streetwear fashion items. Assign exactly one category to each product name from this list:
${VALID_CATEGORIES.join(', ')}

Rules:
- TEES = t-shirts, shirts, tops, vests, tanks, jerseys (short sleeve)
- LONG SLEEVES = long sleeve tops, long sleeve tees, LS shirts
- SWEATERS = sweaters, knits, fleece, crewnecks, cardigans
- ACCESSORIES = watches, jewellery, rings, chains, glasses, wallets, socks, underwear, keychains
- SETS = matching sets, tracksuits (top + bottom together)
- OTHER = items that genuinely don't fit any category

Return ONLY a valid JSON array of strings in the same order as the input. No explanation, no markdown, no code fences.

${numbered}`;

  const result = await httpRequest(
    'POST', 'https://api.anthropic.com/v1/messages',
    { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    { model: 'claude-haiku-4-5-20251001', max_tokens: 1024, messages: [{ role: 'user', content: prompt }] }
  );
  const text = result.content[0].text.trim();
  return JSON.parse(text).map(c => VALID_CATEGORIES.includes(c) ? c : 'OTHER');
}

async function categorizeAll(items) {
  const BATCH = 80;
  const categories = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const cats = await categorizeBatch(items.slice(i, i + BATCH).map(x => x.name));
    categories.push(...cats);
    process.stdout.write(`\rCategorising with Claude... ${Math.min(i + BATCH, items.length)}/${items.length}`);
  }
  console.log();
  return categories;
}

// ─── Supabase helpers ─────────────────────────────────────────────────────────

async function getExistingLinks() {
  const links = new Set();
  let offset = 0;
  while (true) {
    const batch = await httpGet(
      `${SUPABASE_URL}/rest/v1/items?select=link&limit=1000&offset=${offset}`,
      { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` }
    );
    batch.forEach(r => { if (r.link) links.add(r.link); });
    if (batch.length < 1000) break;
    offset += 1000;
  }
  return links;
}

async function pushBatch(items) {
  await httpRequest(
    'POST', `${SUPABASE_URL}/rest/v1/items`,
    { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Prefer': 'return=minimal' },
    items
  );
}

async function dedupDatabase() {
  const all = [];
  let offset = 0;
  while (true) {
    const batch = await httpGet(
      `${SUPABASE_URL}/rest/v1/items?select=id,link&order=created_at.asc&limit=1000&offset=${offset}`,
      { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` }
    );
    all.push(...batch);
    if (batch.length < 1000) break;
    offset += 1000;
  }
  const seen = new Map();
  const toDelete = [];
  for (const row of all) {
    if (!row.link) continue;
    if (seen.has(row.link)) toDelete.push(row.id);
    else seen.set(row.link, row.id);
  }
  if (!toDelete.length) return 0;
  const BATCH = 100;
  for (let i = 0; i < toDelete.length; i += BATCH) {
    const ids = toDelete.slice(i, i + BATCH).map(id => `"${id}"`).join(',');
    await httpRequest(
      'DELETE', `${SUPABASE_URL}/rest/v1/items?id=in.(${ids})`,
      { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Prefer': 'return=minimal' },
      null
    );
  }
  return toDelete.length;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\nRepFinder Extractor v5 — ${TAB_NAME}${PREVIEW ? '  [PREVIEW]' : DRY_RUN ? '  [DRY RUN]' : ''}\n`);

  // Determine name column
  let nameColIndex = NAME_COL_FIXED;
  if (nameColIndex === null && !PREVIEW) {
    nameColIndex = await askNameColumn();
    if (nameColIndex !== null) {
      console.log(`Using column ${String.fromCharCode(65 + nameColIndex)} for names.\n`);
    } else {
      console.log('Auto-detecting names (longest non-junk text per row).\n');
    }
  } else if (PREVIEW) {
    console.log('Preview mode — using auto name detection. Pass --name-col=X to specify.\n');
  }

  // Fetch sheet
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?includeGridData=true&ranges=${encodeURIComponent(TAB_NAME)}&key=${GOOGLE_API_KEY}`;
  const data = await httpGet(url);
  if (data.error) { console.error('Google Sheets API error:', data.error.message); process.exit(1); }
  if (!data.sheets?.length) { console.error('No sheet data. Check Sheet ID and tab name.'); process.exit(1); }

  const rowData = data.sheets[0].data[0]?.rowData || [];
  console.log(`${rowData.length} rows in sheet.`);

  // Build link map — this is where dedup happens (Map keys are unique by definition)
  const linkMap = buildLinkMap(rowData, TAB_NAME);
  console.log(`${linkMap.size} unique product links found.\n`);

  // Extract one product per unique link
  const products = [];
  for (const [link, { rows, source }] of linkMap) {
    const p = extractProduct(link, rows, nameColIndex, source);
    if (p) products.push(p);
  }
  console.log(`${products.length} products extracted (${linkMap.size - products.length} skipped — no usable name).\n`);

  if (!products.length) { console.log('Nothing to process.'); return; }

  // PREVIEW: show first 20 and stop
  if (PREVIEW) {
    console.log('── First 20 products ────────────────────────────────────────────\n');
    products.slice(0, 20).forEach((p, i) => {
      const price = p.price_usd ? `$${p.price_usd}` : p.price_cny ? `¥${p.price_cny}` : 'no price';
      const link  = p.link.length > 70 ? p.link.slice(0, 70) + '…' : p.link;
      console.log(`${String(i + 1).padStart(2)}. ${p.name}`);
      console.log(`    ${price}  |  ${link}\n`);
    });
    console.log('─────────────────────────────────────────────────────────────────');
    console.log(`\nTotal: ${products.length} unique products. Run without --preview to categorise and push.`);
    return;
  }

  // Dedup against existing DB links
  let toProcess = products;
  if (!DRY_RUN) {
    console.log('Checking existing database links...');
    const existing = await getExistingLinks();
    toProcess = products.filter(p => !existing.has(p.link));
    console.log(`${existing.size} already in DB. ${products.length - toProcess.length} skipped. ${toProcess.length} new.\n`);
  }

  if (!toProcess.length) { console.log('Nothing new to push.'); return; }

  // Categorise with Claude
  console.log(`Categorising ${toProcess.length} items with Claude...\n`);
  const categories = await categorizeAll(toProcess);
  toProcess.forEach((p, i) => { p.category = categories[i]; });

  // Breakdown
  console.log('\n── Category breakdown ────────────────────────────────────────────');
  const cats = {};
  toProcess.forEach(p => cats[p.category] = (cats[p.category] || 0) + 1);
  Object.entries(cats).sort((a, b) => b[1] - a[1]).forEach(([c, n]) => console.log(`  ${String(n).padStart(4)}  ${c}`));

  if (DRY_RUN) {
    console.log('\n── Dry run complete. Nothing pushed. ────────────────────────────');
    console.log(`Run without --dry-run to push ${toProcess.length} items.\n`);
    return;
  }

  // Push
  console.log(`\nPushing ${toProcess.length} items...`);
  let done = 0;
  for (let i = 0; i < toProcess.length; i += 100) {
    await pushBatch(toProcess.slice(i, i + 100));
    done += Math.min(100, toProcess.length - i);
    process.stdout.write(`\r${done}/${toProcess.length}`);
  }

  // Post-push dedup
  console.log(`\n\nDone. ${toProcess.length} items pushed.`);
  process.stdout.write('Running post-push dedup...');
  const removed = await dedupDatabase();
  console.log(` ${removed} duplicate rows removed.\n`);
}

main().catch(e => { console.error('\nError:', e.message); process.exit(1); });
