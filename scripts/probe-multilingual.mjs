// Живая проверка многоязычного поиска (как в app/api/chat/route.ts): node scripts/probe-multilingual.mjs "вопрос" ...
// Ключи: ANTHROPIC_API_KEY из .env.local, SUPABASE_URL/SUPABASE_SERVICE_KEY/OPENAI_API_KEY из .env.ingest.local.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import Anthropic from '@anthropic-ai/sdk';
const require = createRequire(import.meta.url);
const { getEmbeddings } = require('../lib/embeddings.cjs');
for (const f of ['.env.local', '.env.ingest.local']) if (fs.existsSync(f)) for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const route = fs.readFileSync('app/api/chat/route.ts', 'utf8');
const system = route.match(/system: '(Ты переводишь[^']+)'/)[1];
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const KEY = process.env.SUPABASE_SERVICE_KEY;
const headers = { apikey: KEY, 'Content-Type': 'application/json', ...(KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${KEY}` }) };
async function match(q) {
  const [embedding] = await getEmbeddings([q]);
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/match_chunks`, { method: 'POST', headers, body: JSON.stringify({ query_embedding: embedding, match_count: 4, match_threshold: 0.35 }) });
  return r.json();
}
for (const q of process.argv.slice(2)) {
  const t0 = Date.now();
  const res = await client.messages.create({ model: 'claude-haiku-4-5-20251001', max_tokens: 300, system, messages: [{ role: 'user', content: q }] });
  const text = res.content.map(b => b.text || '').join('');
  const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const ms = Date.now() - t0;
  const qs = [q, ...[j.en, j.ru].filter(x => x && x.trim().toLowerCase() !== q.trim().toLowerCase())];
  const lists = await Promise.all(qs.map(match));
  const seen = new Set(); const out = [];
  for (let k = 0; k < 4; k++) for (const l of lists) if (l[k] && !seen.has(l[k].content)) { seen.add(l[k].content); out.push(l[k]); }
  console.log(`\n? ${q}   (перевод ${ms} мс: ${j.en})`);
  for (const r of out.slice(0, 4)) console.log(`  ${r.similarity.toFixed(2)}  ${r.source}`);
}
