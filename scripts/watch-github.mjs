import fs from 'node:fs';
import path from 'node:path';
import { runPipeline } from './pipeline.mjs';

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

const owner = process.env.GITHUB_OWNER || 'Kalinins93';
const repo = process.env.GITHUB_REPO || 'LLM-It-Team';
const token = process.env.GITHUB_TOKEN || '';
const interval = Number(process.env.POLL_INTERVAL_MS || 30000);
const stateFile = path.join(import.meta.dirname, '.watch-state.json');

function loadState() { try { return JSON.parse(fs.readFileSync(stateFile,'utf8')); } catch { return { seen: [] }; } }
function saveState(s) { fs.writeFileSync(stateFile, JSON.stringify(s, null, 2)); }

async function gh(pathname) {
  const headers = { 'Accept': 'application/vnd.github+json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${pathname}`, { headers });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0,300)}`);
  return await res.json();
}

async function checkOnce() {
  const state = loadState();
  const seen = new Set(state.seen || []);
  const issues = await gh(`/repos/${owner}/${repo}/issues?state=open&per_page=10&sort=created&direction=desc`);
  // filter out PRs
  const realIssues = issues.filter(i => !i.pull_request);
  const fresh = realIssues.filter(i => !seen.has(i.number)).reverse();
  for (const issue of fresh) {
    console.log(`\n[watch] New issue #${issue.number}: ${issue.title}`);
    try {
      const task = `#${issue.number} ${issue.title}\n\n${issue.body || ''}`;
      await runPipeline(task, { issueNumber: issue.number });
    } catch (e) {
      console.error(`[watch] Pipeline failed for #${issue.number}:`, e.message);
    }
    seen.add(issue.number);
    state.seen = [...seen].slice(-200);
    saveState(state);
  }
}

async function main() {
  console.log(`[watch] Watching ${owner}/${repo} every ${interval/1000}s`);
  console.log('[watch] Tip: create a new GitHub issue to trigger the pipeline.');
  // mark existing issues as seen on first run (don't process old ones)
  const state = loadState();
  if (!state.initialized) {
    const issues = await gh(`/repos/${owner}/${repo}/issues?state=open&per_page=50&sort=created&direction=desc`);
    state.seen = issues.filter(i=>!i.pull_request).map(i=>i.number);
    state.initialized = true;
    saveState(state);
    console.log(`[watch] Initialized. Existing issues marked as seen: ${state.seen.join(', ') || '(none)'}`);
  }
  await checkOnce();
  setInterval(() => { checkOnce().catch(e => console.error('[watch]', e.message)); }, interval);
}

main().catch(e => { console.error(e.message); process.exit(1); });