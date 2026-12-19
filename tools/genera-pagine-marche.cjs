#!/usr/bin/env node
/* Genera pagine statiche SEO dal catalogo Awin già filtrato:
   solo scarpe disponibili, siti italiani, con foto, sconto verificato ≥40%. */
const fs = require('node:fs');
const path = require('node:path');
const { slug, offerKey } = require('../assets/migliorie.js');

const root = path.join(__dirname, '..');
const base = 'https://davimarz.github.io/archivioscarpe';
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalogo-awin.json'), 'utf8'));
const report = JSON.parse(fs.readFileSync(path.join(root, 'catalogo-awin-report.json'), 'utf8'));
const products = Array.isArray(catalog) ? catalog : catalog.products || catalog.offers || [];
const updatedAt = report.updatedAt || new Date().toISOString();
const updatedDate = updatedAt.slice(0, 10);
const updatedLabel = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Rome'
}).format(new Date(updatedAt));

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const num = v => Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
const euro = v => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(num(v));
const discount = p => {
  const now = num(p.price), before = num(p.originalPrice);
  return before > now && now > 0 ? (1 - now / before) * 100 : 0;
};
const eligible = products.filter(p => p.name && p.image && discount(p) >= 40);
const textOf = p => `${p.brand || ''} ${p.model || ''} ${p.name || ''}`.toLowerCase();
const hasTerm = (p, term) => textOf(p).includes(term.toLowerCase());

const displayNames = {
  '3juin': '3JUIN', 'adidas': 'adidas', 'adidas-originals': 'adidas Originals',
  'alexander-smith': 'Alexander Smith', 'asics': 'ASICS', 'casadei': 'Casadei',
  'diadora-heritage': 'Diadora Heritage', 'emanuelle-vee': 'Emanuelle Vee',
  'fabi': 'Fabi', 'fessura': 'Fessura', 'hundred-100': 'HUNDRED 100',
  'john-richmond': 'John Richmond', 'keh-noo': 'Keh-Noo', 'mc2020': 'MC2020',
  'new-balance': 'New Balance', 'nike-seddys': 'Nike Seddys', 'on': 'On',
  'stella-mccartney': 'Stella McCartney', 'strategia': 'Strategia',
  'sun68': 'SUN68', 'ugg': 'UGG', 'under-armour': 'Under Armour',
  'vic-matie': 'Vic Matié', 'victoria': 'Victoria'
};
const displayName = (key, raw) => displayNames[key] || String(raw || key).trim();

const byBrand = new Map();
for (const p of eligible) {
  if (!p.brand) continue;
  const key = slug(p.brand);
  if (!byBrand.has(key)) byBrand.set(key, { name: displayName(key, p.brand), items: [] });
  byBrand.get(key).items.push(p);
}
/* Tutte le marche con abbastanza offerte: niente tetto a 30, altrimenti le
   pagine fuori classifica restano online con dati vecchi. */
const brands = [...byBrand.entries()]
  .filter(([, b]) => b.items.length >= 30)
  .sort((a, b) => b[1].items.length - a[1].items.length);

/* Raccolte cercate davvero su Google. Vengono create solo se il catalogo del
   giorno contiene abbastanza prodotti corrispondenti. */
const collectionDefs = [
  { key: 'donna', title: 'Scarpe donna scontate', min: 100, test: p => hasTerm(p, 'donna') },
  { key: 'uomo', title: 'Scarpe uomo scontate', min: 100, test: p => hasTerm(p, 'uomo') },
  { key: 'sneakers', title: 'Sneakers scontate', min: 500, test: p => hasTerm(p, 'sneakers') },
  { key: 'running', title: 'Scarpe running scontate', min: 100, test: p => hasTerm(p, 'running') },
  { key: 'stivali', title: 'Stivali scontati', min: 100, test: p => hasTerm(p, 'stivali') },
  { key: 'sandali', title: 'Sandali scontati', min: 50, test: p => hasTerm(p, 'sandali') },
  { key: 'calcio', title: 'Scarpe da calcio scontate', min: 100, test: p => hasTerm(p, 'calcio') },
  { key: 'basket', title: 'Scarpe da basket scontate', min: 50, test: p => hasTerm(p, 'basket') },
  { key: 'nike-dunk', title: 'Nike Dunk scontate', min: 15, test: p => hasTerm(p, 'nike') && hasTerm(p, 'dunk') },
  { key: 'adidas-gazelle', title: 'adidas Gazelle scontate', min: 15, test: p => hasTerm(p, 'adidas') && hasTerm(p, 'gazelle') },
  { key: 'new-balance-550', title: 'New Balance 550 scontate', min: 15, test: p => hasTerm(p, 'new balance') && hasTerm(p, '550') },
  { key: 'asics-gel', title: 'ASICS Gel scontate', min: 15, test: p => hasTerm(p, 'asics') && hasTerm(p, 'gel') },
  { key: 'converse-chuck-taylor', title: 'Converse Chuck Taylor scontate', min: 8, test: p => hasTerm(p, 'converse') && (hasTerm(p, 'chuck') || hasTerm(p, 'all star')) }
];
const collections = collectionDefs
  .map(def => ({ ...def, items: eligible.filter(def.test) }))
  .filter(c => c.items.length >= c.min);

