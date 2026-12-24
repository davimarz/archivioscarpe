'use strict';
/*
 * Conteggi catalogo scaladeiturchi.it — tutte le categorie, solo rivenditori
 * Awin joined (la selezione joined/italiano avviene in scarica-feed-awin.cjs).
 * Streaming: legge i feed .csv.gz riga per riga, applica gli stessi filtri
 * Archivio Scarpe senza il filtro calzature (disponibile, lingua/paese IT se
 * dichiarati, EUR, immagine https, nome/prezzo/link tracciato, sconto da
 * prezzo precedente esplicito con le stesse policy rrp/savings_percent),
 * deduplica tenendo l'offerta col totale piu' basso e produce solo conteggi:
 * per rivenditore, per categoria e soglie sconto Oltre 5%-90% step 5,
 * calcolate globali, per categoria e per rivenditore (sconto percentuale
 * differente per categoria nello Space scaladeiturchi-it), con verifica
 * che le somme per categoria eguaglino le soglie globali e che le somme
 * dei rivenditori eguaglino le soglie della loro categoria.
 * Uso: node scaladeiturchi-conteggi.cjs <cartella-listini> <manifest.json> <report.json> [publisher]
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const [dir, manifestPath, reportPath, publisherArg] = process.argv.slice(2);
const publisher = publisherArg || '3150312';
const MIN_DISCOUNT = 40;
const THRESHOLDS = [];
for (let t = 0; t <= 90; t += 5) THRESHOLDS.push(t);

const CATEGORY_BY_MERCHANT = {
  '4 elementos it': 'Moda e calzature', 'allpowers it': 'Elettronica, energia e fai-da-te',
  'afrodite profumeria it': 'Bellezza e profumeria', 'avilia home': 'Casa e arredo',
  'bazta it': 'Generalisti e marketplace', 'bontempo profumi it': 'Bellezza e profumeria',
  'camden rimini it': 'Moda e calzature', 'celebre store': 'Bellezza e profumeria',
  'cisalfa sport it': 'Sport e outdoor', 'clubfarma it': 'Salute, farmacia e ottica',
  'ditano profumeria it': 'Bellezza e profumeria', 'doctorquality': 'Salute, farmacia e ottica',
  'drestige it': 'Moda e calzature', 'esseeffe it': 'Bellezza e profumeria',
  'eusphera': 'Bellezza e profumeria', 'foot-store it': 'Sport e outdoor',
  'foreo it': 'Bellezza e profumeria', 'formadore it': 'Salute, farmacia e ottica',
  'guenda': 'Moda e calzature', 'heimwerkertools it': 'Elettronica, energia e fai-da-te',
  'imou it': 'Elettronica, energia e fai-da-te', 'kasanova it': 'Casa e arredo',
  "l'erboristeria monreale (it)": 'Bellezza e profumeria', 'manida it': 'Moda e calzature',
  'marco cerullo': 'Moda e calzature', 'maxi sport it': 'Sport e outdoor',
  'moda mare positano it': 'Moda e calzature', 'mood it': 'Moda e calzature',
  'natugea it': 'Altro da classificare', 'nicchia luxury it': 'Moda e calzature',
  'onestreet': 'Moda e calzature', 'perletti - ombrelli per passione it': 'Casa e arredo',
  'plusshop it': 'Generalisti e marketplace', 'sensation profumerie it': 'Bellezza e profumeria',
  'sportland it': 'Sport e outdoor', 'stylevana it': 'Bellezza e profumeria',
  'thun it': 'Casa e arredo', 'trotec - it': 'Elettronica, energia e fai-da-te',
  'velo store - it': 'Sport e outdoor', 'vevor it': 'Elettronica, energia e fai-da-te',
  'vista expert it': 'Salute, farmacia e ottica', 'voghion global': 'Generalisti e marketplace',
  'wau': 'Generalisti e marketplace', 'yesshop': 'Generalisti e marketplace',
};

const clean = v => (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
const pick = (...vs) => vs.map(clean).find(Boolean) || '';
const normalize = v => clean(v).toLowerCase().replace(/\s+/g, ' ');

function cents(value, currency) {
  const raw = clean(value);
  const unit = clean(currency);
  if (unit && !/^(EUR|€)$/i.test(unit)) return null;
  if (!unit && !/EUR|€/i.test(raw)) return null;
  let text = raw.replace(/^(?:EUR\s*|€\s*)/i, '').replace(/\s*(?:EUR|€)$/i, '').replace(/[\s ]/g, '');
  const hasDot = text.includes('.'), hasComma = text.includes(',');
  if (hasDot && hasComma) {
    const decimal = text.lastIndexOf('.') > text.lastIndexOf(',') ? '.' : ',';
    text = text.split(decimal === '.' ? ',' : '.').join('').replace(decimal, '.');
  } else if (hasComma) {
    text = /^\d{1,3}(,\d{3})+$/.test(text) ? text.split(',').join('') : text.replace(',', '.');
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.split('.').join('');
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const result = Math.round(Number(text) * 100);
  return Number.isSafeInteger(result) ? result : null;
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function trackingLink(record, merchant) {
  for (const value of [record.aw_deep_link, record.awin_deep_link, record.awin_link, record.affiliate_link, record.link]) {
    const url = httpsUrl(value);
    if (url && /^(?:www\.)?awin1\.com$/i.test(url.hostname) &&
        (url.searchParams.get('a') === publisher || url.searchParams.get('awinaffid') === publisher)) return url.href;
  }
  const known = { OneStreet: '128805', 'Voghion Global': '44635' };
  const merchantId = pick(record.merchant_id, record.advertiser_id, known[merchant]);
  const destination = httpsUrl(pick(record.merchant_deep_link, record.link));
  if (!/^\d+$/.test(merchantId) || !destination || /^(?:www\.)?awin1\.com$/i.test(destination.hostname)) return '';
  const link = new URL('https://www.awin1.com/cread.php');
  link.search = new URLSearchParams({ awinmid: merchantId, awinaffid: publisher, ued: destination.href });
  return link.href;
}

/* Separator detection: peek first line raw. */
async function detectSeparator(file) {
  const input = fs.createReadStream(file);
  const stream = /\.gz$/i.test(file) ? input.pipe(zlib.createGunzip()) : input;
  stream.setEncoding('utf8');
  let buf = '';
  for await (const chunk of stream) {
    buf += chunk;
    const nl = buf.indexOf('\n');
    if (nl >= 0 || buf.length > 65536) { buf = buf.slice(0, nl >= 0 ? nl : buf.length); break; }
  }
  stream.destroy(); input.destroy();
  const header = buf.replace(/^﻿/, '').replace(/^sep=([,;|\t])\r?$/, '$1');
  if (/^sep=[,;|\t]/.test(buf.replace(/^﻿/, ''))) return buf.replace(/^﻿/, '')[4];
  let best = ',', bestCount = -1;
  for (const sep of [',', ';', '|', '\t']) {
    const count = header.split(sep).length;
    const fields = header.split(sep).map(f => f.trim().toLowerCase().replace(/^"|"$/g, ''));
    const ok = fields.some(f => f === 'product_name' || f === 'title') &&
      fields.some(f => ['search_price', 'store_price', 'price', 'display_price', 'sale_price'].includes(f));
    if (ok && count > bestCount) { best = sep; bestCount = count; }
  }
  return best;
}

