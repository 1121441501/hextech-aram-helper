@echo off
chcp 65001 >nul
title 海克斯大乱斗助手（托盘静默模式）
cd /d "%~dp0"
node server/index.js --tray
