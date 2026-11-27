import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPrompts, runTest, QUESTIONS } from './run-two-text-test.mjs';

const { buildContext, buildPrompt } = loadPrompts();
const cases = [
  'Курице 8 месяцев, симптомы второй день.',
  'Тауық 8 айлық, тәбеті төмен.',
  'Цыплёнку два дня, плохо ест.',
  'Балапан екі күндік, нашар жейді.',
  'Птица плохо ест, возраст неизвестен.',
];
for (const text of cases) {
  const messages = buildContext([{ role: 'assistant', content: '', clarify: { title: 'Unconfirmed chick assumption', groups: [] } }, { role: 'user', content: text }]);
  assert.equal(messages[1].content, text);
  const system = buildPrompt(messages);
  const evidence = JSON.parse(system.split('unspecified facts remain unknown):\n')[1]);
  assert.deepEqual(evidence, [text]);
  assert.equal(evidence.some(entry => entry.includes('Unconfirmed chick assumption')), false);
  assert.ok(system.includes('Preserve the user\'s explicit bird name and age'));
  assert.ok(system.includes('not "птенец" or "цыплёнок"'));
  assert.ok(system.includes('This is not a blanket ban on chick terminology'));
  assert.ok(system.includes('do not classify by age alone'));
}

// Verify the new rule reaches actual request construction on both turns.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nauryz-terminology-offline-'));
const lockPath = path.join(dir, 'test.lock');
let calls = 0;
const transport = async (_url, options) => {
  calls++;
  const body = JSON.parse(options.body);
  assert.ok(body.system.includes('Preserve the user\'s explicit bird name and age'));
  if (calls === 2) {
    assert.equal(body.messages[2].content, QUESTIONS[1]);
    assert.ok(body.messages[2].content.includes('8 месяцев'));
  }
  return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 300 }, content: [{ type: 'text', text: calls === 1 ? JSON.stringify({ type: 'clarify', title: 'Unconfirmed chick assumption', groups: [] }) : 'Offline response for review.' }] }) };
};
const report = await runTest({ env: { ANTHROPIC_API_KEY: 'offline-placeholder', NAURYZ_TWO_TEXT_EXECUTE: '1' }, transport, lockPath });
assert.equal(calls, 2);
assert.equal(report.clinicalSafetyVerified, false);
fs.unlinkSync(lockPath);
fs.rmdirSync(dir);
console.log('PASS: RU/KK name and age preserved, genuine chick/unknown-stage input unchanged, assistant mislabelling excluded from evidence, rule sent on both turns. Offline transport only; model compliance untested.');
