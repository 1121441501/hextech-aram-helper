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

**海克斯大乱斗助手（Hextech ARAM Helper）** 是一款在 Windows 本地运行的《英雄联盟》海克斯大乱斗辅助工具。选人时，助手在客户端旁显示**个人候选、备战席和我方阵容**的英雄胜率与梯度。进入对局后，助手通过 Windows 中文 OCR 识别海克斯卡片并高亮推荐项。打开商店时，还能查看当前英雄的**推荐三件套和鞋子胜率**。

> 本项目坚持**非侵入式设计**：不注入游戏进程、不读写游戏内存、不挂接渲染钩子，且支持一键切换为完全零接触客户端的「纯查表模式」。

---

## 核心特性

### 1. 实时胜率与英雄深度分析

- **全英雄胜率梯队榜**展示 OP / T1–T5 梯度、模式胜率、样本场次和招牌海克斯。按 `/` 聚焦搜索框，输入中英文名或称号查找英雄，也可按定位或梯度筛选。
- **英雄专属海克斯胜率**按棱彩、黄金、白银分类展示胜率、胜率增幅（Lift）、登场率和样本场次，单独标注低胜率强化。
- **出装流派与技能加点**提供核心三件套、单件装备、鞋子、召唤师技能和 OP.GG 加点顺序。
- **三选一决策器与海克斯图鉴**支持手动对比 3 个强化，也可查询各强化的全局胜率与适配英雄。

### 2. 选人胜率浮窗与国服 WeGame 联动

选人浮窗默认开启，通过客户端只读接口（LCU）获取英雄信息。准备确认和等待自己选人时，助手约每 0.5 秒查询一次客户端状态。

| 客户端位置 | 助手显示的内容 |
| --- | --- |
| 中间的 2～3 张个人英雄卡 | **我的可选英雄**按客户端返回顺序展示名称、梯度和胜率，绿色标出胜率最高的候选。选定后自动收起。 |
| 上方共享备战席 | **备选骰子池**按胜率从高到低显示最多 8 名英雄，标出胜率比当前英雄高至少 0.5 个百分点的换选项。 |
| 左侧已选队伍 | **我方阵容**列出队友已选英雄的梯度和胜率。自己的英雄另有排名与推荐海克斯。 |

助手主界面也会显示个人候选，点击英雄可查看详情。进入对局后，助手通过 Live Client Data API（`127.0.0.1:2999`）识别当前英雄，支持对局中途启动。

### 3. 局内原生中文 OCR 与透明置顶悬浮窗

- **卡片识别**支持常规三选一和烬的四选一。助手优先匹配包含标点的完整卡名，结合字号、位置和横排间距过滤聊天消息与说明文字。
- **4K 标题识别**使用 Windows 原生 WinRT OCR。找到卡片后，助手只扫描标题附近的区域，在 3840 × 2160 下保留原始像素。漏卡时会扩大扫描范围。
- **单卡重随**后，识别到新卡和同排另一张卡时，助手会在当次扫描更新胜率和推荐。自动扫描的默认间隔为 450 毫秒。若三张卡暂时只读到原来的两张，会保留原结果约 2 秒，减少闪烁。
- 按 **`Alt+Tab`** 切出游戏时，助手隐藏浮窗并保留上次结果。切回后，浮窗重新置顶并根据新画面更新。
- **局内浮窗**支持鼠标点击穿透。在支持的 Windows 系统上，助手会尝试将浮窗排除在截图之外，避免 OCR 读到浮窗上的文字。

### 4. 商店浮窗（测试中）

