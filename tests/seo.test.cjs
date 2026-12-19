const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('home SEO: title, canonical, Open Graph e dati strutturati', () => {
  const html = read('index.html');
  assert.match(html, /<title>Scarpe scontate dal 40% e app gratuita — Archivio Scarpe<\/title>/);
  assert.match(html, /rel="canonical" href="https:\/\/davimarz\.github\.io\/archivioscarpe\/"/);
  assert.match(html, /property="og:image" content="https:\/\/davimarz\.github\.io\/archivioscarpe\/assets\/archivio-scarpe-social\.jpg"/);
  assert.match(html, /href="\.\/offerte\/">Offerte scarpe per marca e modello</);
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'JSON-LD presente');
  const data = JSON.parse(match[1]);
  const types = data['@graph'].map(x => x['@type']);
  assert.deepEqual(types, ['WebSite', 'Organization', 'WebApplication']);
});

test('sitemap e manifest SEO coprono tutte le pagine generate', () => {
  const sitemap = read('sitemap.xml');
  const manifest = JSON.parse(read('offerte/.seo-manifest.json'));
  assert.ok(manifest.directories.length >= 70);
  for (const dir of manifest.directories) {
    assert.ok(fs.existsSync(path.join(root, 'offerte', dir, 'index.html')), dir);
    assert.ok(sitemap.includes(`https://davimarz.github.io/archivioscarpe/offerte/${dir}/`), dir);
  }
  assert.match(sitemap, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.doesNotMatch(sitemap, /under-armour|victoria|sun68/);
});

test('pagine offerte: niente soglie vecchie, alt e JSON-LD validi', () => {
  const manifest = JSON.parse(read('offerte/.seo-manifest.json'));
  for (const dir of manifest.directories) {
    const html = read(path.join('offerte', dir, 'index.html'));
    assert.doesNotMatch(html, /−25%|almeno il 25%/, dir);
    assert.match(html, /sconto verificato di almeno il 40%/, dir);
    assert.match(html, /property="og:url"/, dir);
    assert.match(html, /<img[^>]+alt="[^"]+"/, dir);
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(match, dir);
    const data = JSON.parse(match[1]);
    assert.ok(data['@graph'].some(x => x['@type'] === 'ItemList'), dir);
    assert.ok(data['@graph'].some(x => x['@type'] === 'BreadcrumbList'), dir);
  }
});

test('robots, admin e pagina-ponte non indicizzabili', () => {
  const robots = read('robots.txt');
  assert.match(robots, /Disallow: \/archivioscarpe\/admin\//);
  assert.match(robots, /Sitemap: https:\/\/davimarz\.github\.io\/archivioscarpe\/sitemap\.xml/);
  assert.match(read('admin/index.html'), /name="robots" content="noindex,nofollow"/);
  assert.match(read('vai.html'), /name="robots" content="noindex, nofollow"/);
});

test('manifest PWA completo per installazione', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.id, './');
  assert.equal(manifest.lang, 'it-IT');
  assert.ok(manifest.icons.some(i => i.sizes === '192x192'));
  assert.ok(manifest.icons.some(i => i.sizes === '512x512' && i.purpose.includes('maskable')));
});
