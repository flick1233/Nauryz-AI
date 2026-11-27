import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function load(file) {
  const box = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, box);
  return box.exports;
}
const recovery = load('lib/chat-recovery.ts');
const context = load('lib/chat-context.ts');
const user = { id: 'question', role: 'user', content: 'Question', timestamp: new Date(), image: { data: 'current-image' } };
for (const lang of ['ru', 'kk']) {
  const status = recovery.interruptedReplyText(lang);
  for (const pending of [[], [{ id: 'reply', role: 'assistant', content: 'Partial', pending: true, timestamp: new Date() }]]) {
    const saved = JSON.parse(JSON.stringify([user, ...pending]));
    const restored = recovery.recoverInterruptedMessages(saved, status);
    assert.equal(restored.length, 2);
    assert.equal(restored[0].id, user.id);
    assert.equal(restored[1].transportError, true);
    assert.equal(restored[1].pending, false);
    assert.equal(restored[1].content, status);
    assert.equal(recovery.recoverInterruptedMessages(restored, status), restored);
    const retry = context.messagesForRetry(restored, true);
    assert.equal(retry.length, 1);
    assert.equal(retry[0].content, 'Question');
    assert.equal(context.buildChatContext(restored).length, 1);
  }
}
for (const field of ['clarify', 'diagnosis', 'isCalcCard']) {
  const messages = [user, { id: 'card', role: 'assistant', content: '', timestamp: new Date(), [field]: {} }];
  assert.equal(recovery.recoverInterruptedMessages(messages, 'Interrupted'), messages);
}
const failed = [user, { id: 'error', role: 'assistant', content: 'Network failure', transportError: true, timestamp: new Date() }];
const chargedRetry = [{ ...user, retryCostUsd: 0.0123 }];
assert.equal(recovery.recoverInterruptedMessages(chargedRetry, 'Interrupted')[1].costUsd, 0.0123);
const chargedPending = [...chargedRetry, { id: 'pending', role: 'assistant', content: 'Partial', pending: true, costUsd: 0.0123, timestamp: new Date() }];
assert.equal(recovery.recoverInterruptedMessages(chargedPending, 'Interrupted')[1].costUsd, 0.0123);
assert.equal(recovery.recoverInterruptedMessages(failed, 'Interrupted'), failed);
const next = context.buildChatContext([...failed, { role: 'user', content: 'New question' }]);
assert.equal(next.some(m => m.content === 'Network failure'), false);
assert.equal(next[0].image, undefined);
console.log('PASS: persisted user/partial reply recovery in RU/KK, idempotent status, one-question retry, error/pending excluded from context, cards unchanged, historical media omitted.');
