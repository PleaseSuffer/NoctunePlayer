const legacyFixtures = require('../helpers/legacy-store.cjs');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { packDirectory } = require('../../src/main/scene-themes');
const { createThemeInstaller } = require('../../src/main/theme-installer');
(async () => {
    const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'noctune-install-window-'));
    try {
        const file = path.join(temporary, 'theme.noctheme');
        const theme = await packDirectory(path.join(legacyFixtures.themeDirectory(), '03-rain-window'));
        const handlers = new Map(), windows = [], installed = [];
        const waitForWindow = async count => {for(let i=0;i<300&&windows.length<count;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(windows.length,count);};
        class Window extends EventEmitter {
            constructor(options) { super(); this.options=options; this.webContents=new EventEmitter(); this.webContents.mainFrame={}; this.webContents.setWindowOpenHandler=()=>{}; windows.push(this); }
            setMenu() {} show() {} focus() {}
            async loadFile(file, options) { this.query = options.query; }
            close() {const event={preventDefault:()=>{event.prevented=true;}}; this.emit('close', event); if(!event.prevented)this.destroy();}
            destroy() {this.emit('closed');}
        }
        const installer = createThemeInstaller({appVersion:'1.5.1',BrowserWindow:Window, ipcMain:{handle:(id,cb)=>handlers.set(id,cb),on:(id,cb)=>handlers.set(id,cb)},getAppearance: async () => ({ theme: 'light', accent: '#eec84a' }),store:{installationStatus:async()=>({state:'install'}),installPackage:async theme => {installed.push(theme); return {name:theme.manifest.name};}}});
        await fs.writeFile(file, JSON.stringify(theme));
        let task = installer.open(file); await waitForWindow(1);
        let window=windows.at(-1), event={sender:window.webContents,senderFrame:window.webContents.mainFrame};
        assert.equal(window.options.backgroundColor, '#f4f7f6');
        assert.deepEqual(window.query, { theme: 'light', accent: '#eec84a' });
        assert.equal(window.options.modal, undefined); assert.equal(window.options.parent, undefined); assert.equal(window.options.webPreferences.sandbox, true);
        assert.equal((await handlers.get('theme-install:details')(event)).name, theme.manifest.name);
        await assert.rejects(handlers.get('theme-install:details')({...event,senderFrame:{}}));
        assert.equal(installed.length,0);
        handlers.get('theme-install:cancel')(event); assert.equal(await task,null); assert.equal(installed.length,0);
        await assert.rejects(handlers.get('theme-install:details')(event), 'closed windows lose access');
        task=installer.open(file); await waitForWindow(2);
        window=windows.at(-1); event={sender:window.webContents,senderFrame:window.webContents.mainFrame};
        await fs.writeFile(file,'{}');
        assert.equal((await handlers.get('theme-install:confirm')(event)).ok,true);
        assert.equal((await task).name,theme.manifest.name); assert.equal(installed[0].manifest.name,theme.manifest.name,'installs the previewed snapshot even if the source changes');
        await assert.rejects(installer.open(file)); assert.equal(windows.length,2,'invalid files never get an installable preview');
        theme.manifest.minNoctuneVersion = '1.5.2';
        theme.manifest.name = 'theme.name'; theme.manifest.description = 'theme.description';
        theme.manifest.apiVersion = theme.apiVersion = 2;
        theme.manifest.localization = {defaultLocale:'en',messages:{en:{'theme.name':'Mercury Dream','theme.description':'Liquid chrome'},ru:{'theme.name':'Ртутный сон','theme.description':'Жидкий металл'}}};
        task=installer.openPackage(theme); await waitForWindow(3);
        window=windows.at(-1); event={sender:window.webContents,senderFrame:window.webContents.mainFrame};
        let details=await handlers.get('theme-install:details')(event);
        assert.equal(details.name,'Ртутный сон');assert.equal(details.description,'Жидкий металл');
        assert.equal(details.minNoctuneVersion,'1.5.2');assert.equal(details.installation.state,'incompatible');
        const rejected=await handlers.get('theme-install:confirm')(event);
        assert.equal(rejected.ok,false);assert.match(rejected.error,/1\.5\.2/);assert.match(rejected.error,/1\.5\.1/);
        assert.equal(installed.length,1,'direct IPC cannot bypass compatibility');
        handlers.get('theme-install:cancel')(event);assert.equal(await task,null);
        const {createSceneThemeStore,themeCompatibility}=require('../../src/main/scene-themes');
        for(const [version,expected] of [['1.5.1',false],['1.5.2-beta.1',false],['1.5.2',true],['1.5.10',true],['unknown',false]])assert.equal(themeCompatibility(theme.manifest,version).compatible,expected);
        const folder=path.join(temporary,'incompatible');
        const actual=createSceneThemeStore({directory:()=>folder,appVersion:'1.5.1'});
        assert.equal((await actual.installationStatus(theme)).state,'incompatible');
        await assert.rejects(actual.importPackage(theme),/1\.5\.2/);
        await assert.rejects(actual.installPackage(theme),/1\.5\.2/);
        await assert.rejects(fs.stat(folder),{code:'ENOENT'});
        console.log('PASS: standalone sandboxed installer, sender/frame isolation, cancel without writes, closed-window cleanup and previewed snapshot installation, localized metadata and incompatible-version rejection.');
    } finally {await fs.rm(temporary,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