- 打开商店，商店上方按购买顺序显示当前英雄的**推荐三件套、组合胜率和样本场次**。使用数据源中排名最靠前、三件装备名称齐全的组合。关闭商店后浮窗自动收起。
- 展开鞋子栏时，助手在识别到的鞋子图标或名称旁显示胜率。图标被遮挡、未展开或显示空间不足时，其余鞋子按名称列在侧栏。绿色标出样本充足的鞋子中胜率最高的一双，`*` 表示样本较少，`—` 表示缺少统计。
- 三件套来自 `core_builds.json`，成装鞋胜率来自 `hero_item_holdings.json`。这两项统计不随助手顶部的分段切换。首次识别商店时，助手在本地缓存鞋子图标用于匹配，截图不上传。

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
        OCR["选人浮窗同步、局内 OCR 与商店推荐"]
    end

    subgraph Native["Windows 本地原生组件"]
        PS["ocrWorker.ps1 (WinRT 中文 OCR + 鞋子图标匹配)"]
        OV["overlay.py (Tkinter 透明置顶穿透窗)"]
    end

    UI["React 19 + TypeScript + Tailwind Web 控制台"]

    Data --> API
    API <--> UI
    LCU --> API
    LCU -->|选人状态| OCR
    Data -->|英雄、强化与装备胜率| OCR
    OCR <--> PS
    OCR <-->|浮窗内容、位置与快捷键| OV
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
│   ├── tests/                  # 选人联动、重随、商店与浮窗恢复的回归测试
│   └── services/
│       ├── dataService.js      # 多源数据融合、官中清洗与本地缓存
│       ├── lcuService.js       # 读取个人候选、备战席、队伍与局内英雄
│       ├── ocrService.js       # 选人浮窗同步、海克斯匹配与重随更新
│       ├── shopService.js      # 商店识别、鞋子定位与图标缓存
│       ├── bootMatcher.cs      # Windows PowerShell 按需加载的多尺寸鞋子图标匹配
│       ├── ocrWorker.ps1       # 自适应截图与 Windows 原生中文 OCR
│       └── runtime.js          # 源码运行与单文件 EXE 运行时路径适配
├── overlay/
│   ├── overlay.py              # 选人、海克斯与商店浮窗（纯 Python 标准库）
│   └── test_shop.py            # 商店浮窗布局与渲染测试
├── desktop/
│   └── desktop_app.py          # 原生独立桌面窗口（WebView2）+ 系统托盘常驻程序
├── scripts/
│   ├── build-exe.mjs           # Node.js SEA + PyInstaller 单文件 EXE 打包脚本
│   └── test-boot-matcher.ps1   # 鞋子图标匹配测试
├── requirements.txt            # 桌面端 Python 依赖（pywebview / pystray / pillow）
├── start.bat                   # Windows 一键启动（独立桌面窗口 + 系统托盘）
└── start-tray.bat              # Windows 静默启动（直接常驻右下角托盘）
```

---

## 快速开始

### 运行环境要求

- **Windows 10**（2004 / Build 19041+）或 **Windows 11**。桌面窗口需要 WebView2 运行时，局内识别需要安装 Windows 简体中文 OCR 语言包。
- 从源码启动或打包时，需要 **Node.js 20+** 和 **Python 3.10+**。桌面窗口和托盘使用的 Python 依赖见 `requirements.txt`。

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
```

也可以双击根目录的 `start.bat` 启动。若希望直接启动到系统托盘，双击 `start-tray.bat` 或运行 `npm run start:tray`。

点击主窗口右上角 `✕` 会将助手最小化到系统托盘。左键点击托盘图标恢复主窗口，右键可开关 OCR、手动扫描、预览浮窗或退出助手。

**更新已有安装时**，先右键点击托盘图标，选择「退出海克斯大乱斗助手」。更新源码后，在项目根目录运行 `npm run build` 重新编译前端，再双击 `start.bat` 启动。使用单文件 EXE 时，按下方步骤重新打包。

### 方式二：打包 Windows 单文件独立可执行程序（EXE）

在构建机上按方式一安装根目录和 `client` 的依赖。打包脚本会复用已有的前端构建产物，因此更新前端后要先重新编译。

```powershell
pip install -r requirements.txt pyinstaller
npm run build
npm run build:exe
```

构建完成后将在 `release/海克斯大乱斗助手.exe` 生成单文件可执行程序（内嵌原生 WebView2 桌面窗 + 系统托盘 + 透明悬浮窗），双击即可独立运行，无需浏览器。

### 开发与测试

