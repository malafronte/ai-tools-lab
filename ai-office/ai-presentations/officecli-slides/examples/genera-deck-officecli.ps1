# Genera i 6 deck di confronto per officecli-slides
# 3 stili (bridge, cobalt-grid, swiss-modern) x 2 approcci (da-html, da-template)
# Eseguito con officecli 1.0.143 su PowerShell 7
# Font calibrati per slide 16:9 (33.87x19.05cm): body 12pt, kicker 11.5pt, tabelle 11.5pt

$ErrorActionPreference = "Stop"
$outDir = "ai-office/ai-presentations/officecli-slides/examples"
$templateDir = "ai-office/ai-presentations/html-to-pptx/output"

# ---------- helper ----------
function O { & officecli @args 2>&1 | Out-Null; if ($LASTEXITCODE -ne 0) { throw "officecli fallito: $args" } }
function Cm($v) { if ($v -is [string] -and $v -match '[a-zA-Z]$') { $v } else { "$v" + "cm" } }

$script:slide = 0
$script:tblIdx = 0
function New-Deck($file) {
    & officecli close $file 2>$null | Out-Null
    Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
    O create $file
    O open $file
    O set $file / --prop slideSize=16:9
    $script:slide = 0
}
function Add-Slide($file, $bg) {
    $script:slide++
    $script:tblIdx = 0
    O add $file / --type slide --prop layout=blank
    O set $file "/slide[$($script:slide)]" --prop "background=$bg"
}
function Sh($file, $x, $y, $w, $h, $props) {
    $p = @("add", $file, "/slide[$($script:slide)]", "--type", "shape")
    $p += "--prop"; $p += "x=$(Cm $x)"
    $p += "--prop"; $p += "y=$(Cm $y)"
    $p += "--prop"; $p += "width=$(Cm $w)"
    $p += "--prop"; $p += "height=$(Cm $h)"
    foreach ($kv in $props) { $p += "--prop"; $p += $kv }
    O @p
}
function Set-Run($file, $x, $y, $w, $h, $text, $font, $size, $color, $bold, $italic, $align, $valign) {
    $props = @("text=$text", "x=$(Cm $x)", "y=$(Cm $y)", "width=$(Cm $w)", "height=$(Cm $h)", "font=$font", "size=$size", "color=$color", "fill=none")
    if ($bold)    { $props += "bold=true" }
    if ($italic)  { $props += "italic=true" }
    if ($align)   { $props += "align=$align" }
    if ($valign)  { $props += "valign=$valign" }
    Sh $file $x $y $w $h $props
}
function NumPagina($file, $t, $n) {
    Set-Run $file 30.5 17.6 1.6 1.2 ("{0:d2}" -f $n) $t.mono 12 $t.muted $false $false "right" "top"
}
function PipeFileToken($file, $t, $y, $x, $w) {
    Set-Run $file $x $y 3.5 1.2 "FILE" $t.mono 12 $t.muted $false $false "left" "top"
    Sh $file ($x + 3.9) ($y + 0.32) 0.32 0.32 @("fill=$($t.accent)", "preset=ellipse", "line=none")
    Sh $file ($x + 4.5) ($y + 0.38) ($w - 9.2) 0.04 @("fill=$($t.accent)", "line=none", "opacity=0.5")
    Set-Run $file ($x + $w - 3.5) $y 3.5 1.2 "TOKEN" $t.mono 12 $t.accent $false $false "left" "top"
}

# ---------- temi ----------
$bridge = @{ name="bridge"; bg="16110B"; bg2="1D1710"; paper="EDE4D6"; muted="A79A86"; faint="6E6452"; accent="E8A33D"; line="EDE4D6"; lineOp="0.15"; display="Fraunces"; body="Work Sans"; mono="Space Mono"; margin=1.7; kickerY=1.9; titleY=3.9; titleSize=26; w=33.87 }
$cobalt = @{ name="cobalt"; bg="F0EBDE"; bg2="E6E0CE"; paper="1F2BE0"; muted="5560E5"; faint="5560E5"; accent="1F2BE0"; line="1F2BE0"; lineOp="0.25"; display="Newsreader"; body="Hanken Grotesk"; mono="DM Mono"; margin=1.3; kickerY=2.2; titleY=4.0; titleSize=27; w=33.87 }
$swiss  = @{ name="swiss"; bg="FFFFFF"; bg2="F2F2F2"; paper="000000"; muted="333333"; faint="555555"; accent="FF3300"; line="000000"; lineOp="1"; display="Archivo"; body="Nunito"; mono="Archivo"; margin=2.0; kickerY=2.2; titleY=4.0; titleSize=27; w=33.87 }

