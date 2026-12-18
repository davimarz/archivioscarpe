// Test fase 2 "Dark premium": grafica scura/lime, installazione PWA,
// backup utente visibile/condivisibile. Run: node --test tests/dark-premium-fase2.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');

const html = fs.readFileSync('index.html', 'utf8');
const css = fs.readFileSync('assets/guardaroba.css', 'utf8');
const wardrobe = fs.readFileSync('assets/wardrobe-app.js', 'utf8');
const manifest = JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8'));
const sw = fs.readFileSync('sw.js', 'utf8');

test('tema chiaro coerente bianco/crema-verde 2026-12-13, admin esclusa', () => {
  assert.match(css, /body\.bg-slate-950\{[^}]*--bg:#f6f3ea/);
  assert.match(css, /body\.bg-slate-950\{[^}]*--lime:#3a9d73/);
  assert.match(css, /color-scheme:light/);
  assert.match(html, /<meta name="theme-color" content="#fcfbf4">/);
  assert.equal(manifest.theme_color, '#fcfbf4');
  assert.equal(manifest.background_color, '#fcfbf4');
});

test('free app badge is short enough for small screens', () => {
  assert.match(html, /class="free-app-badge">App gratuita<\/p>/);
});

test('install button with Android prompt, iPhone steps and in-app browser notice', () => {
  assert.match(html, /id="installAppButton"[^>]*>📲 Installa l'app gratuita</);
  assert.match(html, /id="settingsInstallButton"/);
  assert.match(wardrobe, /addEventListener\('beforeinstallprompt'/);
  assert.match(wardrobe, /deferredInstallPrompt\.prompt\(\)/);
  assert.match(wardrobe, /Aggiungi alla schermata Home/);
  assert.match(wardrobe, /isInAppBrowser/);
  assert.match(wardrobe, /Apri nel browser/);
  assert.match(wardrobe, /display-mode: standalone/);
  assert.match(wardrobe, /addEventListener\('appinstalled'/);
});

test('manifest shortcuts open add, check and offers', () => {
  const urls = manifest.shortcuts.map(s => s.url);
  assert.deepEqual(urls, ['./?tab=add', './?tab=check', './?tab=promotions']);
  assert.match(wardrobe, /URLSearchParams\(location\.search\)\.get\('tab'\)/);
  assert.match(manifest.description, /gratuita/);
});

test('backup is visible, shareable and remembers the last copy', () => {
  assert.match(html, /id="lastBackupStatus"/);
  assert.match(html, /onclick="shareShoeBackup\(\)"/);
  assert.match(html, /id="backupReminder"/);
  assert.match(wardrobe, /navigator\.canShare\(\{ files: \[file\] \}\)/);
  assert.match(wardrobe, /navigator\.share\(\{ files: \[file\]/);
  assert.match(wardrobe, /archivio_last_backup_v1/);
  assert.match(wardrobe, /Ultima copia:/);
  // Formato backup invariato: i backup v1 restano importabili.
  assert.match(wardrobe, /format: 'kicksarchive-backup', version: 1/);
  assert.match(wardrobe, /parsed\.format !== 'kicksarchive-backup' \|\| parsed\.version !== 1/);
});

test('restore offers replace or merge without losing existing shoes', () => {
  assert.match(wardrobe, /OK = Sostituisci/);
  assert.match(wardrobe, /Unire le scarpe del backup/);
  assert.match(wardrobe, /knownIds/);
});

test('navigation has central + and five destinations', () => {
  for (const tab of ['archive', 'check', 'add', 'promotions', 'settings']) {
    assert.ok(html.includes('id="tab-' + tab + '"'), tab);
  }
  assert.match(html, /id="tab-add"[^>]*>\+</);
  assert.match(css, /#tab-add \{[^}]*border-radius: 50%/s);
});

test('cache and asset versions are aligned for the new release', () => {
  assert.match(sw, /archivio-scarpe-shell-v104/);
  for (const asset of ['guardaroba.css', 'wardrobe-app.js', 'manifest.webmanifest']) {
    const inPage = new RegExp(asset.replace('.', '\\.') + '\\?v=(\\d+)').exec(html);
    const inShell = new RegExp(asset.replace('.', '\\.') + '\\?v=(\\d+)').exec(sw);
    assert.ok(inPage && inShell, asset);
    assert.equal(inShell[1], inPage[1], asset);
  }
  assert.match(wardrobe, /sw\.js\?v=31/);
});

test('logo blu nuovo in tutta la web app', () => {
  const icon = fs.readFileSync('assets/archivio-scarpe-blu.svg', 'utf8');
  assert.match(icon, /data:image\/webp;base64,/);
  assert.ok(manifest.icons.every(i => i.src.includes('archivio-scarpe-blu')));
  assert.match(html, /rel="icon" type="image\/svg\+xml" href="\.\/assets\/archivio-scarpe-blu\.svg"/);
  assert.match(html, /<img src="\.\/assets\/archivio-scarpe-blu\.svg"[^>]*class="brand-mark/);
  assert.doesNotMatch(html, /archivio-scarpe-lime\.svg/);
  assert.match(sw, /archivio-scarpe-blu\.svg/);
});
