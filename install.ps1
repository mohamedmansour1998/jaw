# تثبيت منصور. من غير صلاحيات أدمن. كل خطوة بتتسجل في install.log جنب install.bat.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}

$src = if ($env:MANSOUR_SRC) { $env:MANSOUR_SRC.TrimEnd('\') } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$log = if ($env:MANSOUR_LOG) { $env:MANSOUR_LOG } else { Join-Path $src 'install.log' }
$script:step = 'البداية'
$script:created = @()
$script:startupLnk = $null
$script:desktopLnk = $null
$dest = Join-Path $env:LOCALAPPDATA 'Mansour'

function Log([string]$m) {
    $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m
    try { Add-Content -Path $log -Value $line -Encoding UTF8 } catch {}
    Write-Host $m
}
function Step([string]$name) { $script:step = $name; Log ('>> ' + $name) }

function Rollback {
    Log 'بشيل اللي اتعمل قبل الفشل...'
    foreach ($p in @($script:startupLnk, $script:desktopLnk)) { if ($p -and (Test-Path $p)) { try { Remove-Item -Force $p } catch { Log ('مقدرتش أشيل ' + $p) } } }
    foreach ($c in $script:created) { if (Test-Path $c) { try { Remove-Item -Recurse -Force $c } catch { Log ('مقدرتش أشيل ' + $c + ': ' + $_.Exception.Message) } } }
}

function Fail([string]$msg, [string]$next) {
    Log ''
    Log ('FAILED-STEP: ' + $script:step)
    Log ('FAILED-REASON: ' + $msg)
    Log ('فشل التثبيت عند الخطوة: ' + $script:step)
    Log ('السبب: ' + $msg)
    if ($next) { Log ('اللي تعمله: ' + $next) }
    Rollback
    Log ('ملف التسجيل: ' + $log)
    exit 1
}

# بيشغّل برنامج خارجي من غير ما stderr بتاعه يوقف السكريبت (npm بيكتب تحذيرات على stderr)
function Run-Native([string]$exe, [string[]]$args2) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if (-not (Test-Path $exe)) { Log ('   مش لاقي الملف: ' + $exe); return 127 }
        $out = & $exe @args2 2>&1 | ForEach-Object { $_.ToString() }
        $code = $LASTEXITCODE
    } catch {
        Log ('   فشل تشغيل ' + $exe + ': ' + $_.Exception.Message)
        return 126
    } finally { $ErrorActionPreference = $prev }
    foreach ($l in $out) { Log ('   ' + $l) }
    return $code
}

