# Riconoscimento automatico senza chiave per l'utente

Obiettivo: foto → riconoscimento, zero chiavi per chi usa l'app.
Switch automatico lato server: **1) Gemini 3.5 Flash-Lite gratuito → 2) Gemini 3.6 Flash gratuito → 3) GLM-4.6V-Flash
gratuito Z.AI (AI cinese) → 4) OCR sul telefono** (ripiego lato client).
Se i token/quota Gemini finiscono (429) o il servizio non risponde, la
funzione passa da sola al fornitore successivo, senza che l'utente faccia
o veda nulla.

## Chiavi: una sola volta, nell'account di Davide
Nessuna chiave raccolta da internet o da terzi, nessuna chiave nel sito o
nel repo, nessuna chiave in chat. Le chiavi gratuite vanno create una sola
volta negli account di Davide (proprietario) e messe nei secret Supabase;
da quel momento gli utenti finali non inseriscono e non vedono nulla.
Pengu non può crearle al posto suo senza il suo account e la sua
approvazione di accesso: serve solo la sua approvazione, pochi tap.

## Attivazione guidata (una tantum, Davide)
1. **Gemini (obbligatoria per partire):** apri
   https://aistudio.google.com/app/apikey → accedi con l'account Google di
   Davide → «Create API key» in un progetto dedicato ad Archivio Scarpe,
   **senza carta** (oltre la quota gratuita si ferma, non addebita) → copia
   la chiave.
2. **Supabase:** apri il progetto → Edge Functions → Secrets → aggiungi
   `GEMINI_API_KEY` incollando la chiave appena copiata (mai in chat).
3. **Z.AI / GLM (consigliata, per lo switch automatico):** apri
   https://z.ai → registrati/accedi → console API Keys → crea una chiave
   gratuita → in Supabase Secrets aggiungi `ZAI_API_KEY`. Senza questa
   chiave la catena resta Gemini → telefono; con la chiave diventa
   Gemini → GLM → telefono in automatico.
4. **Deploy** della funzione `riconosci-scarpa` (dashboard Edge Functions o
   `supabase functions deploy riconosci-scarpa`).
5. Facoltativi: secret `RICONOSCIMENTO_MAX_GIORNO` (default 200),
   Modelli ed endpoint sono fissi nel codice (Gemini 3.5 Flash-Lite →
   3.6 Flash → GLM-4.6V-Flash gratuiti): eventuali vecchi secret
   `GEMINI_MODEL`/`ZAI_MODEL`/`ZAI_BASE_URL` vengono ignorati, perché un
   valore residuo ritirato (es. gemini-1.5-flash) romperebbe la catena.

## Limiti reali (verificati 2026-12-11, da ricontrollare nelle dashboard)
- Gemini free tier: quota per progetto, non per chiave; numeri esatti nella
  dashboard AI Studio (Google non pubblica più una tabella fissa). Ordine di
  grandezza storico Flash-Lite: ~15 richieste/minuto, fino a ~1.000/giorno.
  Oltre quota: 429 → switch automatico a GLM, poi telefono.
- GLM-4.6V-Flash (Zhipu/Z.AI): vision pubblicata a $0, limiti di
  concorrenza non pubblicati; dati su piattaforma cinese/internazionale
  Z.AI. Se anche GLM è esaurito/non disponibile → OCR sul telefono.
- Privacy: la foto può andare a Google o a Z.AI solo per il
  riconoscimento, non viene salvata da Archivio Scarpe; nel free tier
  Google può usare prompt/risposte per migliorare i prodotti. Dichiarato
  in `privacy.html`.
- Supabase Free: 500.000 invocazioni Edge Functions/mese incluse; il collo
  di bottiglia sono le quote gratuite AI, non Supabase.
- Anti-abuso in funzione: prompt fisso, immagine ≤ ~1,2 MB, 8 foto/ora per
  IP, tetto giornaliero globale. Contatori in memoria (si azzerano al
  riavvio): per un tetto rigido serve una tabella contatori, da valutare
  se cresce l'uso.

## Alternative scartate
- Muse/Pengu: nessuna API pubblica integrabile nella web app per gli
  utenti finali.
- Qwen3-VL: gratis solo 90 giorni, poi a consumo. DeepSeek vision:
  sperimentale, a consumo, dati in Cina. Kimi: nessun free tier.
- AI nel browser (Gemini Nano / Prompt API): solo Chrome desktop con
  requisiti hardware alti, niente Android/iOS.
- Modello vision sul telefono (OCR attuale): resta il ripiego gratuito
  finale, meno preciso su marca/modello.
