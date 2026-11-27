import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTest, printTestError } from './run-two-text-test.mjs';

// Separate single-use reservation for the approved health-safety revision test.
export const HEALTH_V3_LOCK = path.join(os.tmpdir(), 'nauryz-ai-two-text-health-v3.lock');

export async function runHealthV3({ env, transport, lockPath = HEALTH_V3_LOCK }) {
  if (env.NAURYZ_HEALTH_V3_EXECUTE !== '1') throw new Error('Explicit health v3 opt-in required.');
  return runTest({ env: { ...env, NAURYZ_TWO_TEXT_EXECUTE: '1' }, transport, lockPath });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await runHealthV3({ env: process.env }), null, 2)); }
  catch (error) {
    printTestError(error);
    process.exitCode = 1;
  } finally { delete process.env.ANTHROPIC_API_KEY; }
}
