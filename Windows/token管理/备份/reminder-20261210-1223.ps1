# 额度管家 · 每日提醒
# 读取同目录 data.json，把临期额度 / 今天没签到 / 没做完的任务汇总成一条提醒。
# 双击「安装每日提醒.bat」可注册成每天 9:00 的提醒；也可以直接运行本文件。
# 加 -Console 参数则只在命令行输出，不弹窗。

param([switch]$Console)

$ErrorActionPreference = 'SilentlyContinue'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dataFile = Join-Path $root 'data.json'

if (-not (Test-Path -LiteralPath $dataFile)) {
    if ($Console) { Write-Output '还没有 data.json，先打开一次额度管家。' }
    exit
}

try {
    $raw = Get-Content -LiteralPath $dataFile -Raw -Encoding UTF8
    $data = $raw | ConvertFrom-Json
} catch {
    if ($Console) { Write-Output 'data.json 读取失败：' + $_.Exception.Message }
    exit
}

if (-not $data -or -not $data.items) { exit }

$today = (Get-Date).Date
$todayStr = $today.ToString('yyyy-MM-dd')
$warnDays = 7
if ($data.settings -and $data.settings.warnDays) { $warnDays = [int]$data.settings.warnDays }

$urgent = @()
$notice = @()
$todo = @()

foreach ($it in $data.items) {
    # 新版按「批次」计算：每笔额度有自己的到期日；旧数据回落到 expireAt / remain
    $batches = @()
    if ($it.batches) { $batches = @($it.batches) }
    elseif ($it.expireAt) { $batches = @([pscustomobject]@{ amount = $it.remain; expireAt = $it.expireAt }) }

    $live = 0
    $deadAmt = 0
    $deadDays = 0
    $soonDay = $null
    $soonAmt = 0

    foreach ($b in $batches) {
        $amt = 0
        if ($null -ne $b.amount -and "$($b.amount)" -ne '') { $amt = [double]$b.amount }
        if (-not $b.expireAt) { $live += $amt; continue }
        $d = [int]([datetime]::ParseExact($b.expireAt, 'yyyy-MM-dd', $null).Date - $today).TotalDays
        if ($d -lt 0) {
            $deadAmt += $amt
            if ((-$d) -gt $deadDays) { $deadDays = (-$d) }
            continue
        }
        $live += $amt
        if ($d -le $warnDays) {
            if ($null -eq $soonDay -or $d -lt $soonDay) { $soonDay = $d }
            $soonAmt += $amt
        }
    }

    if ($deadAmt -gt 0) {
        $urgent += '【已过期】' + $it.name + ' 有 ' + $deadAmt + ' ' + $it.unit + ' 已经过期 ' + $deadDays + ' 天'
    }
    if ($null -ne $soonDay) {
        if ($soonDay -eq 0) {
            $urgent += '【今天到期】' + $it.name + ' 有 ' + $soonAmt + ' ' + $it.unit + ' 今天到期，务必用掉'
        }
        elseif ($soonDay -le 3) {
            $urgent += '【马上到期】' + $it.name + ' 有 ' + $soonAmt + ' ' + $it.unit + ' 还有 ' + $soonDay + ' 天'
        }
        elseif ($soonDay -le $warnDays) {
            $notice += '【临期】' + $it.name + ' 有 ' + $soonAmt + ' ' + $it.unit + ' 还有 ' + $soonDay + ' 天'
        }
    }

    if ($it.claim -and $it.claim.enabled -and $it.claim.lastDate -ne $todayStr) {
        $amt = ''
        if ($it.claim.amount) { $amt = '（+' + $it.claim.amount + ' ' + $it.unit + '）' }
        $todo += $it.name + ' ' + $it.claim.label + $amt
    }

    if ($it.tasks) {
        $undone = @($it.tasks | Where-Object { $_.lastDate -ne $todayStr })
        if ($undone.Count -gt 0) {
            $todo += $it.name + ' 还有 ' + $undone.Count + ' 个任务没做'
        }
    }
}

$lines = @()
if ($urgent.Count -gt 0) { $lines += $urgent }
if ($notice.Count -gt 0) { $lines += $notice }
if ($todo.Count -gt 0) {
    if ($lines.Count -gt 0) { $lines += '——————————————' }
    $lines += $todo
}

if ($lines.Count -eq 0) {
    $msg = '今天没有临期额度，签到和任务也都没有待办。'
    if ($Console) { Write-Output $msg; exit }
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($msg, '额度管家 · ' + $todayStr, 'OK', 'Information')
    exit
}

$msg = '今天是 ' + $todayStr + "`n`n" + ($lines -join "`n") + "`n`n" + '点「确定」打开额度管家去处理。'

if ($Console) {
    Write-Output $msg
    exit
}

Add-Type -AssemblyName System.Windows.Forms
$r = [System.Windows.Forms.MessageBox]::Show($msg, '额度管家 · 今日额度提醒', 'OKCancel', 'Warning')
if ($r -eq 'OK') {
    $bat = Join-Path $root '启动额度管家.bat'
    if (Test-Path -LiteralPath $bat) { Start-Process -FilePath $bat }
}
