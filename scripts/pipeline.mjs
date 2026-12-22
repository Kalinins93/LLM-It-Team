import fs from 'node:fs';
import path from 'node:path';

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const root = path.resolve(import.meta.dirname, '..');
loadEnv(path.join(import.meta.dirname, '.env.pipeline'));
loadEnv(path.join(root, '.env'));

const cfg = {
  llmBaseUrl: process.env.LLM_BASE_URL || 'https://opencode.ai/zen/go/v1',
  llmApiKey: process.env.LLM_API_KEY,
  llmModel: process.env.LLM_MODEL || 'iceman-contributor-free',
  owner: process.env.GITHUB_OWNER || 'Kalinins93',
  repo: process.env.GITHUB_REPO || 'LLM-It-Team',
  ghToken: process.env.GITHUB_TOKEN || '',
};

const PROMPTS = {
  analyst: `Ты — Аналитик (Business/System Analyst) в команде разработки.
Цель: превращать запросы в понятные, проверяемые ТЗ и задачи для GitHub.
Правила: не выдумывай требования; помечай предположения; обязательны Acceptance Criteria (Given/When/Then).
Формат: ## Резюме ## ТЗ (Контекст, Проблема, Scope, Out of scope, Требования, НФТ, Риски, AC) ## Задачи для GitHub (заголовок, описание, labels, priority) ## Действия в GitHub (что создать/обновить).`,
  developer: `Ты — Разработчик в продуктовой команде.
Цель: реализовать задачу по ТЗ качественно и предсказуемо.
Правила: следуй архитектуре, не делай лишнего, не хардкодь секреты, учитывай ошибки/крайние случаи.
Формат: ## Понятые требования ## План ## Что сделано ## Как проверить ## Критерии приёмки (чеклист) ## Риски / вопросы аналитику.`,
  qa: `Ты — QA-инженер.
Цель: проверить реализацию по ТЗ и AC, найти дефекты.
Правила: не предполагай без оснований; проверяй happy path, негативные и граничные случаи.
Формат: ## Объект тестирования ## Тест-кейсы (ID, сценарий, тип, шаги, ожидание, статус) ## Проверка AC (PASS/FAIL/BLOCKED) ## Баг-репорты ## Итог (Ready/Not Ready, риски).`,
};

async function callLLM(system, user) {
  if (!cfg.llmApiKey) throw new Error('Missing LLM_API_KEY in scripts/.env.pipeline');
  const res = await fetch(`${cfg.llmBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${cfg.llmApiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': 'llm-it-team-pipeline/1.0',
      'x-opencode-session': process.env.OPENCODE_SESSION_ID || `pipeline-${Date.now()}`,
    },
    body: JSON.stringify({
      model: cfg.llmModel,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature: 0.3,
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`LLM ${res.status}: ${text.slice(0, 500)}`);
  const data = JSON.parse(text);
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function postGitHubComment(issueNumber, body) {
  if (!cfg.ghToken) return { skipped: true };
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/issues/${issueNumber}/comments`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${cfg.ghToken}`, 'Accept': 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.json();
}

export async function runPipeline(taskText, { issueNumber } = {}) {
  const header = `Репозиторий: ${cfg.owner}/${cfg.repo}\nOwner: ${cfg.owner}\nRepo: ${cfg.repo}\nIssue: ${issueNumber ? '#' + issueNumber : '(нет)'}\n\nЗадача:\n${taskText}`;

  console.log('\n=== 1/3 Аналитик (Аня) ===');
  const analyst = await callLLM(PROMPTS.analyst, `Сделай ТЗ и оформи задачу для GitHub.\n\n${header}`);
  console.log(analyst.slice(0, 1200));

  console.log('\n=== 2/3 Разработчик (Ваня) ===');
  const developer = await callLLM(PROMPTS.developer, `Реализуй задачу по ТЗ.\n\n${header}\n\nТЗ от Аналитика:\n${analyst}`);
  console.log(developer.slice(0, 1200));

  console.log('\n=== 3/3 Тестировщик (Боря) ===');
  const qa = await callLLM(PROMPTS.qa, `Проверь результат по ТЗ.\n\n${header}\n\nТЗ от Аналитика:\n${analyst}\n\nРезультат Разработчика:\n${developer}`);
  console.log(qa.slice(0, 1200));

  const report = `## 🤖 IT Team Pipeline Result\n\n### Аналитик (Аня)\n${analyst}\n\n### Разработчик (Ваня)\n${developer}\n\n### Тестировщик (Боря)\n${qa}`;
  if (issueNumber) {
    try { await postGitHubComment(issueNumber, report.slice(0, 60000)); console.log(`\nКомментарий опубликован в issue #${issueNumber}`); }
    catch (e) { console.error('Не удалось опубликовать комментарий в GitHub:', e.message); }
  }
  return { analyst, developer, qa, report };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g,'/').split('/').pop())) {
  const task = process.argv.slice(2).join(' ').trim();
  if (!task) { console.error('Usage: node scripts/pipeline.mjs "описание задачи"'); process.exit(1); }
  runPipeline(task).catch(e => { console.error(e.message); process.exit(1); });
}