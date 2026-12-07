# OpenCode v2 compatibility shim per OpenDesign

Sorgente dello shim. Documentazione operativa completa:
[../integrazione-opencode-cli.md](../integrazione-opencode-cli.md).

OpenDesign 0.25.0 invoca la CLI OpenCode con il contratto di OpenCode 1.18.x:

```text
opencode run --format json --dir <cwd> --pure --title <title> ...
opencode models --verbose
```

OpenCode 2.x ha rimosso `--dir`, `--pure` e `--verbose`. La CLI v2 usa la
directory corrente per il workspace e `--auto` al posto di
`--dangerously-skip-permissions`.

`opencode-cli-v2-shim.ts` è un adattatore locale che:

- accetta i flag v1 di OpenDesign;
- imposta la working directory del figlio quando riceve `--dir`;
- ignora `--pure`;
- rimuove `--verbose` da `models`;
- traduce `--dangerously-skip-permissions` in `--auto`;
- aggiunge `--auto` alle esecuzioni non interattive, perché OpenDesign pilota
  l'agent senza una TUI;
- traduce `--variant <v>` in `model#v`;
- delega stdin, stdout, stderr ed exit code alla CLI OpenCode reale.

Non modifica il bundle di OpenDesign. L'app può essere configurata tramite
`OPENCODE_BIN` nel file `app-config.json`, oppure può selezionare lo shim dal
`PATH` perché si chiama `opencode-cli.exe`. In entrambi i casi gli aggiornamenti
di OpenDesign non sovrascrivono il codice dello shim.

## Build

```powershell
bun build --compile --outfile "$env:USERPROFILE\.local\bin\opencode-cli.exe" `
  .\opencode-cli-v2-shim.ts
```

## Configurazione OpenDesign

Nel file:

```text
%APPDATA%\Open Design\namespaces\release-stable-win\data\app-config.json
```

aggiungere:

```json
{
  "agentCliEnv": {
    "opencode": {
      "OPENCODE_BIN": "C:\\Users\\genna\\.local\\bin\\opencode-cli.exe"
    }
  }
}
```

Poi riavviare OpenDesign. Il test dell'agent OpenCode e le generazioni
useranno lo shim; `OPENCODE_BIN` è il meccanismo nativo di OpenDesign per
sovrascrivere l'eseguibile di un agent.

Il modello dell'agent deve esistere nel catalogo della CLI v2. In questa
macchina il modello usato da OpenDesign è:

```text
opencode-go/deepseek-v4.1-flash
```

Il precedente `deepseek/deepseek-v4.1-flash` puntava al provider DeepSeek
diretto e falliva con una chiave API non valida; `opencode-go/...` usa invece
l'account OpenCode Go già configurato.

Dopo una modifica manuale di `app-config.json`, la UI può conservare in memoria
il modello selezionato prima del cambio. In quel caso ricaricare la finestra
(`Ctrl+R`), riaprire la schermata dell'agent o riavviare OpenDesign; oppure
selezionare a mano `opencode-go/deepseek-v4.1-flash` dal model picker. Il test
via API usa già il modello nuovo, ma la UI può continuare a inviare il vecchio
`deepseek/deepseek-v4.1-flash` finché non viene ricaricata.

## Verifica

```powershell
opencode-cli.exe --version
opencode-cli.exe models --verbose
opencode-cli.exe run --help
```

L'help di `run` include la riga di compatibilità
`--dangerously-skip-permissions`; OpenDesign la usa per abilitare il bypass
permessi, che lo shim traduce in `--auto`.

## Limiti

È un adattatore di compatibilità, non supporto nativo OpenCode v2 dentro
OpenDesign. Se OpenDesign aggiungerà il supporto v2, lo shim potrà essere
rimosso e `OPENCODE_BIN` riportato alla CLI reale.
