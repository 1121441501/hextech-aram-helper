@echo off
cd /d "%~dp0"
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList 'server/index.js','--tray' -WorkingDirectory '%~dp0' -WindowStyle Hidden"
exit /b 0
