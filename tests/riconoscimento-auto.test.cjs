const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const m = require('../assets/migliorie.js');

test('automatico senza chiave è il primo metodo e il default', () => {
  assert.equal(Object.keys(m.aiProviders)[0], 'auto');
  assert.equal(m.aiProviders.auto.needsKey, false);
  assert.match(read('assets/wardrobe-app.js'), /return ArchivioMigliorie\.aiProviders\[p\]\?p:'auto'/);
  assert.match(read('index.html'), /value="auto" checked/);
  assert.match(read('index.html'), /Automatico, senza chiave \(consigliato\)/);
});
test('client chiama la funzione server e ripiega sul telefono', () => {
  const g = read('assets/gemini-app.js');
  assert.match(g, /functions\/v1\/riconosci-scarpa/);
  assert.match(g, /provider==='auto'/);
  assert.match(g, /passo al metodo sul telefono/);
  assert.doesNotMatch(g + read('index.html'), /AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}/);
});
test('funzione server: chiave solo da secret, limiti anti-abuso, foto non salvata', () => {
  const f = read('supabase/functions/riconosci-scarpa/index.js');
  assert.match(f, /Deno\.env\.get\('GEMINI_API_KEY'\)/);
  assert.match(f, /NOT_CONFIGURED/);
  assert.match(f, /hits\.length >= 8/);
  assert.match(f, /RICONOSCIMENTO_MAX_GIORNO/);
  assert.doesNotMatch(f, /AIza[A-Za-z0-9_-]{20,}/);
});
test('finestra AI e Impostazioni scorrono, niente testo coperto', () => {
  const css = read('assets/migliorie.css');
  assert.match(css, /#apiKeyModal\{[^}]*overflow-y:auto/);
  assert.match(css, /#apiKeyModal>div\{[^}]*max-height:calc\(100dvh/);
  assert.match(css, /#apiKeyModal>div\{[^}]*overflow-y:auto/);
  assert.match(css, /#view-settings\{[^}]*padding-bottom/);
});

test('admin sezione 2: pulsanti social e unico blocco compatto', () => {
  const admin = read('admin/index.html');
  assert.match(admin, /2 · Traffico per social/);
  assert.equal([...admin.matchAll(/data-social="/g)].length, 6);
  assert.match(admin, /class="social-compact"/);
  assert.match(admin, /social-summary/);
  for (const label of ['Visite', 'Clic Awin', 'Quota visite', 'Andamento visite']) assert.match(admin, new RegExp(label));
  assert.doesNotMatch(admin, /id="tiktokPanel"[^>]*class="topic-block"|class="topic-block" id="tiktokPanel"/);
});
