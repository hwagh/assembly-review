'use strict';
// License client. The only network traffic this app makes goes through here.
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto'),http=require('http'),https=require('https');
const b64u=b=>Buffer.from(b).toString('base64url');
const DAY=864e5;

function machineId(){
  const macs=Object.values(os.networkInterfaces()).flat().filter(n=>n&&!n.internal&&n.mac&&n.mac!=='00:00:00:00:00:00').map(n=>n.mac).sort();
  const raw=[os.platform(),os.arch(),os.hostname(),(os.cpus()[0]||{}).model||'',macs[0]||''].join('|');
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0,32);
}

function create(opts){
  const {userDataDir,config,publicPem,appVersion}=opts;
  const file=path.join(userDataDir,'license.json');
  const mid=opts.machineId||machineId();
  const now=opts.now||(()=>Date.now());
  const pub=crypto.createPublicKey(publicPem);
  const graceMs=(config.offlineGraceDays||7)*DAY;

  const load=()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){return {};}};
  const save=s=>{fs.mkdirSync(userDataDir,{recursive:true});const t=file+'.tmp';fs.writeFileSync(t,JSON.stringify(s));fs.renameSync(t,file);};

  function verifyToken(token){
    try{
      const [p,s]=String(token||'').split('.'); if(!p||!s) return {ok:false,reason:'malformed'};
      if(!crypto.verify(null,Buffer.from(p),pub,Buffer.from(s,'base64url'))) return {ok:false,reason:'bad_signature'};
      const pl=JSON.parse(Buffer.from(p,'base64url').toString('utf8'));
      if(pl.machineId!==mid) return {ok:false,reason:'other_machine'};
      if(!(Date.parse(pl.expires)>now())) return {ok:false,reason:'expired',payload:pl};
      return {ok:true,payload:pl};
    }catch(e){return {ok:false,reason:'malformed'};}
  }

  function post(url,body,timeoutMs){
    return new Promise((resolve,reject)=>{
      let u; try{u=new URL(url);}catch(e){return reject(Object.assign(new Error('The license server address in config.json is not valid.'),{code:'config'}));}
      const lib=u.protocol==='http:'?http:https, data=JSON.stringify(body);
      const req=lib.request({method:'POST',hostname:u.hostname,port:u.port||undefined,path:u.pathname.replace(/\/$/,'')+'/v1/validate',
        headers:{'content-type':'application/json','content-length':Buffer.byteLength(data)},timeout:timeoutMs||8000},res=>{
        let buf='';res.on('data',c=>buf+=c);res.on('end',()=>{let j=null;try{j=JSON.parse(buf);}catch(e){} resolve({status:res.statusCode,body:j});});});
      req.on('timeout',()=>req.destroy(Object.assign(new Error('timeout'),{code:'timeout'})));
      req.on('error',e=>reject(Object.assign(e,{code:e.code||'network'})));
      req.end(data);
    });
  }

  // Ask the server for a fresh token. Returns {state,...}
  async function refresh(key){
    let r;
    try{ r=await post(config.licenseServerUrl,{key,machineId:mid,appVersion}); }
    catch(e){ return {state:'offline',message:'Could not reach the license server.'}; }
    if(r.status===200&&r.body&&r.body.token){
      const v=verifyToken(r.body.token);
      if(!v.ok) return {state:'rejected',message:'The license server sent a token this app does not accept ('+v.reason+').'};
      save({key,token:r.body.token,lastOnline:now(),lastSeen:now()});
      return {state:'valid',info:describe(v.payload,now())};
    }
    const msg=(r.body&&r.body.message)||'The license server rejected this key.';
    const st=load(); if(st.key===key) save({key,lastSeen:now()});   // drop the cached token: the server said no
    return {state:'rejected',message:msg,code:r.body&&r.body.error};
  }
  const describe=(pl,t)=>({key:pl.key,expires:pl.expires,name:pl.name||'',checkedAt:new Date(t).toISOString()});

  async function check(){
    const st=load(), t=now();
    if(st.lastSeen&&t<st.lastSeen-DAY) { // clock moved back: do not trust the cached token
      if(st.key){const r=await refresh(st.key); if(r.state==='valid') return r; return {state:'clock',message:'Your computer clock looks wrong. Connect to the license server to continue.'};}
    }
    if(!st.key) return {state:'none'};
    const v=st.token?verifyToken(st.token):{ok:false,reason:'none'};
    const stale=!st.lastOnline||t-st.lastOnline>(config.recheckHours||24)*36e5;
    if(v.ok&&!stale){save({...st,lastSeen:Math.max(t,st.lastSeen||0)});return {state:'valid',info:describe(v.payload,st.lastOnline||t)};}
    const r=await refresh(st.key);
    if(r.state==='valid'||r.state==='rejected') return r;
    // server not reachable: fall back to the cached token inside the grace period
    if(v.ok&&st.lastOnline&&t-st.lastOnline<=graceMs){
      save({...st,lastSeen:Math.max(t,st.lastSeen||0)});
      const left=Math.ceil((st.lastOnline+graceMs-t)/DAY);
      return {state:'valid',offline:true,info:{...describe(v.payload,st.lastOnline),offlineDaysLeft:left}};
    }
    return {state:'offline',message:v.ok?'The license server has not been reachable for more than '+(config.offlineGraceDays||7)+' days. Connect to continue.':'Could not reach the license server.'};
  }
  async function activate(key){ key=String(key||'').trim(); if(!key) return {state:'none',message:'Enter a license key.'}; return refresh(key); }
  function clear(){try{fs.unlinkSync(file);}catch(e){}}
  return {check,activate,clear,verifyToken,machineId:mid,_load:load};
}
module.exports={create,machineId};