# ---------- componenti per tema (font calibrati per slide 16:9) ----------
function T-Kicker($file, $t, $text) {
    Set-Run $file $t.margin $t.kickerY 26 1.5 $text $t.mono 11.5 $t.accent $false $false "left" "top"
}
function T-Title($file, $t, $main, $em) {
    $out = & officecli add $file "/slide[$($script:slide)]" --type shape --prop "text=$main" --prop "x=$(Cm $t.margin)" --prop "y=$(Cm $t.titleY)" --prop "width=31cm" --prop "height=2.2cm" --prop "font=$($t.display)" --prop "size=$($t.titleSize)" --prop "color=$($t.paper)" --prop bold=true --prop fill=none --prop align=left --prop valign=top 2>&1
    if ($LASTEXITCODE -ne 0) { throw "T-Title fallito: $out" }
    if ($em) {
        $m = [regex]::Match(($out -join " "), "shape\[@id=(\d+)\]")
        O add $file "/slide[$($script:slide)]/shape[@id=$($m.Groups[1].Value)]" --type run --prop "text=$em" --prop "font=$($t.display)" --prop "size=$($t.titleSize - 2)" --prop "color=$($t.accent)" --prop bold=true --prop italic=true
    }
}
function T-Card($file, $t, $x, $y, $w, $h, $tag, $num, $title, $body, $accent) {
    $ln = if ($accent) { $t.accent } else { $t.line }
    $lw = if ($accent) { "1.5" } else { "0.75" }
    Sh $file $x $y $w $h @("fill=$($t.bg2)", "line=$ln", "lineWidth=$lw")
    $yy = $y + 0.4
    if ($num) { Set-Run $file ($x + 0.55) $yy 3 1.1 $num $t.mono 16 $t.accent $false $false "left" "top"; $yy += 1.15 }
    if ($tag) { Set-Run $file ($x + 0.55) $yy ($w - 1.1) 1.1 $tag $t.mono 10.5 $t.accent $false $false "left" "top"; $yy += 1.05 }
    if ($title) { Set-Run $file ($x + 0.55) $yy ($w - 1.1) 1.6 $title $t.display 15.5 $t.paper $true $false "left" "top"; $yy += 1.45 }
    if ($body) { $bh = $h - ($yy - $y) - 0.4; if ($bh -gt 0.5) { Set-Run $file ($x + 0.55) $yy ($w - 1.1) $bh $body $t.body 12 $t.muted $false $false "left" "top" } }
}
function T-Callout($file, $t, $x, $y, $w, $h, $tag, $body, $bodyColor) {
    Sh $file $x $y $w $h @("fill=$($t.bg2)", "line=none")
    Sh $file $x $y 0.18 $h @("fill=$($t.accent)", "line=none")
    $yy = $y + 0.4
    if ($tag) { Set-Run $file ($x + 0.6) $yy 8 1.0 $tag $t.mono 10.5 $t.accent $false $false "left" "top"; $yy += 1.1 }
    $col = if ($bodyColor) { $bodyColor } else { $t.paper }
    Set-Run $file ($x + 0.6) $yy ($w - 1.2) ($h - ($yy - $y) - 0.4) $body $t.body 11.5 $col $false $false "left" "top"
}
function T-Table($file, $t, $x, $y, $w, $h, $header, $rows, $cellSize) {
    if (-not $cellSize) { $cellSize = 11.5 }
    $script:tblIdx++
    O add $file "/slide[$($script:slide)]" --type table --prop "rows=$($rows.Count + 1)" --prop "cols=$($header.Count)" --prop "x=$(Cm $x)" --prop "y=$(Cm $y)" --prop "width=$(Cm $w)" --prop "height=$(Cm $h)" --prop style=none
    $tp = "/slide[$($script:slide)]/table[$($script:tblIdx)]"
    for ($c = 0; $c -lt $header.Count; $c++) {
        O set $file "$tp/tr[1]/tc[$($c + 1)]" --prop "text=$($header[$c])" --prop font=$($t.mono) --prop size=11 --prop color=$($t.accent) --prop bold=true --prop valign=middle
    }
    for ($r = 0; $r -lt $rows.Count; $r++) {
        for ($c = 0; $c -lt $rows[$r].Count; $c++) {
            $dim = $false
            $val = $rows[$r][$c]
            if ($val -is [System.Collections.Hashtable]) { $dim = $val.dim; $val = $val.t }
            $col = if ($dim) { $t.faint } else { $t.paper }
            O set $file "$tp/tr[$($r + 2)]/tc[$($c + 1)]" --prop "text=$val" --prop font=$($t.body) --prop size=$cellSize --prop color=$col --prop valign=middle
        }
    }
}
function T-Steps($file, $t, $x, $y, $w, $steps, $step) {
    if (-not $step) { $step = 1.75 }
    $yy = $y
    $i = 1
    foreach ($s in $steps) {
        Set-Run $file $x $yy 2.4 1.3 ("{0:d2}" -f $i) $t.mono 11.5 $t.accent $false $false "left" "top"
        Set-Run $file ($x + 2.6) $yy ($w - 2.6) 1.3 $s $t.body 11.5 $t.paper $false $false "left" "top"
        Sh $file $x ($yy + 1.3) $w 0.03 @("fill=$($t.line)", "line=none", "opacity=$($t.lineOp)")
        $yy += $step
        $i++
    }
}
function T-Flow($file, $t, $x, $y, $w, $nodes, $accentAll) {
    $yy = $y
    foreach ($n in $nodes) {
        $accent = $accentAll -or $n.accent
        $ln = if ($accent) { $t.accent } else { $t.line }
        $lw = if ($accent) { "1.75" } else { "0.9" }
        Sh $file $x $yy $w 1.2 @("fill=$($t.bg2)", "line=$ln", "lineWidth=$lw")
        Set-Run $file ($x + 0.35) ($yy + 0.1) ($w - 0.7) 1.05 $n.text $t.mono 11 $t.paper $false $false "left" "top"
        Set-Run $file $x ($yy + 1.28) $w 0.8 "v" $t.mono 9.5 $t.accent $false $false "center" "top"
        $yy += 2.1
    }
}

