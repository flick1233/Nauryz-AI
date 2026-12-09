// Executes the actual component handlers/effects with isolated in-memory state and transport.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = fs.readFileSync('app/page.tsx', 'utf8').replace(/\r\n/g, '\n');
const compile = text => ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
function load(file) { const box = { exports: {}, TextDecoder, DOMException }; vm.runInNewContext(compile(fs.readFileSync(file, 'utf8')), box); return box.exports; }
const stream = load('lib/chat-stream.ts');
const context = load('lib/chat-context.ts');
const deletion = source.slice(source.indexOf('  const deleteChat ='), source.indexOf('  const MAX_IMAGE_EDGE'));
const sending = source.slice(source.indexOf('  const sendMessage = useCallback'), source.indexOf('  const retryLastMessage'));
const loadStart = source.indexOf("  useEffect(() => {\n    try {\n      const saved = localStorage.getItem('nauryz-v4');");
assert.ok(loadStart > 0);
const hydration = source.slice(loadStart, source.indexOf('  // Persist questions', loadStart));
const saveStart = source.lastIndexOf('  useEffect(() => {', source.indexOf('// Never replace existing storage'));
const persistence = source.slice(saveStart, source.indexOf('  // One scroll owner for the feed.', saveStart));
function storageBox(storage) {
  const box = { historyReady: false, historyError: null, chats: [], localStorage: storage, useEffect: fn => fn(),
    setHistoryReady: v => box.historyReady = v, setHistoryError: v => box.historyError = v,
    setChats: v => box.chats = v, setActiveChatId() {}, setMessages() {},
    recoverInterruptedMessages: messages => messages, interruptedReplyText: () => 'Interrupted' };
  return vm.createContext(box);
}
let saved = '[{"id":"existing","createdAt":"2026-01-01","messages":[]}]';
const store = { getItem: key => key === 'nauryz-v4' ? saved : 'ru', setItem: (key, value) => { saved = value; } };
const state = storageBox(store);
vm.runInContext(compile(persistence), state); assert.ok(saved.includes('existing'), 'SSR empty state must not overwrite history');
vm.runInContext(compile(hydration), state); assert.equal(state.historyReady, true); assert.equal(state.chats[0].id, 'existing');
state.chats = []; vm.runInContext(compile(persistence), state); assert.equal(saved, '[]', 'last deletion must persist');
const reloaded = storageBox(store); vm.runInContext(compile(hydration), reloaded); assert.equal(reloaded.chats.length, 0);
store.setItem = () => { throw Error('QuotaExceededError'); };
state.chats = [{ id: 'unsaved' }]; vm.runInContext(compile(persistence), state); assert.equal(state.historyError, 'write'); assert.equal(state.chats.length, 1);
store.setItem = (key, value) => { saved = value; }; vm.runInContext(compile(persistence), state); assert.equal(state.historyError, null);
saved = 'invalid-json'; const corrupt = storageBox(store); vm.runInContext(compile(hydration), corrupt); vm.runInContext(compile(persistence), corrupt);
assert.equal(corrupt.historyReady, false); assert.equal(corrupt.historyError, 'read'); assert.equal(saved, 'invalid-json');
assert.ok(source.includes('role="alert"')); assert.ok(source.includes("historyError === 'read'"));

function componentBox(lang, fetch) {
  const box = { ...stream, ...context, Date, AbortController, fetch, useCallback: fn => fn,
    messages: [], chats: [{ id: 'active', messages: [] }, { id: 'other', messages: [] }], activeChatId: 'active',
    input: '', pendingImage: null, pendingVideo: null, isLoading: false, isExtractingVideo: false, searchMode: false, lang,
    activeRequestRef: { current: null }, requestIdRef: { current: 0 }, sessionCost: 0 };
  for (const [setter, field] of Object.entries({ setChats: 'chats', setMessages: 'messages', setActiveChatId: 'activeChatId', setIsLoading: 'isLoading', setSessionCost: 'sessionCost' })) {
    box[setter] = value => box[field] = typeof value === 'function' ? value(box[field]) : value;
  }
  for (const setter of ['setInput', 'setPendingImage', 'setPendingVideo', 'setAbortController']) box[setter] = () => {};
  vm.createContext(box); vm.runInContext(compile(sending + '\n' + deletion + '\nglobalThis.send = sendMessage; globalThis.remove = deleteChat;'), box);
  return box;
}
const encoder = new TextEncoder();
const response = text => new Response(new ReadableStream({ start(c) { c.enqueue(encoder.encode(text)); c.close(); } }));
for (const lang of ['ru', 'kk']) {
  let requests = 0;
  const text = 'Unfinished advice.\n___COST___{"costUsd":0.0123}\n___ERROR___{"error":"response_incomplete"}';
  const box = componentBox(lang, async () => { requests++; return response(text); });
  await box.send('Question');
  assert.equal(requests, 1); assert.equal(box.messages.length, 2); assert.equal(box.messages[1].transportError, true);
  assert.equal(box.messages[1].costUsd, 0.0123); assert.equal(box.sessionCost, 0.0123);
  assert.equal(box.messages[1].pending, false); assert.equal(box.messages[1].content.includes('Unfinished advice'), false);
  assert.equal(box.chats[0].messages.length, 0); // state-to-storage synchronization is separately exercised above
  assert.equal(context.buildChatContext(box.messages).length, 1);
  const restored = JSON.parse(JSON.stringify(box.messages)); assert.equal(restored[1].costUsd, 0.0123);
  box.messages = restored;
  box.fetch = async () => { requests++; return response('Safe mock retry.\n___COST___{"costUsd":0}'); };
  await box.send('Question', true); assert.equal(requests, 2); assert.equal(box.messages.length, 2);
  assert.equal(box.messages[1].transportError, undefined); assert.equal(box.messages[1].content, 'Safe mock retry.');
  assert.equal(box.messages[1].costUsd, 0.0123, 'known earlier charge survives a successful zero-cost retry');
}
let resolveLate, signal;
const deleting = componentBox('ru', (_url, options) => { signal = options.signal; return new Promise(resolve => { resolveLate = resolve; }); });
const pending = deleting.send('In flight');
deleting.remove('other', { stopPropagation() {} }); assert.equal(signal.aborted, false, 'inactive deletion must not abort current request');
deleting.remove('active', { stopPropagation() {} }); assert.equal(signal.aborted, true); assert.equal(deleting.isLoading, false); assert.equal(deleting.activeChatId, null);
resolveLate(response('Late reply.\n___COST___{"costUsd":0.1}')); await pending;
assert.equal(deleting.messages.length, 0); assert.equal(deleting.chats.length, 0); assert.equal(deleting.sessionCost, 0);
console.log('PASS: actual delete handler aborts/invalidate late reply, inactive deletion safe; hydration/empty persistence/quota alert/corrupt-storage preservation; RU/KK incomplete reply retains known cost, no auto retry, manual retry has one question. In-memory mocks only.');
