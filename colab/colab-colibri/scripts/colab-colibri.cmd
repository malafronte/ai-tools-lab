@echo off
setlocal
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8:replace"
where pwsh.exe >nul 2>nul
if %ERRORLEVEL%==0 (
  pwsh.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0colab-colibri.ps1" %*
  exit /b %ERRORLEVEL%
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0colab-colibri.ps1" %*
exit /b %ERRORLEVEL%
