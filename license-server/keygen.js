// Creates the signing key pair. Run once. Keep private.pem on the license server only.
// Copy public.pem into the app folder before building the installer.
const crypto=require('crypto'),fs=require('fs');
if(fs.existsSync('private.pem')){console.error('private.pem already exists. Delete it first if you really want a new key pair (every installed app will then need a rebuild).');process.exit(1);}
const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
fs.writeFileSync('private.pem',privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
fs.writeFileSync('public.pem',publicKey.export({type:'spki',format:'pem'}));
console.log('Wrote private.pem (keep secret) and public.pem (goes into the app).');
