const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const verifiedStorePrices = require('./prezzi-barrati-verificati.json');
const { catalogIndex } = require('./indicizza-catalogo-awin.cjs');

const [repo, directory, publisher, ...options] = process.argv.slice(2);
const catalogFile = 'catalogo-awin.json';
const indexFile = 'catalogo-awin-indice.json';
const reportFile = 'catalogo-awin-report.json';
const trackedFiles = [catalogFile, indexFile, reportFile];
const sourceExtension = /\.(?:csv|tsv|jsonl|ndjson)(?:\.gz)?$|\.gz$/i;
const isFootwear = require('../../assets/footwear.js');
const MINIMUM_DISCOUNT_PERCENT = 40;

/* Diagnostica prezzi per i rivenditori aggiunti il 2026-12-16: distingue
   "nessuno sconto >=40% verificabile nel feed" da "campo prezzo precedente
   presente ma non letto". Solo conteggi/distribuzioni nel report, nessuna
   modifica ai filtri. */
const DIAGNOSTIC_MERCHANTS = new Set(['foot-store it', 'drestige it', 'plusshop it', 'camden rimini it']);
const priceDiagnostics = new Map();
const emptyDiscountSource = () => ({ presente: 0, maxSconto: null, almeno40: 0,
  distribuzione: { assente: 0, '0': 0, '0-10': 0, '10-20': 0, '20-30': 0, '30-40': 0, '>=40': 0 } });
function priceDiagnostic(merchant) {
  if (!DIAGNOSTIC_MERCHANTS.has(normalize(merchant))) return null;
  if (!priceDiagnostics.has(merchant)) {
    priceDiagnostics.set(merchant, { calzature: 0, utilizzabili: 0, campiPrezzoPresenti: {},
      fonti: { esplicitoPrecedente: emptyDiscountSource(), oldPrice: emptyDiscountSource(),
        rrp: emptyDiscountSource(), savingsPercent: emptyDiscountSource(),
        saleVsPrice: emptyDiscountSource(), rrpCorroboratoDaSavingsPercent: emptyDiscountSource(),
        basePrice: emptyDiscountSource(), storePrice: emptyDiscountSource() },
      campiPresentiSuCalzature: {}, esempiScontoRrp: [], esempiBasePrice: [],
      migliaiaNonLetteDalParsingStretto: 0, incompleti: {}, esempiIncompleti: [],
      categorieNonCalzature: new Map(), categorieCalzature: new Map() });
  }
  return priceDiagnostics.get(merchant);
}
function diagnosticDiscount(source, discount) {
  const bucket = discount === null ? 'assente' : discount <= 0 ? '0' : discount < 10 ? '0-10'
    : discount < 20 ? '10-20' : discount < 30 ? '20-30' : discount < 40 ? '30-40' : '>=40';
  source.distribuzione[bucket]++;
  if (discount === null) return;
  source.presente++;
  if (source.maxSconto === null || discount > source.maxSconto) source.maxSconto = discount;
  if (discount >= MINIMUM_DISCOUNT_PERCENT) source.almeno40++;
}
function serializeDiagnostic(merchant) {
  const diag = priceDiagnostics.get(merchant);
  if (!diag) return undefined;
  const top = map => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
    .map(([valore, conteggio]) => ({ valore: valore.slice(0, 120), conteggio }));
  return { calzature: diag.calzature, utilizzabili: diag.utilizzabili,
    campiPrezzoPresentiSuUtilizzabili: diag.campiPrezzoPresenti,
    fonti: Object.fromEntries(Object.entries(diag.fonti).map(([key, source]) => [key,
      { ...source, maxSconto: source.maxSconto === null ? null
        : Math.round(source.maxSconto * 10) / 10 }])),
    migliaiaNonLetteDalParsingStretto: diag.migliaiaNonLetteDalParsingStretto,
    incompleti: diag.incompleti, esempiIncompleti: diag.esempiIncompleti,
    campiPresentiSuCalzature: diag.campiPresentiSuCalzature,
    esempiScontoRrp: diag.esempiScontoRrp, esempiBasePrice: diag.esempiBasePrice,
    categorieNonCalzature: top(diag.categorieNonCalzature),
    categorieCalzature: top(diag.categorieCalzature) };
}

