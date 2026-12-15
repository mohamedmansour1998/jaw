@echo off
cd /d "%~dp0"
set "PATH=%~dp0node;%PATH%"
if exist "%~dp0mansour.log" for %%F in ("%~dp0mansour.log") do if %%~zF GTR 5000000 move /y "%~dp0mansour.log" "%~dp0mansour.old.log" >nul 2>&1
node agent.mjs serve >> mansour.log 2>&1
