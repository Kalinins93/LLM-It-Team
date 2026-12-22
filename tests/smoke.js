const { spawn } = require('child_process');
const http = require('http');

function get(pathname) {
  return new Promise((resolve, reject) => {
    http.get('http://127.0.0.1:3001' + pathname, res => {
      let data=''; res.on('data', c=>data+=c); res.on('end', ()=>{ try{resolve({status:res.statusCode, body:JSON.parse(data)})}catch(e){resolve({status:res.statusCode, body:data})} });
    }).on('error', reject);
  });
}
function post(pathname, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request({hostname:'127.0.0.1',port:3001,path:pathname,method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}}, res => {
      let data=''; res.on('data', c=>data+=c); res.on('end', ()=>resolve({status:res.statusCode, body:JSON.parse(data)}));
    });
    req.on('error', reject); req.write(body); req.end();
  });
}

(async () => {
  const server = spawn(process.execPath, ['server.js'], { cwd: __dirname + '/..', stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 800));
  try {
    const health = await get('/api/health');
    const qs = await get('/api/questions?role=frontend');
    const cls = await get('/api/checklists');
    const check = await post('/api/practice/check', {id:1, answer:'html семантическая верстка доступность seo'});
    const results = [
      ['health', health.status===200 && health.body.ok===true],
      ['questions', qs.status===200 && qs.body.total>=1],
      ['checklists', cls.status===200 && cls.body.items.length>=1],
      ['practice-check', check.status===200 && check.body.ok===true && typeof check.body.score==='number'],
    ];
    const failed = results.filter(r=>!r[1]);
    results.forEach(([name,ok])=>console.log(`${ok?'PASS':'FAIL'} ${name}`));
    if (failed.length) process.exitCode = 1;
  } finally {
    server.kill();
  }
})().catch(e => { console.error(e); process.exit(1); });