function* csvRows(text, separator) {
  let row = [];
  let start = 0;
  let record = 1;
  const isBoundary = c => c === separator || c === '\r' || c === '\n' || c === undefined;
  const skipPadding = position => {
    while (text[position] === ' ' || (separator !== '\t' && text[position] === '\t')) position++;
    return position;
  };
  while (start < text.length) {
    let end = start;
    const quoteStart = skipPadding(start);
    if (text[quoteStart] === '"') {
      let quoteEnd = text.indexOf('"', quoteStart + 1);
      while (quoteEnd !== -1) {
        if (text[quoteEnd + 1] === '"') {
          quoteEnd = text.indexOf('"', quoteEnd + 2);
          continue;
        }
        if (isBoundary(text[skipPadding(quoteEnd + 1)])) break;
        // An unescaped quote followed by text is part of the field.
        quoteEnd = text.indexOf('"', quoteEnd + 1);
      }
      if (quoteEnd === -1) throw new Error('record CSV ' + record + ': virgolette non chiuse');
      row.push(text.slice(quoteStart + 1, quoteEnd).replaceAll('""', '"'));
      end = skipPadding(quoteEnd + 1);
    } else {
      while (!isBoundary(text[end])) end++;
      row.push(text.slice(start, end));
    }
    if (text[end] === separator) {
      start = end + 1;
      if (start === text.length) row.push('');
      continue;
    }
    if (!isBoundary(text[end])) {
      throw new Error('record CSV ' + record + ': carattere inatteso dopo le virgolette');
    }
    if (row.some(Boolean)) yield row;
    record++;
    row = [];
    start = end + (text[end] === '\r' && text[end + 1] === '\n' ? 2 : 1);
  }
  if (row.some(Boolean)) yield row;
}

function detectCsvSeparator(header) {
  for (const separator of [',', ';', '|', '\t']) {
    try {
      const fields = csvRows(header, separator).next().value ?? [];
      const normalized = fields.map(field => field.trim().toLowerCase());
      if (normalized.some(field => field === 'product_name' || field === 'title') &&
          normalized.some(field => ['search_price', 'store_price', 'price', 'display_price', 'sale_price'].includes(field))) {
        return separator;
      }
    } catch {
      // Other delimiters can make a quoted header appear invalid.
    }
  }
  throw new Error('intestazione CSV prodotti non riconosciuta');
}

function* records(filename, reportInvalid) {
  let bytes = fs.readFileSync(filename);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8';
  const text = bytes.toString(encoding).trimStart().replace(/^sep=[,;|\t]\r?\n/i, '');
  if (text.startsWith('{')) {
    for (let start = 0; start < text.length;) {
      const nextLine = text.indexOf('\n', start);
      const end = nextLine < 0 ? text.length : nextLine;
      const line = text.slice(start, end).trim();
      start = end + 1;
      if (!line) continue;
      const record = JSON.parse(line);
      if (!record || record.error) throw new Error('il feed JSONL segnala un errore');
      yield Object.assign({}, ...Object.values(record).filter(value => value && typeof value === 'object' && !Array.isArray(value)), record);
    }
    return;
  }
  const firstLine = text.split(/\r?\n/, 1)[0];
  const separator = detectCsvSeparator(firstLine);
  const rows = csvRows(text, separator);
  const headers = (rows.next().value ?? []).map(field => field.trim().toLowerCase());
  if (headers.length < 2 || !headers.some(field => /^(product_name|title)$/.test(field))) {
    throw new Error('intestazione CSV prodotti non riconosciuta');
  }
  let record = 1;
  for (const row of rows) {
    record++;
    if (row.length !== headers.length) {
      reportInvalid(record, row.length, headers.length);
      continue;
    }
    yield Object.fromEntries(headers.map((field, index) => [field, row[index]]));
  }
}

const clean = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const pick = (...values) => values.map(clean).find(Boolean) || '';
const normalize = value => clean(value).toLowerCase().replace(/\s+/g, ' ');

