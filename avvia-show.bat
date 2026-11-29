@echo off
rem === Avvio spettacolo (offline) ===
rem Avvia il server Flask, aspetta che risponda, poi apre Chrome con due finestre:
rem   1) PALCO (--app, senza barre): trascinala sul proiettore e premi F per il tutto schermo
rem   2) REGIA (finestra normale): resta sul portatile dell'operatore
rem Chrome usa un profilo dedicato e l'autoplay audio senza click.
setlocal
cd /d "%~dp0"

set "URL=http://127.0.0.1:8000"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "PROFILE=%LOCALAPPDATA%\viz-show-chrome"

rem Server in una finestra minimizzata
start "viz-server" /min python app.py

rem Attesa che il server risponda (max ~20 secondi)
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 40;$i++){ try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 '%URL%/' | Out-Null; $ok=$true; break } catch { Start-Sleep -Milliseconds 500 } }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
    echo Il server non risponde su %URL%. Controlla la finestra "viz-server".
    pause
    exit /b 1
)

if not exist "%CHROME%" (
    echo Chrome non trovato in "%CHROME%"
    pause
    exit /b 1
)

rem Palco: poi sposta questa finestra sul proiettore e premi F
start "" "%CHROME%" --user-data-dir="%PROFILE%" --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-first-run --disable-features=Translate --disable-session-crashed-bubble --disable-infobars --app=%URL%/
rem Regia: finestra normale sul portatile
start "" "%CHROME%" --user-data-dir="%PROFILE%" --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-first-run --disable-features=Translate --disable-session-crashed-bubble --disable-infobars --new-window %URL%/regia

endlocal
