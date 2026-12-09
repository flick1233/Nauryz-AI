// Проверка поиска по базе так же, как его делает чат: node scripts/probe-knowledge.cjs "вопрос" ["вопрос" ...]
const fs = require('fs');
const path = require('path');
const { getEmbeddings } = require('../lib/embeddings.cjs');

for (const line of fs.readFileSync(path.join(__dirname, '..', '.env.ingest.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;
const headers = { apikey: KEY, 'Content-Type': 'application/json', ...(KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${KEY}` }) };

(async () => {
  for (const q of process.argv.slice(2)) {
    const [embedding] = await getEmbeddings([q]);
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/match_chunks`, {
      method: 'POST', headers,
      body: JSON.stringify({ query_embedding: embedding, match_count: 4, match_threshold: 0.35 }),
    });
    const rows = await res.json();
    console.log(`\n? ${q}`);
    if (!Array.isArray(rows)) { console.log('  ошибка:', JSON.stringify(rows).slice(0, 200)); continue; }
    for (const r of rows) console.log(`  ${(r.similarity ?? 0).toFixed(2)}  ${r.source}`);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
