// Generates SQL UPDATE statements for OTHER items that can be inferred from name.
// Run output in Supabase SQL editor.
const https = require('https');
const { SUPABASE_URL, SUPABASE_KEY } = require('./config');

const NAME_CATEGORY_MAP = [
  { keywords: ['hoodie','hoody','sweatshirt'],                                             name: 'HOODIES' },
  { keywords: ['jacket','coat','puffer','bomber','windbreaker','anorak','varsity'],         name: 'JACKETS' },
  { keywords: ['longsleeve','long sleeve','long-sleeve'],                                  name: 'LONG SLEEVES' },
  { keywords: ['sweater','knitwear','knit','fleece','crewneck','crew neck','cardigan'],     name: 'SWEATERS' },
  { keywords: ['polo'],                                                                    name: 'POLOS' },
  { keywords: ['vest','tank','singlet','tee','t-shirt','shirt','jersey'],                  name: 'TEES' },
  { keywords: ['sneaker','trainer','converse','dunk','jordan','yeezy','old skool','vans'], name: 'SHOES' },
  { keywords: ['shoe','kicks'],                                                            name: 'SHOES' },
  { keywords: ['boot'],                                                                    name: 'BOOTS' },
  { keywords: ['birkenstock','brikenstock','sandal','slipper','slide','clog'],             name: 'SLIDES' },
  { keywords: ['sweatpant','trackpant','jogger','pant','jean','denim','cargo','trouser',
               'chino','legging','skirt','sweat'],                                         name: 'PANTS' },
  { keywords: ['short'],                                                                   name: 'SHORTS' },
  { keywords: ['bag','backpack','tote','clutch','crossbody'],                              name: 'BAGS' },
  { keywords: ['hat','cap','bucket','beanie','balaclava'],                                 name: 'HATS' },
  { keywords: ['sock'],                                                                    name: 'SOCKS' },
  { keywords: ['watch'],                                                                   name: 'WATCHES' },
  { keywords: ['necklace','pendant','chain','bracelet','anklet'],                          name: 'CHAINS' },
  { keywords: ['ring'],                                                                    name: 'RINGS' },
  { keywords: ['glasses','sunglasses','shades'],                                           name: 'GLASSES' },
  { keywords: ['belt'],                                                                    name: 'BELTS' },
  { keywords: ['wallet'],                                                                  name: 'WALLETS' },
  { keywords: ['perfume','fragrance','cologne','eau de'],                                  name: 'PERFUME' },
  { keywords: ['tracksuit','set'],                                                         name: 'SETS' },
];

function inferCategory(name) {
  if (!name) return null;
  const lower = name.toLowerCase();
  for (const { keywords, name: cat } of NAME_CATEGORY_MAP) {
    for (const kw of keywords) {
      if (new RegExp('\\b' + kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(lower)) return cat;
    }
  }
  return null;
}

function get(path) {
  return new Promise((res, rej) => {
    const u = new URL(`${SUPABASE_URL}/rest/v1/${path}`);
    https.get({ hostname: u.hostname, path: u.pathname + u.search,
      headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` }
    }, r => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => res(JSON.parse(d)));
    }).on('error', rej);
  });
}

async function main() {
  const items = await get('items?select=id,name&category=eq.OTHER&limit=500');
  const fixes = items.map(i => ({ id: i.id, name: i.name, cat: inferCategory(i.name) })).filter(i => i.cat);

  if (!fixes.length) { console.log('Nothing to fix.'); return; }

  // Group by category for a compact UPDATE per category
  const byCat = {};
  fixes.forEach(f => { (byCat[f.cat] = byCat[f.cat] || []).push(f.id); });

  const lines = ['-- Paste into Supabase SQL editor and run', ''];
  for (const [cat, ids] of Object.entries(byCat)) {
    const idList = ids.map(id => `'${id}'`).join(', ');
    lines.push(`UPDATE items SET category = '${cat}' WHERE id IN (${idList});`);
  }
  lines.push('');
  lines.push(`-- ${fixes.length} rows will be updated`);
  fixes.forEach(f => lines.push(`--   ${f.cat.padEnd(14)} ← ${f.name}`));

  const sql = lines.join('\n');
  console.log(sql);

  const fs = require('fs');
  fs.writeFileSync('fix_others.sql', sql);
  console.log('\n\nSQL also saved to fix_others.sql');
}

main().catch(e => { console.error(e.message); process.exit(1); });