# ---------- contenuto 15 slide ----------
function Build-Deck($file, $t) {
    New-Deck $file
    Add-Slide $file $t.bg
    # decorazioni
    Sh $file $t.margin 0 0.05 19.05 @("fill=$($t.accent)", "line=none", "opacity=0.35")
    Sh $file $t.margin 0.9 ($t.w - $t.margin) 0.03 @("fill=$($t.line)", "line=none", "opacity=$($t.lineOp)")
    Sh $file $t.margin 0.85 3.2 0.09 @("fill=$($t.accent)", "line=none")
    # S1 titolo
    Set-Run $file $t.margin 2.2 26 1.2 "AGOSTO 2026 · AI-OFFICE" $t.mono 11.5 $t.accent $false $false "left" "top"
    Set-Run $file $t.margin 3.6 26 2.4 "COME LEGGONO" $t.display 30 $t.paper $true $false "left" "top"
    Set-Run $file ($t.margin + 0.3) 6.0 26 2.4 "i documenti" $t.display 30 $t.accent $true $true "left" "top"
    Set-Run $file $t.margin 8.4 26 2.4 "GLI AGENTI AI" $t.display 30 $t.paper $true $false "left" "top"
    Set-Run $file $t.margin 11.3 26 1.4 "PDF, Office e formati non testuali — il ponte tra file e token" $t.body 13 $t.muted $false $false "left" "top"
    Set-Run $file $t.margin 13.0 26 1.2 "Prof. Gennaro Malafronte" $t.body 12 $t.paper $false $false "left" "top"
    PipeFileToken $file $t 15.6 $t.margin 30
    Set-Run $file 30.5 17.6 1.6 1.2 "01" $t.mono 12 $t.accent $false $false "right" "top"
    # S2
    Add-Slide $file $t.bg
    T-Kicker $file $t "IL PROBLEMA FONDAMENTALE"
    T-Title $file $t "Un LLM è un " "motore di token"
    Set-Run $file $t.margin 6.6 15.5 4.5 "Il modello riceve in input una sequenza di token e ne produce un'altra. Per il testo puro il ponte è banale; per i formati binari o container (PDF, Office, EPUB, raster, audio, video) serve uno strumento esterno che faccia la traduzione." $t.body 12 $t.muted $false $false "left" "top"
    T-Callout $file $t $t.margin 11.2 15.5 3.9 "L'IDEA CHIAVE" "«L'agente legge il PDF» è una scorciatoia: legge la rappresentazione che uno strumento ha estratto. Cambiare strumento cambia ciò che l'agente «vede»." $t.paper
    T-Card $file $t 18.2 6.6 14 4.8 "LO STESSO FILE, DUE PONTI" $null $null "PDF scansionato con markitdown senza OCR: 4 byte («nessun testo embedded») — con glm-ocr: 35 KB di testo trascritto. Il file è identico, cambia solo il ponte." $true
    T-Card $file $t 18.2 11.8 14 4.4 "PERCHÉ OFFICE È «BINARIO»" $null $null ".docx/.xlsx/.pptx sono ZIP+XML (ECMA-376): testo sparso tra più XML, frammentato in run. Servono parser: python-docx, openpyxl, python-pptx, pandoc." $false
    NumPagina $file $t 2
    # S3
    Add-Slide $file $t.bg
    T-Kicker $file $t "COSA SIGNIFICA «LEGGERE» PER UN LLM"
    T-Title $file $t "Due tipi di input " "soltanto"
    T-Card $file $t $t.margin 6.6 15 5.2 "TOKEN DI TESTO" $null "La sequenza simbolica del tokenizer" "Sorgenti, Markdown, JSON, XML, testo estratto da PDF/Office. L'unico input dei modelli solo-testo." $false
    T-Card $file $t 18.3 6.6 14 5.2 "PATCH DI IMMAGINE" $null "Solo per modelli multimodali / VLM" "Foto, scan, screenshot, pagine di PDF renderizzate. Con un modello solo-testo ogni immagine va prima convertita in testo via OCR." $false
    T-Card $file $t $t.margin 12.1 9.7 4.6 "1" $null "Testo" "Estrai dal file → stringa → modello." $false
    T-Card $file $t 11.9 12.1 9.7 4.6 "2" $null "Immagini" "Modello vision, altrimenti OCR prima." $false
    T-Card $file $t 22.0 12.1 10.5 4.6 "3" $null "Audio/video" "Modello nativo o pre-processing (whisper, ffmpeg)." $false
    Set-Run $file $t.margin 17.7 30 1.0 "La distinzione solo-testo vs multimodale è il primo filtro quando si sceglie come far leggere un documento all'agente." $t.body 10.5 $t.faint $false $false "left" "top"
    NumPagina $file $t 3
    # S4
    Add-Slide $file $t.bg
    T-Kicker $file $t "IL TOOL NATIVO READ"
    T-Title $file $t "Legge testo e immagini, " "non gli archivi"
    T-Card $file $t $t.margin 6.6 15 8.4 "✓ LEGGE SENZA AIUTI ESTERNI" $null $null $null $false
    T-Table $file $t ($t.margin + 0.55) 7.7 14 6.8 @("Famiglia", "Cosa") @(
        @("Testo puro", ".txt .md sorgenti .json .yaml .xml .csv .html .svg .log"),
        @("Immagini raster", ".png .jpg .webp .gif — allegato (se vision)"),
        @("PDF con text layer", "estrazione del testo embedded")
    )
    T-Card $file $t 18.3 6.6 14 8.4 "✗ NON LEGGE NATIVAMENTE" $null $null $null $false
    T-Table $file $t 18.85 7.7 12.9 6.8 @("Famiglia", "Perché") @(
        @("Office", ".docx .xlsx .pptx .odt — ZIP+XML → byte grezzi"),
        @("EPUB", "ZIP + XHTML"),
        @("Archivi", ".zip .7z .gz .tar .rar"),
        @("DB / proprietari", ".sqlite .db .pst .ost"),
        @("PDF scansionati", "senza text layer l'output è vuoto")
    )
    T-Callout $file $t $t.margin 15.7 30.5 2.9 $null "⚠ L'errore tipico del principiante: dare in pasto all'LLM l'output grezzo di cat documento.docx → una salsiccia di byte ZIP illeggibile." $t.paper
    NumPagina $file $t 4
    # S5
    Add-Slide $file $t.bg
    T-Kicker $file $t "IL CASO PDF"
    T-Title $file $t "Quattro nature, " "quattro risposte"
    T-Card $file $t $t.margin 6.6 7.2 5.0 "01" $null "Digitale con text layer" "Read estrae il testo: funziona benissimo." $false
    T-Card $file $t 9.2 6.6 7.2 5.0 "02" $null "+ immagini con testo" "Le immagini con testo vengono perse." $false
    T-Card $file $t 16.7 6.6 7.2 5.0 "03" $null "Scansionato, no text layer" "Output vuoto: serve l'OCR." $false
    T-Card $file $t 24.2 6.6 8.2 5.0 "04" $null "Misto, text layer sporco" "Testo sporco: OCR con --ocr-only." $true
    T-Callout $file $t $t.margin 12.6 30.5 3.9 "SINTOMO TIPICO (CASO 3)" "L'agente risponde «documento vuoto» o produce un file da 4 byte su un PDF da 23 MB. Non è un bug dell'agente: il PDF non ha testo estraibile. Va convertito con un motore OCR." $t.paper
    NumPagina $file $t 5
    # S6
    Add-Slide $file $t.bg
    T-Kicker $file $t "TASSONOMIA"
    T-Title $file $t "Quattro famiglie di " "strategie"
    T-Card $file $t $t.margin 6.4 7.2 7.2 "PARSER STRUTTURALE" "1" "Nessuna AI" "Legge il formato nativo ed estrae testo/struttura. Quando: digitali. Limite: nulla su raster." $false
    T-Card $file $t 9.2 6.4 7.2 7.2 "OCR ENGINE" "2" "AI specializzata" "Riconosce il testo dai pixel (raster → testo). Quando: scansioni. Limite: manoscritti e layout." $false
    T-Card $file $t 16.7 6.4 7.2 7.2 "VLM / LLM VISION" "3" "Multimodale" "Invia l'immagine a un modello che «la guarda». Quando: manoscritti, figure. Limite: lento e costoso." $false
    T-Card $file $t 24.2 6.4 8.2 7.2 "PIPELINE IBRIDA" "4" "1 + 2 + 3" "Compone parser + OCR + VLM, scegliendo il metodo per elemento. Quando: tutto. La soluzione reale." $true
    PipeFileToken $file $t 15.6 $t.margin 30
    NumPagina $file $t 6
    # S7
    Add-Slide $file $t.bg
    T-Kicker $file $t "PARSER STRUTTURALI (NESSUNA AI)"
    T-Title $file $t "I più veloci e affidabili " "sul testo embedded"
    T-Card $file $t $t.margin 6.6 9.9 8.8 "PDF" $null $null $null $false
    T-Table $file $t ($t.margin + 0.55) 7.7 8.8 7.2 @("Strumento", "Punto") @(
        @("pdfplumber", "testo+tabelle+bbox"),
        @("PyMuPDF", "velocissimo, rendering"),
        @("pdfminer.six", "layout fine"),
        @("pypdf", "merge/split"),
        @("pdftotext", "CLI (poppler)")
    )
    T-Card $file $t 12.2 6.6 9.9 8.8 "OFFICE" $null $null $null $false
    T-Table $file $t 12.75 7.7 8.8 7.2 @("Strumento", "Punto") @(
        @("python-docx", "paragrafi, run, stili"),
        @("python-pptx", "slide, shape, note"),
        @("openpyxl", "celle, formule, grafici"),
        @("mammoth", "docx → HTML/MD"),
        @("pandoc", "swiss army knife"),
        @("libreoffice", "--headless")
    )
    T-Card $file $t 22.5 6.6 9.9 8.8 "HTML · XML · EPUB" $null $null $null $false
    Set-Run $file 23.1 7.7 8.7 3.6 "HTML/JSON/CSV sono già testo: il Read li legge; per Markdown pulito pandoc o html2text. EPUB = ZIP di XHTML: unzip o pandoc." $t.body 12 $t.muted $false $false "left" "top"
    T-Callout $file $t 23.1 11.9 8.7 2.8 $null "Nel repo: book-to-skill usa docling per PDF/EPUB/DOCX → skill." $t.paper
    NumPagina $file $t 7
    # S8
    Add-Slide $file $t.bg
    T-Kicker $file $t "OCR ENGINE (RASTER → TESTO)"
    T-Title $file $t "AI specializzata " "per i pixel"
    T-Card $file $t $t.margin 6.6 11.5 8.6 "COME LAVORA" $null $null $null $false
    T-Steps $file $t ($t.margin + 0.55) 7.6 10.4 @("Preprocessing — binarizzazione, deskew, denoise", "Text detection — regioni con testo (bounding box)", "Text recognition — caratteri per regione", "Layout analysis — paragrafi, colonne, tabelle")
    T-Card $file $t 13.7 6.6 18.7 8.6 "ENGINE PRINCIPALI" $null $null $null $false
    T-Table $file $t 14.25 7.6 17.6 7.2 @("Engine", "Nota") @(
        @("Tesseract", "standard de facto, ~110 lingue"),
        @("PaddleOCR", "GPU, PP-StructureV3 layout/tabelle"),
        @("EasyOCR", "semplice, PyTorch, 80+ lingue"),
        @("Surya", "OCR + layout + table detection"),
        @("GLM-OCR (Ollama)", "dedicato stampa, ~10 s/pagina, 0,9 GB"),
        @("DocTR / Azure / AWS", "layout-aware / cloud form e tabelle")
    )
    T-Card $file $t $t.margin 15.9 10 3.1 "MANOSCRITTI" $null $null "Anche il miglior OCR sbaglia: rileggere a fronte." $false
    T-Card $file $t 11.9 15.9 10 3.1 "NON DETERMINISMO" $null $null "Due esecuzioni danno risultati diversi." $false
    T-Card $file $t 22.3 15.9 10 3.1 "LAYOUT & DPI" $null $null "Colonne spezzano l'ordine; sotto 200 DPI degrada." $false
    NumPagina $file $t 8
    # S9
    Add-Slide $file $t.bg
    T-Kicker $file $t "VLM E LLM VISION"
    T-Title $file $t "Quando l'OCR " "non basta"
    T-Card $file $t $t.margin 6.6 15 4.4 "VANTAGGI" $null $null "Capiscono il contesto, gestiscono manoscritti, descrivono figure, convertono formule in LaTeX, tollerano rotazione e rumore." $false
    T-Card $file $t $t.margin 11.4 15 5.4 "PATTERN «PAGE-AS-IMAGE»" $null $null $null $false
    T-Steps $file $t ($t.margin + 0.55) 12.2 13.9 @("Renderizza ogni pagina a 200-300 DPI", "Invia l'immagine al VLM con prompt", "Concatena le trascrizioni in Markdown") 1.55
    T-Callout $file $t $t.margin 17.0 15 2.0 $null "⚠ Modelli Ollama con thinking ignorano think:false via endpoint OpenAI-compat → timeout. Usare l'API nativa Ollama." $t.paper
    T-Card $file $t 18.3 6.6 14 11.8 "VLM VS OCR ENGINE" $null $null $null $false
    T-Table $file $t 18.85 7.6 12.9 10.2 @("Scenario", "Vince") @(
        @("Scansione pulita, max speed", @{ t="GLM-OCR / Paddle"; dim=$true }),
        @("Manoscritto italiano", "VLM (qwen3.6:35b)"),
        @("Figure, diagrammi, foto", "VLM"),
        @("Formule matematiche", "VLM / PP-Structure"),
        @("Tabella complessa", "MinerU / VLM"),
        @("Batch notturno, costo zero", "OCR locale"),
        @("Qualità massima", "VLM cloud")
    )
    NumPagina $file $t 9
    # S10
    Add-Slide $file $t.bg
    T-Kicker $file $t "PIPELINE IBRIDE"
    T-Title $file $t "Nessuna strategia basta da sola — " "componile"
    T-Card $file $t $t.margin 6.6 30.5 6.8 $null $null $null $null $false
    T-Table $file $t ($t.margin + 0.55) 7.5 29.4 5.4 @("Tool", "Origine", "Idea chiave") @(
        @("markitdown", "Microsoft", "converter registry; plugin OCR → Markdown pulito"),
        @("MinerU", "Shanghai AI Lab", "pipeline industriale, VLM su vLLM, tabelle HTML"),
        @("docling", "IBM", "layout-aware, DocTags, chunking per RAG"),
        @("unstructured", "Unstructured.io", "20+ formati, chunking RAG"),
        @("LlamaParse", "LlamaIndex", "PDF complessi, parsing con LLM")
    )
    T-Callout $file $t $t.margin 13.9 18.5 3.8 "MARKITDOWN IN DETTAGLIO" "Il plugin markitdown-ocr sostituisce i converter di PDF/DOCX/PPTX/XLSX con versioni che mandano le immagini al LLM vision e ne inseriscono la trascrizione in posizione Y corretta (interleave per coordinata)." $t.paper
    T-Card $file $t 20.5 13.9 11.5 3.8 "CASI D'USO" $null $null $null $false
    Set-Run $file 21.1 14.9 10.3 2.4 "PDF digitale → markitdown file.pdf`nScansione stampa → --model glm-ocr`nManoscritto → --model qwen3.6:35b" $t.mono 11 $t.muted $false $false "left" "top"
    NumPagina $file $t 10
    # S11
    Add-Slide $file $t.bg
    T-Kicker $file $t "TABELLA RIASSUNTIVA PER FORMATO"
    T-Title $file $t "Cosa funziona, " "con quale strategia"
    T-Card $file $t $t.margin 6.6 30.5 11.6 $null $null $null $null $false
    T-Table $file $t ($t.margin + 0.55) 7.5 29.4 10.2 @("Formato", "Read nativo", "Strategia consigliata") @(
        @(".txt .md .json .csv", "sì", "Read"),
        @(".pdf digitale (text layer)", "sì/parziale", "markitdown"),
        @(".pdf scansionato (stampa)", "no", "markitdown-ocr --model glm-ocr"),
        @(".pdf manoscritto", "no", "markitdown-ocr --model qwen3.6:35b"),
        @(".docx / .xlsx / .pptx", "no", "markitdown o parser dedicati"),
        @(".odt .ods .odp", "no", "libreoffice --headless → markitdown"),
        @(".epub", "no", "pandoc o docling (book-to-skill)"),
        @("audio / video", "no", "whisper / ffmpeg + VLM"),
        @(".sqlite .db", "no", "sqlite3 o pandas.read_sql"),
        @("archivi .zip", "no", "unzip → ricomincia da capo")
    ) 10.5
    NumPagina $file $t 11
    # S12
    Add-Slide $file $t.bg
    T-Kicker $file $t "ALBERO DI DECISIONE"
    T-Title $file $t "Il flusso raccomandato " "per l'agente"
    T-Flow $file $t $t.margin 6.4 9.6 @(
        @{ text="Testo puro → Read nativo"; accent=$false },
        @{ text="Immagine raster → Read (vision) o OCR"; accent=$false },
        @{ text="EPUB → pandoc · docling"; accent=$false },
        @{ text="Archivi → unzip, poi ricomincia"; accent=$false }
    ) $false
    T-Flow $file $t 12.1 6.4 9.6 @(
        @{ text="PDF — richiede giudizio"; accent=$true },
        @{ text="Text layer? → markitdown"; accent=$false },
        @{ text="Scansione stampa? → glm-ocr"; accent=$false },
        @{ text="Manoscritto? → qwen3.6:35b"; accent=$false },
        @{ text="Figure/tabelle? → MinerU"; accent=$false }
    ) $false
    T-Flow $file $t 22.2 6.4 9.6 @(
        @{ text="Office → markitdown base"; accent=$false },
        @{ text="Immagini con testo? → -ocr"; accent=$false },
        @{ text="ODF/legacy → libreoffice"; accent=$false },
        @{ text="Audio/video → whisper · ffmpeg"; accent=$false },
        @{ text="DB → sqlite3 · pandas"; accent=$false }
    ) $false
    Set-Run $file $t.margin 17.6 30.5 1.2 "Regole: tool più semplice prima · PDF <100 byte = scansione · dichiara il limite sui manoscritti · privilegia il locale · RAG → layout-aware." $t.body 10.5 $t.faint $false $false "left" "top"
    NumPagina $file $t 12
    # S13
    Add-Slide $file $t.bg
    T-Kicker $file $t "CROSS-REFERENCE"
    T-Title $file $t "I tool già documentati " "in questo repo"
    T-Card $file $t $t.margin 6.4 9.9 5.3 "MARKITDOWN" $null "Guida + plugin OCR" "markitdown/guida-markitdown.md · wrapper scripts/markitdown-ocr.py · benchmark vs MinerU." $false
    T-Card $file $t 12.2 6.4 9.9 5.3 "GLM-OCR" $null "OCR specializzato" "Ollama, ~10 s/pagina, 0,9 GB — il riferimento per la stampa su questo setup (RTX 4060)." $false
    T-Card $file $t 22.5 6.4 9.9 5.3 "PADDLEOCR" $null "PP-OCRv6 + V3" "ocr-tools/paddle-ocr/ con confronto formale vs MinerU." $false
    T-Card $file $t $t.margin 11.9 9.9 5.3 "MINERU" $null "Pipeline industriale" "VLM su vLLM; 21 s su 4 pagine di manoscritto vs 293 s di markitdown-ocr." $false
    T-Card $file $t 12.2 11.9 9.9 5.3 "DOCLING" $null "Layout-aware per RAG" "Usato da book-to-skill per PDF/EPUB/DOCX → skill." $false
    T-Card $file $t 22.5 11.9 9.9 5.3 "DRAWIO-SKILL" $null "Diagrammi .drawio via MCP" "ai-diagrams/drawio/: elenca pagine ed estrae contenuti." $false
    Set-Run $file $t.margin 17.5 30.5 1.0 "Cornice teorica completa: ai-io/come-leggono-i-documenti-gli-agenti.md · AMD Ryzen 7 8845HS · RTX 4060 Laptop 8 GB · Ollama 0.32.4." $t.body 10.5 $t.faint $false $false "left" "top"
    NumPagina $file $t 13
    # S14 (griglia 2x2: niente overflow in basso)
    Add-Slide $file $t.bg
    T-Kicker $file $t "TAKEAWAY"
    T-Title $file $t "Quattro idee " "da portare a casa"
    $cw = ($t.w - 2 * $t.margin - 1.6) / 2
    $x2 = $t.margin + $cw + 1.6
    T-Card $file $t $t.margin 6.4 $cw 5.4 "01" $null "L'agente legge la rappresentazione, non il file" "Il ponte scelto determina ciò che il modello «vede»: stesso PDF, 4 byte con markitdown, 35 KB con glm-ocr." $false
    T-Card $file $t $x2 6.4 $cw 5.4 "02" $null "Parti dal tool più semplice che può funzionare" "Read nativo → markitdown base → OCR engine → VLM. Solo se non basta, sali di livello." $false
    T-Card $file $t $t.margin 12.3 $cw 5.4 "03" $null "Distinguere PDF digitale da scansionato" "Output sotto i 100 byte su un PDF da MB = quasi certamente una scansione → passa all'OCR." $false
    T-Card $file $t $x2 12.3 $cw 5.4 "04" $null "Locale prima, cloud solo se serve" "glm-ocr e qwen3.6 su Ollama costano 0 €. Su manoscritti: dichiara il limite, rileggi a fronte." $false
    NumPagina $file $t 14
    # S15 chiusura
    Add-Slide $file $t.bg
    Set-Run $file $t.margin 2.2 26 1.2 "CHIUSURA" $t.mono 11.5 $t.accent $false $false "left" "top"
    Set-Run $file $t.margin 5.0 30 3.6 "IL FILE È IDENTICO." $t.display 30 $t.paper $true $false "left" "top"
    $out = & officecli add $file "/slide[$($script:slide)]" --type shape --prop "text=Cambia solo " --prop "x=$(Cm $t.margin)" --prop "y=9.0cm" --prop "width=31cm" --prop "height=3.0cm" --prop "font=$($t.display)" --prop "size=30" --prop "color=$($t.paper)" --prop bold=true --prop fill=none --prop align=left --prop valign=top 2>&1
    if ($LASTEXITCODE -ne 0) { throw "S15 fallito: $out" }
    $m = [regex]::Match(($out -join " "), "shape\[@id=(\d+)\]")
    O add $file "/slide[$($script:slide)]/shape[@id=$($m.Groups[1].Value)]" --type run --prop "text=il ponte" --prop "font=$($t.display)" --prop "size=28" --prop "color=$($t.accent)" --prop bold=true --prop italic=true
    PipeFileToken $file $t 13.5 $t.margin 30
    Set-Run $file $t.margin 16.4 20 1.0 "ai-office · come-leggono-i-documenti-gli-agenti.md · agosto 2026" $t.body 10.5 $t.faint $false $false "left" "top"
    Set-Run $file 30.5 16.4 1.6 1.0 "15" $t.mono 12 $t.accent $false $false "right" "top"
    O validate $file
    O close $file
    Write-Host "OK $file"
}

