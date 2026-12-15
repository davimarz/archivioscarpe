'use strict';
/*
 * Scarica i listini Awin dagli endpoint ufficiali, senza browser e senza
 * password. Le chiavi arrivano solo da variabili d'ambiente (segreti GitHub
 * Actions) e non vengono mai stampate: nei log finiscono solo nomi
 * advertiser, conteggi e codici di errore.
 *
 * Uso: node scarica-feed-awin.cjs <cartella-output>
 * Env: AWIN_API_TOKEN, AWIN_DATAFEED_API_KEY, AWIN_PUBLISHER_ID (3150312)
 */
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const PUBLISHER = process.env.AWIN_PUBLISHER_ID || '3150312';
const MAX_FEED_BYTES = 300 * 1024 * 1024;
const ALLOWED_HOSTS = /(^|\.)awin\.com$/i;

const clean = value => String(value ?? '').trim();
const normalize = value => clean(value).toLowerCase().replace(/\s+/g, ' ');

function* csvRows(text) {
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(Boolean)) yield row;
      row = [];
    } else field += c;
  }
  if (quoted) throw new Error('lista feed: virgolette CSV non chiuse');
  row.push(field);
  if (row.some(Boolean)) yield row;
}

function parseFeedList(text) {
  const rows = [...csvRows(text.replace(/^\uFEFF/, ''))];
  if (rows.length < 2) throw new Error('lista feed Awin vuota o non riconosciuta');
  const headers = rows[0].map(h => normalize(h));
  const col = (...names) => headers.findIndex(h => names.includes(h));
  const idx = {
    advertiserId: col('advertiser id', 'advertiserid', 'merchant id'),
    advertiserName: col('advertiser name', 'advertisername', 'merchant name'),
    region: col('primary region', 'region', 'country'),
    membership: col('membership status', 'membership', 'status'),
    format: col('datafeed format', 'format', 'feed format'),
    feedId: col('feed id', 'feedid', 'id'),
    feedName: col('feed name', 'feedname', 'name'),
    language: col('language', 'feed language', 'lingua'),
    vertical: col('vertical', 'category'),
    products: col('no of products', 'number of products', 'products', 'product count'),
    url: col('url', 'download url', 'link'),
  };
  if (idx.advertiserId < 0 || idx.url < 0) {
    throw new Error('lista feed Awin: colonne Advertiser ID/URL non trovate');
  }
  return rows.slice(1).map(row => ({
    advertiserId: clean(row[idx.advertiserId]),
    advertiserName: clean(row[idx.advertiserName]) || clean(row[idx.advertiserId]),
    region: clean(row[idx.region]),
    membership: clean(row[idx.membership]),
    format: clean(row[idx.format]),
    feedId: clean(row[idx.feedId]),
    feedName: clean(row[idx.feedName]),
    language: clean(row[idx.language]),
    vertical: clean(row[idx.vertical]),
    declaredProducts: Number(clean(row[idx.products]).replace(/[^\d]/g, '')) || null,
    url: clean(row[idx.url]),
  })).filter(feed => feed.advertiserId && feed.url);
}

const isItalianLanguage = value => /^(it|ita|italiano|italian|it[-_ ]it)$/.test(normalize(value));
const isItalianRegion = value => !value || /^(it|ita|italia|italy)$/.test(normalize(value));

/*
 * Listini esclusi stabilmente (zero calzature scontate all'ultimo controllo,
 * tools/awin/listini-esclusi.json): non si scaricano ogni giorno. Dal giorno
 * del ricontrollo mensile tornano inclusi per un giro completo, cosi' un
 * listino che nel frattempo ha offerte rientra nel catalogo; dopo quel giro
 * la lista va aggiornata a mano e la data spostata di un mese.
 */
