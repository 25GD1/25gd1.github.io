# 网络监控中心 · 启动/修复脚本
# - hub 未运行 → 后台启动 hub
# - 已运行 → 只重启 缺失/死机（端口未响应） 的服务项，正常的完全不动
# - 全部就绪后自动打开面板与大屏
$ErrorActionPreference = 'Continue'
$DIR = Split-Path -Parent (Split-Path -Parent $PSCommandPath)  # network-monitor 目录
function Get-Status { try { Invoke-RestMethod http://127.0.0.1:3006/api/status -TimeoutSec 2 } catch { $null } }

Write-Host '════════════════════════════════════════════' -ForegroundColor Cyan
Write-Host '  网络监控中心 · 一键启动' -ForegroundColor Cyan
Write-Host '════════════════════════════════════════════' -ForegroundColor Cyan

# 1) hub 在不在
$s = Get-Status
if (-not $s) {
    Write-Host '[启动] 中心枢纽未运行，正在后台拉起...' -ForegroundColor Yellow
    Start-Process -FilePath 'node' -ArgumentList 'hub.js','--no-open' -WorkingDirectory $DIR -WindowStyle Hidden
    $ready = $false
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 700
        $s = Get-Status
        if ($s) { $ready = $true; break }
    }
    if (-not $ready) {
        Write-Host '[失败] hub 20 秒内未就绪，请检查 Node 环境与目录完整性' -ForegroundColor Red
        exit 1
    }
    Write-Host '[OK] 中心枢纽已就绪' -ForegroundColor Green
} else {
    Write-Host '[OK] 中心枢纽已在运行（检测既有服务状态）' -ForegroundColor Green
}

# 2) 等子服务就绪一轮
Start-Sleep -Seconds 3
$s = Get-Status

# 3) 逐项检查：只处理 缺失 / 死机（状态异常或端口未响应）的服务
$fixed = @()
# 停止 / 重启需要密码：从 config.json 读取 adminPassword
$adminKey = 'FX666'
try { $adminKey = [string](Get-Content (Join-Path $DIR 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json).adminPassword } catch {}
foreach ($sv in $s.services) {
    if (-not $sv.enabled) { continue }
    $frozen = ($sv.state -ne 'running') -or ($sv.port -gt 0 -and -not $sv.portOpen)
    if ($frozen) {
        Write-Host ("[修复] {0}（{1}）→ 单独重启" -f $sv.name, $sv.state) -ForegroundColor Yellow
        Invoke-RestMethod -Method POST -Uri http://127.0.0.1:3006/api/control `
            -Body ('{"id":"' + $sv.id + '","action":"restart","password":' + (ConvertTo-Json $adminKey) + '}') `
            -ContentType 'application/json' | Out-Null
        $fixed += $sv.name
    }
}
if ($fixed.Count -gt 0) { Start-Sleep -Seconds 4 } else { Start-Sleep -Seconds 1 }

# 4) 最终状态
$s = Get-Status
Write-Host ''
Write-Host '── 服务状态 ──────────────────────────────'
$allOk = $true
foreach ($sv in $s.services) {
    if (-not $sv.enabled) {
        Write-Host ("  ○ {0,-8} 端口 {1,-5} 已禁用（config.json）" -f $sv.name, $(if ($sv.port) { $sv.port } else { '-' })) -ForegroundColor DarkGray
        continue
    }
    $mark = '●'; $color = 'Green'
    if ($sv.state -ne 'running') { $mark = '○'; $color = 'Red'; $allOk = $false }
    elseif ($sv.port -gt 0 -and -not $sv.portOpen) { $mark = '◐'; $color = 'Yellow'; $allOk = $false }
    Write-Host ("  {0} {1,-8} 端口 {2,-5} {3}" -f $mark, $sv.name, $(if ($sv.port) { $sv.port } else { '-' }), $sv.state) -ForegroundColor $color
}
Write-Host ('  桥接脚本: ' + $(if ($s.bridge.connected) { '已连接' } else { '未连接' }))
if ($fixed.Count -gt 0) { Write-Host ('  本轮修复: ' + ($fixed -join '、')) -ForegroundColor Yellow }
Write-Host ''

# 5) 打开页面（3006/3000/路由器管理页；路由器页用本机浏览器标签去重，避免重复开）
if ($allOk) {
    Write-Host '[完成] 全部服务正常，正在打开页面...' -ForegroundColor Green
} else {
    Write-Host '[警告] 仍有服务未就绪，仅打开面板与路由器页' -ForegroundColor Red
}
Start-Process 'http://127.0.0.1:3006'
Start-Process 'http://127.0.0.1:3000'

# 路由器管理页：检测是否已有本机浏览器标签打开（桥接脚本在线且数据源是 192.168.0.1 = 已打开）
$routerAlreadyOpen = $false
try {
    $s = Get-Status
    if ($s -and $s.bridge.connected -and $s.bridge.info -and ($s.bridge.info.page -match '192\.168\.0\.1')) { $routerAlreadyOpen = $true }
} catch {}
if ($routerAlreadyOpen) {
    Write-Host '[i] 路由器管理页已在浏览器中打开（桥接在线），跳过' -ForegroundColor DarkGray
} else {
    Start-Process 'http://192.168.0.1'
    Write-Host '[i] 已打开路由器管理页（桥接脚本会自动重连）'
}
