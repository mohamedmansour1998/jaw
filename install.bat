@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "MANSOUR_SRC=%~dp0"
if "%MANSOUR_SRC:~-1%"=="\" set "MANSOUR_SRC=%MANSOUR_SRC:~0,-1%"
set "MANSOUR_LOG=%~dp0install.log"
echo [%date% %time%] install.bat started > "%MANSOUR_LOG%"
echo.
echo ===== Mansour installer / مثبّت منصور =====
echo Log file / ملف التسجيل: %MANSOUR_LOG%
echo.

if not exist "%~dp0install.ps1" goto :nops1
where powershell >nul 2>&1
if errorlevel 1 goto :nopowershell

echo [%time%] unblocking files >> "%MANSOUR_LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Get-ChildItem -LiteralPath $env:MANSOUR_SRC -Recurse -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue } catch {}" >> "%MANSOUR_LOG%" 2>&1

echo [%time%] running install.ps1 >> "%MANSOUR_LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" 2>> "%MANSOUR_LOG%"
set "RC=%errorlevel%"
findstr /c:"PS-STARTED" "%MANSOUR_LOG%" >nul 2>&1
if errorlevel 1 goto :psblocked
echo [%time%] install.ps1 exit code %RC% >> "%MANSOUR_LOG%"
findstr /c:"INSTALL-OK" "%MANSOUR_LOG%" >nul 2>&1
if errorlevel 1 goto :failed
goto :ok

:psblocked
echo [%time%] PS-STARTED marker missing, trying fallback without script file >> "%MANSOUR_LOG%"
echo PowerShell did not run the script file. Trying another way... / PowerShell ما شغّلش ملف السكريبت، بجرّب طريقة تانية...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t = [IO.File]::ReadAllText($env:MANSOUR_SRC + '\install.ps1', [Text.Encoding]::UTF8); Invoke-Expression $t" 2>> "%MANSOUR_LOG%"
set "RC=%errorlevel%"
findstr /c:"PS-STARTED" "%MANSOUR_LOG%" >nul 2>&1
if errorlevel 1 goto :stillblocked
findstr /c:"INSTALL-OK" "%MANSOUR_LOG%" >nul 2>&1
if errorlevel 1 goto :failed
goto :ok

:stillblocked
echo.
echo FAILED at step: starting PowerShell / الخطوة اللي فشلت: تشغيل PowerShell
echo PowerShell is blocked on this PC ^(group policy, antivirus, or SmartScreen^).
echo PowerShell متقفل على الجهاز ده ^(سياسة جهاز أو antivirus أو SmartScreen^).
echo What to do / اللي تعمله:
echo  1. If Windows showed "Windows protected your PC": click More info then Run anyway. / لو ظهرت «Windows protected your PC» اضغط More info ثم Run anyway.
echo  2. Check the antivirus quarantine for install.ps1 and restore it. / شوف حجر الـantivirus ورجّع install.ps1.
echo  3. If this is a work PC, the IT policy may block it: use a personal PC. / لو الجهاز جهاز شغل ممكن سياسة الشركة تمنعه.
goto :end

:nops1
echo FAILED at step: finding install.ps1 / الخطوة اللي فشلت: لقاء install.ps1
echo install.ps1 is not next to install.bat. Extract the WHOLE zip folder first, do not run it from inside the zip.
echo ملف install.ps1 مش جنب install.bat. فك الضغط عن المجلد كله الأول، وما تشغّلش من جوه الـzip. وممكن الـantivirus يكون مسحه.
echo [%time%] install.ps1 not found >> "%MANSOUR_LOG%"
goto :end

:nopowershell
echo FAILED at step: finding PowerShell / الخطوة اللي فشلت: لقاء PowerShell
echo PowerShell was not found on this PC. Windows 10 or newer is required. / PowerShell مش موجود. محتاج ويندوز 10 أو أحدث.
echo [%time%] powershell not found >> "%MANSOUR_LOG%"
goto :end

:failed
echo.
echo ===== FAILED / فشل التثبيت =====
echo Failing step line from the log / سطر الخطوة اللي فشلت:
findstr /c:"FAILED-STEP" /c:"FAILED-REASON" "%MANSOUR_LOG%"
echo ^(Arabic details are in the log / التفاصيل بالعربي في الملف^)
echo.
echo Everything created before the failure was removed. / اللي اتعمل قبل الفشل اتشال.
goto :end

:ok
echo.
echo ===== DONE / تم التثبيت =====
echo Open Mansour from the desktop shortcut. / افتح منصور من الاختصار على سطح المكتب.
goto :end

:end
echo.
echo Full log / التسجيل الكامل: %MANSOUR_LOG%
echo Send this file to Mohamed if something failed. / ابعت الملف ده لمحمد لو حاجة فشلت.
echo.
pause
endlocal
