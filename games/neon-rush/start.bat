@echo off
chcp 65001 >nul
echo ==================================================
echo   NEON RUSH 멀티플레이 보드게임 서버 시작 중...
echo ==================================================
start "" "http://localhost:3000"
node server.js
pause
