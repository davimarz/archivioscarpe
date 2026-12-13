const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/promotions-app.js'), 'utf8');
const promotions = html.slice(html.indexOf('id="view-promotions"'), html.indexOf('</main>'));
const questions = promotions.slice(promotions.indexOf('class="promotion-questions"'), promotions.indexOf('id="promotionsFilterDialog"'));

test('Domande iniziali in ordine: misura, sesso, tipologia, marca, sconto', () => {
  const order = ['Che misura cerchi?', 'Per chi sono?', 'Che tipo di scarpa?', 'Quale marca?', 'Quanto sconto vuoi?']
    .map(text => questions.indexOf(text));
  assert.ok(order.every(index => index >= 0), 'tutte le domande presenti');
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'ordine corretto');
  for (const id of ['promotionsSize', 'promotionsAudience', 'promotionsType', 'promotionsBrand',
    'promotionsDiscount40', 'promotionsDiscount50', 'promotionsDiscount60', 'promotionsDiscountOltre']) {
    assert.match(questions, new RegExp('id="' + id + '"'));
    assert.equal(promotions.split('id="' + id + '"').length - 1, 1, id + ' una sola volta');
  }
});

test('Le domande iniziali si applicano subito, senza aprire i Filtri', () => {
  assert.match(js, /\[sizeSelect, audienceSelect, typeSelect, brandSelect, \.\.\.discountInputs\]/);
});

test('Taglia, per chi, tipologia e marca aprono un popup di selezione facoltativo', () => {
  for (const id of ['promotionsSize', 'promotionsAudience', 'promotionsType', 'promotionsBrand']) {
    assert.match(questions, new RegExp('data-question-target="' + id + '"'), id + ' pulsante popup');
    assert.match(questions, new RegExp('<select id="' + id + '" hidden'), id + ' select nascosta');
  }
  assert.match(promotions, /id="promotionsQuestionDialog"/);
  assert.match(promotions, /Facoltativo: puoi anche non scegliere nulla\./);
  assert.match(js, /openQuestionPopup\(document\.getElementById\(button\.dataset\.questionTarget\)\)/);
  assert.match(js, /questionDialog\.showModal\(\)/);
  assert.match(js, /activeQuestionSelect\.dispatchEvent\(new Event\('change'/);
});
