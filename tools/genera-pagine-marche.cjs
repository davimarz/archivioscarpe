#!/usr/bin/env node
/* Genera pagine statiche per marca (SEO) dal catalogo Awin già filtrato:
   solo scarpe disponibili, siti italiani, con foto, sconto verificato ≥40%. */
const fs = require('node:fs');
const path = require('node:path');
const { slug, offerKey } = require('../assets/migliorie.js');
const root = path.join(__dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalogo-awin.json'), 'utf8'));
const products = Array.isArray(catalog) ? catalog : catalog.products || catalog.offers || [];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
const euro = v => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(num(v));
const discount = p => { const now = num(p.price), before = num(p.originalPrice);
  return before > now && now > 0 ? (1 - now / before) * 100 : 0; };
const byBrand = new Map();
for (const p of products) {
  if (!p.brand || !p.image || !(discount(p) >= 40)) continue;
  const key = slug(p.brand);
  if (!byBrand.has(key)) byBrand.set(key, { name: String(p.brand).trim(), items: [] });
  byBrand.get(key).items.push(p);
}
const brands = [...byBrand.entries()].filter(([, b]) => b.items.length >= 30)
  .sort((a, b) => b[1].items.length - a[1].items.length).slice(0, 30);
const outDir = path.join(root, 'offerte');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const page = (title, description, canonical, body) => `<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<style>body{margin:0;background:#141414;color:#f5f5f0;font-family:system-ui,sans-serif}main{max-width:900px;margin:auto;padding:24px 16px 48px}a{color:#c8f31d}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px}.card{background:#1e1e1e;border:1px solid #383838;border-radius:16px;padding:12px;color:#f5f5f0;text-decoration:none}.card img{width:100%;height:140px;object-fit:contain;background:#fff;border-radius:10px}.price{font-size:1.15rem;font-weight:800}.was{color:#bdbdb2;text-decoration:line-through;font-weight:600;margin-right:6px}.badge{background:#c8f31d;color:#141414;border-radius:999px;padding:2px 8px;font-weight:800;font-size:.8rem}small{color:#bdbdb2}.back{display:inline-flex;align-items:center;gap:8px;background:#c8f31d;color:#141414;font-weight:800;text-decoration:none;border-radius:999px;padding:10px 18px;font-size:1.05rem;margin-bottom:14px}</style>
</head><body><main>${body}
<p><small>Archivio Scarpe è un'app gratuita. Solo offerte disponibili di siti italiani, con foto e sconto verificato di almeno il 40%. Se acquisti dai link potremmo ricevere una commissione, senza costi aggiuntivi per te.</small></p>
</main></body></html>
`;
const urls = ['https://davimarz.github.io/archivioscarpe/', 'https://davimarz.github.io/archivioscarpe/offerte/'];
fs.writeFileSync(path.join(outDir, 'index.html'), page(
  'Offerte scarpe per marca — Archivio Scarpe, app gratuita',
  'Offerte scarpe verificate con sconto di almeno il 40%, divise per marca. App gratuita.',
  urls[1],
  `<p><a class="back" href="../" aria-label="Torna indietro all'app Archivio Scarpe">← Indietro</a></p><h1>Offerte scarpe per marca</h1><p>App gratuita: fotografa e archivia le tue scarpe, evita i doppioni e trova offerte verificate ≥40%.</p><ul>${
    brands.map(([key, b]) => `<li><a href="./${key}/">${esc(b.name)}</a> — ${b.items.length} offerte</li>`).join('')}</ul>`));
for (const [key, brand] of brands) {
  const dir = path.join(outDir, key);
  fs.mkdirSync(dir, { recursive: true });
  const top = [...brand.items].sort((a, b) => discount(b) - discount(a)).slice(0, 24);
  const canonical = `https://davimarz.github.io/archivioscarpe/offerte/${key}/`;
  urls.push(canonical);
  fs.writeFileSync(path.join(dir, 'index.html'), page(
    `Scarpe ${brand.name} in offerta −40% e oltre — Archivio Scarpe`,
    `${brand.items.length} scarpe ${brand.name} disponibili in siti italiani con sconto verificato di almeno il 40%. App gratuita.`,
    canonical,
    `<p><a class="back" href="../" aria-label="Torna indietro a tutte le marche">← Indietro</a></p><h1>Scarpe ${esc(brand.name)} in offerta</h1>
<p>${brand.items.length} offerte verificate con sconto di almeno il 40%. Apri una scarpa nell'app gratuita Archivio Scarpe.</p>
<div class="grid">${top.map(p => {
      const deep = `https://davimarz.github.io/archivioscarpe/?utm_source=google&utm_campaign=marca-${key}&offerta=${encodeURIComponent(offerKey(p))}#promozioni-tutte`;
      return `<a class="card" href="${esc(deep)}"><img src="${esc(p.image)}" alt="" loading="lazy" width="300" height="140">
<p><span class="badge">−${Math.floor(discount(p))}%</span></p><p>${esc(p.name)}</p>
<p class="price">${num(p.originalPrice)>num(p.price)?`<s class="was">${euro(p.originalPrice)}</s>`:''}${euro(p.price)}</p><small>${esc(p.merchant)}${p.size ? ' · ' + esc(p.size) : ''}</small></a>`;
    }).join('')}</div>`));
}
fs.writeFileSync(path.join(root, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    urls.map(u => `<url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(root, 'robots.txt'),
  'User-agent: *\nAllow: /\nDisallow: /admin/\nSitemap: https://davimarz.github.io/archivioscarpe/sitemap.xml\n');
console.log(`Pagine marca generate: ${brands.length} (${products.length} prodotti in catalogo)`);
