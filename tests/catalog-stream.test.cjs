const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openAwinCatalog } = require('../assets/catalogo.js');

function server(text, etags = ['"1"']) {
  const bytes = Buffer.from(text);
  let calls = 0;
  return async (_url, { headers }) => {
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range);
    const start = Number(a);
    const end = Math.min(Number(b), bytes.length - 1);
    return new Response(bytes.subarray(start, end + 1), { status: 206, headers: {
      'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
      ETag: etags[Math.min(calls++, etags.length - 1)]
    }});
  };
}

test('reads across byte ranges and only fetches the next block on demand', async () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ id: i, name: 'Città \"}{\" 👟', data: { i } }));
  const fetch = server(JSON.stringify(items));
  let calls = 0;
  const reader = openAwinCatalog('/catalog', (...args) => { calls++; return fetch(...args); }, 31);
  const actual = await reader.next();
  assert.equal(calls, 1);
  assert.equal(reader.ended, false);
  while (!reader.ended) actual.push(...await reader.next());
  assert.deepEqual(actual, items);
});

test('does not combine blocks from two revisions', async () => {
  const reader = openAwinCatalog('/catalog', server('[{"name":"Modello"}]', ['"1"', '"2"']), 8);
  await reader.next();
  await assert.rejects(() => reader.next(), /Catalogo cambiato/);
});

test('accepts the full response when a host ignores the first range', async () => {
  const reader = openAwinCatalog('/catalog', async () => new Response('[{"name":"Modello"}]'));
  assert.deepEqual(await reader.next(), [{ name: 'Modello' }]);
  assert.equal(reader.ended, true);
});

test('mixed pages draw two per band and keep their position independently of the filters', () => {
  const { nextPromotionPage } = require('../assets/catalogo.js');
  const bands = { low: ['L1','L2','L3','L4','L5','L6'], mid: ['M1','M2','M3','M4'], high: ['H1','H2','H3','H4'] };
  const start = { low: 0, mid: 0, high: 0 };
  const first = nextPromotionPage(bands, start, 'all', false);
  assert.deepEqual(first.items, ['L1','L2','M1','M2','H1','H2']);
  assert.deepEqual(nextPromotionPage(bands, start, 'low', true).items, bands.low);
  const second = nextPromotionPage(bands, first.positions, 'all', true);
  assert.deepEqual(second.items, ['L3','L4','M3','M4','H3','H4']);
  const third = nextPromotionPage(bands, second.positions, 'all', true);
  assert.deepEqual(third.items, ['L5','L6']);
  assert.equal(third.hasMore, false);
  assert.equal(nextPromotionPage({ ...bands, high: [] }, start, 'all', false), null);
});

test('direct promotion links select the expected band and campaign labels are bounded', () => {
  const { promotionBandFromHash, promotionRoutes, instagramCampaign } = require('../assets/catalogo.js');
  for (const [band, hash] of Object.entries(promotionRoutes)) assert.equal(promotionBandFromHash(hash), band);
  assert.equal(promotionBandFromHash('#promozioni/sconosciuta'), undefined);
  assert.equal(instagramCampaign(' Scarpe_Sotto-50 '), 'scarpe_sotto-50');
  assert.equal(instagramCampaign('nome@example.com'), '');
  assert.equal(instagramCampaign('x'.repeat(49)), '');
});

test('indexed loading reaches every price band without reading the offers in between', async () => {
  const { openIndexedAwinCatalog } = require('../assets/catalogo.js');
  const { catalogIndex } = require('../tools/awin/indicizza-catalogo-awin.cjs');
  const sample = ['49,50', '50,00', '150,00', '150,01'].map(price =>
    ({ price, name: 'Città', filler: 'x'.repeat(2000) }));
  const content = JSON.stringify(sample) + '\n';
  const index = catalogIndex(sample, content);
  const fetchRange = server(content);
  const requests = [];
  const reader = openIndexedAwinCatalog('/catalog', '/index', (url, options) => {
    if (url === '/index') return Promise.resolve(Response.json(index));
    requests.push(options.headers.Range);
    return fetchRange(url, options);
  });
  assert.deepEqual(await reader.next(['high']), [sample[3]]);
  assert.ok(reader.ended(['high']));
  assert.ok(!reader.ended(['low']));
  const remaining = await reader.next(['low', 'mid']);
  assert.deepEqual(remaining.sort((a,b) => a.price.localeCompare(b.price)), [...sample.slice(0,3)].sort((a,b) => a.price.localeCompare(b.price)));
  assert.equal(requests[0], 'bytes=0-1023');
  assert.equal(requests.length, 4);
  assert.ok(reader.ended());
});


