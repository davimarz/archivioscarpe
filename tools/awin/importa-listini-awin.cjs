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
  totalProductsAfterFilters: report.totalProductsAfterFilters,
  thresholds: report.thresholds,
  categories: report.categories,
};
console.log('::notice title=Scaladeiturchi conteggi::' +
  JSON.stringify(notice).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
for (const m of report.merchants) {
  console.log('SCALA-MERCHANT ' + JSON.stringify({
    merchant: m.merchant, category: m.category, feed: m.feed,
    rows: m.rows, productsAfterFilters: m.productsAfterFilters,
  }));
}
console.log('Conteggi scaladeiturchi completati: totale dopo filtri ' +
  report.totalProductsAfterFilters);
