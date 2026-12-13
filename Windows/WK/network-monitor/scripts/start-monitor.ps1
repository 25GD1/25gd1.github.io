# 网络监控中心 · 启动入口（兼容旧调用方式）
# 真正的启动逻辑在 boot.js：纯 node、按真实端口就绪推进、不走固定 sleep。
# 旧实现保留在 start-monitor.old.ps1（如需回退，直接换回来即可）。
$ErrorActionPreference = 'Continue'
& node (Join-Path $PSScriptRoot 'boot.js')
exit $LASTEXITCODE
