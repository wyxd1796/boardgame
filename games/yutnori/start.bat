@echo off
chcp 65001 >nul
echo ==================================================
echo   윷놀이 한마당 멀티플레이 서버 시작 중...
echo ==================================================
start "" "http://localhost:3002"
node server.js
pause
