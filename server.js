const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 3001;
const root = __dirname;
const dataPath = path.join(root, 'data', 'content.json');

function loadData() {
  return JSON.parse(fs.readFileSync(dataPath, 'utf8'));
}

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object';
  res.writeHead(status, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}

function serveStatic(reqPath, res) {
  const safe = reqPath === '/' ? '/index.html' : reqPath;
  const file = path.join(root, 'public', path.normalize(safe).replace(/^([.][.][/\\])+/, ''));
  if (!file.startsWith(path.join(root, 'public'))) return send(res, 403, 'Forbidden');
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'Not found');
  const ext = path.extname(file).toLowerCase();
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const p = parsed.pathname || '/';

  if (req.method === 'GET' && p === '/api/health') return send(res, 200, { ok: true, service: 'interview-prep', ts: new Date().toISOString() });
  if (req.method === 'GET' && p === '/api/questions') {
    const data = loadData();
    const { role, level } = parsed.query;
    let items = data.questions;
    if (role) items = items.filter(x => x.role === role);
    if (level) items = items.filter(x => x.level === level);
    return send(res, 200, { items, total: items.length });
  }
  if (req.method === 'GET' && p === '/api/questions/random') {
    const data = loadData();
    const { role, level } = parsed.query;
    let items = data.questions;
    if (role) items = items.filter(x => x.role === role);
    if (level) items = items.filter(x => x.level === level);
    if (!items.length) return send(res, 404, { ok:false, error:'No questions for filter' });
    const item = items[Math.floor(Math.random() * items.length)];
    return send(res, 200, { item });
  }
  if (req.method === 'GET' && p === '/api/checklists') return send(res, 200, { items: loadData().checklists });
  if (req.method === 'POST' && p === '/api/practice/check') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { id, answer } = JSON.parse(body || '{}');
        const q = loadData().questions.find(x => x.id === Number(id));
        if (!q) return send(res, 404, { ok: false, error: 'Question not found' });
        const expected = q.a.toLowerCase().split(/\W+/).filter(w => w.length > 4);
        const got = String(answer || '').toLowerCase().split(/\W+/);
        const hits = expected.filter(w => got.includes(w));
        const score = expected.length ? Math.round((hits.length / expected.length) * 100) : 0;
        return send(res, 200, { ok: true, id: q.id, score, hits: hits.slice(0, 8), reference: q.a });
      } catch (e) { return send(res, 400, { ok: false, error: 'Invalid JSON' }); }
    });
    return;
  }

  if (req.method === 'GET') return serveStatic(p, res);
  return send(res, 405, { ok: false, error: 'Method not allowed' });
});

server.listen(PORT, () => console.log(`Interview Prep running at http://localhost:${PORT}`));
