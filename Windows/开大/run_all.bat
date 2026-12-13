@echo off
chcp 936 >nul
cd /d "%~dp0"
title 开大安全测试工具包 v2.3

set "PY=python"
where python >nul 2>nul
if not errorlevel 1 goto PY_OK
set "PY=py -3"
where py >nul 2>nul
if not errorlevel 1 goto PY_OK
echo 这台电脑上没有找到 Python 命令。
echo 请先安装 Python 3，安装时勾选 Add Python to PATH，然后重新双击本文件。
pause
exit /b

:PY_OK
:MENU
cls
echo ============================================================
echo    开大 Web 暴露面安全测试工具包  v2.3
echo    全程只读探测 · 所有结果写入本文件夹
echo ============================================================
echo.
echo    请选择运行模式：
echo.
echo      [1] 被动模式      只查公开数据源，不接触目标服务器
echo      [2] 主动模式      直接探测目标端口 443 与 80
echo      [3] 定向深挖      参数注入、上传点、源码派生、子域扩展
echo      [4] 账号保险箱    把测试账号加密存到本地
echo      [5] 学生账号探测  登录后跑同学间越权、学号枚举、XSS
echo      [6] 教师账号探测  登录后跑管理端越权、上传、字段超量
echo      [7] 环境自检      检查 Python、编码、目录、连通性
echo      [8] 生成报告      把已有结果做成可视化页面
echo      [9] 离线自测      验证脚本本身完整可用
echo      [0] 退出
echo.
echo    提示：每项跑完会停住，按任意键回到这个菜单
echo.
set /p MODE=请输入 0 到 9 的数字后回车：

if "%MODE%"=="0" goto BYE
if "%MODE%"=="7" goto ENVONLY
if "%MODE%"=="8" goto REPORT
if "%MODE%"=="9" goto SELFTEST
if "%MODE%"=="6" goto AUTH_T
if "%MODE%"=="5" goto AUTH_S
if "%MODE%"=="4" goto VAULT
if "%MODE%"=="3" goto DEEP
if "%MODE%"=="2" goto ACTIVE
if "%MODE%"=="1" goto PASSIVE
goto MENU

:BACK
echo.
echo ------------------------------------------------------------
echo   本项已完成，结果在 reports 文件夹
echo   按任意键返回主菜单
echo ------------------------------------------------------------
pause >nul
goto MENU

:BYE
echo.
echo 已退出。报告在 reports 文件夹，随时可以重新打开本文件。
ping -n 3 127.0.0.1 >nul
exit /b

:VAULT
cls
echo ---- 账号保险箱 ----
echo   1 新增或覆盖一个账号
echo   2 列出已有条目
echo   3 显示某个账号（要主密码）
echo   4 删除某个条目
echo   5 更换主密码
echo   6 从公开页面找工号或学号
echo   0 返回主菜单
echo.
set /p VOP=请输入 0 到 6：
if "%VOP%"=="1" goto VAULT_ADD
if "%VOP%"=="2" goto VAULT_LIST
if "%VOP%"=="3" goto VAULT_SHOW
if "%VOP%"=="4" goto VAULT_DEL
if "%VOP%"=="5" goto VAULT_PW
if "%VOP%"=="6" goto FINDACC
goto MENU

:VAULT_ADD
echo.
set /p VN=给账号起个名字（例如 student01 或 fjou-teacher）：
%PY% vault.py add --name "%VN%"
chcp 936 >nul
goto BACK

:VAULT_LIST
echo.
%PY% vault.py list
chcp 936 >nul
goto BACK

:VAULT_SHOW
echo.
set /p VN=要显示哪个条目：
%PY% vault.py show --name "%VN%"
chcp 936 >nul
goto BACK

:VAULT_DEL
echo.
set /p VN=要删除哪个条目：
%PY% vault.py remove --name "%VN%"
chcp 936 >nul
goto BACK

:VAULT_PW
echo.
%PY% vault.py passwd
chcp 936 >nul
goto BACK

