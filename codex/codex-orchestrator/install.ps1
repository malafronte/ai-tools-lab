$ErrorActionPreference = 'Stop'
node (Join-Path $PSScriptRoot 'install.mjs') @args
if ($LASTEXITCODE) { throw 'Installazione non completata. Leggi i messaggi sopra.' }
