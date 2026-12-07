@echo off
setlocal
set "PLAYWRIGHT_SKIP_BROWSER_GC=1"
if not exist "%USERPROFILE%\.local\share\playwright-python\.venv\Scripts\python.exe" (
  echo Ambiente Python Playwright non trovato. Consultare la guida del laboratorio. 1>&2
  exit /b 1
)
"%USERPROFILE%\.local\share\playwright-python\.venv\Scripts\python.exe" %*
exit /b %errorlevel%
