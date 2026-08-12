---
marp: true
theme: default
paginate: true
html: true
---

<style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&family=Fira+Code:wght@400;500;700&display=swap');

:root {
  --color-background: #0d1117;
  --color-foreground: #c9d1d9;
  --color-heading: #58a6ff;
  --color-accent: #7ee787;
  --color-code-bg: #161b22;
  --color-border: #30363d;
  --font-default: 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', 'Meiryo', sans-serif;
  --font-code: 'Fira Code', 'Consolas', 'Monaco', monospace;
}

section {
  background-color: var(--color-background);
  color: var(--color-foreground);
  font-family: var(--font-default);
  font-weight: 400;
  box-sizing: border-box;
  border-left: 4px solid var(--color-accent);
  position: relative;
  line-height: 1.6;
  font-size: 20px;
  padding: 56px;
}

h1, h2, h3, h4, h5, h6 {
  font-weight: 700;
  color: var(--color-heading);
  margin: 0;
  padding: 0;
  font-family: var(--font-code);
}

h1 {
  font-size: 52px;
  line-height: 1.3;
  text-align: left;
}

h1::before {
  content: '# ';
  color: var(--color-accent);
}

h2 {
  font-size: 38px;
  margin-bottom: 40px;
  padding-bottom: 12px;
  border-bottom: 2px solid var(--color-border);
}

h2::before {
  content: '## ';
  color: var(--color-accent);
}

h3 {
  color: var(--color-foreground);
  font-size: 26px;
  margin-top: 32px;
  margin-bottom: 12px;
}

h3::before {
  content: '### ';
  color: var(--color-accent);
}

ul, ol {
  padding-left: 32px;
}

li {
  margin-bottom: 10px;
}

li::marker {
  color: var(--color-accent);
}

pre {
  background-color: var(--color-code-bg);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 16px;
  overflow-x: auto;
  font-family: var(--font-code);
  font-size: 16px;
  line-height: 1.5;
}

code {
  background-color: var(--color-code-bg);
  color: var(--color-accent);
  padding: 2px 6px;
  border-radius: 3px;
  font-family: var(--font-code);
  font-size: 0.9em;
}

pre code {
  background-color: transparent;
  padding: 0;
  color: var(--color-foreground);
}

footer {
  font-size: 14px;
  color: #8b949e;
  font-family: var(--font-code);
  position: absolute;
  left: 56px;
  right: 56px;
  bottom: 40px;
  text-align: right;
}

footer::before {
  content: '// ';
  color: var(--color-accent);
}

section.lead {
  border-left: 4px solid var(--color-accent);
  display: flex;
  flex-direction: column;
  justify-content: center;
}

section.lead h1 {
  margin-bottom: 24px;
}

section.lead p {
  font-size: 22px;
  color: var(--color-foreground);
  font-family: var(--font-code);
}

strong {
  color: var(--color-accent);
  font-weight: 700;
}

/* ---- componenti skill mappati sulla palette del tema ---- */
:root {
--accent: #7ee787; --card: #161b22; --border: #30363d; --body: #c9d1d9; --label: #8b949e; --muted: #6e7681; --light: #c9d1d9;
  --green: #22c55e; --red: #ef4444; --yellow: #f5a623; --blue: #38bdf8;
}
.divider {
  width: 60px; height: 3px;
  background: var(--accent);
  border-radius: 2px;
  margin: 12px auto 18px;
}

.pill-row { display: flex; gap: 10px; justify-content: center; margin-top: 18px; flex-wrap: wrap; }
.pill {
  display: inline-flex; align-items: center; gap: 6px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 24px;
  padding: 7px 16px;
  font-size: 0.65em;
  color: var(--label);
  letter-spacing: 0.05em;
  font-weight: 500;
}

.card {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px 16px;
  flex: 1;
  min-width: 0;
  position: relative;
}
.card .kicker {
  font-family: 'Outfit', sans-serif;
  font-size: 0.55em;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.15em;
  margin-bottom: 6px;
}
.card p { font-size: 0.72em; color: var(--body); margin: 4px 0; line-height: 1.5; }
.card .big { font-size: 1.7em; font-family: 'Outfit', sans-serif; font-weight: 800; }

.tag {
  font-family: 'Outfit', sans-serif;
  font-weight: 600;
  font-size: 0.5em;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  padding: 3px 10px;
  border-radius: 4px;
  display: inline-block;
  margin-right: 6px;
}

