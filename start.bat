@echo off
setlocal

cd /d "%~dp0"

rem Persist the casino password for future Command Prompt sessions.
if "%NV_CASINO_ADMIN_PASSWORD%"=="" (
    set /p "NV_CASINO_ADMIN_PASSWORD=Enter a local admin passphrase: "
)
if "%NV_CASINO_ADMIN_PASSWORD%"=="" (
    echo A local admin passphrase is required.
    pause
    exit /b 1
)
setx NV_CASINO_ADMIN_PASSWORD "%NV_CASINO_ADMIN_PASSWORD%" >nul

rem If the casino is already running, just open it.
curl.exe --silent --fail http://localhost:8765/admin.json >nul 2>&1
if not errorlevel 1 (
    start "" "http://localhost:8765"
    exit /b 0
)

set "NODE_EXE="
for /f "delims=" %%N in ('where node.exe 2^>nul') do (
    set "NODE_EXE=%%N"
    goto :node_found
)

if exist "F:\New Folder\node.exe" (
    set "NODE_EXE=F:\New Folder\node.exe"
    goto :node_found
)

echo Node.js was not found. Install Node.js or add it to PATH.
pause
exit /b 1

:node_found
echo Starting Noir ^& Velvet at http://localhost:8765
start "Noir ^& Velvet Server" /D "%~dp0" cmd /k ""%NODE_EXE%" server.js"

rem Wait for the server, then open the lobby.
set "READY="
for /l %%I in (1,1,20) do (
    curl.exe --silent --fail http://localhost:8765/admin.json >nul 2>&1
    if not errorlevel 1 (
        set "READY=1"
        goto :open
    )
    timeout /t 1 /nobreak >nul
)

:open
if defined READY (
    start "" "http://localhost:8765"
) else (
    echo The server did not become ready. Check the Noir ^& Velvet Server window.
)
