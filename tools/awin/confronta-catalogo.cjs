'use strict';
/*
 * Confronto leggibile tra catalogo precedente e nuovo catalogo generato in
 * prova: totali e, per rivenditore, articoli nel feed / pubblicati / scartati.
 * Uso: node confronta-catalogo.cjs <report-precedente.json> <report-nuovo.json> [awin-manifest.json]
 * Scrive il confronto su stdout e, se GITHUB_STEP_SUMMARY è impostata, anche lì.
 */
const fs = require('node:fs');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const num = value => new Intl.NumberFormat('it-IT').format(value ?? 0);
const signed = value => (value > 0 ? '+' : '') + num(value);

function compare(previous, next, manifest) {
  const lines = [];
  lines.push('## Confronto catalogo Awin (prova, niente pubblicato)');
  lines.push('');
  lines.push('- Prodotti pubblicati: **' + num(next.publishedOffers) + '** (prima ' +
    num(previous.publishedOffers) + ', ' + signed(next.publishedOffers - previous.publishedOffers) + ')');
  lines.push('- Articoli nei feed scaricati: **' + num(next.sourceRows) + '** (prima ' + num(previous.sourceRows) + ')');
  lines.push('- Offerte utilizzabili prima di sconto/deduplica: ' + num(next.usableOffers));
  if (manifest) {
    lines.push('- Advertiser joined: ' + num(manifest.joinedAdvertisers) +
      ' | feed in lista: ' + num(manifest.feedsInList) +
      ' | feed scaricati: ' + num(manifest.downloaded.length) +
      ' | scartati in selezione: ' + JSON.stringify(manifest.skippedByReason));
    const enhanced = manifest.downloaded.filter(feed => feed.enhanced);
    if (enhanced.length) lines.push('- Feed Enhanced scaricati: ' +
      enhanced.map(feed => feed.advertiserName + ' (' + feed.feedId + ')').join(', '));
  }
  lines.push('');
  lines.push('| Rivenditore | Nel feed | Pubblicati | Scartati | Prima pubblicati |');
  lines.push('|---|---:|---:|---:|---:|');
  const before = new Map((previous.feeds || []).map(feed => [feed.merchant, feed.published ?? 0]));
  const seen = new Set();
  for (const feed of [...(next.feeds || [])].sort((a, b) => (b.published ?? 0) - (a.published ?? 0))) {
    seen.add(feed.merchant);
    lines.push('| ' + feed.merchant + ' | ' + num(feed.rows) + ' | ' + num(feed.published) +
      ' | ' + num((feed.rows ?? 0) - (feed.published ?? 0)) + ' | ' + num(before.get(feed.merchant) ?? 0) + ' |');
    const rejected = Object.entries(feed.rejected || {}).filter(([, count]) => count > 0);
    if (rejected.length) lines.push('| ↳ scarti per filtro | ' +
      rejected.map(([reason, count]) => reason + ': ' + num(count)).join(' · ') + ' | | | |');
  }
  for (const [merchant, published] of before) {
    if (!seen.has(merchant)) lines.push('| ⚠️ ' + merchant + ' | non scaricato | 0 | — | ' + num(published) + ' |');
  }
  return lines.join('\n') + '\n';
}

function main() {
  const [previousFile, nextFile, manifestFile] = process.argv.slice(2);
  if (!previousFile || !nextFile) throw new Error('Uso: node confronta-catalogo.cjs <report-precedente> <report-nuovo> [manifest]');
  const text = compare(read(previousFile), read(nextFile), manifestFile ? read(manifestFile) : null);
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (process.env.CONFRONTO_FILE) fs.writeFileSync(process.env.CONFRONTO_FILE, text);
}

if (require.main === module) {
  try { main(); } catch (error) { console.error('Confronto interrotto: ' + error.message); process.exitCode = 1; }
}

module.exports = { compare };
