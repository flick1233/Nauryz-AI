import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTest, printTestError } from './run-two-text-test.mjs';

export const COMPACT_V4_LOCK = path.join(os.tmpdir(), 'nauryz-ai-two-text-compact-v4.lock');
export async function runCompactV4({ env, transport, lockPath = COMPACT_V4_LOCK }) {
  if (env.NAURYZ_COMPACT_V4_EXECUTE !== '1') throw new Error('Explicit compact v4 opt-in required.');
  return runTest({ env: { ...env, NAURYZ_TWO_TEXT_EXECUTE: '1' }, transport, lockPath });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await runCompactV4({ env: process.env }), null, 2)); }
  catch (error) { printTestError(error); process.exitCode = 1; }
  finally { delete process.env.ANTHROPIC_API_KEY; }
}
