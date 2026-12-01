import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataService } from './services/dataService.js';
import { lcuService } from './services/lcuService.js';
import { ocrService } from './services/ocrService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3721);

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

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/overview', async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    const data = await dataService.getOverview(force);
    const { itemsMap, spellsMap, ...publicOverview } = data;
    res.json(publicOverview);
  } catch (err) {
    console.error('[API /overview]', err);
    res.status(502).json({ error: '拉取海克斯大乱斗数据失败', detail: err.message });
  }
});

app.get('/api/champions/:id', async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    const detail = await dataService.getChampionDetail(req.params.id, force);
    res.json(detail);
  } catch (err) {
    console.error(`[API /champions/${req.params.id}]`, err);
    res.status(502).json({ error: '获取英雄详情失败', detail: err.message });
  }
});

app.post('/api/compare', async (req, res) => {
  try {
    const { championId, augmentIds, round } = req.body || {};
    if (!Array.isArray(augmentIds) || augmentIds.length === 0) {
      return res.status(400).json({ error: '请至少选择一个海克斯强化进行对比' });
    }
    const comparison = await dataService.compareAugments({ championId, augmentIds, round });
    res.json(comparison);
  } catch (err) {
    console.error('[API /compare]', err);
    res.status(500).json({ error: '海克斯对比计算失败', detail: err.message });
  }
});

app.post('/api/refresh', async (_req, res) => {
  try {
    const data = await dataService.getOverview(true);
    const { itemsMap, spellsMap, ...publicOverview } = data;
    res.json({ ok: true, patch: publicOverview.patch, updatedAt: publicOverview.updatedAt });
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
  const { championId, round } = req.body || {};
  ocrService.setContext({ championId, round });
  res.json(ocrService.getStatus());
});

app.post('/api/ocr/start', async (req, res) => {
  try {
    const { championId, round, intervalMs } = req.body || {};
    const status = await ocrService.startAutoScan({ championId, round, intervalMs });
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
    const { championId, durationMs } = req.body || {};
    const result = await ocrService.showPreviewOverlay({
      championId,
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

// Serve built frontend in production / single-command mode
const distDir = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Start LCU client watcher
lcuService.startPolling(2500);

// Warm up overview cache on startup
dataService.getOverview().catch((err) => {
  console.warn('[Startup] Initial overview fetch warning:', err.message);
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`==================================================`);
  console.log(`  海克斯大乱斗助手后端已启动: http://127.0.0.1:${PORT}`);
  console.log(`==================================================`);
});
