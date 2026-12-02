<div align="center">

# 海克斯大乱斗助手 · Hextech ARAM Helper

**面向《英雄联盟》海克斯大乱斗（ARAM: Mayhem）的实时胜率分析、客户端联动与局内 OCR 透明悬浮窗助手**

![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=nodedotjs)
![React](https://img.shields.io/badge/React-19%20%2B%20TypeScript-61DAFB?style=flat-square&logo=react)
![Python](https://img.shields.io/badge/Overlay-Python%203.10%2B%20Stdlib-3776AB?style=flat-square&logo=python)
![Mode](https://img.shields.io/badge/Mode-ARAM%3A%20Mayhem-C8AA6E?style=flat-square)

</div>

---

## 项目简介

**海克斯大乱斗助手（Hextech ARAM Helper）** 是一款本地运行的《英雄联盟》海克斯大乱斗（ARAM: Mayhem）辅助工具。工具聚合了当前版本实时海克斯强化胜率、英雄梯队、出装流派、技能加点与国服官方简体中文资源，并结合 **免管理员国服 LCU 联动** 与 **Windows 原生中文 OCR + 透明置顶悬浮窗**，帮助玩家在选人骰子池阶段与局内海克斯三选一瞬间快速做出数据驱动决策。

> 本项目坚持**非侵入式设计**：不注入游戏进程、不读写游戏内存、不挂接渲染钩子，且支持一键切换为完全零接触客户端的「纯查表模式」。

---

## 核心特性

### 1. 实时胜率与英雄深度分析
- **全英雄胜率梯队榜**：同步当前版本全量英雄 OP / T1–T5 梯队、模式胜率、样本场次及招牌海克斯预览；支持中英文/称号检索（快捷键 `/` 聚焦）、定位筛选与多维排序。
- **英雄专属海克斯胜率**：按 **棱彩 / 黄金 / 白银** 分类展示该英雄对应的海克斯胜率、胜率增幅（Lift）、登场率、**第 1–4 轮次选取胜率趋势**，并单独标注低胜率避坑陷阱海克斯。
- **出装流派与技能加点**：提供核心两件套流派、后续高胜率备选装、高胜率单件/棱彩装备、推荐鞋子、召唤师技能、OP.GG 1–15 级完整技能加点及最佳同队队友协同。
- **海克斯三选一决策器 & 全量图鉴**：支持按轮次快速对比任意 3 个海克斯强化并高亮最优项；内置全部 238 个海克斯的全局胜率与适配英雄检索。

### 2. 国服 WeGame 免管理员 LCU 自动识别
- **多策略凭据发现**：自动检索自定义目录、Windows 注册表、常见 WeGame / 腾讯国服安装路径下的 `lockfile` 与 `LeagueClientUx.log`，即使 WeGame 以管理员权限启动客户端，本工具亦**无需管理员权限**即可只读连接。
- **选人 / 骰子池智能联动**：进入选人阶段自动识别己方当前英雄与备战席骰子池英雄，按海克斯大乱斗胜率从高到低排序并提示换选建议。
- **局内自动接管**：支持通过拳头官方只读接口（Live Client Data API `127.0.0.1:2999`）自动识别局内中文/英文英雄名，中途启动助手也可无缝衔接。
- **纯查表模式**：支持在界面一键关闭 LCU 连接，彻底停止所有本地端口与进程扫描。

### 3. 局内原生中文 OCR 与透明置顶悬浮窗
- **Windows 原生 WinRT OCR**：直接调用系统内置 `zh-Hans-CN` OCR 引擎，无需下载深度学习模型，单帧识别耗时约 110–180ms。
- **无侵入透明点击穿透**：悬浮窗采用标准 Win32 透明置顶属性（`WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_NOACTIVATE`），鼠标点击 100% 穿透游戏且不抢焦点，切出 LOL 窗口时自动隐藏，支持 1080p / 2K / 4K 高 DPI 自适应缩放。
- **防误触与防抖动**：
  - 启用 `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`，悬浮窗对系统截屏完全不可见，彻底杜绝 OCR 自捕获循环；
  - 收紧中央卡片识别带并内置聊天框屏蔽、字号过滤与横排卡片几何校验，避免聊天框 pin 海克斯触发误识别；
  - 锁定同组卡片坐标与水平基准线，防止帧间抖动并平滑响应单卡骰子刷新。

---

## 技术架构

```mermaid
flowchart LR
    subgraph Data["公开数据源 + 本地磁盘缓存"]
        D1["ARAM: Mayhem 胜率统计"]
        D2["Riot DataDragon / CommunityDragon (zh_CN)"]
        D3["OP.GG ARAM 技能加点"]
    end

    subgraph Backend["本地 Node.js 服务 (127.0.0.1:3721)"]
        API["Express REST API"]
        LCU["LCU / LiveClient 只读连接器"]
        OCR["OCR 调度与横排卡片匹配"]
    end

    subgraph Native["Windows 本地原生组件"]
        PS["ocrWorker.ps1 (WinRT zh-Hans-CN OCR)"]
        OV["overlay.py (Tkinter 透明置顶穿透窗)"]
    end

    UI["React 19 + TypeScript + Tailwind Web 控制台"]

    Data --> API
    API <--> UI
    LCU --> API
    OCR <--> PS
    OCR --> OV
    OCR <--> API
```

### 目录结构

```text
hextech-aram-helper/
├── client/                     # React 19 + Vite + TypeScript + Tailwind CSS 前端
│   └── src/
│       ├── components/         # 梯队榜、英雄详情、三选一对比、图鉴、LCU 与 OCR 面板
│       ├── api.ts              # 后端 API 封装
│       └── types.ts            # TypeScript 类型定义
├── server/                     # Node.js (ESM) + Express 本地后端
│   ├── index.js                # HTTP 服务与静态资源托管
│   └── services/
│       ├── dataService.js      # 多源数据融合、官中清洗与本地缓存
│       ├── lcuService.js       # 国服 WeGame 免管理员 LCU / LiveClient 识别
│       ├── ocrService.js       # 空间聚类、中文模糊匹配、横排校验与坐标锁定
│       ├── ocrWorker.ps1       # 持久化 Windows 原生中文 OCR 工作进程
│       └── runtime.js          # 源码运行与单文件 EXE 运行时路径适配
├── overlay/
│   └── overlay.py              # 无侵入透明穿透置顶悬浮窗（纯 Python 标准库）
├── desktop/
│   └── desktop_app.py          # 原生独立桌面窗口（WebView2）+ 系统托盘常驻程序
├── scripts/
│   └── build-exe.mjs           # Node.js SEA + PyInstaller 单文件 EXE 打包脚本
├── requirements.txt            # 桌面端 Python 依赖（pywebview / pystray / pillow）
├── start.bat                   # Windows 一键启动（独立桌面窗口 + 系统托盘）
└── start-tray.bat              # Windows 静默启动（直接常驻右下角托盘）
```

---

## 快速开始

### 运行环境要求

- **操作系统**：Windows 10（2004 / Build 19041+）或 Windows 11（内置 WebView2 运行时与简体中文 OCR）
- **Node.js**：`20.x` 或以上（推荐 `22+` / `24+`）
- **Python**：`3.10` 或以上（悬浮窗纯标准库；原生独立桌面窗口 + 托盘需安装 `requirements.txt`）

### 方式一：源码安装与运行

```powershell
# 1. 克隆仓库
git clone https://github.com/1121441501/hextech-aram-helper.git
cd hextech-aram-helper

# 2. 安装依赖并编译前端
npm install
npm --prefix client install
pip install -r requirements.txt
npm run build

# 3. 启动（独立桌面窗口 + 系统托盘，不依赖浏览器）
npm start
# 或双击根目录 start.bat；如需直接静默启动到右下角托盘，双击 start-tray.bat 或运行 npm run start:tray
```

- **托盘常驻体验**：点击主窗口右上角 `✕` 会自动最小化到右下角系统托盘继续运行 LCU 与 OCR 悬浮窗；左键点击托盘图标恢复主窗口，右键托盘可开关 OCR、立即扫一次、预览悬浮窗或彻底退出。
- **开发调试模式**（使用浏览器 + Vite 前端热更新）：

```powershell
npm run dev
```

### 方式二：打包 Windows 单文件独立可执行程序（EXE）

如需在未安装 Node.js / Python 的电脑上免环境运行，可使用内置打包脚本（构建机需额外安装 `pyinstaller` 与 `requirements.txt`）：

```powershell
pip install -r requirements.txt pyinstaller
npm run build:exe
```

构建完成后将在 `release/海克斯大乱斗助手.exe` 生成单文件可执行程序（内嵌原生 WebView2 桌面窗 + 系统托盘 + 透明悬浮窗），双击即可独立运行，无需浏览器。

---

## 局内使用指南

1. **游戏窗口模式**：请在《英雄联盟》局内「视频设置」中将显示模式设为 **「无边框」**（全屏独占模式下 Windows 无法在游戏画面上方叠放非注入悬浮窗）。
2. **国服 WeGame 目录配置**：如客户端安装在非默认盘符导致未能自动识别，点击页面顶部 **「国服路径 / 开关」**，填入国服目录（例如 `D:\WeGameApps\英雄联盟`）并保存扫描即可。
3. **预览与启动悬浮窗**：点击 **「桌面预览悬浮窗」** 可在不开游戏的情况下验证透明高亮与鼠标穿透效果；对局时点击 **「启动实时 OCR 悬浮窗」** 即可自动监控。

### 全局快捷键

| 快捷键 | 功能说明 |
| :---: | :--- |
| `F8` | 立即执行一次手动 OCR 识别 |
| `F9` | 暂停 / 恢复自动实时扫描 |
| `F10` | 立即隐藏桌面悬浮窗 |
| `/` | 在网页端快速聚焦英雄搜索框 |

---

## 数据来源

- **国服海克斯大乱斗核心胜率数据**：[czgreat/aramhex-data](https://github.com/czgreat/aramhex-data)（**CC BY-NC 4.0** 协议，国服七大区 3,585 万+ 有效对局样本，支持「全体 / 前5%高分 / 中分局 / 娱乐局」四档分段切换，自动双路拉取 GitHub Raw / jsDelivr CDN 并缓存到本地）
- **官方简体中文名称、描述与图标**：Riot Games DataDragon & CommunityDragon（`zh_CN`）
- **技能加点顺序**：OP.GG ARAM 公开统计接口

---

## 安全与免责声明

1. **只读与非侵入原则**：本工具仅使用 `GET` 请求访问本地 LCU API 与拳头官方公开的 Live Client Data API，不注入游戏进程、不读写内存、不修改游戏文件、不提供任何自动选人/按键宏等自动化功能；悬浮窗为独立透明系统窗口，不 Hook 游戏图形接口。
2. **第三方工具风险提示**：本工具为开源个人学习与数据查询项目，非 Riot Games 或腾讯官方产品。如您对客户端交互存在顾虑，建议在界面开启 **「纯查表模式」**，即可在完全不接触游戏客户端的前提下使用全部查表与三选一功能。
3. **版权声明**：*Hextech ARAM Helper* 未经 Riot Games 认可，且不反映 Riot Games 或任何正式参与制作或管理 Riot Games 资产的个人的观点或意见。Riot Games 及《英雄联盟》（League of Legends）均为 Riot Games, Inc. 的商标或注册商标。
