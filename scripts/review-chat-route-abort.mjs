// Offline regression executing the actual route with fake SDK/DB dependencies.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const transpile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const context = { exports: {} };
vm.runInNewContext(transpile(fs.readFileSync('lib/chat-context.ts', 'utf8')), context);

async function test(mode) {
  let requestOptions, abortCalls = 0, starts = 0, release;
  let aborted = false;
  const waiting = new Promise(resolve => { release = resolve; });
  const provider = {
    abort() { if (!aborted) { aborted = true; abortCalls++; release(); } },
    async *[Symbol.asyncIterator]() {
      yield { type: 'message_start', message: { usage: { input_tokens: 10 } } };
      yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Offline partial response.' } };
      await waiting;
      if (aborted) throw new DOMException('Cancelled fake provider', 'AbortError');
      if (mode === 'provider-error') throw new Error('Fake provider stream error');
      yield { type: 'message_delta', delta: { stop_reason: mode === 'truncated' ? 'max_tokens' : mode === 'unexpected-stop' ? 'tool_use' : mode === 'missing-stop' ? null : 'end_turn' }, usage: { output_tokens: 5 } };
    },
  };
  class FakeAnthropic {
    constructor(options) { assert.equal(options.maxRetries, 0); }
    messages = { stream: (_body, options) => {
      starts++; requestOptions = options;
      assert.equal(options.maxRetries, 0);
      options.signal.addEventListener('abort', () => provider.abort(), { once: true });
      return provider;
    } };
  }
  const route = {
    exports: {}, Response, ReadableStream, TextEncoder, AbortController,
    console: { log() {}, error() {} },
    process: { env: { ANTHROPIC_API_KEY: 'offline-fake' } },
    fetch() { throw new Error('External fetch forbidden in offline regression'); },
    require(name) {
      if (name === '@anthropic-ai/sdk') return { __esModule: true, default: FakeAnthropic };
      if (name === '@supabase/supabase-js') return { createClient() { throw new Error('DB forbidden'); } };
      if (name === '@/lib/chat-context') return context.exports;
      throw new Error('Unexpected offline module: ' + name);
    },
  };
  vm.runInNewContext(transpile(fs.readFileSync('app/api/chat/route.ts', 'utf8')), route);
  const controller = new AbortController();
  if (mode === 'before-start') controller.abort();
  const response = await route.exports.POST({ signal: controller.signal, json: async () => ({ messages: [{ role: 'user', content: 'Offline question' }] }) });
  if (mode === 'before-start') { assert.equal(starts, 0); assert.equal(response.status, 499); return; }
  const reader = response.body.getReader();
  const first = await reader.read();
  assert.ok(new TextDecoder().decode(first.value).includes('Offline partial'));
  let tail = '';
  if (mode === 'reader-cancel') await reader.cancel();
  else {
    if (mode === 'request-abort') controller.abort(); else release();
    while (true) { const part = await reader.read(); if (part.done) break; tail += new TextDecoder().decode(part.value); }
  }
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(starts, 1);
  if (mode === 'request-abort' || mode === 'reader-cancel') {
    assert.equal(requestOptions.signal.aborted, true);
    assert.equal(abortCalls, 1);
    assert.equal(tail.includes('___COST___'), false);
    assert.equal(tail.includes('___ERROR___'), false);
  } else if (mode === 'provider-error') {
    assert.equal(tail.split('___ERROR___').length - 1, 1);
    assert.equal(tail.includes('___COST___'), false);
  } else if (['truncated', 'unexpected-stop', 'missing-stop'].includes(mode)) {
    assert.ok(tail.includes('___COST___'));
    assert.equal(tail.split('___ERROR___').length - 1, 1);
    assert.ok(tail.includes('response_incomplete'));
    assert.equal(tail.includes('___CLARIFY___'), false);
    assert.equal(tail.includes('___DIAGNOSIS___'), false);
    assert.equal(abortCalls, 0);
  } else { assert.ok(tail.includes('___COST___')); assert.equal(tail.includes('___ERROR___'), false); assert.equal(abortCalls, 0); }
}
for (const mode of ['before-start', 'request-abort', 'reader-cancel', 'provider-error', 'normal', 'truncated', 'unexpected-stop', 'missing-stop']) await test(mode);
console.log('PASS: actual route abort/cancel, provider error, normal completion, truncated/unexpected/missing stop flagged incomplete with known cost retained, SDK retries zero. No real provider/DB/key.');