.terminal {
  background: #0d0d0d;
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  font-family: 'Courier New', monospace;
  font-size: 0.68em;
  line-height: 1.6;
}
.terminal .bar {
  display: flex; align-items: center; gap: 6px;
  padding: 8px 12px;
  background: #151515;
  border-bottom: 1px solid var(--border);
}
.terminal .bar span {
  width: 9px; height: 9px; border-radius: 50%; display: inline-block;
}
.terminal .body { padding: 12px 16px; color: #8a8a8a; }
.terminal .body .cmd { color: var(--light); }
.terminal .body .garbage { color: #555; word-break: break-all; font-size: 0.85em; }
.terminal .body .out { color: var(--green); }

.step-num {
  width: 26px; height: 26px; border-radius: 50%;
  background: var(--accent); color: #fff;
  font-family: 'Outfit', sans-serif; font-weight: 700; font-size: 0.7em;
  display: inline-flex; align-items: center; justify-content: center;
  flex-shrink: 0;
}

.checklist-item {
  display: flex; align-items: center; gap: 10px;
  margin-bottom: 7px; font-size: 0.75em;
}
.checklist-item .num {
  font-family: 'Outfit', sans-serif; font-weight: 700;
  color: var(--accent); font-size: 0.9em; width: 18px;
}

.flow-box {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  font-size: 0.7em;
  font-weight: 600;
  text-align: center;
  color: var(--light);
  font-family: 'Outfit', sans-serif;
}

.dline { border-left: 2px solid var(--border); padding-left: 14px; }
.dline .step { position: relative; padding-bottom: 14px; }
.dline .step::before {
  content: ''; position: absolute; left: -19px; top: 9px;
  width: 8px; height: 8px; border-radius: 50%;
  background: var(--accent);
}
.dline .step .t { font-size: 0.78em; color: var(--light); font-weight: 500; }
.dline .step .d { font-size: 0.68em; color: var(--body); }

table { font-size: 0.72em; border-collapse: collapse; width: 100%; }
th {
  font-family: 'Outfit', sans-serif; font-weight: 600; font-size: 0.6em;
  text-transform: uppercase; letter-spacing: 0.12em; color: var(--label);
  text-align: left; padding: 7px 10px;
  border-bottom: 1px solid var(--border);
}
td { padding: 7px 10px; border-bottom: 1px solid #111; color: var(--body); }
td strong { color: var(--light); }
tr:last-child td { border-bottom: none; }
</style>
<!-- _class: lead -->

<svg width="88" height="88" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke="#ff6b1a" stroke-width="1.6"/>
  <polyline points="14 2 14 8 20 8" stroke="#ff6b1a" stroke-width="1.6"/>
  <line x1="8" y1="13" x2="16" y2="13" stroke="#ff8c4a" stroke-width="1.6"/>
  <line x1="8" y1="17" x2="13" y2="17" stroke="#ff8c4a" stroke-width="1.6"/>
</svg>

# Come leggono i documenti gli agenti AI

<div class="divider"></div>

<h2>Perché un LLM non "apre" un PDF o un DOCX — e le 4 strategie (parser, OCR, VLM, pipeline ibride) che costruiscono il ponte tra file e token</h2>

<div class="pill-row">
  <span class="pill">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ff6b1a" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
    PDF · Office · Scan
  </span>
  <span class="pill">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ff6b1a" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
    4 strategie
  </span>
  <span class="pill">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2"><path d="M12 22V12"/><path d="M12 12C12 12 8 8 8 5a4 4 0 0 1 8 0c0 3-4 7-4 7z"/></svg>
    100% locale (Ollama)
  </span>
</div>

---

### Il problema fondamentale

## Un LLM consuma token, non file

<div style="display: flex; gap: 20px; margin-top: 16px;">

  <div style="flex: 1.15;">
    <div class="terminal">
      <div class="bar">
        <span style="background:#ef4444;"></span><span style="background:#f5a623;"></span><span style="background:#22c55e;"></span>
      </div>
      <div class="body">
        <span class="cmd">$ cat documento.docx</span><br/>
        <span class="garbage">PK�\x00\x08\x00\x08\x00�4�����*���K�%�A�k�c�a�&amp;�2�^�r�e�f��4�H��E�</span><br/>
        <span class="out"># — non è il documento, sono byte ZIP</span>
      </div>
    </div>
    <div style="font-size: 0.6em; color: var(--muted); margin-top: 8px;">
      I formati Office sono archivi <strong>ZIP + XML</strong> (ECMA-376): il testo è sparso tra <span style="font-family:'Courier New'">document.xml</span>, <span style="font-family:'Courier New'">sharedStrings.xml</span>, slide XML e frammentato in <em>run</em>.
    </div>
  </div>

  <div style="flex: 1;">
    <div class="card" style="border-top: 2px solid var(--red); margin-bottom: 12px;">
      <div class="kicker" style="color: var(--red);">PDF scansionato + markitdown senza OCR</div>
      <div class="big" style="color: var(--red);">4 byte</div>
      <p><em>"nessun testo embedded"</em> — il file è identico, cambia solo il ponte</p>
    </div>
    <div class="card" style="border-top: 2px solid var(--green);">
      <div class="kicker" style="color: var(--green);">Stesso PDF + markitdown-ocr con glm-ocr</div>
      <div class="big" style="color: var(--green);">35 KB</div>
      <p>di testo trascritto. <strong>L'agente non legge il PDF</strong>: legge la rappresentazione estratta dallo strumento.</p>
    </div>
  </div>

</div>

---

### Cosa significa "leggere"

## Due soli tipi di input

<div style="display: flex; gap: 16px; margin-top: 18px;">

  <div class="card">
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#ff6b1a" stroke-width="1.6"><polyline points="4 17 10 11 13 14 20 7"/><polyline points="15 7 20 7 20 12"/></svg>
    <div class="kicker" style="color: var(--accent); margin-top: 8px;">Token di testo</div>
    <p>La sequenza simbolica prodotta dal <em>tokenizer</em> dal testo UTF-8. Sorgenti, Markdown, JSON, XML, testo estratto da PDF/Office.</p>
    <span class="tag" style="background:#ff6b1a12; color:var(--accent); border:1px solid #ff6b1a22;">tutti gli LLM</span>
  </div>

  <div class="card">
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
    <div class="kicker" style="color: var(--blue); margin-top: 8px;">Patch di immagine</div>
    <p>Immagine raster (PNG/JPG) trasformata in patch dal <em>vision encoder</em>. Foto, scan, screenshot, pagine renderizzate.</p>
    <span class="tag" style="background:#38bdf812; color:var(--blue); border:1px solid #38bdf822;">solo VLM</span>
  </div>

</div>

<div style="display: flex; align-items: center; gap: 10px; margin-top: 16px; background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 10px 14px; font-size: 0.72em; color: var(--body);">
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
  <span><strong>Primo filtro di scelta:</strong> modello solo-testo (DeepSeek, GLM-4.7) vs multimodale (Qwen 3.6, glm-ocr, Claude, Gemini). Se non c'è vision, l'immagine va convertita in testo con OCR.</span>
</div>

---

### Il tool nativo Read

## Cosa legge e cosa no (senza aiuti esterni)

<div style="display: flex; gap: 16px; margin-top: 16px;">

  <div style="flex: 1; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px;">
    <div class="kicker" style="font-family:'Outfit'; font-size:0.6em; font-weight:700; letter-spacing:0.15em; color: var(--green); text-transform:uppercase;">Legge nativamente</div>
    <div style="margin-top: 10px; font-size: 0.7em; color: var(--body); line-height: 1.8;">
      <div><span class="tag" style="background:#22c55e12; color:var(--green); border:1px solid #22c55e22;">testo</span>.txt .md .py .json .yaml .csv .html .svg</div>
      <div><span class="tag" style="background:#22c55e12; color:var(--green); border:1px solid #22c55e22;">raster</span>.png .jpg .webp → allegato al modello (se multimodale)</div>
      <div><span class="tag" style="background:#22c55e12; color:var(--green); border:1px solid #22c55e22;">pdf</span>estrae il text layer; in alcuni runtime renderizza le pagine</div>
    </div>
  </div>

  <div style="flex: 1; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px;">
    <div class="kicker" style="font-family:'Outfit'; font-size:0.6em; font-weight:700; letter-spacing:0.15em; color: var(--red); text-transform:uppercase;">Non legge nativamente</div>
    <div style="margin-top: 10px; font-size: 0.7em; color: var(--body); line-height: 1.8;">
      <div><span class="tag" style="background:#ef444412; color:var(--red); border:1px solid #ef444422;">office</span>.docx .xlsx .pptx .odt — ZIP + XML → byte grezzi</div>
      <div><span class="tag" style="background:#ef444412; color:var(--red); border:1px solid #ef444422;">archivi</span>.zip .7z .gz .rar · database .sqlite</div>
      <div><span class="tag" style="background:#ef444412; color:var(--red); border:1px solid #ef444422;">media</span>.mp3 .wav .mp4 .mkv — serve trascrizione/frame</div>
      <div><span class="tag" style="background:#ef444412; color:var(--red); border:1px solid #ef444422;">scan</span>PDF senza text layer → output vuoto</div>
    </div>
  </div>

</div>

<div style="display: flex; gap: 14px; margin-top: 14px; font-size: 0.68em; color: var(--body);">
  <div style="flex:1; background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 10px 14px;">
    <strong style="color:var(--light);">Sintomo tipico del PDF scansionato:</strong> l'agente restituisce "documento vuoto" o 4 byte su un file da 23 MB. Non è un bug: non c'è testo estraibile.
  </div>
  <div style="flex:1; background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 10px 14px;">
    <strong style="color:var(--light);">Errore del principiante:</strong> dare in pasto all'LLM l'output di <span style="font-family:'Courier New'; font-size:0.9em;">cat documento.docx</span> → salsiccia di byte.
  </div>
</div>

---

### Il caso PDF

## Quattro nature, quattro strade

<div style="display: flex; gap: 12px; margin-top: 18px;">

  <div class="card">
    <div class="kicker" style="color: var(--green);">1 · Digitale con text layer</div>
    <p>Esportato da Word/LaTeX. Il <strong>Read estrae il testo</strong>: funziona benissimo.</p>
    <span class="tag" style="background:#22c55e12; color:var(--green); border:1px solid #22c55e22;">Read basta</span>
  </div>

  <div class="card">
    <div class="kicker" style="color: var(--yellow);">2 · Digitale + immagini con testo</div>
    <p>Slide con screenshot di codice. Il Read perde <strong>il testo dentro le immagini</strong>.</p>
    <span class="tag" style="background:#f5a62312; color:var(--yellow); border:1px solid #f5a62322;">OCR sulle figure</span>
  </div>

  <div class="card">
    <div class="kicker" style="color: var(--red);">3 · Scansionato senza text layer</div>
    <p>Libro scannerizzato: solo pixel. Il Read restituisce <strong>vuoto o quasi</strong>.</p>
    <span class="tag" style="background:#ef444412; color:var(--red); border:1px solid #ef444422;">serve OCR</span>
  </div>

  <div class="card">
    <div class="kicker" style="color: var(--yellow);">4 · Misto (text layer sporco)</div>
    <p>Text layer residuo di qualità pessima + immagini scan → <strong>testo sporco</strong>.</p>
    <span class="tag" style="background:#f5a62312; color:var(--yellow); border:1px solid #f5a62322;">OCR --ocr-only</span>
  </div>

</div>

<div style="display: flex; gap: 10px; margin-top: 14px; font-size: 0.66em; color: var(--muted);">
  <span><svg width="8" height="8" viewBox="0 0 8 8" style="margin-right:4px;"><circle cx="4" cy="4" r="4" fill="#22c55e"/></svg>Basta Read</span>
  <span><svg width="8" height="8" viewBox="0 0 8 8" style="margin-right:4px;"><circle cx="4" cy="4" r="4" fill="#f5a623"/></svg>Attenzione</span>
  <span><svg width="8" height="8" viewBox="0 0 8 8" style="margin-right:4px;"><circle cx="4" cy="4" r="4" fill="#ef4444"/></svg>Serve OCR</span>
  <span style="margin-left:auto;">Prova rapida: <span style="font-family:'Courier New';">markitdown file.pdf</span> → meno di 100 byte = quasi certamente una scansione</span>
</div>

---

### Tassonomia

## Quattro famiglie di strategie

<div style="display: flex; flex-direction: column; align-items: center; margin-top: 12px;">
  <div class="flow-box" style="padding: 8px 28px;">FORMATO NON TESTUALE <span style="color: var(--label); font-weight: 300;">(PDF · Office · immagine · scan)</span></div>
  <svg width="14" height="22" viewBox="0 0 14 22" style="margin: 2px 0;"><line x1="7" y1="0" x2="7" y2="18" stroke="#333" stroke-width="1.5"/><path d="M3.5 13 L7 18 L10.5 13" fill="none" stroke="#333" stroke-width="1.5"/></svg>
  <div style="display: flex; gap: 14px; width: 100%;">
    <div style="flex:1;" class="flow-box">PARSER<br/><span style="font-weight:300; color:var(--label); font-size:0.85em;">strutturale (no AI)</span></div>
    <div style="flex:1;" class="flow-box">OCR ENGINE<br/><span style="font-weight:300; color:var(--label); font-size:0.85em;">raster → testo</span></div>
    <div style="flex:1;" class="flow-box">VLM / LLM VISION<br/><span style="font-weight:300; color:var(--label); font-size:0.85em;">multimodale</span></div>
  </div>
  <svg width="14" height="22" viewBox="0 0 14 22" style="margin: 2px 0;"><line x1="7" y1="0" x2="7" y2="18" stroke="#333" stroke-width="1.5"/><path d="M3.5 13 L7 18 L10.5 13" fill="none" stroke="#333" stroke-width="1.5"/></svg>
  <div class="flow-box" style="background:#1a0f05; border-color:#ff6b1a44; color: var(--accent); padding: 8px 28px;">PIPELINE IBRIDA <span style="font-weight:300;">· markitdown · MinerU · docling · unstructured</span></div>
</div>

<div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 14px;">
  <div class="card"><div class="kicker" style="color: var(--accent);">Parser</div><p>Veloce e affidabile su <strong>documenti digitali</strong> con testo embedded.</p></div>
  <div class="card"><div class="kicker" style="color: var(--accent);">OCR</div><p>Per <strong>scansioni di stampa</strong> e documenti senza text layer.</p></div>
  <div class="card"><div class="kicker" style="color: var(--accent);">VLM</div><p>Manoscritti, layout complessi, figure, formule. <strong>Lento e costoso</strong>.</p></div>
  <div class="card"><div class="kicker" style="color: var(--accent);">Ibrida</div><p>Compone 1+2+3: <strong>la soluzione reale</strong> per tutto il resto.</p></div>
</div>

---

### Strategia 1

## Parser strutturali — nessuna AI

<div style="display: flex; gap: 14px; margin-top: 16px;">

  <div class="card">
    <div class="kicker" style="color: var(--accent);">PDF</div>
    <p><strong>pdfplumber</strong> — testo + tabelle + posizione (x,y)</p>
    <p><strong>PyMuPDF</strong> — velocissimo, testo, immagini, rendering</p>
    <p><strong>pdftotext</strong> — CLI semplice, perde le tabelle</p>
    <span class="tag" style="background:#ff6b1a12; color:var(--accent); border:1px solid #ff6b1a22;">solo text layer</span>
  </div>

  <div class="card">
    <div class="kicker" style="color: var(--accent);">Office</div>
    <p><strong>python-docx</strong> · <strong>python-pptx</strong> · <strong>openpyxl</strong> — accesso programmatico</p>
    <p><strong>mammoth</strong> — DOCX → Markdown mantenendo la semantica</p>
    <p><strong>pandoc</strong> — lo "svizzero" universale</p>
    <span class="tag" style="background:#ff6b1a12; color:var(--accent); border:1px solid #ff6b1a22;">ZIP + XML</span>
  </div>

  <div class="card">
    <div class="kicker" style="color: var(--accent);">Fallback universale</div>
    <p><strong>libreoffice --headless</strong> — converte qualsiasi Office legacy / ODF</p>
    <p><strong>unzip + XHTML</strong> — per EPUB (o <span style="font-family:'Courier New';">pandoc book.epub -o book.md</span>)</p>
    <div style="margin-top: 8px; font-size: 0.62em; color: var(--muted);">HTML, XML, JSON, CSV sono già testo: li legge il <strong>Read nativo</strong>.</div>
  </div>

</div>

<div style="margin-top: 12px; background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 9px 14px; font-size: 0.66em; color: var(--body);">
  <strong style="color:var(--light);">Zero su:</strong> raster, manoscritti, immagini con testo. La velocità non salva ciò che non c'è.
</div>

---

### Strategia 2

## OCR engine — riconoscimento da raster

<div style="display: flex; gap: 20px; margin-top: 14px;">

  <div style="flex: 1.1;">
    <div class="dline" style="margin-top: 6px;">
      <div class="step"><div class="t">Preprocessing</div><div class="d">binarizzazione · deskew · denoise</div></div>
      <div class="step"><div class="t">Text detection</div><div class="d">trova le regioni con testo (bounding box)</div></div>
      <div class="step"><div class="t">Text recognition</div><div class="d">riconosce i caratteri per regione</div></div>
      <div class="step"><div class="t">Layout analysis</div><div class="d">paragrafi, colonne, tabelle, figure — i moderni anche formule (MathML/LaTeX)</div></div>
    </div>
  </div>

  <div style="flex: 1;">
    <div class="card" style="margin-bottom: 10px;">
      <div class="kicker" style="color: var(--accent);">Tesseract</div>
      <p>Standard de facto, ~110 lingue. Layout debole, niente GPU nativa.</p>
    </div>
    <div class="card" style="margin-bottom: 10px;">
      <div class="kicker" style="color: var(--accent);">PaddleOCR</div>
      <p>Veloce su GPU, <strong>PP-StructureV3</strong> per layout, tabelle, formule e grafici.</p>
    </div>
    <div class="card">
      <div class="kicker" style="color: var(--accent);">GLM-OCR via Ollama</div>
      <p>Specializzato su <strong>stampa</strong>: ~10 s/pagina, 0,9 GB, $0.</p>
      <span class="tag" style="background:#22c55e12; color:var(--green); border:1px solid #22c55e22;">testato nel repo</span>
    </div>
  </div>

</div>

<div style="display: flex; gap: 10px; margin-top: 12px; flex-wrap: wrap; font-size: 0.62em; color: var(--muted);">
  <span class="tag" style="background:#f5a62312; color:var(--yellow); border:1px solid #f5a62322;">manoscritti: rileggere a fronte</span>
  <span class="tag" style="background:#f5a62312; color:var(--yellow); border:1px solid #f5a62322;">non deterministico</span>
  <span class="tag" style="background:#f5a62312; color:var(--yellow); border:1px solid #f5a62322;">layout complessi rompono l'ordine</span>
  <span class="tag" style="background:#f5a62312; color:var(--yellow); border:1px solid #f5a62322;">DPI &lt; 200 = qualità pessima</span>
</div>

---

### Strategia 3

## VLM — modelli che "guardano" l'immagine

<div style="display: flex; gap: 20px; margin-top: 14px;">

  <div style="flex: 1;">
    <div style="font-size: 0.66em; font-weight: 600; color: var(--accent); text-transform: uppercase; letter-spacing: 0.12em; margin-bottom: 8px;">Vantaggi</div>
    <div class="checklist-item"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span style="color: var(--light);">capiscono il <strong>contesto</strong> (campi Nome/Cognome/Data)</span></div>
    <div class="checklist-item"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span style="color: var(--light);">gestiscono i <strong>manoscritti</strong> meglio di Tesseract</span></div>
    <div class="checklist-item"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span style="color: var(--light);"><strong>descrivono le figure</strong> ("grafico a torta con tre fette")</span></div>
    <div class="checklist-item"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span style="color: var(--light);"><strong>formule</strong> → LaTeX; tollerano rotazione e rumore</span></div>
    <div style="margin-top: 12px; font-size: 0.62em; color: var(--muted);">
      <span class="tag" style="background:#ff6b1a12; color:var(--accent); border:1px solid #ff6b1a22;">lento</span>
      <span class="tag" style="background:#ff6b1a12; color:var(--accent); border:1px solid #ff6b1a22;">costoso</span>
      <span class="tag" style="background:#ff6b1a12; color:var(--accent); border:1px solid #ff6b1a22;">non deterministico</span>
    </div>
  </div>

  <div style="flex: 1.1;">
    <div style="font-size: 0.66em; font-weight: 600; color: var(--accent); text-transform: uppercase; letter-spacing: 0.12em; margin-bottom: 8px;">Pattern "page-as-image"</div>
    <div class="card">
      <div class="checklist-item" style="margin-bottom: 10px;"><span class="step-num">1</span><span style="color: var(--light);">Renderizza ogni pagina a <strong>200–300 DPI</strong></span></div>
      <div class="checklist-item" style="margin-bottom: 10px;"><span class="step-num">2</span><span style="color: var(--light);">Invia l'immagine al <strong>VLM</strong> con un prompt di trascrizione</span></div>
      <div class="checklist-item"><span class="step-num">3</span><span style="color: var(--light);">Concatena le trascrizioni in <strong>Markdown</strong></span></div>
      <p style="margin-top: 10px;">È quello che fa <span style="font-family:'Courier New';">markitdown-ocr</span> con <strong>glm-ocr</strong> o <strong>qwen3.6:35b</strong> via Ollama.</p>
    </div>
    <div style="margin-top: 10px; font-size: 0.62em; color: var(--muted);">
      ⚠️ Modelli con <em>thinking</em> (qwen3.6, gemma4): usare l'API nativa Ollama (<span style="font-family:'Courier New';">/api/chat</span> con <span style="font-family:'Courier New';">think:false</span>), non l'endpoint OpenAI-compatibile.
    </div>
  </div>

</div>

---

### VLM vs OCR engine

## Quando scegliere cosa

| Scenario | Vince |
|---|---|
| PDF scansionato, stampa pulita, 100+ pagine, <strong>max speed</strong> | <strong style="color: var(--green);">GLM-OCR / PaddleOCR</strong> — 3–10× più veloci |
| Manoscritto italiano | <strong style="color: var(--green);">VLM potente</strong> — qwen3.6:35b o cloud |
| Figure, diagrammi, foto da descrivere | <strong style="color: var(--green);">VLM</strong> (l'OCR restituisce solo testo) |
| Formule matematiche | <strong style="color: var(--green);">VLM</strong> o PaddleOCR PP-Structure |
| Tabella complessa | <strong style="color: var(--green);">PP-StructureV3 / MinerU / VLM</strong> |
| Batch notturno, costo zero | <strong style="color: var(--green);">OCR engine locale</strong> |
| Qualità massima, costo non un problema | <strong style="color: var(--green);">VLM cloud</strong> (GPT-5.6 / Gemini) |

<div style="margin-top: 14px; background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 10px 14px; font-size: 0.68em; color: var(--body);">
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" style="margin-right:6px; vertical-align: -2px;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
  Su questo setup l'OCR locale costa <strong>0 €</strong> e non invia dati al cloud: usare il cloud solo per qualità massima o volumi industriali.
</div>

---

### Strategia 4

## Pipeline ibride — la soluzione reale

<div style="display: flex; gap: 14px; margin-top: 16px;">

  <div class="card">
    <div class="kicker" style="color: var(--accent);">markitdown · Microsoft</div>
    <p>Converter registry con priorità + <strong>plugin OCR</strong>: manda le immagini al VLM e inserisce la trascrizione <strong>nella posizione Y corretta</strong>.</p>
    <div style="font-family:'Courier New'; font-size:0.58em; color: var(--label); margin-top: 8px;">markitdown file.pdf -o out.md</div>
  </div>

  <div class="card">
    <div class="kicker" style="color: var(--accent);">MinerU · Shanghai AI Lab</div>
    <p>Pipeline industriale con <strong>VLM dedicato</strong>: descrive le immagini, tabelle → HTML, formule → LaTeX.</p>
    <div style="font-size: 0.62em; color: var(--body); margin-top: 8px;">Manoscritto: <strong>21 s</strong> vs 293 s di markitdown-ocr.</div>
    <div style="font-size: 0.58em; color: var(--muted); margin-top: 4px;">Richiede Docker + cold start 120 s.</div>
  </div>

  <div class="card">
    <div class="kicker" style="color: var(--accent);">docling · IBM</div>
    <p><strong>Layout-aware</strong>: ricostruisce la struttura logica (titoli, liste, tabelle, figure) → DocTags → <strong>chunking per RAG</strong>.</p>
    <div style="font-size: 0.62em; color: var(--body); margin-top: 8px;">Usato da <strong>book-to-skill</strong> per PDF/EPUB/DOCX → skill.</div>
  </div>

</div>

<div style="display: flex; align-items: center; gap: 12px; margin-top: 14px; background: var(--card); border: 1px solid #ff6b1a33; border-radius: 10px; padding: 10px 14px; font-size: 0.7em; color: var(--body);">
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff6b1a" stroke-width="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
  <span><strong>Nessuna strategia isolata basta in generale.</strong> Le pipeline ibride scelgono il metodo giusto per ogni elemento — sono ciò che si usa davvero.</span>
</div>

---

### Albero di decisione

## Quando il file non è testo

<div style="margin-top: 10px; font-size: 0.62em;">

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">Testo puro</span>
    <span style="color: var(--muted);">.txt .md .py .json .yaml .csv .xml .html</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">Read nativo</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">Immagine raster</span>
    <span style="color: var(--muted);">.png .jpg .webp</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">Read (vision) · OCR</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">PDF · text layer</span>
    <span style="color: var(--muted);">digitale esportato</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">markitdown base</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">PDF · scansione stampa</span>
    <span style="color: var(--muted);">&lt; 100 byte estratti</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">markitdown-ocr glm-ocr</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">PDF · manoscritto</span>
    <span style="color: var(--muted);">grafia ambigua</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">markitdown-ocr qwen3.6:35b</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">PDF · figure/tabelle</span>
    <span style="color: var(--muted);">layout complesso</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">MinerU · docling</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">Office .docx .xlsx .pptx</span>
    <span style="color: var(--muted);">immagini con testo → markitdown-ocr</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">markitdown</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid #111;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">Audio / video</span>
    <span style="color: var(--muted);">.mp3 .mp4 .mkv</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">whisper · ffmpeg+VLM</span>
  </div>

  <div style="display: flex; align-items: center; gap: 10px; padding: 5px 0;">
    <span style="width: 200px; flex-shrink: 0; color: var(--label); font-family:'Outfit'; font-weight:600; font-size:0.85em;">Archivio / DB</span>
    <span style="color: var(--muted);">.zip .7z · .sqlite</span>
    <span style="margin-left: auto; color: var(--green); font-family:'Outfit'; font-weight:700; font-size:0.9em;">unzip · sqlite3</span>
  </div>

</div>

<div style="margin-top: 10px; font-size: 0.62em; color: var(--muted);">
  <span class="tag" style="background:#ff6b1a12; color:var(--accent); border:1px solid #ff6b1a22;">regola</span>Partire sempre dal tool più semplice che può funzionare — l'OCR e i VLM costano secondi o minuti per pagina.
</div>

---

### Regole pratiche

## 5 mosse da guida

<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px;">

  <div class="card">
    <div class="checklist-item" style="margin-bottom: 0;"><span class="num">01</span><span style="color: var(--light);">Parti dal più semplice</span></div>
    <p style="margin-top:6px;">Read nativo → markitdown base → OCR/VLM. Solo se non basta, sali di livello.</p>
  </div>

  <div class="card">
    <div class="checklist-item" style="margin-bottom: 0;"><span class="num">02</span><span style="color: var(--light);">Distinguì PDF digitale da scansione</span></div>
    <p style="margin-top:6px;">markitdown restituisce &lt; 100 byte su un PDF da MB? È una scansione → markitdown-ocr.</p>
  </div>

  <div class="card">
    <div class="checklist-item" style="margin-bottom: 0;"><span class="num">03</span><span style="color: var(--light);">Sui manoscritti dichiara il limite</span></div>
    <p style="margin-top:6px;">L'OCR sbaglia sulle grafie: per uso critico rileggere sempre l'originale a fronte.</p>
  </div>

  <div class="card">
    <div class="checklist-item" style="margin-bottom: 0;"><span class="num">04</span><span style="color: var(--light);">Privilegia il locale</span></div>
    <p style="margin-top:6px;">glm-ocr e qwen3.6:35b via Ollama: 0 € e zero dati al cloud. Cloud solo per qualità massima.</p>
  </div>

  <div class="card" style="grid-column: 1 / -1;">
    <div class="checklist-item" style="margin-bottom: 0;"><span class="num">05</span><span style="color: var(--light);">Pensa all'output downstream</span></div>
    <p style="margin-top:6px;">Obiettivo <strong>RAG</strong> → pipeline layout-aware (docling, unstructured) con chunk coerenti. Obiettivo <strong>leggere un documento</strong> → markitdown + Read basta.</p>
  </div>

</div>

---

<!-- _class: lead -->

<svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke="#ff6b1a" stroke-width="1.6"/>
  <polyline points="14 2 14 8 20 8" stroke="#ff6b1a" stroke-width="1.6"/>
  <line x1="8" y1="13" x2="16" y2="13" stroke="#ff8c4a" stroke-width="1.6"/>
  <line x1="8" y1="17" x2="13" y2="17" stroke="#ff8c4a" stroke-width="1.6"/>
</svg>

# In sintesi

<div class="divider"></div>

<h2>Il ponte tra file e token è la variabile che conta: cambiare strumento cambia ciò che l'agente "vede"</h2>

<div class="pill-row">
  <span class="pill">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ff6b1a" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
    Cornice teorica: ai-io/
  </span>
  <span class="pill">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ff6b1a" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/></svg>
    Guide operative: markitdown · ocr-tools
  </span>
  <span class="pill">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2"><path d="M12 22V12"/><path d="M12 12C12 12 8 8 8 5a4 4 0 0 1 8 0c0 3-4 7-4 7z"/></svg>
    Testato su Windows 11 + Ollama
  </span>
</div>