:FINDACC
echo.
set /p FNAME=你的姓名（可留空）：
set /p FPHONE=你的手机号（可留空）：
echo 公开页面地址，多个用逗号分隔；留空则只扫本地已有数据
set /p FURLS=页面地址：
set "FARGS=--scan"
if not "%FNAME%"=="" set "FARGS=%FARGS% --name %FNAME%"
if not "%FPHONE%"=="" set "FARGS=%FARGS% --phone %FPHONE%"
if not "%FURLS%"=="" set "FARGS=%FARGS% --urls %FURLS%"
%PY% find_account.py %FARGS%
chcp 936 >nul
goto BACK

:AUTH_S
cls
echo ---- 学生账号登录探测 ----
echo 默认目标 authserver.fjou.edu.cn（统一身份认证）
echo 需要先在 [4] 账号保险箱里存好学生账号
echo.
set /p AN=账号条目名（例如 student01）：
if "%AN%"=="" goto MENU
set /p AT=目标域名：
if "%AT%"=="" set "AT=authserver.fjou.edu.cn"
set /p AL=登录页路径：
if "%AL%"=="" set "AL=/authserver/login?type=userNameLogin"
set /p AP=受保护页面（成绩或个人中心）：
if "%AP%"=="" set "AP=/"
set /p ASID=你的学号（可留空，留空跳过枚举检查）：
set /p AID=详情页模板（含 {id}，可留空）：
echo.
echo 正在跑学生账号探测，qps 限速 1 ...
set "AARGS=--vault-item %AN% --target %AT% --login %AL% --protected %AP% --role student --qps 1"
if not "%ASID%"=="" set "AARGS=%AARGS% --student-id %ASID%"
if not "%AID%"=="" set "AARGS=%AARGS% --idor-path %AID%"
%PY% 40_auth_test.py %AARGS%
chcp 936 >nul
echo.
echo 汇总结果并生成报告 ...
%PY% 20_analyze.py
chcp 936 >nul
goto BACK

:AUTH_T
cls
echo ---- 教师账号登录探测 ----
echo 需要先在 [4] 账号保险箱里存好教师账号
echo.
set /p AN=账号条目名（例如 fjou-teacher）：
if "%AN%"=="" goto MENU
set /p AT=目标域名：
if "%AT%"=="" set "AT=www.fjou.cn"
set /p AL=登录页路径：
if "%AL%"=="" set "AL=/hytg_login.jsp"
set /p AP=受保护页面：
if "%AP%"=="" set "AP=/"
echo.
echo 正在跑教师账号探测，qps 限速 1 ...
%PY% 40_auth_test.py --vault-item "%AN%" --target "%AT%" --login "%AL%" --protected "%AP%" --role teacher --qps 1
chcp 936 >nul
echo.
echo 汇总结果并生成报告 ...
%PY% 20_analyze.py
chcp 936 >nul
goto BACK

:ENVONLY
echo.
echo [1/1] 正在做环境自检 ...
%PY% 00_env_check.py
chcp 936 >nul
goto BACK

:REPORT
echo.
echo 正在汇总已生成的结果 ...
%PY% 20_analyze.py
chcp 936 >nul
goto BACK

:SELFTEST
echo.
echo 正在跑离线自测，大约两分钟 ...
%PY% 99_selftest.py
%PY% 98_deep_selftest.py
%PY% 97_auth_selftest.py
chcp 936 >nul
goto BACK

:PASSIVE
echo.
echo [1/3] 环境自检 ...
%PY% 00_env_check.py
chcp 936 >nul
echo.
echo [2/3] 被动模式侦察
%PY% 10_recon.py --passive
chcp 936 >nul
echo.
echo [3/3] 汇总结果并生成报告 ...
%PY% 20_analyze.py
chcp 936 >nul
goto BACK

:ACTIVE
echo.
echo [1/3] 环境自检 ...
%PY% 00_env_check.py
chcp 936 >nul
echo.
echo [2/3] 主动模式侦察，端口 443 与 80
%PY% 10_recon.py --ports 443,80
chcp 936 >nul
echo.
echo [3/3] 汇总结果并生成报告 ...
%PY% 20_analyze.py
chcp 936 >nul
goto BACK

:DEEP
echo.
echo [1/2] 定向深挖，qps 限速 1
%PY% 30_deep_verify.py --targets www.fjou.cn,www.fjrtvu.cn --ports 443 --qps 1
chcp 936 >nul
echo.
echo [2/2] 汇总结果并生成报告 ...
%PY% 20_analyze.py
chcp 936 >nul
goto BACK