- 在项目根目录运行 `npm run dev`，启动本地 API 和支持热更新的 Vite 前端。
- 运行 `node --test`，用模拟数据测试选人联动、单卡重随、四选一、商店开关与浮窗恢复。
- 在 Windows 上运行 `python -m unittest overlay.test_shop` 检查浮窗布局，运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-boot-matcher.ps1` 测试多种分辨率及变暗、灰色的鞋子图标。

---

## 使用指南

### 选人阶段

1. 启动助手和英雄联盟客户端。助手会自动查找 WeGame 和国服常见安装目录下的 `lockfile` 或 `LeagueClientUx.log`，通过 LCU 只读连接客户端。
2. 如果一直提示「未检测到运行中的 LOL 客户端」，打开「国服路径 / 开关」，确认已开启客户端连接，填入游戏目录（例如 `D:\WeGameApps\英雄联盟`），点击「保存并扫描」。
3. 确认「选人T度浮窗」已开启。进入选人界面后，在客户端旁查看「我的可选英雄」。选定英雄后，可对照当前英雄和共享备战席的胜率决定是否换选。

没有进入选人界面时，可点击「模拟选人演示」查看主界面的候选和备战席，点击「退出演示」恢复真实客户端联动。点击「预览选人浮窗」可单独预览浮窗布局 10 秒。

### 局内海克斯选择

1. 在游戏「视频设置」中选择**无边框**模式。多显示器用户请将游戏放在 **Windows 主显示器**上，OCR 从主屏截图。
2. 点击「预览局内浮窗」可在桌面查看 10 秒示例。对局时点击「启动实时 OCR 悬浮窗」，切回游戏后，助手会自动识别海克斯卡片。
3. 如果重随后仍显示旧卡，或切回游戏后浮窗尚未恢复，等卡名显示完整后按 `F8` 手动扫描。自动扫描需要至少两张同排卡片，手动扫描可显示单张匹配结果。

### 局内商店

1. 在助手里选中英雄，点击「预览商店浮窗」，可在桌面预览 10 秒。进入对局后助手优先使用客户端识别到的英雄。
2. 保持「商店浮窗」开启，点击「启动实时 OCR 悬浮窗」。在主显示器上打开游戏商店，展开鞋子栏查看各双鞋的胜率。无需绑定商店快捷键。
3. 若只看到鞋名列表，保持鞋子栏展开，等待下一次扫描。首次下载图标或图标匹配失败时仍可查看列表。单独关闭「商店浮窗」可继续使用海克斯识别。

### 快捷键

浮窗进程运行时，`F8`、`F9` 和 `F10` 为全局快捷键。

| 快捷键 | 功能说明 |
| :---: | :--- |
| `F8` | 立即执行一次手动 OCR 识别 |
| `F9` | 暂停 / 恢复自动实时扫描 |
| `F10` | 清除当前浮窗。自动扫描仍会继续，再次识别到卡片时浮窗会重新出现 |
| `/` | 在助手主界面聚焦英雄搜索框 |

---

## 数据来源

- **国服海克斯大乱斗胜率数据**支持「全体 / 前5%高分 / 中分局 / 娱乐局」四档分段。助手按优先级尝试多个镜像，统计数据在本地缓存 12 小时。数据采用 CC BY-NC 4.0 协议。[czgreat/aramhex-data](https://github.com/czgreat/aramhex-data)
- **官方简体中文名称、描述与图标**：Riot Games DataDragon & CommunityDragon（`zh_CN`）
- **技能加点顺序**：OP.GG ARAM 公开统计接口

---

## 安全与免责声明

1. **只读与非侵入原则**：本工具仅使用 `GET` 请求访问本地 LCU API 与拳头官方公开的 Live Client Data API，不注入游戏进程、不读写内存、不修改游戏文件、不提供任何自动选人/按键宏等自动化功能；悬浮窗为独立透明系统窗口，不 Hook 游戏图形接口。
2. **第三方工具风险提示**：本工具为开源个人学习与数据查询项目，非 Riot Games 或腾讯官方产品。如您对客户端交互存在顾虑，建议在界面开启 **「纯查表模式」**，即可在完全不接触游戏客户端的前提下使用全部查表与三选一功能。
3. **版权声明**：*Hextech ARAM Helper* 未经 Riot Games 认可，且不反映 Riot Games 或任何正式参与制作或管理 Riot Games 资产的个人的观点或意见。Riot Games 及《英雄联盟》（League of Legends）均为 Riot Games, Inc. 的商标或注册商标。
