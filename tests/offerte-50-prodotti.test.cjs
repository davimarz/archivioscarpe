const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets/promotions-app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/guardaroba.css'), 'utf8');

test('Offerte: 50 prodotti per volta, pagine da 50', () => {
  assert.match(js, /const PROMOTIONS_PAGE_SIZE = 50;/);
  assert.match(js, /let visiblePromotions = PROMOTIONS_PAGE_SIZE;/);
  assert.match(js, /visiblePromotions \+= PROMOTIONS_PAGE_SIZE;/);
  assert.match(js, /Math\.ceil\(total \/ PROMOTIONS_PAGE_SIZE\)/);
  assert.match(js, /index % PROMOTIONS_PAGE_SIZE === 0/);
  assert.doesNotMatch(js, /visiblePromotions = 6|visiblePromotions \+= 6|\/ 6\)|% 6 === 0/);
});

test('Offerte 50: render leggero, foto lazy tranne le prime', () => {
  assert.match(js, /document\.createDocumentFragment\(\)/);
  assert.match(js, /priorityIndex < 4\) \? 'eager' : 'lazy'/);
  assert.match(js, /priorityIndex < 4\) \? 'high' : 'low'/);
  assert.match(css, /#promotionsGrid \.cisalfa-product-card\{content-visibility:auto/);
});
