import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAFE_PROBE_TEXT } from './run-one-real-text-test.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'preflight-real-text-test.mjs');
const source = fs.readFileSync(script, 'utf8');
for (const networkMarker of ['fetch(', 'https://', '@anthropic-ai/sdk', 'client.messages']) {
  assert.equal(source.includes(networkMarker), false, `preflight must remain offline-only: ${networkMarker}`);
}
const baseEnv = {
  ANTHROPIC_API_KEY: 'placeholder-not-a-secret',
  NAURYZ_LOCAL_ONE_SHOT: '1',
  NAURYZ_DISABLE_RAG: '1',
  NAURYZ_DISABLE_SEARCH: '1',
  NAURYZ_REAL_TEXT_TEST: '1',
  NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS: '1',
  NAURYZ_REAL_TEXT_TEST_TEXT: SAFE_PROBE_TEXT,
};

function run(env) {
  return spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
}

const safe = run(baseEnv);
assert.equal(safe.status, 0, safe.stderr);
assert.match(safe.stdout, /Offline preflight passed/);
assert.match(safe.stdout, /claude-haiku-4-5-20251001/);
assert.match(safe.stdout, /does not call Anthropic/);
assert.equal(safe.stdout.includes('NAURYZ_CHAT_MODE'), false);

const rag = run({ ...baseEnv, OPENAI_API_KEY: 'placeholder-not-a-secret' });
assert.notEqual(rag.status, 0);
assert.match(rag.stderr, /RAG isolation failed/);
assert.equal(rag.stderr.includes('placeholder-not-a-secret'), false);

const tooMany = run({ ...baseEnv, NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS: '2' });
assert.notEqual(tooMany.status, 0);
assert.match(tooMany.stderr, /must be exactly "1"/);

const longText = run({ ...baseEnv, NAURYZ_REAL_TEXT_TEST_TEXT: 'x'.repeat(241) });
assert.notEqual(longText.status, 0);
assert.match(longText.stderr, /240-character cap/);

const customText = run({ ...baseEnv, NAURYZ_REAL_TEXT_TEST_TEXT: 'Some other text' });
assert.notEqual(customText.status, 0);
assert.match(customText.stderr, /fixed safe probe/);

console.log('real text preflight regressions passed: offline-only, explicit opt-in, RAG isolation, one-request plan, and text cap');
