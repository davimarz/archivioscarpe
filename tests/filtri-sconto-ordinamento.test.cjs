const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/promotions-app.js'), 'utf8');
const promotions = html.slice(html.indexOf('id="view-promotions"'), html.indexOf('</main>'));
const dialog = promotions.slice(promotions.indexOf('id="promotionsFilterDialog"'), promotions.indexOf('class="promotions-tools"'));
const tools = promotions.slice(promotions.indexOf('class="promotions-tools"'));

test('Domande iniziali: niente Solo scontati, flag sconto 50/60/Oltre, catalogo già minimo 40%', () => {
  const dialog = promotions.slice(promotions.indexOf('class="promotion-questions"'), promotions.indexOf('id="promotionsFilterDialog"'));
  assert.doesNotMatch(promotions, /Solo scontati/);
  for (const id of ['promotionsDiscount50','promotionsDiscount60','promotionsDiscountOltre'])
    assert.match(dialog, new RegExp('id="' + id + '"'));
  assert.doesNotMatch(dialog, /promotionsDiscount40|> 40%</); assert.match(dialog, /> 50%</);
  assert.match(dialog, /> 60%</); assert.match(dialog, /> Oltre</);
  assert.match(js, /inDiscountBands/);
});

test('Ordinamento fuori dai Filtri, accanto a Preferiti, tre opzioni', () => {
  assert.doesNotMatch(dialog, /promotionsSort|Ordinamento/);
  assert.match(tools, /id="favoritesOnly"[\s\S]*Ordinamento[\s\S]*id="promotionsSort"/);
  assert.doesNotMatch(tools, /Casuale|scontati prima/);
  assert.match(tools, /value="discount" selected>Sconto maggiore/);
  assert.match(tools, /value="price-asc">Prezzo crescente/);
  assert.match(tools, /value="price-desc">Prezzo decrescente/);
});
