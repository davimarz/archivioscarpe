/* Archivio Scarpe — nove migliorie 2026-12-11. Nessuna chiave nel codice. */
(function (root) {
  'use strict';
  const normalize = value => String(value || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const slug = value => normalize(value).replace(/\s+/g, '-') || 'marca';
  const price = value => { const n = Number(String(value ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
  const offerKey = product => [product?.merchant, product?.gtin || product?.model || product?.name, product?.color, product?.size].map(normalize).join('|');
  const shareUrl = (product, base) => {
    const url = new URL(base || 'https://davimarz.github.io/archivioscarpe/');
    url.searchParams.set('utm_source', 'share'); url.searchParams.set('utm_campaign', 'offerta');
    url.searchParams.set('offerta', offerKey(product)); url.hash = 'promozioni-tutte'; return url.href;
  };
  const tokens = value => new Set(normalize(value).split(' ').filter(w => w.length > 2 && !['scarpe','scarpa','uomo','donna','sneakers','running','the','and'].includes(w)));
  function similarShoe(product, archive) {
    const brand = normalize(product?.brand);
    const offerTokens = tokens([product?.name, product?.model, product?.color].join(' '));
    let best = null;
    for (const shoe of archive || []) {
      if (!shoe || shoe.demo) continue;
      if (brand && normalize(shoe.brand) !== brand) continue;
      const shoeTokens = tokens([shoe.model, Array.isArray(shoe.colors) ? shoe.colors.join(' ') : shoe.colors].join(' '));
      const shared = [...shoeTokens].filter(w => offerTokens.has(w));
      const score = shared.length + (brand ? 1 : 0);
      if (shared.length >= 2 && (!best || score > best.score)) best = { shoe, score, shared };
    }
    return best;
  }
  function priceDrops(favorites, products) {
    const byKey = new Map((products || []).map(p => [offerKey(p), p]));
    return Object.values(favorites || {}).flatMap(fav => {
      const now = byKey.get(fav.key); if (!now) return [];
      const current = price(now.price), before = price(fav.price);
      return current < before ? [{ ...fav, currentPrice: current, previousPrice: before, product: now }] : [];
    });
  }
  const aiProviders = {
    auto: { label: 'Automatico, senza chiave', keyName: '', cost: 'Gratuito entro i limiti giornalieri: la foto va al servizio Archivio Scarpe, nessuna chiave per te', needsKey: false },
    gemini: { label: 'Gemini', keyName: 'gemini_api_key', cost: 'Gratuito entro i limiti Google AI Studio', needsKey: true },
    openai: { label: 'OpenAI', keyName: 'openai_api_key', cost: 'A consumo sul tuo account OpenAI', needsKey: true },
    claude: { label: 'Claude', keyName: 'claude_api_key', cost: 'A consumo sul tuo account Anthropic', needsKey: true },
    device: { label: 'Sul telefono, senza chiave', keyName: '', cost: 'Gratuito: OCR, colori e confronto foto sul dispositivo', needsKey: false },
    manual: { label: 'Manuale, senza AI', keyName: '', cost: 'Gratuito: compili tu marca e modello', needsKey: false }
  };
  function parseAiJson(text) {
    const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { return JSON.parse(cleaned); } catch {
      const a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}');
      if (a < 0 || b <= a) throw new Error('Risposta AI non valida');
      return JSON.parse(cleaned.slice(a, b + 1));
    }
  }
  const api = { normalize, slug, price, offerKey, shareUrl, similarShoe, priceDrops, aiProviders, parseAiJson };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ArchivioMigliorie = api;
})(typeof window !== 'undefined' ? window : globalThis);

// Guida semplice in home
function openSimpleGuide(){var g=document.getElementById('simpleGuide');if(!g)return;g.hidden=false;var c=g.querySelector('.simple-guide-close');if(c)c.focus();}
function closeSimpleGuide(){var g=document.getElementById('simpleGuide');if(!g)return;g.hidden=true;var b=document.getElementById('usageGuideButton');if(b)b.focus();}
if(typeof document!=='undefined')document.addEventListener('keydown',function(e){if(e.key==='Escape')closeSimpleGuide();});
if(typeof document!=='undefined')document.addEventListener('click',function(e){if(e.target&&e.target.id==='simpleGuide')closeSimpleGuide();});
