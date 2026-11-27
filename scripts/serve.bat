@echo off
rem Start the local preview/update server. ASCII only on purpose:
rem cmd parses batch files with the OEM code page, non-ASCII lines can break parsing.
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
%PYEXE% scripts\serve.py %*
set "RC=%errorlevel%"
if not "%RC%"=="0" (
  echo.
  echo [ERROR] serve.py exited with code %RC%.
  echo         If this window closed immediately, run it from a terminal:
  echo             %PYEXE% scripts\serve.py
  if not defined SR_NO_PAUSE pause
)
exit /b %RC%
