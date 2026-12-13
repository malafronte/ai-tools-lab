@echo off
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0colab-opencode.ps1" %*
exit /b %ERRORLEVEL%
