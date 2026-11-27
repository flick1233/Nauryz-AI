import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTest, printTestError } from './run-two-text-test.mjs';

// Dedicated authorization/lock for the approved post-fix test. Never reset the original lock.
export const FOLLOWUP_V2_LOCK = path.join(os.tmpdir(), 'nauryz-ai-two-text-followup-v2.lock');

export async function runFollowUpV2({ env, transport, lockPath = FOLLOWUP_V2_LOCK }) {
  if (env.NAURYZ_FOLLOWUP_V2_EXECUTE !== '1') throw new Error('Explicit follow-up v2 opt-in required.');
  return runTest({ env: { ...env, NAURYZ_TWO_TEXT_EXECUTE: '1' }, transport, lockPath });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await runFollowUpV2({ env: process.env }), null, 2)); }
  catch (error) {
    printTestError(error);
    process.exitCode = 1;
  } finally { delete process.env.ANTHROPIC_API_KEY; }
}
