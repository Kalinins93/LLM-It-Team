const http = require('http');
const { exec } = require('child_process');
const path = require('path');
const REPO = process.env.REPO || 'C:\\Users\\ilkalinin\\LLM-It-Team';
const PORT = process.env.PORT || 4016;

function run(cmd, cwd=REPO) {
  return new Promise((resolve) => {
    exec(cmd, { cwd, windowsHide: true, timeout: 120000, shell: 'powershell.exe' }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err && err.code ? err.code : 0, stdout: String(stdout||'').slice(-4000), stderr: String(stderr||'').slice(-4000) });
    });
  });
}

const actions = {
  status: () => run('git status --short; echo "---"; docker ps --format "{{.Names}} {{.Status}}" | Select-Object -First 10'),
  test: () => run('node tests/smoke.js'),
  deploy: () => run('Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object {$_.Path -like "*node*"} | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Process node -ArgumentList "server.js" -WorkingDirectory "' + REPO + '"; Start-Sleep -Seconds 1; Invoke-RestMethod http://127.0.0.1:3001/api/health | ConvertTo-Json -Compress'),
  git_push: () => run('git add -A; if(git status --short){ git -c user.name="Kalinins93" -c user.email="kalinins93@mail.ru" commit -m "Auto update from Dify pipeline"; git push } else { "nothing to commit" }'),
};

const server = http.createServer(async (req, res) => {
  if (req.method !== 'POST') { res.writeHead(405); return res.end('POST only'); }
  let body=''; req.on('data',c=>body+=c); req.on('end', async ()=>{
    try {
      const {action} = JSON.parse(body||'{}');
      if (!actions[action]) { res.writeHead(400); return res.end(JSON.stringify({ok:false,error:'unknown action'})); }
      const out = await actions[action]();
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end(JSON.stringify({action, ...out}));
    } catch(e){ res.writeHead(500); res.end(JSON.stringify({ok:false,error:String(e.message||e)})); }
  });
});
server.listen(PORT,'127.0.0.1',()=>console.log('runner on '+PORT));