function loadExcludedFeeds(now = new Date()) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'listini-esclusi.json'), 'utf8'));
    const recheckDue = String(config.prossimoRicontrollo || '') <= now.toISOString().slice(0, 10);
    const names = new Set((config.listiniEsclusi || []).map(normalize));
    return { names, recheckDue, nextRecheck: config.prossimoRicontrollo || null };
  } catch { return { names: new Set(), recheckDue: false, nextRecheck: null }; }
}

/* Solo advertiser joined, feed in italiano e regione italiana (se dichiarata). */
function selectFeeds(feeds, joinedIds, excluded = loadExcludedFeeds()) {
  const selected = [], skipped = [];
  for (const feed of feeds) {
    let reason = null;
    if (!joinedIds.has(String(feed.advertiserId))) reason = 'non-joined';
    else if (!isItalianLanguage(feed.language)) reason = 'lingua-non-italiana';
    else if (!isItalianRegion(feed.region)) reason = 'regione-non-italiana';
    else if (!excluded.recheckDue && excluded.names.has(normalize(feed.advertiserName))) {
      reason = 'escluso-zero-calzature-scontate';
    }
    if (reason) skipped.push({ ...feed, url: undefined, reason });
    else selected.push(feed);
  }
  return { selected, skipped };
}

function safeFileName(feed) {
  const merchant = feed.advertiserName.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || feed.advertiserId;
  const id = clean(feed.feedId).replace(/[^A-Za-z0-9_-]/g, '') || 'feed';
  const enhanced = /^F/i.test(id);
  return { name: `${merchant}__feed-${id}.csv.gz`, enhanced };
}

function assertAwinUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('URL feed non valido'); }
  if (url.protocol !== 'https:' || url.username || url.password || !ALLOWED_HOSTS.test(url.hostname)) {
    throw new Error('URL feed fuori dai domini Awin consentiti');
  }
  return url;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchWithRetry(url, options = {}, label = 'richiesta Awin') {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        ...options, redirect: 'manual', signal: AbortSignal.timeout(120000),
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new Error(label + ': redirect senza destinazione');
        return fetchWithRetry(assertAwinUrl(new URL(location, url).href), options, label);
      }
      if (response.status === 401 || response.status === 403) {
        const error = new Error(label + ': chiave Awin rifiutata (HTTP ' + response.status + '). Controlla il segreto corrispondente.');
        error.code = 'AWIN_AUTH';
        throw error;
      }
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Math.min(30, Number(response.headers.get('retry-after')) || attempt * 5);
        lastError = new Error(label + ': HTTP ' + response.status);
        if (attempt < 3) { await sleep(retryAfter * 1000); continue; }
        throw lastError;
      }
      if (!response.ok) throw new Error(label + ': HTTP ' + response.status);
      return response;
    } catch (error) {
      if (error.code === 'AWIN_AUTH' || attempt === 3) throw error;
      lastError = error;
      await sleep(attempt * 3000);
    }
  }
  throw lastError;
}

async function downloadToFile(url, destination, label) {
  const response = await fetchWithRetry(url, {}, label);
  const declared = Number(response.headers.get('content-length')) || 0;
  if (declared > MAX_FEED_BYTES) throw new Error(label + ': feed troppo grande (' + declared + ' byte)');
  let bytes = 0;
  const counter = new TransformStream({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > MAX_FEED_BYTES) throw new Error(label + ': feed troppo grande');
      controller.enqueue(chunk);
    },
  });
  const temp = destination + '.tmp';
  try {
    await pipeline(Readable.fromWeb(response.body.pipeThrough(counter)), fs.createWriteStream(temp, { flags: 'wx' }));
    fs.renameSync(temp, destination);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return bytes;
}

