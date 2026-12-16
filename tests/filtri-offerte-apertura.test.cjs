const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets/promotions-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

test('Offerte all apertura: nessun filtro ripristinato da localStorage/sessionStorage', () => {
  assert.match(js, /localStorage\.removeItem\('archivio-scarpe-filtri-offerte-v1'\)/);
  assert.match(js, /sessionStorage\.removeItem\('promotion-state-v2'\)/);
  assert.doesNotMatch(js, /localStorage\.setItem\(FILTERS_KEY/);
  assert.doesNotMatch(js, /sessionStorage\.setItem\('promotion-state-v2'/);
  assert.doesNotMatch(js, /previousPromotionState|savedFilters/);
});

test('Offerte all apertura: default tutti i prodotti, base sconto 40%', () => {
  for (const line of ["searchInput.value=''", "sizeSelect.value=''", "brandSelect.value=''",
    "typeSelect.value=''", "audienceSelect.value=''", "sortSelect.value='discount'",
    'setDiscountBands([])', 'favoritesOnly=false']) assert.ok(js.includes(line), line);
  assert.doesNotMatch(js, /personalSize\(\)/);
  assert.match(html, /di base già minimo 40%/);
  assert.match(html, /value="discount" selected>Sconto maggiore/);
});

test('Reset filtri non cancella archivio ne preferiti salvati', () => {
  assert.match(js, /FAVORITES_KEY='archivio-scarpe-preferiti-v1'/);
  assert.doesNotMatch(js, /removeItem\(FAVORITES_KEY\)|removeItem\('kicks_archive/);
});

test('Cache aggiornata per consegnare il reset filtri', () => {
  assert.match(html, /promotions-app\.js\?v=40/);
  assert.match(sw, /archivio-scarpe-shell-v98/);
  assert.match(sw, /promotions-app\.js\?v=40/);
});
