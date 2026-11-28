const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const p = require('../src/main/addons/package');
const sources = require('../src/main/addons/store-sources');
const { fetchText } = require('../src/main/addons/network');
async function sync() {
 const validators = { official:require('../src/main/addons/catalog').validateCatalog, marketplace:require('../src/main/addons/marketplace').validateCatalog, previews:require('../src/main/addons/previews').validateIndex };
 const pending = [];
 for (const [name, validate] of Object.entries(validators)) {
  const url = sources.catalogUrl(name);
  const next = validate(JSON.parse(await fetchText(url,{limit:name==='previews'?128*1024:4*1024*1024,deadline:Date.now()+60000,validateUrl:sources.validateDownloadUrl(url)})));
  const file = path.resolve(__dirname,'../resources/catalogs',name+'.json');
  const old = validate(JSON.parse(await fs.readFile(file,'utf8')));
  if (p.signingIdentity(next,true)!==p.signingIdentity(old,true)) throw Error('Catalog publisher changed: '+name);
  if (next.revision < old.revision || next.revision===old.revision && p.canonical(next)!==p.canonical(old)) throw Error('Stale catalog: '+name);
  for (const entry of next.entries) {
   const before=old.entries.find(e=>e.id===entry.id&&e.kind===entry.kind);
   if (!before) continue;
   if (p.compareVersions(entry.version,before.version)<0 || entry.revision<before.revision) throw Error('Package rollback: '+entry.id);
   if (entry.version===before.version) {
    const {packageUrl:a,url:b,...previous}=before, {packageUrl:c,url:d,...current}=entry;
    if(p.canonical(previous)!==p.canonical(current)) throw Error('Published version changed: '+entry.id);
   }
  }
  if (p.canonical(next)!==p.canonical(old)) pending.push({file,bytes:p.canonical(next)+'\n'});
 }
 for (const {file,bytes} of pending) {
  const temp=file+'.'+crypto.randomUUID()+'.tmp';
  try { await fs.writeFile(temp,bytes,{flag:'wx'}); await fs.rename(temp,file); } finally { await fs.rm(temp,{force:true}); }
 }
 console.log('PASS: three remote signatures and catalog revisions verified; '+pending.length+' bundled snapshots updated.');
}
if(require.main===module)sync().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={sync};
