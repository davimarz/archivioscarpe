# archivioscarpe
## Aggiornamento del catalogo Awin

Lo script [aggiorna-archivio-scarpe.cjs](tools/awin/aggiorna-archivio-scarpe.cjs) scarica i listini con il flusso già configurato e usa l’importatore della copia aggiornata del repository. Richiede Node.js, Git e l’accesso al proprio account Awin.

Con `--advertiser "Nome advertiser" "Altro advertiser"` puoi scegliere esattamente quali listini scaricare e pubblicare. Con `--da-listini "Percorso della cartella"` puoi pubblicare direttamente i listini da una cartella dedicata. La pubblicazione rigenera il catalogo partendo dai soli listini forniti. Se lo scaricamento si interrompe, i file già scaricati vengono conservati separatamente in `LISTINI-PARZIALI`.

Promozioni può essere aperta direttamente con `#promozioni`, `#promozioni/sotto-50`, `#promozioni/50-150` oppure `#promozioni/oltre-150`. Per distinguere una campagna nel pannello aggiungi `?utm_source=instagram&utm_campaign=nome-campagna` prima del cancelletto. Usa nomi brevi senza dati personali.

### Compilazione degli stili

Dalla radice del repository, rigenera il CSS locale dopo aver modificato le classi Tailwind:

```sh
printf '@tailwind base;
@tailwind components;
@tailwind utilities;
' > /tmp/archivio-tailwind.css
npx --yes tailwindcss@3.4.17 -i /tmp/archivio-tailwind.css --content index.html,assets/catalogo.js -m -o assets/app.css
```

## Link prodotto social: pagina-ponte `vai.html`

I link prodotto dei social passano dalla pagina-ponte, che registra il clic
(canale/fascia/prodotto) e reindirizza al rivenditore tramite Awin:
`https://davimarz.github.io/archivioscarpe/vai.html?canale=<canale>&fascia=<0735|1400|2000>&data=<AAAAMMGG>&prodotto=<slug>&rivenditore=<nome>&destinazione=<URL Awin codificato>`.
Formato completo, esempio e regole di sicurezza in
[docs/pagina-ponte.md](docs/pagina-ponte.md).
