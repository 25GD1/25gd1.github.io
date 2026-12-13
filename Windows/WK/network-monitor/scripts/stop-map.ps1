# Network Map - Stop (3007)
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host '  Network Map - Stop' -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan

$c = Get-NetTCPConnection -LocalPort 3007 -State Listen -ErrorAction SilentlyContinue
if (-not $c) {
    Write-Host '[i] Map service is not running'
} else {
    $targetPid = ($c | Select-Object -First 1).OwningProcess
    try {
        Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
        Write-Host ('[OK] Stopped (pid ' + $targetPid + ')') -ForegroundColor Green
    } catch {
        Write-Host '[FAIL] Cannot kill process' -ForegroundColor Red
    }
    Start-Sleep -Seconds 2
    $hub = $null
    try { $hub = Invoke-RestMethod http://127.0.0.1:3006/api/status -TimeoutSec 2 } catch {}
    if ($hub) {
        $g = $hub.services | Where-Object { $_.id -eq 'geomap' }
        if ($g -and $g.enabled) {
            Write-Host '[i] Note: geomap is managed by hub - it may auto-restart in a few seconds.' -ForegroundColor Yellow
            Write-Host '[i] To disable completely: stop it from the 3006 panel, or set services.geomap.enabled=false in config.json'
        }
    }
}