function cents(value, currency) {
  const raw = typeof value === 'object' && value ? pick(value.amount, value.value) : clean(value);
  const unit = typeof value === 'object' && value ? pick(value.currency, value.currency_code, value.currencyCode, currency) : clean(currency);
  if (unit && !/^(EUR|€)$/i.test(unit)) return null;
  if (!unit && !/EUR|€/i.test(raw)) return null;
  let text = raw.replace(/^(?:EUR\s*|€\s*)/i, '').replace(/\s*(?:EUR|€)$/i, '')
    .replace(/[\s\u00a0]/g, '');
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

function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function trackingLink(record, merchant) {
  for (const value of [record.aw_deep_link, record.awin_deep_link, record.awin_link, record.affiliate_link, record.link]) {
    const url = https(value);
    if (url && /^(?:www\.)?awin1\.com$/i.test(url.hostname) &&
        (url.searchParams.get('a') === publisher || url.searchParams.get('awinaffid') === publisher)) {
      return url.href;
    }
  }
  // The live site already uses this deep-link format for OneStreet.
  const knownAdvertisers = { OneStreet: '128805', 'Voghion Global': '44635' };
  const merchantId = pick(record.merchant_id, record.advertiser_id, knownAdvertisers[merchant]);
  const destination = https(pick(record.merchant_deep_link, record.link));
  if (!/^\d+$/.test(merchantId) || !destination ||
      /^(?:www\.)?awin1\.com$/i.test(destination.hostname)) return '';
  const link = new URL('https://www.awin1.com/cread.php');
  link.search = new URLSearchParams({ awinmid: merchantId, awinaffid: publisher, ued: destination.href });
  return link.href;
}

const catalogColor = /^(?:(?:bianc[oa]|ner[oa]|ross[oa]|verd[ei]|blu|azzurr[oa]|grigi[oa]|giall[oa]|arancione|rosa|viol[ao]|marrone|beige|bordeaux|celeste|argento|oro|navy|cream|black|white|red|green|blue|grey|gray|yellow|orange|pink|purple|brown)(?:\s+(?:chiaro|scuro|light|dark))?)(?:\s*[/+]\s*(?:bianc[oa]|ner[oa]|ross[oa]|verd[ei]|blu|azzurr[oa]|grigi[oa]|giall[oa]|arancione|rosa|viol[ao]|marrone|beige|black|white|red|green|blue|grey|gray))*$|^(?:color mix|multicolor(?:e)?|multicolour)$/i;

function catalogVariant(record, name) {
  const brand = pick(record.brand_name, record.brand);
  const size = pick(record['fashion:size'], record.size);
  const explicitColor = pick(record.colour, record.color);
  const parts = name.split(/\s+[-–—|]\s+/);
  const details = new Set([normalize(explicitColor), normalize(size), normalize('taglia ' + size), normalize('eu ' + size)]);
  const colors = parts.slice(1).filter(part => catalogColor.test(normalize(part)));
  const family = parts.filter((part, index) =>
    index === 0 || (!catalogColor.test(normalize(part)) && !details.has(normalize(part)))
  ).join(' - ');
  const color = explicitColor || colors.join(' / ');
  const modelWords = normalize(parts[0]).replace(normalize(brand), '').match(/[\p{L}\p{N}]+/gu) ?? [];
  const model = pick(record.model_number, record.product_model, record.mpn);
  const group = pick(record.item_group_id, model);
  const familyKey = brand && (group || modelWords.length >= 2) ? JSON.stringify([normalize(brand), normalize(group || family)]) : null;
  return { brand, model, color, size, family: familyKey };
}

function cardRank(card) {
  return createHash('sha256').update([card.url, card.name, card.color, card.size].join('\0'))
    .digest('hex').slice(0, 16);
}

function catalogCard(item) {
  const { family, key, current, shipping, auditSignature, ...card } = item;
  for (const field of ['brand', 'model', 'color', 'size']) if (!card[field]) delete card[field];
  return card;
}

const manidaVerifiedPrices = new Map([
  ['43566387888375', new Map([[32625, 43500]])],
  ['43576469946615', new Map([[20625, 27500]])],
  ['43576516608247', new Map([[18500, 36500]])],
]);

function offer(record, merchant, rejected) {
  const reject = reason => { if (rejected) rejected[reason] = (rejected[reason] ?? 0) + 1; return null; };
  const name = pick(record.product_name, record.title);
  const category = [record.merchant_category, record.merchant_product_category_path, record.category_name, record.product_type, record.google_product_category].map(clean).join(' ');
  const diag = priceDiagnostic(merchant);
  const categoryLabel = pick(record.merchant_category, record.product_type,
    record.google_product_category, record.category_name) || '(vuota)';
  if (!isFootwear(name, category) && !isFootwear(name, record.google_product_category)) {
    if (diag) diag.categorieNonCalzature.set(categoryLabel,
      (diag.categorieNonCalzature.get(categoryLabel) ?? 0) + 1);
    return reject('notFootwear');
  }
  if (diag) {
    diag.calzature++;
    for (const [field, value] of Object.entries(record)) {
      if (clean(value)) diag.campiPresentiSuCalzature[field] =
        (diag.campiPresentiSuCalzature[field] ?? 0) + 1;
    }
    diag.categorieCalzature.set(categoryLabel, (diag.categorieCalzature.get(categoryLabel) ?? 0) + 1);
  }
  const availability = normalize(pick(record.availability, record.in_stock, record.stock_status));
  if (/^(?:0|no|false|out[ _-]?of[ _-]?stock|sold[ _-]?out|unavailable|esaurito|non disponibile|pre[ _-]?order)$/.test(availability)) return reject('unavailable');
  // Filtro italiano esplicito quando il feed dichiara lingua/paese: valori
  // diversi da italiano/IT sono scartati. Se il feed non li dichiara, la
  // garanzia viene dalla selezione dei soli feed IT nell'automazione Awin.
  const language = normalize(pick(record.language, record.language_code, record.product_language,
    record.locale, record.feed_language));
  if (language && !/^(?:it|ita|italiano|italian|it[-_ ]it)$/.test(language)) return reject('nonItalian');
  const country = normalize(pick(record.country, record.country_code, record.feed_country, record.region));
  if (country && !/^(?:it|ita|italia|italy)$/.test(country)) return reject('nonItalian');
  // Feed selezionati solo joined/italiano/regione Italia: se il feed non ha
  // proprio la colonna valuta (es. Plusshop IT), il prezzo e' in EUR.
  // Se la colonna esiste ma e' vuota o non EUR, resta scartato.
  const currency = pick(record.currency, record.currency_code) ||
    (!('currency' in record) && !('currency_code' in record) ? 'EUR' :
      (/^(?:EUR\s*|€\s*)\d|\d\s*(?:EUR|€)$/i.test(clean(record.product_price_old)) ? 'EUR' : ''));
  const feedCurrent = [record.sale_price, record.search_price, record.store_price, record.price, record.display_price]
    .map(value => cents(value, currency)).find(value => value > 0);
  const image = https(pick(record.merchant_image_url, record.aw_image_url, record.image_link));
  const url = trackingLink(record, merchant);
  if (!name || !feedCurrent || !image || !url) {
    if (diag) {
      const missing = [!name && 'nome', !feedCurrent && 'prezzo', !image && 'immagine', !url && 'url']
        .filter(Boolean);
      for (const reason of missing) diag.incompleti[reason] = (diag.incompleti[reason] ?? 0) + 1;
      if (diag.esempiIncompleti.length < 8) diag.esempiIncompleti.push(
        { nome: name.slice(0, 100), categoria: categoryLabel.slice(0, 100), manca: missing.join('+') });
    }
    return reject('incomplete');
  }
  const storeUrl = pick(record.merchant_deep_link, record.merchant_product_url, record.link);
  const verified = verifiedStorePrices[merchant]?.[storeUrl]?.[feedCurrent];
  const current = verified?.current ?? feedCurrent;
  const rawGtin = pick(record.product_gtin, record.productgtin, record.ean, record.upc, record.gtin);
  const gtin = /^(?:\d{8}|\d{12,14})$/.test(rawGtin) && !/^0+$/.test(rawGtin) ? rawGtin.padStart(14, '0') : '';
  const explicitOriginal = [record.product_price_old, record.old_price, record.was_price,
    record.original_price, record.originalprice, record.previous_price,
    record.price_before_discount,
    ...(cents(record.sale_price, currency) === current ? [record.price] : [])
  ].map(value => cents(value, currency)).find(value => value > current);
  const referenceValues = [record.rrp_price, record.rrp, record.recommended_retail_price];
  const referencePrice = referenceValues
    .map(value => cents(value, currency)).find(value => value > current);
  // Direct-Volley, Foot-Store e Drestige usano il riferimento (rrp_price) come
  // prezzo barrato: verificato il 2026-12-16 (Foot-Store scheda Uhlsport Float
  // 80,00 EUR barrato -> 38,87 EUR -51%, rrp feed 80; Drestige prezzi feed pari
  // a rrp scontato del 45-55% su esempi multipli). Per gli altri rivenditori
  // rrp resta solo riferimento, policy previous-and-current invariata.
  // I prezzi raccolti dalla scheda valgono per il link esatto e il prezzo del feed verificato.
  const verifiedStorePrice = verified?.previous ?? verified;
  const verifiedManidaPrice = normalize(merchant) === 'manida it'
    ? manidaVerifiedPrices.get(clean(record.id))?.get(current)
    : undefined;
  let originalPrice = (verified?.previous ?? undefined) || explicitOriginal ||
    (['direct-volley - it', 'foot-store it', 'drestige it'].includes(normalize(merchant))
      ? referencePrice : undefined) || verifiedStorePrice || verifiedManidaPrice;
  let originalPriceEstimated = false;
  if (!originalPrice) {
    const rawPercent = clean(record.savings_percent);
    const percent = /^\d{1,2}(?:[.,]\d{1,2})?\s*%?$/.test(rawPercent)
      ? Number(rawPercent.replace('%', '').replace(',', '.')) : NaN;
    if (percent >= MINIMUM_DISCOUNT_PERCENT && percent <= 99) {
      if (referencePrice && Math.abs((referencePrice - current) * 100 / referencePrice - percent) < 1) {
        originalPrice = referencePrice;
      } else if (!referenceValues.some(clean) &&
          ['4 elementos it', 'maxi sport it'].includes(normalize(merchant))) {
        const estimated = Math.round(current * 100 / (100 - percent));
        if (Number.isSafeInteger(estimated) && estimated > current) {
          originalPrice = estimated;
          originalPriceEstimated = true;
        }
      }
    }
  }
  const euro = value => (value / 100).toFixed(2).replace('.', ',');
  const variant = [record.brand_name || record.brand, record.mpn || record.model_number,
    record.colour || record.color, record['fashion:size'] || record.size].map(normalize);
  const key = gtin ? 'gtin:' + JSON.stringify([gtin, ...variant.slice(2)])
    : variant.every(Boolean) ? 'variant:' + JSON.stringify(variant) : 'offer:' + url;
  if (diag) {
    diag.utilizzabili++;
    for (const field of ['product_price_old', 'old_price', 'was_price', 'original_price',
        'previous_price', 'price_before_discount', 'rrp_price', 'rrp', 'savings_percent',
        'saving', 'saving_amount', 'sale_price', 'search_price', 'store_price', 'price',
        'display_price', 'base_price']) {
      if (clean(record[field])) diag.campiPrezzoPresenti[field] =
        (diag.campiPrezzoPresenti[field] ?? 0) + 1;
    }
    const discountOf = original => original > current ? (original - current) / original * 100 : null;
    const explicitWithoutOld = [record.product_price_old, record.original_price,
      record.originalprice, record.previous_price, record.price_before_discount]
      .map(value => cents(value, currency)).find(value => value > current);
    const oldPriceValue = [record.old_price, record.was_price]
      .map(value => cents(value, currency)).find(value => value > current);
    const rawPercent = clean(record.savings_percent);
    const percent = /^\d{1,3}(?:[.,]\d{1,2})?\s*%?$/.test(rawPercent)
      ? Number(rawPercent.replace('%', '').replace(',', '.')) : null;
    const salePrice = cents(record.sale_price, currency);
    const listPrice = cents(record.price, currency);
    const rrpDiscount = discountOf(referencePrice);
    diagnosticDiscount(diag.fonti.esplicitoPrecedente, discountOf(explicitWithoutOld));
    diagnosticDiscount(diag.fonti.oldPrice, discountOf(oldPriceValue));
    diagnosticDiscount(diag.fonti.rrp, rrpDiscount);
    diagnosticDiscount(diag.fonti.savingsPercent,
      percent !== null && percent <= 100 ? percent : null);
    diagnosticDiscount(diag.fonti.saleVsPrice,
      salePrice === current ? discountOf(listPrice) : null);
    diagnosticDiscount(diag.fonti.basePrice, discountOf(cents(record.base_price, currency)));
    diagnosticDiscount(diag.fonti.storePrice, discountOf(cents(record.store_price, currency)));
    if (rrpDiscount >= MINIMUM_DISCOUNT_PERCENT && diag.esempiScontoRrp.length < 6) {
      diag.esempiScontoRrp.push({ nome: name.slice(0, 90), prezzo: current / 100,
        rrp: referencePrice / 100, sconto: Math.round(rrpDiscount * 10) / 10,
        url: pick(record.merchant_deep_link, record.merchant_product_url, record.link) });
    }
    const basePriceValue = cents(record.base_price, currency);
    if (basePriceValue > current && diag.esempiBasePrice.length < 6) {
      diag.esempiBasePrice.push({ nome: name.slice(0, 90), prezzo: current / 100,
        basePrice: basePriceValue / 100,
        url: pick(record.merchant_deep_link, record.merchant_product_url, record.link) });
    }
    diagnosticDiscount(diag.fonti.rrpCorroboratoDaSavingsPercent,
      rrpDiscount !== null && percent !== null && Math.abs(rrpDiscount - percent) < 1
        ? rrpDiscount : null);
    const strictPrice = /^(?:EUR\s*|€\s*)?\d+(?:[.,]\d{1,2})?\s*(?:EUR|€)?$/i;
    if ([record.product_price_old, record.old_price, record.was_price, record.rrp_price]
        .some(value => cents(value, currency) && !strictPrice.test(clean(value)))) {
      diag.migliaiaNonLetteDalParsingStretto++;
    }
  }
  const shipping = cents(record.delivery_cost, currency);
  return { key, current, shipping, name, footwear: true, price: euro(current),
    image: image.href, url, merchant, ...catalogVariant(record, name),
    ...(gtin && { gtin }), ...(originalPrice && { originalPrice: euro(originalPrice) }),
    ...(originalPriceEstimated && { originalPriceEstimated }),
    ...(referencePrice && referencePrice !== originalPrice && { referencePrice: euro(referencePrice) }) };
}

function cheapestOffers(offers) {
  const bestByProduct = new Map();
  for (const item of offers) {
    const brand = normalize(item.brand);
    const model = normalize(item.model);
    const key = brand && model ? JSON.stringify(['model', brand, model])
      : brand && item.gtin ? JSON.stringify(['gtin', brand, item.gtin])
      : JSON.stringify(['seller', normalize(item.merchant), item.family || item.key]);
    const best = bestByProduct.get(key);
    const total = item.current + (item.shipping ?? 0);
    const bestTotal = best && best.current + (best.shipping ?? 0);
    if (!best || total < bestTotal || (total === bestTotal && item.current < best.current)) {
      bestByProduct.set(key, item);
    }
  }
  return [...bestByProduct.values()];
}

function printGroupingAudit(offers, products) {
  const merchants = new Map();
  const retained = new Map();
  for (const product of products) retained.set(product.merchant, (retained.get(product.merchant) || 0) + 1);
  for (const offer of offers) {
    if (!merchants.has(offer.merchant)) merchants.set(offer.merchant, new Map());
    const keys = merchants.get(offer.merchant);
    if (!keys.has(offer.key)) keys.set(offer.key, { count: 0, signatures: new Set() });
    const group = keys.get(offer.key);
    group.count++;
    group.signatures.add(offer.auditSignature);
  }
  for (const [merchant, keys] of merchants) {
    console.log(merchant + ' | chiavi proprie: ' + keys.size + ' | rimaste nel catalogo: ' + (retained.get(merchant) || 0));
    const types = new Map();
    for (const [key, group] of keys) {
      const type = key.slice(0, key.indexOf(':'));
      if (!types.has(type)) types.set(type, { rows: 0, keys: 0, mixed: 0, max: 0 });
      const stats = types.get(type);
      stats.rows += group.count;
      stats.keys++;
      if (group.signatures.size > 1) stats.mixed++;
      stats.max = Math.max(stats.max, group.signatures.size);
    }
    for (const [type, stats] of types) {
      console.log('  ' + type + ' | righe: ' + stats.rows + ' | chiavi: ' + stats.keys +
        ' | chiavi con nome, colore o taglia diversi: ' + stats.mixed +
        ' | massimo combinazioni per chiave: ' + stats.max);
    }
  }
}

function main() {
  if (!repo || !directory || !/^\d+$/.test(publisher || '') || options.some(option => !['--pubblica', '--analizza'].includes(option)) || options.length > 1) {
    throw new Error('Uso: node importa-listini-awin.cjs <repo> <LISTINI> <publisher-id> [--pubblica|--analizza]');
  }
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  const publish = options.includes('--pubblica');
  const audit = options.includes('--analizza');
  if (publish) {
    const origin = git('remote', 'get-url', 'origin');
    if (!/^(?:https:\/\/github\.com\/|git@github\.com:)davimarz\/archivioscarpe(?:\.git)?$/i.test(origin) || git('branch', '--show-current') !== 'main') {
      throw new Error('Per pubblicare usa il branch main del repository davimarz/archivioscarpe');
    }
    if (git('diff', '--cached', '--name-only')) throw new Error('Git contiene modifiche già preparate');
    git('fetch', 'origin', 'main');
    if (git('rev-parse', 'HEAD') !== git('rev-parse', 'FETCH_HEAD')) {
      throw new Error('main locale e origin/main differiscono. Allineali prima di pubblicare');
    }
  }
  const files = fs.readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isFile());
  const feeds = files.filter(entry => sourceExtension.test(entry.name));
  if (!feeds.length) throw new Error('Nessun listino CSV, CSV gzip o JSONL trovato in LISTINI');
  if (files.some(entry => /\.zip$/i.test(entry.name))) throw new Error('Estrai i listini ZIP in LISTINI prima di avviare l’importazione');
  const allOffers = [];
  const feedStats = [];
  for (const { name } of feeds) {
    const merchant = name.replace(sourceExtension, '').replace(/__feed-[^_]+$/, '');
    let rowCount = 0, offerCount = 0, skipped = 0, missingPrice = 0, unexpectedCurrency = 0;
    const rejected = {};
    const reportInvalid = (record, columns, expected) => {
      skipped++;
      if (skipped <= 5) console.warn(name + ' | record CSV ' + record +
        ' saltato: ' + columns + ' colonne, attese ' + expected);
    };
    try {
      for (const record of records(path.join(directory, name), reportInvalid)) {
        rowCount++;
        const prices = [record.sale_price, record.search_price, record.store_price, record.price, record.display_price];
        const unit = pick(record.currency, record.currency_code);
        if (prices.every(value => value == null || clean(value) === '')) missingPrice++;
        if (unit && !/^(EUR|€)$/i.test(unit)) unexpectedCurrency++;
        const item = offer(record, merchant, rejected);
        if (!item) continue;
        if (audit) item.auditSignature = JSON.stringify([
          item.name, pick(record.colour, record.color), pick(record['fashion:size'], record.size)
        ].map(normalize));
        allOffers.push(item);
        offerCount++;
      }
    } catch (error) {
      throw new Error(name + ': ' + error.message);
    }
    if (!offerCount) console.warn(merchant + ': nessuna calzatura utilizzabile in questo feed (statistiche registrate, catalogo protetto dai controlli sui negozi pubblicati)');
    console.log(merchant + ' | ' + offerCount + ' offerte utilizzabili su ' + (rowCount + skipped) + ' righe' +
      (skipped ? ' | ' + skipped + ' record CSV saltati' : ''));
    console.log(merchant + ' | prezzi mancanti: ' + missingPrice + ' | valuta inattesa: ' + unexpectedCurrency);
    if (skipped) rejected.invalidRecord = skipped;
    feedStats.push({ merchant, rows: rowCount + skipped, usable: offerCount, skipped, missingPrice, unexpectedCurrency, rejected });
  }
  const discountedOffers = allOffers.filter(item => {
    const original = cents(item.originalPrice, 'EUR');
    const discount = original > item.current ? (original - item.current) / original * 100 : NaN;
    const keep = discount >= MINIMUM_DISCOUNT_PERCENT - 1e-9 && discount <= 99;
    if (!keep) {
      const feed = feedStats.find(entry => entry.merchant === item.merchant);
      if (feed) feed.rejected.belowMinimumDiscount = (feed.rejected.belowMinimumDiscount ?? 0) + 1;
    }
    return keep;
  });
  const discountedByMerchant = new Map();
  for (const item of discountedOffers) {
    discountedByMerchant.set(item.merchant, (discountedByMerchant.get(item.merchant) ?? 0) + 1);
  }
  for (const merchant of priceDiagnostics.keys()) {
    console.log('::notice title=Diagnostica prezzi ' + merchant + '::' +
      JSON.stringify(serializeDiagnostic(merchant)).replace(/%/g, '%25'));
  }
  const cheapest = cheapestOffers(discountedOffers);
  const band = card => {
    const price = Number(card.price.replace(',', '.'));
    return price < 50 ? 0 : price <= 150 ? 1 : 2;
  };
  const products = cheapest.map(catalogCard)
    .map(card => ({ card, band: band(card), rank: cardRank(card) }))
    .sort((a, b) => a.band - b.band || a.rank.localeCompare(b.rank))
    .map(entry => entry.card);
  console.log('Catalogo: ' + cheapest.length + ' offerte dopo il confronto tra tutti gli advertiser.');
  console.log('::notice title=Conteggi 4 rivenditori::' + JSON.stringify(Object.fromEntries(
    [...DIAGNOSTIC_MERCHANTS].map(name => {
      const feed = feedStats.find(entry => normalize(entry.merchant) === name);
      const merchant = feed?.merchant ?? name;
      return [merchant, { righe: feed?.rows ?? 0, utilizzabili: feed?.usable ?? 0,
        scontate40: discountedByMerchant.get(merchant) ?? 0,
        pubblicate: products.filter(product => product.merchant === merchant).length,
        totaleCatalogo: products.length }];
    }))).replace(/%/g, '%25'));
  if (audit) {
    printGroupingAudit(allOffers, products);
    return;
  }
  const previousReportPath = path.join(repo, reportFile);
  if (!products.length) throw new Error('Il catalogo generato non contiene offerte.');
  if (fs.existsSync(previousReportPath)) {
    const previous = JSON.parse(fs.readFileSync(previousReportPath, 'utf8'));
    // Il calo atteso da un cambio intenzionale di soglia (es. 25% -> 40%)
    // non deve bloccare la pubblicazione: il controllo vale a soglia invariata.
    if (previous.selectionPolicy === 'lowest-price-by-brand-and-model' && Number.isInteger(previous.publishedOffers) &&
        (previous.minimumDiscountPercent ?? MINIMUM_DISCOUNT_PERCENT) === MINIMUM_DISCOUNT_PERCENT &&
        products.length < previous.publishedOffers * 0.7) {
      throw new Error('Offerte in calo di oltre il 30% (' + previous.publishedOffers + ' → ' +
        products.length + '). Controlla i listini prima di sostituire il catalogo.');
    }
  }
  const previousCatalogPath = path.join(repo, catalogFile);
  if (fs.existsSync(previousCatalogPath)) {
    const oldProducts = JSON.parse(fs.readFileSync(previousCatalogPath, 'utf8'));
    const retained = new Set(allOffers.map(item => normalize(item.merchant)));
    const allowed = new Set(String(process.env.AWIN_RIMUOVI_ADVERTISER || '').split(';').map(normalize).filter(Boolean));
    const missing = new Map(oldProducts.filter(item => item.merchant &&
      !retained.has(normalize(item.merchant)) && !allowed.has(normalize(item.merchant)))
      .map(item => [normalize(item.merchant), item.merchant]));
    if (missing.size) throw new Error('Mancano offerte valide per ' +
      [...missing.values()].join(', ') + '. Verifica che i relativi listini siano inclusi.');
  }
  const content = JSON.stringify(products) + '\n';
  if (Buffer.byteLength(content) > 95 * 1024 * 1024) throw new Error('Catalogo troppo grande per un singolo file GitHub');
  const index = JSON.stringify(catalogIndex(products, content)) + '\n';
  const publishedByMerchant = new Map();
  for (const product of products) {
    publishedByMerchant.set(product.merchant, (publishedByMerchant.get(product.merchant) ?? 0) + 1);
  }
  const report = JSON.stringify({
    updatedAt: new Date().toISOString(),
    discountedOnly: true,
    minimumDiscountPercent: MINIMUM_DISCOUNT_PERCENT,
    discountPricePolicy: 'previous-and-current',
    selectionPolicy: 'lowest-price-by-brand-and-model',
    feeds: [...feedStats.reduce((byMerchant, feed) => {
      const entry = byMerchant.get(feed.merchant) ?? { merchant: feed.merchant, rows: 0, usable: 0,
        skipped: 0, missingPrice: 0, unexpectedCurrency: 0, rejected: {} };
      for (const key of ['rows', 'usable', 'skipped', 'missingPrice', 'unexpectedCurrency']) entry[key] += feed[key] ?? 0;
      for (const [reason, count] of Object.entries(feed.rejected || {})) entry.rejected[reason] = (entry.rejected[reason] ?? 0) + count;
      return byMerchant.set(feed.merchant, entry);
    }, new Map()).values()].map(feed => {
      const published = publishedByMerchant.get(feed.merchant) ?? 0;
      const discounted = discountedByMerchant.get(feed.merchant) ?? 0;
      const diagnosticaPrezzi = serializeDiagnostic(feed.merchant);
      return { ...feed, discounted, published,
        ...(diagnosticaPrezzi && { diagnosticaPrezzi }),
        rejected: { ...feed.rejected, duplicateOrHigherPrice: Math.max(0, discounted - published) } };
    }),
    sourceRows: feedStats.reduce((sum, feed) => sum + feed.rows, 0),
    usableOffers: allOffers.length,
    comparedOffers: cheapest.length,
    publishedOffers: products.length,
  }) + '\n';
  for (const [name, data] of [[catalogFile, content], [indexFile, index], [reportFile, report]]) {
    const output = path.join(repo, name);
    const temp = output + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(temp, data, { flag: 'wx' });
      fs.renameSync(temp, output);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  console.log('Catalogo generato: ' + products.length + ' offerte da ' + feeds.length + ' listini');
  if (!publish) return;
  git('add', '--', ...trackedFiles);
  if (git('diff', '--cached', '--name-only', '--', ...trackedFiles)) {
    git('commit', '-m', 'Aggiorna catalogo offerte Awin', '--', ...trackedFiles);
  }
  git('push', 'origin', 'main');
  console.log('Catalogo inviato a GitHub. Pubblicazione Pages in elaborazione.');
}

try { main(); } catch (error) { console.error('Importazione interrotta: ' + error.message); process.exitCode = 1; }
