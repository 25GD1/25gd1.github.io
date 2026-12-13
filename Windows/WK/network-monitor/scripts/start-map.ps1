# Network Map - Start (3007)
$DIR = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
function Test-3007 { try { $c = Get-NetTCPConnection -LocalPort 3007 -State Listen -ErrorAction SilentlyContinue; return [bool]$c } catch { return $false } }

Write-Host '==============================================' -ForegroundColor Cyan
Write-Host '  Network Map - Start' -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan

if (Test-3007) {
    Write-Host '[i] Map service already running (port 3007), just opening page'
} else {
    $hub = $null
    try { $hub = Invoke-RestMethod http://127.0.0.1:3006/api/status -TimeoutSec 2 } catch {}
    if ($hub) {
        Write-Host '[start] Hub is running -> restarting geomap via hub'
        # 重启需要密码：从 config.json 读取 adminPassword
        $adminKey = 'FX666'
        try { $adminKey = [string](Get-Content (Join-Path $DIR 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json).adminPassword } catch {}
        Invoke-RestMethod -Method POST -Uri http://127.0.0.1:3006/api/control `
            -Body ('{"id":"geomap","action":"restart","password":' + (ConvertTo-Json $adminKey) + '}') -ContentType 'application/json' | Out-Null
    } else {
        Write-Host '[start] Launching standalone map service...'
        $env:NETMON_STANDALONE = '1'
        Start-Process -FilePath 'node' -ArgumentList 'services/geomap.js' -WorkingDirectory $DIR -WindowStyle Hidden
    }
    $ok = $false
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 700
        if (Test-3007) { $ok = $true; break }
    }
    if ($ok) { Write-Host '[OK] Map service is up' -ForegroundColor Green }
    else { Write-Host '[FAIL] Map service did not start in 20s' -ForegroundColor Red; exit 1 }
}
Start-Process 'http://127.0.0.1:3007'
Write-Host '[done] Page opened'
