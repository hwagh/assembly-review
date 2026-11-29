// Usage: node addkey.js "Team name" <seats> <YYYY-MM-DD expiry>
const crypto=require('crypto'),fs=require('fs');
const [name,seats,exp]=process.argv.slice(2);
if(!name||!seats||!exp){console.error('Usage: node addkey.js "Team name" <seats> <YYYY-MM-DD>');process.exit(1);}
const db=fs.existsSync('licenses.json')?JSON.parse(fs.readFileSync('licenses.json','utf8')):{};
const key=('AR-'+crypto.randomBytes(9).toString('hex')).toUpperCase().replace(/(.{4})(?=.)/g,'$1-');
db[key]={name,seats:+seats,expires:new Date(exp+'T23:59:59Z').toISOString(),active:true,machines:[]};
fs.writeFileSync('licenses.json',JSON.stringify(db,null,1));
console.log('Created key:',key);
