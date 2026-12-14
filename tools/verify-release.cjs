// Only refresh explicitly named, already allowed files. Check the entire
// release afterwards via the very same loader as serve.cjs.
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {createGameServer}=require('./release-http.cjs');
const root=path.resolve(__dirname,'../game'), file=path.join(root,'runtime-release.json');
const release=JSON.parse(fs.readFileSync(file,'utf8'));
const [option,...names]=process.argv.slice(2);
if(option && (option!=='--write'||!names.length))throw Error('Use --write file.js [file2.js ...]');
const updates=[];
for(const name of names){
  if(!Object.hasOwn(release.files,name)||name.split('/').includes('..')||path.isAbsolute(name))
    throw Error('Outside release: '+name);
  const bytes=fs.readFileSync(path.join(root,name));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  if(sha256!==release.files[name].sha256||bytes.length!==release.files[name].bytes){
    release.files[name]={bytes:bytes.length,sha256};updates.push(name);
  }
}
if(updates.length)fs.writeFileSync(file,JSON.stringify(release,null,2)+'\n');
createGameServer(root).close();
console.log('Verified',Object.keys(release.files).length,'release files. Updated:',updates.join(', ')||'none');