const outDir = path.join(root, 'offerte');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const jsonLd = value => JSON.stringify(value).replace(/</g, '\\u003c');
const page = ({ title, description, canonical, body, structuredData }) => `<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${esc(canonical)}">
<link rel="icon" type="image/svg+xml" href="${base}/assets/archivio-scarpe-blu.svg">
<meta property="og:type" content="website"><meta property="og:locale" content="it_IT">
<meta property="og:site_name" content="Archivio Scarpe">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${base}/assets/archivio-scarpe-social.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Archivio Scarpe, app gratuita per offerte scarpe scontate dal 40%">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${base}/assets/archivio-scarpe-social.jpg">
<meta name="theme-color" content="#fcfbf4">
<script type="application/ld+json">${jsonLd(structuredData)}</script>
<style>body{margin:0;background:#141414;color:#f5f5f0;font-family:system-ui,sans-serif}main{max-width:900px;margin:auto;padding:24px 16px 48px}a{color:#c8f31d}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px}.card{background:#1e1e1e;border:1px solid #383838;border-radius:16px;padding:12px;color:#f5f5f0;text-decoration:none}.card img{width:100%;height:140px;object-fit:contain;background:#fff;border-radius:10px}.price{font-size:1.15rem;font-weight:800}.was{color:#bdbdb2;text-decoration:line-through;font-weight:600;margin-right:6px}.badge{background:#c8f31d;color:#141414;border-radius:999px;padding:2px 8px;font-weight:800;font-size:.8rem}small{color:#bdbdb2}.back{display:inline-flex;align-items:center;gap:8px;background:#c8f31d;color:#141414;font-weight:800;text-decoration:none;border-radius:999px;padding:10px 18px;font-size:1.05rem;margin-bottom:14px}</style>
</head><body><main>${body}
<p><small>Catalogo aggiornato il ${esc(updatedLabel)}. Archivio Scarpe è un'app gratuita. Solo offerte disponibili di siti italiani, con foto e sconto verificato di almeno il 40%. Prezzi e disponibilità possono cambiare sul sito del rivenditore. Pubblicità · link affiliati: se acquisti dai link potremmo ricevere una commissione, senza costi aggiuntivi per te.</small></p>
</main></body></html>
`;

const deepLink = (p, campaign) =>
  `${base}/?utm_source=google&utm_campaign=${encodeURIComponent(campaign)}&offerta=${encodeURIComponent(offerKey(p))}#promozioni-tutte`;
const topItems = items => [...items].sort((a, b) => discount(b) - discount(a)).slice(0, 24);
const cards = (items, campaign) => `<div class="grid">${topItems(items).map(p => `<a class="card" href="${esc(deepLink(p, campaign))}"><img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" decoding="async" width="300" height="140">
<p><span class="badge">−${Math.floor(discount(p))}%</span></p><p>${esc(p.name)}</p>
<p class="price">${num(p.originalPrice) > num(p.price) ? `<s class="was">${euro(p.originalPrice)}</s>` : ''}${euro(p.price)}</p><small>${esc(p.merchant)}${p.size ? ' · ' + esc(p.size) : ''}</small></a>`).join('')}</div>`;
const collectionData = ({ title, description, canonical, items, campaign }) => ({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'CollectionPage', '@id': `${canonical}#pagina`, url: canonical,
      name: title, description, inLanguage: 'it-IT', dateModified: updatedAt,
      isPartOf: { '@id': `${base}/#sito` },
      breadcrumb: { '@id': `${canonical}#breadcrumb` },
      mainEntity: { '@id': `${canonical}#offerte` }
    },
    {
      '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Archivio Scarpe', item: `${base}/` },
        { '@type': 'ListItem', position: 2, name: 'Offerte scarpe', item: `${base}/offerte/` },
        { '@type': 'ListItem', position: 3, name: title, item: canonical }
      ]
    },
    {
      '@type': 'ItemList', '@id': `${canonical}#offerte`,
      numberOfItems: items.length,
      itemListElement: topItems(items).map((p, i) => ({
        '@type': 'ListItem', position: i + 1, name: p.name,
        url: deepLink(p, campaign), image: p.image
      }))
    }
  ]
});

