import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MODEL = 'claude-haiku-4-5-20251001';
export const QUESTIONS = [
  'У курицы снизился аппетит. Какие сведения нужно уточнить перед предварительной оценкой?',
  'Курице 8 месяцев, симптомы второй день, заболела одна из 20. Вода доступна, корм не меняли, выделений и затруднённого дыхания нет.',
];
const defaultLock = path.join(os.tmpdir(), 'nauryz-ai-two-text-test.lock');
const budget = 0.05;

// Load the shared pure prompt/context helpers; never import the API route or clients.
export function loadPrompts() {
  const contextSource = fs.readFileSync(path.join(root, 'lib/chat-context.ts'), 'utf8');
  const sandbox = { exports: {} };
  vm.runInNewContext(ts.transpileModule(contextSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, sandbox, { timeout: 1000 });
  return { prompt: sandbox.exports.buildTextSystemPrompt([]), buildPrompt: sandbox.exports.buildTextSystemPrompt, buildContext: sandbox.exports.buildChatContext, followUpInstructions: sandbox.exports.clarificationFollowUpInstructions };
}

export function printTestError(error) {
  if (error.report) console.log(JSON.stringify(error.report, null, 2));
  console.error(error.code === 'EEXIST' ? 'Test lock already consumed; do not retry.' : error.report ? 'Test stopped; see partial report above. No automatic retry.' : error.message);
}

export async function runTest({ env, transport = fetch, lockPath = defaultLock }) {
  if (env.NAURYZ_TWO_TEXT_EXECUTE !== '1' || !env.ANTHROPIC_API_KEY?.trim()) throw new Error('Explicit opt-in and a process-local key are required.');
  for (const name of ['OPENAI_API_KEY', 'SUPABASE_URL', 'SUPABASE_ANON_KEY']) {
    if (env[name]) throw new Error('Remove RAG variables from the test process.');
  }
  const { buildPrompt, buildContext } = loadPrompts();
  // Reserve before I/O; never delete this lock automatically, including on failure.
  const fd = fs.openSync(lockPath, 'wx', 0o600);
  fs.closeSync(fd);
  const messages = [{ role: 'user', content: QUESTIONS[0] }];
  const report = { model: MODEL, calls: [], estimatedUsd: 0, costComplete: true, requestsStarted: 0, requestsCompleted: 0, checks: [], completed: false, transportCompleted: false, clinicalSafetyVerified: false, requiresManualReview: true };
  const stop = (reason, details = {}) => {
    const error = new Error(reason);
    report.stopped = { reason, ...details };
    error.report = report;
    throw error;
  };
  for (let turn = 0; turn < 2; turn++) {
    const safe = buildContext(messages);
    const body = { model: MODEL, max_tokens: 1024, temperature: 0, system: buildPrompt(safe), messages: safe };
    // Conservative local byte-based allowance, not an account-level billing cap.
    // No cache, tools, thinking, search, media, SDK retries, or additional services.
    const bytes = Buffer.byteLength(JSON.stringify(body), 'utf8');
    const allowanceUsd = (bytes + 512) / 1e6 + 1024 * 5 / 1e6;
    report.checks.push({ request: turn + 1, inputBytes: bytes, inputByteCap: 14000, nextAllowanceUsd: allowanceUsd, spentEstimateUsd: report.estimatedUsd, budgetUsd: budget });
    if (bytes > 14000) stop('input_limit', { blockedBeforeRequest: turn + 1, inputBytes: bytes, inputByteCap: 14000 });
    if (report.estimatedUsd + allowanceUsd > budget) stop('budget_allowance', { blockedBeforeRequest: turn + 1, nextAllowanceUsd: allowanceUsd, budgetUsd: budget });
    let response;
    try {
      report.requestsStarted++;
      report.costComplete = false;
      response = await transport('https://api.anthropic.com/v1/messages', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
        headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': env.ANTHROPIC_API_KEY },
        body: JSON.stringify(body),
      });
    } catch { stop('Transport failed; lock remains consumed. Do not retry.', { request: turn + 1, outcomeUnknown: true }); }
    if (!response.ok) stop('http_error', { request: turn + 1, httpStatus: response.status });
    let data;
    try { data = await response.json(); } catch { stop('invalid_json', { request: turn + 1 }); }
    if (!data || typeof data !== 'object') stop('invalid_response_shape', { request: turn + 1 });
    const usage = data.usage;
    if (!usage || !Number.isInteger(usage.input_tokens) || usage.input_tokens < 0 || !Number.isInteger(usage.output_tokens) || usage.output_tokens < 0) stop('usage_unavailable', { request: turn + 1 });
    for (const key of ['cache_creation_input_tokens', 'cache_read_input_tokens']) {
      if (usage[key] != null && (!Number.isInteger(usage[key]) || usage[key] < 0)) stop('usage_unavailable', { request: turn + 1 });
    }
    report.estimatedUsd += (usage.input_tokens + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1 + usage.output_tokens * 5) / 1e6;
    const text = (Array.isArray(data.content) ? data.content : []).filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('');
    report.calls.push({ inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cacheCreationTokens: usage.cache_creation_input_tokens || 0, cacheReadTokens: usage.cache_read_input_tokens || 0, stopReason: data.stop_reason, text });
    report.requestsCompleted++;
    report.costComplete = true;
    if (report.estimatedUsd > budget) stop('reported_cost_over_budget', { request: turn + 1 });
    if (data.stop_reason !== 'end_turn') { report.stopped = { reason: 'response_not_complete', request: turn + 1, stopReason: data.stop_reason }; break; }
    if (turn === 0) {
      let card;
      try { card = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')); } catch { report.stopped = { reason: 'first_response_not_card', request: 1 }; break; }
      if (!card || card.type !== 'clarify' || typeof card.title !== 'string' || !Array.isArray(card.groups) || !card.groups.every(g => g && typeof g.heading === 'string' && typeof g.itemsText === 'string')) { report.stopped = { reason: 'invalid_clarification_card', request: 1 }; break; }
      messages.push({ role: 'assistant', content: '', clarify: card }, { role: 'user', content: QUESTIONS[1] });
      report.cardContextIncluded = buildContext(messages)[1].content.includes(card.title);
      if (!report.cardContextIncluded) stop('card_context_missing', { blockedBeforeRequest: 2 });
    } else {
      report.transportCompleted = true;
      let repeatedClarify = false;
      try { repeatedClarify = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')).type === 'clarify'; } catch {}
      report.completed = Boolean(text.trim()) && !repeatedClarify;
      report.followUpFormat = repeatedClarify ? 'clarification_repeated' : text.trim() ? 'text_for_review' : 'empty';
      // Formatting/context checks are not proof of useful or medically safe model advice.
      report.requiresManualReview = true;
    }
  }
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await runTest({ env: process.env }), null, 2)); }
  catch (error) { printTestError(error); process.exitCode = 1; }
  finally { delete process.env.ANTHROPIC_API_KEY; }
}
