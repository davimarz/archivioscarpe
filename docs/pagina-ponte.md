# Pagina-ponte per i clic diretti social (`vai.html`)

Dal 15 dicembre 2026 i link prodotto dei social possono passare dalla
pagina-ponte di Archivio Scarpe invece di andare dritti ad Awin: così ogni
clic diretto viene registrato (canale, fascia, prodotto) e in admin si può
confrontare 07:35 / 14:00 / 20:00. Il redirect al rivenditore è rapido
(massimo ~700 ms) e avviene anche se il tracking fallisce.

## Formato esatto del link

```
https://davimarz.github.io/archivioscarpe/vai.html?canale=<canale>&fascia=<fascia>&data=<AAAAMMGG>&prodotto=<slug>&rivenditore=<nome>&destinazione=<URL-Awin-codificato>
```

| Parametro | Valori | Note |
|---|---|---|
| `canale` | `tiktok`, `ig-reel`, `ig-reel-prova`, `ig-storia`, `threads`, `facebook`, `whatsapp` | formato/canale esatto della pubblicazione |
| `fascia` | `0735`, `1400`, `2000` | fascia oraria del pacchetto |
| `data` | `AAAAMMGG` | data di pubblicazione, es. `20261215` |
| `prodotto` | slug breve minuscolo, max 24 caratteri | es. `jordan-1-mid` |
| `rivenditore` | nome del negozio | es. `OneStreet`, `Cisalfa Sport` (codificare gli spazi `%20`) |
| `destinazione` | URL Awin del prodotto, **codificato per intero** con `encodeURIComponent` | deve essere `https://www.awin1.com/cread.php?...&awinaffid=3150312&ued=...` oppure `https://www.awin1.com/pclick.php?p=...&a=3150312&m=...` |

La pagina imposta da sola `clickref=<canale>-<data>-<fascia>-prodotto`
(formato storico, nell'URL Awin e come `campaign` dell'evento registrato):
**non** aggiungere `clickref` a mano nella destinazione. Lo slug del
prodotto viene registrato nell'evento (`product_id`), non nel clickref.

## Esempio completo

Destinazione Awin (dal catalogo):
`https://www.awin1.com/cread.php?awinmid=128805&awinaffid=3150312&ued=https%3A%2F%2Fonestreet.it%2Fproducts%2F...`

Link da pubblicare (WhatsApp, fascia 14:00, 15/12/2026):

```
https://davimarz.github.io/archivioscarpe/vai.html?canale=whatsapp&fascia=1400&data=20261215&prodotto=jordan-1-mid&rivenditore=OneStreet&destinazione=https%3A%2F%2Fwww.awin1.com%2Fcread.php%3Fawinmid%3D128805%26awinaffid%3D3150312%26ued%3Dhttps%253A%252F%252Fonestreet.it%252Fproducts%252F...
```

In JavaScript: `'https://davimarz.github.io/archivioscarpe/vai.html?canale=' + canale +
'&fascia=' + fascia + '&data=' + data + '&prodotto=' + slug +
'&rivenditore=' + encodeURIComponent(rivenditore) +
'&destinazione=' + encodeURIComponent(urlAwinCatalogo)`.

## Sicurezza (anti open-redirect)

La pagina reindirizza **solo** se la destinazione è HTTPS su
`www.awin1.com`/`awin1.com`, percorso `/cread.php` o `/pclick.php`, con
`awinaffid`/`a` = `3150312`. Canale, fascia e data devono essere nei valori
sopra. In ogni altro caso non reindirizza da nessuna parte e mostra solo il
link all'app gratuita.

## Cosa viene registrato

Un evento `affiliate_click` nella tabella Supabase esistente `app_events`:
`source` = canale normalizzato (`ig-*` → `instagram`), `campaign` = clickref,
`merchant` = rivenditore, `product_id`/`product_name` = slug prodotto,
`session_id` = identificativo anonimo casuale di sessione. Nessun nome,
email o URL completo. Con Do Not Track / Global Privacy Control attivi
l'evento non viene registrato e il redirect avviene subito. Vedi
`privacy.html`.
