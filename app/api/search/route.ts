import { NextRequest } from 'next/server';

const SEARCH_DISABLED = process.env.NAURYZ_DISABLE_SEARCH === '1';

export async function POST(req: NextRequest) {
  if (SEARCH_DISABLED) {
    return Response.json({ result: 'Web search is disabled for this test.' }, { headers: { 'X-Nauryz-Search-Mode': 'disabled' } });
  }
  if (process.env.NAURYZ_CHAT_MODE === 'mock') {
    return Response.json({ result: 'Mock-режим: внешний поиск отключён.' }, { headers: { 'X-Nauryz-Chat-Mode': 'mock' } });
  }
  try {
    const { query } = await req.json();

    // Используем fetch напрямую чтобы обойти TypeScript ошибки с web_search tool
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: req.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY || '',
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'web-search-2025-03-05',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        tools: [{ type: 'web_search_20250305', name: 'web_search' }],
        messages: [
          {
            role: 'user',
            content: `Найди актуальную информацию по запросу: ${query}. Верни краткий структурированный ответ на русском языке.`,
          },
        ],
      }),
    });

    const data = await response.json();
    const textContent = (data.content || [])
      .filter((block: any) => block.type === 'text')
      .map((block: any) => block.text)
      .join('\n');

    return Response.json({ result: textContent });
  } catch (error: any) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    return Response.json({ error: error.message }, { status: 500 });
  }
}
