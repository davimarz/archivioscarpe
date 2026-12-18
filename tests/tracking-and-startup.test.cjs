const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const catalog = require('../assets/catalogo.js');

test('the 8 tracked social links normalize to channel and campaign for Awin', () => {
  const cases = [
    ['?utm_source=tt&utm_medium=organic', { channel: 'tiktok', campaign: 'tt-organic-generale' }],
    ['?utm_source=tt&utm_medium=paid', { channel: 'tiktok', campaign: 'tt-paid-generale' }],
    ['?utm_source=whatsapp', { channel: 'whatsapp', campaign: '' }],
    ['?utm_source=facebook', { channel: 'facebook', campaign: '' }],
    ['?utm_source=threads', { channel: 'threads', campaign: '' }],
    ['?utm_source=instagram&utm_campaign=ig-reel-prova', { channel: 'instagram', campaign: 'ig-reel-prova' }],
    ['?utm_source=instagram&utm_campaign=ig-reel', { channel: 'instagram', campaign: 'ig-reel' }],
    ['?utm_source=instagram&utm_campaign=ig-storia', { channel: 'instagram', campaign: 'ig-storia' }],
  ];
  for (const [search, expected] of cases) {
    assert.deepEqual(catalog.trafficAttribution(search), expected, search);
  }
  assert.deepEqual(catalog.trafficAttribution('?utm_source=telegram'), { channel: '', campaign: '' });
  assert.deepEqual(catalog.trafficAttribution(''), { channel: '', campaign: '' });
});

test('stored attribution keeps channel and campaign, and reads the old format', () => {
  assert.deepEqual(
    catalog.parseStoredAttribution(JSON.stringify({ channel: 'tiktok', campaign: 'tt-organic-generale' })),
    { channel: 'tiktok', campaign: 'tt-organic-generale' });
  assert.deepEqual(
    catalog.parseStoredAttribution(JSON.stringify({ channel: 'instagram', campaign: 'ig-reel-prova' })),
    { channel: 'instagram', campaign: 'ig-reel-prova' });
  assert.deepEqual(catalog.parseStoredAttribution('tiktok'), { channel: 'tiktok', campaign: '' });
  assert.deepEqual(catalog.parseStoredAttribution('{"channel":"evil","campaign":"x"}'), { channel: '', campaign: '' });
  assert.deepEqual(catalog.parseStoredAttribution(null), { channel: '', campaign: '' });
});

test('home banner uses indexed blocks instead of downloading the whole catalog', () => {
  const script = fs.readFileSync('assets/promotions-app.js', 'utf8');
  assert.match(script, /openIndexedAwinCatalog\(\s*'\.\/catalogo-awin\.json', '\.\/catalogo-awin-indice\.json'\)/);
  assert.doesNotMatch(script, /loadCurrentAwinCatalog/);
  assert.match(script, /for \(let block = 0; block < 4 && !catalog\.ended\(\); block\+\+\)/);
  assert.match(script, /clickref4', attribution\.channel/);
  assert.match(script, /clickref5', attribution\.campaign/);
});

test('home says the app is free and share preview uses the social image', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /class="free-app-badge">App gratuita/);
  assert.match(html, /property="og:image" content="https:\/\/davimarz\.github\.io\/archivioscarpe\/assets\/archivio-scarpe-social\.jpg"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /property="og:locale" content="it_IT"/);
  assert.match(html, /rel="canonical" href="https:\/\/davimarz\.github\.io\/archivioscarpe\/"/);
  assert.match(html, /name="twitter:image" content="https:\/\/davimarz\.github\.io\/archivioscarpe\/assets\/archivio-scarpe-social\.jpg"/);
});

test('service worker shell versions match the page asset versions', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const sw = fs.readFileSync('sw.js', 'utf8');
  for (const asset of ['catalogo.js', 'promotions-app.js', 'master-core.js', 'camera.js',
    'archive-storage.js', 'wardrobe-app.js', 'gemini-app.js', 'footwear.js', 'guardaroba.css']) {
    const inPage = new RegExp(asset.replace('.', '\\.') + '\\?v=(\\d+)').exec(html);
    const inShell = new RegExp(asset.replace('.', '\\.') + '\\?v=(\\d+)').exec(sw);
    assert.ok(inPage && inShell, asset + ' versioned in both files');
    assert.equal(inShell[1], inPage[1], asset + ' version aligned');
  }
});

test('#promozioni at startup: analytics session id exists before openAddress runs', () => {
  const script = fs.readFileSync('assets/promotions-app.js', 'utf8');
  // openAddress() gira dentro l'IIFE e switchTab chiama recordAppEvent
  // prima di cambiare vista: un const dichiarato dopo l'IIFE esploderebbe
  // in TDZ e la pagina resterebbe su Armadio.
  assert.ok(script.indexOf('let analyticsSessionId;') >= 0);
  assert.ok(script.indexOf('let analyticsSessionId;') < script.indexOf('(async () => { // data-awin-import'));
  assert.doesNotMatch(script, /const analyticsSessionId/);
  assert.match(script, /analyticsSessionId \?\?= appSessionId\(\)/);
});

test('home banner auto-scrolls without waiting for a user click', () => {
  const script = fs.readFileSync('assets/promotions-app.js', 'utf8');
  // Regressione: il pulsante di rotazione non esiste piu nella home, ma
  // refreshBanner lo referenziava prima di scheduleRotation(): scattava un
  // ReferenceError e lo scorrimento partiva solo dopo un tocco dell'utente.
  assert.doesNotMatch(script, /rotationButton/);
  assert.match(script, /slot\.closest\('aside'\)\.classList\.remove\('hidden'\);\s+interactionPaused = false;\s+clearTimeout\(resumeTimer\);\s+scheduleRotation\(\);/);
  // Pausa su interazione, ripresa automatica, clic prodotto non intercettato.
  assert.match(script, /slot\.addEventListener\('pointerdown', pauseRotation, \{ passive: true \}\)/);
  assert.match(script, /slot\.addEventListener\('touchstart'[\s\S]*?pauseRotation\(\);/);
  assert.match(script, /slot\.addEventListener\('mouseenter', pauseRotation\)/);
  assert.match(script, /slot\.addEventListener\('focusin', pauseRotation\)/);
  assert.match(script, /const resumeRotation = \(delay = 3000\)/);
  assert.doesNotMatch(script, /slot\.addEventListener\('click'/);
});
