'use strict';
// Rifiltra il catalogo già pubblicato applicando i filtri fissi di Davide
// (sconto verificato esatto >=25%, immagine/link https, calzature), senza
// bisogno delle chiavi Awin. Idempotente: su un catalogo già filtrato non
// rimuove nulla e conserva i conteggi della prima filtrazione.
const { readFileSync, writeFileSync } = require('node:fs');
const { catalogIndex } = require('./indicizza-catalogo-awin.cjs');

const root = process.argv[2] || '.';
const num = value => Number(String(value).replace(',', '.'));
const products = JSON.parse(readFileSync(root + '/catalogo-awin.json', 'utf8'));
const report = JSON.parse(readFileSync(root + '/catalogo-awin-report.json', 'utf8'));
const kept = products.filter(product => {
  const price = num(product.price);
  const original = num(product.originalPrice);
  const discount = (original - price) / original * 100;
  return product.footwear === true && /^https:\/\//.test(product.image || '') &&
    /^https:\/\//.test(product.url || '') && Number.isFinite(price) && price > 0 &&
    Number.isFinite(original) && discount >= 25 - 1e-9 && discount <= 99;
});
const content = JSON.stringify(kept) + '\n';
writeFileSync(root + '/catalogo-awin.json', content);
writeFileSync(root + '/catalogo-awin-indice.json', JSON.stringify(catalogIndex(kept, content)) + '\n');
const byMerchant = {};
for (const product of kept) byMerchant[product.merchant] = (byMerchant[product.merchant] || 0) + 1;
const filteredFrom = Math.max(report.filteredFromPublishedOffers || 0, products.length);
Object.assign(report, {
  minimumDiscountPercent: 25,
  filteredAt: report.minimumDiscountPercent === 25 && report.filteredAt ? report.filteredAt : new Date().toISOString(),
  filteredFromPublishedOffers: filteredFrom,
  removedBelowMinimumDiscount: filteredFrom - kept.length,
  comparedOffers: kept.length,
  publishedOffers: kept.length,
});
report.feeds = report.feeds.map(feed => ({ ...feed, published: byMerchant[feed.merchant] || 0 }));
writeFileSync(root + '/catalogo-awin-report.json', JSON.stringify(report) + '\n');
console.log('Catalogo filtrato: ' + products.length + ' -> ' + kept.length +
  ' prodotti (' + Buffer.byteLength(content) + ' byte)');
