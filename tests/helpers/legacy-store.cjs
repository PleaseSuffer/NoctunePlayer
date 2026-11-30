// Released packages stay public for older clients and double as offline fixtures.
// Tests must never depend on ignored authoring checkouts from NoctuneStore.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const official = require('../../addons/catalog/official.json');
const marketplace = require('../../addons/catalog/marketplace.json');
function packageFile(kind, id) {
    const entry = [...official.entries, ...marketplace.entries].find(entry => entry.id === id && (entry.kind || 'extension') === kind);
    if (!entry) throw new Error('Missing legacy fixture: ' + kind + ':' + id);
    const extension = kind === 'theme' ? 'noctheme' : 'noctaddon';
    return path.join(root, 'addons/distribution', entry.id, entry.version, `${entry.id}-${entry.version}.${extension}`);
}
const addon = id => JSON.parse(fs.readFileSync(packageFile('extension', id), 'utf8'));
let directory;
function themeDirectory() {
    if (directory) return directory;
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noctune-legacy-themes-'));
    process.once('exit', () => fs.rmSync(directory, { recursive: true, force: true }));
    for (const id of ['02-night-hill', '03-rain-window', '05-obsessed-over-camera']) {
        const pkg = JSON.parse(fs.readFileSync(packageFile('theme', id), 'utf8'));
        const folder = path.join(directory, id), assets = {};
        fs.mkdirSync(path.join(folder, 'assets'), { recursive: true });
        for (const [key, value] of Object.entries(pkg.assets)) {
            if (!/^[a-zA-Z0-9-]+$/.test(key) || !value.startsWith('data:image/png;base64,')) throw new Error('Invalid legacy theme asset');
            assets[key] = `assets/${key}.png`;
            fs.writeFileSync(path.join(folder, assets[key]), Buffer.from(value.slice(value.indexOf(',') + 1), 'base64'));
        }
        fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ ...pkg.manifest, script: 'scene.js', assets }));
        fs.writeFileSync(path.join(folder, 'scene.js'), pkg.script);
    }
    return directory;
}
module.exports = { packageFile, addon, themeDirectory };
