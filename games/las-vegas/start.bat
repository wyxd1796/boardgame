@echo off
chcp 65001 >nul
echo ==================================================
echo   LAS VEGAS 클래식 보드게임 서버 시작 중...
echo ==================================================
start "" "http://localhost:3001"
node server.js
pause
