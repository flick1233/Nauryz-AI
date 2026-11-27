/**
 * Offline-only guard for planning one real Anthropic text request.
 * This file deliberately imports no SDK and performs no network I/O.
 */
import { SAFE_PROBE_TEXT } from './run-one-real-text-test.mjs';

const required = ['ANTHROPIC_API_KEY', 'NAURYZ_DISABLE_RAG', 'NAURYZ_DISABLE_SEARCH', 'NAURYZ_LOCAL_ONE_SHOT', 'NAURYZ_REAL_TEXT_TEST', 'NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS', 'NAURYZ_REAL_TEXT_TEST_TEXT'];
const ragVariables = ['OPENAI_API_KEY', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'];
const maxTextChars = 240;
const defaultModel = 'claude-haiku-4-5-20251001';

function fail(message) {
  console.error(`Preflight blocked: ${message}`);
  process.exitCode = 1;
}

for (const name of required) {
  if (!process.env[name]) fail(`${name} must be set (its value is never printed).`);
}
if (process.env.NAURYZ_LOCAL_ONE_SHOT !== '1') fail('NAURYZ_LOCAL_ONE_SHOT must be exactly "1".');
if (process.env.NAURYZ_DISABLE_RAG !== '1') fail('NAURYZ_DISABLE_RAG must be exactly "1".');
if (process.env.NAURYZ_DISABLE_SEARCH !== '1') fail('NAURYZ_DISABLE_SEARCH must be exactly "1".');
if (process.env.NAURYZ_REAL_TEXT_TEST !== '1') fail('NAURYZ_REAL_TEXT_TEST must be exactly "1".');
if (process.env.NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS !== '1') fail('NAURYZ_REAL_TEXT_TEST_MAX_REQUESTS must be exactly "1".');

const presentRagVariables = ragVariables.filter(name => Boolean(process.env[name]));
if (presentRagVariables.length) fail(`RAG isolation failed; remove these variables from the test process: ${presentRagVariables.join(', ')}.`);

const text = process.env.NAURYZ_REAL_TEXT_TEST_TEXT ?? '';
if (!text.trim()) fail('test text must not be blank.');
if (text.length > maxTextChars) fail(`test text exceeds the ${maxTextChars}-character cap.`);
if (/[\r\n]/.test(text)) fail('test text must be a single line.');
if (text !== SAFE_PROBE_TEXT) fail('test text must match the fixed safe probe; no user data is permitted.');

if (process.exitCode) process.exit(process.exitCode);

const model = process.env.ANTHROPIC_MODEL_TEXT || defaultModel;
console.log('Offline preflight passed.');
console.log(`Text model: ${model}`);
console.log(`Text cap: ${maxTextChars} characters; server output cap: 2048 tokens.`);
console.log('RAG variables are absent and NAURYZ_DISABLE_RAG=1; NAURYZ_DISABLE_SEARCH=1 blocks a second web-search call.');
console.log('This script does not call Anthropic and does not enforce a deployed runtime limit. A separate approved, branch-scoped deployment is required before any real request.');
