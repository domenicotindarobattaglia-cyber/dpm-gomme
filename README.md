# D.P.M. Gomme — prenotazioni e gestionale

La pagina pubblica originale resta in `/`. In `/gestionale/` l'officina gestisce agenda, richieste, richiami, clienti, veicoli, lavori, incassi e copie delle fatture.

## Prova in locale

```sh
npm ci
npm run demo
```

Apri [la prenotazione](http://127.0.0.1:4173/) e [il gestionale](http://127.0.0.1:4173/gestionale/). Clicca **Entra nella demo**. Le due schermate usano lo stesso database dimostrativo persistente in `.data/pg`. Il server demo si lega solo a localhost, non effettua invii email e non va usato con dati reali. Parti da un archivio vuoto, oppure crea una prenotazione con dati inventati e seguila dalla coda dei richiami.

```sh
npm test
npm run build
npm run test:browser
```

I test SQL eseguono la migrazione su PostgreSQL embedded (PGlite) con ruoli e identità Supabase emulati. Il test browser crea un database nuovo in memoria, usa Chrome/Chromium e genera screenshot con sole anagrafiche fittizie. Su macOS prova a usare Chrome installato, altrove usa il browser installato con Playwright oppure indica l'eseguibile tramite `DPM_CHROME`.

## Flusso di lavoro

1. **Prenotazione online** — il cliente sceglie un servizio e un orario davvero libero. Alla conferma riceve un riferimento. WhatsApp è facoltativo e apre una chat, non è un invio automatico.
2. **Agenda** — la prenotazione è confermata e alimenta la coda dei contatti. L'officina può creare appuntamenti al banco, spostarli, annullarli, segnare assenze e bloccare chiusure.
3. **Richiami** — registra richieste da telefono, WhatsApp o passaggio in officina. Annota l'esito di ogni contatto e programma il prossimo. Un lead senza appuntamento può essere convertito in prenotazione.
4. **Clienti** — cerca per nome o telefono. La scheda raccoglie veicoli, interventi, richieste e fatture. I numeri sono normalizzati. Una nuova richiesta web non può riscrivere i dati di un cliente esistente.
5. **Incassi** — chiudi il lavoro e registra l'importo lordo. Registra uno o più incassi fino al saldo, oppure storna una registrazione errata. Lo storno non è un rimborso elettronico.
6. **Fatture** — apri **Incassi e fatture → Nuova fattura** oppure parti da un intervento completato. Inserisci l’intestatario e le voci con prezzo netto e aliquota. La bozza salva imponibile, IVA e totale. In anteprima, **Compila dati di prova** e **Simula invio** fanno vedere l’esito nel gestionale. Le bozze e le prove sono escluse dal fatturato. Per un documento già emesso, registra numero, data e importo dall’intervento e allega il PDF. Con Resend configurato puoi inviare la copia di cortesia all’email in scheda.

Per emettere dal gestionale, la strada prevista è collegare il software fiscale dell’officina. Con Fatture in Cloud, il backend creerebbe e verificherebbe il documento tramite API, chiederebbe conferma prima della trasmissione e aggiornerebbe l’esito SdI. Fissa con il titolare e il commercialista profilo emittente, serie di numerazione, IVA e conservazione prima di attivare l’invio fiscale. Per emissioni manuali, il dettaglio bozza propone il collegamento al portale dell’Agenzia. [API Fatture in Cloud](https://developers.fattureincloud.it/docs/guides/e-invoice-management/) · [Fatture e Corrispettivi](https://ivaservizi.agenziaentrate.gov.it/portale/).

**Perimetro attuale.** Una sede e una postazione, orari della pagina originale, fuso Europe/Rome. Prenotazioni web entro 21 giorni e con almeno 2 ore di preavviso. Gli ingressi sono ogni mezz'ora, ma il blocco copre la durata effettiva del servizio. Non sono inclusi centralino, WhatsApp automatico, POS, emissione fiscale tramite SdI o conservazione a norma. Il PDF è una copia di cortesia, non sostituisce la trasmissione elettronica. [Agenzia delle Entrate](https://assistenzafe.agenziaentrate.gov.it/FatturazioneUIKIT/fatture-e-corrispettiviassistenza-on-line-9.html).

## Attivazione su Supabase e Vercel

1. Crea un progetto Supabase dedicato in una regione UE. Applica la migrazione in `supabase/migrations/` con Supabase CLI sul progetto selezionato. Con CLI v2 usa `supabase link --project-ref <ref>`, controlla con `supabase db push --dry-run` e poi applica con `supabase db push`. Controlla la cronologia e gli advisor.
2. Nella dashboard Supabase disattiva registrazione pubblica e accesso anonimo, abilita accesso email/password e crea l'utente interno. Da SQL Editor, inserisci l'UUID del suo utente Auth per autorizzarlo:

   ```sql
   insert into public.dpm_staff (user_id)
   values ('00000000-0000-0000-0000-000000000000'); -- sostituire con UUID Auth reale
   ```

   Solo gli account iscritti alla tabella possono accedere ai dati. Revoca rimuovendo la riga. L'accesso dura al massimo un'ora. Prima dell'uso reale configura il recupero password dell'account e una procedura di backup/ripristino.
3. Usa il preset **Other** su Vercel e le impostazioni di `vercel.json`. Associa le variabili da `.env.example` al deployment. Imposta `DPM_ORIGIN` sull'URL esatto HTTPS senza slash finale. Solo il server usa `SUPABASE_SECRET_KEY`, mai JS pubblico, commit o chat.
4. Pubblica l'informativa privacy dell'officina e configura un widget Cloudflare Turnstile solo sul dominio scelto. L'app rifiuta prenotazioni pubbliche senza questi valori. Si può prima attivare il solo gestionale con login e collaudare l'agenda al banco.
5. Facoltativo: configura Resend con dominio mittente verificato, `RESEND_API_KEY` e `DPM_INVOICE_FROM`. Prima prova su una casella di test. Non aggiungere PDF di clienti alla repo. Le copie PDF sono protette nel database e limitate a 2 MB. Monitora lo spazio del progetto. Per archivi consistenti separare i PDF in uno storage privato prima di importazioni massicce.
6. Collauda su HTTPS con dati fittizi, due richieste concorrenti sullo stesso orario, account autorizzato e non autorizzato, uscita e mancato accesso alla copia privata. Elimina i dati di collaudo prima di aprire al pubblico.

GitHub Pages può ospitare la pagina statica ma non eseguire le API Node. Per questo progetto va usato Vercel o un hosting equivalente con runtime backend. [Vercel Node.js](https://vercel.com/docs/functions/runtimes/node-js) · [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) · [Resend](https://resend.com/docs/api-reference/emails/send-email).

## Definizioni economiche

- **Valore lavori** — importi lordi degli interventi completati nel periodo, per data di completamento.
- **Incassato** — pagamenti con data nel periodo, al netto delle registrazioni stornate.
- **Fatturato registrato** — totale lordo delle fatture esterne inserite, per data di emissione.
- **Da incassare** — saldo positivo sui lavori completati, senza filtro temporale. Non include appuntamenti ancora da svolgere.

Sono grandezze distinte e non vanno sommate. Il cruscotto non sostituisce la contabilità fiscale.

Per struttura, limiti e verifica, vedi [analisi del calendario](docs/ANALISI.md).

## Simulazione e notifiche

Su una Preview Vercel con Deployment Protection attiva, `DPM_SIMULATION=1` apre il calendario di prova tutti i giorni dalle 9:00 alle 19:30, rispettando la durata di ciascun servizio. Il pulsante di conferma inserisce la prenotazione, la richiesta e l'avviso nel Supabase di prova. Durante il collaudo usa solo dati inventati.

Il dominio della demo è `https://dpm-com.vercel.app`, con il gestionale su `/gestionale/`. Per aggiornare la demo da una checkout collegata al progetto Vercel `dpm-gomme`, crea una Preview con l’origine fissa e, dopo il build, assegna a quella Preview lo stesso dominio.

```sh
vercel deploy --yes --environment preview --scope maurogallone3b-8458s-projects \
  --env DPM_ORIGIN=https://dpm-com.vercel.app
vercel alias set <deployment-url> dpm-com.vercel.app --scope maurogallone3b-8458s-projects
```

La campanella del gestionale mostra le nuove prenotazioni. Con le chiavi VAPID configurate, l'operatore può attivare gli avvisi sul proprio browser. Su iPhone e iPad aggiunge prima il gestionale alla schermata Home. Nella stessa schermata può associare un bot Telegram dedicato e inviare una notifica di prova. Il token del bot viene cifrato nel database.
