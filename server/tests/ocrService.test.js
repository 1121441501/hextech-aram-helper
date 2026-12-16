import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dataService } from '../services/dataService.js';
import { ocrService } from '../services/ocrService.js';

const names = [
  '珠光护手', '贪欲束缚', '缩小射线', '全能龙魂', '邦！', '罪恶快感', '罪恶快感！',
  '循环往复', '终极循环往复', '三重射击', '多重射击',
];
const augments = names.map((name, id) => ({ name, id }));
const away = { ok: true, skipped: true, reason: 'not_in_game' };

function frame(...titles) {
  const words = titles.map((t, i) => ({
    t, x: 830 + i * 730, y: 940, w: t.length * 40, h: 40,
  }));
  return { ok: true, inGame: true, screenW: 3840, screenH: 2160, words };
}

function cardIds(result) {
  return result.detectedCards.map((card) => card.id);
}

function setup(t) {
  const messages = [];
  t.mock.method(dataService, 'getOverview', async () => ({ augments }));
  t.mock.method(dataService, 'compareAugments', async ({ augmentIds }) => ({
    items: augmentIds.map((id) => augments[id]),
  }));
  t.mock.method(ocrService, '_sendToOverlay', (message) => messages.push(message));
  ocrService.overlayRunning = true;
  t.after(() => {
    ocrService.clearOverlay();
    ocrService.overlayRunning = false;
  });
  return messages;
}

test('Alt-Tab retains the previous row through blank and single-title frames, then expires in game', async (t) => {
  const messages = setup(t);
  const full = frame(...names.slice(0, 3));
  const { detectedCards } = await ocrService._processOcrResult(full);
  assert.equal(detectedCards.length, 3);
  await ocrService._processOcrResult(away);
  await ocrService._processOcrResult(away);
  assert.deepEqual(messages.map((msg) => msg.cmd), ['show']);

  ocrService.lastDetectedAt -= 30_000;
  await ocrService._processOcrResult(frame());
  assert.equal(messages.at(-1).cmd, 'show');
  assert.equal(messages.at(-1).forceVisible, false);
  assert.deepEqual(messages.at(-1).cards, detectedCards);
  await ocrService._processOcrResult(frame(names[0]));
  assert.deepEqual(ocrService.getStatus().detectedCards, detectedCards);

  ocrService.lastDetectedAt -= 5000;
  for (let i = 0; i < 6; i++) await ocrService._processOcrResult(frame());
  assert.equal(messages.at(-1).cmd, 'hide');
  assert.deepEqual(ocrService.getStatus().detectedCards, []);
});

test('a short dropout keeps all badges, a reroll replaces the changed card immediately', async (t) => {
  setup(t);
  await ocrService._processOcrResult(frame(...names.slice(0, 3)));
  const partial = await ocrService._processOcrResult(frame(names[0], names[1]));
  assert.equal(partial.detectedCards.length, 3);
  const reroll = await ocrService._processOcrResult(frame(names[0], names[1], names[3]));
  assert.deepEqual(cardIds(reroll), [0, 1, 3]);
  ocrService.lastDetectedAt -= 2500;
  const persistent = await ocrService._processOcrResult(frame(names[0], names[1]));
  assert.deepEqual(cardIds(persistent), [0, 1]);
});

test('auto scan widens after a partial frame and recovers the fourth card', async (t) => {
  setup(t);
  t.mock.method(dataService, 'getBandBundle', async () => ({}));
  t.mock.method(ocrService, '_waitOverlayReady', async () => true);
  t.mock.method(ocrService, '_ensureWorker', async () => {});
  const requests = [];
  const frames = [frame(), frame(...names.slice(0, 3)), frame(...names.slice(0, 4)),
    frame(names[0]), frame(...names.slice(0, 4))];
  t.mock.method(ocrService, '_sendWorkerCommand', async (request) => {
    requests.push(request);
    return frames.shift();
  });
  let tick;
  t.mock.method(globalThis, 'setInterval', (callback) => { tick = callback; });
  await ocrService.startAutoScan();
  try {
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(requests[1].centerOnly, true);
    assert.equal(requests[2].titleY, undefined);
    assert.equal(requests[3].titleY, 940 / 2160);
    assert.equal(requests[4].titleY, undefined);
    assert.deepEqual(cardIds(ocrService.getStatus()), [0, 1, 2, 3]);
  } finally {
    ocrService.stopAutoScan(false);
  }
});

test('in-game F8 follows game focus and explicit hide cancels recovery', async (t) => {
  const messages = setup(t);
  await ocrService._processOcrResult(frame(names[0]), { manual: true, minCards: 1 });
  assert.equal(messages.at(-1).forceVisible, false);
  await ocrService._processOcrResult(away);
  ocrService.clearOverlay();
  messages.length = 0;
  await ocrService._processOcrResult(frame(names[0]));
  assert.deepEqual(messages, []);
});

test('preserve meaningful punctuation and choose the full title over a shorter substring', async (t) => {
  setup(t);
  const result = await ocrService._processOcrResult(frame('邦!', '罪恶快感！', '终纹循环往复', '罪恶快感'));
  assert.deepEqual(cardIds(result), [4, 6, 8, 5]);
});

test('duplicate mentions off the card row and ambiguous OCR do not displace real titles', async (t) => {
  setup(t);
  const input = frame(names[0], '王重射击', names[1]);
  input.words.unshift({ ...input.words[0], y: 500 });
  const result = await ocrService._processOcrResult(input);
  assert.deepEqual(cardIds(result), [0, 1]);
  assert.equal(result.detectedCards[0].box.y, 940);
});
