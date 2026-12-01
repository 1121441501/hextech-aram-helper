@echo off
chcp 65001 >nul
title 海克斯大乱斗助手 (ARAM: Mayhem)
cd /d "%~dp0"
echo ============================================
echo   海克斯大乱斗助手 启动中...
echo   访问地址: http://127.0.0.1:3721
echo ============================================
start "" "http://127.0.0.1:3721"
node server/index.js
pause
