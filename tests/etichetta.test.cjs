const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('scelta scarpa/etichetta in Aggiungi e Confronta', () => {
  const html = read('index.html');
  for (const mode of ['add', 'check']) {
    assert.match(html, new RegExp(`id="${mode}KindScarpa"`));
    assert.match(html, new RegExp(`id="${mode}KindEtichetta"`));
    assert.match(html, new RegExp(`setPhotoKind\\('${mode}','etichetta'\\)`));
  }
  assert.match(html, /Fotografa la scarpa/);
  assert.match(html, /Fotografa l'etichetta/);
  assert.match(html, /id="addLabelNext"/);
  assert.match(html, /captureShoeAfterLabel\(\)/);
});

test('client: modalita etichetta, taglia EU e messaggio se illeggibile', () => {
  const g = read('assets/gemini-app.js');
  const w = read('assets/wardrobe-app.js');
  assert.match(g, /AI_PROMPT_ETICHETTA/);
  assert.match(g, /etichetta interna della scarpa oppure quella esterna della scatola/);
  assert.match(g, /modalita:kind/);
  assert.match(g, /tagliaEu/);
  assert.match(g, /getElementById\('addShoeSize'\)\.value = data\.tagliaEu/);
  assert.match(g, /etichetta non leggibile: riprova da vicino con più luce/);
  assert.match(w, /photoKindByMode/);
  assert.match(w, /pendingShoePhotoAfterLabel/);
  // la modalita scarpa resta il default
  assert.match(w, /photoKindByMode = \{ add: 'scarpa', check: 'scarpa' \}/);
});

test('funzione server: prompt etichetta dedicato, chiavi solo da secret', () => {
  const f = read('supabase/functions/riconosci-scarpa/index.js');
  assert.match(f, /PROMPT_ETICHETTA/);
  assert.match(f, /input\?\.modalita === 'etichetta'/);
  assert.match(f, /tagliaEu/);
  assert.match(f, /Deno\.env\.get\('GEMINI_API_KEY'\)/);
  assert.doesNotMatch(f, /AIza[A-Za-z0-9_-]{20,}/);
});
