import fs from 'node:fs';
import path from 'node:path';

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const root = path.resolve(import.meta.dirname, '..');
loadEnv(path.join(import.meta.dirname, '.env.pipeline'));
loadEnv(path.join(root, '.env'));

const cfg = {
  baseUrl: process.env.DIFY_BASE_URL || 'http://localhost:3000/v1',
  anya: process.env.ANYA_API_KEY,
  vanya: process.env.VANYA_API_KEY,
  borya: process.env.BORYA_API_KEY,
  owner: process.env.GITHUB_OWNER || 'Kalinins93',
  repo: process.env.GITHUB_REPO || 'LLM-It-Team',
  ghToken: process.env.GITHUB_TOKEN || '',
};

async function callDify(apiKey, query, conversationId = '') {
  if (!apiKey) throw new Error('Missing Dify API key');
  const res = await fetch(`${cfg.baseUrl}/chat-messages`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ inputs: {}, query, response_mode: 'streaming', user: 'github-pipeline', conversation_id: conversationId || '' }),
  });
  if (!res.ok) throw new Error(`Dify ${res.status}: ${(await res.text()).slice(0, 500)}`);
  const raw = await res.text();
  let answer = '';
  let convId = conversationId || '';
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const evt = JSON.parse(payload);
      if (evt.conversation_id) convId = evt.conversation_id;
      if ((evt.event === 'agent_message' || evt.event === 'message') && evt.answer) answer += evt.answer;
      if (evt.event === 'message_end' && !answer && evt.answer) answer = evt.answer;
      if (evt.event === 'error') throw new Error(evt.message || evt.code || 'Dify stream error');
    } catch (e) { /* ignore partial JSON */ }
  }
  return { answer, conversationId: convId };
}

async function postGitHubComment(issueNumber, body) {
  if (!cfg.ghToken) return { skipped: true };
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/issues/${issueNumber}/comments`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${cfg.ghToken}`, 'Accept': 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.json();
}

export async function runPipeline(taskText, { issueNumber } = {}) {
  const header = `Репозиторий: ${cfg.owner}/${cfg.repo}\nOwner: ${cfg.owner}\nRepo: ${cfg.repo}\nIssue: ${issueNumber ? '#' + issueNumber : '(нет)'}\n\nЗадача:\n${taskText}`;

  console.log('\n=== 1/3 Аналитик (Аня) ===');
  const a = await callDify(cfg.anya, `Сделай ТЗ и создай/оформи issue в GitHub.\n\n${header}\n\nНужно: ТЗ + Acceptance Criteria + что записать в GitHub issue.`);
  console.log(a.answer.slice(0, 1000));

  console.log('\n=== 2/3 Разработчик (Ваня) ===');
  const v = await callDify(cfg.vanya, `Реализуй задачу по ТЗ.\n\n${header}\n\nТЗ от Аналитика:\n${a.answer}\n\nДай план, изменения, как проверить, риски.`);
  console.log(v.answer.slice(0, 1000));

  console.log('\n=== 3/3 Тестировщик (Боря) ===');
  const b = await callDify(cfg.borya, `Проверь результат по ТЗ.\n\n${header}\n\nТЗ от Аналитика:\n${a.answer}\n\nРезультат Разработчика:\n${v.answer}\n\nДай тест-кейсы, проверку AC, баг-репорты, итог Ready/Not Ready.`);
  console.log(b.answer.slice(0, 1000));

  const report = `## 🤖 IT Team Pipeline Result\n\n### Аналитик (Аня)\n${a.answer}\n\n### Разработчик (Ваня)\n${v.answer}\n\n### Тестировщик (Боря)\n${b.answer}`;
  if (issueNumber) {
    try { await postGitHubComment(issueNumber, report.slice(0, 60000)); console.log(`\nКомментарий опубликован в issue #${issueNumber}`); }
    catch (e) { console.error('Не удалось опубликовать комментарий в GitHub:', e.message); }
  }
  return { analyst: a.answer, developer: v.answer, qa: b.answer, report };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g,'/')}` || process.argv[1]?.endsWith('pipeline.mjs')) {
  const task = process.argv.slice(2).join(' ').trim();
  if (!task) { console.error('Usage: node scripts/pipeline.mjs "описание задачи"'); process.exit(1); }
  runPipeline(task).catch(e => { console.error(e.message); process.exit(1); });
}