const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const src = read('assets/wardrobe-app.js');

function classifier(shoes) {
  const helpers = src.slice(src.indexOf('    function normalizeSku'), src.indexOf('    function shoeMatchesSmartSearch'));
  const classify = src.slice(src.indexOf('    function classifyAgainstArchive'), src.indexOf('    function getAddDuplicates'));
  const sandbox = { shoes };
  vm.createContext(sandbox);
  vm.runInContext(helpers + classify + ';this.classify = classifyAgainstArchive;', sandbox);
  return sandbox.classify;
}
const archive = [
  { id: '1', brand: 'Nike', model: 'Air Force 1 Shadow', colors: ['Bianco'] },
  { id: 'demo-1', demo: true, brand: 'Adidas', model: 'Demo Run', colors: ['Blu'] },
];

test('verde: scarpa non presente', () => {
  const classify = classifier(archive);
  assert.equal(classify({ brand: 'Asics', model: 'Gel-Kayano 31', colors: 'Nero' }).level, 'new');
  // la demo onboarding non conta
  assert.equal(classify({ brand: 'Adidas', model: 'Demo Run', colors: 'Blu' }).level, 'new');
});
test('rosso: identica marca+modello+colore normalizzati', () => {
  const classify = classifier(archive);
  const v = classify({ brand: 'NIKE', model: 'nike air force 1 shadow', colors: 'white' });
  assert.equal(v.level, 'identical');
  assert.equal(v.identical[0].shoe.id, '1');
});
test('arancione: stesso modello colore diverso o variante', () => {
  const classify = classifier(archive);
  assert.equal(classify({ brand: 'Nike', model: 'Air Force 1 Shadow', colors: 'Nero' }).level, 'similar');
  assert.equal(classify({ brand: 'Nike', model: 'Air Force 1', colors: 'Bianco' }).level, 'similar');
});
test('pulsanti verde/arancione/rosso con testi richiesti, arancione salva', () => {
  assert.match(src, /🟢 La scarpa non è presente — Memorizzala/);
  assert.match(src, /🟠 Simile a una già presente — Memorizzala comunque/);
  assert.match(src, /🔴 Scarpa già presente nella tua scarpiera/);
  assert.match(src, /bg-emerald-500/);
  assert.match(src, /bg-orange-500/);
  assert.match(src, /bg-red-600/);
  // arancione/verde in Confronta salvano direttamente; rosso apre quella esistente
  assert.match(src, /onclick="saveCheckedShoe\(\)"/);
  assert.match(src, /data-duplicate-shoe=/);
  // in Aggiungi il semaforo è in alto nel modulo e verde/arancione sono submit
  assert.match(read('index.html'), /id="addDuplicateNotice"/);
  assert.match(src, /main\.type = 'submit'/);
});
