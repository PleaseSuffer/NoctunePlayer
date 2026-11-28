const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const p = require('../../src/main/addons/package');
const sources = require('../../src/main/addons/store-sources');
const official = require('../../src/main/addons/catalog');
const market = require('../../src/main/addons/marketplace');
const previews = require('../../src/main/addons/previews');
const { createAddonStore } = require('../../src/main/addons/store');
(async () => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(), 'noctune-store-migration-'));
 try {
  // New bundled snapshots keep legacy public catalogs intact for released clients.
  for (const name of ['official','marketplace','previews']) {
   const old = require('../../addons/catalog/' + name + '.json'), next = require('../../resources/catalogs/' + name + '.json');
   assert(next.revision > old.revision);
   for (const entry of old.entries) {
    const current = next.entries.find(e => e.id === entry.id && e.kind === entry.kind);
    assert(current); assert(p.compareVersions(current.version,entry.version)>=0);
    if(current.version===entry.version)assert.equal(current.sha256, entry.sha256);
    assert.equal(current.publisher, entry.publisher);
    assert((current.packageUrl || current.url).startsWith(sources.RAW_ROOT));
   }
  }
  official.validateCatalog(require('../../resources/catalogs/official.json'));
  market.validateCatalog(require('../../resources/catalogs/marketplace.json'));
  previews.validateIndex(require('../../resources/catalogs/previews.json'));
  const key = crypto.generateKeyPairSync('ed25519').privateKey.export({ type:'pkcs8', format:'pem' });
  const sign = value => p.sign(value, key), identity = p.signingIdentity(sign({}), true), trust = id => id === identity ? 'Noctune' : null;
  const unsigned = await p.packDirectory('addons/examples/track-info');
  unsigned.manifest.settings = { migrationNote:{type:'text',label:'Saved setting',default:'default'} };
  const pkg = sign(unsigned);
  const bytes = p.canonical(pkg), m = pkg.manifest;
  const entry = { ...Object.fromEntries(official.CATALOG_FIELDS.filter(f => m[f] !== undefined).map(f => [f,m[f]])), publisher:identity, sha256:crypto.createHash('sha256').update(bytes).digest('hex'), published:true, artwork:{} };
  entry.packageUrl = sources.LEGACY_ROOT + sources.packagePath({ ...entry, kind:'extension' });
  const old = sign({ format:'noctune-addon-catalog', formatVersion:1, channel:'official', revision:1, generatedAt:new Date().toISOString(), entries:[entry] });
  const next = sign({ ...old, revision:2, entries:[{ ...entry, packageUrl:sources.packageUrl({ ...entry, kind:'extension' }) }] });
  const store = createAddonStore({ directory:path.join(root,'addons'), appVersion:'1.5.1' });
  await store.confirm((await store.preparePackage(pkg)).ticket); await store.setEnabled(m.id, true);
  await store.setSettings(m.id,{migrationNote:'user preference before migration'});
  const settings = await store.settings(m.id);
  let current = next;
  const fetch = async (url, options) => {
   options.validateUrl(url); assert.throws(() => options.validateUrl('https://evil.example/file'));
   return url === official.CATALOG_URL ? p.canonical(current) : bytes;
  };
  const cache = path.join(root,'cache'); await fs.mkdir(cache);
  await fs.writeFile(path.join(cache,'catalog-official.json'),p.canonical(old));
  const catalog = official.createAddonCatalog({ directory:cache, appVersion:'1.5.1', store, builtin:old, trustedPublisher:trust, fetch });
  assert.equal((await catalog.list()).source,'cache');
  const result = await catalog.list(true);
  assert.equal(result.source,'network'); assert.equal(result.entries[0].state,'installed'); assert(!result.message);
  assert.equal((await catalog.checkUpdate(m.id)).state,'current','a URL change does not update an installed package');
  assert((await store.list())[0].enabled); assert.deepEqual(await store.settings(m.id), settings);
  const before = await fs.readFile(path.join(root,'addons','registry.json'));
  const preview = await catalog.prepare(m.id); assert.equal(preview.state,'installed'); store.discard(preview.ticket);
  const restored = official.createAddonCatalog({ directory:cache, appVersion:'1.5.1', store, builtin:old, trustedPublisher:trust, fetch:async()=>{throw Error('offline');} });
  assert.equal((await restored.list(true)).source,'cache');
  assert.deepEqual(await fs.readFile(path.join(root,'addons','registry.json')),before);
  for (const value of [next.entries[0].packageUrl+'?x=1',next.entries[0].packageUrl.replace('/main/','/dev/'),next.entries[0].packageUrl.replace('/NoctuneStore/','/Other/'),next.entries[0].packageUrl.replace('/addons/','/%61ddons/')]) {
   assert.equal(sources.isPackageUrl(value,{ ...entry, kind:'extension' },true),false);
  }
  current = sign({ ...next, revision:3, entries:[{ ...next.entries[0], sha256:'a'.repeat(64) }] });
  assert((await catalog.list(true)).message,'a valid signature cannot replace same-version package bytes');
  const video = Buffer.from('1a45dfa301020304','hex');
  const ve = { id:'test-theme',version:'1.0.0',kind:'theme',channel:'community',url:sources.LEGACY_ROOT+'addons/previews/test-theme/1.0.0/preview.webm',mime:'video/webm',width:640,height:360,duration:4,size:video.length,sha256:crypto.createHash('sha256').update(video).digest('hex') };
  const vi = sign({format:'noctune-previews',formatVersion:1,revision:1,entries:[ve]});
  const vn = sign({...vi,revision:2,entries:[{...ve,url:sources.previewUrl(ve)}]});
  const vd = path.join(root,'video'); await fs.mkdir(path.join(vd,'previews'),{recursive:true});
  await fs.writeFile(path.join(vd,'previews',ve.sha256+'.webm'),video);
  const service = previews.createPreviews({directory:vd,builtin:vi,trustedPublisher:trust,fetch:async url=>{assert.equal(url,previews.INDEX_URL);return p.canonical(vn);}});
  await service.list([ve],true); assert.deepEqual(Buffer.from((await service.load(ve)).bytes),video,'video cache survives relocation by content hash');
  console.log('PASS: new signed snapshots, unchanged legacy catalogs, cache migration, installed identity/settings/enablement, no false updates, strict paths/redirects, immutable packages and reusable preview bytes.');
 } finally { await fs.rm(root,{recursive:true,force:true}); }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