const urls = [
  { loc: `${base}/`, lastmod: updatedDate },
  { loc: `${base}/offerte/`, lastmod: updatedDate }
];
const generatedDirs = [];

const indexTitle = 'Offerte scarpe scontate dal 40% per marca e modello — Archivio Scarpe';
const indexDescription = `Offerte scarpe verificate con sconto di almeno il 40%, divise per marca, categoria e modello. Catalogo aggiornato il ${updatedLabel}. App gratuita.`;
fs.writeFileSync(path.join(outDir, 'index.html'), page({
  title: indexTitle,
  description: indexDescription,
  canonical: `${base}/offerte/`,
  structuredData: {
    '@context': 'https://schema.org', '@type': 'CollectionPage',
    '@id': `${base}/offerte/#pagina`, url: `${base}/offerte/`,
    name: indexTitle, description: indexDescription, inLanguage: 'it-IT',
    dateModified: updatedAt, isPartOf: { '@id': `${base}/#sito` }
  },
  body: `<p><a class="back" href="../" aria-label="Torna indietro all'app Archivio Scarpe">← Indietro</a></p>
<h1>Offerte scarpe scontate dal 40%</h1>
<p>App gratuita: fotografa e archivia le tue scarpe, evita i doppioni e trova offerte verificate con sconto di almeno il 40%. Catalogo aggiornato il ${esc(updatedLabel)}.</p>
<h2>Categorie e modelli</h2><ul>${collections.map(c =>
    `<li><a href="./${c.key}/">${esc(c.title)}</a> — ${c.items.length} offerte</li>`).join('')}</ul>
<h2>Marche</h2><ul>${brands.map(([key, b]) =>
    `<li><a href="./${key}/">${esc(b.name)}</a> — ${b.items.length} offerte</li>`).join('')}</ul>`
}));

function writeCollection(key, title, items, campaign, intro) {
  const dir = path.join(outDir, key);
  fs.mkdirSync(dir, { recursive: true });
  generatedDirs.push(key);
  const canonical = `${base}/offerte/${key}/`;
  const description = `${items.length} offerte ${title.toLowerCase()} disponibili in siti italiani, sconto verificato di almeno il 40%. Catalogo aggiornato il ${updatedLabel}. App gratuita.`;
  urls.push({ loc: canonical, lastmod: updatedDate });
  fs.writeFileSync(path.join(dir, 'index.html'), page({
    title: `${title} −40% e oltre — Archivio Scarpe`,
    description,
    canonical,
    structuredData: collectionData({ title, description, canonical, items, campaign }),
    body: `<p><a class="back" href="../" aria-label="Torna indietro a tutte le offerte">← Indietro</a></p>
<h1>${esc(title)}</h1>
<p>${esc(intro)} ${items.length} offerte verificate con sconto di almeno il 40%, aggiornate il ${esc(updatedLabel)}. Apri una scarpa nell'app gratuita Archivio Scarpe.</p>
${cards(items, campaign)}`
  }));
}

for (const c of collections) {
  writeCollection(c.key, c.title, c.items, `raccolta-${c.key}`,
    'Selezione dal catalogo italiano di Archivio Scarpe.');
}
for (const [key, brand] of brands) {
  writeCollection(key, `Scarpe ${brand.name} in offerta`, brand.items, `marca-${key}`,
    `Offerte ${brand.name} da rivenditori italiani.`);
}

urls.push(
  { loc: `${base}/privacy.html`, lastmod: '2026-12-15' },
  { loc: `${base}/cookie.html`, lastmod: '2026-12-15' }
);
fs.writeFileSync(path.join(outDir, '.seo-manifest.json'), JSON.stringify({
  generatedAt: updatedAt, directories: generatedDirs.sort()
}, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    urls.map(u => `<url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`);
/* Su GitHub Pages il robots.txt della sottocartella non è quello letto dai
   motori (vale solo la radice del dominio): resta come documentazione e per
   un futuro dominio proprio. Admin e pagina-ponte hanno comunque noindex. */
fs.writeFileSync(path.join(root, 'robots.txt'),
  'User-agent: *\nAllow: /\nDisallow: /archivioscarpe/admin/\nDisallow: /archivioscarpe/vai.html\nSitemap: https://davimarz.github.io/archivioscarpe/sitemap.xml\n');
console.log(`Pagine SEO generate: ${brands.length} marche + ${collections.length} raccolte (${products.length} prodotti in catalogo)`);
