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
  assert.equal(extractEmbeddedClarify('Текст ' + JSON.stringify({ type: 'clarify', title: 'Без вопросов', groups: [] })), null, 'needs a question group');
  assert.equal(extractEmbeddedClarify('Текст ' + JSON.stringify({ type: 'clarify', groups: card.groups })), null, 'needs a title');
  assert.equal(extractEmbeddedClarify('Обычный ответ без карточки.'), null);
});
test('a typed card missing optional fields is still a card (observed: no causesPreview)', async () => {
  const { extractEmbeddedClarify } = await import('../lib/clarify-response.ts');
  // Shape of the production reply: lead-in, then a typed card without causesPreview.
  const observed = { type: 'clarify', title: 'Хромота у курицы', intro: 'Нужны данные о начале проблемы',
    groups: [{ heading: 'Возраст и начало', itemsText: 'Сколько месяцев курице?' }, { heading: 'Опора', itemsText: 'Левая, правая или обе?' }],
    closing: '**Срочно к ветеринару**, если курица не может встать.' };
  const result = extractEmbeddedClarify('Уточню несколько важных деталей, чтобы помочь вам правильно:\n\n' + JSON.stringify(observed));
  assert.deepEqual(result.clarify, { title: observed.title, intro: observed.intro, groups: observed.groups, causesPreview: [], closing: observed.closing });
  assert.equal(result.note, '');
  // Whole reply is the card (JSON mode); intro/closing missing; unknown keys and bad groups dropped.
  const bare = extractEmbeddedClarify(JSON.stringify({ type: 'clarify', title: 'T', groups: [{ heading: 'H', itemsText: 'Q' }, { heading: 'x' }], extra: 1 }));
  assert.deepEqual(bare.clarify, { title: 'T', intro: '', groups: [{ heading: 'H', itemsText: 'Q' }], causesPreview: [], closing: '' });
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
