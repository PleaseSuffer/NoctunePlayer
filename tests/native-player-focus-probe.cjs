const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), out = path.join(__dirname, '.artifacts/player-focus');
const archive = process.argv.find(value => value.startsWith('--app-asar='))?.slice('--app-asar='.length);
const source = archive ? path.resolve(archive) : root;
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(out, 'profile-')));
const fixture = path.join(out, 'playing.wav');
fs.writeFileSync(fixture, require(path.join(root, 'tests/helpers/tag-audio.cjs')).audioFixture(40).buffer);
const windows = [], wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = (win, code) => win.webContents.executeJavaScript(code);
const until = async callback => { for (let i = 0; i < 150; i++) { if (await callback()) return; await wait(50); } throw Error('Timed out'); };
const key = async (win, keyCode, modifiers = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode === 'Return' || keyCode === 'Space') win.webContents.sendInputEvent({ type: 'char', keyCode: keyCode === 'Return' ? '\r' : ' ', modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await wait(35);
};
app.on('browser-window-created', (_, win) => {
    windows.push(win);
    win.webContents.on('did-finish-load', async () => {
        if (!win.webContents.getURL().endsWith('/renderer/index.html')) return;
        try {
            win.show(); win.focus(); await wait(500);
            await run(win, `loadMusicFromFiles([${JSON.stringify(fixture)}])`);
            await until(() => run(win, '!!parsedMetadataCache[0]'));
            await run(win, 'playTrack(0)'); await until(() => run(win, 'isPlaying'));
            assert.equal(await run(win, `document.getElementById('mini-player').inert`), true);
            await run(win, `document.getElementById('btn-minimize').focus();document.getElementById('mini-btn-next').focus()`);
            assert.equal(await run(win, `document.activeElement.id`), 'btn-minimize', 'hidden mini cannot take focus');
            await key(win, 'Return');
            assert.deepEqual(await run(win, `({main:mainPlayer.inert,mini:miniPlayer.inert,focus:document.activeElement.id})`), { main: true, mini: false, focus: 'mini-btn-play-pause' });
            await run(win, `playlistElem.insertAdjacentHTML('beforeend','<li><button id="hidden-track">Track</button></li>');document.getElementById('hidden-track').focus();document.getElementById('btn-next').focus()`);
            assert.equal(await run(win, 'document.activeElement.id'), 'mini-btn-play-pause', 'hidden main and new playlist rows reject focus');
            for (const modifiers of [[], ['shift']]) {
                for (let i = 0; i < 26; i++) {
                    await key(win, 'Tab', modifiers);
                    assert.equal(await run(win, `!!document.activeElement.closest('#main-player')`), false, 'Tab never enters hidden main');
                }
            }
            await run(win, `document.getElementById('mini-volume-btn').focus()`);
            assert.equal(await run(win, `getComputedStyle(document.getElementById('mini-volume-controls')).visibility`), 'visible');
            await key(win, 'Tab'); assert.equal(await run(win, 'document.activeElement.id'), 'mini-volume-slider');
            await run(win, `document.getElementById('mini-volume-btn').focus()`);
            await key(win, 'Space'); assert.equal(await run(win, 'isMuted'), true); assert.equal(await run(win, 'isPlaying'), true);
            await key(win, 'Space'); assert.equal(await run(win, 'isMuted'), false);
            await run(win, `document.getElementById('btn-expand').focus()`); await key(win, 'Return');
            assert.deepEqual(await run(win, `({main:mainPlayer.inert,mini:miniPlayer.inert,focus:document.activeElement.id})`), { main: false, mini: true, focus: 'btn-minimize' });
            for (let i = 0; i < 35; i++) {
                await key(win, 'Tab');
                assert.equal(await run(win, `!!document.activeElement.closest('#mini-player')`), false, 'Tab never enters hidden mini');
            }
            await run(win, `document.getElementById('btn-minimize').click();window.hotkeyBindings.togglePlay='Space';floatingMiniPlayer.open(false)`);
            await until(() => Promise.resolve(windows.some(w => !w.isDestroyed() && w.webContents.getURL().includes('/mini-player/index.html') && !w.webContents.isLoading())));
            const floating = windows.find(w => !w.isDestroyed() && w.webContents.getURL().includes('/mini-player/index.html'));
            floating.show(); floating.focus(); await wait(500);
            await run(floating, `document.querySelector('[data-action="mute"]').focus()`);
            await key(floating, 'Space'); await until(() => run(win, 'isMuted'));
            assert.equal(await run(win, 'isPlaying'), true, 'focused mute overrides Space playback shortcut');
            await key(floating, 'Space'); await until(() => run(win, '!isMuted'));
            await run(floating, `document.querySelector('[data-action="expand"]').click()`);
            await until(() => run(win, '!mainPlayer.inert && miniPlayer.inert'));
            assert.equal(await run(win, 'document.activeElement.id'), 'btn-minimize', 'native expand restores main focus');
            console.log('PASS: real Tab/Shift+Tab exclude hidden views and new playlist controls; compact/native expand restores focus; mini volume opens on focus; Space activates focused mute without pausing audio.');
            app.exit(0);
        } catch (error) { console.error(error); app.exit(1); }
    });
});
setTimeout(() => { console.error('TIMEOUT'); app.exit(1); }, 60000);
if (archive) {
    app.setAppPath(source);
    Object.defineProperty(app, 'isPackaged', { value: true });
    require(path.join(source, 'node_modules/electron-updater')).autoUpdater.checkForUpdates = async () => null;
}
require(path.join(source, 'src/main/index.js'));