try {
    Log '=== منصور: بدء التثبيت ==='
    Log ('PS-STARTED')
    Log ('PowerShell: ' + $PSVersionTable.PSVersion + ' | ويندوز: ' + [Environment]::OSVersion.VersionString + ' | 64 بت: ' + [Environment]::Is64BitOperatingSystem)
    Log ('المستخدم: ' + $env:USERNAME + ' | مصدر التثبيت: ' + $src)
    Log ('هدف التثبيت: ' + $dest)
    try { Log ('سياسات التنفيذ: ' + ((Get-ExecutionPolicy -List | ForEach-Object { $_.Scope.ToString() + '=' + $_.ExecutionPolicy.ToString() }) -join ', ')) } catch {}
    Log ('بروكسي: HTTP_PROXY=' + $env:HTTP_PROXY + ' HTTPS_PROXY=' + $env:HTTPS_PROXY)
    if ($dest -match '[^\u0000-\u007F]') { Log 'تحذير: اسم المستخدم فيه حروف غير إنجليزية. لو حصلت مشاكل غريبة في المسار، قول لمحمد.' }

    Step '1/7 فحص الجهاز والملفات'
    if ($PSVersionTable.PSVersion.Major -lt 5) { Fail 'نسخة PowerShell قديمة (أقل من 5).' 'محتاج ويندوز 10 أو أحدث.' }
    if (-not [Environment]::Is64BitOperatingSystem) { Fail 'ويندوز 32 بت.' 'منصور محتاج ويندوز 64 بت.' }
    foreach ($need in 'agent.mjs', 'server.mjs', 'analyst.mjs', 'logger.mjs', 'chat.mjs', 'scheduler.mjs', 'config.mjs', 'xlsxAppend.mjs', 'package.json', 'run-agent.bat', 'open-ui.bat') {
        if (-not (Test-Path (Join-Path $src $need))) { Fail ('الملف ' + $need + ' مش موجود جنب المثبّت.') 'ممكن antivirus مسح ملف، أو الـzip اتفك ناقص. فك الضغط عن المجلد كله من جديد وشغّل install.bat تاني. لو الـantivirus مسح ملف، استثني المجلد وارجع.' }
    }
    if (-not (Test-Path (Join-Path $src 'lib\sheet\index.js'))) { Fail 'مجلد lib ناقص.' 'فك الضغط عن المجلد كله من جديد.' }
    try { Unblock-File -Path (Join-Path $src '*') -ErrorAction SilentlyContinue } catch {}

    Step '2/7 نسخ البرنامج'
    $existed = Test-Path $dest
    try { New-Item -ItemType Directory -Force -Path $dest | Out-Null } catch { Fail ('مقدرتش أعمل الفولدر ' + $dest + ': ' + $_.Exception.Message) 'اتأكد إن مفيش برنامج حماية بيمنع الكتابة.' }
    if (-not $existed) { $script:created += $dest }
    if ($src.TrimEnd('\') -ne $dest.TrimEnd('\')) {
        foreach ($f in 'agent.mjs', 'analyst.mjs', 'config.mjs', 'logger.mjs', 'xlsxAppend.mjs', 'chat.mjs', 'scheduler.mjs', 'server.mjs', 'package.json', 'run-agent.bat', 'open-ui.bat', 'README-ar.txt') {
            $from = Join-Path $src $f
            if (Test-Path $from) { try { Copy-Item -LiteralPath $from -Destination (Join-Path $dest $f) -Force } catch { Fail ('نسخ ' + $f + ' فشل: ' + $_.Exception.Message) 'اقفل أي نسخة منصور شغالة وجرّب تاني.' } }
        }
        foreach ($d in 'lib', 'node_modules') {
            $from = Join-Path $src $d
            if (Test-Path $from) {
                $to = Join-Path $dest $d
                try {
                    New-Item -ItemType Directory -Force -Path $to | Out-Null
                    Copy-Item -Path (Join-Path $from '*') -Destination $to -Recurse -Force
                } catch { Fail ('نسخ ' + $d + ' فشل: ' + $_.Exception.Message) 'اقفل أي نسخة منصور شغالة، وتأكد إن الـantivirus مش بيحجز الملفات، وجرّب تاني.' }
            }
        }
    }
    if (-not (Test-Path (Join-Path $dest 'tasks.json'))) { try { Set-Content -Path (Join-Path $dest 'tasks.json') -Value '[]' -Encoding UTF8 } catch {} }
    try { Unblock-File -Path (Join-Path $dest '*') -ErrorAction SilentlyContinue } catch {}

    Step '3/7 فحص Node'
    $nodeDir = Join-Path $dest 'node'
    $nodeExe = $null
    $sys = Get-Command node -ErrorAction SilentlyContinue
    if ($sys) {
        try {
            $v = (& $sys.Source -v 2>&1 | Out-String).Trim().TrimStart('v')
            Log ('لقيت Node على الجهاز: ' + $v + ' في ' + $sys.Source)
            if ([int]($v.Split('.')[0]) -ge 18) { $nodeExe = $sys.Source }
        } catch { Log ('Node الموجود مش شغال: ' + $_.Exception.Message) }
    }
    if (-not $nodeExe -and (Test-Path (Join-Path $nodeDir 'node.exe'))) { $nodeExe = Join-Path $nodeDir 'node.exe'; Log 'استخدمت Node المنزّل قبل كده.' }
    if (-not $nodeExe) {
        Step '3/7 تنزيل Node'
        try { $idx = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -TimeoutSec 30 }
        catch { Fail ('مقدرتش أوصل لـnodejs.org: ' + $_.Exception.Message) ('اتأكد من الإنترنت، أو إن الـantivirus/الجدار الناري/البروكسي مش بيحجب nodejs.org. بديل يدوي: نزّل «Windows Binary (.zip) 64-bit» من nodejs.org، وفك ضغطه، وانسخ محتواه جوه ' + $nodeDir + ' (لازم node.exe يبقى هناك مباشرة)، وشغّل install.bat تاني.') }
        $rel = $idx | Where-Object { $_.lts -and $_.version -like 'v22.*' -and ($_.files -contains 'win-x64-zip') } | Select-Object -First 1
        if (-not $rel) { Fail 'مالقيتش نسخة Node 22 مناسبة في فهرس nodejs.org.' ('استخدم البديل اليدوي: نزّل Node zip 64-bit وفك ضغطه جوه ' + $nodeDir + ' وشغّل install.bat تاني.') }
        $ver = $rel.version
        $zip = Join-Path $env:TEMP ('node-' + $ver + '.zip')
        $url = 'https://nodejs.org/dist/' + $ver + '/node-' + $ver + '-win-x64.zip'
        Log ('بنزّل ' + $url)
        try { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip -TimeoutSec 900 }
        catch { Fail ('تنزيل Node فشل: ' + $_.Exception.Message) ('غالبًا الإنترنت أو بروكسي أو antivirus/SmartScreen حاجب التنزيل. جرّب شبكة تانية، أو استخدم البديل اليدوي: نزّل Node zip 64-bit من nodejs.org وفك ضغطه جوه ' + $nodeDir + ' وشغّل install.bat تاني.') }
        if (-not (Test-Path $zip) -or (Get-Item $zip).Length -lt 10MB) { Fail 'ملف Node المنزّل ناقص أو صغير جدًا (ممكن الـantivirus حجزه).' ('شوف الـantivirus quarantine، أو استخدم البديل اليدوي (نزّل Node zip وفك ضغطه جوه ' + $nodeDir + ').') }
        try {
            $sums = (Invoke-WebRequest -UseBasicParsing -Uri ('https://nodejs.org/dist/' + $ver + '/SHASUMS256.txt') -TimeoutSec 60).Content
            $line = ($sums -split "`n" | Where-Object { $_ -match ('node-' + [regex]::Escape($ver) + '-win-x64\.zip') } | Select-Object -First 1)
            if (-not $line) { throw 'مفيش سطر بصمة للملف' }
            $expected = ($line.Trim() -split '\s+')[0].ToLower()
        } catch { Remove-Item $zip -Force -ErrorAction SilentlyContinue; Fail ('مقدرتش أجيب بصمة التحقق: ' + $_.Exception.Message) 'جرّب تاني، أو استخدم البديل اليدوي.' }
        $actual = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLower()
        if ($expected -ne $actual) { Remove-Item $zip -Force -ErrorAction SilentlyContinue; Fail 'بصمة ملف Node مش مطابقة، فمش هكمل بملف ممكن يكون تالف أو متعدّل.' 'جرّب تاني على شبكة تانية.' }
        Log 'البصمة مطابقة.'
        Step '3/7 فك ضغط Node'
        $tmp = Join-Path $env:TEMP ('node-extract-' + $ver)
        try {
            if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            [IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp)
            if (Test-Path $nodeDir) { Remove-Item -Recurse -Force $nodeDir }
            Move-Item -LiteralPath (Join-Path $tmp ('node-' + $ver + '-win-x64')) -Destination $nodeDir
            Remove-Item $zip -Force -ErrorAction SilentlyContinue
            Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
        } catch { Fail ('فك ضغط Node فشل: ' + $_.Exception.Message) ('ممكن antivirus بيحجز node.exe. استثني الفولدر ' + $dest + ' وشغّل install.bat تاني.') }
        $nodeExe = Join-Path $nodeDir 'node.exe'
        if (-not (Test-Path $nodeExe)) { Fail 'node.exe مش موجود بعد الفك (الـantivirus ممكن يكون مسحه).' ('استثني الفولدر ' + $dest + ' في الـantivirus وشغّل install.bat تاني.') }
    }
    $nv = ''
    try { $nv = (& $nodeExe -v 2>&1 | Out-String).Trim() } catch { $nv = $_.Exception.Message }
    if ($LASTEXITCODE -ne 0 -or $nv -notmatch '^v\d') { Fail ('Node موجود بس مش بيشتغل: ' + $nv) ('ممكن antivirus بيمنع تشغيله. استثني الفولدر ' + $dest + ' وشغّل install.bat تاني.') }
    Log ('Node جاهز: ' + $nv + ' (' + $nodeExe + ')')
    $nodeBin = Split-Path -Parent $nodeExe
    $env:PATH = $nodeBin + ';' + $env:PATH

    Step '4/7 مكتبة التحكم في المتصفح'
    if (Test-Path (Join-Path $dest 'node_modules\puppeteer-core\package.json')) {
        Log 'المكتبة موجودة جوه الحزمة، مفيش تنزيل.'
    } else {
        Log 'المكتبة مش في الحزمة، هنزّلها بـnpm.'
        $npm = $null
        foreach ($cand in 'npm.cmd', 'npm.bat', 'npm') {
            $p2 = Join-Path $nodeBin $cand
            if (Test-Path $p2) { $npm = $p2; break }
            $c = Get-Command $cand -ErrorAction SilentlyContinue
            if ($c) { $npm = $c.Source; break }
        }
        if (-not $npm) { Fail 'npm مش موجود جنب Node.' 'استخدم Node من nodejs.org (الـzip الكامل فيه npm).' }
        Log ('npm: ' + $npm)
        Push-Location $dest
        try { $code = Run-Native $npm @('install', '--omit=dev', '--no-audit', '--no-fund') } finally { Pop-Location }
        if ($code -ne 0 -or -not (Test-Path (Join-Path $dest 'node_modules\puppeteer-core\package.json'))) { Fail ('تنزيل مكتبة puppeteer-core بـnpm فشل (كود ' + $code + '). ده فشل npm مش فشل Node.') 'غالبًا بروكسي أو إنترنت. لو الشبكة ورا بروكسي: npm config set proxy http://العنوان:البورت ثم npm config set https-proxy http://العنوان:البورت وشغّل install.bat تاني. التفاصيل في install.log.' }
    }
    $probe = Join-Path $env:TEMP 'mansour-probe.mjs'
    Set-Content -Path $probe -Value "import('node:url').then(async u=>{const p=await import('node:path');return import(u.pathToFileURL(p.join(process.argv[2],'node_modules','puppeteer-core','lib','esm','puppeteer','puppeteer-core.js')).href)}).then(()=>console.log('puppeteer-ok')).catch(e=>{console.log('puppeteer-fail '+e.message);process.exit(3)})" -Encoding ASCII
    $pc = Run-Native $nodeExe @($probe, $dest)
    Remove-Item $probe -Force -ErrorAction SilentlyContinue
    if ($pc -ne 0) { Fail 'مكتبة المتصفح اتنسخت بس مش بتتحمّل في Node.' 'ابعت install.log لمحمد.' }

    Step '5/7 فحص المتصفح'
    $browser = @(
        ($env:ProgramFiles + '\Google\Chrome\Application\chrome.exe'),
        (${env:ProgramFiles(x86)} + '\Google\Chrome\Application\chrome.exe'),
        ($env:LOCALAPPDATA + '\Google\Chrome\Application\chrome.exe'),
        (${env:ProgramFiles(x86)} + '\Microsoft\Edge\Application\msedge.exe'),
        ($env:ProgramFiles + '\Microsoft\Edge\Application\msedge.exe')
    ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $browser) { Fail 'مالقيتش Chrome ولا Edge.' 'ثبّت Chrome من google.com/chrome وشغّل install.bat تاني.' }
    Log ('المتصفح: ' + $browser)

    Step '6/7 الاختصارات والتشغيل عند الدخول (من غير أدمن)'
    $ws = $null
    try { $ws = New-Object -ComObject WScript.Shell } catch { Log ('تحذير: WScript.Shell مش متاح: ' + $_.Exception.Message) }
    $desktop = ''
    $startup = ''
    try { $desktop = [Environment]::GetFolderPath('Desktop') } catch {}
    try { $startup = [Environment]::GetFolderPath('Startup') } catch {}
    if (-not $desktop) { Log 'تحذير: معرفتش ألاقي سطح المكتب.' }
    if (-not $startup) { Log 'تحذير: معرفتش ألاقي فولدر Startup.' }
    $mk = {
        param($dir, $names, $target)
        if (-not $ws -or -not $dir -or -not (Test-Path $dir)) { return $null }
        foreach ($n in $names) {
            try {
                $p = Join-Path $dir $n
                $l = $ws.CreateShortcut($p)
                $l.TargetPath = $target
                $l.WorkingDirectory = $dest
                $l.WindowStyle = 7
                $l.Save()
                if (Test-Path $p) { return $p }
            } catch { Log ('اختصار ' + $n + ' فشل: ' + $_.Exception.Message) }
        }
        return $null
    }
    $script:desktopLnk = & $mk $desktop @('منصور.lnk', 'Mansour.lnk') (Join-Path $dest 'open-ui.bat')
    if ($script:desktopLnk) {
        Log ('اختصار سطح المكتب: ' + $script:desktopLnk)
    } else {
        Log 'تحذير: مقدرتش أعمل اختصار على سطح المكتب، بجرّب ملف bat بدال منه.'
        try {
            if ($desktop -and (Test-Path $desktop)) {
                $fb = Join-Path $desktop 'Mansour.bat'
                $body = "@echo off`r`nstart `"`" `"" + (Join-Path $dest 'open-ui.bat') + "`"`r`n"
                try { Set-Content -Path $fb -Value $body -Encoding Oem -ErrorAction Stop } catch { Set-Content -Path $fb -Value $body -Encoding Default }
                $script:desktopLnk = $fb
                Log ('بديل على سطح المكتب: ' + $fb)
            }
        } catch { Log ('تحذير: البديل كمان فشل: ' + $_.Exception.Message) }
    }
    if (-not $script:desktopLnk) { Log ('تحذير: مفيش اختصار على سطح المكتب. تشغّل منصور من: ' + (Join-Path $dest 'open-ui.bat')) }
    $script:startupLnk = & $mk $startup @('Mansour.lnk') (Join-Path $dest 'run-agent.bat')
    if (-not $script:startupLnk) { Log 'تحذير: مقدرتش أسجّل التشغيل عند دخول ويندوز. منصور هيشتغل بس لما تفتحه من الاختصار.' } else { Log ('تشغيل عند الدخول: ' + $script:startupLnk) }

    Step '7/7 واتساب ويب (مرة واحدة)'
    Log 'هيتفتح واتساب ويب. امسح الـQR من تليفونك مرة واحدة، وبعدين اقفل النافذة.'
    $env:AGENT_HOME = $dest
    $env:AGENT_CHROME = $browser
    try {
        $lc = Run-Native $nodeExe @((Join-Path $dest 'agent.mjs'), 'login')
        if ($lc -ne 0) { Log ('تحذير: خطوة واتساب خلصت بكود ' + $lc + '. التثبيت كمّل، وتقدر تعيدها بعدين: node agent.mjs login') }
    } catch { Log ('تحذير: خطوة واتساب فشلت: ' + $_.Exception.Message + '. التثبيت كمّل.') }
    Step 'تشغيل منصور'
    try { Start-Process -FilePath (Join-Path $dest 'open-ui.bat') -WindowStyle Minimized } catch { Log ('تحذير: مقدرتش أشغّله تلقائي: ' + $_.Exception.Message) }
    Log ''
    Log '=== تم التثبيت ==='
    Log 'افتح منصور من الاختصار اللي على سطح المكتب، واختار الفولدرات من أول شاشة.'
    Log ('INSTALL-OK')
    exit 0
} catch {
    Fail ('خطأ غير متوقع: ' + $_.Exception.Message + ' | ' + $_.InvocationInfo.PositionMessage) 'ابعت install.log لمحمد.'
}
