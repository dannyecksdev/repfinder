// One-shot: dedup the database by link, keep earliest row per link.
const https = require('https');
const { SUPABASE_URL, SUPABASE_KEY } = require('./config');

function httpGet(url, headers) {
  return new Promise((res, rej) => {
    const u = new URL(url);
    https.get({ hostname: u.hostname, path: u.pathname + u.search, headers }, r => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => res(JSON.parse(d)));
    }).on('error', rej);
  });
}

function httpDelete(url, headers) {
  return new Promise((res, rej) => {
    const u = new URL(url);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'DELETE', headers }, r => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => res({ status: r.statusCode, body: d }));
    });
    req.on('error', rej);
    req.end();
  });
}

async function main() {
  const authHeaders = { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` };

  console.log('Fetching all rows...');
  const all = [];
  let offset = 0;
  while (true) {
    const batch = await httpGet(
      `${SUPABASE_URL}/rest/v1/items?select=id,link&order=created_at.asc&limit=1000&offset=${offset}`,
      authHeaders
    );
    all.push(...batch);
    if (batch.length < 1000) break;
    offset += 1000;
  }
  console.log(`Total rows: ${all.length}`);

  // Find duplicates — keep first occurrence of each link
  const seen = new Map();
  const toDelete = [];
  for (const row of all) {
    if (!row.link) continue;
    if (seen.has(row.link)) toDelete.push(row.id);
    else seen.set(row.link, row.id);
  }
  console.log(`Duplicate rows to delete: ${toDelete.length}`);
  if (!toDelete.length) { console.log('Nothing to do.'); return; }

  // Delete in batches of 100
  const BATCH = 100;
  let deleted = 0;
  for (let i = 0; i < toDelete.length; i += BATCH) {
    const ids = toDelete.slice(i, i + BATCH).map(id => `"${id}"`).join(',');
    const result = await httpDelete(
      `${SUPABASE_URL}/rest/v1/items?id=in.(${ids})`,
      { ...authHeaders, 'Prefer': 'return=minimal' }
    );
    if (result.status >= 300) {
      console.error(`\nDelete failed (HTTP ${result.status}): ${result.body}`);
      console.log('\nRLS is blocking deletes. Run this SQL in Supabase SQL editor instead:\n');
      console.log(`DELETE FROM items
WHERE id NOT IN (
  SELECT DISTINCT ON (link) id
  FROM items
  WHERE link IS NOT NULL
  ORDER BY link, created_at ASC
);`);
      console.log(`\nThis will remove ${toDelete.length} rows.`);
      return;
    }
    deleted += Math.min(BATCH, toDelete.length - i);
    process.stdout.write(`\rDeleted ${deleted}/${toDelete.length}...`);
  }
  console.log(`\nDone. ${deleted} duplicate rows removed.`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
