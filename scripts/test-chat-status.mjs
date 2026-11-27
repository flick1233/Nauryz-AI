// Actual status handler, one module instance with changing runtime env; no network/credentials.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = fs.readFileSync('app/api/chat/status/route.ts', 'utf8');
const env = {};
const box = { exports: {}, process: { env }, require(name) {
  assert.equal(name, 'next/server', 'status must not import provider, DB or other services');
  return { NextResponse: { json: (body, init) => Response.json(body, init) } };
}, fetch() { throw Error('Network forbidden'); } };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, box);
assert.equal(box.exports.dynamic, 'force-dynamic');
assert.equal(box.exports.revalidate, 0);
for (const [setting, expected] of [['mock','mock'], ['real','disabled'], [undefined,'disabled'], ['mock','mock']]) {
  if (setting === undefined) delete env.NAURYZ_CHAT_MODE; else env.NAURYZ_CHAT_MODE = setting;
  const response = await box.exports.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { mode: expected, providersInvoked: false });
  assert.equal(response.headers.get('X-Nauryz-Chat-Mode'), expected);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store, max-age=0');
  assert.equal(response.headers.get('CDN-Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Vercel-CDN-Cache-Control'), 'no-store');
}
console.log('PASS: status is force-dynamic/revalidate=0, reads runtime env on every call, browser/CDN no-store, no provider/DB/key/network.');
