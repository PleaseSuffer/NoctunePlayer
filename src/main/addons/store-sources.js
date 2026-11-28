// Store locations are part of the installed client, independent of build tools.
const { httpsUrl } = require('./network');
const REPOSITORY_URL = 'https://github.com/PleaseSuffer/NoctuneStore';
const RAW_ROOT = 'https://raw.githubusercontent.com/PleaseSuffer/NoctuneStore/main/';
const LEGACY_ROOT = 'https://raw.githubusercontent.com/PleaseSuffer/NoctunePlayer/main/';
const catalogUrl = name => RAW_ROOT + 'addons/catalog/' + name + '.json';
function packagePath(entry) {
  return 'addons/distribution/' + entry.id + '/' + entry.version + '/' + entry.id + '-' + entry.version + (entry.kind === 'theme' ? '.noctheme' : '.noctaddon');
}
const packageUrl = entry => RAW_ROOT + packagePath(entry);
const previewUrl = entry => RAW_ROOT + 'addons/previews/' + entry.id + '/' + entry.version + '/preview.webm';
function isPackageUrl(value, entry, official = false) {
  const url = httpsUrl(value);
  if (url.href !== value || url.search || url.hash || /%|\\/.test(url.pathname)) return false;
  if ([packageUrl(entry), LEGACY_ROOT + packagePath(entry)].includes(value)) return true;
  // Retain old official snapshots, including commit-pinned Raw packages.
  return official && (url.origin === 'https://raw.githubusercontent.com' && /^\/PleaseSuffer\/NoctunePlayer\/[a-f0-9]{40}\//.test(url.pathname) && url.pathname.split('/').slice(4).join('/') === packagePath(entry) ||
    url.origin === 'https://github.com' && /^\/PleaseSuffer\/NoctunePlayer\/releases\/download\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\.noctaddon$/.test(url.pathname));
}
function isPreviewUrl(value, entry) {
  const url = httpsUrl(value);
  return url.href === value && [previewUrl(entry), LEGACY_ROOT + 'addons/previews/' + entry.id + '/' + entry.version + '/preview.webm'].includes(value);
}
function validateDownloadUrl(original) {
  return value => {
    const url = httpsUrl(value);
    if (value === original) return;
    // Only cached official Releases need redirects. Raw store requests stay exact.
    if (original.startsWith('https://github.com/PleaseSuffer/NoctunePlayer/releases/download/') &&
      url.origin === 'https://release-assets.githubusercontent.com' &&
      url.pathname.startsWith('/github-production-release-asset/') && !/%|\\/.test(url.pathname)) return;
    throw new Error('Store download redirect forbidden');
  };
}
module.exports = { REPOSITORY_URL, RAW_ROOT, LEGACY_ROOT, catalogUrl, packagePath, packageUrl, previewUrl, isPackageUrl, isPreviewUrl, validateDownloadUrl };