async function main() {
  const outputDir = process.argv[2];
  const token = process.env.AWIN_API_TOKEN;
  const dataFeedKey = process.env.AWIN_DATAFEED_API_KEY;
  if (!outputDir) throw new Error('Uso: node scarica-feed-awin.cjs <cartella-output>');
  if (!token) throw new Error('Segreto AWIN_API_TOKEN mancante');
  if (!dataFeedKey) throw new Error('Segreto AWIN_DATAFEED_API_KEY mancante');
  if (!/^\d+$/.test(PUBLISHER)) throw new Error('AWIN_PUBLISHER_ID non valido');
  fs.mkdirSync(outputDir, { recursive: true });

  const programmes = await fetchWithRetry(
    'https://api.awin.com/publishers/' + PUBLISHER + '/programmes?relationship=joined',
    { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } },
    'programmi joined',
  );
  const programmeRows = await programmes.json().catch(() => null);
  if (!Array.isArray(programmeRows) || programmeRows.some(row => row?.id == null)) {
    throw new Error('programmi joined: risposta Awin non riconosciuta');
  }
  const joined = new Map(programmeRows.map(row => [String(row.id), clean(row.name) || String(row.id)]));
  console.log('Advertiser joined: ' + joined.size);

  const feedListUrl = 'https://ui.awin.com/productdata-darwin-download/publisher/' +
    PUBLISHER + '/' + encodeURIComponent(dataFeedKey) + '/1/feedList';
  const feedList = await fetchWithRetry(feedListUrl, {}, 'lista feed');
  const feeds = parseFeedList(await feedList.text());
  const { selected, skipped } = selectFeeds(feeds, new Set(joined.keys()));
  const skippedByReason = {};
  for (const feed of skipped) skippedByReason[feed.reason] = (skippedByReason[feed.reason] ?? 0) + 1;
  const excludedInfo = loadExcludedFeeds();
  if (excludedInfo.recheckDue) {
    console.log('RICONTROLLO MENSILE listini esclusi: oggi si scaricano anche i ' +
      excludedInfo.names.size + ' listini a zero; dopo il giro aggiornare tools/awin/listini-esclusi.json.');
  }
  console.log('Feed nella lista: ' + feeds.length + ' | selezionati joined/italiani: ' + selected.length +
    ' | scartati: ' + JSON.stringify(skippedByReason));
  if (!selected.length) throw new Error('Nessun feed joined in italiano da scaricare');

  const manifest = {
    generatedAt: new Date().toISOString(), publisher: PUBLISHER,
    joinedAdvertisers: joined.size, feedsInList: feeds.length,
    skippedByReason, downloaded: [], failed: [],
  };
  for (const feed of selected) {
    const { name, enhanced } = safeFileName(feed);
    const destination = path.join(outputDir, name);
    try {
      const bytes = await downloadToFile(assertAwinUrl(feed.url), destination,
        'feed ' + feed.advertiserName);
      manifest.downloaded.push({
        advertiserId: feed.advertiserId, advertiserName: feed.advertiserName,
        feedId: feed.feedId, feedName: feed.feedName, language: feed.language,
        region: feed.region, format: feed.format, vertical: feed.vertical,
        declaredProducts: feed.declaredProducts, enhanced, file: name, bytes,
      });
      console.log(feed.advertiserName + ' | feed ' + (feed.feedId || '?') +
        (enhanced ? ' (Enhanced)' : '') + ' | ' + bytes + ' byte');
    } catch (error) {
      manifest.failed.push({
        advertiserId: feed.advertiserId, advertiserName: feed.advertiserName,
        feedId: feed.feedId, enhanced, error: error.message, code: error.code || null,
      });
      console.error('ERRORE feed ' + feed.advertiserName + ': ' + error.message);
    }
  }
  fs.writeFileSync(path.join(outputDir, '..', 'awin-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (manifest.failed.length) {
    throw new Error(manifest.failed.length + ' feed selezionati non scaricati: catalogo non pubblicato, resta quello precedente');
  }
  console.log('Scaricati ' + manifest.downloaded.length + ' feed in ' + outputDir);
}

if (require.main === module) {
  main().catch(error => { console.error('Download Awin interrotto: ' + error.message); process.exitCode = 1; });
}

module.exports = { parseFeedList, selectFeeds, safeFileName, assertAwinUrl, isItalianLanguage, loadExcludedFeeds };
