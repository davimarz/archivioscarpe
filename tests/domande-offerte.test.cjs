const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/promotions-app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/guardaroba.css'), 'utf8');
const promotions = html.slice(html.indexOf('id="view-promotions"'), html.indexOf('</main>'));
const questions = promotions.slice(promotions.indexOf('class="promotion-questions"'), promotions.indexOf('id="promotionsQuestionDialog"'));

test('Domande iniziali in ordine: misura, sesso, tipologia, marca, sconto', () => {
  const order = ['Che misura cerchi?', 'Per chi sono?', 'Che tipo di scarpa?', 'Quale marca?', 'Quanto sconto vuoi?']
    .map(text => questions.indexOf(text));
  assert.ok(order.every(index => index >= 0), 'tutte le domande presenti');
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'ordine corretto');
  for (const id of ['promotionsSize', 'promotionsAudience', 'promotionsType', 'promotionsBrand',
    'promotionsDiscount50', 'promotionsDiscount60', 'promotionsDiscountOltre']) {
    assert.match(questions, new RegExp('id="' + id + '"'));
    assert.equal(promotions.split('id="' + id + '"').length - 1, 1, id + ' una sola volta');
  }
});

test('Le domande iniziali si applicano subito, senza aprire i Filtri', () => {
  assert.match(js, /\[sizeSelect, audienceSelect, typeSelect, brandSelect\]\.forEach/);
  assert.match(js, /discountInputs\.forEach\(input => input\.addEventListener\('change'/);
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

test('Domande compatte: solo pulsante, scelta a destra, nessuna numerazione', () => {
  assert.doesNotMatch(questions, />\s*[1-5]\.\s/);
  assert.doesNotMatch(questions, /Trova la tua offerta/);
  for (const [target, question, value] of [
    ['promotionsSize', 'Che misura cerchi?', 'promotionsSizeValue'],
    ['promotionsAudience', 'Per chi sono?', 'promotionsAudienceValue'],
    ['promotionsType', 'Che tipo di scarpa?', 'promotionsTypeValue'],
    ['promotionsBrand', 'Quale marca?', 'promotionsBrandValue']
  ]) {
    const button = questions.match(new RegExp('<button[^>]*data-question-target="' + target + '"[\\s\\S]*?</button>'))?.[0] || '';
    assert.match(button, new RegExp('class="promotion-question-text">' + question.replace('?', '\\?')));
    assert.match(button, new RegExp('id="' + value + '" class="promotion-question-value"></span>'));
    assert.ok(button.indexOf(question) < button.indexOf('id="' + value + '"'), target + ': scelta a destra');
  }
  assert.match(js, /select\.value && option \? option\.textContent : ''/);
  assert.doesNotMatch(js, /Unisex/);
  assert.match(js, /\['Uomo', 'Donna', 'Bambini'\]/);
});

test('Niente flag 40%: il catalogo è già minimo 40%, restano 50/60/Oltre e 50 prodotti per pagina', () => {
  assert.doesNotMatch(questions, /promotionsDiscount40|> 40%</);
  assert.match(js, /const PROMOTIONS_PAGE_SIZE = 50;/);
});

test('Cerca offerte resta, pulsante Filtri tolto, sconto di base minimo 40%', () => {
  assert.match(promotions, /id="promotionsSearch"[^>]*placeholder="Cerca offerte…"/);
  assert.doesNotMatch(promotions, /id="promotionsFilterOpen"|>Filtri<\/button>/);
  assert.match(questions, /Quanto sconto vuoi\? <span class=\"promotion-discount-note\">\(di base già minimo 40%\)<\/span>/);
});

test('Testata Offerte compatta: niente verifica venditore, solo catalogo aggiornato', () => {
  assert.doesNotMatch(promotions, /Verifica prezzo e disponibilità sul sito del venditore/);
  assert.doesNotMatch(js, /Prezzi rilevati nei listini dei rivenditori/);
  assert.match(promotions, /class="promotions-header"[\s\S]*id="promotionsUpdated"/);
  assert.match(css, /#view-promotions\.space-y-4>:not\(\[hidden\]\)~:not\(\[hidden\]\)\{margin-top:8px\}/);
  assert.match(css, /#promotionsStatus\{font-size:13px/);
});

test('Selettori Offerte a tendina: due pulsanti per rigo, sconto a tutta larghezza', () => {
  assert.match(css, /\.promotion-questions\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.promotion-question\{display:block;min-width:0/);
  assert.match(css, /grid-template-areas:'question arrow' 'value arrow'/);
  assert.match(css, /\.promotion-questions \.promotion-discount-bands\{grid-column:1\/-1/);
});

test('Sconto: 50/60/Oltre stesso rigo sotto la domanda, esclusivi e a soglia', () => {
  assert.match(css, /\.promotion-questions \.promotion-discount-bands\{grid-column:1\/-1;display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /\.promotion-discount-question\{grid-column:1\/-1;/);
  assert.match(js, /const discountThreshold = band => band === 'oltre' \? 70 : Number\(band\);/);
  assert.match(js, /return percent >= Math\.min\(\.\.\.bands\.map\(discountThreshold\)\);/);
  assert.doesNotMatch(js, /percent < Number\(band\) \+ 10/);
  assert.match(js, /if \(input\.checked\) discountInputs\.forEach\(other => \{ if \(other !== input\) other\.checked = false; \}\);/);
});
