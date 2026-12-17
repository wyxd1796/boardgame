@echo off
chcp 65001 >nul
echo ==================================================
echo   아컴호러형 협력 카드게임 (ARKHAM LCG) 서버 시작
echo ==================================================
start "" "http://localhost:3003"
node server.js
pause
