import express from 'express';
import cors from 'cors';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { dataService } from './services/dataService.js';
import { lcuService } from './services/lcuService.js';
import { ocrService } from './services/ocrService.js';
import { runtime } from './services/runtime.js';

const PORT = Number(process.env.PORT || 3721);
const CLI_ARGS = new Set(process.argv.slice(2));
const START_IN_TRAY = CLI_ARGS.has('--tray') || process.env.START_IN_TRAY === '1';
const DISABLE_DESKTOP =
  CLI_ARGS.has('--no-desktop') ||
  process.env.NO_DESKTOP === '1' ||
  process.env.USE_BROWSER === '1';

// Prevent EPIPE/EBADF crashes when running under GUI (no-console) subsystem and tee logs to app.log
process.stdout?.on?.('error', () => {});
process.stderr?.on?.('error', () => {});
if (runtime.isSea && !process.stdout?.isTTY) {
  try {
    const logPath = path.join(runtime.dataDir, 'app.log');
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > 1024 * 1024) {
      fs.writeFileSync(logPath, '', 'utf8');
    }
    const appendLog = (level, args) => {
      try {
        const line = `[${new Date().toISOString()}] [${level}] ${args
          .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
          .join(' ')}\n`;
        fs.appendFileSync(logPath, line, 'utf8');
      } catch {
        // ignore log write failures
      }
    };
    const origLog = console.log.bind(console);
    const origWarn = console.warn.bind(console);
    const origErr = console.error.bind(console);
    console.log = (...args) => {
      appendLog('INFO', args);
      try { origLog(...args); } catch {}
    };
    console.warn = (...args) => {
      appendLog('WARN', args);
      try { origWarn(...args); } catch {}
    };
    console.error = (...args) => {
      appendLog('ERROR', args);
      try { origErr(...args); } catch {}
    };
  } catch {
    // ignore logging setup failures
  }
}

let desktopProc = null;
let desktopReady = false;
let shuttingDown = false;

function openBrowser(url) {
  if (process.platform !== 'win32' || process.env.NO_OPEN_BROWSER === '1') return;
  try {
    const child = spawn('cmd.exe', ['/c', 'start', '', url], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    // ignore browser launch failure
  }
}

function sendToDesktop(payload) {
  if (!desktopProc || !desktopProc.stdin || !desktopProc.stdin.writable) return false;
  try {
    desktopProc.stdin.write(`${JSON.stringify(payload)}\n`);
    return true;
  } catch {
    return false;
  }
}

function launchDesktopShell(url) {
  if (process.platform !== 'win32' || DISABLE_DESKTOP) return;
  if (desktopProc) {
    sendToDesktop({ cmd: 'show' });
    return;
  }

  const args = [...runtime.desktopArgs, '--url', url];
  if (START_IN_TRAY) args.push('--tray');

  try {
    const proc = spawn(runtime.desktopCommand, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
      },
    });
    desktopProc = proc;
    desktopReady = false;

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const evt = JSON.parse(trimmed);
        if (evt.ready) {
          desktopReady = true;
          console.log('[Desktop] 原生桌面窗口与系统托盘已就绪');
        } else if (evt.event === 'quit') {
          gracefulShutdown();
        }
      } catch {
        // ignore non-JSON output
      }
    });

    let stderrBuf = '';
    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) {
        stderrBuf += text + '\n';
        console.warn('[Desktop stderr]', text);
      }
    });

    proc.on('error', (err) => {
      console.warn('[Desktop] 无法启动原生桌面窗口，已回退至浏览器模式:', err.message);
      desktopProc = null;
      openBrowser(url);
    });

    proc.on('exit', (code) => {
      const wasReady = desktopReady;
      desktopProc = null;
      desktopReady = false;
      if (shuttingDown) return;
      if (!wasReady && code !== 0) {
        console.warn(
          `[Desktop] 原生桌面窗口未能启动 (code=${code})，若为源码运行请先执行: pip install -r requirements.txt`
        );
        if (stderrBuf) console.warn(stderrBuf.trim());
        openBrowser(url);
      } else {
        // User cleanly exited from tray menu
        gracefulShutdown();
      }
    });
  } catch (err) {
    console.warn('[Desktop] 启动异常，已回退至浏览器模式:', err.message);
    openBrowser(url);
  }
}

const app = express();
app.use(cors());
app.use(express.json());

