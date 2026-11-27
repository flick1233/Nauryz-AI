import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTest, printTestError, loadPrompts, QUESTIONS } from './run-two-text-test.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nauryz-reporting-offline-'));
const env = { NAURYZ_TWO_TEXT_EXECUTE: '1', ANTHROPIC_API_KEY: 'offline-secret-never-print' };
const locks = [];
async function scenario(name, title, failure) {
  const lockPath = path.join(dir, name + '.lock'); locks.push(lockPath);
  let calls = 0;
  const requests = [];
  const transport = async (_url, options) => {
    calls++; requests.push(JSON.parse(options.body));
    if (calls === 2 && failure === 'disconnect') throw new Error(env.ANTHROPIC_API_KEY);
    if (calls === 2 && failure === 'http') return { ok: false, status: 429 };
    if (calls === 2 && failure === 'json') return { ok: true, json: async () => { throw new Error(env.ANTHROPIC_API_KEY); } };
    const usage = calls === 2 && failure === 'usage' ? undefined : { input_tokens: failure === 'budget' ? 44000 : 3000, output_tokens: 300 };
    return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage, content: [{ type: 'text', text: calls === 1 ? JSON.stringify({ type: 'clarify', title, groups: [] }) : 'Offline reply for review.' }] }) };
  };
  let report, error;
  try { report = await runTest({ env, transport, lockPath }); } catch (caught) { error = caught; report = caught.report; }
  assert.ok(fs.existsSync(lockPath));
  return { report, error, calls, requests };
}

// Maximum retained card text remains available without weakening the byte cap.
const long = await scenario('long-ru', 'я'.repeat(3900));
assert.equal(long.error, undefined);
assert.equal(long.report.completed, true);
assert.equal(long.calls, 2);
assert.ok(long.requests[1].messages[1].content.includes('я'.repeat(3900)));
assert.ok(long.report.checks[1].inputBytes <= 14000);
assert.ok(long.report.estimatedUsd <= 0.05);
console.log('Long Cyrillic card payload bytes:', long.report.checks.map(c => c.inputBytes).join(', '));

const oversized = await scenario('oversized', '界'.repeat(3900));
assert.equal(oversized.calls, 1);
assert.equal(oversized.report.stopped.reason, 'input_limit');
assert.equal(oversized.report.stopped.blockedBeforeRequest, 2);
assert.ok(oversized.report.stopped.inputBytes > 14000);
assert.equal(oversized.report.calls[0].inputTokens, 3000);
assert.equal(oversized.report.estimatedUsd, 0.0045);
assert.equal(oversized.report.costComplete, true);
assert.equal(oversized.report.requestsStarted, 1);
assert.equal(oversized.report.requestsCompleted, 1);
console.log('Oversized multibyte card blocked before request 2:', oversized.report.stopped.inputBytes, 'bytes; retained usage estimate:', oversized.report.estimatedUsd);

const budget = await scenario('budget', 'Clarify', 'budget');
assert.equal(budget.calls, 1);
assert.equal(budget.report.stopped.reason, 'budget_allowance');
assert.equal(budget.report.stopped.blockedBeforeRequest, 2);
assert.ok(budget.report.checks[1].inputBytes <= 14000);
for (const [failure, reason] of [['disconnect', 'Transport failed; lock remains consumed. Do not retry.'], ['http', 'http_error'], ['json', 'invalid_json'], ['usage', 'usage_unavailable']]) {
  const result = await scenario(failure, 'Clarify', failure);
  assert.equal(result.calls, 2);
  assert.equal(result.report.stopped.reason, reason);
  assert.equal(result.report.costComplete, false);
  assert.equal(result.report.requestsCompleted, 1);
  assert.equal(result.report.estimatedUsd, 0.0045);
  // Output from every CLI wrapper retains partial usage, but never an exception carrying secrets.
  let output = '';
  const originalLog = console.log, originalError = console.error;
  try { console.log = console.error = value => { output += value; }; printTestError(result.error); }
  finally { console.log = originalLog; console.error = originalError; }
  assert.ok(output.includes('inputTokens'));
  assert.equal(output.includes(env.ANTHROPIC_API_KEY), false);
}

// Actual route and test runner call the same pure builder; no private prompt approximation.
const { buildContext, buildPrompt } = loadPrompts();
assert.equal(long.requests[0].system, buildPrompt(buildContext([{ role: 'user', content: QUESTIONS[0] }])));
const route = fs.readFileSync(new URL('../app/api/chat/route.ts', import.meta.url), 'utf8');
assert.ok(route.includes(': buildTextSystemPrompt(safeMessages)'));
assert.equal(route.includes('const TEXT_FORMAT_INSTRUCTIONS'), false);
for (const lock of locks) fs.unlinkSync(lock);
fs.rmdirSync(dir);
console.log('PASS: compact shared prompt, unchanged caps, long-card retention, separate guard reasons, partial usage on all stops, unknown costs explicit, no secret in error output. Offline only.');
