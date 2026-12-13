# 网络监控中心 · 停止脚本
# 1) 优雅停止：通知 hub 依次关闭全部子服务
# 2) 兜底：5 秒后仍有残留 node 进程（network-monitor 路径）则强制结束
$ErrorActionPreference = 'Continue'
Write-Host '════════════════════════════════════════════' -ForegroundColor Cyan
Write-Host '  网络监控中心 · 一键停止' -ForegroundColor Cyan
Write-Host '════════════════════════════════════════════' -ForegroundColor Cyan

function Test-Alive {
    try { Invoke-RestMethod http://127.0.0.1:3006/api/status -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}
# 停止 / 重启需要密码：从 config.json 读取 adminPassword
$DIR = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$adminKey = 'FX666'
try { $adminKey = [string](Get-Content (Join-Path $DIR 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json).adminPassword } catch {}

# 1) 优雅停止
if (Test-Alive) {
    Write-Host '[停止] 通知中心枢纽关闭全部服务...'
    try { Invoke-RestMethod -Method POST -Uri http://127.0.0.1:3006/api/control `
        -Body ('{"id":"__hub","action":"shutdown","password":' + (ConvertTo-Json $adminKey) + '}') -ContentType 'application/json' -TimeoutSec 3 | Out-Null } catch {}
    # 等待端口释放（最多 6 秒）
    $stopped = $false
    for ($i = 0; $i -lt 12; $i++) {
        Start-Sleep -Milliseconds 500
        if (-not (Test-Alive)) { $stopped = $true; break }
    }
    if ($stopped) { Write-Host '[OK] 全部服务已优雅退出' -ForegroundColor Green }
    else { Write-Host '[警告] hub 未在 6 秒内退出，转强制清理' -ForegroundColor Yellow }
} else {
    Write-Host '[i] hub 未在运行，检查残留进程...'
}

# 2) 兜底：强制清理本目录相关的 node 残留（含孤儿服务）
$nodes = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine -like '*network-monitor*' }
if ($nodes) {
    Write-Host ('[清理] 强制结束 ' + $nodes.Count + ' 个残留 node 进程...')
    foreach ($p in $nodes) {
        try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
        Write-Host ('    已结束 pid=' + $p.ProcessId)
    }
}

# 3) 最终确认
Start-Sleep -Milliseconds 800
$left = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine -like '*network-monitor*' }
if (-not $left -and -not (Test-Alive)) {
    Write-Host '[完成] 全部停止，端口已释放' -ForegroundColor Green
} else {
    Write-Host '[警告] 仍有残留，可手动查看任务管理器中的 node.exe' -ForegroundColor Red
}
