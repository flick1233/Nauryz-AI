import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeOneRealTextTest, SAFE_PROBE_TEXT } from './run-one-real-text-test.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nauryz-one-shot-test-'));
const lockPath = path.join(root, 'consumed.lock');
const env = {
  ANTHROPIC_API_KEY: 'placeholder-not-a-secret',
  NAURYZ_LOCAL_ONE_SHOT: '1',
  NAURYZ_REAL_TEXT_TEST: '1',
  NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS: '1',
  NAURYZ_DISABLE_RAG: '1',
  NAURYZ_DISABLE_SEARCH: '1',
};
let calls = 0;
const fakeFetch = async (url, options) => {
  calls += 1;
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  const body = JSON.parse(options.body);
  assert.equal(body.messages[0].content, SAFE_PROBE_TEXT);
  assert.equal(body.max_tokens, 128);
  assert.equal(body.temperature, 0);
  return { ok: true, status: 200, json: async () => ({ model: 'fake-model', usage: { input_tokens: 11, output_tokens: 1 } }) };
};

const result = await executeOneRealTextTest({ env, fetchImpl: fakeFetch, lockPath });
assert.deepEqual(result, { model: 'fake-model', inputTokens: 11, outputTokens: 1 });
assert.equal(calls, 1);
await assert.rejects(() => executeOneRealTextTest({ env, fetchImpl: fakeFetch, lockPath }), /already consumed/);
assert.equal(calls, 1);

const parallelLock = path.join(root, 'parallel.lock');
const parallelCalls = [];
const parallelFetch = async () => { parallelCalls.push(1); return { ok: true, status: 200, json: async () => ({ usage: {} }) }; };
const settled = await Promise.allSettled([
  executeOneRealTextTest({ env, fetchImpl: parallelFetch, lockPath: parallelLock }),
  executeOneRealTextTest({ env, fetchImpl: parallelFetch, lockPath: parallelLock }),
]);
assert.equal(settled.filter(item => item.status === 'fulfilled').length, 1);
assert.equal(parallelCalls.length, 1);

const ragLock = path.join(root, 'rag.lock');
await assert.rejects(() => executeOneRealTextTest({ env: { ...env, OPENAI_API_KEY: 'placeholder-not-a-secret' }, fetchImpl: fakeFetch, lockPath: ragLock }), /RAG environment variables/);
assert.equal(fs.existsSync(ragLock), false);

fs.rmSync(root, { recursive: true, force: true });
console.log('one-shot real text regressions passed: fixed safe probe, atomic single-use lock, parallel block, RAG isolation, and no automatic retry');
