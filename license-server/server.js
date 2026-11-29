'use strict';
// Reference license server. Dependency-free. Put it behind HTTPS (a reverse proxy) for real use.
// POST /v1/validate  {key, machineId, appVersion}  ->  200 {token}  or  4xx {error, message}
const http=require('http'),fs=require('fs'),crypto=require('crypto'),path=require('path');
const PORT=+process.env.PORT||8787, TTL_DAYS=+process.env.TOKEN_TTL_DAYS||7;
const DB=process.env.LICENSES||path.join(__dirname,'licenses.json');
const priv=crypto.createPrivateKey(fs.readFileSync(process.env.PRIVATE_KEY||path.join(__dirname,'private.pem')));
const b64u=b=>Buffer.from(b).toString('base64url');
const load=()=>fs.existsSync(DB)?JSON.parse(fs.readFileSync(DB,'utf8')):{};
const save=d=>{const t=DB+'.tmp';fs.writeFileSync(t,JSON.stringify(d,null,1));fs.renameSync(t,DB);};
const nowMs=()=>process.env.TEST_NOW_FILE?+fs.readFileSync(process.env.TEST_NOW_FILE,'utf8'):Date.now();   // test hook only; unset in production
const log=(...a)=>console.log(new Date().toISOString(),...a);

function issue(key,rec,machineId){
  const now=nowMs(), exp=Math.min(Date.parse(rec.expires),now+TTL_DAYS*864e5);
  const payload=b64u(JSON.stringify({v:1,key,name:rec.name,machineId,issued:new Date(now).toISOString(),expires:new Date(exp).toISOString()}));
  return payload+'.'+b64u(crypto.sign(null,Buffer.from(payload),priv));
}
const send=(res,code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj));};

http.createServer((req,res)=>{
  if(req.method==='GET'&&req.url==='/health') return send(res,200,{ok:true});
  if(req.method!=='POST'||!req.url.startsWith('/v1/validate')) return send(res,404,{error:'not_found'});
  let body='';req.on('data',c=>{body+=c;if(body.length>4096)req.destroy();});
  req.on('end',()=>{
    let j; try{j=JSON.parse(body);}catch(e){return send(res,400,{error:'bad_request',message:'Bad request.'});}
    const key=String(j.key||'').trim().toUpperCase(), mid=String(j.machineId||'');
    if(!key||!/^[0-9a-f]{32}$/.test(mid)) return send(res,400,{error:'bad_request',message:'Bad request.'});
    const db=load(), rec=db[key];
    if(!rec){log('unknown key',key.slice(0,7));return send(res,403,{error:'unknown_key',message:'That license key is not recognised.'});}
    if(!rec.active) {log('revoked',key);return send(res,403,{error:'revoked',message:'This license has been revoked. Contact your administrator.'});}
    if(Date.parse(rec.expires)<nowMs()) {log('expired',key);return send(res,403,{error:'expired',message:'This license has expired. Contact your administrator.'});}
    rec.machines=rec.machines||[];
    if(!rec.machines.includes(mid)){
      if(rec.machines.length>=rec.seats){log('seat limit',key);return send(res,403,{error:'seat_limit',message:'All '+rec.seats+' seats for this license are in use.'});}
      rec.machines.push(mid); save(db); log('new machine',key,mid.slice(0,8));
    }
    log('ok',key,mid.slice(0,8),'v'+(j.appVersion||'?'));
    send(res,200,{token:issue(key,rec,mid)});
  });
}).listen(PORT,()=>log('license server on port',PORT));
