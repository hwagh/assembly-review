'use strict';
const {app,BrowserWindow,Menu,dialog,session,ipcMain,shell}=require('electron');
const path=require('path'),http=require('http'),fs=require('fs');
const License=require('./license');

const APP_DIR=path.join(__dirname,'app');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.wasm':'application/wasm','.json':'application/json','.txt':'text/plain; charset=utf-8','.css':'text/css'};
const CSP="default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'";

let win=null, server=null, port=0, lic=null, config={}, licenseUrl='';
const readJson=f=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){return null;}};

function loadConfig(){
  const base=readJson(path.join(__dirname,'config.json'))||{};
  // an IT administrator can override the server address without rebuilding: <userData>/config.json or the machine-wide file next to the installer
  const user=readJson(path.join(app.getPath('userData'),'config.json'))||{};
  const machine=readJson(path.join(path.dirname(process.execPath),'config.override.json'))||{};
  return {...base,...machine,...user};
}

function startServer(){
  return new Promise(resolve=>{
    server=http.createServer((req,res)=>{
      const host=(req.headers.host||'').split(':')[0];
      if(host!=='127.0.0.1'&&host!=='localhost'){res.writeHead(403);return res.end();}
      let p=decodeURIComponent(new URL(req.url,'http://x').pathname); if(p==='/') p='/index.html';
      const f=path.normalize(path.join(APP_DIR,p));
      if(!f.startsWith(APP_DIR)){res.writeHead(403);return res.end();}
      fs.readFile(f,(err,buf)=>{
        if(err){res.writeHead(404);return res.end('Not found');}
        res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','content-security-policy':CSP,'cache-control':'no-store','x-content-type-options':'nosniff'});
        res.end(buf);
      });
    });
    server.listen(0,'127.0.0.1',()=>{port=server.address().port;resolve();});
  });
}

function lockNetwork(){
  const ses=session.defaultSession;
  // The window may only talk to its own local server. Everything else is refused here.
  ses.webRequest.onBeforeRequest((d,cb)=>{
    const u=d.url;
    const ok=u.startsWith('http://127.0.0.1:'+port+'/')||u.startsWith('data:')||u.startsWith('blob:')||u.startsWith('devtools:')||
             (u.startsWith('file:')&&decodeURIComponent(u).includes(path.basename(__dirname)+'/license.html'))||
             (u.startsWith('file:')&&/license\.html/.test(u));
    cb({cancel:!ok});
  });
  ses.setPermissionRequestHandler((wc,perm,cb)=>cb(false));
}

function createWindow(){
  win=new BrowserWindow({width:1440,height:900,minWidth:900,minHeight:600,title:'Assembly Review',backgroundColor:'#f6f6f4',
    webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,devTools:!app.isPackaged}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(e,url)=>{if(!url.startsWith('http://127.0.0.1:'+port+'/')&&!/license\.html/.test(url)) e.preventDefault();});
  win.on('closed',()=>{win=null;});
}
const showLicensePage=()=>win&&win.loadFile(path.join(__dirname,'license.html'));
const showApp=()=>win&&win.loadURL('http://127.0.0.1:'+port+'/index.html');

let lastState={state:'none'};
async function evaluate(){ lastState=await lic.check(); return lastState; }

function buildMenu(){
  const t=[
    {label:'File',submenu:[
      {label:'Open CAD file...',accelerator:'CmdOrCtrl+O',click:()=>win&&win.webContents.executeJavaScript("var e=document.getElementById('cad'); if(e) e.click();",true)},
      {label:'Load sample',click:()=>win&&win.webContents.executeJavaScript("var e=document.getElementById('sample'); if(e) e.click();",true)},
      {type:'separator'},{role:'quit'}]},
    {label:'View',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{type:'separator'},{role:'togglefullscreen'}]},
    {label:'Help',submenu:[
      {label:'License...',click:showLicenseInfo},
      {label:'About Assembly Review',click:()=>dialog.showMessageBox(win,{type:'info',title:'About',message:'Assembly Review '+app.getVersion(),
        detail:'Checks CAD assemblies for interference, tight fits, large gaps and misalignment.\n\nAll analysis runs on this computer. The app only contacts the license server.\nLicense server: '+licenseUrl})}]}
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}
function showLicenseInfo(){
  const i=lastState.info||{};
  const lines=lastState.state==='valid'?['Status: active'+(lastState.offline?' (offline, '+i.offlineDaysLeft+' day(s) left before it must reconnect)':''),
     'Key: '+(i.key||'').replace(/.(?=.{4})/g,'*'),'Valid until: '+(i.expires?new Date(i.expires).toLocaleString():''),'Last checked: '+(i.checkedAt?new Date(i.checkedAt).toLocaleString():''),'License server: '+licenseUrl]:['Not activated'];
  dialog.showMessageBox(win,{type:'info',title:'License',message:'License',detail:lines.join('\n'),buttons:['Close','Enter a different key'],defaultId:0}).then(r=>{
    if(r.response===1){lic.clear();lastState={state:'none'};showLicensePage();}});
}

app.commandLine.appendSwitch('enable-unsafe-swiftshader');   // lets the 3D view still work on PCs without a usable GPU (remote desktops, VMs)
app.on('web-contents-created',(e,wc)=>{wc.on('will-attach-webview',ev=>ev.preventDefault());});
if(!app.requestSingleInstanceLock()){app.quit();}
else{
  app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});
  app.whenReady().then(async()=>{
    config=loadConfig(); licenseUrl=config.licenseServerUrl||'';
    lic=License.create({userDataDir:app.getPath('userData'),config,publicPem:fs.readFileSync(path.join(__dirname,'public.pem'),'utf8'),appVersion:app.getVersion()});
    ipcMain.handle('license:machine',()=>lic.machineId);
    ipcMain.handle('license:status',()=>lastState);
    ipcMain.handle('license:activate',async(e,key)=>{const r=await lic.activate(key); lastState=r; if(r.state==='valid') setTimeout(showApp,300); return r;});
    await startServer(); lockNetwork(); createWindow(); buildMenu();
    const st=await evaluate();
    if(st.state==='valid') showApp(); else showLicensePage();
    // recheck while running, so a revoked key stops working without a restart
    setInterval(async()=>{ if(lastState.state!=='valid') return; const s=await evaluate(); if(s.state!=='valid'){ dialog.showMessageBox(win,{type:'warning',title:'License',message:'The license is no longer valid.',detail:s.message||''}); showLicensePage(); } },3600e3);
  });
  app.on('window-all-closed',()=>{if(server)server.close();app.quit();});
}