# ---------- build deck nativi (da riferimento HTML) ----------
Build-Deck "$outDir/come-leggono-i-documenti-bridge-da-html.pptx" $bridge
Build-Deck "$outDir/come-leggono-i-documenti-cobalt-grid-da-html.pptx" $cobalt
Build-Deck "$outDir/come-leggono-i-documenti-swiss-modern-da-html.pptx" $swiss

# ---------- deck da template (copia da html-to-pptx/output + arricchimento nativo) ----------
$pairs = @(
    @{ src="$templateDir/come-leggono-i-documenti.pptx"; dst="$outDir/come-leggono-i-documenti-bridge-da-template.pptx"; accent="E8A33D"; bg="16110B"; font="Space Mono" },
    @{ src="$templateDir/come-leggono-i-documenti-cobalt-grid.pptx"; dst="$outDir/come-leggono-i-documenti-cobalt-grid-da-template.pptx"; accent="1F2BE0"; bg="F0EBDE"; font="DM Mono" },
    @{ src="$templateDir/come-leggono-i-documenti-swiss-modern.pptx"; dst="$outDir/come-leggono-i-documenti-swiss-modern-da-template.pptx"; accent="FF3300"; bg="FFFFFF"; font="Archivo" }
)
foreach ($p in $pairs) {
    & officecli close $p.dst 2>$null | Out-Null
    Copy-Item -LiteralPath $p.src -Destination $p.dst -Force
    O open $p.dst
    O set $p.dst / --prop title="Come leggono i documenti gli agenti AI — da template" --prop author="Team ai-office"
    $n = (& officecli query $p.dst slide --json | ConvertFrom-Json).Count
    $script:slide = $n
    O add $p.dst / --type slide
    $script:slide++
    O set $p.dst "/slide[$($script:slide)]" --prop "background=$($p.bg)"
    Set-Run $p.dst 2.0 2.2 21 1.2 "NOTE FINALI — VERSIONE DA TEMPLATE" $p.font 11.5 $p.accent $false $false "left" "top"
    Set-Run $p.dst 2.0 4.0 21 2.2 "Il file identico, " $p.font 26 "000000" $true $false "left" "top"
    Set-Run $p.dst 2.0 6.4 21 4.0 "Questo deck parte dal .pptx generato dal convertitore html-to-pptx (output/) e viene arricchito in modo nativo con officecli: metadati, slide aggiuntiva, note relatore. Le slide originali mantengono forme e testo nativi del convertitore; la verifica con PowerPoint conferma che il file resta valido." $p.font 12 "333333" $false $false "left" "top"
    O add $p.dst "/slide[1]" --type notes --prop text="Deck generato da template html-to-pptx e arricchito con officecli."
    O validate $p.dst
    O close $p.dst
    Write-Host "OK $($p.dst)"
}
Write-Host "TUTTI I DECK GENERATI"




