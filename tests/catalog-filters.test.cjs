const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

test('publishes only available Italian footwear with image and at least 10% verified discount', () => {
  const root = mkdtempSync(join(tmpdir(), 'archivio-filters-'));
  try {
    const feeds = join(root, 'LISTINI');
    mkdirSync(feeds);
    const header = 'product_name,brand_name,model_number,search_price,product_price_old,currency,merchant_category,availability,language,country,aw_deep_link,aw_image_url';
    const rows = [
      // Kept: exactly 10%.
      ['Scarpe Dieci', 'Marca', 'OK-10', 90, 100, 'EUR', 'Scarpe', 'in stock', 'it', 'IT', 'https://www.awin1.com/pclick.php?a=3150312&p=1', 'https://example.test/ok.jpg'],
      // Removed: 9.9% (rounds to 10, but below the exact threshold).
      ['Scarpe Quasi', 'Marca', 'NO-99', '90,10', 100, 'EUR', 'Scarpe', 'in stock', 'it', 'IT', 'https://www.awin1.com/pclick.php?a=3150312&p=2', 'https://example.test/no.jpg'],
      // Removed: unavailable.
      ['Scarpe Esaurite', 'Marca', 'NO-STOCK', 50, 100, 'EUR', 'Scarpe', 'out of stock', 'it', 'IT', 'https://www.awin1.com/pclick.php?a=3150312&p=3', 'https://example.test/stock.jpg'],
      // Removed: no image.
      ['Scarpe Senza Foto', 'Marca', 'NO-IMG', 50, 100, 'EUR', 'Scarpe', 'in stock', 'it', 'IT', 'https://www.awin1.com/pclick.php?a=3150312&p=4', ''],
      // Removed: declared non-Italian feed language/country.
      ['Scarpe Estere', 'Marca', 'NO-LANG', 50, 100, 'EUR', 'Scarpe', 'in stock', 'en', 'GB', 'https://www.awin1.com/pclick.php?a=3150312&p=5', 'https://example.test/lang.jpg'],
    ];
    writeFileSync(join(feeds, 'Negozio IT.csv'), [header, ...rows.map(row => row.join(','))].join('\n'));
    execFileSync(process.execPath, ['tools/awin/importa-listini-awin.cjs', root, feeds, '3150312']);
    const cards = JSON.parse(readFileSync(join(root, 'catalogo-awin.json')));
    assert.deepEqual(cards.map(card => card.model), ['OK-10']);
    const report = JSON.parse(readFileSync(join(root, 'catalogo-awin-report.json')));
    assert.equal(report.minimumDiscountPercent, 10);
    assert.equal(report.publishedOffers, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('client and verifier enforce the 10% threshold and progressive promotions loading', () => {
  const promotions = readFileSync('assets/promotions-app.js', 'utf8');
  const core = readFileSync('assets/master-core.js', 'utf8');
  const verifier = readFileSync('tools/awin/verifica-catalogo.cjs', 'utf8');
  assert.match(promotions, /exactPercent >= 10/);
  assert.match(core, /exactPercent >= 10/);
  assert.match(verifier, /sconto verificato di almeno il 10%/);
  assert.match(promotions, /loadedCount\(\) >= 72/);
  assert.match(promotions, /Caricamento delle altre offerte/);
});
