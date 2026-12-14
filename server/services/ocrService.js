import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { dataService } from './dataService.js';
import { lcuService } from './lcuService.js';
import { runtime } from './runtime.js';

const OCR_WORKER_SCRIPT = runtime.ocrWorkerScript;

function normalizeText(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/[\s,，。、：:；;！!？?"'“”‘’·\-—_~～()（）【】[\]<>《》]/g, '');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

/**
 * Group individual OCR words (with pixel bounding boxes) into distinct horizontal card-title spans.
 * Keeps character-level bounding boxes so even if two card titles appear close, we get exact box coordinates.
 */
function buildTextSpans(words = []) {
  if (!Array.isArray(words) || words.length === 0) return [];

  // Sort roughly top-to-bottom, left-to-right
  const valid = words
    .filter((w) => w && typeof w.t === 'string' && w.t.trim().length > 0 && w.w > 0 && w.h > 0)
    .sort((a, b) => a.y - b.y || a.x - b.x);

  // Cluster into horizontal rows first
  const rows = [];
  for (const w of valid) {
    const cy = w.y + w.h / 2;
    let placed = false;
    for (const row of rows) {
      const rowCy = row.sumCy / row.words.length;
      const rowAvgH = row.sumH / row.words.length;
      if (Math.abs(cy - rowCy) <= Math.max(20, rowAvgH * 0.85)) {
        row.words.push(w);
        row.sumCy += cy;
        row.sumH += w.h;
        placed = true;
        break;
      }
    }
    if (!placed) {
      rows.push({ words: [w], sumCy: cy, sumH: w.h });
    }
  }

  // Within each row, sort left-to-right and split into spans whenever horizontal gap is large
  const spans = [];
  for (const row of rows) {
    row.words.sort((a, b) => a.x - b.x);
    const avgH = row.sumH / row.words.length;
    const gapThreshold = Math.max(48, avgH * 1.9);

    let current = [row.words[0]];
    for (let i = 1; i < row.words.length; i++) {
      const prev = current[current.length - 1];
      const curr = row.words[i];
      const gap = curr.x - (prev.x + prev.w);
      if (gap > gapThreshold) {
        spans.push(finalizeSpan(current));
        current = [curr];
      } else {
        current.push(curr);
      }
    }
    if (current.length > 0) {
      spans.push(finalizeSpan(current));
    }
  }
  return spans;
}

function finalizeSpan(wordList) {
  const minX = Math.min(...wordList.map((w) => w.x));
  const minY = Math.min(...wordList.map((w) => w.y));
  const maxX = Math.max(...wordList.map((w) => w.x + w.w));
  const maxY = Math.max(...wordList.map((w) => w.y + w.h));
  const rawText = wordList.map((w) => w.t).join('');

  // Build normalized char -> source word bounding box mapping for exact substring localization
  const normChars = [];
  const normBoxes = [];
  for (const w of wordList) {
    const cleaned = normalizeText(w.t);
    if (!cleaned) continue;
    for (let i = 0; i < cleaned.length; i++) {
      normChars.push(cleaned[i]);
      normBoxes.push(w);
    }
  }

  return {
    rawText,
    normText: normChars.join(''),
    normBoxes,
    box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
  };
}

function sliceSpanBox(span, startIdx, length) {
  const endIdx = Math.min(span.normBoxes.length - 1, startIdx + length - 1);
  if (startIdx < 0 || endIdx < startIdx || !span.normBoxes[startIdx]) {
    return span.box;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = startIdx; i <= endIdx; i++) {
    const b = span.normBoxes[i];
    if (!b) continue;
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  return { x: minX, y: minY, w: Math.max(20, maxX - minX), h: Math.max(16, maxY - minY) };
}

const CHAT_LINE_PATTERN =
  /(\d{1,2}\s*[:：]\s*\d{2}|\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）|所有人|队伍|标记了|选择了|正在路上|请求协助|信号|敌方不见|准备就绪|冷却中|存活|阵亡)/;

const AUGMENT_PICKER_UI_PATTERN =
  /(强化符文|选择强化|选择一项|重新随机|刷新|重随|棱彩阶|黄金阶|白银阶|隐藏界面|显示界面)/;

function isChatZoneBox(box, screenW, screenH) {
  if (!box || !screenW || !screenH) return false;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  // Exclude far bottom-left chat box while preserving all 4 horizontal Jhin cards (x: 4%..96%)
  if (cx < screenW * 0.22 && cy > screenH * 0.64) return true;
  if (cy < screenH * 0.12 || cy > screenH * 0.74) return true;
  if (cx < screenW * 0.04 || cx > screenW * 0.96) return true;
  return false;
}

function hasAugmentPickerUi(spans, screenW, screenH, excludeBounds = null) {
  if (!Array.isArray(spans) || spans.length === 0) return false;
  for (const span of spans) {
    if (!span?.rawText) continue;
    if (isInsideOverlayBounds(span.box, excludeBounds)) continue;
    const cx = span.box.x + span.box.w / 2;
    const cy = span.box.y + span.box.h / 2;
    if (cx < screenW * 0.22 && cy > screenH * 0.64) continue;
    if (AUGMENT_PICKER_UI_PATTERN.test(span.rawText)) {
      return true;
    }
  }
  return false;
}

function isInsideOverlayBounds(box, bounds) {
  if (!box || !bounds) return false;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return (
    cx >= bounds.x1 &&
    cx <= bounds.x2 &&
    cy >= bounds.y1 &&
    cy <= bounds.y2
  );
}

function isLikelyChatOrSentence(rawText) {
  if (!rawText) return true;
  if (CHAT_LINE_PATTERN.test(rawText)) return true;
  // Long chat ping lines like "召唤师A - 沃格勒特的巫师帽" (short official names like "纯粹主义者 - 术师" are <= 12 chars)
  if (rawText.length > 13 && /\s[-—]\s/.test(rawText)) return true;
  return false;
}

/**
 * Given candidate augment matches, select a valid horizontal row of 2-4 augment cards
 * (supports normal 3-card rounds and 4-card Jhin encounter!).
 * Stacked chat pings (same X, different Y) or inline chat mentions (too close in X) are rejected.
 */
function selectHorizontalCardRow(allMatches, { screenW = 1920, screenH = 1080, minCards = 2 } = {}) {
  if (!allMatches || allMatches.length === 0) return [];
  if (minCards <= 1 && allMatches.length === 1) {
    return allMatches;
  }

  const maxRowDy = Math.max(52, Math.round(screenH * 0.065));
  // 4-card Jhin layout has slightly tighter horizontal spacing (~18-20% screenW between centers)
  const minCardDx = Math.max(135, Math.round(screenW * 0.09));

  let bestRow = [];
  let bestScore = -1;

  for (const anchor of allMatches) {
    // Gather candidates aligned on the same horizontal band as anchor
    const aligned = allMatches
      .filter((m) => Math.abs((m.box.y + m.box.h / 2) - (anchor.box.y + anchor.box.h / 2)) <= maxRowDy)
      .sort((a, b) => a.box.x - b.box.x);

    // Greedily pick well-spaced left-to-right cards (keeping higher confidence if two are too close in X)
    const spaced = [];
    for (const item of aligned) {
      if (spaced.length === 0) {
        spaced.push(item);
        continue;
      }
      const prev = spaced[spaced.length - 1];
      const dx = (item.box.x + item.box.w / 2) - (prev.box.x + prev.box.w / 2);
      if (dx >= minCardDx) {
        spaced.push(item);
      } else if (item.confidence > prev.confidence) {
        spaced[spaced.length - 1] = item;
      }
    }

    const row = spaced.slice(0, 4);
    const score =
      row.length * 10 + row.reduce((sum, m) => sum + m.confidence, 0);

    if (score > bestScore) {
      bestScore = score;
      bestRow = row;
    }
  }

  if (bestRow.length < minCards) {
    return [];
  }

  return bestRow.sort((a, b) => a.box.x - b.box.x);
}

/**
 * Match OCR spans against all 238 official Chinese augment names,
 * filtering out in-game chat pings, tiny descriptions, and non-card layouts.
 */
function matchAugmentsInSpans(
  spans,
  augments,
  { screenW = 1920, screenH = 1080, minCards = 2, excludeBounds = null } = {}
) {
  const candidates = augments
    .map((aug) => ({
      aug,
      normZh: normalizeText(aug.name),
      normEn: normalizeText(aug.nameEn),
    }))
    .filter((c) => c.normZh.length >= 2);

  // Card titles are bold headers; keep threshold forgiving for 2K/4K downscaled short titles
  const minTitleHeight = Math.max(12, Math.round(screenH * 0.011));

  // Best match per augment id
  const bestByAugId = new Map();

  for (const span of spans) {
    const text = span.normText;
    if (!text || text.length < 2 || text.length > 26) continue;

    // Filter out our own overlay strip, chat box, edge HUD, tiny font, and obvious chat ping lines
    if (isInsideOverlayBounds(span.box, excludeBounds)) continue;
    if (isChatZoneBox(span.box, screenW, screenH)) continue;
    if (span.box.h < minTitleHeight) continue;
    if (isLikelyChatOrSentence(span.rawText)) continue;

    // 1. Exact / near-exact title match (allow at most 3 stray noise chars in the same title span)
    let foundExact = false;
    for (const cand of candidates) {
      const target = cand.normZh;
      const idx = text.indexOf(target);
      if (idx !== -1) {
        const extraChars = text.length - target.length;
        // Real augment titles stand alone on their card header; reject names buried inside sentences
        if (target.length <= 2 && extraChars > 1) continue;
        if (extraChars > 3) continue;

        const score = extraChars === 0 ? 1.0 : 0.96;
        const box = sliceSpanBox(span, idx, target.length);
        if (isInsideOverlayBounds(box, excludeBounds)) continue;
        if (isChatZoneBox(box, screenW, screenH) || box.h < minTitleHeight) continue;

        const existing = bestByAugId.get(cand.aug.id);
        if (!existing || score > existing.confidence) {
          bestByAugId.set(cand.aug.id, {
            augmentId: cand.aug.id,
            matchedText: span.rawText,
            confidence: score,
            box,
          });
        }
        foundExact = true;
      }
    }
    if (foundExact) continue;

    // 2. Fuzzy Levenshtein match for single-title spans (tolerates 1-2 OCR char slips!)
    if (text.length <= 14) {
      let topMatch = null;
      for (const cand of candidates) {
        const target = cand.normZh;
        const maxLen = Math.max(text.length, target.length);
        if (Math.abs(text.length - target.length) > Math.ceil(maxLen * 0.35)) continue;
        const dist = levenshtein(text, target);
        const sim = 1 - dist / maxLen;
        const minThreshold = target.length <= 3 ? 0.74 : 0.68;
        if (sim >= minThreshold && (!topMatch || sim > topMatch.confidence)) {
          topMatch = {
            augmentId: cand.aug.id,
            matchedText: span.rawText,
            confidence: Number(sim.toFixed(3)),
            box: span.box,
          };
        }
      }
      if (topMatch) {
        const existing = bestByAugId.get(topMatch.augmentId);
        if (!existing || topMatch.confidence > existing.confidence) {
          bestByAugId.set(topMatch.augmentId, topMatch);
        }
      }
    }
  }

  const allMatches = Array.from(bestByAugId.values());
  const row = selectHorizontalCardRow(allMatches, { screenW, screenH, minCards });
  return { row, allMatches };
}

class OcrService {
  constructor() {
    this.worker = null;
    this.workerReady = false;
    this.workerReadyPromise = null;
    this.pendingResolve = null;
    this.pendingReject = null;

    this.overlayProc = null;
    this.overlayRunning = false;
    this.overlayReady = false;
    this.overlayReadyPromise = null;
    this.overlayReadyResolve = null;
    this.overlayBounds = null; // { x1, y1, x2, y2 } reported by overlay.py

    this.autoRunning = false;
    this.autoIntervalMs = 450;
    this.pollTimer = null;
    this.isScanning = false;
    this.activeScanPromise = null;
    this.emptyStreak = 0;
    this.notInGameStreak = 0;
    this.lastDetectedAt = 0;
    this.manualHoldUntil = 0;

    this.manualChampionId = null;
    this.round = null;
    this.band = 'all';
    this.previewTimer = null;
    this.lastShownOverlay = null; // { championId, band, signature, cardIds, boxesById, rowY, payload }

    // ChampSelect Tier Overlay state (default ON)
    this.champSelectOverlayEnabled = true;
    this.lastChampSelectSignature = '';
    this.champSelectPreviewTimer = null;
    this.isChampSelectPreview = false;

    this.state = {
      autoRunning: false,
      overlayRunning: false,
      champSelectOverlayEnabled: true,
      champSelectOverlayVisible: false,
      workerReady: false,
      ocrLang: '',
      lastScanAt: null,
      lastScanMs: 0,
      lastError: '',
      activeChampionId: null,
      round: null,
      band: 'all',
      detectedCards: [],
      isPreview: false,
      screenW: 1920,
      screenH: 1080,
    };
  }

  setContext({ championId, round, band }) {
    const prevBand = this.band;
    if (championId !== undefined) {
      this.manualChampionId = championId ? Number(championId) : null;
      if (this.manualChampionId) {
        dataService.prefetchChampion(this.manualChampionId);
      }
    }
    if (round !== undefined) {
      this.round = round ? Number(round) : null;
    }
    if (band !== undefined && band) {
      this.band = String(band);
      dataService.getBandBundle(this.band, false).catch(() => {});
    }
    this.state.round = this.round;
    this.state.band = this.band;
    this.state.activeChampionId = this._resolveChampionId();
    if (prevBand !== this.band) {
      this.lastChampSelectSignature = '';
      this.syncChampSelectOverlay(lcuService.getStatus()).catch(() => {});
    }
  }

  _resolveChampionId() {
    const lcu = lcuService.getStatus();
    if (lcu?.myChampionId) return lcu.myChampionId;
    if (this.manualChampionId) return this.manualChampionId;
    return 103; // fallback Ahri
  }

  getStatus() {
    return {
      ...this.state,
      autoRunning: this.autoRunning,
      overlayRunning: this.overlayRunning,
      workerReady: this.workerReady,
      activeChampionId: this._resolveChampionId(),
    };
  }

  async _ensureWorker() {
    if (this.worker && this.workerReady) return;
    if (this.workerReadyPromise) return this.workerReadyPromise;

    this.workerReadyPromise = new Promise((resolve, reject) => {
      const proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', OCR_WORKER_SCRIPT],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );

      this.worker = proc;
      const rl = readline.createInterface({ input: proc.stdout });

      const timeout = setTimeout(() => {
        if (!this.workerReady) {
          reject(new Error('Windows OCR 引擎初始化超时'));
        }
      }, 15000);

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let msg;
        try {
          msg = JSON.parse(trimmed);
        } catch {
          return;
        }

        if (msg.ready) {
          clearTimeout(timeout);
          this.workerReady = true;
          this.state.workerReady = true;
          this.state.ocrLang = msg.lang || 'zh-Hans-CN';
          console.log(`[OcrService] Windows OCR worker ready (${this.state.ocrLang})`);
          resolve();
          return;
        }

        if (this.pendingResolve) {
          const res = this.pendingResolve;
          this.pendingResolve = null;
          this.pendingReject = null;
          res(msg);
        }
      });

      proc.stderr.on('data', (chunk) => {
        const errStr = chunk.toString().trim();
        if (errStr) console.warn('[OcrWorker stderr]', errStr);
      });

      proc.on('exit', (code) => {
        clearTimeout(timeout);
        this.worker = null;
        this.workerReady = false;
        this.state.workerReady = false;
        this.workerReadyPromise = null;
        if (this.pendingReject) {
          const rej = this.pendingReject;
          this.pendingResolve = null;
          this.pendingReject = null;
          rej(new Error(`OCR worker exited (${code})`));
        }
      });
    }).finally(() => {
      this.workerReadyPromise = null;
    });

    return this.workerReadyPromise;
  }

  _killWorker() {
    if (this.worker) {
      try {
        this.worker.kill();
      } catch {
        // ignore
      }
      this.worker = null;
    }
    this.workerReady = false;
    this.state.workerReady = false;
    this.workerReadyPromise = null;
    this.pendingResolve = null;
    this.pendingReject = null;
  }

  async _sendWorkerCommand(payload, timeoutMs = 4500) {
    await this._ensureWorker();
    return new Promise((resolve, reject) => {
      if (!this.worker || !this.worker.stdin.writable) {
        return reject(new Error('OCR worker stdin not writable'));
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        console.warn('[OcrService] OCR worker command timed out; restarting worker');
        this._killWorker();
        reject(new Error('OCR 识别超时，已自动重启引擎'));
      }, timeoutMs);

      this.pendingResolve = (msg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(msg);
      };
      this.pendingReject = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      };
      try {
        this.worker.stdin.write(`${JSON.stringify(payload)}\n`);
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this._killWorker();
          reject(err);
        }
      }
    });
  }

  ensureOverlayRunning() {
    if (this.overlayProc && this.overlayRunning) return true;
    try {
      const proc = spawn(runtime.overlayCommand, runtime.overlayArgs, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONUTF8: '1',
          PYTHONIOENCODING: 'utf-8',
        },
      });

      this.overlayProc = proc;
      this.overlayRunning = true;
      this.overlayReady = false;
      this.overlayBounds = null;
      this.state.overlayRunning = true;
      this.overlayReadyPromise = new Promise((resolve) => {
        this.overlayReadyResolve = resolve;
        setTimeout(() => {
          if (this.overlayReadyResolve === resolve) {
            this.overlayReadyResolve = null;
            resolve(false);
          }
        }, 2500);
      });

      const rl = readline.createInterface({ input: proc.stdout });
      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        try {
          const evt = JSON.parse(trimmed);
          if (evt.ready) {
            this.overlayReady = true;
            if (this.overlayReadyResolve) {
              const fn = this.overlayReadyResolve;
              this.overlayReadyResolve = null;
              fn(true);
            }
          } else if (evt.event === 'bounds') {
            this.overlayBounds = evt.visible ? evt.bounds || null : null;
          } else if (evt.event === 'hotkey') {
            if (evt.key === 'F8') {
              console.log('[OcrService] Hotkey F8 -> manual scan');
              this.scanOnce({ minCards: 1 }).catch(() => {});
            } else if (evt.key === 'F9') {
              console.log('[OcrService] Hotkey F9 -> toggle auto scan');
              if (this.autoRunning) this.stopAutoScan(false);
              else this.startAutoScan();
            } else if (evt.key === 'F10') {
              console.log('[OcrService] Hotkey F10 -> hide overlay');
              this.clearOverlay();
            }
          }
        } catch {
          // ignore non-JSON log
        }
      });

      proc.stderr.on('data', (chunk) => {
        const msg = chunk.toString().trim();
        if (msg) console.warn('[Overlay stderr]', msg);
      });

      proc.on('exit', () => {
        this.overlayProc = null;
        this.overlayRunning = false;
        this.overlayReady = false;
        this.overlayBounds = null;
        if (this.overlayReadyResolve) {
          const fn = this.overlayReadyResolve;
          this.overlayReadyResolve = null;
          fn(false);
        }
        this.state.overlayRunning = false;
      });
      return true;
    } catch (err) {
      console.error('[OcrService] Failed to launch overlay:', err.message);
      this.state.lastError = `启动悬浮窗失败: ${err.message}`;
      return false;
    }
  }

  async _waitOverlayReady() {
    this.ensureOverlayRunning();
    if (this.overlayReady) return true;
    if (this.overlayReadyPromise) {
      await this.overlayReadyPromise;
    }
    return this.overlayReady;
  }

  _sendToOverlay(payload) {
    if (!this.overlayProc || !this.overlayProc.stdin.writable) return;
    try {
      this.overlayProc.stdin.write(`${JSON.stringify(payload)}\n`);
    } catch {
      // ignore broken pipe
    }
  }

  clearOverlay() {
    if (this.previewTimer) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    if (this.champSelectPreviewTimer) {
      clearTimeout(this.champSelectPreviewTimer);
      this.champSelectPreviewTimer = null;
    }
    this.lastShownOverlay = null;
    this.overlayBounds = null;
    this.emptyStreak = 0;
    this.notInGameStreak = 0;
    this.manualHoldUntil = 0;
    this.state.isPreview = false;
    this.isChampSelectPreview = false;
    this.state.champSelectOverlayVisible = false;
    this.state.detectedCards = [];
    this._sendToOverlay({ cmd: 'hide' });
    this._sendToOverlay({ cmd: 'hide_champ_select' });
    return this.getStatus();
  }

  async _processOcrResult(ocrRes, { minCards = 2, championIdOverride = null, manual = false } = {}) {
    if (!ocrRes || !ocrRes.ok) {
      this.state.lastError = ocrRes?.error || 'OCR 扫描失败';
      return { detectedCards: [], elapsedMs: 0, error: this.state.lastError };
    }

    const now = Date.now();
    const inManualHold = !manual && now < this.manualHoldUntil;

    if (ocrRes.skipped && ocrRes.reason === 'not_in_game') {
      this.emptyStreak = 0;
      this.notInGameStreak++;
      // Keep preview or recent manual scan visible; require 2 consecutive ticks before hiding auto overlay
      if (!this.state.isPreview && !inManualHold && this.notInGameStreak >= 2) {
        this.lastShownOverlay = null;
        this.overlayBounds = null;
        this.state.detectedCards = [];
        this._sendToOverlay({ cmd: 'hide' });
      }
      return { detectedCards: [], skipped: true, reason: 'not_in_game', elapsedMs: 0 };
    }
    this.notInGameStreak = 0;

    const overview = await dataService.getOverview(false, this.band);
    const screenW = ocrRes.screenW || 1920;
    const screenH = ocrRes.screenH || 1080;
    const spans = buildTextSpans(ocrRes.words || []);
    const { row: matched, allMatches } = matchAugmentsInSpans(spans, overview.augments, {
      screenW,
      screenH,
      minCards,
      excludeBounds: this.overlayBounds,
    });

    this.state.lastScanAt = new Date().toISOString();
    this.state.lastScanMs = ocrRes.elapsedMs || 0;
    this.state.lastError = '';
    this.state.screenW = screenW;
    this.state.screenH = screenH;

    if (matched.length < minCards) {
      // While the overlay is active, keep it alive indefinitely if ANY already-shown card OR
      // augment-picker UI text ("强化符文"/"刷新"/"重随" etc.) is still visible on screen!
      if (!manual && this.lastShownOverlay && this.lastShownOverlay.cardIds?.size > 0) {
        const rowTol = Math.max(84, Math.round(screenH * 0.095));
        const cardStillAlive = allMatches.some(
          (m) =>
            this.lastShownOverlay.cardIds.has(m.augmentId) &&
            Math.abs(m.box.y - this.lastShownOverlay.rowY) <= rowTol
        );
        const uiStillAlive = hasAugmentPickerUi(spans, screenW, screenH, this.overlayBounds);
        if (cardStillAlive || uiStillAlive) {
          this.emptyStreak = 0;
          this.lastDetectedAt = now;
          this._sendToOverlay({ cmd: 'keepalive' });
          return {
            detectedCards: this.state.detectedCards,
            matchedCount: allMatches.length,
            elapsedMs: ocrRes.elapsedMs || 0,
            retained: true,
          };
        }
      }

      if (inManualHold) {
        this._sendToOverlay({ cmd: 'keepalive' });
        return {
          detectedCards: this.state.detectedCards,
          matchedCount: matched.length,
          elapsedMs: ocrRes.elapsedMs || 0,
          retained: true,
        };
      }

      this.emptyStreak++;
      const sinceLastSeen = now - this.lastDetectedAt;
      // Generous grace window (~4.2s & >=6 consecutive empty frames) prevents long-thinking/hover from hiding overlay
      if (!manual && !this.state.isPreview && this.emptyStreak >= 6 && sinceLastSeen >= 4200) {
        this.lastShownOverlay = null;
        this.overlayBounds = null;
        this.state.detectedCards = [];
        this._sendToOverlay({ cmd: 'hide' });
      }
      return {
        detectedCards: manual ? [] : this.state.detectedCards,
        matchedCount: matched.length,
        elapsedMs: ocrRes.elapsedMs || 0,
        message: manual
          ? '未在当前屏幕识别到海克斯卡片（请切回游戏界面按 F8 扫描，或确认游戏为无边框模式）'
          : undefined,
      };
    }

    this.emptyStreak = 0;
    this.lastDetectedAt = now;
    if (manual) {
      // Hold manual scan visible for 20s so auto-scan or non-game foreground won't immediately clear it
      this.manualHoldUntil = now + 20000;
    } else if (matched.length >= 2) {
      // Auto-scan found a full 2-4 card set in-game; seamlessly take over from any older manual hold
      this.manualHoldUntil = 0;
    }
    this.state.isPreview = false;
    const champId = championIdOverride || this._resolveChampionId();

    // Stabilize card anchors: if the same augment set is still on screen, keep locked positions (zero jitter!)
    const signature = matched
      .map((m) => m.augmentId)
      .sort((a, b) => a - b)
      .join(',');

    if (
      !manual &&
      this.lastShownOverlay &&
      this.lastShownOverlay.championId === champId &&
      this.lastShownOverlay.band === this.band &&
      this.lastShownOverlay.signature === signature &&
      this.state.detectedCards.length === matched.length
    ) {
      // Ensure overlay is still visible if it was temporarily hidden (overlay deduplicates via render_key)
      if (this.overlayRunning && this.lastShownOverlay.payload) {
        this._sendToOverlay({ cmd: 'keepalive' });
      }
      return {
        detectedCards: this.state.detectedCards,
        elapsedMs: ocrRes.elapsedMs || 0,
        unchanged: true,
      };
    }

    // If user rerolled 1 card, preserve existing locked Y & unchanged card boxes so nothing jumps
    const prevBoxes = manual ? new Map() : this.lastShownOverlay?.boxesById || new Map();
    const lockedRowY = manual
      ? Math.min(...matched.map((m) => m.box.y))
      : this.lastShownOverlay?.rowY ?? Math.min(...matched.map((m) => m.box.y));

    const comparison = await dataService.compareAugments({
      championId: champId,
      augmentIds: matched.map((m) => m.augmentId),
      round: this.round,
      band: this.band,
    });

    const cmpById = new Map((comparison.items || []).map((it) => [it.id, it]));
    const nextBoxesById = new Map();
    const rowSnapTol = Math.max(48, Math.round(screenH * 0.055));
    const cards = matched
      .map((m) => {
        const cmp = cmpById.get(m.augmentId);
        if (!cmp) return null;
        const prevBox = prevBoxes.get(cmp.id);
        const stableBox = prevBox
          ? prevBox
          : {
              ...m.box,
              y: Math.abs(m.box.y - lockedRowY) <= rowSnapTol ? lockedRowY : m.box.y,
            };
        nextBoxesById.set(cmp.id, stableBox);
        return {
          id: cmp.id,
          name: cmp.name,
          rarity: cmp.rarity,
          rarityLabel: cmp.rarityLabel,
          winRate: cmp.effectiveWinRate,
          lift: cmp.effectiveLift,
          pickRate: cmp.pickRate,
          games: cmp.games,
          isBest: cmp.isBest,
          compareRank: cmp.compareRank,
          diffFromBest: cmp.diffFromBest,
          verdict: cmp.verdict,
          confidence: m.confidence,
          box: stableBox,
        };
      })
      .filter(Boolean);

    const showPayload = {
      cmd: 'show',
      championName: comparison.champion?.name || '',
      championWinRate: comparison.champion?.winRate || 0,
      screenW,
      screenH,
      isPreview: false,
      forceVisible: Boolean(manual),
      forceRedraw: Boolean(manual),
      cards,
    };

    this.lastShownOverlay = {
      championId: champId,
      band: this.band,
      signature,
      cardIds: new Set(cards.map((c) => c.id)),
      boxesById: nextBoxesById,
      rowY: cards.length > 0 ? Math.min(...cards.map((c) => c.box.y)) : lockedRowY,
      payload: showPayload,
    };
    this.state.activeChampionId = champId;
    this.state.detectedCards = cards;

    if (this.overlayRunning && cards.length > 0) {
      this._sendToOverlay(showPayload);
    }

    return {
      champion: comparison.champion,
      detectedCards: cards,
      elapsedMs: ocrRes.elapsedMs || 0,
      message: manual ? `已识别到 ${cards.length} 张海克斯卡片并显示在桌面悬浮窗` : undefined,
    };
  }

  async scanOnce({ minCards = 1, championId = null } = {}) {
    // If an auto-scan frame is currently in flight, wait briefly for it to finish instead of silently dropping!
    if (this.isScanning && this.activeScanPromise) {
      await Promise.race([
        this.activeScanPromise.catch(() => {}),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    }
    if (this.isScanning) {
      return {
        busy: true,
        detectedCards: this.state.detectedCards,
        message: 'OCR 正在处理上一帧，请稍后再试',
      };
    }

    this.isScanning = true;
    const run = (async () => {
      await this._waitOverlayReady();
      // Clear any stale exclude bounds before manual scan so nothing can mask card titles
      this.overlayBounds = null;
      const ocrRes = await this._sendWorkerCommand({ cmd: 'scan' });
      return await this._processOcrResult(ocrRes, {
        minCards,
        championIdOverride: championId,
        manual: true,
      });
    })();
    this.activeScanPromise = run;
    try {
      return await run;
    } finally {
      if (this.activeScanPromise === run) this.activeScanPromise = null;
      this.isScanning = false;
    }
  }

  async scanImageFile(filePath, { minCards = 1, championId = null } = {}) {
    const ocrRes = await this._sendWorkerCommand({ cmd: 'scan_file', path: filePath });
    return await this._processOcrResult(ocrRes, {
      minCards,
      championIdOverride: championId,
      manual: true,
    });
  }

  async startAutoScan({ championId, round, band, intervalMs } = {}) {
    if (championId !== undefined || round !== undefined || band !== undefined) {
      this.setContext({ championId, round, band });
    }
    if (intervalMs && Number(intervalMs) >= 250) {
      this.autoIntervalMs = Number(intervalMs);
    }

    dataService.getBandBundle(this.band, false).catch(() => {});
    await this._waitOverlayReady();
    await this._ensureWorker();

    this.autoRunning = true;
    this.state.autoRunning = true;
    this._sendToOverlay({ cmd: 'status', autoRunning: true });

    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(async () => {
      if (!this.autoRunning || this.isScanning || this.state.isPreview) return;
      this.isScanning = true;
      const run = (async () => {
        try {
          const ocrRes = await this._sendWorkerCommand({ cmd: 'scan', onlyInGame: true });
          await this._processOcrResult(ocrRes, { minCards: 2, manual: false });
        } catch (err) {
          this.state.lastError = err.message;
        }
      })();
      this.activeScanPromise = run;
      try {
        await run;
      } finally {
        if (this.activeScanPromise === run) this.activeScanPromise = null;
        this.isScanning = false;
      }
    }, this.autoIntervalMs);

    return this.getStatus();
  }

  stopAutoScan(closeOverlay = true) {
    this.autoRunning = false;
    this.state.autoRunning = false;
    this.lastShownOverlay = null;
    this.overlayBounds = null;
    this.manualHoldUntil = 0;
    this.emptyStreak = 0;
    this.notInGameStreak = 0;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (closeOverlay && this.overlayProc) {
      this._sendToOverlay({ cmd: 'quit' });
      try {
        this.overlayProc.kill();
      } catch {
        // ignore
      }
      this.overlayProc = null;
      this.overlayRunning = false;
      this.overlayReady = false;
      this.state.overlayRunning = false;
      this.state.detectedCards = [];
    } else {
      this._sendToOverlay({ cmd: 'status', autoRunning: false });
      this._sendToOverlay({ cmd: 'hide' });
    }
    return this.getStatus();
  }

  async showPreviewOverlay({ championId, band, durationMs = 10000 } = {}) {
    await this._waitOverlayReady();
    const champId = championId || this._resolveChampionId();
    const useBand = band || this.band;
    const detail = await dataService.getChampionDetail(champId, false, {
      includeSkills: false,
      band: useBand,
    });

    const pris = detail.byRarity.kPrismatic || [];
    const traps = detail.trapAugments || [];
    const pick1 = pris[0] || detail.allAugments[0];
    const pick2 = pris[Math.min(4, Math.max(1, pris.length - 1))] || detail.allAugments[1];
    const pick3 = traps[0] || detail.allAugments[detail.allAugments.length - 1];
    const augIds = [pick2?.id, pick1?.id, pick3?.id].filter(Boolean);

    const comparison = await dataService.compareAugments({
      championId: champId,
      augmentIds: augIds,
      round: this.round,
      band: useBand,
    });

    const anchors = [
      { xr: 0.24, yr: 0.34, wr: 0.16, hr: 0.04 },
      { xr: 0.42, yr: 0.34, wr: 0.16, hr: 0.04 },
      { xr: 0.60, yr: 0.34, wr: 0.16, hr: 0.04 },
    ];

    const cards = (comparison.items || []).map((cmp, idx) => ({
      id: cmp.id,
      name: cmp.name,
      rarity: cmp.rarity,
      rarityLabel: cmp.rarityLabel,
      winRate: cmp.effectiveWinRate,
      lift: cmp.effectiveLift,
      pickRate: cmp.pickRate,
      games: cmp.games,
      isBest: cmp.isBest,
      compareRank: cmp.compareRank,
      diffFromBest: cmp.diffFromBest,
      verdict: cmp.verdict,
      confidence: 1.0,
      relativeAnchor: anchors[idx] || anchors[0],
    }));

    this.state.isPreview = true;
    this.state.activeChampionId = champId;
    this.state.detectedCards = cards;

    this._sendToOverlay({
      cmd: 'show',
      championName: comparison.champion?.name || '',
      championWinRate: comparison.champion?.winRate || 0,
      isPreview: true,
      forceVisible: true,
      cards,
    });

    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => {
      if (this.state.isPreview) {
        this.clearOverlay();
      }
    }, durationMs);

    return {
      ok: true,
      champion: comparison.champion,
      cards,
      durationMs,
    };
  }

  setChampSelectOverlayEnabled(enabled) {
    this.champSelectOverlayEnabled = Boolean(enabled);
    this.state.champSelectOverlayEnabled = this.champSelectOverlayEnabled;
    if (!this.champSelectOverlayEnabled) {
      this.hideChampSelectOverlay();
    } else {
      this.lastChampSelectSignature = '';
      this.syncChampSelectOverlay(lcuService.getStatus()).catch(() => {});
    }
    return this.getStatus();
  }

  hideChampSelectOverlay() {
    if (this.champSelectPreviewTimer) {
      clearTimeout(this.champSelectPreviewTimer);
      this.champSelectPreviewTimer = null;
    }
    this.isChampSelectPreview = false;
    this.lastChampSelectSignature = '';
    this.state.champSelectOverlayVisible = false;
    if (this.overlayRunning) {
      this._sendToOverlay({ cmd: 'hide_champ_select' });
    }
    return this.getStatus();
  }

  _buildChampSelectPayload({
    overview,
    myChampionId,
    myTeamChampionIds = [],
    benchChampionIds = [],
    isPreview = false,
    forceVisible = false,
  }) {
    const byId = new Map((overview.champions || []).map((c) => [c.id, c]));
    const myRaw = myChampionId ? byId.get(Number(myChampionId)) : null;

    const toItem = (c, { isMe = false, compareWr = null } = {}) => {
      if (!c) return null;
      const topAugs = [
        ...(c.topAugments?.kPrismatic || []).slice(0, 1),
        ...(c.topAugments?.kGold || []).slice(0, 1),
      ]
        .map((a) => a.name)
        .filter(Boolean);
      const diff = compareWr != null ? Number((c.winRate - compareWr).toFixed(4)) : 0;
      return {
        id: c.id,
        name: c.name,
        tier: c.tier,
        rank: c.rank,
        totalChampions: overview.totalChampions || 173,
        winRate: c.winRate,
        games: c.games,
        isMe,
        diff,
        betterThanMine: compareWr != null && c.winRate - compareWr >= 0.005,
        topAugs,
      };
    };

    const myChamp = toItem(myRaw, { isMe: true });
    const myWr = myChamp ? myChamp.winRate : null;

    const seenBench = new Set();
    const bench = [];
    for (const id of benchChampionIds) {
      const nid = Number(id);
      if (!nid || seenBench.has(nid)) continue;
      seenBench.add(nid);
      const item = toItem(byId.get(nid), { isMe: false, compareWr: myWr });
      if (item) bench.push(item);
    }
    bench.sort((a, b) => b.winRate - a.winRate || a.rank - b.rank);

    const seenTeam = new Set();
    const team = [];
    for (const id of myTeamChampionIds) {
      const nid = Number(id);
      if (!nid || seenTeam.has(nid)) continue;
      seenTeam.add(nid);
      const item = toItem(byId.get(nid), { isMe: nid === Number(myChampionId) });
      if (item) team.push(item);
    }
    team.sort((a, b) => b.winRate - a.winRate || a.rank - b.rank);

    const bandInfo = (overview.availableBands || []).find((b) => b.key === overview.band);
    return {
      cmd: 'show_champ_select',
      band: overview.band || this.band,
      bandLabel: bandInfo?.shortLabel || overview.bandLabel || '全体',
      patch: overview.patch || '16.23',
      isPreview: Boolean(isPreview),
      forceVisible: Boolean(forceVisible || isPreview),
      myChampion: myChamp,
      benchChampions: bench.slice(0, 10),
      teamChampions: team.slice(0, 5),
    };
  }

  async syncChampSelectOverlay(lcuStatus) {
    if (!this.champSelectOverlayEnabled) {
      if (this.state.champSelectOverlayVisible && !this.isChampSelectPreview) {
        this.hideChampSelectOverlay();
      }
      return;
    }

    if (!lcuStatus || lcuStatus.phase !== 'ChampSelect') {
      if (!this.isChampSelectPreview && (this.state.champSelectOverlayVisible || this.lastChampSelectSignature)) {
        this.hideChampSelectOverlay();
      }
      return;
    }

    const myId = lcuStatus.myChampionId || 0;
    const teamIds = Array.isArray(lcuStatus.myTeamChampionIds) ? lcuStatus.myTeamChampionIds : [];
    const benchIds = Array.isArray(lcuStatus.benchChampionIds) ? lcuStatus.benchChampionIds : [];
    if (!myId && teamIds.length === 0 && benchIds.length === 0) return;

    const sig = `${this.band}|${lcuStatus.demoMode ? 1 : 0}|${myId}|${teamIds.join(',')}|${benchIds.join(',')}`;
    if (sig === this.lastChampSelectSignature && this.state.champSelectOverlayVisible) {
      return;
    }

    const overview = await dataService.getOverview(false, this.band);
    const payload = this._buildChampSelectPayload({
      overview,
      myChampionId: myId,
      myTeamChampionIds: teamIds,
      benchChampionIds: benchIds,
      isPreview: false,
      forceVisible: Boolean(lcuStatus.demoMode),
    });

    await this._waitOverlayReady();
    if (!this.overlayRunning) return;

    this.isChampSelectPreview = false;
    this.lastChampSelectSignature = sig;
    this.state.champSelectOverlayVisible = true;
    this._sendToOverlay(payload);
  }

  async showChampSelectPreviewOverlay({ band, durationMs = 10000 } = {}) {
    const useBand = band || this.band;
    const overview = await dataService.getOverview(false, useBand);
    const champs = overview.champions || [];
    if (champs.length < 10) {
      throw new Error('英雄数据尚未加载完成');
    }

    // Build a realistic ARAM ChampSelect preview (1 mid-tier my champ + strong OP/T1 & weak T4 bench + 5-man team)
    const myChamp = champs[Math.min(45, champs.length - 1)];
    const teamIds = [
      myChamp.id,
      champs[2]?.id,
      champs[18]?.id,
      champs[75]?.id,
      champs[130]?.id,
    ].filter(Boolean);
    const benchIds = [
      champs[0]?.id,
      champs[4]?.id,
      champs[26]?.id,
      champs[62]?.id,
      champs[115]?.id,
      champs[champs.length - 3]?.id,
    ].filter(Boolean);

    const payload = this._buildChampSelectPayload({
      overview,
      myChampionId: myChamp.id,
      myTeamChampionIds: teamIds,
      benchChampionIds: benchIds,
      isPreview: true,
      forceVisible: true,
    });

    await this._waitOverlayReady();
    this.isChampSelectPreview = true;
    this.state.champSelectOverlayVisible = true;
    this._sendToOverlay(payload);

    if (this.champSelectPreviewTimer) clearTimeout(this.champSelectPreviewTimer);
    this.champSelectPreviewTimer = setTimeout(() => {
      if (this.isChampSelectPreview) {
        this.hideChampSelectOverlay();
      }
    }, durationMs);

    return {
      ok: true,
      durationMs,
      myChampion: payload.myChampion,
      benchCount: payload.benchChampions.length,
    };
  }
}

export const ocrService = new OcrService();
