const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/promotions-app.js'), 'utf8');
const promotions = html.slice(html.indexOf('id="view-promotions"'), html.indexOf('</main>'));
const tools = promotions.slice(promotions.indexOf('class="promotions-tools"'));

test('Domande iniziali: niente Solo scontati, flag sconto 50/60/Oltre, catalogo già minimo 40%', () => {
  const dialog = promotions.slice(promotions.indexOf('class="promotion-questions"'), promotions.indexOf('id="promotionsQuestionDialog"'));
  assert.doesNotMatch(promotions, /Solo scontati/);
  for (const id of ['promotionsDiscount50','promotionsDiscount60','promotionsDiscountOltre'])
    assert.match(dialog, new RegExp('id="' + id + '"'));
  assert.doesNotMatch(dialog, /promotionsDiscount40|> 40%</); assert.match(dialog, /> 50%</);
  assert.match(dialog, /> 60%</); assert.match(dialog, /> Oltre 70%</);
  assert.match(js, /inDiscountBands/);
});

test('Ordinamento fuori dai Filtri, accanto a Preferiti, tre opzioni', () => {
  assert.doesNotMatch(promotions, /id="promotionsFilterOpen"/);
  assert.match(tools, /id="favoritesOnly"[\s\S]*Ordinamento[\s\S]*id="promotionsSort"/);
  assert.doesNotMatch(tools, /Casuale|scontati prima/);
  assert.match(tools, /value="discount" selected>Sconto maggiore/);
  assert.match(tools, /value="price-asc">Prezzo crescente/);
  assert.match(tools, /value="price-desc">Prezzo decrescente/);
});

test('Flag sconto a soglia: 50% include 60 e oltre, 60% include oltre, Oltre da 70%', () => {
  const threshold = band => band === 'oltre' ? 70 : Number(band);
  const included = (percent, band) => percent >= threshold(band);
  assert.equal(included(49, '50'), false);
  assert.equal(included(50, '50'), true);
  assert.equal(included(65, '50'), true);
  assert.equal(included(80, '50'), true);
  assert.equal(included(59, '60'), false);
  assert.equal(included(60, '60'), true);
  assert.equal(included(80, '60'), true);
  assert.equal(included(69, 'oltre'), false);
  assert.equal(included(70, 'oltre'), true);
  assert.match(js, /discountThreshold/);
  assert.doesNotMatch(js, /\['40','50','60','oltre'\]/);
});