test('the first page alternates products from distant blocks in the same band', async () => {
  const { openIndexedAwinCatalog } = require('../assets/catalogo.js');
  const { catalogIndex } = require('../tools/awin/indicizza-catalogo-awin.cjs');
  const sample = Array.from({ length: 12 }, (_, i) => ({
    name: 'Modello ' + i, price: (i < 6 ? '14,99' : '44,99'), description: 'x'.repeat(2900)
  }));
  const content = JSON.stringify(sample) + '\n';
  const fetchRange = server(content);
  const reader = openIndexedAwinCatalog('/catalog', '/index', (url, options) =>
    url === '/index' ? Promise.resolve(Response.json(catalogIndex(sample, content))) : fetchRange(url, options));
  const result = await reader.next(['low']);
  assert.equal(new Set(result.slice(0, 6).map(offer => offer.price)).size, 2);
});


test('indexed catalog can load the complete catalogue in one request', async () => {
  const { openIndexedAwinCatalog } = require('../assets/catalogo.js');
  const { catalogIndex } = require('../tools/awin/indicizza-catalogo-awin.cjs');
  const sample = ['49,50', '50,00', '150,00', '150,01'].map(price =>
    ({ price, name: 'Città', filler: 'x'.repeat(2000) }));
  const content = JSON.stringify(sample) + '\n';
  const index = catalogIndex(sample, content);
  const fetchRange = server(content);
  let fullRequests = 0;
  const reader = openIndexedAwinCatalog('/catalog', '/index', (url, options) => {
    if (url === '/index') return Promise.resolve(Response.json(index));
    if (!options?.headers?.Range) { fullRequests++; return Promise.resolve(new Response(content)); }
    return fetchRange(url, options);
  });
  await reader.next(['low']);
  assert.deepEqual(await reader.complete(), sample);
  assert.equal(fullRequests, 1);
  assert.ok(reader.ended());
});

test('complete catalogue retries once in silence when the catalogue changed after setup', async () => {
  const { openIndexedAwinCatalog } = require('../assets/catalogo.js');
  const { catalogIndex } = require('../tools/awin/indicizza-catalogo-awin.cjs');
  const makeRevision = (name, filler) => {
    const sample = [{ price: '49,50', name, filler: 'x'.repeat(filler) }];
    const content = JSON.stringify(sample) + '\n';
    return { sample, content, index: catalogIndex(sample, content) };
  };
  const first = makeRevision('Prima revisione', 2000);
  const second = makeRevision('Seconda revisione', 2600);
  let revision = first;
  let fullRequests = 0;
  const reader = openIndexedAwinCatalog('/catalog', '/index', (url, options) => {
    if (url === '/index') return Promise.resolve(Response.json(revision.index));
    if (options?.headers?.Range) return server(revision.content)(url, options);
    fullRequests++;
    // Il catalogo cambia tra setup (indice+prefisso) e scaricamento completo.
    if (fullRequests === 1) { revision = second; return Promise.resolve(new Response(second.content)); }
    return Promise.resolve(new Response(revision.content));
  });
  assert.deepEqual(await reader.complete(), second.sample);
  assert.equal(fullRequests, 2);
});

test('complete catalogue gives up after one silent retry, without looping', async () => {
  const { openIndexedAwinCatalog } = require('../assets/catalogo.js');
  const { catalogIndex } = require('../tools/awin/indicizza-catalogo-awin.cjs');
  const sample = [{ price: '49,50', name: 'Revisione indice', filler: 'x'.repeat(2000) }];
  const content = JSON.stringify(sample) + '\n';
  const other = JSON.stringify([{ price: '49,50', name: 'Altra revisione', filler: 'y'.repeat(2600) }]) + '\n';
  let fullRequests = 0;
  const reader = openIndexedAwinCatalog('/catalog', '/index', (url, options) => {
    if (url === '/index') return Promise.resolve(Response.json(catalogIndex(sample, content)));
    if (options?.headers?.Range) return server(content)(url, options);
    fullRequests++;
    return Promise.resolve(new Response(other));
  });
  await assert.rejects(() => reader.complete(), /Catalogo cambiato/);
  assert.equal(fullRequests, 2);
});
