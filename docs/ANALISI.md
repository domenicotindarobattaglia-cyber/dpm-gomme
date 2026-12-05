# Analisi del calendario originale e interventi

Base esaminata: [commit ad0f2df](https://github.com/domenicotindarobattaglia-cyber/dpm-gomme/commit/ad0f2df856c0e9fade8ef47a79ebbbf5ec985f95) del ramo `main`.

| Cosa c'era | Cosa cambia |
| --- | --- |
| Un solo `index.html`, mobile-first, 4 passaggi e 6 servizi | Resta lo stesso flusso. Il JavaScript e il logo escono dall'HTML in asset locali. |
| Lun–sab, 21 giorni, mezz'ora tra gli inizi, durate da 30 a 60 minuti | Gli orari sono calcolati dal backend a Fermo. Giorno e durata sono ricontrollati nel database alla conferma. |
| Funzione `busy()` pseudo-casuale e preavviso calcolato sul dispositivo | Disponibilità reale basata su appuntamenti e chiusure registrati. Il preavviso è misurato dal server, non dal telefono. |
| Il bottone di conferma mostrava un messaggio senza salvare | Il messaggio viene mostrato solo dopo il commit nel database. Un tentativo ripetuto ha un identificatore stabile. |
| WhatsApp e Google Calendar come link manuali | Si mantengono. L'appuntamento esiste senza aprirli. Nel link esterno non vengono aggiunti nome, telefono o targa. |
| Nessun database, accesso gestore o integrazione contabile | Supabase Postgres/Auth, gestionale protetto e registro incassi separato dall'archivio fatture esterne. |

## Scelte tecniche

- **PostgreSQL** per la relazione tra cliente, veicolo, appuntamento, lead, richiamo, pagamento e documento. Un vincolo di esclusione sul range orario previene sovrapposizioni anche tra due conferme simultanee. Questo include gli intervalli parzialmente sovrapposti, non solo il medesimo orario di inizio.
- **Supabase Auth e RLS** per l'area interna. Accesso riservato tramite elenco utenti autorizzati. Le letture staff usano il JWT con chiave publishable, le operazioni mutanti avvengono dietro il backend. Le RPC pubbliche anonime non hanno accesso alle tabelle. L'endpoint di disponibilità restituisce solo giorno e minuti, non dati clienti.
- **Vercel Functions** per la API Node di prima parte. Il server valida input, origine delle richieste che modificano dati e Turnstile sul modulo pubblico. Due ore di preavviso, limite per numero e verifica antispam aiutano a contenere prenotazioni abusive. Non c'è verifica di titolarità con SMS.
- **Una postazione** finché l'officina non conferma ponti, operatori e risorse parallele. I servizi e gli orari attuali sono caricati dalla migrazione. Le eccezioni si gestiscono con i blocchi dall'agenda. Per capacità parallela va aggiunta una risorsa al vincolo prima di alzare la disponibilità.
- **Invio PDF opzionale** dal server via Resend, usando un allegato già emesso, un destinatario tratto dalla scheda e una chiave di idempotenza. Dopo un esito ambiguo oltre la finestra utile, verificare nel provider prima di un nuovo tentativo.

## Verifiche previste

I test in `test/` coprono disponibilità, conflitti, prenotazione e storico, richiami, spostamenti, autorizzazioni, storno, regole sugli importi e allegati. L'automazione browser collauda anche il flusso pubblico, la pagina titolare su mobile, la presa in carico e il logout. Deploy, Supabase Auth reale, antispam e consegna email richiedono un ambiente online dedicato e un ulteriore collaudo.
