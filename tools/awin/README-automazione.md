# Automazione Awin Archivio Scarpe

Stato al 2026-12-10: chiavi inserite da Davide come segreti GitHub Actions
(`AWIN_API_TOKEN`, scadenza **2027-03-10** — rinnovarlo prima di quella data —
e `AWIN_DATAFEED_API_KEY`). Publisher ID: 3150312 (non segreto).
Le chiavi non vanno mai in chat, nel codice o nei log.

## Aggiornamento listini (workflow `aggiorna-catalogo.yml`)

- **Quando:** ogni mattina circa alle 05:30 Europe/Rome (doppio cron UTC con
  guardia sull'ora locale). Lancio manuale da GitHub → Actions → *Aggiorna
  catalogo Awin* → *Run workflow*: modalità **prova** (default: genera e
  confronta, non pubblica nulla) oppure **pubblica**. Dire a Vera "aggiorna i
  listini" = lancio manuale in modalità pubblica dopo l'attivazione.
- **Cosa scarica:** programmi joined via Publisher API (Bearer) + lista feed
  ufficiale; solo feed di advertiser joined, in italiano e regione italiana.
  I feed Enhanced (ID `F...`) si scaricano dalla stessa lista in CSV gzip.
- **Filtri fissi (importatore esistente):** solo calzature disponibili, sconto
  verificato esatto minimo 40%, immagine https obbligatoria, siti
  italiani/in italiano, EUR, deduplica al prezzo totale più basso. Niente
  catalogo generale.
- **Controlli prima di pubblicare:** catalogo non vuoto, nessun prodotto
  senza immagine o sotto il 40%, calo oltre il 30% a soglia invariata o negozio pubblicato
  sparito = stop. Retry moderato su 429/5xx. Se un feed selezionato fallisce,
  non si pubblica nulla e il sito resta col catalogo precedente; l'errore è
  nel log del workflow (chiave rifiutata = errore `AWIN_AUTH`, distinto dagli
  errori di codice/feed).
- **Confronto:** ogni corsa scrive nel riepilogo Actions totali e, per
  rivenditore, articoli nel feed / pubblicati / scartati per filtro.
- **Prova prima del merge:** sulle pull request il workflow gira solo in
  modalità prova e solo con l'etichetta `awin-prova` (i segreti veri, nessuna
  pubblicazione). Schedule e pubblicazione partono solo da `main` dopo il
  merge approvato da Davide.

## Ordini e commissioni nell'amministrazione

L'admin legge ordini/commissioni dalla funzione Supabase `awin-commissions`
(protetta da login amministratore, periodi dinamici, dettaglio calzature).
Un riepilogo finanziario committato nel repository pubblico sarebbe visibile
a tutti, quindi **non** viene generato dal workflow: il workflow verifica
solo che il token funzioni, senza stampare importi nei log pubblici.

Per attivare i dati reali serve lo stesso token come segreto Supabase
(passaggio manuale una tantum di Davide, mai in chat):

1. Supabase → progetto Archivio Scarpe → **Edge Functions** → **Secrets**
   (oppure Settings → Edge Functions).
2. Aggiungi il segreto `AWIN_API_TOKEN` con lo stesso valore già salvato in
   GitHub (in Awin: API Credentials → mostra token).
3. Se la funzione `awin-commissions` non è aggiornata, ridistribuiscila da
   `supabase/functions/awin-commissions/index.js` (dashboard Edge Functions →
   Deploy, oppure `supabase functions deploy awin-commissions` da CLI collegata
   al progetto).
4. Apri l'amministrazione: la sezione "Ordini e commissioni Awin" deve
   mostrare i dati del periodo invece di "da collegare ad Awin".
5. Alla scadenza del token (2027-03-10) aggiorna il segreto sia in GitHub
   sia in Supabase.

## Migrazione click per social

`supabase/migrations/20261210160000_admin_clicks_by_social.sql` è nel repo ma
va applicata al progetto Supabase (SQL Editor: incolla il file ed esegui;
oppure `supabase db push` con CLI collegata). È una `create or replace
function` in sola lettura: non cambia permessi né dati, e riapplicarla è
sicuro. Finché non è applicata, l'admin mostra "non raccolto per canale"
invece di zeri fuorvianti.
