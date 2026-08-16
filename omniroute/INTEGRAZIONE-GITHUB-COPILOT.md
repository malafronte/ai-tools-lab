# GitHub Copilot come provider di OmniRoute

> Stato: percorso **tecnicamente implementato** da OmniRoute e coerente con il
> flusso OAuth documentato da GitHub per applicazioni che usano Copilot per conto
> dell'utente. Verificato il 16 agosto 2026. Il catalogo di modelli, le quote e
> gli eventuali controlli dell'organizzazione restano definiti da GitHub.

## Cosa si può fare

Sì: una subscription GitHub Copilot attiva può essere collegata a OmniRoute come
provider OAuth. Nel catalogo OmniRoute il provider è **GitHub Copilot** con id
`github` e alias `gh`.

GitHub documenta il Copilot SDK per applicazioni nelle quali l'utente effettua
il login con il proprio account GitHub: le richieste sono fatte per conto di
quell'utente e consumano la **sua** subscription Copilot. Il percorso copre
anche account individuali, oltre a organizzazioni ed enterprise. Vedi [GitHub
OAuth setup for Copilot SDK](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/github-oauth).

Questo non significa che GitHub certifichi OmniRoute in particolare; significa
che il modello “app locale + OAuth dell'utente + quota dell'utente” è un uso
pubblicamente documentato. OmniRoute deve quindi essere trattato come app
locale personale, non come servizio che presta una singola subscription ad
altre persone.

## Collegamento in OmniRoute

1. Avvia OmniRoute e apri la dashboard: `http://localhost:20128`.
2. Vai in **Providers** → **Add Provider** → **GitHub Copilot**.
3. Scegli **Connect with OAuth** e completa il login con l'account GitHub che
   possiede la subscription Copilot.
4. Torna alla dashboard: la connessione deve risultare pronta e i modelli
   disponibili devono comparire nel catalogo. Modelli e nomi dipendono dal
   piano e possono cambiare.
5. Crea una combo dedicata, oppure inserisci il provider nella tua combo
   `coding`. Per il primo test, seleziona un modello esposto dal catalogo invece
   di copiare un id da una guida vecchia.

Verifica senza inviare prompt:

```powershell
Invoke-RestMethod 'http://localhost:20128/v1/models' |
  Select-Object -ExpandProperty data |
  Select-Object id
```

La guida provider di OmniRoute conferma il flusso Dashboard → provider → OAuth
per GitHub Copilot. Vedi [Provider reference](https://github.com/diegosouzapw/OmniRoute/blob/release/v3.8.50/docs/reference/PROVIDER_REFERENCE.md).

## Limiti importanti

- **OAuth, non cookie.** Usa il pulsante OAuth della dashboard; non incollare
  cookie del browser né token estratti dalle richieste di Copilot.
- **Un'identità per utente.** Il flusso ufficiale attribuisce consumo e quota a
  ogni account che autorizza l'app. Non condividere una singola connessione
  Copilot per servire altri utenti e non esporre OmniRoute pubblicamente con
  quella credenziale.
- **Quote e rate limit restano attivi.** GitHub applica al piano e al modello le
  proprie quote, premium request/AI credit e limitazioni. Un `429` deve far
  passare OmniRoute al fallback, non indurre a creare account aggiuntivi o ad
  aggirare i limiti.
- **Organizzazioni ed enterprise.** Policy Copilot, SSO e restrizioni di rete
  dell'organizzazione continuano ad applicarsi. Se la tua subscription è
  assegnata da un'organizzazione, chiedi all'amministratore prima di collegarla
  a un software locale.
- **Non confondere i prodotti.** GitHub documenta agenti terzi cloud come
  Claude e Codex; questa è una funzione diversa. Il caso qui trattato è
  OmniRoute che usa **GitHub Copilot come provider**, non GitHub che instrada
  task verso OmniRoute.

## Verdetto ToS per uso personale

**✅ Usabile con prudenza.** A differenza dei piani Kimi Code con lista chiusa
di client, GitHub pubblica un percorso OAuth per usare Copilot attraverso una
propria applicazione e addebita l'uso alla subscription dell'utente autenticato.
Non è stato trovato un divieto pubblico di un gateway locale single-user in
questo flusso.

La documentazione non autorizza invece la rivendita, il prestito della quota, la
condivisione delle credenziali o l'aggiramento di quote/policy. Per una
configurazione multiutente o SaaS, implementare il modello ufficiale: ogni
utente autorizza il proprio account GitHub e la propria subscription.

## Fonti

- [GitHub Copilot SDK — GitHub OAuth setup](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/github-oauth)
- [GitHub Copilot SDK — Authentication](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/authenticate)
- [GitHub — termini aggiuntivi per Copilot](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#github-copilot)
- [GitHub — third-party coding agents](https://docs.github.com/en/copilot/concepts/agents/about-third-party-coding-agents) — contesto separato per gli agenti cloud partner.
- [OmniRoute — provider reference](https://github.com/diegosouzapw/OmniRoute/blob/release/v3.8.50/docs/reference/PROVIDER_REFERENCE.md)
