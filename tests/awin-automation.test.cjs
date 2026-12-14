const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { parseFeedList, selectFeeds, safeFileName, assertAwinUrl } =
  require('../tools/awin/scarica-feed-awin.cjs');
const { summarizeTransactions } = require('../tools/awin/riepilogo-transazioni-awin.cjs');
const { compare } = require('../tools/awin/confronta-catalogo.cjs');

const FEED_LIST = [
  'Advertiser ID,Advertiser Name,Primary Region,Membership Status,Datafeed Format,Feed ID,Feed Name,Language,Vertical,Last Imported,Last Checked,No of products,URL',
  '111,"Negozio IT, scarpe",IT,Joined,Awin,9001,Feed IT,Italian,Fashion,2026-12-10,2026-12-10,1200,https://productdata.awin.com/datafeed/download/apikey/SEGRETO/fid/9001/format/csv',
  '222,Global Store,GB,Joined,Awin,9002,Feed EN,English,Fashion,2026-12-10,2026-12-10,99999,https://productdata.awin.com/datafeed/download/apikey/SEGRETO/fid/9002/format/csv',
  '333,Non Iscritto IT,IT,Not Joined,Google,F77,Feed IT,Italian,Fashion,2026-12-10,2026-12-10,500,https://ui.awin.com/productdata-darwin-download/publisher/3150312/SEGRETO/1/feed/F77.csv.gz',
  '111,Negozio IT,IT,Joined,Google,F78,Feed Enhanced,Italiano,Fashion,2026-12-10,2026-12-10,300,https://ui.awin.com/productdata-darwin-download/publisher/3150312/SEGRETO/1/feed/F78.csv.gz',
].join('\n');

test('feed list parsing and joined/Italian selection', () => {
  const feeds = parseFeedList(FEED_LIST);
  assert.equal(feeds.length, 4);
  assert.equal(feeds[0].advertiserName, 'Negozio IT, scarpe');
  const { selected, skipped } = selectFeeds(feeds, new Set(['111', '222']));
  assert.deepEqual(selected.map(f => f.feedId), ['9001', 'F78']);
  assert.deepEqual(skipped.map(f => f.reason).sort(), ['lingua-non-italiana', 'non-joined']);
  assert.ok(skipped.every(f => f.url === undefined), 'skipped manifest entries must not carry key-bearing URLs');
});

test('feed file names keep merchant and mark Enhanced feeds', () => {
  assert.deepEqual(safeFileName({ advertiserName: 'Negozio IT', feedId: 'F78' }),
    { name: 'Negozio IT__feed-F78.csv.gz', enhanced: true });
  assert.equal(safeFileName({ advertiserName: 'A/B', feedId: '1' }).name, 'A B__feed-1.csv.gz');
});

test('only https Awin hosts are downloadable', () => {
  assert.equal(assertAwinUrl('https://productdata.awin.com/x').hostname, 'productdata.awin.com');
  assert.throws(() => assertAwinUrl('https://example.test/x'), /fuori dai domini Awin/);
  assert.throws(() => assertAwinUrl('http://ui.awin.com/x'), /fuori dai domini Awin/);
});

test('transaction summary aggregates orders and commissions by status', () => {
  const summary = summarizeTransactions([
    { id: 1, type: 'sale', commissionStatus: 'approved', commissionAmount: { currency: 'EUR', amount: 10 } },
    { id: 2, type: 'mobile sale', commissionStatus: 'pending', commissionAmount: { currency: 'EUR', amount: 2.5 } },
    { id: 3, type: 'lead', commissionStatus: 'declined', commissionAmount: { currency: 'EUR', amount: 1 } },
    { id: 4, type: 'sale', commissionStatus: 'deleted', commissionAmount: { currency: 'EUR', amount: 99 } },
  ]);
  assert.equal(summary.transactions, 4);
  assert.equal(summary.orders, 2);
  assert.deepEqual(summary.commissions.EUR, { approved: 10, pending: 2.5, declined: 1, other: 99 });
});

test('catalog comparison reports totals and per-retailer feed/published', () => {
  const text = compare(
    { publishedOffers: 100, sourceRows: 1000, feeds: [{ merchant: 'A', published: 100 }, { merchant: 'B', published: 5 }] },
    { publishedOffers: 90, sourceRows: 900, usableOffers: 200,
      feeds: [{ merchant: 'A', rows: 900, published: 90, rejected: { belowMinimumDiscount: 50 } }] },
    { joinedAdvertisers: 3, feedsInList: 10, downloaded: [{ enhanced: true, advertiserName: 'A', feedId: 'F1' }],
      skippedByReason: { 'non-joined': 7 } },
  );
  assert.match(text, /Prodotti pubblicati: \*\*90\*\* \(prima 100, -10\)/);
  assert.match(text, /\| A \| 900 \| 90 \| 810 \| 100 \|/);
  assert.match(text, /belowMinimumDiscount: 50/);
  assert.match(text, /⚠️ B \| non scaricato/);
});

test('workflow is dry-run by default and publishes only from main', () => {
  const workflow = fs.readFileSync('.github/workflows/aggiorna-catalogo.yml', 'utf8');
  assert.match(workflow, /default: prova/);
  assert.match(workflow, /awin-prova/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /secrets\.AWIN_API_TOKEN/);
  assert.match(workflow, /secrets\.AWIN_DATAFEED_API_KEY/);
  assert.doesNotMatch(workflow, /echo.*AWIN_(API_TOKEN|DATAFEED)/);
});

test('supabase commissions function uses Bearer header, never token in URL', () => {
  const fn = fs.readFileSync('supabase/functions/awin-commissions/index.js', 'utf8');
  assert.doesNotMatch(fn, /accessToken/);
  assert.match(fn, /Authorization: 'Bearer ' \+ token/);
  assert.match(fn, /AWIN_NOT_CONFIGURED/);
});

test('commissions function splits site (clickRef6) from direct social clickref', () => {
  const fn = fs.readFileSync('supabase/functions/awin-commissions/index.js', 'utf8');
  assert.match(fn, /clickRef6 === 'archivioscarpe'/);
  assert.match(fn, /tiktok\|ig-reel-prova\|ig-reel\|ig-storia\|threads\|facebook\|whatsapp/);
  assert.match(fn, /direct: summarize\(direct\)/);
  assert.match(fn, /directChannels: summarizeDirectChannels\(direct\)/);
  assert.match(fn, /report\.directFootwear = summarizeFootwear\(direct\.filter\(isSale\), advertisers\)/);
  // Direct clicks by clickref are not exposed by the Publisher API.
  assert.match(fn, /directClicks: null/);
});
