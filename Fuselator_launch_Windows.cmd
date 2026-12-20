@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Fuselator
pushd "%~dp0" || goto :missing
for %%F in ("server.jl" "setup.jl" "src\Preflight.jl" "Project.toml") do if not exist "%%~F" goto :missing

if defined JULIA_EXE goto :run
for %%J in (julia.exe) do set "JULIA_EXE=%%~$PATH:J"
if defined JULIA_EXE goto :run
for %%J in ("%USERPROFILE%\.juliaup\bin\julia.exe" "%LOCALAPPDATA%\Microsoft\WindowsApps\julia.exe") do if exist "%%~J" set "JULIA_EXE=%%~J"
if defined JULIA_EXE goto :run
for /d %%D in ("%ProgramFiles%\Julia-*" "%LOCALAPPDATA%\Programs\Julia-*") do if exist "%%~D\bin\julia.exe" set "JULIA_EXE=%%~D\bin\julia.exe"
if not defined JULIA_EXE goto :noJulia

:run
"%JULIA_EXE%" --version >nul 2>&1 || goto :noJulia
echo Checking Fuselator and its solvers. Keep this window open while you work.
echo The first launch may take several minutes to download and compile dependencies.
"%JULIA_EXE%" --startup-file=no --project=. server.jl %*
set "result=%errorlevel%"
popd
if "%result%"=="0" exit /b 0
if "%result%"=="-1073741510" exit /b 0
echo Fuselator stopped. See the message above.
pause
exit /b %result%

:noJulia
echo Could not run Julia. Install Julia 1.10 or later ^(1.x^) from https://julialang.org/downloads/
echo Correct JULIA_EXE to point to julia.exe, or remove that variable and relaunch.
pause
exit /b 1

:missing
echo Extract the entire Fuselator folder and keep this launcher beside server.jl.
pause
exit /b 1
