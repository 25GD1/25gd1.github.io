@echo off
title 额度管家
cd /d "%~dp0"

set "NODE_BIN="
where node >nul 2>nul
if not errorlevel 1 set "NODE_BIN=node"
if not defined NODE_BIN if exist "C:\Program Files\nodejs\node.exe" set "NODE_BIN=C:\Program Files\nodejs\node.exe"
if not defined NODE_BIN if exist "C:\Program Files (x86)\nodejs\node.exe" set "NODE_BIN=C:\Program Files (x86)\nodejs\node.exe"
if not defined NODE_BIN if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_BIN=%LOCALAPPDATA%\Programs\nodejs\node.exe"

if not defined NODE_BIN goto NONODE

"%NODE_BIN%" server.js %*
echo.
echo 服务已停止，按任意键关闭窗口。
pause >nul
exit /b 0

:NONODE
echo.
echo   [!] 没有找到 Node.js，没法启动。
echo.
echo   两种解决办法，任选一种：
echo     1. 去 https://nodejs.org 下载安装 LTS 版本，装完再双击本文件
echo     2. 直接双击 index.html，功能一样，但数据只存在浏览器里
echo.
echo   按任意键关闭窗口。
pause >nul
exit /b 1
