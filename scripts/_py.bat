@echo off
rem Resolve a usable Python 3 into PYEXE (e.g. "py -3" or "python").
rem Called by serve.bat / update.bat: call "%~dp0scripts\_py.bat"
rem ASCII only: cmd parses batch files with the OEM code page.
setlocal
set "PYEXE="
for %%C in ("py -3" "python" "python3") do (
  if not defined PYEXE (
    %%~C -c "import sys;raise SystemExit(0 if sys.version_info[0]==3 else 1)" >nul 2>nul && set "PYEXE=%%~C"
  )
)
if not defined PYEXE (
  endlocal & set "PYEXE=" & exit /b 1
)
endlocal & set "PYEXE=%PYEXE%"
exit /b 0
