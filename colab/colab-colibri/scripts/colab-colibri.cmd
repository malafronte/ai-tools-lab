@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0colab-colibri.ps1" %*
exit /b %ERRORLEVEL%
