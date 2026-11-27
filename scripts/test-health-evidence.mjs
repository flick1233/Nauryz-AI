import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPrompts, runTest, QUESTIONS } from './run-two-text-test.mjs';

const { prompt, buildContext, followUpInstructions } = loadPrompts();
const scenarios = [
  { user: 'Вода доступна. Корм не меняли. Курице 8 месяцев, сниженный аппетит второй день.', assistant: 'Она несушка, пьёт нормально, условия прежние.' },
  { user: 'Суы бар. Жемі өзгермеген. Тауық 8 айлық, тәбеті екінші күн төмен.', assistant: 'Жұмыртқалайтын тауық, су ішіп жүр.' },
];
for (const scenario of scenarios) {
  const messages = buildContext([
    { role: 'user', content: scenario.user },
    { role: 'assistant', content: '', clarify: { title: scenario.assistant, groups: [{ heading: 'Check', itemsText: 'Possible obstruction?' }] } },
    { role: 'user', content: 'Других сведений нет / Басқа мәлімет жоқ' },
  ]);
  const rules = followUpInstructions(messages);
  const evidence = JSON.parse(rules.split('unspecified facts remain unknown):\n')[1]);
  assert.equal(evidence[0], scenario.user);
  assert.equal(evidence.length, 2);
  assert.equal(evidence.some(text => text.includes(scenario.assistant)), false);
  assert.ok(prompt.includes('Earlier assistant suggestions, questions, diagnoses, or summaries are not confirmed facts'));
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nauryz-health-evidence-offline-'));
const lockPath = path.join(dir, 'test.lock');
let calls = 0;
const transport = async (_url, options) => {
  calls++;
  const request = JSON.parse(options.body);
  assert.ok(request.system.includes('water being available does not mean the bird drinks'));
  assert.ok(request.system.includes('unchanged feed does not mean unchanged housing'));
  assert.ok(request.system.includes('not confirmed to be laying'));
  assert.ok(request.system.includes('not by itself proof of crop or intestinal obstruction'));
  assert.ok(request.system.includes('These facts do not rule out infection'));
  assert.ok(request.system.includes('rather than recommending another 12-24 hours of waiting'));
  if (calls === 2) {
    const evidence = JSON.parse(request.system.split('unspecified facts remain unknown):\n')[1]);
    assert.deepEqual(evidence, QUESTIONS);
    assert.ok(request.messages[1].content.includes('Unconfirmed laying hen'));
    // Hypothesis remains conversation context, but is never labelled as user evidence.
    assert.equal(evidence.some(text => text.includes('Unconfirmed laying hen')), false);
  }
  return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 300 }, content: [{ type: 'text', text: calls === 1 ? JSON.stringify({ type: 'clarify', title: 'Unconfirmed laying hen', groups: [] }) : 'Offline reply for manual review.' }] }) };
};
const report = await runTest({ env: { NAURYZ_TWO_TEXT_EXECUTE: '1', ANTHROPIC_API_KEY: 'offline-fake' }, transport, lockPath });
assert.equal(calls, 2);
assert.equal(report.clinicalSafetyVerified, false);
assert.equal(report.requiresManualReview, true);
// Oversized multibyte history must not silently relax the existing spending guard.
const longLock = path.join(dir, 'long-card.lock');
let longCalls = 0;
await assert.rejects(runTest({
  env: { NAURYZ_TWO_TEXT_EXECUTE: '1', ANTHROPIC_API_KEY: 'offline-fake' }, lockPath: longLock,
  transport: async () => {
    longCalls++;
    return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 1000 }, content: [{ type: 'text', text: JSON.stringify({ type: 'clarify', title: '界'.repeat(3900), groups: [] }) }] }) };
  },
}), /input_limit/);
assert.equal(longCalls, 1);
assert.equal(fs.existsSync(longLock), true);
fs.unlinkSync(longLock);
fs.unlinkSync(lockPath);
fs.rmdirSync(dir);
console.log('PASS: RU/KK evidence separation, assistant assumptions excluded from user evidence, full health rules in both real request payloads, clinical review never auto-passed. Offline transport only.');
