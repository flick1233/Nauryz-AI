import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FOLLOWUP_V2_LOCK, runFollowUpV2 } from './run-followup-v2-test.mjs';

assert.equal(path.basename(FOLLOWUP_V2_LOCK), 'nauryz-ai-two-text-followup-v2.lock');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nauryz-v2-offline-'));
const original = path.join(dir, 'nauryz-ai-two-text-test.lock');
fs.writeFileSync(original, 'previous run consumed', { flag: 'wx' });
const lockPath = path.join(dir, 'v2.lock');
const env = { NAURYZ_FOLLOWUP_V2_EXECUTE: '1', ANTHROPIC_API_KEY: 'fake-offline-only' };
let calls = 0;
const transport = async (_url, options) => {
  calls++;
  const request = JSON.parse(options.body);
  assert.equal(request.max_tokens, 1024);
  assert.equal(request.tools, undefined);
  assert.equal(request.messages.some(m => m.image || m.frames), false);
  if (calls === 2) {
    assert.ok(request.system.includes('Do not restart the 3-5-group'));
    assert.ok(request.messages[1].content.includes('Уточните'));
  }
  return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 300 }, content: [{ type: 'text', text: calls === 1 ? JSON.stringify({ type: 'clarify', title: 'Уточните', groups: [] }) : 'Предварительный ответ для проверки.' }] }) };
};
await assert.rejects(runFollowUpV2({ env: { ...env, NAURYZ_FOLLOWUP_V2_EXECUTE: '' }, transport, lockPath }), /opt-in/);
assert.equal(fs.existsSync(lockPath), false);
const runs = await Promise.allSettled([0, 1].map(() => runFollowUpV2({ env, transport, lockPath })));
assert.equal(runs.filter(r => r.status === 'fulfilled').length, 1);
assert.equal(calls, 2);
await assert.rejects(runFollowUpV2({ env, transport, lockPath }), /EEXIST/);
assert.equal(calls, 2);
assert.equal(fs.readFileSync(original, 'utf8'), 'previous run consumed');
for (const file of [lockPath, original]) fs.unlinkSync(file);
fs.rmdirSync(dir);
console.log('PASS: separate v2 lock, original lock preserved, explicit opt-in, max two calls, parallel/repeat blocked, updated follow-up instructions. Offline transport only.');
