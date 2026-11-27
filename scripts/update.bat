@echo off
rem Rebuild the dataset (online) or offline from the cached snapshot.
rem ASCII only on purpose: cmd parses batch files with the OEM code page.
chcp 65001 >nul
cd /d "%~dp0.."
call "%~dp0_py.bat"
if errorlevel 1 (
  echo [ERROR] Python 3.9+ was not found.
  echo         Install Python 3 from https://www.python.org/downloads/
  echo         and tick "Add python.exe to PATH".
  if not defined SR_NO_PAUSE pause
  exit /b 2
)
%PYEXE% scripts\update.py %*
set "RC=%errorlevel%"
echo.
echo [exit code %RC%]
if "%~1"=="" if not defined SR_NO_PAUSE pause
exit /b %RC%
