/** Local browser fault harness. No keys, remote targets, or real provider requests. */
import http from 'node:http';
const target = 'http://127.0.0.1:3015';
const audit = [];
const retries = new Set();
async function assertMock() {
  const response = await fetch(target + '/api/chat/status', { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok || (await response.json()).mode !== 'mock') throw new Error('Upstream mock mode not confirmed');
}
await assertMock();
const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/__mock-audit' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(audit)); return;
    }
    if (req.url === '/api/chat' && req.method === 'POST') {
      let raw = ''; for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 1000000) throw new Error('Test payload too large'); }
      const messages = JSON.parse(raw).messages;
      if (!Array.isArray(messages)) throw new Error('Invalid messages');
      const last = messages.at(-1)?.content || '';
      const tag = last.match(/\[fault:([a-z-]+)\]/)?.[1] || 'normal';
      audit.push({ tag, messages: messages.length, userCopies: messages.filter(m => m.role === 'user' && m.content === last).length, transportErrorInHistory: messages.some(m => /Ошибка API|Ошибка сети|Network error/.test(m.content || '')) });
      // Fail closed even if the upstream process was restarted with different settings.
      await assertMock();
      const firstDrop = tag === 'retry-drop' && !retries.has(last);
      if (firstDrop) retries.add(last);
      if (tag === 'http' || (tag === 'retry' && !retries.has(last))) {
        retries.add(last); res.writeHead(503, { 'content-type': 'text/plain' }); res.end('LOCAL TEST: non-JSON HTTP error'); return;
      }
      if (tag === 'drop' || firstDrop || tag === 'missing-cost' || tag === 'error-marker') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'X-Nauryz-Chat-Mode': 'mock', 'cache-control': 'no-store' });
        res.write('LOCAL TEST partial response. ');
        const timer = setTimeout(() => {
          if (tag === 'drop' || firstDrop) res.destroy();
          else res.end(tag === 'error-marker' ? '\n___ERROR___{"error":"stream_interrupted"}' : 'No completion marker.');
        }, 1200);
        res.on('close', () => clearTimeout(timer)); return;
      }
      if (tag === 'truncated') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'X-Nauryz-Chat-Mode': 'mock' });
        res.end('LOCAL TEST unfinished answer.\n___COST___{"costUsd":0.0123}\n___ERROR___{"error":"response_incomplete"}'); return;
      }
      if (tag === 'nonzero') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'X-Nauryz-Chat-Mode': 'mock' });
        res.end('LOCAL TEST: synthetic cost, no API expense.\n___COST___{"costUsd":0.0123}'); return;
      }
      const upstream = http.request(target + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' } }, incoming => { res.writeHead(incoming.statusCode, incoming.headers); incoming.pipe(res); });
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Local upstream error'); });
      res.on('close', () => upstream.destroy()); upstream.end(raw); return;
    }
    // Proxy only to the fixed loopback target; never resolve incoming URLs as destinations.
    if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw new Error('Local path required');
    const upstream = http.request({ hostname: '127.0.0.1', port: 3015, path: req.url, method: req.method, headers: req.headers }, incoming => { res.writeHead(incoming.statusCode, incoming.headers); incoming.pipe(res); });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Local upstream error'); });
    req.pipe(upstream);
  } catch { if (!res.headersSent) res.writeHead(503, { 'content-type': 'text/plain' }); res.end('Local test blocked; mock upstream not confirmed or invalid input.'); }
});
server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const upstream = http.request({ hostname: '127.0.0.1', port: 3015, path: req.url, headers: req.headers });
  upstream.on('upgrade', (response, peer, upstreamHead) => {
    peer.on('error', () => peer.destroy());
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(response.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    if (head.length) peer.write(head); if (upstreamHead.length) socket.write(upstreamHead);
    peer.pipe(socket); socket.pipe(peer);
  });
  upstream.on('error', () => socket.destroy()); upstream.end();
});
server.listen(3016, '127.0.0.1', () => console.log('Local-only fault harness: http://127.0.0.1:3016 ; read-only counts: /__mock-audit'));
