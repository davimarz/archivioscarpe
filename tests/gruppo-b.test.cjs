'use strict';
/* Gruppo B 2026-12-15: punti 6,9,10,12,13,15,16,17,18,21,22,29. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const read = p => fs.readFileSync(p, 'utf8');

test('6 pagina-ponte: whitelist Awin, clickref storico, fallback', () => {
  const vai = read('vai.html');
  assert.match(vai, /www\.awin1\.com/);
  assert.match(vai, /\/cread\.php/);
  assert.match(vai, /\/pclick\.php/);
  assert.match(vai, /affid !== '3150312'/);
  assert.match(vai, /canale \+ '-' \+ data \+ '-' \+ fascia \+ '-prodotto'/);
  assert.match(vai, /0735\|1400\|2000/);
  assert.match(vai, /setTimeout\(finish, 700\)/);
  assert.match(vai, /doNotTrack/);
  assert.match(vai, /event_type: 'affiliate_click'/);
  assert.doesNotMatch(vai, /location\.replace\(params/);
  assert.match(read('docs/pagina-ponte.md'), /vai\.html\?canale=/);
});

test('9 nessun telefono pubblico, email presente', () => {
  for (const file of ['index.html', 'scaladeiturchi/index.html', 'privacy.html', 'cookie.html']) {
    assert.doesNotMatch(read(file), /tel:\+39|329\s*5363457/, file);
  }
  assert.match(read('index.html'), /mailto:davimarz\.app@gmail\.com/);
});

test('10 promemoria backup evidente, niente sincronizzazione account', () => {
  assert.match(read('index.html'), /non c’è sincronizzazione con un account/);
  const wardrobe = read('assets/wardrobe-app.js');
  assert.match(wardrobe, /shoes\.length >= 1 && stale/);
});

test('12 data e ora catalogo in Offerte', () => {
  assert.match(read('assets/promotions-app.js'), /Catalogo aggiornato il/);
  assert.match(read('assets/promotions-app.js'), /timeStyle: 'short'/);
  assert.doesNotMatch(read('assets/promotions-app.js'), /Prezzi rilevati nei listini dei rivenditori/);
  assert.doesNotMatch(read('index.html'), /Verifica prezzo e disponibilità sul sito del venditore/);
});

test('13 immagini lazy/async con dimensioni, 50 per pagina invariati', () => {
  const promo = read('assets/promotions-app.js');
  assert.match(promo, /priorityIndex < 2 \? 'eager' : 'lazy'/);
  assert.match(promo, /img\.decoding = 'async'/);
  assert.match(promo, /img\.width = 600; img\.height = 500/);
  assert.match(promo, /PROMOTIONS_PAGE_SIZE = 50/);
});

test('15 badge e sezione calo prezzo preferiti, no push', () => {
  assert.match(read('index.html'), /id="priceDropBadge"/);
  assert.match(read('index.html'), /Prezzo sceso sui tuoi preferiti/);
  assert.match(read('assets/promotions-app.js'), /priceDropBadge/);
  assert.doesNotMatch(read('assets/promotions-app.js'), /Notification\.requestPermission|pushManager/);
});

test('16 guida breve in app senza PDF duplicato', () => {
  const index = read('index.html');
  assert.match(index, /Guida semplice/);
  assert.doesNotMatch(index, /Guida-Archivio-Scarpe\.pdf/);
});

test('17 privacy allineata: sessione anonima, pagina-ponte, conservazione', () => {
  const privacy = read('privacy.html');
  assert.match(privacy, /identificativo di sessione anonimo/);
  assert.match(privacy, /pagina-ponte/);
  assert.match(privacy, /prodotto cliccato/);
  assert.match(privacy, /13 mesi/);
  assert.match(privacy, /davimarz\.app@gmail\.com/);
});

test('18 listini zero esclusi con ricontrollo mensile', () => {
  const config = JSON.parse(read('tools/awin/listini-esclusi.json'));
  assert.ok(config.listiniEsclusi.length >= 30);
  assert.match(config.prossimoRicontrollo, /^\d{4}-\d{2}-\d{2}$/);
  const { selectFeeds, loadExcludedFeeds } = require('../tools/awin/scarica-feed-awin.cjs');
  const feed = name => ({ advertiserId: '1', advertiserName: name, language: 'it', region: 'IT', url: 'https://x' });
  const excluded = loadExcludedFeeds(new Date('2026-12-15T12:00:00Z'));
  assert.equal(excluded.recheckDue, false);
  const result = selectFeeds([feed(config.listiniEsclusi[0]), feed('Cisalfa Sport IT')], new Set(['1']), excluded);
  assert.equal(result.selected.length, 1);
  assert.equal(result.skipped[0].reason, 'escluso-zero-calzature-scontate');
  const due = loadExcludedFeeds(new Date('2027-01-15T12:00:00Z'));
  assert.equal(due.recheckDue, true);
  assert.equal(selectFeeds([feed(config.listiniEsclusi[0])], new Set(['1']), due).selected.length, 1);
});

test('21 admin confronto fasce senza clic storici inventati', () => {
  const admin = read('admin/index.html');
  assert.match(admin, /Confronto fasce orarie 07:35/);
  assert.match(admin, /renderSlotComparison/);
  assert.match(admin, /directFootwearCampaigns/);
  assert.match(admin, /senza numeri inventati/);
});

test('22 admin salute catalogo e pulsanti sicuri', () => {
  const admin = read('admin/index.html');
  assert.match(admin, /Salute catalogo:/);
  assert.match(admin, /Listini a zero prodotti/);
  assert.match(admin, /Aggiorna catalogo/);
  assert.match(admin, /Pubblica social/);
  assert.match(admin, /actions\/workflows\/aggiorna-catalogo\.yml/);
});

test('29 Actions: permessi minimi (pin SHA in patch pronta, scrittura workflow bloccata per l\'App)', () => {
  for (const wf of ['aggiorna-catalogo.yml', 'security-check.yml', 'verifica-catalogo.yml']) {
    const yaml = read('.github/workflows/' + wf);
    assert.doesNotMatch(yaml, /uses: actions\/[a-z-]+@(main|master)/, wf);
    assert.match(yaml, /permissions:\s*\n\s+contents: read/, wf);
  }
});
