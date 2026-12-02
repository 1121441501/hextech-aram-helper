@echo off
chcp 65001 >nul
title 海克斯大乱斗助手 (ARAM: Mayhem)
cd /d "%~dp0"
echo ============================================
echo   海克斯大乱斗助手 启动中...
echo   独立桌面窗口 + 右下角系统托盘（无需浏览器）
echo ============================================
node server/index.js