// Wire champion name resolver for Live Client Data API (in-game Chinese/English name -> championId)
lcuService.setChampionResolver((name) => {
  const ov = dataService.overviewCache;
  if (!ov || !name) return null;
  const q = String(name).trim().toLowerCase();
  const match = ov.champions.find(
    (c) =>
      c.name.toLowerCase() === q ||
      c.title.toLowerCase() === q ||
      c.fullName.toLowerCase() === q ||
      c.nameEn.toLowerCase() === q ||
      c.alias.toLowerCase() === q
  );
  return match ? match.id : null;
});

// Pre-warm champion augment stats as soon as LCU detects your champion (0ms wait in-game!)
lcuService.setOnChampionDetected((champId) => {
  dataService.prefetchChampion(champId);
});

// Automatically sync ChampSelect floating tier overlay whenever LCU enters/updates/leaves ChampSelect
lcuService.setOnStateChange((status) => {
  ocrService.syncChampSelectOverlay(status).catch((err) => {
    console.warn('[ChampSelectOverlay] sync warning:', err.message);
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/overview', async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    const band = String(req.query.band || 'all');
    const data = await dataService.getOverview(force, band);
    res.json(data);
  } catch (err) {
    console.error('[API /overview]', err);
    res.status(502).json({ error: '拉取国服海克斯大乱斗数据失败', detail: err.message });
  }
});

app.get('/api/champions/:id', async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    const band = String(req.query.band || 'all');
    const detail = await dataService.getChampionDetail(req.params.id, force, {
      includeSkills: true,
      band,
    });
    res.json(detail);
  } catch (err) {
    console.error(`[API /champions/${req.params.id}]`, err);
    res.status(502).json({ error: '获取英雄详情失败', detail: err.message });
  }
});

app.post('/api/compare', async (req, res) => {
  try {
    const { championId, augmentIds, round, band } = req.body || {};
    if (!Array.isArray(augmentIds) || augmentIds.length === 0) {
      return res.status(400).json({ error: '请至少选择一个海克斯强化进行对比' });
    }
    const comparison = await dataService.compareAugments({
      championId,
      augmentIds,
      round,
      band,
    });
    res.json(comparison);
  } catch (err) {
    console.error('[API /compare]', err);
    res.status(500).json({ error: '海克斯对比计算失败', detail: err.message });
  }
});

app.post('/api/refresh', async (req, res) => {
  try {
    const band = String(req.body?.band || 'all');
    const data = await dataService.getOverview(true, band);
    res.json({ ok: true, patch: data.patch, band: data.band, updatedAt: data.updatedAt });
  } catch (err) {
    res.status(502).json({ error: '刷新数据失败', detail: err.message });
  }
});

// --- LCU (国服 WeGame lockfile 免管理员 + 配置 + 演示模式) ---
app.get('/api/lcu/status', (_req, res) => {
  res.json(lcuService.getStatus());
});

app.get('/api/lcu/config', (_req, res) => {
  res.json(lcuService.getConfig());
});

app.post('/api/lcu/config', async (req, res) => {
  try {
    const { lolPath, enabled } = req.body || {};
    const result = await lcuService.updateConfig({ lolPath, enabled });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: '保存客户端配置失败', detail: err.message });
  }
});

app.post('/api/lcu/demo', async (req, res) => {
  try {
    const enabled = Boolean(req.body?.enabled);
    let championIds = [];
    if (enabled) {
      const overview = await dataService.getOverview();
      championIds = overview.champions.map((c) => c.id);
    }
    const status = lcuService.setDemoState({ enabled, championIds });
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: '切换演示模式失败', detail: err.message });
  }
});

// --- OCR Real-time Screen Recognition & Transparent Overlay ---
app.get('/api/ocr/status', (_req, res) => {
  res.json(ocrService.getStatus());
});

app.post('/api/ocr/context', (req, res) => {
  const { championId, round, band } = req.body || {};
  ocrService.setContext({ championId, round, band });
  res.json(ocrService.getStatus());
});

app.post('/api/ocr/start', async (req, res) => {
  try {
    const { championId, round, band, intervalMs } = req.body || {};
    const status = await ocrService.startAutoScan({ championId, round, band, intervalMs });
    res.json(status);
  } catch (err) {
    console.error('[API /ocr/start]', err);
    res.status(500).json({ error: '启动 OCR 实时识别失败', detail: err.message });
  }
});

app.post('/api/ocr/stop', (req, res) => {
  const closeOverlay = req.body?.closeOverlay !== false;
  const status = ocrService.stopAutoScan(closeOverlay);
  res.json(status);
});

app.post('/api/ocr/scan-once', async (req, res) => {
  try {
    const { championId } = req.body || {};
    const result = await ocrService.scanOnce({ minCards: 1, championId });
    res.json({ ...result, status: ocrService.getStatus() });
  } catch (err) {
    console.error('[API /ocr/scan-once]', err);
    res.status(500).json({ error: '单次 OCR 识别失败', detail: err.message });
  }
});

