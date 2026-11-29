// End-to-end test of the licensing flow: server + client, no Electron needed.
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert');
const License=require('../license');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const T=fs.mkdtempSync(path.join(os.tmpdir(),'lic-'));
  process.chdir(T);
  const run=(f,...a)=>require('child_process').execFileSync('node',[path.join(__dirname,f),...a],{cwd:T}).toString();
  run('keygen.js');
  const key=run('addkey.js','Test team','2','2027-12-31').trim().split(': ')[1];
  const expired=run('addkey.js','Old team','1','2020-01-01').trim().split(': ')[1];
  const PORT=18787; const NF=path.join(T,'now.txt'); const setNow=v=>fs.writeFileSync(NF,String(v));
  const srv=spawn('node',[path.join(__dirname,'server.js')],{cwd:T,env:{...process.env,PORT,TOKEN_TTL_DAYS:'7',TEST_NOW_FILE:NF,PRIVATE_KEY:path.join(T,'private.pem'),LICENSES:path.join(T,'licenses.json')},stdio:'ignore'});
  await sleep(700);
  const pub=fs.readFileSync(path.join(T,'public.pem'),'utf8');
  let clock=Date.now(); const now=()=>clock; setNow(clock);
  const mk=(dir,mid,url)=>License.create({userDataDir:path.join(T,dir),config:{licenseServerUrl:url||'http://127.0.0.1:'+PORT,offlineGraceDays:7,recheckHours:24},publicPem:pub,appVersion:'0.1.0',machineId:mid,now});
  const M1='a'.repeat(32),M2='b'.repeat(32),M3='c'.repeat(32);
  const ok=(n,c)=>{console.log((c?'PASS':'FAIL')+'  '+n); if(!c) process.exitCode=1;};
  let c1=mk('c1',M1);
  ok('no key stored -> asks for a key',(await c1.check()).state==='none');
  ok('wrong key rejected',(await c1.activate('NOPE')).state==='rejected');
  let r=await c1.activate(key); ok('valid key activates',r.state==='valid');
  ok('next launch uses the cached token',(await mk('c1',M1).check()).state==='valid');
  ok('second machine takes the second seat',(await mk('c2',M2).activate(key)).state==='valid');
  r=await mk('c3',M3).activate(key); ok('third machine refused (seat limit)',r.state==='rejected'&&r.code==='seat_limit');
  r=await mk('c4',M1).activate(expired); ok('expired license refused',r.state==='rejected'&&r.code==='expired');
  // tamper: edit the stored token
  const f=path.join(T,'c1','license.json'); const st=JSON.parse(fs.readFileSync(f)); 
  const [p,s]=st.token.split('.'); const pl=JSON.parse(Buffer.from(p,'base64url')); pl.expires='2099-01-01T00:00:00Z';
  fs.writeFileSync(f,JSON.stringify({...st,token:Buffer.from(JSON.stringify(pl)).toString('base64url')+'.'+s}));
  const dead=mk('c1',M1,'http://127.0.0.1:1');    // server unreachable
  ok('tampered token not accepted',(await dead.check()).state!=='valid');
  // token copied to another machine
  fs.mkdirSync(path.join(T,'c5'));fs.writeFileSync(path.join(T,'c5','license.json'),fs.readFileSync(path.join(T,'c2','license.json')));
  ok('token copied to another PC not accepted',(await mk('c5',M1,'http://127.0.0.1:1').check()).state!=='valid');
  // offline grace period
  const c2=mk('c2',M2);
  const tick=d=>{clock+=d*864e5;setNow(clock);};
  tick(3); ok('server down for 3 days: still works, offline',(r=await mk('c2',M2,'http://127.0.0.1:1').check()).state==='valid'&&r.offline===true);
  tick(5); ok('server down for 8 days: blocked',(await mk('c2',M2,'http://127.0.0.1:1').check()).state==='offline');
  ok('server back: works again',(await mk('c2',M2).check()).state==='valid');
  // revoke
  const db=JSON.parse(fs.readFileSync(path.join(T,'licenses.json'))); db[key].active=false; fs.writeFileSync(path.join(T,'licenses.json'),JSON.stringify(db));
  tick(2); r=await mk('c2',M2).check(); ok('revoked key blocked at next check',r.state==='rejected'&&r.code==='revoked');
  ok('revoked key does not run from cache afterwards',(await mk('c2',M2,'http://127.0.0.1:1').check()).state!=='valid');
  // clock rollback
  db[key].active=true; fs.writeFileSync(path.join(T,'licenses.json'),JSON.stringify(db));
  ok('re-enabled key works',(await mk('c2',M2).check()).state==='valid');
  tick(-4); ok('clock set back: offline use refused',(await mk('c2',M2,'http://127.0.0.1:1').check()).state==='clock');
  srv.kill(); 
})();
