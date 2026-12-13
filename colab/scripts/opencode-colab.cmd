@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0opencode-colab.ps1" %*
exit /b %ERRORLEVEL%
