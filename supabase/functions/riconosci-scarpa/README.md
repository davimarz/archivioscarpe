# Riconoscimento automatico senza chiave per l'utente

Obiettivo: foto → riconoscimento, zero chiavi per chi usa l'app.

## Attivazione (una tantum, Davide)
1. Crea una chiave gratuita in Google AI Studio (progetto dedicato ad Archivio Scarpe, senza carta: così oltre la quota gratuita si ferma, non addebita).
2. In Supabase → Edge Functions → Secrets aggiungi `GEMINI_API_KEY` con quella chiave. Mai nel repo, mai nel sito.
3. Deploy della funzione `riconosci-scarpa` (dashboard Edge Functions o `supabase functions deploy riconosci-scarpa`).
4. Facoltativo: secret `RICONOSCIMENTO_MAX_GIORNO` (default 200) e `GEMINI_MODEL`.

## Limiti reali (verificati 2026-12-11, da ricontrollare in AI Studio)
- Gemini free tier: quota per progetto, non per chiave; i numeri esatti sono nella dashboard AI Studio del progetto (Google non pubblica più una tabella fissa). Ordine di grandezza storico Flash-Lite: ~15 richieste/minuto, fino a ~1.000/giorno; Flash ~250/giorno. Oltre quota: errore 429, l'app ripiega sul riconoscimento sul telefono.
- Nel piano gratuito Google può usare prompt/risposte per migliorare i prodotti: va dichiarato in privacy (foto inviata a Google tramite il servizio, non salvata da Archivio Scarpe).
- Supabase Free: 500.000 invocazioni Edge Functions/mese incluse; il collo di bottiglia è la quota Gemini, non Supabase.
- Anti-abuso in funzione: prompt fisso, immagine ≤ ~1,2 MB, 8 foto/ora per IP, tetto giornaliero globale. Contatori in memoria (si azzerano al riavvio): per un tetto rigido serve una tabella contatori, da valutare se cresce l'uso.

## Alternative scartate
- Muse/Pengu: nessuna API pubblica integrabile nella web app per gli utenti finali.
- AI nel browser (Gemini Nano / Prompt API): solo Chrome desktop con requisiti hardware alti, niente Android/iOS: inutile per foto da smartphone.
- Modello vision sul telefono (OCR attuale): resta il ripiego gratuito, meno preciso su marca/modello.
