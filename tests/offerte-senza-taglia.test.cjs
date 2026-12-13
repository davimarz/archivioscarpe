const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const promotions = html.slice(html.indexOf('id="view-promotions"'), html.indexOf('</main>'));

test('Offerte: niente La mia taglia né Usa questa taglia, resta Preferiti', () => {
  assert.doesNotMatch(promotions, /promotionsPersonalSize|savePromotionsSize|Usa questa taglia/);
  assert.match(promotions, /id="favoritesOnly"[^>]*>♥ Preferiti/);
  // La taglia resta impostabile nelle Impostazioni
  assert.match(html, /id="personalSize"/);
});

test('Marca è una domanda iniziale, pagine per marca restano nei Filtri', () => {
  const questions = promotions.slice(promotions.indexOf('class="promotion-questions"'), promotions.indexOf('id="promotionsFilterDialog"'));
  assert.match(questions, /Quale marca\?/);
  assert.match(questions, /id="promotionsBrand"/);
  const dialog = promotions.slice(promotions.indexOf('id="promotionsFilterDialog"'), promotions.indexOf('class="promotions-tools"'));
  assert.match(dialog, /href="\.\/offerte\/"/);
  assert.doesNotMatch(dialog, /id="promotionsBrand"/);
});
