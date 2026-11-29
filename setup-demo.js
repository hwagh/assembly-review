// One command to try the whole system on one PC:
//   npm run setup-demo        (makes a signing key pair, a demo license key, and points the app at it)
// Then: node license-server/server.js   and   npm start
// Do NOT use these keys for real rollout: see README "Going to production".
const {execFileSync}=require('child_process'),fs=require('fs'),path=require('path');
const dir=path.join(__dirname,'license-server');
const run=(f,...a)=>execFileSync('node',[path.join(dir,f),...a],{cwd:dir}).toString();
if(!fs.existsSync(path.join(dir,'private.pem'))) run('keygen.js');
fs.copyFileSync(path.join(dir,'public.pem'),path.join(__dirname,'public.pem'));
const out=run('addkey.js','Demo team','3','2027-12-31').trim();
const key=out.split(': ')[1]; fs.writeFileSync(path.join(dir,'DEMO_KEY.txt'),key+'\n');
console.log('Demo license key:',key,'\nStart the license server:  node license-server/server.js\nStart the app:            npm start');
