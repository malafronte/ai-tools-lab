# Provider attendibili · Tre prove guidate

Questi esempi mostrano come verificare le autorizzazioni prima di condividere informazioni. I nomi `azienda` e `azienda/worker` sono fittizi. Le prove usano la CLI del pacchetto e non invocano modelli. Per capire dove la CLI salva le scelte consulta la [struttura dei file di fiducia](../PROVIDER.md#dove-vengono-salvati-i-provider-attendibili).

## Preparazione in un ambiente temporaneo

Qui usiamo intenzionalmente `node "$cli"`. Il profilo temporaneo è vuoto e `cxo` cerca un plugin già installato nel profilo attivo. Nel tuo progetto abituale usa invece `cxo trust status` e gli altri [comandi diretti](../STRATEGIA.md).

Apri **un nuovo terminale** nella cartella del pacchetto che contiene `install.mjs`. Scegli il blocco per la tua shell e completa le tre prove in ordine. Il blocco crea due cartelle di lavoro, A e B, e un profilo Codex temporaneo separato. Non eseguire le prove nel repository reale. I comandi `set` sostituiscono liste e `import` sovrascrive le impostazioni del progetto.

### PowerShell

```powershell
$pkg = (Get-Location).Path
$cli = Join-Path $pkg 'plugins/codex-orchestrator/cli.mjs'
if (-not (Test-Path -LiteralPath $cli)) { throw 'Apri la cartella del pacchetto' }
$lab = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$env:CODEX_HOME = Join-Path $lab 'profilo'
New-Item -ItemType Directory -Path "$lab/A","$lab/B" -Force | Out-Null
Set-Location "$lab/A"
node "$cli" trust status
```

### Bash o zsh

```bash
pkg="$PWD"
cli="$pkg/plugins/codex-orchestrator/cli.mjs"
lab="$(mktemp -d)" || exit 1
export CODEX_HOME="$lab/profilo"
mkdir -p "$lab/A" "$lab/B" && cd "$lab/A" || exit 1
node "$cli" trust status
```

Devi vedere `source: "default"`, `global: null`, `project: null` e `effective: ["openai"]`. Se il risultato è diverso, fermati e controlla la cartella e il valore di `CODEX_HOME`. In PowerShell e Bash puoi usare `cd` per spostarti tra A e B.

## 1. Scegli una regola globale e limita un progetto

Vuoi consentire OpenAI e il servizio aziendale in generale, ma soltanto OpenAI nel progetto A.

```sh
node "$cli" trust global set openai,azienda
node "$cli" trust project set openai
node "$cli" trust status
cd "$lab/B"
node "$cli" trust status
cd "$lab/A"
node "$cli" trust project reset
node "$cli" trust status
```

| Momento | Origine | Provider effettivi |
|---|---|---|
| A dopo la restrizione | `project` | `openai` |
| B senza override | `global` | `openai`, `azienda` |
| A dopo il ripristino | `global` | `openai`, `azienda` |

Nella versione 2.14.0 i comandi `trust` scrivono nell’archivio policy v1 sotto `ux-policy/v1/`. Per vedere i file creati, esegui in PowerShell `Get-ChildItem -LiteralPath "$env:CODEX_HOME/orchestrator/ux-policy/v1" -Recurse` oppure in Bash e zsh `find "$CODEX_HOME/orchestrator/ux-policy/v1" -maxdepth 2 -type f`. Troverai `global.json`, un file in `projects/` con la chiave pseudonima del progetto A e, dopo le revoche, `revocations.jsonl`. La semplice lettura in B non crea un override. La cartella `sensitive-trust/` è la forma storica letta da `cxo trust migrate` in sola lettura quando lo stato v1 esiste già.

## 2. Simula una revisione aziendale e revoca il permesso

In A registra il modello dimostrativo e importa [Hybrid aziendale](hybrid-azienda.json). La fiducia globale della prima prova resta attiva. Controlla prima il supervisore e poi la lista dei tentativi.

```sh
node "$cli" model add azienda/worker high
node "$cli" import project "$pkg/examples/hybrid-azienda.json"
node "$cli" status -s
node "$cli" plan review simple public low security -s
```

[Numeri ed etichette di plan e start](../PIANO.md)

Il piano riguarda una revisione di sicurezza. `-s` porta il rischio a 2 e il punteggio minimo a 4. Con questi valori `routes` inizia con `azienda/worker` high, poi Sol xhigh. Il provider OpenCode Go presente nel file non è attendibile per questa prova e non compare nei recuperi.

Ora proteggi tutte le unità in A e restringi la fiducia. Ripeti lo stesso piano senza specificare il flag.

```sh
node "$cli" sensitive on
node "$cli" trust project set openai
node "$cli" plan review simple public low security
node "$cli" trust project set none
node "$cli" status -s
```

[Numeri ed etichette di plan e start](../PIANO.md)

Il primo piano dopo la restrizione parte su Sol xhigh. Dopo `set none` controlla `blockedReason`. Neppure il supervisore OpenAI può ricevere questo incarico. Per chiudere la prova ripristina prima il valore globale, poi l’eredità di A e infine disattiva la protezione persistente.

```sh
node "$cli" trust global reset
node "$cli" trust project reset
node "$cli" sensitive off
node "$cli" trust status
```

Il risultato torna a `source: "default"` e `effective: ["openai"]`. Il catalogo dimostrativo e il setup locale rimangono nel laboratorio.

## 3. Autorizza separatamente un supervisore esterno

Passa in B e usa [External Only](external-only-go.json). Qui simuli due decisioni diverse. La prima riguarda i dati sensibili affidabili al provider. La seconda riguarda l’accesso del supervisore al contesto della chat. Questo esempio non è una raccomandazione di affidare dati reali a OpenCode Go.

```sh
cd "$lab/B"
node "$cli" import project "$pkg/examples/external-only-go.json"
node "$cli" status -s
node "$cli" trust project set opencode-go
node "$cli" status -s
```

La prima verifica segnala un supervisore non attendibile. Dopo aver scelto il provider, `supervisorApprovalRequired` è ancora `true`. Solo nel laboratorio, simula il consenso alla lettura del contesto da parte del modello indicato.

```sh
node "$cli" supervisor approve opencode-go/deepseek-v4.1-flash --allow-context
node "$cli" status -s
node "$cli" plan review simple public low security -s
node "$pkg/start.mjs" --preview -s "Controlla i permessi del catalogo di esempio"
```

[Numeri ed etichette di plan e start](../PIANO.md)

Ora `blockedReason` è `null`. Il piano propone DeepSeek V4.1 Flash max, il modello di riferimento per qualità/prezzo, e contiene solo rotte `opencode-go/`. Il launcher mostra il comando che userebbe. Mantieni `--preview` per evitare di aprire una chat reale.

Ritira entrambi i permessi e controlla il risultato.

```sh
node "$cli" supervisor revoke
node "$cli" trust project reset
node "$cli" trust status
node "$cli" status -s
```

La lista effettiva torna a OpenAI. Il progetto B è ancora in External Only, quindi il lavoro sensibile è bloccato e non passa automaticamente a OpenAI.

## 4. Decisioni esatte e revoche

I comandi `trust` governano la lista dei provider attendibili. La policy UX v1 aggiunge decisioni esatte per modello e ruolo e revoche autorevoli in `$CODEX_HOME/orchestrator/ux-policy/v1/`. In un laboratorio temporaneo puoi provare:

```sh
node "$cli" policy status
node "$cli" policy allow project '{"kind":"sensitive-data","model":"azienda/worker","role":"worker"}'
node "$cli" policy deny project '{"model":"azienda/worker","role":"reviewer"}'
node "$cli" policy revoke project '{"provider":"azienda"}'
node "$cli" policy status
```

Un diniego prevale su fiducia legacy, consenso esatto, preset e override locali. Una decisione `allow` con `revokedAt` produce un diniego. Le revoche restano attive anche dopo `cxo setup restore` di una configurazione precedente. Una revoca impedisce nuovi accessi e non annulla dati già trasferiti. Vedi [UX-POLICY.md](../UX-POLICY.md).

## Conclusione e uso reale

Torna alla cartella del pacchetto con `cd "$pkg"` e chiudi il terminale di prova. Per rimuovere i dati dimostrativi, prima di chiudere annota il percorso con `echo "$lab"` ed elimina solo quella cartella temporanea dopo averne controllato il contenuto.

Per il progetto reale apri un altro terminale, [risolvi la CLI installata](../STRATEGIA.md), entra nella radice del progetto e leggi `trust status` e `status -s`. Conserva le impostazioni preesistenti prima di modificarle. Un reset ripristina l’eredità, non una lista personalizzata precedente. Verifica l’identità del provider e l’endpoint **prima** di condividere contenuti. La chat riceve il messaggio prima che la skill possa leggere `-s`.
