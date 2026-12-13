    const lastAppEvent = new Map();
    (async () => { // data-awin-import
      const normalize = value => String(value || '').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
      const numericPrice = product => {
        const raw = String(product.price || '').replace(/[^\d,.]/g, '');
        const decimal = raw.lastIndexOf(',') > raw.lastIndexOf('.')
          ? raw.replace(/\./g, '').replace(',', '.')
          : raw.replace(/,/g, '');
        const value = Number(decimal);
        return Number.isFinite(value) && value > 0 ? value : Infinity;
      };
      // Prezzi promozionali: il solo prezzo attuale non dimostra uno sconto.
      const readMoney = value => {
        if (value === null || value === undefined || String(value).trim() === '') return NaN;
        const raw = String(value).replace(/[^\d,.]/g, '');
        if (!raw) return NaN;
        const lastComma = raw.lastIndexOf(',');
        const lastDot = raw.lastIndexOf('.');
        let normalized;
        if (lastComma >= 0 && lastDot >= 0) {
          normalized = lastComma > lastDot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
        } else if (lastComma >= 0) {
          normalized = raw.replace(',', '.');
        } else {
          normalized = raw;
        }
        const parsed = Number(normalized);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : NaN;
      };
      const originalPriceOf = product => {
        const fields = ['originalPrice', 'original_price', 'priceOriginal', 'price_original',
          'oldPrice', 'old_price', 'previousPrice', 'previous_price', 'regularPrice',
          'regular_price', 'retailPrice', 'retail_price', 'rrp', 'listPrice', 'list_price',
          'product_price_old', 'product_price_original', 'priceBeforeDiscount', 'price_before_discount'];
        for (const field of fields) {
          const value = readMoney(product[field]);
          if (Number.isFinite(value)) return value;
        }
        return NaN;
      };
      const discountFor = product => {
        const current = numericPrice(product);
        const original = originalPriceOf(product);
        if (!Number.isFinite(current) || !Number.isFinite(original) || original <= current) return null;
        const exactPercent = (original - current) / original * 100;
        const percent = Math.round(exactPercent);
        return exactPercent >= 40 - 1e-9 && exactPercent <= 99 ? { original, current, percent } : null;
      };
      const compareOfferPriority = (a, b) =>
        (discountFor(b)?.percent || 0) - (discountFor(a)?.percent || 0);
      const euroFormatter = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
      const formatEuro = amount => euroFormatter.format(amount);
      const disabledMerchants = new Set(['voghion global', 'goicon global']);
      const bands = { low: [], mid: [], high: [] };
      // Caricamento a blocchi tramite indice: la home scarica solo i primi
      // blocchi per il banner; aprendo Promozioni le prime offerte compaiono
      // appena arrivano abbastanza blocchi, il resto continua in sottofondo.
      const catalog = awinCatalog.openIndexedAwinCatalog(
        './catalogo-awin.json', './catalogo-awin-indice.json');
      function cheapestMerchantOffers(products) {
        const groups = new Map();
        const sharedVariants = new Map();
        const find = group => {
          while (group.parent) {
            if (group.parent.parent) group.parent = group.parent.parent;
            group = group.parent;
          }
          return group;
        };
        const entries = products.map(product => {
          const merchant = normalize(product.merchant);
          const brand = normalize(product.brand);
          const color = normalize(product.color);
          const size = String(product.size || '').trim();
          const title = normalize(size && product.name.toLowerCase().endsWith(size.toLowerCase())
            ? product.name.slice(0, -size.length) : product.name);
          // A retailer typically reuses the same photo and title for all sizes of a colorway.
          const localKey = JSON.stringify([merchant, brand, title, color, product.image]);
          let group = groups.get(localKey);
          if (!group) {
            group = { parent: null, cheapest: null };
            groups.set(localKey, group);
          }
          const gtin = String(product.gtin || '').trim();
          const keys = [];
          if (/^\d{8,14}$/.test(gtin)) keys.push('gtin:' + gtin.padStart(14, '0'));
          if (brand && color && title) keys.push(JSON.stringify([brand, title, color]));
          for (const key of keys) {
            const other = sharedVariants.get(key);
            if (other) {
              const root = find(group);
              const target = find(other);
              if (root !== target) root.parent = target;
            } else {
              sharedVariants.set(key, group);
            }
          }
          return { product, merchant, group, price: numericPrice(product) };
        });
        for (const entry of entries) {
          const group = find(entry.group);
          const best = group.cheapest;
          if (!best || entry.price < best.price ||
              (entry.price === best.price && entry.merchant < best.merchant)) group.cheapest = entry;
        }
        return entries.filter(entry => entry.merchant === find(entry.group).cheapest.merchant)
          .map(entry => entry.product);
      }

      const seen = new Set();
      const sizeCache = new Map();
      const sizeOptions = new Set();
      const randomOrder = new WeakMap();
      const discountedOffers = new WeakSet();
      let nextBlock;
      function readNextBlock(keys) {
        if (!nextBlock) {
          nextBlock = catalog.next(keys).then(items => {
            const eligible = items.filter(product => {
              if (!product || typeof product.name !== 'string' || typeof product.merchant !== 'string' ||
                  !/^https:\/\//i.test(product.url) || !/^https:\/\//i.test(product.image) ||
                  disabledMerchants.has(normalize(product.merchant)) ||
                  !window.isCatalogFootwear(product.name, product.footwear === true ? 'calzature' : '')) return false;
              return Boolean(discountFor(product));
            });
            for (const product of cheapestMerchantOffers(eligible).sort((a, b) => numericPrice(a) - numericPrice(b))) {
              const amount = numericPrice(product);
              const sizes = promotionSizes(product.size);
              const size = sizes.join('|') || product.size;
              const productKeys = awinCatalog.promotionProductKeys(product).map(key => JSON.stringify([normalize(product.merchant), key, normalize(product.color), size]));
              if (productKeys.some(key => seen.has(key))) continue;
              productKeys.forEach(key => seen.add(key));
              sizes.forEach(key => sizeOptions.add(key));
              randomOrder.set(product, Math.random());
              if (discountFor(product)) discountedOffers.add(product);
              bands[amount < 50 ? 'low' : amount <= 150 ? 'mid' : 'high'].push(product);
            }
          }).finally(() => { nextBlock = null; });
        }
        return nextBlock;
      }
      async function readUntil(ready, keys) {
        while (!ready(catalog.ended(keys)) && !catalog.ended(keys)) await readNextBlock(keys);
      }

      const slot = document.getElementById('cisalfaProducts');
      if (!slot) return;
      let discountedBannerPool = [];
      let bannerProducts = [];
      let pageCount = 0;
      const bannerProduct = index => bannerProducts[(index % pageCount + pageCount) % pageCount];
      let page = 0;
      function offerPhotoBounds(pixels, width, height) {
        let left = width, right = -1, top = height, bottom = -1;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            if (pixels[i + 3] < 16 || Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >= 403) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        }

        if (right < left || bottom < top) return null;
        const inset = Math.max(2, Math.ceil(Math.max(right - left + 1, bottom - top + 1) * 0.04));
        const cropLeft = Math.max(0, left - inset);
        const cropTop = Math.max(0, top - inset);
        const cropWidth = Math.min(width, right + 1 + inset) - cropLeft;
        const cropHeight = Math.min(height, bottom + 1 + inset) - cropTop;
        if (cropWidth < width * 0.18 || cropHeight < height * 0.18 ||
            (cropWidth >= width * 0.9 && cropHeight >= height * 0.9)) return null;
        return { x: cropLeft, y: cropTop, width: cropWidth, height: cropHeight };
      }

      async function trimOfferPhoto(img, photoFrame) {
        if (!img.isConnected || !img.naturalWidth || !img.naturalHeight) return;
        const source = new Image();
        source.crossOrigin = 'anonymous';
        source.src = img.currentSrc || img.src;
        try {
          await source.decode();
          if (!img.isConnected) return;
          const scale = Math.min(1, 640 / Math.max(source.naturalWidth, source.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          // Sample the original perimeter before cropping so letterboxing blends into the photo.
          const edgeColors = new Map();
          let samples = 0;
          for (let step = 0; step < 32; step++) {
            const x = Math.round(step * (pixels.width - 1) / 31);
            const y = Math.round(step * (pixels.height - 1) / 31);
            for (const offset of [x, (pixels.height - 1) * pixels.width + x, y * pixels.width, y * pixels.width + pixels.width - 1]) {
              samples++;
              const i = offset * 4;
              const [r, g, b, alpha] = pixels.data.subarray(i, i + 4);
              if (alpha < 250 || Math.min(r, g, b) < 225 || Math.max(r, g, b) - Math.min(r, g, b) > 14) continue;
              const bucket = [r, g, b].map(channel => Math.floor(channel / 4)).join(',');
              const color = edgeColors.get(bucket) || { count: 0, r: 0, g: 0, b: 0 };
              color.count++;
              color.r += r;
              color.g += g;
              color.b += b;
              edgeColors.set(bucket, color);
            }
          }
          const background = [...edgeColors.values()].sort((a, b) => b.count - a.count)[0];
          if (background && background.count >= samples / 2) {
            const rgb = [background.r, background.g, background.b].map(total => Math.round(total / background.count));
            photoFrame.style.backgroundColor = `rgb(${rgb.join(', ')})`;
          }
          const crop = offerPhotoBounds(pixels.data, pixels.width, pixels.height);
          if (!crop) return;

          const thumbnail = document.createElement('canvas');
          thumbnail.width = crop.width;
          thumbnail.height = crop.height;
          const output = thumbnail.getContext('2d');
          if (!output) return;
          output.drawImage(canvas, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
          img.src = thumbnail.toDataURL('image/webp', 0.9);
        } catch {
          // Merchants can disallow access to image pixels. Keep their original.
        }
      }

      const safeOfferUrl = value => {
        try {
          const url = new URL(value);
          return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
        } catch { return ''; }
      };
      const createCard = (product, showAction = false, availability, priorityIndex = Infinity) => {
        const card = document.createElement('a');
        card.href = safeOfferUrl(product.url) || '#';
        if (card.href !== '#') {
          const affiliateUrl = new URL(card.href);
          if (['www.awin1.com', 'awin1.com'].includes(affiliateUrl.hostname) &&
              (affiliateUrl.searchParams.get('a') === '3150312' || affiliateUrl.searchParams.get('awinaffid') === '3150312')) {
            affiliateUrl.searchParams.set('clickref6', 'archivioscarpe');
            // Provenienza normalizzata (utm_source=tt -> tiktok, con
            // tt-organic/tt-paid come campagna): prima tt veniva perso e
            // Awin non riceveva il canale. Se la pagina è stata ricaricata
            // senza parametri UTM, si riusa l'attribuzione di sessione.
            let attribution = awinCatalog.trafficAttribution(location.search);
            if (!attribution.channel) {
              try {
                attribution = awinCatalog.parseStoredAttribution(
                  sessionStorage.getItem('archivio-scarpe-traffic-source'));
              } catch {}
            }
            if (attribution.channel) affiliateUrl.searchParams.set('clickref4', attribution.channel);
            if (attribution.campaign) affiliateUrl.searchParams.set('clickref5', attribution.campaign);
            card.href = affiliateUrl.href;
          }
        }
        card.dataset.productUrl = product.url;
        card.dataset.merchant = String(product.merchant || '').slice(0, 120);
        card.dataset.productId = String(product.gtin || product.model || product.name || '').slice(0, 120);
        card.dataset.productName = String(product.name || '').slice(0, 240);
        card.target = '_blank';
        card.rel = 'sponsored noopener noreferrer';
        card.className = 'cisalfa-product-card';
        const photoFrame = document.createElement('div');
        photoFrame.className = 'product-photo-frame';
        const img = document.createElement('img');
        img.src = safeOfferUrl(product.image);
        img.referrerPolicy = 'no-referrer';
        img.alt = '';
        img.loading = (!showAction || priorityIndex < 4) ? 'eager' : 'lazy';
        img.decoding = 'async';
        img.width = 600; img.height = 600; img.fetchPriority = (!showAction || priorityIndex < 4) ? 'high' : 'low';
        img.addEventListener('load', () => { void trimOfferPhoto(img, photoFrame); }, { once: true });
        img.addEventListener('error', () => {
          const placeholder = document.createElement('div');
          placeholder.className = 'h-full grid place-items-center p-2 text-center text-xs text-slate-600';
          placeholder.textContent = 'Foto non disponibile';
          img.replaceWith(placeholder);
        }, { once: true });
        const name = document.createElement('span');
        name.className = 'cisalfa-product-name';
        name.textContent = product.name;
        const price = document.createElement('strong');
        price.className = 'cisalfa-product-price';
        price.textContent = product.price + ' €';
        const merchant = document.createElement('span');
        merchant.className = 'text-[10px] font-semibold';
        merchant.textContent = product.merchant;
        // data-awin-variant-note
        const details = [];
        if (availability) {
          details.push('Colori a listino: ' + (availability.colors.join(', ') || 'non indicati'));
          details.push('Taglie a listino: ' + (availability.sizes.join(', ') || 'non indicate'));
          details.push('Verifica colori e taglie sul sito del negozio.');
        } else {
          if (product.color) details.push('Colore: ' + product.color);
          if (product.size) details.push('Taglia: ' + product.size);
        }
        const options = [];
        if (!availability && product.colorCount > 1) options.push(product.colorCount + ' colori');
        if (!availability && product.sizeCount > 1) options.push(product.sizeCount + ' taglie');
        const offer = discountFor(product);
        const discountBadge = document.createElement('span');
        discountBadge.className = 'awin-discount-badge';
        if (offer) discountBadge.textContent = '−' + offer.percent + '%';
        const previous = document.createElement('del');
        previous.className = 'awin-original-price';
        if (offer) {
          previous.textContent = formatEuro(offer.original) + (product.originalPriceEstimated ? ' (stimato)' : '');
        }
        price.textContent = formatEuro(offer ? offer.current : numericPrice(product));
        photoFrame.append(img);
        card.append(photoFrame, merchant);
        if (offer) {
          card.classList.add('has-verified-discount');
          discountBadge.setAttribute('aria-label', 'Sconto del ' + offer.percent + ' per cento');
          card.append(discountBadge);
        }
        card.append(name);
        const prices = document.createElement('div');
        prices.className = 'offer-prices';
        if (offer) prices.append(previous);
        prices.append(price);
        card.append(prices);
        if (details.length || options.length) {
          const note = document.createElement('small');
          note.className = 'text-[11px] offer-details';
          note.textContent = [...details, options.length ? options.join(' e ') + ' nel listino' : ''].filter(Boolean).join(' · ');
          card.append(note);
        }
        if (showAction) {
          const key = ArchivioMigliorie.offerKey(product);
          if (deepOfferKey && key === deepOfferKey) card.classList.add('deep-offer');
          const similar = ArchivioMigliorie.similarShoe(product, typeof shoes !== 'undefined' ? shoes : []);
          if (similar) { const b=document.createElement('span'); b.className='similar-badge';
            b.textContent='⚠️ Ce l’hai già simile: '+[similar.shoe.brand,similar.shoe.model].filter(Boolean).join(' ')+'. Valuta un’alternativa diversa.'; card.append(b); }
          const drop = ArchivioMigliorie.priceDrops(readFavorites(), [product])[0];
          if (drop) { const b=document.createElement('span'); b.className='price-drop-badge';
            b.textContent='♥ Prezzo sceso: '+formatEuro(drop.previousPrice)+' → '+formatEuro(drop.currentPrice); card.append(b); }
          const tools=document.createElement('span'); tools.className='offer-tools';
          const fav=document.createElement('span'); fav.className='offer-tool'; fav.setAttribute('role','button'); fav.tabIndex=0;
          const paintFav=()=>{const on=Boolean(readFavorites()[key]);fav.textContent=on?'♥':'♡';fav.setAttribute('aria-pressed',String(on));fav.setAttribute('aria-label',on?'Togli dai preferiti':'Aggiungi ai preferiti')};
          paintFav();
          const toggleFav=e=>{e.preventDefault();e.stopPropagation();const all=readFavorites();
            if(all[key])delete all[key];else all[key]={key,name:product.name||'',brand:product.brand||'',merchant:product.merchant||'',price:numericPrice(product),savedAt:new Date().toISOString()};
            writeFavorites(all);paintFav();showToast(all[key]?'Aggiunta ai preferiti: avviso se scende al rinnovo delle 06:00.':'Rimossa dai preferiti.');};
          fav.addEventListener('click',toggleFav);
          fav.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleFav(e)}});
          const share=document.createElement('span'); share.className='offer-tool'; share.setAttribute('role','button'); share.tabIndex=0;
          share.textContent='↗'; share.setAttribute('aria-label','Condividi offerta');
          const doShare=async e=>{e.preventDefault();e.stopPropagation();
            const url=ArchivioMigliorie.shareUrl(product,location.href);
            const text='Guarda questa offerta: '+[product.brand,product.name].filter(Boolean).join(' ')+' a '+formatEuro(numericPrice(product))+' da '+product.merchant+'. App gratuita Archivio Scarpe: '+url;
            try{if(navigator.share)await navigator.share({title:'Offerta Archivio Scarpe',text,url});
              else window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank','noopener,noreferrer');}
            catch(err){if(err?.name!=='AbortError'){await navigator.clipboard?.writeText(text);showToast('Link offerta copiato.')}}};
          share.addEventListener('click',doShare);
          share.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')doShare(e)});
          tools.append(fav,share); card.append(tools);
          card.setAttribute('aria-label', product.name + ' · ' + formatEuro(numericPrice(product)) + ' · ' + product.merchant);
        }
        return card;
      };
      const render = () => {
        const slide = index => {
          const group = document.createElement('div');
          group.className = 'banner-slide';
          group.append(createCard(bannerProduct(index)));
          return group;
        };
        slot.replaceChildren(...Array.from({ length: pageCount === 1 ? 1 : 3 }, (_, offset) => slide(page + offset)));
      };
      let touchStart;
      let rotationPaused = false;
      let slideAnimation = null;
      const canRotate = () => !rotationPaused && pageCount > 1 && !document.hidden &&
        slot.getClientRects().length;
      const scheduleRotation = () => {
        if (!canRotate()) {
          slideAnimation?.pause();
          return;
        }
        if (slideAnimation) {
          slideAnimation.play();
          return;
        }
        slideAnimation = slot.animate(
          [{ transform: 'translateX(0)' }, { transform: 'translateX(-33.333333%)' }],
          { duration: 3000, easing: 'linear', fill: 'forwards' }
        );
        slideAnimation.onfinish = () => {
          const finished = slideAnimation;
          slideAnimation = null;
          finished?.cancel();
          page = (page + 1) % pageCount;
          render();
          scheduleRotation();
        };
      };
      const moveBanner = direction => {
        if (pageCount < 2) return;
        slideAnimation?.cancel();
        slideAnimation = null;
        page = (page + direction + pageCount) % pageCount;
        render();
        scheduleRotation();
      };
      slot.addEventListener('keydown', event => {
        if (event.target !== slot || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        moveBanner(event.key === 'ArrowRight' ? 1 : -1);
      });
      slot.addEventListener('touchstart', event => {
        touchStart = event.touches.length === 1 ? event.touches[0] : null;
        scheduleRotation();
      }, { passive: true });
      slot.addEventListener('touchcancel', () => { touchStart = null; scheduleRotation(); });
      slot.addEventListener('touchend', event => {
        const start = touchStart;
        touchStart = null;
        const end = event.changedTouches[0];
        if (!start || !end || start.identifier !== end.identifier || event.touches.length) {
          scheduleRotation();
          return;
        }
        const dx = end.clientX - start.clientX;
        const dy = end.clientY - start.clientY;
        if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          event.preventDefault();
          moveBanner(dx < 0 ? 1 : -1);
        } else scheduleRotation();
      }, { passive: false });
      slot.addEventListener('focusin', scheduleRotation);
      slot.addEventListener('focusout', () => requestAnimationFrame(scheduleRotation));
      document.addEventListener('visibilitychange', scheduleRotation);
      document.addEventListener('archive-open', refreshBanner);
      let bannerShown = false;
      function refreshBanner() {
        if (!discountedBannerPool.length) return;
        bannerShown = true;
        slideAnimation?.cancel();
        slideAnimation = null;
        const lower = awinCatalog.shuffleProducts(discountedBannerPool.filter(product => numericPrice(product) < 50));
        const upper = awinCatalog.shuffleProducts(discountedBannerPool.filter(product => numericPrice(product) >= 50));
        const pairs = Math.min(lower.length, upper.length, 12);
        bannerProducts = pairs
          ? lower.slice(0, pairs).flatMap((product, index) => [product, upper[index]])
          : (lower.length ? lower : upper).slice(0, 24);
        pageCount = bannerProducts.length;
        page = 0;
        render();
        slot.closest('aside').classList.remove('hidden');
        if (rotationButton) rotationButton.hidden = pageCount < 2;
        scheduleRotation();
      }
      // Banner home: bastano poche offerte scontate, non tutto il catalogo.
      // Al massimo 4 blocchi; il resto si carica solo aprendo Promozioni.
      (async () => {
        for (let block = 0; block < 4 && !catalog.ended(); block++) {
          await readNextBlock();
          const discounted = [...bands.low, ...bands.mid, ...bands.high].filter(discountFor);
          if (!bannerShown && discounted.length >= 2) { discountedBannerPool = discounted; refreshBanner(); }
          if (discounted.length >= 24) break;
        }
        discountedBannerPool = [...bands.low, ...bands.mid, ...bands.high].filter(discountFor);
        if (!bannerShown) refreshBanner();
      })().catch(() => { if (!bannerShown) slot.closest('aside').classList.add('hidden'); });

      const grid = document.getElementById('promotionsGrid');
      const status = document.getElementById('promotionsStatus');
      const more = document.getElementById('promotionsMore');
      const pageNavs = [document.getElementById('promotionsPages')];
      const brandSelect = document.getElementById('promotionsBrand');
      const sortSelect = document.getElementById('promotionsSort');
      const searchInput = document.getElementById('promotionsSearch');
      const sizeSelect = document.getElementById('promotionsSize');
      const foreignSizes = document.getElementById('promotionsForeignSizes');
      const typeSelect = document.getElementById('promotionsType');
      const audienceSelect = document.getElementById('promotionsAudience');
      const resetButton = document.getElementById('promotionsReset');
      const brandAliases = new Map([
        ['hoka one one', 'hoka'], ['hey dude', 'heydude'], ['birkestock', 'birkenstock']
      ]);
      const brandLabels = new Map([
        ['hoka', 'HOKA'], ['heydude', 'HEYDUDE'], ['birkenstock', 'Birkenstock']
      ]);
      const canonicalBrand = value => {
        const key = normalize(value);
        return brandAliases.get(key) || key;
      };
      const promotionType = product => {
        const title = normalize(product.name);
        if (/\b(sneaker|sneakers|scarpe da ginnastica)\b/.test(title)) return 'Sneakers';
        if (/\b(running|corsa|trail)\b/.test(title)) return 'Running';
        if (/\b(stival\w*|boot\w*|anfibio\w*)\b/.test(title)) return 'Stivali e stivaletti';
        if (/\b(sandal\w*|ciabatt\w*|infradit\w*)\b/.test(title)) return 'Sandali e ciabatte';
        if (/\b(mocassin\w*|loafer\w*)\b/.test(title)) return 'Mocassini';
        if (/\b(decollet\w*|pump\w*|tacchi)\b/.test(title)) return 'Scarpe con tacco';
        return '';
      };
      const promotionAudience = product => {
        const title = normalize(product.name);
        if (/\bunisex\b/.test(title)) return 'Unisex';
        if (/\b(bambin\w*|kids|junior)\b/.test(title)) return 'Bambini';
        if (/\b(donna|women|woman|femminile)\b/.test(title)) return 'Donna';
        if (/\b(uomo|men|man|maschile)\b/.test(title)) return 'Uomo';
        return '';
      };
      function updateSelect(select, labelId, entries, defaultText) {
        const selected = select.value;
        select.replaceChildren(new Option(defaultText, ''), ...entries.map(entry => new Option(entry, entry)));
        select.value = entries.includes(selected) ? selected : '';
        document.getElementById(labelId).hidden = entries.length === 0;
      }
      const filterDialog = document.getElementById('promotionsFilterDialog');
      const filterOpen = document.getElementById('promotionsFilterOpen');
      const applyButton = document.getElementById('promotionsApply');
      const relaxButton = document.getElementById('promotionsRelax');
      const priceSelect = document.getElementById('promotionsPrice');
      const discountInputs = [...document.querySelectorAll('.promotion-discount-bands input[type="checkbox"]')];
      const selectedDiscountBands = () => discountInputs.filter(input => input.checked).map(input => input.value);
      const setDiscountBands = bands => discountInputs.forEach(input => { input.checked = Array.isArray(bands) && bands.includes(input.value); });
      const inDiscountBands = (product, bands) => { if (!bands?.length) return true; const percent = discountFor(product)?.percent; if (!percent) return false; return bands.some(band => band === 'oltre' ? percent >= 70 : percent >= Number(band) && percent < Number(band) + 10); };
      // Domande iniziali: il click su taglia/per chi/tipologia/marca apre un
      // popup di selezione. Ogni scelta è facoltativa: la prima opzione
      // ("Tutte/Tutti") azzera la selezione, e chiudere senza scegliere
      // lascia tutto com'è. Le <select> restano la fonte dello stato.
      const questionDialog = document.getElementById('promotionsQuestionDialog');
      const questionTitle = document.getElementById('promotionsQuestionTitle');
      const questionOptions = document.getElementById('promotionsQuestionOptions');
      const questionSearch = document.getElementById('promotionsQuestionSearch');
      const questionSearchLabel = document.getElementById('promotionsQuestionSearchLabel');
      const questionButtons = [...document.querySelectorAll('[data-question-target]')];
      const questionTitles = {
        promotionsSize: 'Che misura cerchi?',
        promotionsAudience: 'Per chi sono?',
        promotionsType: 'Che tipo di scarpa?',
        promotionsBrand: 'Quale marca?'
      };
      let activeQuestionSelect = null;
      function syncQuestionButtons() {
        for (const button of questionButtons) {
          const select = document.getElementById(button.dataset.questionTarget);
          const option = select.selectedOptions[0];
          button.querySelector('.promotion-question-value').textContent = select.value && option ? option.textContent : '';
          button.classList.toggle('is-selected', Boolean(select.value));
        }
      }
      function renderQuestionOptions() {
        const query = normalize(questionSearch.value);
        const fragment = document.createDocumentFragment();
        let shown = 0;
        const addOption = option => {
          if (query && !normalize(option.textContent).includes(query)) return;
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'promotion-question-option';
          button.textContent = option.textContent;
          button.setAttribute('aria-pressed', String(option.value === activeQuestionSelect.value));
          button.addEventListener('click', () => {
            activeQuestionSelect.value = option.value;
            syncQuestionButtons();
            questionDialog.close();
            activeQuestionSelect.dispatchEvent(new Event('change', { bubbles: true }));
          });
          fragment.append(button);
          shown++;
        };
        for (const child of activeQuestionSelect.children) {
          if (child.tagName === 'OPTGROUP') {
            const before = shown;
            const groupFragment = document.createDocumentFragment();
            const heading = document.createElement('p');
            heading.className = 'promotion-question-group';
            heading.textContent = child.label;
            groupFragment.append(heading);
            const optionsBefore = fragment.childNodes.length;
            for (const option of child.children) addOption(option);
            if (shown > before) {
              // Inserisci l'intestazione del gruppo prima delle sue opzioni.
              const groupOptions = [...fragment.childNodes].slice(optionsBefore);
              groupOptions.forEach(node => groupFragment.append(node));
              fragment.append(groupFragment);
            }
          } else addOption(child);
        }
        if (!shown) {
          const empty = document.createElement('p');
          empty.className = 'promotion-question-empty';
          empty.textContent = 'Nessuna opzione trovata.';
          fragment.append(empty);
        }
        questionOptions.replaceChildren(fragment);
      }
      function openQuestionPopup(select) {
        activeQuestionSelect = select;
        questionTitle.textContent = questionTitles[select.id] || 'Scegli';
        questionSearch.value = '';
        questionSearchLabel.hidden = select.options.length <= 12;
        renderQuestionOptions();
        questionDialog.showModal();
        (questionSearchLabel.hidden
          ? questionOptions.querySelector('[aria-pressed="true"]') || questionOptions.querySelector('button')
          : questionSearch)?.focus({ preventScroll: true });
      }
      questionButtons.forEach(button => button.addEventListener('click', () =>
        openQuestionPopup(document.getElementById(button.dataset.questionTarget))));
      document.getElementById('promotionsQuestionClose').addEventListener('click', () => questionDialog.close());
      questionSearch.addEventListener('input', renderQuestionOptions);
      questionDialog.addEventListener('click', event => {
        const rect = questionDialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) questionDialog.close();
      });
      const filterSelects = [sizeSelect, brandSelect, priceSelect, typeSelect, audienceSelect, sortSelect];
      let draftSnapshot;
      const readFilters = () => filterSelects.map(select => select.value).concat([selectedDiscountBands()], foreignSizes.checked);
      function restoreFilters(values) {
        foreignSizes.checked = Boolean(values[7]);
        renderSizeOptions();
        filterSelects.forEach((select, index) => { select.value = values[index]; });
        setDiscountBands(values[6]);
      }
      let promotionLoad = 0;
      const PROMOTIONS_PAGE_SIZE = 50;
      let visiblePromotions = PROMOTIONS_PAGE_SIZE;
      let currentPromotionPage = 1;
      let promotionsReady = false;
      const FILTERS_KEY='archivio-scarpe-filtri-offerte-v1', FAVORITES_KEY='archivio-scarpe-preferiti-v1';
      let favoritesOnly=false;
      let deepOfferKey='';
      try{deepOfferKey=new URLSearchParams(location.search).get('offerta')||''}catch{}
      function readFavorites(){try{return JSON.parse(localStorage.getItem(FAVORITES_KEY)||'{}')}catch{return{}}}
      function writeFavorites(v){try{localStorage.setItem(FAVORITES_KEY,JSON.stringify(v))}catch{}}
      function announcePriceDrops(){
        const all=[...bands.low,...bands.mid,...bands.high];
        const drops=ArchivioMigliorie.priceDrops(readFavorites(),all);
        const box=document.getElementById('favoritesAlert');if(!box)return;
        box.hidden=!drops.length;
        if(drops.length)box.textContent='♥ Calo prezzo dopo il rinnovo delle 06:00: '+drops.map(d=>(d.brand+' '+d.name).trim()+' '+formatEuro(d.previousPrice)+' → '+formatEuro(d.currentPrice)).join(' · ');
      }
      function promotionSizes(value) {
        if (sizeCache.has(value)) return sizeCache.get(value);
        const raw = String(value ?? '').toUpperCase().trim()
          .replace(/([½⅓⅔¼¾])/g, fraction => ' ' + ({ '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4' })[fraction])
          .replace(/\s+/g, ' ');
        const sizes = new Set();
        const add = (system, text) => {
          const parts = text.match(/^(\d+(?:[.,]\d+)?)(?:\s+(1\/2|[12]\/3|[13]\/4))?([CYK]?)$/);
          if (!parts) return;
          let number = Number(parts[1].replace(',', '.'));
          let fraction = parts[2];
          if (fraction && !fraction.endsWith('/3')) {
            const [numerator, denominator] = fraction.split('/').map(Number);
            number += numerator / denominator;
            fraction = '';
          }
          if (system === 'EU' && (parts[3] || number < 15 || number > 55)) return;
          sizes.add(system + ' ' + number + (fraction ? ' ' + fraction : '') + parts[3]);
        };
        const systems = [...raw.matchAll(/\b(EUR?|IT|UK|US|BRASIL|BR|JP|CM)\b/g)];
        if (!systems.length && /^[\d., /-]+$/.test(raw)) {
          const parts = raw.split(/\s*[-–]\s*|(?<=\d{2})\/(?=\d{2}\b)/);
          parts.forEach(part => add('EU', part));
        }
        systems.forEach((match, index) => {
          const system = /^(EU|EUR|IT)$/.test(match[0]) ? 'EU' : match[0];
          if (!['EU', 'UK', 'US'].includes(system)) return;
          const end = systems[index + 1]?.index ?? raw.length;
          const label = raw.slice(match.index + match[0].length, end).replace(/^[\s:]+|[\s/–-]+$/g, '');
          label.split(/\s*[-–]\s*|(?<=\d{2})\/(?=\d{2}\b)/).forEach(part => add(system, part));
        });
        const keys = [...sizes];
        sizeCache.set(value, keys);
        return keys;
      }
      function renderSizeOptions() {
        const selected = sizeSelect.value;
        const groups = ['EU', ...(foreignSizes.checked ? ['UK', 'US'] : [])].flatMap(system => {
          const group = document.createElement('optgroup');
          group.label = system;
          const options = [...sizeOptions].filter(key => key.startsWith(system + ' '));
          const numeric = key => {
            const [, number, fraction] = key.split(' ');
            return parseFloat(number) + (fraction ? Number(fraction[0]) / Number(fraction[2]) : 0);
          };
          options.sort((a, b) => numeric(a) - numeric(b) || a.localeCompare(b));
          if (!options.length) return [];
          group.append(...options.map(key => new Option(
            (system === 'EU' ? '' : system + ' ') + key.slice(3).replace('.', ',').replace(' 1/3', '⅓').replace(' 2/3', '⅔'), key
          )));
          return [group];
        });
        sizeSelect.replaceChildren(new Option('Tutte le taglie', ''), ...groups);
        sizeSelect.value = [...sizeSelect.options].some(option => option.value === selected) ? selected : '';
        document.getElementById('promotionsSizeLabel').hidden = !groups.length;
      }
      const modelKeys = new WeakMap();
      const promotionAvailability = new Map();
      function promotionModelKey(product) {
        if (modelKeys.has(product)) return modelKeys.get(product);
        const size = String(product.size || '').trim();
        const name = size && product.name.toLowerCase().endsWith(size.toLowerCase())
          ? product.name.slice(0, -size.length) : product.name;
        const brand = canonicalBrand(product.brand);
        const audience = promotionAudience(product);
        const parts = name.split(/\s+[-–—|]\s+/);
        const colors = new Set(normalize(product.color).split(' ').filter(Boolean));
        const lastPart = normalize(parts.at(-1));
        if (parts.length > 1 && (lastPart === normalize(product.color) ||
            /^(nero|bianco|beige|rosa|lilla|blu|verde|giallo|grigio|rosso|arancio|marrone|color mix)$/.test(lastPart))) parts.pop();
        const words = normalize(parts.join(' ')).split(' ');
        const title = words.filter(word => !colors.has(word) &&
          !/^(scarpa|scarpe|running|corsa|donna|uomo|women|men|taglia)$/.test(word)).join(' ')
          .replace(/\b(nova)\s+(blast)\b/g, '$1$2');
        const model = /\basics\s+novablast\s+\d+\b/.test(title) && audience
          ? title.match(/\basics\s+novablast\s+\d+(?:\s+(?:gtx|lite show|rise shine))?/)[0]
          : title;
        const key = JSON.stringify([brand, audience, model || product.url]);
        modelKeys.set(product, key);
        return key;
      }
      function indexPromotionAvailability(products) {
        const groups = new Map();
        for (const product of products) {
          const key = promotionModelKey(product);
          if (!groups.has(key)) groups.set(key, { colors: new Map(), sizes: new Set() });
          const group = groups.get(key);
          if (product.color) group.colors.set(normalize(product.color), product.color);
          for (const size of promotionSizes(product.size)) group.sizes.add(size);
        }
        const compare = new Intl.Collator('it', { numeric: true }).compare;
        for (const [key, group] of groups) {
          promotionAvailability.set(key, {
            colors: [...group.colors.values()].sort(compare),
            sizes: [...group.sizes].sort((a, b) => {
              const [systemA, numberA, fractionA = '0/1'] = a.split(' ');
              const [systemB, numberB, fractionB = '0/1'] = b.split(' ');
              const numeric = (number, fraction) => parseFloat(number) + Number(fraction[0]) / Number(fraction[2]);
              return compare(systemA, systemB) || numeric(numberA, fractionA) - numeric(numberB, fractionB) || compare(a, b);
            }).map(size => size.replace(/^EU /, '').replace('.', ',').replace(' 1/3', '⅓').replace(' 2/3', '⅔'))
          });
        }
      }
      function promotionPool(preview = false) {
        const [size, brand, price, type, audience, sort, discountBands] = !preview && draftSnapshot ? draftSnapshot : readFilters();
        const keys = price === 'all' ? ['low', 'mid', 'high'] : [price];
        const query = normalize(searchInput.value).split(' ').filter(Boolean);
        const matching = keys.flatMap(key => bands[key]).filter(product => {
          const searchable = normalize([product.name, product.brand, product.model, product.color].join(' '));
          return (!brand || canonicalBrand(product.brand) === brand) &&
            (!size || promotionSizes(product.size).includes(size)) &&
            (!type || promotionType(product) === type) &&
            (!audience || promotionAudience(product) === audience) &&
            inDiscountBands(product, discountBands) &&
            (!favoritesOnly || readFavorites()[ArchivioMigliorie.offerKey(product)]) &&
            query.every(word => searchable.includes(word));
        });
        const representatives = new Map();
        for (const product of matching) {
          const key = promotionModelKey(product);
          const current = representatives.get(key);
          if (!current || numericPrice(product) < numericPrice(current) ||
              (numericPrice(product) === numericPrice(current) && compareOfferPriority(product, current) < 0)) {
            representatives.set(key, product);
          }
        }
        const products = [...representatives.values()];
        if (preview) return products;
        if (sort === 'random') {
          return products.sort((a, b) => Number(discountedOffers.has(b)) - Number(discountedOffers.has(a)) || randomOrder.get(a) - randomOrder.get(b));
        }
        if (sort === 'discount') {
          return products.sort((a, b) => compareOfferPriority(a, b) || numericPrice(a) - numericPrice(b));
        }
        if (sort === 'price-asc') return products.sort((a, b) => numericPrice(a) - numericPrice(b));
        if (sort === 'price-desc') return products.sort((a, b) => numericPrice(b) - numericPrice(a));
        return products;
      }
      function populatePromotionFilters() {
        const products = Object.values(bands).flat();
        indexPromotionAvailability(products);
        const names = new Map();
        for (const product of products) {
          const key = canonicalBrand(product.brand);
          if (!key || names.has(key)) continue;
          names.set(key, brandLabels.get(key) || String(product.brand).trim());
        }
        const selected = brandSelect.value;
        brandSelect.replaceChildren(new Option('Tutte le marche', ''),
          ...[...names].sort((a, b) => a[1].localeCompare(b[1], 'it', { sensitivity: 'base' }))
            .map(([key, name]) => new Option(name, key)));
        brandSelect.value = names.has(selected) ? selected : '';
        const values = field => [...new Set(products.map(field).filter(Boolean))].sort((a, b) =>
          a.localeCompare(b, 'it', { numeric: true, sensitivity: 'base' }));
        renderSizeOptions();
        updateSelect(typeSelect, 'promotionsTypeLabel', values(promotionType), 'Tutte le tipologie');
        updateSelect(audienceSelect, 'promotionsAudienceLabel', ['Uomo', 'Donna', 'Bambini', 'Unisex'].filter(audience => products.some(product => promotionAudience(product) === audience)), 'Tutti');
      }
      function renderPageNavigation(total) {
        const loadedPages = Math.ceil(Math.min(visiblePromotions, total) / PROMOTIONS_PAGE_SIZE);
        const totalPages = Math.ceil(total / PROMOTIONS_PAGE_SIZE);
        for (const nav of pageNavs) {
          nav.hidden = loadedPages < 2;
          nav.replaceChildren();
          if (loadedPages < 2) continue;
          const summary = document.createElement('span');
          summary.className = 'page-summary';
          summary.textContent = 'Pagina ' + currentPromotionPage + ' di ' + totalPages + ' · ' + loadedPages + ' caricate';
          nav.append(summary);
          const pages = new Set([1, loadedPages, currentPromotionPage - 1, currentPromotionPage,
            currentPromotionPage + 1].filter(page => page >= 1 && page <= loadedPages));
          let previous = 0;
          for (const page of [...pages].sort((x, y) => x - y)) {
            if (previous && page - previous > 1) {
              const gap = document.createElement('span');
              gap.textContent = '…';
              gap.setAttribute('aria-hidden', 'true');
              nav.append(gap);
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = String(page);
            button.setAttribute('aria-label', 'Vai alla pagina ' + page);
            if (page === currentPromotionPage) button.setAttribute('aria-current', 'page');
            button.addEventListener('click', () => {
              currentPromotionPage = page;
              renderPageNavigation(total);
              nav.querySelector('[aria-current=page]')?.focus({ preventScroll: true });
              grid.querySelector('[data-page-start="' + page + '"]')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
            });
            nav.append(button);
            previous = page;
          }
        }
      }
      let previousPromotionState;
      try { previousPromotionState = JSON.parse(sessionStorage.getItem('promotion-state-v2')); } catch {}
      function rememberPromotions() {
        try{localStorage.setItem(FILTERS_KEY,JSON.stringify({filters:[searchInput,brandSelect,sizeSelect,typeSelect,audienceSelect,sortSelect].map(i=>i.value),discountBands:selectedDiscountBands(),foreignSizes:foreignSizes.checked,favoritesOnly}))}catch{}
        if (!promotionsReady || document.getElementById('view-promotions').classList.contains('hidden')) return;
        try {
          sessionStorage.setItem('promotion-state-v2', JSON.stringify({
            hash: location.hash, filters: [searchInput, brandSelect, sizeSelect, typeSelect, audienceSelect, sortSelect].map(input => input.value),
            discountBands: (draftSnapshot || readFilters())[6], foreignSizes: (draftSnapshot || readFilters())[7], visible: visiblePromotions, page: currentPromotionPage, scroll: window.scrollY
          }));
        } catch {}
      }
      window.addEventListener('pagehide', rememberPromotions);
      grid.addEventListener('click', rememberPromotions);
      grid.addEventListener('auxclick', rememberPromotions);
      function renderPromotions(append = false) {
        const products = promotionPool();
        if (deepOfferKey) {
          const exact=[...bands.low,...bands.mid,...bands.high].find(p=>ArchivioMigliorie.offerKey(p)===deepOfferKey);
          if (exact && !products.some(p=>ArchivioMigliorie.offerKey(p)===deepOfferKey)) products.unshift(exact);
        }
        currentPromotionPage = Math.max(1, Math.min(currentPromotionPage, Math.ceil(Math.min(visiblePromotions, products.length) / PROMOTIONS_PAGE_SIZE)));
        const shown = products.slice(0, visiblePromotions);
        if (!append || grid.children.length > shown.length) grid.replaceChildren();
        const fragment = document.createDocumentFragment();
        for (let index = grid.children.length; index < shown.length; index++) {
          const card = createCard(shown[index], true, promotionAvailability.get(promotionModelKey(shown[index])), index);
          if (index % PROMOTIONS_PAGE_SIZE === 0) card.dataset.pageStart = String(Math.floor(index / PROMOTIONS_PAGE_SIZE) + 1);
          fragment.append(card);
        }
        grid.append(fragment);
        const [size, brand, price, type, audience, , discountBands] = draftSnapshot || readFilters();
        const count = [size, brand, price !== 'all', type, audience, discountBands?.length].filter(Boolean).length;
        filterOpen.textContent = count ? 'Filtri · ' + count : 'Filtri';
        status.textContent = shown.length
          ? shown.length + ' prodotti su ' + products.length
          : 'Nessuna offerta corrisponde a questi filtri.';
        relaxButton.hidden = Boolean(shown.length) || !(size || count || searchInput.value.trim());
        relaxButton.textContent = size ? 'Rimuovi taglia ' + size.replace('.', ',') : 'Azzera la ricerca e i filtri';
        rememberPromotions();
        syncQuestionButtons();
        renderPageNavigation(products.length);
        more.classList.toggle('hidden', shown.length >= products.length);
        more.textContent = 'Mostra altri prodotti';
        if (deepOfferKey) { const t=grid.querySelector('.deep-offer'); if(t){t.scrollIntoView({behavior:'smooth',block:'center'});deepOfferKey='';} }
        more.disabled = false;
      }
      async function preparePromotions() {
        const current = ++promotionLoad;
        status.textContent = 'Caricamento delle promozioni…';
        if(!grid.children.length)grid.replaceChildren(...Array.from({length:4},()=>{const d=document.createElement('div');d.className='offer-skeleton';return d}));
        more.disabled = true;
        try {
          const loadedCount = () => bands.low.length + bands.mid.length + bands.high.length;
          await readUntil(ended => ended || loadedCount() >= 72);
          if (current !== promotionLoad) return;
          const complete = catalog.ended();
          promotionsReady = true;
          if (complete) populatePromotionFilters();
          filterOpen.disabled = !complete;
          const saved = previousPromotionState;
          previousPromotionState = null;
          const restore = saved?.hash === location.hash && Array.isArray(saved.filters);
          if (restore) {
            foreignSizes.checked = saved.foreignSizes === true;
            renderSizeOptions();
            [searchInput, brandSelect, sizeSelect, typeSelect, audienceSelect, sortSelect].forEach((input, index) => {
              const value = saved.filters[index];
              if (typeof value === 'string' && (!input.options || [...input.options].some(option => option.value === value))) input.value = value;
            });
            if (Array.isArray(saved.discountBands)) setDiscountBands(saved.discountBands);
            visiblePromotions = Math.max(PROMOTIONS_PAGE_SIZE, Math.min(300, Number(saved.visible) || PROMOTIONS_PAGE_SIZE));
            currentPromotionPage = Math.min(Math.ceil(visiblePromotions / PROMOTIONS_PAGE_SIZE), Math.max(1, Number(saved.page) || 1));
          }
          if (!restore) {
            try{const savedFilters=JSON.parse(localStorage.getItem(FILTERS_KEY)||'null');
              if(savedFilters){foreignSizes.checked=savedFilters.foreignSizes===true;renderSizeOptions();
                [searchInput,brandSelect,sizeSelect,typeSelect,audienceSelect,sortSelect].forEach((input,i)=>{const v=savedFilters.filters?.[i];
                  if(typeof v==='string'&&(!input.options||[...input.options].some(o=>o.value===v)))input.value=v;});
                setDiscountBands(savedFilters.discountBands);favoritesOnly=savedFilters.favoritesOnly===true;}
            }catch{}
            const mine=typeof personalSize==='function'?personalSize():'';
            if(mine){const wanted='EU '+mine.replace(',','.');
              if([...sizeSelect.options].some(o=>o.value===wanted))sizeSelect.value=wanted;}
            const fb=document.getElementById('favoritesOnly');if(fb)fb.setAttribute('aria-pressed',String(favoritesOnly));
          }
          if (deepOfferKey && ![...bands.low,...bands.mid,...bands.high].some(p=>ArchivioMigliorie.offerKey(p)===deepOfferKey) && complete)
            status.textContent='Questa offerta non è più nel catalogo di oggi.';
          announcePriceDrops();
          renderPromotions();
          if (restore) requestAnimationFrame(() => window.scrollTo({ top: Number(saved.scroll) || 0, behavior: 'instant' }));
          if (!complete) {
            status.textContent += ' · Caricamento delle altre offerte…';
            await readUntil(ended => ended);
            if (current !== promotionLoad) return;
            populatePromotionFilters();
            filterOpen.disabled = false;
            announcePriceDrops();
            grid.replaceChildren();
            renderPromotions();
          }
        } catch (error) {
          if (current !== promotionLoad) return;
          status.textContent = error.message.startsWith('Catalogo cambiato') ? error.message : 'Catalogo temporaneamente non disponibile.';
          more.textContent = 'Riprova';
          more.classList.remove('hidden');
          more.disabled = false;
        }
      }
      function selectPromotionBand() {
        visiblePromotions = PROMOTIONS_PAGE_SIZE;
        currentPromotionPage = 1;
        if (promotionsReady) renderPromotions();
        else void preparePromotions();
      }
      function openPromotions() {
        if (promotionsReady) renderPromotions();
        else void preparePromotions();
      }
      function changePromotionBand(band) {
        priceSelect.value = band === 'discounted' ? 'all' : band;
        setDiscountBands(band === 'discounted' ? ['40','50','60','oltre'] : []);
        promotionScroll = 0;
        if (!document.getElementById('view-promotions').classList.contains('hidden')) selectPromotionBand();
      }
      function updatePreview() {
        const count = promotionPool(true).length;
        applyButton.textContent = count === 1 ? 'Mostra 1 risultato' : 'Mostra ' + count + ' risultati';
      }
      filterOpen.addEventListener('click', () => {
        draftSnapshot = readFilters();
        updatePreview();
        filterDialog.showModal();
      });
      function dismissFilters() {
        if (draftSnapshot) restoreFilters(draftSnapshot);
        draftSnapshot = null;
        filterDialog.close();
      }
      document.getElementById('promotionsFilterClose').addEventListener('click', dismissFilters);
      filterDialog.addEventListener('cancel', event => {
        event.preventDefault();
        dismissFilters();
      });
      foreignSizes.addEventListener('change', renderSizeOptions);
      sortSelect.addEventListener('change', () => { draftSnapshot = null; selectPromotionBand(); });
      // Domande iniziali (misura, sesso, tipologia, marca, sconto): si applicano subito.
      [sizeSelect, audienceSelect, typeSelect, brandSelect, ...discountInputs].forEach(input =>
        input.addEventListener('change', () => { draftSnapshot = null; selectPromotionBand(); }));
      filterDialog.addEventListener('change', updatePreview);
      function resetFilters() {
        restoreFilters(['', '', 'all', '', '', 'discount', []]);
        syncQuestionButtons();
      }
      resetButton.addEventListener('click', () => {
        resetFilters();
        updatePreview();
      });
      function applyFilters() {
        const band = priceSelect.value;
        history.replaceState(null, '', awinCatalog.promotionRoutes[band]);
        promotionScroll = 0;
        selectPromotionBand();
        status.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      applyButton.addEventListener('click', () => {
        draftSnapshot = null;
        filterDialog.close();
        applyFilters();
      });
      relaxButton.addEventListener('click', () => {
        if (sizeSelect.value) sizeSelect.value = '';
        else { searchInput.value = ''; resetFilters(); }
        applyFilters();
      });
      let searchTimer;
      searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(selectPromotionBand, 120);
      });
      more.addEventListener('click', () => {
        if (!promotionsReady) { void preparePromotions(); return; }
        visiblePromotions += PROMOTIONS_PAGE_SIZE;
        currentPromotionPage = Math.ceil(Math.min(visiblePromotions, promotionPool().length) / PROMOTIONS_PAGE_SIZE);
        renderPromotions(true);
        rememberPromotions();
      });
      fetch('./catalogo-awin-report.json', { cache: 'no-store' }).then(response => response.ok ? response.json() : null)
        .then(report => {
          if (!report?.updatedAt) return;
          const date = new Date(report.updatedAt);
          if (!Number.isNaN(date.getTime())) document.getElementById('promotionsUpdated').textContent =
            'Listino aggiornato il ' + new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeZone: 'Europe/Rome' }).format(date) + ' · Prezzi rilevati nei listini';
        }).catch(() => {});
      document.addEventListener('promotions-open', openPromotions);
      function openAddress() {
        if (questionDialog.open) questionDialog.close();
        if (filterDialog.open) dismissFilters();
        const band = awinCatalog.promotionBandFromHash(location.hash);
        if (band) {
          changePromotionBand(band);
          switchTab('promotions', false);
        } else if (!document.getElementById('view-promotions').classList.contains('hidden')) {
          switchTab('archive', false);
        }
      }
      const favoritesButton=document.getElementById('favoritesOnly');
      if(favoritesButton)favoritesButton.addEventListener('click',()=>{
        favoritesOnly=!favoritesOnly;favoritesButton.setAttribute('aria-pressed',String(favoritesOnly));
        visiblePromotions=PROMOTIONS_PAGE_SIZE;currentPromotionPage=1;rememberPromotions();renderPromotions();});
      document.addEventListener('personal-size-changed',e=>{
        const wanted=e.detail.size?'EU '+e.detail.size.replace(',','.'):'';
        if([...sizeSelect.options].some(o=>o.value===wanted))sizeSelect.value=wanted;syncQuestionButtons();});
      window.addEventListener('popstate', openAddress);
      window.addEventListener('hashchange', openAddress);
      openAddress();
    })();

    function appSessionId() {
      const key = 'archivio-scarpe-session';
      try {
        let id = sessionStorage.getItem(key);
        if (!/^[a-f0-9-]{36}$/.test(id || '')) {
          id = crypto.randomUUID();
          sessionStorage.setItem(key, id);
        }
        return id;
      } catch { return crypto.randomUUID(); }
    }
    const analyticsSessionId = appSessionId();
    function recordAppEvent(event_type, dimension, campaign = '', details = {}) {
      if (location.hostname.endsWith('.chatgpt.site') || navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;
      const key = event_type + ':' + dimension;
      const now = Date.now();
      if (now - (lastAppEvent.get(key) ?? 0) < 1200) return;
      lastAppEvent.set(key, now);
      fetch('https://psjnqiqobidvyljrzjuh.supabase.co/rest/v1/app_events', {
        method: 'POST',
        headers: { apikey: 'sb_publishable_GEV4zSghYUbUbpQeEpeySg__rbHWeZ5', 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ event_type, dimension, session_id: analyticsSessionId,
          ...(campaign && { campaign }), ...details }),
        keepalive: true,
        credentials: 'omit',
        referrerPolicy: 'no-referrer'
      }).catch(() => {});
    }

    (() => {
      let referrerHost = '';
      try { if (document.referrer) referrerHost = new URL(document.referrer).hostname; } catch {}
      const params = new URLSearchParams(location.search);
      const source = (params.get('utm_source') || '').trim();
      const clickId = params.has('ttclid') || params.has('tik_tok_click_id');
      const channels = [
        ['instagram', /^(instagram|ig)$/i, /(?:^|\.)instagram\.com$/i],
        ['facebook', /^(facebook|fb|meta)$/i, /(?:^|\.)(facebook|fb)\.com$/i],
        ['threads', /^threads?$/i, /(?:^|\.)threads\.(net|com)$/i],
        ['whatsapp', /^(whatsapp|wa)$/i, /(?:^|\.)whatsapp\.com$/i],
        ['tiktok', /^(tiktok|tik_tok|tt)$/i, /(?:^|\.)(tiktok\.com|tiktokv\.com|tiktokcdn\.com)$/i],
      ];
      const fromTelegram = /^telegram$/i.test(source);
      const taggedChannel = channels.find(([, pattern]) => pattern.test(source))?.[0];
      const referringChannel = channels.find(([, , pattern]) => pattern.test(referrerHost))?.[0];
      let channel = taggedChannel || (clickId ? 'tiktok' : referringChannel) || 'other';
      let campaign = fromTelegram ? 'telegram' : channel !== 'other' ? awinCatalog.instagramCampaign(params.get('utm_campaign')) : '';
      if (channel === 'tiktok') {
        const medium = (params.get('utm_medium') || '').trim().toLowerCase();
        const paid = clickId || /^(paid[_-]?social|paid|cpc|cpm|ppc)$/.test(medium);
        const organic = /^(organic[_-]?social|organic)$/.test(medium);
        if (paid || organic) campaign = (paid ? 'tt-paid-' : 'tt-organic-') + (campaign || 'generale').slice(0, 37);
      }
      // Canale e campagna insieme in sessione: un ricaricamento senza
      // parametri UTM non deve perdere ig-reel-prova / tt-organic ecc.
      try {
        const attributionKey = 'archivio-scarpe-traffic-source';
        if (fromTelegram) {
          channel = 'other';
          sessionStorage.removeItem(attributionKey);
        } else if (channel !== 'other') {
          sessionStorage.setItem(attributionKey, JSON.stringify({ channel, campaign }));
        } else {
          const stored = awinCatalog.parseStoredAttribution(sessionStorage.getItem(attributionKey));
          if (stored.channel) {
            channel = stored.channel;
            campaign = stored.campaign;
          }
        }
      } catch {}
      recordAppEvent('visit', channel, campaign);
      const recordAffiliateClick = link => recordAppEvent('affiliate_click', 'awin', campaign, {
        source: channel,
        ...(link.dataset.merchant && link.dataset.productId && link.dataset.productName ? {
          merchant: link.dataset.merchant,
          product_id: link.dataset.productId,
          product_name: link.dataset.productName,
        } : {})
      });
      document.addEventListener('click', event => {
        const link = event.target.closest('a[rel~="sponsored"]');
        if (link) recordAffiliateClick(link);
      });
      document.addEventListener('auxclick', event => {
        const link = event.target.closest('a[rel~="sponsored"]');
        if (event.button === 1 && link) recordAffiliateClick(link);
      });
    })();
