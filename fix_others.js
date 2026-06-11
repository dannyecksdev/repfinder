// One-time script: infers category from product name for all OTHER items in Supabase.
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

function supaFetch(method, path, body) {
  return new Promise((res, rej) => {
    const u = new URL(`${SUPABASE_URL}/rest/v1/${path}`);
    const payload = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method,
      headers: {
        'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json', 'Prefer': 'return=minimal',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, r => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => {
        if (r.statusCode >= 300) return rej(new Error(`${r.statusCode}: ${d}`));
        try { res(d ? JSON.parse(d) : null); } catch { res(null); }
      });
    });
    req.on('error', rej);
    if (payload) req.write(payload);
    req.end();
  });
}

async function main() {
  console.log('Fetching OTHER items...');
  const items = await supaFetch('GET', 'items?select=id,name&category=eq.OTHER&limit=500');
  console.log(`Found ${items.length} OTHER items.\n`);

  let fixed = 0, skipped = 0;
  for (const item of items) {
    const cat = inferCategory(item.name);
    if (!cat) { skipped++; continue; }
    await supaFetch('PATCH', `items?id=eq.${item.id}`, { category: cat });
    console.log(`  ${cat.padEnd(14)} ← ${item.name}`);
    fixed++;
  }

  console.log(`\nDone. Fixed: ${fixed}  |  Stayed OTHER (no match): ${skipped}`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
