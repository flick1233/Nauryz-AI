import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPrompts, runTest } from './run-two-text-test.mjs';

const { buildContext, followUpInstructions } = loadPrompts();
const card = { title: 'Уточните / Нақтылаңыз', groups: [{ heading: 'Возраст / Жасы', itemsText: 'Сколько месяцев? / Неше ай?' }] };
for (const content of ['Курице 8 месяцев, симптомы второй день.', 'Тауық 8 айлық, екінші күн ауырып тұр.']) {
  const messages = [{ role: 'user', content: 'Снижен аппетит / Тәбеті төмен' }, { role: 'assistant', content: '', clarify: card }, { role: 'user', content }];
  const safe = buildContext(messages);
  assert.equal(safe[2].content, content);
  assert.ok(safe[1].content.includes(card.title));
  assert.ok(followUpInstructions(safe).includes('safe immediate non-medication next steps'));
  assert.ok(followUpInstructions(buildContext(safe)).includes('Do not ask again'));
  assert.ok(followUpInstructions(messages).includes('at most 1-2'));
}
assert.equal(followUpInstructions([{ role: 'user', content: 'New chat' }]), '');
assert.equal(followUpInstructions([{ role: 'assistant', content: 'Ordinary answer' }, { role: 'user', content: 'Next' }]), '');
assert.equal(followUpInstructions([{ role: 'assistant', content: '', diagnosis: {} }, { role: 'user', content: 'Next' }]), '');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nauryz-followup-offline-'));
const requests = [];
const transport = async (url, options) => {
  const body = JSON.parse(options.body);
  requests.push(body);
  return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 300 }, content: [{ type: 'text', text: JSON.stringify({ ...card, type: 'clarify' }) }] }) };
};
const lockPath = path.join(dir, 'repeat-card.lock');
const result = await runTest({ env: { NAURYZ_TWO_TEXT_EXECUTE: '1', ANTHROPIC_API_KEY: 'fake-only' }, transport, lockPath });
assert.equal(requests.length, 2);
assert.equal(requests[0].system.includes('Do not restart the 3-5-group'), false);
assert.equal(requests[1].system.includes('Do not restart the 3-5-group'), true);
assert.equal(result.transportCompleted, true);
assert.equal(result.completed, false);
assert.equal(result.followUpFormat, 'clarification_repeated');
assert.equal(result.requiresManualReview, true);
fs.unlinkSync(lockPath);
fs.rmdirSync(dir);
console.log('PASS: RU/KK follow-up context, double serialization, fresh chat reset, server instruction parity, repeated-card test failure. No real transport used.');
