# Controlla la dimensione delle immagini di una slide nel .pptx convertito.
# Il convertitore misura l'HTML: la larghezza CSS (max-width) dell'<img> deve
# coincidere con l'ext del <p:pic> nel file OOXML (1 px = 9525 EMU).
# Uso:  .\pptx-image-size.ps1 -Pptx deck.pptx -Slide 1
param(
    [Parameter(Mandatory = $true)][string]$Pptx,
    [int]$Slide = 1
)

if (-not (Test-Path -LiteralPath $Pptx)) { throw "pptx non trovato: $Pptx" }
$tmp = Join-Path $env:TEMP ("pptx-chk-" + [guid]::NewGuid().ToString("N"))
Expand-Archive -Path $Pptx -DestinationPath $tmp -Force
try {
    $xml = Get-Content -Raw (Join-Path $tmp "ppt\slides\slide$Slide.xml")
    $pics = [regex]::Matches($xml, '<p:pic>[\s\S]{0,900}')
    if ($pics.Count -eq 0) { Write-Output "slide $Slide : nessuna immagine"; exit 0 }
    foreach ($pic in $pics) {
        $ext = [regex]::Match($pic.Value, '<a:ext cx="(\d+)" cy="(\d+)"')
        if ($ext.Success) {
            $w = [math]::Round([long]$ext.Groups[1].Value / 9525)
            $h = [math]::Round([long]$ext.Groups[2].Value / 9525)
            Write-Output "slide $Slide : immagine ${w}x${h} px"
        }
    }
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
