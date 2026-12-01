# Test di onboarding — guida passo passo

Applicazione web per somministrare i due test di onboarding (**funzionale** e **tecnico**, 60 domande in 60 minuti), con correzione lato server, tentativo unico, timer, area amministrativa ed export Excel.

Stack: **Next.js** (ospitato su Vercel) + **Supabase** (database Postgres e autenticazione degli amministratori).

---

## Indice

1. [Come funziona](#1-come-funziona)
2. [Prerequisiti](#2-prerequisiti)
3. [Creare il progetto Supabase](#3-creare-il-progetto-supabase)
4. [Configurare l'autenticazione](#4-configurare-lautenticazione)
5. [Creare il database (migrazione)](#5-creare-il-database-migrazione)
6. [Verificare il database](#6-verificare-il-database)
7. [Configurare le variabili d'ambiente](#7-configurare-le-variabili-dambiente)
8. [Caricare i test](#8-caricare-i-test)
9. [Caricare partecipanti e amministratori](#9-caricare-partecipanti-e-amministratori)
10. [Provare in locale](#10-provare-in-locale)
11. [Pubblicare online (Vercel)](#11-pubblicare-online-vercel)
12. [Operatività quotidiana](#12-operatività-quotidiana)
13. [Checklist prima di aprire il test](#13-checklist-prima-di-aprire-il-test)
14. [Limiti noti e scelte progettuali](#14-limiti-noti-e-scelte-progettuali)
15. [Struttura del progetto](#15-struttura-del-progetto)
16. [Alternativa: configurazione con il Supabase MCP](#16-alternativa-configurazione-con-il-supabase-mcp)

---

## 1. Come funziona

**Partecipante**
1. Apre il sito e inserisce la propria email (che deve essere già caricata nel database).
2. Vede le istruzioni e preme **«Avvia il test»**: da quel momento partono i 60 minuti.
3. Risponde alle domande, mostrate **una alla volta**. Ogni risposta viene salvata subito sul server. Se chiude la pagina, rientra con la stessa email e riprende da dove era rimasto; il timer, però, non si ferma.
4. Invia il test, oppure il test viene inviato automaticamente allo scadere del tempo.
5. Vede **solo il proprio punteggio**: né le risposte corrette, né quali risposte ha sbagliato.

**Punteggio** (calcolato nel database, mai nel browser): corretta **+1**, errata **−0,2**, non data **0**. Il totale può essere negativo.

**Amministratore**
1. Inserisce la propria email: compare il campo **password**.
2. Vede tutti i partecipanti, il loro stato (non iniziato / in corso / completato), i punteggi e il dettaglio delle risposte, con filtri.
3. Scarica l'**xlsx** con i risultati, il dettaglio delle risposte e la chiave delle soluzioni, da usare per inviare manualmente le email ai partecipanti.

---

## 2. Prerequisiti

| Cosa | Dove | Note |
|---|---|---|
| Node.js **20.6 o superiore** (consigliata la LTS) | https://nodejs.org | Verifica con `node -v` |
| Account Supabase | https://supabase.com | Il piano gratuito è sufficiente |
| Account GitHub | https://github.com | Per pubblicare su Vercel |
| Account Vercel | https://vercel.com | Accedi con GitHub |

Apri un terminale nella cartella `onboarding-app` e installa le dipendenze:

```bash
npm install
```

---

## 3. Creare il progetto Supabase

1. Vai su https://supabase.com/dashboard e accedi.
2. Clicca **New project**.
3. Compila i campi:
   - **Organization**: la tua organizzazione (creane una se non esiste);
   - **Project name**: ad esempio `onboarding-test`;
   - **Database password**: generane una robusta e **salvala** in un password manager (serve per la CLI);
   - **Region**: **Central EU (Frankfurt)**, così i dati restano nell'UE.
4. Clicca **Create new project** e attendi 1–2 minuti.
5. Recupera le chiavi da **Project Settings → API Keys** (in alcune versioni della dashboard: **Settings → API**):
   - **Project URL**, ad esempio `https://abcdefgh.supabase.co`, anche in **Project Settings → Data API**;
   - **anon / publishable key** (pubblica);
   - **service_role / secret key** (segreta). ⚠️ Dà accesso completo al database: non va mai condivisa, mai messa nel codice né nel browser.

> Le chiavi possono chiamarsi `anon`/`service_role` (formato JWT) oppure `publishable`/`secret` (formato `sb_publishable_…`/`sb_secret_…`). L'app funziona con entrambe: usa la **publishable** al posto della anon e la **secret** al posto della service_role.

---

## 4. Configurare l'autenticazione

L'autenticazione Supabase serve **solo agli amministratori** (email + password). I partecipanti non hanno account.

1. Vai su **Authentication → Sign In / Providers** (oppure **Authentication → Providers**).
2. Disattiva **Allow new users to sign up**: nessuno deve potersi registrare da solo. Gli admin vengono creati dallo script del passo 9.
3. Verifica che il provider **Email** sia **abilitato**.
4. Facoltativo: in **Authentication → Rate Limits** puoi ridurre i limiti dei tentativi di login.

---

## 5. Creare il database (migrazione)

La migrazione crea tabelle, funzioni di correzione, trigger di protezione, permessi e il job automatico che chiude i test scaduti.

### Opzione A — SQL Editor (più semplice)

1. Apri **SQL Editor → New query**.
2. Copia **tutto** il contenuto di [supabase/migrations/20261130000001_schema.sql](supabase/migrations/20261130000001_schema.sql) e incollalo.
3. Clicca **Run**. Deve comparire *Success*.

> Se compare un errore su `pg_cron`, abilita l'estensione da **Database → Extensions** cercando `pg_cron`, poi riesegui lo script su un progetto nuovo, oppure solo le parti mancanti.

### Opzione B — Supabase CLI

```bash
npx supabase login
npx supabase link --project-ref <REF_DEL_PROGETTO>   # il ref è la parte iniziale dell'URL: https://<ref>.supabase.co
npx supabase db push
```

---

## 6. Verificare il database

1. **Tabelle**: in **Table Editor** devono comparire `participants`, `admin_emails`, `tests`, `test_versions`, `questions`, `options`, `answer_keys`, `attempts`, `attempt_answers`, `attempt_events`, `login_attempts`, `audit_log`. Ognuna deve avere la RLS attiva (nessun badge «RLS disabled»).
2. **Job automatico**: in **SQL Editor** esegui

   ```sql
   select jobname, schedule, active from cron.job;
   ```

   Deve comparire `finalize-expired-attempts | * * * * * | true`. Il job chiude ogni minuto i test scaduti, anche se il partecipante ha chiuso il browser.
3. **Test della logica di punteggio**: incolla nell'SQL Editor il contenuto di [supabase/tests/scoring_test.sql](supabase/tests/scoring_test.sql) ed esegui. Tra i messaggi deve comparire **`OK: tutti i controlli superati`**. Lo script non lascia dati: viene annullato con ROLLBACK.
4. **Security Advisor** (consigliato): in **Advisors → Security Advisor** non devono esserci errori sulle tabelle `public`.

---

## 7. Configurare le variabili d'ambiente

1. Copia il file di esempio:

   ```bash
   cp .env.example .env.local
   ```

2. Apri `.env.local` e compila:

   | Variabile | Valore |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL (passo 3) |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret key |
   | `SESSION_SECRET` | stringa casuale di almeno 32 caratteri (vedi sotto) |
   | `ADMIN_INITIAL_PASSWORD` | password degli amministratori (almeno 8 caratteri) |

   Per generare `SESSION_SECRET`:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

> ⚠️ `.env.local` è già escluso da git. **Non va mai committato né condiviso.** La password admin è salvata da Supabase solo come hash; in `.env.local` serve solo allo script di seed.
>
> Consiglio: scegli una password admin lunga (almeno 12 caratteri). Se una password è stata condivisa in chat o via email, considerala esposta e cambiala (vedi [§12](#cambiare-la-password-di-un-admin)).

---

## 8. Caricare i test

I file Markdown dei test e delle chiavi si trovano nella cartella superiore (`../`). Prima conviene validarli senza scrivere nulla:

```bash
npx tsx scripts/import-test.ts functional ../functional_onboarding_test.md ../functional_onboarding_answer_key.md --dry-run
npx tsx scripts/import-test.ts technical  ../technical_onboarding_test.md  ../technical_onboarding_answer_key.md  --dry-run
npx tsx scripts/import-test.ts angular    ../angular_frontend_question_set.md ../angular_frontend_answer_key.md --dry-run
```

Output atteso: `✓ "...": 60 domande, 60 risposte nella chiave`.

Poi importa e pubblica tutti e tre:

```bash
npm run import:all
```

Ogni import crea una **nuova versione** del test. La pubblicazione archivia la versione precedente: i tentativi già svolti restano legati alla versione e alle regole di punteggio con cui sono stati fatti.

Per importare un solo test, oppure senza pubblicarlo subito:

```bash
npm run import:test -- functional ../functional_onboarding_test.md ../functional_onboarding_answer_key.md          # resta in bozza
npm run publish:test -- <id_versione>                                                                              # pubblica dopo
```

**Formato richiesto dei Markdown**:
- domande come `### 12. Testo della domanda` (va bene anche una numerazione a lettera, es. `### A1. Testo`);
- opzioni come `- [ ] A. Testo`;
- sezioni come `## Nome sezione`;
- chiave come tabella `| 12 | B | Spiegazione | Riferimento |`;
- blocchi di codice ```` ```linguaggio ... ``` ```` subito sotto il titolo della domanda vengono inclusi nel testo e mostrati formattati nell'interfaccia.

### Test Angular (link indipendente dal ruolo)

Il test Angular (12 domande, 20 minuti) non è legato al ruolo funzionale/tecnico: è raggiungibile dal link dedicato **`/angular`**, dove chiunque sia già un partecipante registrato (qualunque ruolo) può identificarsi con la propria email e svolgerlo **una sola volta**, in aggiunta al proprio test principale. Non serve creare partecipanti dedicati né nuove tabelle: un partecipante può avere un tentativo per il test del proprio ruolo e, separatamente, uno per Angular.

---

## 9. Caricare partecipanti e amministratori

1. Crea `data/participants.csv` partendo da [data/participants.example.csv](data/participants.example.csv):

   ```csv
   email;full_name;role
   mario.rossi@azienda.it;Mario Rossi;functional
   giulia.bianchi@azienda.it;Giulia Bianchi;technical
   ```

   `role` vale `functional` (test funzionale) o `technical` (test tecnico). Va bene anche il separatore `,`.

2. Crea `data/admins.csv` partendo da [data/admins.example.csv](data/admins.example.csv):

   ```csv
   email
   responsabile.onboarding@azienda.it
   ```

3. Esegui:

   ```bash
   npm run seed
   ```

   Lo script inserisce o aggiorna i partecipanti, aggiunge le email admin e crea per ciascuna un utente Supabase Auth con la password `ADMIN_INITIAL_PASSWORD`.

> I file `data/*.csv` reali sono esclusi da git: contengono dati personali.
> Usa per gli admin email diverse da quelle dei partecipanti: se un'email è in entrambi gli elenchi, prevale l'accesso admin.

---

## 10. Provare in locale

```bash
npm run dev
```

Apri http://localhost:3000.

1. **Partecipante**: inserisci un'email di `participants.csv` → istruzioni → «Avvia il test» → rispondi ad alcune domande → chiudi la scheda e rientra (riprendi lo stesso tentativo) → «Vai al riepilogo finale» → «Invia definitivamente» → vedi solo il punteggio.
2. **Admin**: esci (pulsante «Esci»), inserisci l'email admin → compare il campo password → accedi → controlla la tabella, i filtri, il dettaglio del partecipante e il pulsante **Scarica xlsx**.
3. **Protezione delle soluzioni** (facoltativo): durante il test apri gli strumenti di sviluppo (F12) → scheda *Network*. Le risposte delle API contengono solo il testo della domanda corrente e le opzioni, mai la soluzione.

Per provare la scadenza senza aspettare 60 minuti, in un **progetto di prova** puoi ridurre la durata di un tentativo in corso:

```sql
update attempts set expires_at = now() + interval '1 minute' where status = 'in_progress';
```

---

## 11. Pubblicare online (Vercel)

1. **Repository GitHub** (privato): dalla cartella `onboarding-app`

   ```bash
   git add .
   git commit -m "Onboarding test app"
   git branch -M main
   git remote add origin https://github.com/<organizzazione>/<repo>.git
   git push -u origin main
   ```

   Verifica prima con `git status` che `.env.local` e `data/*.csv` **non** siano inclusi.

2. Su https://vercel.com/new importa il repository.
   - **Framework**: Next.js (rilevato da solo).
   - **Root Directory**: lascia vuoto se il repository contiene solo `onboarding-app`, altrimenti indica `onboarding-app`.
3. In **Environment Variables** inserisci le stesse variabili di `.env.local`, **tranne** `ADMIN_INITIAL_PASSWORD`, che serve solo allo script locale:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SESSION_SECRET`
4. Clicca **Deploy**. Al termine, Vercel fornisce l'URL pubblico da condividere con i partecipanti.
5. Ripeti la prova del [§10](#10-provare-in-locale) sull'URL pubblico.

> Non serve un cron su Vercel: la chiusura dei test scaduti avviene in Supabase (`pg_cron`).

---

## 12. Operatività quotidiana

### Aggiungere un partecipante
- Dall'area admin, nel riquadro **«Aggiungi partecipante»** in fondo alla pagina; oppure
- aggiungendo una riga a `data/participants.csv` ed eseguendo `npm run seed`.

### Disattivare un partecipante
Area admin → **Dettaglio** → **Disattiva partecipante**. Non potrà più accedere; i dati restano.

### Azzerare un tentativo (eccezionale)
Per esempio dopo un problema tecnico grave: **Dettaglio → Azzera tentativo**. Risposte e punteggio vengono eliminati e il partecipante può rifare il test da capo. L'operazione è registrata in `audit_log`.

### Aggiungere un amministratore
Aggiungi l'email a `data/admins.csv` ed esegui `npm run seed`.

### Cambiare la password di un admin
Imposta la nuova password in `ADMIN_INITIAL_PASSWORD` dentro `.env.local`, poi:

```bash
npm run seed -- --reset-passwords
```

In alternativa: dashboard Supabase → **Authentication → Users** → utente → *Send password recovery*, se l'invio email di Supabase è configurato.

### Rimuovere un amministratore
In **SQL Editor**:

```sql
delete from admin_emails where email = 'ex.admin@azienda.it';
```

L'effetto è immediato: anche una sessione già aperta perde l'accesso. Puoi poi eliminare l'utente da **Authentication → Users**.

### Modificare domande o punteggi
Modifica i file Markdown e reimporta (`npm run import:test -- … --publish`): viene creata una nuova versione. Le versioni pubblicate sono **immutabili** (lo impone il database) e i risultati storici non cambiano.

Per cambiare le regole di punteggio di una nuova versione, prima di pubblicarla, modifica in SQL i campi `points_correct` e `penalty_wrong` della versione in bozza, poi pubblicala con `npm run publish:test -- <id>`.

### Scaricare i risultati
Area admin → **Scarica xlsx**. Il file contiene i fogli:
- **Risultati**: una riga per partecipante, con email, nome, test, versione, tipologia, stato, corrette, errate, non date, penalità, punteggio, date, modalità di chiusura e uscite dalla pagina;
- **Dettaglio risposte**: per persona e per domanda, con risposta data, risposta corretta, esito e nota;
- **Chiave – Funzionale vN / Chiave – Tecnico vN**: soluzioni con spiegazione e riferimento, da usare per le email ai partecipanti.

---

## 13. Checklist prima di aprire il test

- [ ] Migrazione eseguita e `scoring_test.sql` restituisce «OK».
- [ ] `select * from cron.job` mostra il job attivo.
- [ ] «Allow new users to sign up» disattivato.
- [ ] Entrambi i test importati e **pubblicati** (in `test_versions` c'è una riga `published` per ciascun test).
- [ ] Partecipanti caricati con il ruolo corretto; admin creati e login provato.
- [ ] Password admin robusta, non condivisa in chiaro.
- [ ] Variabili d'ambiente impostate su Vercel; `SESSION_SECRET` diverso da quello di prova.
- [ ] Prova completa con un'email di test, poi azzerata (Dettaglio → Azzera tentativo) o disattivata.
- [ ] `.env.local` e `data/*.csv` non presenti su GitHub.

---

## 14. Limiti noti e scelte progettuali

- **I partecipanti non sono autenticati.** Il sistema verifica soltanto che l'email inserita sia nell'elenco autorizzato, **non l'identità di chi la digita**. Chi conosce l'email di un collega può accedere al suo test. È una scelta voluta, per semplicità, in un contesto interno. Mitigazioni: tentativo unico, registro di IP e browser all'avvio, rate limit sul login.
- **Screenshot e foto non si possono impedire.** L'app impedisce di **scaricare il test in blocco**:
  - la pagina non contiene domande;
  - le domande arrivano una alla volta e solo durante il tentativo;
  - non c'è cache;
  - le richieste a raffica vengono bloccate e segnalate come «anomalia».

  Rende la copia scomoda (selezione, copia, tasto destro e stampa disabilitati), ma chiunque può fotografare lo schermo.
- **Uscite dalla pagina.** Il cambio di scheda o di finestra viene registrato e mostrato all'admin (numero e durata), ma non blocca il test. Può dipendere anche da cause innocue, per esempio una notifica.
- **Il timer non si ferma.** Il tempo è calcolato dal server: chiudere la pagina non sospende il conto alla rovescia.
- **Le soluzioni non raggiungono mai il browser del partecipante.** Sono in una tabella (`answer_keys`) accessibile solo dal server con la chiave service_role e consultabile dagli admin.
- **L'app non invia email.** Le soluzioni vanno condivise manualmente usando l'export xlsx.

---

## 15. Struttura del progetto

```
onboarding-app/
├─ src/app/
│  ├─ page.tsx, LoginForm.tsx        Login unico (email → password se admin)
│  ├─ test/                          Pagina del test (istruzioni, quiz, riepilogo, punteggio)
│  ├─ admin/                         Dashboard, dettaglio partecipante
│  └─ api/
│     ├─ login/identify, login/admin, logout
│     ├─ attempt/                    stato, start, questions/[index], answers, events, submit
│     └─ admin/                      export (xlsx), participants
├─ src/lib/server/                   Codice solo-server: sessioni, accesso DB, correzione, export
├─ supabase/migrations/              Schema, RLS, funzioni (start/finalize/save), trigger, cron
├─ supabase/tests/scoring_test.sql   Test della logica di punteggio
├─ scripts/                          import-test, publish-test, seed
└─ data/                             CSV di partecipanti/admin (solo esempi su git)
```

Comandi utili:

| Comando | Cosa fa |
|---|---|
| `npm run dev` | Avvio in locale |
| `npm run build` | Build di produzione (controlla anche i tipi) |
| `npm run lint` | Controllo del codice |
| `npm run import:all` | Importa e pubblica entrambi i test |
| `npm run seed` | Carica partecipanti e admin |

---

## 16. Alternativa: configurazione con il Supabase MCP

Se in Claude Code è attivo il **server MCP di Supabase**, i passi 3, 5 e 6 possono essere eseguiti chiedendo all'assistente di:
- creare il progetto (con conferma esplicita dei costi);
- applicare la migrazione (`apply_migration`) con il contenuto di `supabase/migrations/…_schema.sql`;
- eseguire `supabase/tests/scoring_test.sql` e gli advisor di sicurezza;
- recuperare URL e anon/publishable key.

La **service_role / secret key** va comunque copiata a mano dalla dashboard nel file `.env.local`. I passi 4 (auth), 7, 8 e 9 restano da fare come descritto sopra.
