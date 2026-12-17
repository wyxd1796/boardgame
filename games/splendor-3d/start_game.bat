@echo off
pushd "%~dp0"
echo ============================================================
echo   SPLENDOR 3D - Renaissance Tabletop Edition
echo ============================================================
echo Starting server on http://localhost:8765 ...
"%LOCALAPPDATA%\Python\bin\python.exe" -m server.server --port 8765 --open
popd
pause