function evaluate(record, merchant) {
  const name = pick(record.product_name, record.title);
  const availability = normalize(pick(record.availability, record.in_stock, record.stock_status));
  if (/^(?:0|no|false|out[ _-]?of[ _-]?stock|sold[ _-]?out|unavailable|esaurito|non disponibile|pre[ _-]?order)$/.test(availability)) return { reject: 'unavailable' };
  const language = normalize(pick(record.language, record.language_code, record.product_language, record.locale, record.feed_language));
  if (language && !/^(?:it|ita|italiano|italian|it[-_ ]it)$/.test(language)) return { reject: 'nonItalian' };
  const country = normalize(pick(record.country, record.country_code, record.feed_country, record.region));
  if (country && !/^(?:it|ita|italia|italy)$/.test(country)) return { reject: 'nonItalian' };
  const currency = pick(record.currency, record.currency_code) ||
    (!('currency' in record) && !('currency_code' in record) ? 'EUR' :
      (/^(?:EUR\s*|€\s*)\d|\d\s*(?:EUR|€)$/i.test(clean(record.product_price_old)) ? 'EUR' : ''));
  const current = [record.sale_price, record.search_price, record.store_price, record.price, record.display_price]
    .map(v => cents(v, currency)).find(v => v > 0);
  const image = httpsUrl(pick(record.merchant_image_url, record.aw_image_url, record.image_link));
  const url = trackingLink(record, merchant);
  if (!name || !current || !image || !url) return { reject: 'incomplete' };
  const explicitOriginal = [record.product_price_old, record.old_price, record.was_price,
    record.original_price, record.originalprice, record.previous_price, record.price_before_discount,
    ...(cents(record.sale_price, currency) === current ? [record.price] : [])]
    .map(v => cents(v, currency)).find(v => v > current);
  const referenceValues = [record.rrp_price, record.rrp, record.recommended_retail_price];
  const referencePrice = referenceValues.map(v => cents(v, currency)).find(v => v > current);
  let original = explicitOriginal ||
    (['direct-volley - it', 'foot-store it', 'drestige it'].includes(normalize(merchant)) ? referencePrice : undefined);
  if (!original) {
    const rawPercent = clean(record.savings_percent);
    const percent = /^\d{1,2}(?:[.,]\d{1,2})?\s*%?$/.test(rawPercent)
      ? Number(rawPercent.replace('%', '').replace(',', '.')) : NaN;
    if (percent >= 5 && percent <= 99) {
      if (referencePrice && Math.abs((referencePrice - current) * 100 / referencePrice - percent) < 1) {
        original = referencePrice;
      } else if (!referenceValues.some(clean) && ['4 elementos it', 'maxi sport it'].includes(normalize(merchant))) {
        const estimated = Math.round(current * 100 / (100 - percent));
        if (Number.isSafeInteger(estimated) && estimated > current) original = estimated;
      }
    }
  }
  const discount = original > current ? (original - current) / original * 100 : null;
  const percentOf = v => { const raw=clean(v); return /^\d{1,3}(?:[.,]\d{1,2})?\s*%?$/.test(raw) ? Number(raw.replace('%','').replace(',','.')) : NaN; };
  const candidateOldFields=['list_price','retail_price','regular_price','normal_price','full_price','compare_at_price','crossed_price','strikethrough_price','base_price','price_was','wasprice','msrp','recommended_price','product_price','rrp_price','rrp','recommended_retail_price'];
  const candidatePercentFields=['discount_percent','discount_percentage','percentage_discount','sale_percent','promotion_percent','savings_percentage','savings_percent'];
  const fieldDiag={};
  for (const f of [...candidateOldFields,'product_price_old','old_price','was_price','original_price','previous_price','price_before_discount','sale_price','search_price','store_price','price','display_price','currency','currency_code','availability','in_stock','language','country']) {
    if (f in record) fieldDiag[f]={present:1,nonEmpty:clean(record[f])?1:0,parsedCents:cents(record[f],currency||'EUR'),sample:clean(record[f]).slice(0,40)};
  }
  const diag={
    current, explicitOriginal:explicitOriginal||null, referencePrice:referencePrice||null,
    savingsPercent:percentOf(record.savings_percent),
    rrpDiscount:referencePrice>current?(referencePrice-current)/referencePrice*100:null,
    candidateOld:Object.fromEntries(candidateOldFields.filter(f=>clean(record[f])).map(f=>[f,cents(record[f],currency||'EUR')])),
    candidatePercent:Object.fromEntries(candidatePercentFields.filter(f=>clean(record[f])).map(f=>[f,percentOf(record[f])])),
    fields:fieldDiag,
  };
  const rawGtin = pick(record.product_gtin, record.productgtin, record.ean, record.upc, record.gtin);
  const gtin = /^(?:\d{8}|\d{12,14})$/.test(rawGtin) && !/^0+$/.test(rawGtin) ? rawGtin.padStart(14, '0') : '';
  const variant = [record.brand_name || record.brand, record.mpn || record.model_number,
    record.colour || record.color, record['fashion:size'] || record.size].map(normalize);
  const brand = variant[0], model = variant[1];
  const key = brand && model ? JSON.stringify(['model', brand, model, variant[2], variant[3]])
    : brand && gtin ? JSON.stringify(['gtin', brand, gtin, variant[2], variant[3]])
    : JSON.stringify(['seller', normalize(merchant), url]);
  const shipping = cents(record.delivery_cost, currency) || 0;
  return { key, merchant, discount, total: current + shipping, current, diag };
}

