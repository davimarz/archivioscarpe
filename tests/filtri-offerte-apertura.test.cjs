const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets/promotions-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const catalogo = fs.readFileSync(path.join(root, 'assets/catalogo.js'), 'utf8');

test('Offerte all apertura: nessun filtro ripristinato da localStorage/sessionStorage', () => {
  assert.match(js, /localStorage\.removeItem\('archivio-scarpe-filtri-offerte-v1'\)/);
  assert.match(js, /sessionStorage\.removeItem\('promotion-state-v2'\)/);
  assert.doesNotMatch(js, /localStorage\.setItem\(FILTERS_KEY/);
  assert.doesNotMatch(js, /sessionStorage\.setItem\('promotion-state-v2'/);
  assert.doesNotMatch(js, /previousPromotionState|savedFilters/);
});

test('Offerte all apertura: default tutti i prodotti, base sconto 40%', () => {
  assert.match(js, /restoreFilters\(\['', '', 'all', '', '', 'discount', \[\]\]\)/);
  assert.match(js, /searchInput\.value=''/);
  assert.match(js, /favoritesOnly=false/);
  assert.match(js, /function openPromotions\(\) \{\s+resetFilters\(\);/);
  assert.doesNotMatch(js, /personal-size-changed/);
  assert.doesNotMatch(js, /personalSize\(\)/);
  assert.match(html, /\(di base già minimo 40%\)/);
  assert.match(html, /value="discount" selected>Sconto maggiore/);
});

test('Reset filtri non cancella archivio ne preferiti salvati', () => {
  assert.match(js, /FAVORITES_KEY='archivio-scarpe-preferiti-v1'/);
  assert.doesNotMatch(js, /removeItem\(FAVORITES_KEY\)|removeItem\('kicks_archive/);
});

test('Offerte non mostra il totale parziale dei primi blocchi', () => {
  assert.match(js, /await loadCompleteCatalog\(\);/);
  assert.match(js, /const rows = await catalog\.complete\(\);/);
  assert.doesNotMatch(js, /loadedCount\(\) >= 72/);
  assert.doesNotMatch(js, /Caricamento delle altre offerte/);
  assert.match(catalogo, /async complete\(\)/);
});

test('Cache aggiornata per consegnare il reset filtri', () => {
  assert.match(html, /promotions-app\.js\?v=43/);
  assert.match(html, /guardaroba\.css\?v=22/);
  assert.match(html, /catalogo\.js\?v=11/);
  assert.match(sw, /archivio-scarpe-shell-v102/);
  assert.match(sw, /promotions-app\.js\?v=43/);
  assert.match(sw, /guardaroba\.css\?v=22/);
  assert.match(sw, /catalogo\.js\?v=11/);
});
