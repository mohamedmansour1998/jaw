@echo off
chcp 65001 >nul
cd /d "%~dp0"
start "" /min "%~dp0run-agent.bat"
powershell -NoProfile -ExecutionPolicy Bypass -Command "for($i=0;$i -lt 40;$i++){ try { $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',8765); $c.Close(); exit 0 } catch { Start-Sleep -Milliseconds 500 } }; exit 1" >nul 2>&1
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist "%EDGE%" ( start "" "%EDGE%" --app=http://127.0.0.1:8765/ & exit /b )
set "CHR=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if exist "%CHR%" ( start "" "%CHR%" --app=http://127.0.0.1:8765/ & exit /b )
set "CHR2=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if exist "%CHR2%" ( start "" "%CHR2%" --app=http://127.0.0.1:8765/ & exit /b )
start "" http://127.0.0.1:8765/
