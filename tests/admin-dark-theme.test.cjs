// Amministrazione coerente con l'app crema-verde, periodo da elenco (Davide 2026-12-14).
// Run: node --test tests/admin-dark-theme.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');

const admin = fs.readFileSync('admin/index.html', 'utf8');
const css = fs.readFileSync('assets/guardaroba.css', 'utf8');

test('admin uses the cream-green app palette and current stylesheet', () => {
  assert.match(admin, /<meta name="theme-color" content="#fcfbf4">/);
  assert.match(admin, /guardaroba\.css\?v=19/);
  assert.match(admin, /--bg:\s*#f6f3ea/);
  assert.match(admin, /--lime:\s*#3a9d73/);
  assert.match(admin, /color-scheme: light/);
  assert.doesNotMatch(admin, /color-scheme: dark/);
  assert.match(admin, /--paper:\s*var\(--surface\)/);
  assert.match(admin, /--wash:\s*var\(--surface-2\)/);
  assert.match(admin, /--rule:\s*var\(--line\)/);
  assert.doesNotMatch(admin, /background:\s*#f3f6fa|background:\s*white|border:1px solid #d6dfe9/);
});

test('admin controls, panels and tables stay readable on cream surfaces', () => {
  assert.match(admin, /input, select \{[^}]*background: var\(--surface-2\)[^}]*color: var\(--ink\)/s);
  assert.match(admin, /button \{[^}]*background: var\(--lime\)[^}]*color: var\(--lime-ink\)/s);
  assert.match(admin, /#dashboard \.panel, #dashboardMetrics > div \{[^}]*background: var\(--surface-2\)[^}]*border-radius: 20px/s);
  assert.match(admin, /\.data-table thead th[^}]*color: var\(--muted\)/s);
  assert.match(admin, /:focus-visible \{[^}]*outline: 3px solid var\(--lime\)/s);
  assert.match(admin, /\['visits','Visite','#3a9d73'\],\['clicks','Clic Awin','#2d7657'\]/);
});

test('period is chosen from a dropdown list Oggi/Ieri/Settimana/Mese/Anno', () => {
  const options = [...admin.matchAll(/<option value="(today|yesterday|week|month|year)"[^>]*>([^<]+)<\/option>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(options, [['today','Oggi'],['yesterday','Ieri'],['week','Settimana'],['month','Mese'],['year','Anno']]);
  assert.match(admin, /<select id="statsPeriod">/);
});

test('admin priorities are ordered visits, social traffic, catalog', () => {
  const visits = admin.indexOf('1 · Visite e click Awin');
  const awin = admin.indexOf('Ordini e commissioni Awin');
  const social = admin.indexOf('2 · Traffico per social');
  const catalog = admin.indexOf('3 · Catalogo');
  assert.ok(visits > -1 && visits < awin && awin < social && social < catalog);
  const tabs = [...admin.matchAll(/data-social="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(tabs, ['TikTok', 'Instagram', 'WhatsApp', 'Threads', 'Facebook']);
});

test('admin keeps real Awin and channel click data without warnings', () => {
  assert.match(admin, /Ordini e commissioni Awin non disponibili/);
  assert.match(admin, /AWIN_NOT_CONFIGURED/);
  assert.doesNotMatch(admin, /link tracciato Telegram ufficiale è da definire/);
  assert.doesNotMatch(admin, /non raccolto per canale/);
  assert.match(admin, /clicksBySource/);
  const migration = fs.readFileSync('supabase/migrations/20261210160000_admin_clicks_by_social.sql', 'utf8');
  assert.match(migration, /'clicksBySource'/);
  assert.match(migration, /campaign = 'telegram'/);
});

test('catalog lists only retailers with published offers, keeping overall totals', () => {
  assert.match(admin, /Articoli nel feed/);
  assert.match(admin, /Pubblicati dopo i filtri/);
  assert.match(admin, /nel feed: non registrato/);
  assert.doesNotMatch(admin, /Sono mostrati solo i rivenditori con almeno 1 articolo pubblicato/);
  assert.doesNotMatch(admin, /Sono inclusi anche i rivenditori con 0 pubblicati/);
  assert.match(admin, /const visibleFeeds=feeds\.filter\(feed=>Number\(feed\.published\)>0\)/);
  assert.match(admin, /const sorted=\[\.\.\.visibleFeeds\]\.sort/);
  assert.match(admin, /Nessun rivenditore pubblicato/);
  // I totali restano calcolati su tutti i feed, non solo su quelli mostrati.
  assert.match(admin, /setInsight\(metrics,'Listini\/feed',formatNumber\.format\(report\.feeds\.length\)\)/);
  assert.match(admin, /report\.feeds\.filter\(feed=>Number\(feed\.published\)>0\)\.length\)\+' su '\+formatNumber\.format\(report\.feeds\.length\)/);
  const report = JSON.parse(fs.readFileSync('catalogo-awin-report.json', 'utf8'));
  const visible = report.feeds.filter(feed => Number(feed.published) > 0);
  const hidden = report.feeds.filter(feed => !(Number(feed.published) > 0));
  assert.ok(visible.length > 0);
  assert.equal(visible.length + hidden.length, report.feeds.length);
  assert.ok(visible.every(feed => feed.published >= 1));
  assert.equal(visible.reduce((sum, feed) => sum + feed.published, 0), report.publishedOffers);
  const importer = fs.readFileSync('tools/awin/importa-listini-awin.cjs', 'utf8');
  for (const reason of ['notFootwear', 'unavailable', 'nonItalian', 'incomplete', 'belowMinimumDiscount', 'duplicateOrHigherPrice']) {
    assert.match(importer, new RegExp(reason));
  }
  assert.match(importer, /discountedByMerchant/);
});

test('social and catalog sections have no explanatory notes, data unchanged', () => {
  for (const note of [/zero fuorviante/, /Telegram è riconosciuto solo/, /tracciamento separato di Threads/, /Scegli un canale:/, /Articoli presenti nel feed, offerte pubblicate/, /Filtri: solo disponibili/, /Visite e click Awin reali attribuiti/, /Periodo selezionato sopra/, /segreto AWIN_API_TOKEN/, /'Scartati'/, /Quota sul sito/]) {
    assert.doesNotMatch(admin, note);
  }
  assert.match(admin, /Aggiornato: '/);
  assert.match(admin, /Sconto min\. '/);
  assert.match(admin, /data-social="TikTok"/);
  assert.match(admin, /data-social="Facebook"/);
});

test('section 1 splits site traffic from direct Awin social links', () => {
  const site = admin.indexOf('>Sito</h3>');
  const direct = admin.indexOf('Diretto Awin · social');
  assert.ok(site > -1 && direct > site);
  for (const label of ['Visite al sito', 'Clic Awin dal sito', 'Ordini dal sito', 'Commissioni sito',
    'Ordini diretti', 'Commissioni dirette', 'Canali diretti']) {
    assert.match(admin, new RegExp(label));
  }
  // Direct clicks are not exposed by clickref: section removed, orders kept.
  assert.doesNotMatch(admin, /statDirectClicks|clic per clickref|senza inventare numeri|funzione Awin da aggiornare|Copertura del tracciamento/);
  assert.match(admin, /now\.directFootwear/);
  assert.match(admin, /Totale: '/);
  assert.match(admin, /\.metric-group\.direct\{border-color:#3a9d73/);
});

test('admin compact: no descriptions, tight social and panels', () => {
  for (const note of [/Accesso riservato/, /Visite, clic ponte e ordini registrati/, /sempre distinti qui sopra/, /Confronto non disponibile/, /sul periodo precedente/, /Massimo del periodo/, /Dettaglio canale e prodotto/]) {
    assert.doesNotMatch(admin, note);
  }
  assert.match(admin, /Admin compatta/);
  assert.match(admin, /#dashboard \.panel\{padding:6px/);
  assert.match(admin, /grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(admin, /\.social-summary dd\{font-size:1\.08rem/);
  assert.match(admin, /2 · Traffico per social/);
});
