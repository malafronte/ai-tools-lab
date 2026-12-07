# Playwright — browser automation, CLI e agenti AI

[Playwright](https://playwright.dev/) è il progetto Microsoft per **controllare
un browser attraverso il codice**: aprire pagine, compilare form, premere pulsanti,
verificare risultati e produrre screenshot. È usato soprattutto per i test
end-to-end, cioè le prove di un'applicazione dal punto di vista dell'utente.

Nel laboratorio serve anche a **renderizzare HTML/SVG in immagini**, verificare
interfacce locali e permettere a OpenCode e Codex di usare un browser senza
dover scrivere ogni volta uno script completo.

> **Scelta del lab:** CLI + skill per l'interazione esplorativa dell'agente;
> libreria Python in un venv condiviso per screenshot ed esportazioni ripetibili;
> dipendenze locali al progetto per una suite di test da eseguire anche in CI.
> Sono tre usi complementari, non tre nomi della stessa installazione.

## Da dove iniziare

| Obiettivo | Documento o comando |
| --- | --- |
| Capire cosa installare e perché | [Guida operativa](guida-playwright.md) |
| Usarlo da OpenCode o Codex | [Guida per gli agenti AI](agenti-ai.md) |
| Verificare l'installazione senza visitare siti | `pwsh -NoProfile -File .\playwright\scripts\verifica-playwright.ps1 -LaunchBrowser` |
| Provare un form senza account | [Pagina locale di prova](esempi/pagina-locale.html), seguendo il [tutorial CLI](guida-playwright.md#4-primo-flusso-con-la-cli) |
| Ottenere un PNG da una pagina | [Esempio Python](scripts/esempio-screenshot.py) |

I comandi con prefisso `playwright/` partono dalla **radice di questo repository**.
Le guide sono pensate per Windows e PowerShell 7.

## Cosa fa bene

- **Usa un browser reale.** Esegue JavaScript, interagisce con form e finestre,
  legge il DOM e vede lo stato risultante: non si limita a scaricare l'HTML.
- **Aspetta le condizioni per agire.** Prima di un click controlla, tra l'altro,
  visibilità, stabilità e possibilità di ricevere eventi. Non elimina tutti i
  problemi di sincronizzazione, ma evita molti `sleep` arbitrari.
- **Supporta più motori.** Chromium, Firefox e WebKit, oltre ai canali di Chrome
  ed Edge. La verifica locale di questa cartella riguarda Chromium e Chrome,
  non certifica gli altri motori o un iPhone reale.
- **Separa le sessioni.** I contesti browser possono avere cookie e storage
  distinti. Nella CLI una sessione nominata evita di disturbare un altro agente.
- **Produce evidenze.** Screenshot, snapshot della pagina, log e trace aiutano
  a capire cosa è successo. Uno snapshot è una rappresentazione testuale della
  pagina, non un'immagine.
- **Non impone un servizio cloud.** Il browser può girare sul PC. I siti visitati
  ricevono comunque richieste e i dati inviati a un agente seguono le regole del
  provider del modello.

## I pezzi da non confondere

| Componente | A cosa serve | Installazione nel laboratorio |
| --- | --- | --- |
| `@playwright/cli` → `playwright-cli` | Comandi per gli agenti: navigazione, click, snapshot, screenshot | Utility Node.js globale tramite Bun |
| Skill `playwright-cli` | Istruzioni che spiegano all'agente come usare e verificare il tool | `~/.agents/skills/playwright-cli/`, condivisa con OpenCode |
| Pacchetto Python `playwright` | API `sync_playwright` / `async_playwright` per gli script | Venv in `~/.local/share/playwright-python/.venv/` |
| `playwright-python` | Launcher locale del Python di quel venv | Wrapper nel `PATH`, documentato qui; **non è un comando ufficiale Microsoft** |
| Browser | Eseguibili controllati da Playwright | Cache utente `%LOCALAPPDATA%/ms-playwright` |
| Playwright Test / plugin pytest | Suite di test versionata con l'applicazione | Dipendenza del singolo progetto, non della CLI globale |

Installare la CLI Node.js **non** rende disponibile `import playwright` nel
Python di sistema. Installare il pacchetto Python **non** garantisce che il browser
richiesto da quella versione sia già scaricato.

## Setup verificato nel laboratorio

Riferimento: **16 ottobre 2026**, Windows, verifiche locali senza autenticazione.

| Componente | Versione / posizione |
| --- | --- |
| CLI agente | `playwright-cli` **0.1.22** |
| Node.js | **24.16.0** |
| Gestione runtime Python | `uv` **0.13.1** |
| Python condiviso | **3.15.0**, isolato in un venv |
| Playwright Python | **1.64.0** |
| Chromium del runtime Python | Revisione **1248**, browser **156.0.8078.4** |
| Skill | Copia in `~/.agents/skills/`, junction in `~/.config/opencode/skills/` |

Questa tabella descrive il setup provato, non i requisiti minimi universali di
Playwright. **Python 3.15 non è una scelta obbligatoria per altre skill**: una
pipeline può imporre una versione precedente o dipendere da pacchetti senza
wheel compatibili. Vedi la [gestione delle versioni](guida-playwright.md#8-aggiornamenti-e-compatibilità).

## Quando scegliere altro

| Necessità | Scelta più adatta |
| --- | --- |
| Controllare form, navigazione, download o una UI dinamica | Playwright |
| Ricerca web, raccolta di fonti e cache dei contenuti | [Wigolo](../wigolo/README.md) o un servizio di retrieval |
| Convertire DOCX/PDF in Markdown | [MarkItDown](../markitdown/guida-markitdown.md), non un browser |
| Eseguire test di regressione in un team | Suite Playwright locale al progetto, con versioni bloccate |
| Dare tool browser a un host che usa MCP | Valutare [Playwright MCP](https://github.com/microsoft/playwright-mcp) |

La raccomandazione Microsoft di usare **CLI + skill per i coding agent** è un
orientamento del progetto, non un benchmark misurato qui sul risparmio di token.
MCP rimane utile quando è il protocollo richiesto dall'host o dal workflow.

## Limiti e sicurezza

- Non è un motore di ricerca, un sistema di OCR o una garanzia di accesso a siti
  protetti da CAPTCHA, anti-bot, MFA o policy aziendali.
- Auto-waiting non significa «tutti i dati sono pronti»: attendi lo stato concreto
  che vuoi verificare, non soltanto il caricamento iniziale della pagina.
- Una sessione browser isolata **non è una sandbox di sicurezza** per i file e
  la rete del PC. Automatizza solo azioni autorizzate.
- Cookie, storage state, trace e screenshot possono contenere dati personali.
  Non pubblicarli e non riutilizzare un profilo personale per una prova casuale.
- Il pacchetto globale è comodo per il laboratorio, ma non sostituisce il
  lockfile di una suite di test che deve essere ripetibile su altre macchine.

## Contenuto della cartella

| File | Scopo |
| --- | --- |
| [guida-playwright.md](guida-playwright.md) | Installazione Windows, CLI, Python, manutenzione e risoluzione problemi |
| [agenti-ai.md](agenti-ai.md) | Skill globali, discovery, prompt di esempio e regole operative |
| [scripts/verifica-playwright.ps1](scripts/verifica-playwright.ps1) | Verifica CLI, interprete isolato e browser; JSON ed exit code |
| [scripts/esempio-screenshot.py](scripts/esempio-screenshot.py) | Screenshot con verifica opzionale del titolo e output JSON |
| [scripts/playwright-python.cmd](scripts/playwright-python.cmd) | Launcher del venv condiviso su Windows |
| [esempi/pagina-locale.html](esempi/pagina-locale.html) | Form di prova offline, senza dati personali o servizi esterni |
| [requirements.in](requirements.in), [requirements.txt](requirements.txt) | Dipendenza Python e risoluzione con versioni/hash bloccati |

Ambienti virtuali, browser, profili e screenshot generati **non vengono inclusi
nel repository**. Le verifiche sono un collaudo funzionale locale: non un test
di siti autenticati, un benchmark prestazionale o una certificazione cross-browser.

## Verifiche eseguite

Collaudo del **16 ottobre 2026**, con il runtime della tabella precedente:

| Prova | Esito |
| --- | --- |
| Discovery di CLI e Python | JSON con `ready: true` |
| Avvio Chromium con il verificatore | `browser_launch_test: passed`, su `about:blank` |
| Interprete volutamente inesistente | JSON con `ready: false` ed exit code `1` |
| Form locale controllato dalla CLI | Nome `Ada`, risposta verificata «Ciao, Ada!» |
| Screenshot CLI e Python | Due PNG validi, entrambi **1280×720** |
| Larghezza non valida nello script Python | Exit code `2`, nessun PNG prodotto |

Il server della prova è stato limitato a `127.0.0.1`; sessione browser e server
sono stati chiusi al termine. I PNG di collaudo sono temporanei e non versionati.

## Fonti primarie

- [Playwright](https://playwright.dev/) e [libreria Python](https://playwright.dev/python/docs/library).
- [CLI ufficiale con skill](https://github.com/microsoft/playwright-cli).
- [Auto-waiting](https://playwright.dev/docs/actionability).
- [Browser, cache e revisioni](https://playwright.dev/python/docs/browsers).
- [Playwright MCP](https://github.com/microsoft/playwright-mcp).
