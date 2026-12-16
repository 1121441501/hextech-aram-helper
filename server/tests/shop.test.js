import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dataService } from '../services/dataService.js';
import { lcuService } from '../services/lcuService.js';
import { ocrService as ocr } from '../services/ocrService.js';

const itemMeta = {
  1: { name: '黯炎火炬' }, 2: { name: '影焰' }, 3: { name: '灭世者的死亡之帽' },
};
for (const [id, name] of Object.entries({
  1001: '鞋子', 3006: '狂战士胫甲', 3008: '暴食胫甲', 3009: '轻灵之靴', 3020: '法师之靴',
  3047: '铁板靴', 3111: '水银之靴', 3158: '明朗之靴',
})) itemMeta[id] = { name, types: ['Boots'] };

const staticBundle = {
  itemMeta,
  coreBuilds: { 103: [
    { items: [1, 999, 2], games: 100, win: 0.99 },
    { items: [1, 2, 3], games: 1100, win: 0.53 },
    { items: [2, 1, 3], games: 100, win: 0.61 },
  ] },
  heroHoldings: {
    103: {
      1001: { games: 999, win_rate: 0.62 }, 3020: { games: 600, win_rate: 0.51 },
      3006: { games: 5, win_rate: 0.8, low_sample: true },
    },
    86: { 3047: { games: 426, win_rate: 0.52 } },
  },
};
const augments = [{ name: '珠光护手', id: 1 }, { name: '贪欲束缚', id: 2 }];
const word = (t, x, y = 350) => ({ t, x, y, w: t.length * 36, h: 36 });
const frame = (...words) => ({ ok: true, inGame: true, screenW: 3840, screenH: 2160, words });
const shop = () => frame(word('推荐', 910), word('所有', 1160), word('物品', 1235));
const cards = () => frame(word('珠光护手', 830, 940), word('贪欲束缚', 1560, 940));

function setup(t) {
  const messages = [];
  t.mock.method(dataService, '_getStaticBundle', async () => staticBundle);
  t.mock.method(dataService, 'getOverview', async () => ({
    champions: [{ id: 103, name: '阿狸' }, { id: 86, name: '盖伦' }], augments,
  }));
  t.mock.method(dataService, 'compareAugments', async () => ({ items: augments }));
  t.mock.method(lcuService, 'getStatus', () => ({ myChampionId: 103 }));
  t.mock.method(ocr, '_sendToOverlay', (message) => messages.push(message));
  t.mock.method(ocr, '_waitOverlayReady', async () => true);
  ocr.overlayRunning = true;
  t.after(() => {
    ocr.stopAutoScan(false);
    ocr.setShopOverlayEnabled(true);
    ocr.overlayRunning = false;
  });
  return messages;
}

test('use first complete ordered build, keep all upgraded boots with low/missing samples', async (t) => {
  setup(t);
  const { build, boots } = await dataService.getShopItems(103);
  assert.deepEqual(build, { items: ['黯炎火炬', '影焰', '灭世者的死亡之帽'], winRate: 0.53, games: 1100 });
  assert.equal(boots.length, 7);
  assert.equal(boots[0].name, '法师之靴');
  assert.equal(boots[1].lowSample, true);
  assert.equal(boots[1].winRate, 0.8);
  assert.ok(boots.slice(2).every((b) => b.winRate === null));
});

test('shop follows visible icons by ID, falls back to names and suppresses small jitter', async (t) => {
  const messages = setup(t);
  const input = shop();
  input.words.push(word('水银之靴', 1500, 800));
  input.bootBoxes = [{ id: '3020', x: 670, y: 990, w: 80, h: 80 }];
  await ocr._processOcrResult(input);
  const payload = messages.at(-1);
  assert.equal(payload.cmd, 'show_shop');
  assert.equal(payload.championName, '阿狸');
  assert.equal(payload.shopAnchor.x, 910);
  assert.equal(payload.boots.find((b) => b.id === '3111').box.x, 1500);
  assert.equal(payload.boots.find((b) => b.id === '3020').box.x, 670);
  input.bootBoxes[0].x += 3;
  await ocr._processOcrResult(input);
  assert.equal(messages.length, 1);
  const covered = frame();
  covered.bootBoxes = [...input.bootBoxes, { id: '3006', x: 765, y: 990, w: 80, h: 80 }];
  await ocr._processOcrResult(covered);
  assert.equal(ocr.getStatus().shopOverlayVisible, true);
  covered.bootBoxes.pop();
  await ocr._processOcrResult(covered);
  assert.equal(ocr.getStatus().shopOverlayVisible, false);
  await ocr._processOcrResult(shop(), { championIdOverride: 86 });
  assert.equal(messages.at(-1).championName, '盖伦');
  assert.equal(messages.at(-1).build, null);
  assert.ok(messages.at(-1).boots.every((b) => !b.box));
});

