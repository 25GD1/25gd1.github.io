# ============================================================
# morning_play.ps1  每日 07:30 播放本文件夹中的音频
# - 检索本文件夹音频, 优先级: mp3 > wav > flac > m4a > aac > ogg > wma
# - 同扩展名多个文件时取最近修改的
# - 用 Windows Media Player (wmplayer.exe) 播放
# - 日志: playback_log.txt
# ============================================================

$ErrorActionPreference = "Continue"
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Log = Join-Path $Dir "playback_log.txt"
function Write-Log($msg) {
    [IO.File]::AppendAllText($Log, ("{0:yyyy-MM-dd HH:mm:ss} | {1}" -f (Get-Date), $msg) + [Environment]::NewLine, [Text.Encoding]::UTF8)
}

# ---------- 检索音频 (mp3 优先) ----------
$exts = @("mp3","wav","flac","m4a","aac","ogg","wma")
$audio = $null
foreach ($e in $exts) {
    $c = Get-ChildItem -LiteralPath $Dir -File -Filter ("*." + $e) -ErrorAction SilentlyContinue |
         Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($c) { $audio = $c; break }
}
if (-not $audio) { Write-Log "未找到音频文件, 退出"; exit 1 }
Write-Log ("选中: " + $audio.Name)

# ---------- Windows Media Player 播放 ----------
$wmp = "C:\Program Files\Windows Media Player\wmplayer.exe"
if (-not (Test-Path $wmp)) { $wmp = "C:\Program Files (x86)\Windows Media Player\wmplayer.exe" }
try {
    Start-Process -FilePath $wmp -ArgumentList ('"' + $audio.FullName + '"')
    Write-Log "已用 Windows Media Player 播放"
} catch { Write-Log ("启动播放器失败: " + $_.Exception.Message) }
Write-Log "完成"
