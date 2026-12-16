'use strict';
/* Diagnostica prezzi Awin (sola lettura dei feed scaricati).
   Uso: node tools/awin/diagnostica-prezzi-awin.cjs <cartella-listini>
   Non pubblica nulla: stampa un riepilogo per rivenditore, emette
   annotazioni ::notice:: leggibili nella pagina del run e scrive
   diagnostica-prezzi-awin.json nella cartella corrente.
   Serve a distinguere "nessuno sconto >=40% verificabile nel feed"
   da "campo prezzo precedente presente ma non letto dal parsing". */
const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const isFootwear = require('../../assets/footwear.js');

const TARGETS = ['foot-store it', 'drestige it', 'plusshop it', 'camden rimini it'];
const PRICE_FIELDS = ['product_price_old', 'old_price', 'original_price', 'originalprice',
  'previous_price', 'price_before_discount', 'was_price', 'rrp_price', 'rrp',
  'recommended_retail_price', 'savings_percent', 'saving', 'saving_amount',
  'sale_price', 'search_price', 'store_price', 'price', 'display_price', 'base_price'];
const EXPLICIT_OLD = ['product_price_old', 'old_price', 'original_price', 'originalprice',
  'previous_price', 'price_before_discount', 'was_price'];
const RRP_FIELDS = ['rrp_price', 'rrp', 'recommended_retail_price'];