test('shop and augment overlays replace one another and shop closes on blank frame or focus loss', async (t) => {
  const messages = setup(t);
  await ocr._processOcrResult(cards());
  assert.equal(messages.at(-1).cmd, 'show');
  await ocr._processOcrResult(shop());
  assert.equal(ocr.getStatus().detectedCards.length, 0);
  assert.equal(ocr.getStatus().shopOverlayVisible, true);
  await ocr._processOcrResult(frame());
  assert.equal(messages.at(-1).cmd, 'hide');
  await ocr._processOcrResult(shop());
  await ocr._processOcrResult({ ok: true, skipped: true, reason: 'not_in_game' });
  assert.equal(ocr.getStatus().shopOverlayVisible, false);
  await ocr._processOcrResult(shop());
  await ocr._processOcrResult(cards());
  assert.equal(messages.at(-1).cmd, 'show');
  assert.equal(ocr.getStatus().shopOverlayVisible, false);
});

test('require corroborating UI labels and a known champion, respect independent switch', async (t) => {
  const messages = setup(t);
  await ocr._processOcrResult(frame(word('推荐三件套', 850), word('所有物品', 1200)));
  await ocr._processOcrResult(frame(word('推荐所有物品', 120, 1740)));
  await ocr._processOcrResult(frame(word('购买', 1550, 1640)));
  await ocr._processOcrResult({ ...shop(), inGame: false });
  assert.equal(messages.length, 0);
  await ocr._processOcrResult(frame(word('惟荐', 910), word('可合成为', 2150)));
  assert.equal(messages.at(-1).cmd, 'show_shop');
  ocr.setShopOverlayEnabled(false);
  await ocr._processOcrResult(shop());
  assert.equal(messages.at(-1).cmd, 'hide');
  await ocr._processOcrResult(cards());
  assert.equal(messages.at(-1).cmd, 'show');
  ocr.setShopOverlayEnabled(true);
  lcuService.getStatus.mock.mockImplementation(() => ({}));
  await ocr._processOcrResult(shop());
  assert.equal(ocr.getStatus().shopOverlayVisible, false);
  assert.match(ocr.getStatus().lastError, /选择当前英雄/);
});

test('F10 cancels a pending shop load and the desktop preview expires', async (t) => {
  const messages = setup(t);
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  dataService._getStaticBundle.mock.mockImplementationOnce(() => pending);
  const work = ocr._processOcrResult(shop());
  await new Promise((resolve) => setImmediate(resolve));
  ocr.clearOverlay();
  finish(staticBundle);
  await work;
  assert.ok(!messages.some((m) => m.cmd === 'show_shop'));
  let expire;
  t.mock.method(globalThis, 'setTimeout', (callback) => { expire = callback; });
  await ocr.showShopPreview({ championId: 103 });
  assert.equal(messages.at(-1).forceVisible, true);
  assert.equal(ocr.getStatus().isPreview, true);
  expire();
  assert.equal(messages.at(-1).cmd, 'hide');
  assert.equal(ocr.getStatus().isPreview, false);
});

test('only match icons while tracking the shop, then return to card scanning', async (t) => {
  setup(t);
  t.mock.method(dataService, 'getBandBundle', async () => ({}));
  t.mock.method(ocr, '_ensureWorker', async () => {});
  const icons = [{ id: '3020', path: 'fixture.png' }];
  ocr.bootTemplates = { files: icons };
  t.after(() => { ocr.bootTemplates = null; });
  const frames = [shop(), shop(), frame(), cards()];
  const requests = [];
  t.mock.method(ocr, '_sendWorkerCommand', async (request) => {
    requests.push(request);
    return frames.shift();
  });
  let tick;
  t.mock.method(globalThis, 'setInterval', (fn) => { tick = fn; });
  await ocr.startAutoScan();
  for (let i = 0; i < 4; ++i) await tick();
  assert.deepEqual(requests.map((r) => r.bootTemplates), [undefined, icons, icons, undefined]);
  assert.equal(requests[1].centerOnly, false);
  assert.equal(ocr.getStatus().detectedCards.length, 2);
});
