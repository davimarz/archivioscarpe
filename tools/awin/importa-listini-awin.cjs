'use strict';
/*
 * BRANCH scaladeiturchi-all-categories — NON produzione Archivio Scarpe.
 * Sostituisce temporaneamente l'importatore nel giro di prova PR
 * (etichetta awin-prova) per contare il catalogo scaladeiturchi.it tutte
 * categorie: scarica tutti i feed joined (listini-esclusi.json vuoto su
 * questo branch), applica i filtri Archivio senza filtro calzature tramite
 * scaladeiturchi-conteggi.cjs e scrive il report completo in
 * catalogo-awin-report.json (artefatto del giro di prova) piu' un riepilogo
 * ::notice. Il catalogo Archivio esistente resta intatto per i controlli
 * qualita' del workflow; modalita' prova, niente viene pubblicato.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const [repo, directory, publisher] = process.argv.slice(2);
if (!repo || !directory || !/^\d+$/.test(publisher || '')) {
  throw new Error('Uso: node importa-listini-awin.cjs <repo> <LISTINI> <publisher-id>');
}
const manifest = path.join(directory, '..', 'awin-manifest.json');
const scalaReport = path.join(repo, 'scaladeiturchi-catalogo-report.json');
execFileSync(process.execPath, [
  '--max-old-space-size=6144',
  path.join(__dirname, 'scaladeiturchi-conteggi.cjs'),
  directory, manifest, scalaReport, publisher,
], { stdio: 'inherit' });

const report = JSON.parse(fs.readFileSync(scalaReport, 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(repo, 'catalogo-awin.json'), 'utf8'));
const summary = {
  updatedAt: report.updatedAt,
  minimumDiscountPercent: report.minimumDiscountPercent,
  publishedOffers: Array.isArray(catalog) ? catalog.length : 0,
  sourceRows: report.sourceRows,
  usableOffers: report.usableOffers,
  feeds: report.merchants.map(m => ({
    merchant: m.merchant, rows: m.rows, usable: m.usable,
    discounted: m.productsAfterFilters, published: m.productsAfterFilters,
    rejected: m.rejected,
  })),
  scaladeiturchi: report,
};
fs.writeFileSync(path.join(repo, 'catalogo-awin-report.json'), JSON.stringify(summary) + '\n');
const notice = {
  updatedAt: report.updatedAt,
  joinedAdvertisers: report.joinedAdvertisers,
  feedsDownloaded: report.feedsDownloaded,
  feedsFailed: report.feedsFailed,
  sourceRows: report.sourceRows,
  usableOffers: report.usableOffers,
  dedupedOffersDiscount5Plus: report.dedupedOffersDiscount5Plus,
  totalProductsAfterFilters: report.totalProductsAfterFilters,
  thresholds: report.thresholds,
  verification: report.verification,
  categories: report.categories,
};
console.log('::notice title=Scaladeiturchi conteggi::' +
  JSON.stringify(notice).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
for (const m of report.merchants) {
  console.log('SCALA-MERCHANT ' + JSON.stringify({
    merchant: m.merchant, category: m.category, feed: m.feed,
    rows: m.rows, productsAfterFilters: m.productsAfterFilters,
    thresholds: m.thresholds,
  }));
}
/* Annotazioni a blocchi (max 8 merchant per notice) e job summary: il
   dettaglio per merchant resta leggibile dal run anche senza scaricare
   l'artefatto. Il report completo viene anche committato sul branch PR
   dal job report-branch. */
const merchantRows = report.merchants.map(m => ({
  merchant: m.merchant, category: m.category, feed: m.feed,
  rows: m.rows, productsAfterFilters: m.productsAfterFilters,
  thresholds: m.thresholds,
}));
console.log('::notice title=Scaladeiturchi oltre0 merchant::' + JSON.stringify(report.merchants.map(m=>[m.merchant,m.thresholds.oltre0])).replace(/%/g,'%25'));
for (const m of report.merchants.filter(x => x.category.startsWith('Elettronica'))) {
  console.log('::notice title=Scaladeiturchi diagnostica ' + m.merchant + '::' +
    JSON.stringify({merchant:m.merchant,rows:m.rows,usable:m.usable,invalid:m.invalid,rejected:m.rejected,headers:m.headers,separator:m.separator,diagnostics:m.diagnostics})
      .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
}
for (let i = 0; i < merchantRows.length; i += 8) {
  console.log('::notice title=Scaladeiturchi merchant ' + (i / 8 + 1) + '::' +
    JSON.stringify(merchantRows.slice(i, i + 8))
      .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
}
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    '## Scaladeiturchi conteggi tutte categorie',
    '',
    'Righe sorgente: ' + report.sourceRows +
      ' · Prodotti dopo filtri (>=40%): ' + report.totalProductsAfterFilters,
    '',
    '| Merchant | Categoria | Feed | Righe | Prodotti dopo filtri |',
    '|---|---|---|---:|---:|',
    ...merchantRows.map(m => '| ' + m.merchant + ' | ' + m.category + ' | ' +
      (m.feed ? 'si' : 'no') + ' | ' + m.rows + ' | ' + m.productsAfterFilters + ' |'),
    '',
    '### Categorie',
    '',
    '| Categoria | Merchant | Feed | Righe | Prodotti dopo filtri |',
    '|---|---:|---:|---:|---:|',
    ...report.categories.map(c => '| ' + c.category + ' | ' + c.merchants +
      ' | ' + c.feeds + ' | ' + c.rows + ' | ' + c.productsAfterFilters + ' |'),
    '',
    '### Soglie sconto globali (Oltre 5-90 step 5)',
    '',
    '```json',
    JSON.stringify(report.thresholds),
    '```',
    '',
    '### Soglie sconto per categoria',
    '',
    '```json',
    JSON.stringify(report.categories.map(c => ({ category: c.category, thresholds: c.thresholds }))),
    '```',
    '',
    '### Soglie sconto per rivenditore',
    '',
    '```json',
    JSON.stringify(merchantRows.map(m => ({ merchant: m.merchant, category: m.category, thresholds: m.thresholds }))),
    '```',
    '',
    '### Verifica somme soglie',
    '',
    '```json',
    JSON.stringify(report.verification),
    '```',
    '',
  ];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
}
console.log('Conteggi scaladeiturchi completati: totale dopo filtri ' +
  report.totalProductsAfterFilters);