const clean = v => (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
const pick = (...values) => values.map(clean).find(Boolean) || '';
const normalize = v => clean(v).toLowerCase().replace(/\s+/g, ' ');

/* Parsing prezzo tollerante: accetta anche migliaia "1.299,00" / "1,299.00" / "1 299,00". */
function parsePrice(value, currency) {
  const raw = (value && typeof value === 'object') ? pick(value.amount, value.value) : clean(value);
  const unit = (value && typeof value === 'object')
    ? pick(value.currency, value.currency_code, value.currencyCode, currency) : clean(currency);
  if (unit && !/^(EUR|€)$/i.test(unit)) return null;
  let text = raw.replace(/^(?:EUR\s*|€\s*)/i, '').replace(/\s*(?:EUR|€)$/i, '').replace(/[\s\u00a0]/g, '');
  if (!text || (!unit && !/EUR|€/i.test(raw))) return null;
  const hasDot = text.includes('.'), hasComma = text.includes(',');
  if (hasDot && hasComma) {
    const decimal = text.lastIndexOf('.') > text.lastIndexOf(',') ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    text = text.split(thousands).join('').replace(decimal, '.');
  } else if (hasComma) {
    text = /^\d{1,3}(,\d{3})+$/.test(text) ? text.split(',').join('') : text.replace(',', '.');
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.split('.').join('');
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}
/* Parsing stretto attuale di importa-listini-awin.cjs, per misurare cosa sfugge. */
function parsePriceStrict(value, currency) {
  const raw = clean(value), unit = clean(currency);
  if (unit && !/^(EUR|€)$/i.test(unit)) return null;
  const match = raw.match(/^(?:EUR\s*|€\s*)?(\d+(?:[.,]\d{1,2})?)\s*(?:EUR|€)?$/i);
  if (!match || (!unit && !/EUR|€/i.test(raw))) return null;
  const cents = Math.round(Number(match[1].replace(',', '.')) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}
function parsePercent(value) {
  const raw = clean(value);
  if (!/^\d{1,3}(?:[.,]\d{1,2})?\s*%?$/.test(raw)) return null;
  const percent = Number(raw.replace('%', '').replace(',', '.'));
  return percent >= 0 && percent <= 100 ? percent : null;
}

function* csvRows(text, separator) {
  let row = [], start = 0;
  const isBoundary = c => c === separator || c === '\r' || c === '\n' || c === undefined;
  const skipPadding = p => { while (text[p] === ' ' || (separator !== '\t' && text[p] === '\t')) p++; return p; };
  while (start < text.length) {
    let end = start;
    const quoteStart = skipPadding(start);
    if (text[quoteStart] === '"') {
      let quoteEnd = text.indexOf('"', quoteStart + 1);
      while (quoteEnd !== -1) {
        if (text[quoteEnd + 1] === '"') { quoteEnd = text.indexOf('"', quoteEnd + 2); continue; }
        if (isBoundary(text[skipPadding(quoteEnd + 1)])) break;
        quoteEnd = text.indexOf('"', quoteEnd + 1);
      }
      if (quoteEnd === -1) throw new Error('virgolette CSV non chiuse');
      row.push(text.slice(quoteStart + 1, quoteEnd).replaceAll('""', '"'));
      end = skipPadding(quoteEnd + 1);
    } else {
      while (!isBoundary(text[end])) end++;
      row.push(text.slice(start, end));
    }
    if (text[end] === separator) { start = end + 1; if (start === text.length) row.push(''); continue; }
    if (row.some(Boolean)) yield row;
    row = [];
    start = end + (text[end] === '\r' && text[end + 1] === '\n' ? 2 : 1);
  }
  if (row.some(Boolean)) yield row;
}
function* records(filename) {
  let bytes = fs.readFileSync(filename);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8';
  const text = bytes.toString(encoding).trimStart().replace(/^sep=[,;|\t]\r?\n/i, '');
  if (text.startsWith('{')) {
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const record = JSON.parse(line);
      yield Object.assign({}, ...Object.values(record)
        .filter(v => v && typeof v === 'object' && !Array.isArray(v)), record);
    }
    return;
  }
  const firstLine = text.split(/\r?\n/, 1)[0];
  let separator = null;
  for (const candidate of [',', ';', '|', '\t']) {
    try {
      const fields = (csvRows(firstLine, candidate).next().value ?? []).map(f => f.trim().toLowerCase());
      if (fields.some(f => f === 'product_name' || f === 'title') &&
          fields.some(f => ['search_price', 'store_price', 'price', 'display_price', 'sale_price'].includes(f))) {
        separator = candidate; break;
      }
    } catch { /* prova il prossimo separatore */ }
  }
  if (!separator) throw new Error('intestazione CSV non riconosciuta: ' + filename);
  const rows = csvRows(text, separator);
  const headers = (rows.next().value ?? []).map(f => f.trim().toLowerCase());
  for (const row of rows) {
    if (row.length !== headers.length) continue;
    yield Object.fromEntries(headers.map((field, i) => [field, row[i]]));
  }
}

const bucketOf = d => d === null ? 'assente' : d <= 0 ? '0' : d < 10 ? '0-10' : d < 20 ? '10-20'
  : d < 30 ? '20-30' : d < 40 ? '30-40' : '>=40';
const emptySource = () => ({ presente: 0, maxSconto: null, almeno40: 0,
  distribuzione: { assente: 0, '0': 0, '0-10': 0, '10-20': 0, '20-30': 0, '30-40': 0, '>=40': 0 } });
function addDiscount(source, discount) {
  if (discount !== null) {
    source.presente++;
    if (source.maxSconto === null || discount > source.maxSconto) source.maxSconto = discount;
    if (discount >= 40) source.almeno40++;
  }
  source.distribuzione[bucketOf(discount)]++;
}
const discountOf = (current, original) =>
  (original && current && original > current) ? (original - current) / original * 100 : null;
const topEntries = (map, limit = 12) => [...map.entries()].sort((a, b) => b[1] - a[1])
  .slice(0, limit).map(([valore, conteggio]) => ({ valore: valore.slice(0, 120), conteggio }));

function diagnose(filename, merchant) {
  const out = { merchant, righe: 0, calzature: 0, utilizzabili: 0,
    campiPrezzoPresentiSuUtilizzabili: {}, fonti: {
      esplicitoPrecedente: emptySource(), oldPrice: emptySource(), rrp: emptySource(),
      savingsPercent: emptySource(), saleVsPrice: emptySource(),
      rrpCorroboratoDaSavingsPercent: emptySource() },
    migliaiaNonLetteDalParsingStretto: 0, categorieNonCalzature: [], categorieCalzature: [],
    incompleti: {}, esempiIncompleti: [] };
  for (const field of PRICE_FIELDS) out.campiPrezzoPresentiSuUtilizzabili[field] = 0;
  const catNot = new Map(), catYes = new Map();
  for (const record of records(filename)) {
    out.righe++;
    const name = pick(record.product_name, record.title);
    const category = [record.merchant_category, record.merchant_product_category_path,
      record.category_name, record.product_type, record.google_product_category].map(clean).join(' ');
    const categoryLabel = pick(record.merchant_category, record.product_type,
      record.google_product_category, record.category_name) || '(vuota)';
    if (!isFootwear(name, category) && !isFootwear(name, record.google_product_category)) {
      catNot.set(categoryLabel, (catNot.get(categoryLabel) ?? 0) + 1);
      continue;
    }
    out.calzature++;
    catYes.set(categoryLabel, (catYes.get(categoryLabel) ?? 0) + 1);
    const currency = pick(record.currency, record.currency_code) ||
      (/^(?:EUR\s*|€\s*)\d|\d\s*(?:EUR|€)$/i.test(clean(record.product_price_old)) ? 'EUR' : '');
    const current = [record.sale_price, record.search_price, record.store_price, record.price,
      record.display_price].map(v => parsePrice(v, currency)).find(v => v > 0);
    const image = pick(record.merchant_image_url, record.aw_image_url, record.image_link);
    const url = pick(record.aw_deep_link, record.awin_deep_link, record.merchant_deep_link, record.link);
    const missing = [!name && 'nome', !current && 'prezzo', !image && 'immagine', !url && 'url']
      .filter(Boolean);
    if (missing.length) {
      for (const reason of missing) out.incompleti[reason] = (out.incompleti[reason] ?? 0) + 1;
      if (out.esempiIncompleti.length < 8) out.esempiIncompleti.push(
        { nome: name.slice(0, 100), categoria: categoryLabel.slice(0, 100), manca: missing.join('+') });
      continue;
    }
    out.utilizzabili++;
    for (const field of PRICE_FIELDS) {
      if (clean(record[field])) out.campiPrezzoPresentiSuUtilizzabili[field]++;
    }
    const firstPrice = fields => fields.map(f => parsePrice(record[f], currency)).find(v => v > 0);
    const explicit = firstPrice(EXPLICIT_OLD.filter(f => f !== 'old_price' && f !== 'was_price'));
    const oldPrice = firstPrice(['old_price', 'was_price']);
    const rrp = firstPrice(RRP_FIELDS);
    const percent = parsePercent(record.savings_percent);
    const sale = parsePrice(record.sale_price, currency);
    const price = parsePrice(record.price, currency);
    const rrpDiscount = discountOf(current, rrp);
    addDiscount(out.fonti.esplicitoPrecedente, discountOf(current, explicit));
    addDiscount(out.fonti.oldPrice, discountOf(current, oldPrice));
    addDiscount(out.fonti.rrp, rrpDiscount);
    addDiscount(out.fonti.savingsPercent, percent);
    addDiscount(out.fonti.saleVsPrice,
      (sale && price && sale === current) ? discountOf(current, price) : null);
    addDiscount(out.fonti.rrpCorroboratoDaSavingsPercent,
      (rrpDiscount !== null && percent !== null && Math.abs(rrpDiscount - percent) < 1)
        ? rrpDiscount : null);
    for (const field of [...EXPLICIT_OLD, ...RRP_FIELDS]) {
      if (parsePrice(record[field], currency) && !parsePriceStrict(record[field], currency)) {
        out.migliaiaNonLetteDalParsingStretto++;
        break;
      }
    }
  }
  out.categorieNonCalzature = topEntries(catNot);
  out.categorieCalzature = topEntries(catYes);
  for (const source of Object.values(out.fonti)) {
    if (source.maxSconto !== null) source.maxSconto = Math.round(source.maxSconto * 10) / 10;
  }
  return out;
}

function main() {
  const directory = process.argv[2];
  if (!directory) throw new Error('Uso: node diagnostica-prezzi-awin.cjs <cartella-listini>');
  const sourceExtension = /\.(?:csv|tsv|jsonl|ndjson)(?:\.gz)?$|\.gz$/i;
  const results = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !sourceExtension.test(entry.name)) continue;
    const merchant = entry.name.replace(sourceExtension, '').replace(/__feed-[^_]+$/, '');
    if (!TARGETS.includes(normalize(merchant))) continue;
    const result = diagnose(path.join(directory, entry.name), merchant);
    results.push(result);
    const compact = { merchant, righe: result.righe, calzature: result.calzature,
      utilizzabili: result.utilizzabili, campi: result.campiPrezzoPresentiSuUtilizzabili,
      fonti: Object.fromEntries(Object.entries(result.fonti).map(([key, s]) =>
        [key, { presente: s.presente, max: s.maxSconto, almeno40: s.almeno40, dist: s.distribuzione }])),
      migliaiaSfuggite: result.migliaiaNonLetteDalParsingStretto,
      incompleti: result.incompleti, catNonCalzature: result.categorieNonCalzature.slice(0, 6),
      catCalzature: result.categorieCalzature.slice(0, 6), esempiIncompleti: result.esempiIncompleti };
    const line = JSON.stringify(compact);
    console.log('DIAGNOSTICA ' + line);
    console.log('::notice title=Diagnostica prezzi ' + merchant + '::' +
      line.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
  }
  if (!results.length) console.log('::warning title=Diagnostica prezzi::nessun feed dei 4 rivenditori trovato');
  fs.writeFileSync('diagnostica-prezzi-awin.json', JSON.stringify(results, null, 2) + '\n');
}
try { main(); } catch (error) { console.error('Diagnostica interrotta: ' + error.message); process.exitCode = 1; }