async function main() {
  if (!dir || !manifestPath || !reportPath) throw new Error('Uso: node scaladeiturchi-conteggi.cjs <listini> <manifest> <report> [publisher]');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const downloaded = manifest.downloaded || [];
  const failed = manifest.failed || [];
  const best = new Map(); // dedupe key -> {merchant, discount, total, current}
  const best0 = new Map(); // oltre0: usable after other filters, even no discount
  const merchants = new Map();
  const stat = name => {
    if (!merchants.has(name)) merchants.set(name, {
      merchant: name, category: CATEGORY_BY_MERCHANT[normalize(name)] || 'Altro da classificare',
      feed: true, rows: 0, invalid: 0, usable: 0, rejected: {}, headers: [], separator: null, diagnostics: { fieldStats:{}, discountReasons:{}, counterfactual:{rrpAlone5:0,savingsAlone5:0,candidateOld5:0,candidatePercent5:0}, samples:[] },
    });
    return merchants.get(name);
  };
  for (const feed of downloaded) {
    const s = stat(feed.advertiserName);
    const file = path.join(dir, feed.file);
    const separator = await detectSeparator(file);
    // monkey-patch separator via closure variable used in csvRecords: re-implement inline
    let headers = null;
    for await (const record of csvRecordsWithSeparator(file, separator)) {
      if (record.__headers) { headers = record.__headers; s.headers=headers; s.separator=separator; continue; }
      s.rows++;
      if (record.__invalid) { s.invalid++; s.rejected.invalidRecord = (s.rejected.invalidRecord || 0) + 1; continue; }
      const item = evaluate(record, feed.advertiserName);
      if (item.reject) { s.rejected[item.reject] = (s.rejected[item.reject] || 0) + 1; continue; }
      s.usable++;
      const d=item.diag||{}; const dg=s.diagnostics;
      for (const [f,v] of Object.entries(d.fields||{})) { const fs=dg.fieldStats[f] ||= {present:0,nonEmpty:0,parsed:0,greaterThanCurrent:0,samples:[]}; fs.present+=v.present; fs.nonEmpty+=v.nonEmpty; if(v.parsedCents)fs.parsed++; if(v.parsedCents>d.current)fs.greaterThanCurrent++; if(v.sample&&fs.samples.length<3&&!fs.samples.includes(v.sample))fs.samples.push(v.sample); }
      let reason='recognized';
      if (!d.explicitOriginal && d.referencePrice && !(item.discount>=5)) reason='rrpOnlyOrMismatch';
      else if (!d.explicitOriginal && !d.referencePrice && d.savingsPercent>=5) reason='savingsOnlyIgnored';
      else if (!d.explicitOriginal && !d.referencePrice && !(d.savingsPercent>=5)) reason='noRecognizedDiscountField';
      else if (item.discount!==null && item.discount<5) reason='recognizedBelow5';
      dg.discountReasons[reason]=(dg.discountReasons[reason]||0)+1;
      if (d.rrpDiscount>=5) dg.counterfactual.rrpAlone5++;
      if (d.savingsPercent>=5 && d.savingsPercent<=99) dg.counterfactual.savingsAlone5++;
      if (Object.values(d.candidateOld||{}).some(v=>v>d.current && (v-d.current)/v*100>=5)) dg.counterfactual.candidateOld5++;
      if (Object.values(d.candidatePercent||{}).some(v=>v>=5&&v<=99)) dg.counterfactual.candidatePercent5++;
      if (dg.samples.length<3 && !(item.discount>=5)) dg.samples.push({current:d.current,explicitOriginal:d.explicitOriginal,referencePrice:d.referencePrice,savingsPercent:d.savingsPercent,candidateOld:d.candidateOld,candidatePercent:d.candidatePercent});
      const prev0 = best0.get(item.key);
      if (!prev0 || item.total < prev0.total || (item.total === prev0.total && item.current < prev0.current)) {
        best0.set(item.key, { merchant: item.merchant, discount: item.discount, total: item.total, current: item.current });
      }
      if (item.discount === null || item.discount < 5 || item.discount > 99) {
        s.rejected.belowMinimumDiscount = (s.rejected.belowMinimumDiscount || 0) + 1;
        continue;
      }
      const prev = best.get(item.key);
      if (!prev || item.total < prev.total || (item.total === prev.total && item.current < prev.current)) {
        best.set(item.key, { merchant: item.merchant, discount: item.discount, total: item.total, current: item.current });
      }
    }
    console.log(feed.advertiserName + ' | righe ' + s.rows + ' | utilizzabili ' + s.usable);
  }
  for (const feed of failed) {
    const s = stat(feed.advertiserName);
    s.feed = false; s.feedError = feed.error || 'download fallito';
  }
  const deduped = [...best.values()];
  /* Soglie Oltre 5-90 step 5: globali, per categoria e per rivenditore.
     Ogni offerta deduplicata conta nel rivenditore vincente (totale piu'
     basso) e nella categoria di quel rivenditore. */
  const emptyThresholds = () => Object.fromEntries(THRESHOLDS.map(t => ['oltre' + t, 0]));
  const thresholds = emptyThresholds();
  const thresholdsByMerchant = new Map();
  const thresholdsByCategory = new Map();
  for (const d of deduped) {
    const category = merchants.get(d.merchant)?.category ||
      CATEGORY_BY_MERCHANT[normalize(d.merchant)] || 'Altro da classificare';
    if (!thresholdsByMerchant.has(d.merchant)) thresholdsByMerchant.set(d.merchant, emptyThresholds());
    if (!thresholdsByCategory.has(category)) thresholdsByCategory.set(category, emptyThresholds());
    for (const t of THRESHOLDS) {
      if (d.discount >= t - 1e-9) {
        thresholds['oltre' + t]++;
        thresholdsByMerchant.get(d.merchant)['oltre' + t]++;
        thresholdsByCategory.get(category)['oltre' + t]++;
      }
    }
  }
  for (const d of best0.values()) {
    const category = merchants.get(d.merchant)?.category || CATEGORY_BY_MERCHANT[normalize(d.merchant)] || 'Altro da classificare';
    if (!thresholdsByMerchant.has(d.merchant)) thresholdsByMerchant.set(d.merchant, emptyThresholds());
    if (!thresholdsByCategory.has(category)) thresholdsByCategory.set(category, emptyThresholds());
    thresholds.oltre0++;
    thresholdsByMerchant.get(d.merchant).oltre0++;
    thresholdsByCategory.get(category).oltre0++;
  }
  const merchantList = [...merchants.values()].map(s => {
    const merchantThresholds = thresholdsByMerchant.get(s.merchant) || emptyThresholds();
    return {
      ...s,
      productsAfterFilters: merchantThresholds['oltre' + MIN_DISCOUNT],
      thresholds: merchantThresholds,
    };
  }).sort((a, b) => a.category.localeCompare(b.category, 'it') || a.merchant.localeCompare(b.merchant, 'it'));
  const categories = {};
  for (const s of merchantList) {
    const c = categories[s.category] ||= {
      category: s.category, merchants: 0, feeds: 0, rows: 0, productsAfterFilters: 0,
      thresholds: thresholdsByCategory.get(s.category) || emptyThresholds(),
    };
    c.merchants++; if (s.feed) c.feeds++; c.rows += s.rows; c.productsAfterFilters += s.productsAfterFilters;
  }
  /* Verifica somme: categorie = globale, rivenditori di una categoria =
     soglie di quella categoria, per ogni soglia Oltre 5-90. */
  const categoryList = Object.values(categories);
  const verification = { categoriesSumEqualsGlobal: true, merchantsSumEqualsCategory: true, mismatches: [] };
  for (const t of THRESHOLDS) {
    const key = 'oltre' + t;
    const categoriesSum = categoryList.reduce((sum, c) => sum + c.thresholds[key], 0);
    if (categoriesSum !== thresholds[key]) {
      verification.categoriesSumEqualsGlobal = false;
      verification.mismatches.push({ threshold: key, global: thresholds[key], categoriesSum });
    }
    for (const c of categoryList) {
      const merchantsSum = merchantList.filter(s => s.category === c.category)
        .reduce((sum, s) => sum + s.thresholds[key], 0);
      if (merchantsSum !== c.thresholds[key]) {
        verification.merchantsSumEqualsCategory = false;
        verification.mismatches.push({ threshold: key, category: c.category, categoryValue: c.thresholds[key], merchantsSum });
      }
    }
  }
  if (verification.mismatches.length) {
    throw new Error('Verifica soglie fallita: ' + JSON.stringify(verification.mismatches));
  }
  const report = {
    updatedAt: new Date().toISOString(),
    minimumDiscountPercent: MIN_DISCOUNT,
    joinedAdvertisers: manifest.joinedAdvertisers ?? null,
    feedsInList: manifest.feedsInList ?? null,
    feedsDownloaded: downloaded.length,
    feedsFailed: failed.length,
    skippedByReason: manifest.skippedByReason || {},
    sourceRows: merchantList.reduce((sum, s) => sum + s.rows, 0),
    usableOffers: merchantList.reduce((sum, s) => sum + s.usable, 0),
    dedupedOffersDiscount5Plus: deduped.length,
    dedupedOffersDiscount0Plus: best0.size,
    discount0Definition: '0%+ = prodotti dopo altri filtri (joined IT, disponibile, lingua/paese IT se dichiarati, EUR, immagine https, nome/prezzo/link tracciato, deduplica) anche senza sconto o prezzo barrato',
    totalProductsAfterFilters: thresholds['oltre' + MIN_DISCOUNT],
    thresholds,
    verification,
    categories: categoryList.sort((a, b) => b.productsAfterFilters - a.productsAfterFilters),
    merchants: merchantList,
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log('TOTALE dopo filtri (>=40%, deduplicati): ' + report.totalProductsAfterFilters +
    ' | righe ' + report.sourceRows + ' | feed ' + downloaded.length + '/' + (downloaded.length + failed.length));
  console.log('Soglie: ' + JSON.stringify(thresholds));
}

async function* csvRecordsWithSeparator(file, separator) {
  const input = fs.createReadStream(file);
  const stream = /\.gz$/i.test(file) ? input.pipe(zlib.createGunzip()) : input;
  stream.setEncoding('utf8');
  let headers = null;
  let field = '', row = [], quoted = false, fieldStart = true, pendingQuote = false, firstChunk = true;
  const rows = [];
  const flushRow = () => { row.push(field); field = ''; fieldStart = true; if (row.some(Boolean)) rows.push(row); row = []; };
  for await (const chunkRaw of stream) {
    let text = chunkRaw;
    if (firstChunk) { text = text.replace(/^﻿/, '').replace(/^sep=[,;|\t]\r?\n/i, ''); firstChunk = false; }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (pendingQuote) {
        pendingQuote = false;
        if (c === '"') { field += '"'; continue; }
        quoted = false;
      }
      if (quoted) {
        if (c === '"') pendingQuote = true;
        else field += c;
        continue;
      }
      if (c === '"' && fieldStart) { quoted = true; fieldStart = false; continue; }
      if (c === separator) { row.push(field); field = ''; fieldStart = true; continue; }
      if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        flushRow();
        continue;
      }
      field += c; fieldStart = false;
    }
    while (rows.length) {
      const r = rows.shift();
      if (headers === null) {
        headers = r.map(h => h.trim().toLowerCase());
        if (headers.length < 2) throw new Error(file + ': intestazione CSV non riconosciuta');
        yield { __headers: headers };
      } else if (r.length !== headers.length) yield { __invalid: true };
      else yield Object.fromEntries(headers.map((h, idx) => [h, r[idx]]));
    }
  }
  if (field !== '' || row.length) flushRow();
  while (rows.length) {
    const r = rows.shift();
    if (headers === null) continue;
    if (r.length !== headers.length) yield { __invalid: true };
    else yield Object.fromEntries(headers.map((h, idx) => [h, r[idx]]));
  }
}

main().catch(error => { console.error('Conteggi interrotti: ' + error.message); process.exitCode = 1; });
