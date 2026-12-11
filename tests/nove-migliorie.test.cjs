const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const m = require('../assets/migliorie.js');

test('1 filtri ricordati e taglia personale', () => {
  const promo = read('assets/promotions-app.js'), wardrobe = read('assets/wardrobe-app.js');
  assert.match(promo, /archivio-scarpe-filtri-offerte-v1/);
  assert.match(wardrobe, /archivio-scarpe-taglia-personale/);
  assert.match(read('index.html'), /La mia taglia/);
});
test('2 font compressi e foto veloci', () => {
  assert.match(read('assets/guardaroba.css'), /data:font\/woff2;base64/);
  assert.match(read('index.html'), /preconnect" href="https:\/\/www\.sportlandweb\.it/);
  assert.match(read('assets/promotions-app.js'), /fetchPriority = 'low'/);
  assert.match(read('assets/migliorie.css'), /offer-skeleton/);
});
test('3 onboarding 3 schermate e demo', () => {
  const wardrobe = read('assets/wardrobe-app.js');
  assert.match(wardrobe, /onboardingSteps/);
  assert.match(wardrobe, /addDemoShoes/);
  assert.match(read('index.html'), /Prova con scarpe demo/);
});
test('4 AI: Gemini/OpenAI/Claude/senza chiave, nessuna chiave nel codice', () => {
  assert.deepEqual(Object.keys(m.aiProviders), ['auto', 'gemini', 'openai', 'claude', 'device', 'manual']);
  assert.equal(m.aiProviders.device.needsKey, false);
  const gemini = read('assets/gemini-app.js');
  assert.match(gemini, /api\.openai\.com/); assert.match(gemini, /api\.anthropic\.com/);
  assert.doesNotMatch(gemini + read('index.html'), /sk-[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{20,}/);
  assert.deepEqual(m.parseAiJson('```json\n{"marca":"Nike"}\n```'), { marca: 'Nike' });
});
test('5 condividi offerta con link tracciato', () => {
  const url = new URL(m.shareUrl({ merchant: 'Cisalfa', name: 'Nike Air', color: 'Nero', size: '42' }));
  assert.equal(url.searchParams.get('utm_source'), 'share');
  assert.ok(url.searchParams.get('offerta'));
  assert.match(read('assets/promotions-app.js'), /Condividi offerta/);
});
test('6 pagine marca e link diretto singola scarpa', () => {
  assert.ok(fs.existsSync(path.join(root, 'offerte/index.html')));
  assert.match(read('sitemap.xml'), /offerte\//);
  assert.match(read('tools/genera-pagine-marche.cjs'), /offerta=/);
  assert.match(read('tools/genera-pagine-marche.cjs'), /originalPrice.*euro\(p\.originalPrice\)/);
  assert.match(read('offerte/adidas/index.html'), /<s class="was">[\d.,]+\s*€<\/s>/);
  assert.match(read('offerte/adidas/index.html'), /class="back" href="\.\.\/"/);
  assert.match(read('.github/workflows/aggiorna-catalogo.yml'), /genera-pagine-marche/);
});
test('7 ce l hai gia simile', () => {
  const hit = m.similarShoe(
    { brand: 'Nike', name: 'Nike Air Force 1 Bianco', color: 'Bianco' },
    [{ brand: 'Nike', model: 'Air Force 1', colors: 'Bianco' }, { brand: 'Adidas', model: 'Air Force', colors: 'Bianco' }]);
  assert.equal(hit.shoe.brand, 'Nike');
  assert.equal(m.similarShoe({ brand: 'Nike', name: 'Nike Air' }, [{ brand: 'Nike', model: 'Air', demo: true }]), null);
});
test('8 preferiti e calo prezzo', () => {
  const product = { merchant: 'Cisalfa', name: 'Nike Air', color: 'Nero', size: '42', price: 80 };
  const key = m.offerKey(product);
  const drops = m.priceDrops({ [key]: { key, price: 100 } }, [product]);
  assert.equal(drops.length, 1); assert.equal(drops[0].currentPrice, 80);
  assert.match(read('assets/promotions-app.js'), /archivio-scarpe-preferiti-v1/);
});
test('9 ordini commissioni Awin reali in admin, token fuori dal sito', () => {
  const admin = read('admin/index.html');
  assert.match(admin, /Ordini per canale e campagna/);
  assert.doesNotMatch(admin, /segreti Supabase/);
  assert.doesNotMatch(admin, /AWIN_API_TOKEN\s*[:=]\s*['"][^'"]+['"]/);
});
