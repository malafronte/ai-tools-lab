$ErrorActionPreference = 'Stop'

$cliOnly = $false
$forwarded = New-Object System.Collections.Generic.List[string]

foreach ($arg in $args) {
    if ($arg -eq '--cli-only') {
        $cliOnly = $true
    } else {
        [void]$forwarded.Add($arg)
    }
}

$skillsPath = (Join-Path $env:USERPROFILE '.gemini\config\plugins\google-colab\skills') -replace '\\', '/'
$mcpPython  = Join-Path $env:USERPROFILE '.local\colab-mcp-venv\Scripts\python.exe'
$overlayPath = Join-Path $env:USERPROFILE '.config\opencode\opencode.colab.json'

if ($cliOnly) {
    Remove-Item Env:OPENCODE_CONFIG -ErrorAction SilentlyContinue
    $env:OPENCODE_CONFIG_CONTENT = (@{ skills = @($skillsPath) } | ConvertTo-Json -Compress)
} elseif (Test-Path -LiteralPath $overlayPath) {
    Remove-Item Env:OPENCODE_CONFIG_CONTENT -ErrorAction SilentlyContinue
    $env:OPENCODE_CONFIG = $overlayPath
} else {
    Remove-Item Env:OPENCODE_CONFIG -ErrorAction SilentlyContinue
    $overlay = [ordered]@{
        skills = @($skillsPath)
        mcp    = [ordered]@{
            servers = [ordered]@{
                'colab-mcp' = [ordered]@{
                    type     = 'local'
                    command  = @($mcpPython, '-c', 'from colab_mcp import main; main()')
                    disabled = $false
                }
            }
        }
    }
    $env:OPENCODE_CONFIG_CONTENT = ($overlay | ConvertTo-Json -Depth 6 -Compress)
}

$hasServerMode = $false
foreach ($item in $forwarded) {
    if ($item -eq '--standalone' -or $item -eq '--server' -or $item -like '--server=*') {
        $hasServerMode = $true
        break
    }
}

if (-not $hasServerMode) {
    [void]$forwarded.Add('--standalone')
}

$argsArray = $forwarded.ToArray()
& opencode @argsArray
exit $LASTEXITCODE
