# 额度管家 · 每日提醒任务的安装/卸载/试运行
# 一般不用直接跑，双击「设置每日提醒.bat」即可。

param([switch]$Install, [switch]$Uninstall, [switch]$Test)

$TaskName = '额度管家每日提醒'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ps1 = Join-Path $root 'reminder.ps1'

function Show-Menu {
    Write-Output ''
    Write-Output '  ╭────────────────────────────────────────╮'
    Write-Output '  │   额度管家 · 每日提醒设置              │'
    Write-Output '  ╰────────────────────────────────────────╯'
    Write-Output ''
    Write-Output '   1  安装：每天 9:00 自动弹窗提醒'
    Write-Output '   2  取消：删掉这个提醒任务'
    Write-Output '   3  试一下：立刻弹一次提醒看看效果'
    Write-Output '   0  退出'
    Write-Output ''
    $c = Read-Host '   请输入数字'
    switch ($c) {
        '1' { Invoke-Install }
        '2' { Invoke-Uninstall }
        '3' { Invoke-Test }
        default { }
    }
}

function Invoke-Install {
    try {
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}"' -f $ps1)
        $trigger = New-ScheduledTaskTrigger -Daily -At '09:00'
        $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
        Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description '额度管家：每天汇总临期额度与待办' -Force | Out-Null
        Write-Output ''
        Write-Output '   ✅ 已安装：每天 09:00 会自动弹一次提醒。'
        Write-Output '      想改成别的时间，就在「任务计划程序」里找到「额度管家每日提醒」改触发器。'
    } catch {
        Write-Output ''
        Write-Output '   ❌ 安装失败：' + $_.Exception.Message
    }
}

function Invoke-Uninstall {
    try {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop
        Write-Output ''
        Write-Output '   ✅ 已取消每日提醒。'
    } catch {
        Write-Output ''
        Write-Output '   ⚠ 没有找到已安装的提醒任务（可能本来就没装）。'
    }
}

function Invoke-Test {
    & $ps1
    Write-Output ''
    Write-Output '   （上面弹出的窗口就是每天的提醒样式）'
}

if ($Install) { Invoke-Install; exit }
if ($Uninstall) { Invoke-Uninstall; exit }
if ($Test) { Invoke-Test; exit }
Show-Menu
