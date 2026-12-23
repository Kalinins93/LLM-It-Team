const http = require('http');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const REPO = process.env.REPO || 'C:\\Users\\ilkalinin\\LLM-It-Team';
const DIFY = process.env.DIFY || 'C:\\Users\\ilkalinin\\dify\\docker';
const PORT = process.env.PORT || 4016;
const IMAGE = process.env.IMAGE || 'ghcr.io/kalinins93/llm-it-team:latest';
const PROD_IMAGE = process.env.PROD_IMAGE || 'interview-prep:prod';
const PROD_NAME = process.env.PROD_NAME || 'interview-prep-prod';
const PROD_PORT = process.env.PROD_PORT || '3001';

function run(cmd, cwd=REPO) {
  return new Promise((resolve) => {
    exec(cmd, { cwd, windowsHide: true, timeout: 300000, shell: 'powershell.exe' }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err && err.code ? err.code : 0, stdout: String(stdout||'').slice(-4000), stderr: String(stderr||'').slice(-4000) });
    });
  });
}

const actions = {
  status: () => run('git status --short; echo "---"; docker ps --format "{{.Names}} {{.Status}}" | Select-Object -First 15'),
  test: () => run('node tests/smoke.js'),
  deploy: () => run("Get-Process -Name node -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Process node -ArgumentList 'server.js' -WorkingDirectory '" + REPO + "'; Start-Sleep -Seconds 1; Invoke-RestMethod http://127.0.0.1:3001/api/health | ConvertTo-Json -Compress"),
  git_push: () => run('git add -A; if(git status --short){ git -c user.name="Kalinins93" -c user.email="kalinins93@mail.ru" commit -m "Auto update from Dify pipeline"; git push } else { "nothing to commit" }'),
  docker_ps: () => run('docker compose ps', DIFY),
  docker_up: () => run('docker compose up -d', DIFY),
  docker_down: () => run('docker compose down', DIFY),
  docker_logs: () => run('docker compose logs --tail 50', DIFY),
  docker_restart: () => run('docker compose restart', DIFY),
  docker_build: () => run(`docker build -t ${IMAGE} .` , REPO),
  docker_push: () => run(`docker push ${IMAGE}`, REPO),
  docker_build_test_cleanup: () => run(`
$tag = "interview-prep-test:$([guid]::NewGuid().ToString().Substring(0,8))"
$container = "interview-prep-test-" + [guid]::NewGuid().ToString().Substring(0,8)
try {
  docker build -t $tag . | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "build failed" }
  docker run -d --name $container -p 127.0.0.1:3002:3001 $tag | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "run failed" }
  Start-Sleep -Seconds 2
  $health = Invoke-RestMethod http://127.0.0.1:3002/api/health
  $health | ConvertTo-Json -Compress
  if ($LASTEXITCODE -ne 0) { throw "health check failed" }
}
finally {
  docker rm -f $container 2>$null | Out-Null
  docker rmi -f $tag 2>$null | Out-Null
}
`, REPO),
  deploy_prod: () => run(`
docker build -t ${PROD_IMAGE} . | Out-Host
if ($LASTEXITCODE -ne 0) { throw "build failed" }
docker rm -f ${PROD_NAME} 2>$null | Out-Null
docker run -d --name ${PROD_NAME} --restart unless-stopped -p 127.0.0.1:${PROD_PORT}:3001 ${PROD_IMAGE} | Out-Host
if ($LASTEXITCODE -ne 0) { throw "run failed" }
Start-Sleep -Seconds 2
Invoke-RestMethod http://127.0.0.1:${PROD_PORT}/api/health | ConvertTo-Json -Compress
`, REPO),
};

const server = http.createServer(async (req, res) => {
  if (req.method !== 'POST') { res.writeHead(405); return res.end('POST only'); }
  let body=''; req.on('data',c=>body+=c); req.on('end', async ()=>{
    try {
      const payload = JSON.parse(body||'{}');
      const {action, cmd, file, content, files} = payload;
      if (action === 'apply_files' && Array.isArray(files)) {
        for (const f of files) {
          const target = path.resolve(REPO, f.path || '');
          if (!target.startsWith(path.resolve(REPO))) { res.writeHead(400); return res.end(JSON.stringify({ok:false,error:'path outside repo'})); }
          fs.mkdirSync(path.dirname(target), {recursive:true});
          fs.writeFileSync(target, String(f.content ?? ''), 'utf8');
        }
        res.writeHead(200, {'Content-Type':'application/json'}); return res.end(JSON.stringify({ok:true, action, count: files.length}));
      }
      if (action === 'docker_cmd' && typeof cmd === 'string') {
        if (!/^(ps|up -d|down|restart|logs --tail \d+|build.*|push.*|images.*)$/.test(cmd.trim())) { res.writeHead(400); return res.end(JSON.stringify({ok:false,error:'command not allowed'})); }
        const out = await run('docker compose ' + cmd, DIFY);
        res.writeHead(200, {'Content-Type':'application/json'}); return res.end(JSON.stringify({action, cmd, ...out}));
      }
      if (action === 'run_cmd' && typeof cmd === 'string') {
        const out = await run(cmd, REPO);
        res.writeHead(200, {'Content-Type':'application/json'}); return res.end(JSON.stringify({action, ...out}));
      }
      if (action === 'write_file' && typeof file === 'string') {
        const target = path.resolve(REPO, file);
        if (!target.startsWith(path.resolve(REPO))) { res.writeHead(400); return res.end(JSON.stringify({ok:false,error:'path outside repo'})); }
        fs.mkdirSync(path.dirname(target), {recursive:true});
        fs.writeFileSync(target, String(content ?? ''), 'utf8');
        res.writeHead(200, {'Content-Type':'application/json'}); return res.end(JSON.stringify({ok:true, action, file}));
      }
      if (action === 'read_file' && typeof file === 'string') {
        const target = path.resolve(REPO, file);
        if (!target.startsWith(path.resolve(REPO))) { res.writeHead(400); return res.end(JSON.stringify({ok:false,error:'path outside repo'})); }
        const data = fs.existsSync(target) ? fs.readFileSync(target,'utf8').slice(-8000) : null;
        res.writeHead(200, {'Content-Type':'application/json'}); return res.end(JSON.stringify({ok:true, action, file, data}));
      }
      if (!actions[action]) { res.writeHead(400); return res.end(JSON.stringify({ok:false,error:'unknown action', allowed:[...Object.keys(actions),'docker_cmd','run_cmd','write_file','read_file','apply_files']})); }
      const out = await actions[action]();
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end(JSON.stringify({action, ...out}));
    } catch(e){ res.writeHead(500); res.end(JSON.stringify({ok:false,error:String(e.message||e)})); }
  });
});
server.listen(PORT,'127.0.0.1',()=>console.log('runner on '+PORT));