app.post('/api/ocr/test-overlay', async (req, res) => {
  try {
    const { championId, band, durationMs } = req.body || {};
    const result = await ocrService.showPreviewOverlay({
      championId,
      band,
      durationMs: durationMs || 10000,
    });
    res.json({ ...result, status: ocrService.getStatus() });
  } catch (err) {
    console.error('[API /ocr/test-overlay]', err);
    res.status(500).json({ error: '触发悬浮窗预览失败', detail: err.message });
  }
});

app.post('/api/ocr/clear', (_req, res) => {
  const status = ocrService.clearOverlay();
  res.json(status);
});

app.post('/api/ocr/shop', (req, res) => {
  res.json(ocrService.setShopOverlayEnabled(Boolean(req.body?.enabled)));
});

app.post('/api/ocr/shop/preview', async (req, res) => {
  try {
    const { championId, band, durationMs } = req.body || {};
    const result = await ocrService.showShopPreview({
      championId, band, durationMs: Number(durationMs) || 10000,
    });
    res.json({ ...result, status: ocrService.getStatus() });
  } catch (err) {
    res.status(500).json({ error: '商店浮窗预览失败', detail: err.message });
  }
});

app.post('/api/ocr/champ-select-overlay', (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  const status = ocrService.setChampSelectOverlayEnabled(enabled);
  res.json(status);
});

app.post('/api/ocr/test-champ-select-overlay', async (req, res) => {
  try {
    const { band, durationMs } = req.body || {};
    const result = await ocrService.showChampSelectPreviewOverlay({
      band,
      durationMs: durationMs || 10000,
    });
    res.json({ ...result, status: ocrService.getStatus() });
  } catch (err) {
    console.error('[API /ocr/test-champ-select-overlay]', err);
    res.status(500).json({ error: '触发选人 T 度悬浮窗预览失败', detail: err.message });
  }
});

// --- Desktop Window & System Tray Lifecycle ---
app.post('/api/app/show', (_req, res) => {
  const sent = sendToDesktop({ cmd: 'show' });
  if (!sent && !DISABLE_DESKTOP) {
    launchDesktopShell(`http://127.0.0.1:${PORT}`);
  }
  res.json({ ok: true, desktopActive: Boolean(desktopProc) });
});

app.post('/api/app/quit', (_req, res) => {
  res.json({ ok: true });
  setTimeout(() => gracefulShutdown(), 80);
});

// Serve built frontend in production / single-command / EXE mode
const distDir = runtime.clientDistDir;
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { dotfiles: 'allow' }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'), { dotfiles: 'allow' });
  });
}

// Start LCU client watcher
lcuService.startPolling(2500);

// Warm up overview cache on startup
dataService.getOverview().catch((err) => {
  console.warn('[Startup] Initial overview fetch warning:', err.message);
});

const url = `http://127.0.0.1:${PORT}`;
const server = app.listen(PORT, '127.0.0.1', () => {
  if (runtime.isSea && process.stdout.isTTY) {
    process.stdout.write('\x1b]0;海克斯大乱斗助手 (ARAM: Mayhem)\x07');
  }
  console.log(`==================================================`);
  console.log(`  海克斯大乱斗助手已启动: ${url}`);
  if (runtime.isSea) {
    console.log(`  数据与缓存目录: ${runtime.dataDir}`);
  }
  if (!DISABLE_DESKTOP) {
    console.log(`  运行模式: 原生独立桌面窗口 + 右下角系统托盘`);
  }
  console.log(`==================================================`);
  if (!DISABLE_DESKTOP) {
    launchDesktopShell(url);
  } else if (runtime.isSea) {
    openBrowser(url);
  }
});

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`海克斯大乱斗助手已在运行中（${url}），正在唤醒主窗口...`);
    try {
      const r = await fetch(`${url}/api/app/show`, { method: 'POST' });
      const data = await r.json().catch(() => ({}));
      if (!data.desktopActive) {
        openBrowser(url);
      }
    } catch {
      openBrowser(url);
    }
    setTimeout(() => process.exit(0), 600);
    return;
  }
  console.error('[Server error]', err);
  process.exit(1);
});

function gracefulShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  lcuService.stopPolling();
  ocrService.stopAutoScan(true);
  if (desktopProc) {
    sendToDesktop({ cmd: 'quit' });
    try {
      desktopProc.kill();
    } catch {
      // ignore
    }
    desktopProc = null;
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);
