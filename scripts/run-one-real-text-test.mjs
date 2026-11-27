/**
 * Local-only, single-use Anthropic connectivity probe.
 * It is deliberately separate from Next.js: no Preview deployment, RAG,
 * Supabase, image, search, or user-provided content is involved.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_MODEL = 'claude-haiku-4-5-20251001';
export const SAFE_PROBE_TEXT = 'Ответь одним словом: готово.';
const API_URL = 'https://api.anthropic.com/v1/messages';
const LOCK_FILE = path.join(os.tmpdir(), 'nauryz-ai-one-real-text-test.lock');
const RAG_VARIABLES = ['OPENAI_API_KEY', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'];

function blocked(message) {
  throw new Error(`One-shot test blocked: ${message}`);
}

export function validateOneShotEnvironment(env) {
  for (const name of ['ANTHROPIC_API_KEY', 'NAURYZ_LOCAL_ONE_SHOT', 'NAURYZ_REAL_TEXT_TEST', 'NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS', 'NAURYZ_DISABLE_RAG', 'NAURYZ_DISABLE_SEARCH']) {
    if (!env[name]) blocked(`${name} must be set; values are never printed.`);
  }
  if (env.NAURYZ_LOCAL_ONE_SHOT !== '1') blocked('NAURYZ_LOCAL_ONE_SHOT must equal "1".');
  if (env.NAURYZ_REAL_TEXT_TEST !== '1') blocked('NAURYZ_REAL_TEXT_TEST must equal "1".');
  if (env.NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS !== '1') blocked('NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS must equal "1".');
  if (env.NAURYZ_DISABLE_RAG !== '1' || env.NAURYZ_DISABLE_SEARCH !== '1') blocked('RAG and web search must both be disabled.');
  const presentRag = RAG_VARIABLES.filter(name => Boolean(env[name]));
  if (presentRag.length) blocked(`RAG environment variables are present: ${presentRag.join(', ')}.`);
}

function reserveSingleUse(lockPath) {
  let fd;
  try {
    fd = fs.openSync(lockPath, 'wx', 0o600);
    fs.writeFileSync(fd, 'consumed\n', 'utf8');
  } catch (error) {
    if (error && error.code === 'EEXIST') blocked('this machine has already consumed the one-shot test lock. Do not retry automatically.');
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

export async function executeOneRealTextTest({ env, fetchImpl = fetch, lockPath = LOCK_FILE }) {
  validateOneShotEnvironment(env);
  reserveSingleUse(lockPath);

  const response = await fetchImpl(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL_TEXT || DEFAULT_MODEL,
      max_tokens: 128,
      temperature: 0,
      messages: [{ role: 'user', content: SAFE_PROBE_TEXT }],
    }),
  });
  if (!response.ok) blocked(`Anthropic returned HTTP ${response.status}; lock remains consumed and no automatic retry is allowed.`);
  const body = await response.json();
  return {
    model: body.model || env.ANTHROPIC_MODEL_TEXT || DEFAULT_MODEL,
    inputTokens: body.usage?.input_tokens ?? null,
    outputTokens: body.usage?.output_tokens ?? null,
  };
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  if (process.env.NAURYZ_REAL_TEXT_TEST_EXECUTE !== '1') {
    blocked('NAURYZ_REAL_TEXT_TEST_EXECUTE=1 is required immediately before the live request.');
  }
  const report = await executeOneRealTextTest({ env: process.env });
  console.log(`One-shot provider probe completed: model=${report.model}, inputTokens=${report.inputTokens}, outputTokens=${report.outputTokens}.`);
  console.log('No response content or secret was logged. The local lock remains consumed.');
}
