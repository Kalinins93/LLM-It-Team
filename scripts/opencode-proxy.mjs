import http from 'node:http';
import https from 'node:https';

const TARGET = new URL(process.env.TARGET_URL || 'https://opencode.ai/zen/go/v1');
const PORT = Number(process.env.PORT || 4015);
const SESSION = process.env.OPENCODE_SESSION_ID || 'dify-pipeline';

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    let body = Buffer.concat(chunks);
    try {
      const ct = (req.headers['content-type'] || '').toLowerCase();
      if (ct.includes('application/json') && body.length) {
        const j = JSON.parse(body.toString('utf8'));
        delete j.user; // OpenCode Go rejects this field
        body = Buffer.from(JSON.stringify(j));
      }
    } catch {}
    const incoming = new URL(req.url || '/', 'http://localhost');
    let suffix = incoming.pathname;
    if (suffix.startsWith('/v1')) suffix = suffix.slice(3);
    const targetPath = (TARGET.pathname.replace(/\/$/, '') + suffix) + incoming.search;
    const headers = { ...req.headers, host: TARGET.host, 'x-opencode-session': SESSION, 'user-agent': 'llm-it-team-dify/1.0', 'content-length': String(body.length) };
    delete headers['host']; headers['host'] = TARGET.host;
    const opts = { protocol: TARGET.protocol, hostname: TARGET.hostname, port: TARGET.port || 443, method: req.method, path: targetPath, headers };
    const proxy = https.request(opts, (up) => { res.writeHead(up.statusCode || 502, up.headers); up.pipe(res); });
    proxy.on('error', (e) => { res.writeHead(502, {'content-type':'application/json'}); res.end(JSON.stringify({error:e.message})); });
    proxy.write(body);
    proxy.end();
  });
});
server.listen(PORT, '127.0.0.1', () => console.log(`proxy listening on http://127.0.0.1:${PORT} -> ${TARGET.href}`));