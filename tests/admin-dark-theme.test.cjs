// Amministrazione coerente con il tema Dark premium dell'app.
// Run: node --test tests/admin-dark-theme.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');

const admin = fs.readFileSync('admin/index.html', 'utf8');
const css = fs.readFileSync('assets/guardaroba.css', 'utf8');

test('admin uses the shared dark premium palette and current stylesheet', () => {
  assert.match(admin, /<meta name="theme-color" content="#141414">/);
  assert.match(admin, /guardaroba\.css\?v=8/);
  assert.match(css, /--bg:\s*#141414/);
  assert.match(css, /--lime:\s*#c8f31d/);
  assert.match(admin, /--paper:\s*var\(--surface\)/);
  assert.match(admin, /--wash:\s*var\(--surface-2\)/);
  assert.match(admin, /--rule:\s*var\(--line\)/);
  assert.doesNotMatch(admin, /background:\s*#f3f6fa|background:\s*white|border:1px solid #d6dfe9/);
});

test('admin controls, panels and tables stay readable on dark surfaces', () => {
  assert.match(admin, /input, select \{[^}]*background: var\(--surface-2\)[^}]*color: var\(--ink\)/s);
  assert.match(admin, /button \{[^}]*background: var\(--lime\)[^}]*color: var\(--lime-ink\)/s);
  assert.match(admin, /#dashboard \.panel, #dashboardMetrics > div \{[^}]*background: var\(--surface-2\)[^}]*border-radius: 20px/s);
  assert.match(admin, /\.data-table thead th[^}]*color: var\(--muted\)/s);
  assert.match(admin, /:focus-visible \{[^}]*outline: 3px solid var\(--lime\)/s);
  assert.match(admin, /\['visits','Visite','#c8f31d'\],\['clicks','Clic Awin','#7dd3fc'\]/);
});

test('admin priorities are ordered visits, social traffic, catalog', () => {
  const visits = admin.indexOf('1 · Visite e click Awin');
  const awin = admin.indexOf('Ordini e commissioni Awin');
  const social = admin.indexOf('2 · Traffico per social');
  const catalog = admin.indexOf('3 · Situazione catalogo');
  assert.ok(visits > -1 && visits < awin && awin < social && social < catalog);
  const tabs = [...admin.matchAll(/data-social="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(tabs, ['TikTok', 'Instagram', 'WhatsApp', 'Threads', 'Telegram', 'Facebook']);
});

test('admin is honest about unconnected Awin, Telegram and missing channel clicks', () => {
  assert.match(admin, /Ordini e commissioni: da collegare ad Awin/);
  assert.match(admin, /AWIN_NOT_CONFIGURED/);
  assert.match(admin, /link tracciato Telegram ufficiale è da definire/);
  assert.match(admin, /non raccolto per canale/);
  assert.match(admin, /clicksBySource/);
  const migration = fs.readFileSync('supabase/migrations/20261210160000_admin_clicks_by_social.sql', 'utf8');
  assert.match(migration, /'clicksBySource'/);
  assert.match(migration, /campaign = 'telegram'/);
});

test('catalog shows every retailer with feed, published and discarded counts', () => {
  assert.match(admin, /Articoli nel feed/);
  assert.match(admin, /Pubblicati dopo i filtri/);
  assert.match(admin, /nel feed: non registrato/);
  assert.doesNotMatch(admin, /publishedFeeds=feeds\.filter/);
  const importer = fs.readFileSync('tools/awin/importa-listini-awin.cjs', 'utf8');
  for (const reason of ['notFootwear', 'unavailable', 'nonItalian', 'incomplete', 'belowMinimumDiscount', 'duplicateOrHigherPrice']) {
    assert.match(importer, new RegExp(reason));
  }
  assert.match(importer, /discountedByMerchant/);
});
