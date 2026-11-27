import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClarifyJson, preserveLiteralResponse } from '../lib/clarify-response.ts';
const card = { title: 'Хромота у курицы — уточняющие вопросы', intro: 'Уточните признаки',
  groups: [{ heading: 'Какая лапа', itemsText: 'Левая, правая или обе?' }], causesPreview: [], closing: 'Пришлите фото' };
test('complete observed clarify schema works without type, with type, and in a complete JSON fence', () => {
  for (const data of [card, { type: 'clarify', ...card }]) {
    for (const raw of [JSON.stringify(data), '```json\n' + JSON.stringify(data) + '\n```']) {
      assert.deepEqual(parseClarifyJson(raw), card);
    }
  }
});
test('arbitrary, partial, wrongly typed and embedded JSON is not treated as a card', () => {
  for (const data of [{ title: 'example' }, { ...card, type: 'other' }, { ...card, groups: [] },
    { ...card, groups: [{ heading: 'x', itemsText: { code: 1 } }] }, { ...card, extra: true },
    { ...card, causesPreview: [1] }, null, [card]]) assert.throws(() => parseClarifyJson(JSON.stringify(data)));
  assert.throws(() => parseClarifyJson('Example:\n```json\n' + JSON.stringify(card) + '\n```'));
  assert.throws(() => parseClarifyJson('```json\n' + JSON.stringify(card)));
});
test('explicit code/JSON requests retain literal text, including follow-up turns', () => {
  for (const content of ['Покажи JSON карточки', 'Write code', 'JSON үлгісін көрсет', 'Пример кода']) {
    assert.equal(preserveLiteralResponse([{ role: 'user', content }, { role: 'user', content: 'Ещё пример' }]), true);
  }
  assert.equal(preserveLiteralResponse([{ role: 'user', content: 'Курица хромает, что делать?' },
    { role: 'assistant', content: JSON.stringify(card) }]), false);
});
test('an explicitly typed card wrapped in prose is recovered and the prose kept as a note', async () => {
  const { extractEmbeddedClarify, embeddedClarifyStart } = await import('../lib/clarify-response.ts');
  const wire = JSON.stringify({ type: 'clarify', ...card });
  const urgent = '**Тревожные признаки:**\n- Птица не может встать';
  // Observed reply: lead-in, card, then urgent signs.
  const mixed = extractEmbeddedClarify(`Мне нужны уточнения:\n\n${wire}\n\n${urgent}`);
  assert.deepEqual(mixed.clarify, card);
  assert.equal(mixed.note, urgent, 'announcing lead-in is dropped, urgent signs are kept');
  // Card first, then prose (would fail the strict whole-text parser).
  assert.deepEqual(extractEmbeddedClarify(`${wire}\n${urgent}`), { clarify: card, note: urgent });
  // Fenced card inside prose; braces inside strings do not end the object early.
  const tricky = { type: 'clarify', ...card, intro: 'Скобки { и } в тексте' };
  const fenced = extractEmbeddedClarify('Вот:\n```json\n' + JSON.stringify(tricky) + '\n```\nПосле');
  assert.equal(fenced.clarify.intro, 'Скобки { и } в тексте');
  assert.equal(fenced.note, 'После', 'closing fence is stripped, lead-in ending with a colon is dropped');
  assert.equal(embeddedClarifyStart('Текст ```json\n{"type":"clarify"'), 'Текст '.length, 'hiding starts at the fence');
});
test('untyped, partial or invalid embedded JSON is not turned into a card', async () => {
  const { extractEmbeddedClarify } = await import('../lib/clarify-response.ts');
  assert.equal(extractEmbeddedClarify('Пример: ' + JSON.stringify(card)), null, 'type is required inside prose');
  assert.equal(extractEmbeddedClarify('Текст ' + JSON.stringify({ type: 'clarify', ...card }).slice(0, -5)), null);
  assert.equal(extractEmbeddedClarify('Текст ' + JSON.stringify({ type: 'clarify', ...card, extra: 1 })), null);
  assert.equal(extractEmbeddedClarify('Обычный ответ без карточки.'), null);
});
test('streaming display never shows a clarify card, even partially, but keeps ordinary braces', async () => {
  const { visibleStreamText } = await import('../lib/chat-stream.ts');
  const cases = [
    ['Уточнения:\n\n{"ty', 'Уточнения:'], ['Уточнения:\n\n{', 'Уточнения:'], ['Текст ```js', 'Текст'],
    ['Текст ```json\n{"type":"cla', 'Текст'], ['Уточнения:\n{"type":"clarify","title":"x"', 'Уточнения:'],
    ['Формула {a}', 'Формула {a}'], ['Код `x`', 'Код `x`'], ['Пример {"name": 1}', 'Пример {"name": 1}'],
    ['Обычный текст', 'Обычный текст'], ['Ответ\n___COST___{"costUsd":0}', 'Ответ'],
  ];
  for (const [input, expected] of cases) assert.equal(visibleStreamText(input), expected, JSON.stringify(input));
});
