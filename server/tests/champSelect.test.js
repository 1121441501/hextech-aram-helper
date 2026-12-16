import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import https from 'node:https';
import { test } from 'node:test';
import { dataService } from '../services/dataService.js';
import { lcuService } from '../services/lcuService.js';
import { ocrService } from '../services/ocrService.js';

const subsetPath = '/lol-lobby-team-builder/champ-select/v1/subset-champion-list';
const overview = {
  champions: [
    { id: 1, name: '安妮', tier: 'T3', winRate: 0.49 },
    { id: 2, name: '奥拉夫', tier: 'T1', winRate: 0.55 },
    { id: 3, name: '加里奥', tier: 'T2', winRate: 0.51 },
  ],
};

test('LCU reads personal cards before a pick and keeps the bench independent', async (t) => {
  const me = { cellId: 0, championId: 0 };
  const session = {
    localPlayerCellId: 0,
    myTeam: [me, { cellId: 1, championId: 5 }],
    benchChampions: [{ championId: 6 }],
    allowSubsetChampionPicks: true,
    timer: { phase: 'BAN_PICK' },
  };
  const responses = {
    '/lol-gameflow/v1/gameflow-phase': 'ChampSelect',
    '/lol-summoner/v1/current-summoner': { gameName: 'Test' },
    '/lol-champ-select/v1/session': session,
    [subsetPath]: [3, 0, 1, 3, -3],
  };
  const requests = [];
  t.mock.method(https, 'request', (options, callback) => {
    requests.push(options.path);
    const request = new EventEmitter();
    request.end = () => {
      const response = new EventEmitter();
      response.statusCode = options.path in responses ? 200 : 404;
      callback(response);
      response.emit('data', JSON.stringify(responses[options.path] ?? {}));
      response.emit('end');
    };
    return request;
  });
  lcuService.credentials = { source: 'test' };
  await lcuService.pollOnce();
  assert.deepEqual(lcuService.getStatus().personalChampionIds, [3, 1]);
  assert.equal(lcuService.getStatus().myChampionId, null);

  delete responses[subsetPath];
  await lcuService.pollOnce();
  const status = lcuService.getStatus();
  assert.deepEqual(status.personalChampionIds, []);
  assert.deepEqual(status.benchChampionIds, [6]);
  assert.deepEqual(status.myTeamChampionIds, [5]);
  assert.equal(status.connected, true);

  responses[subsetPath] = [1, 2, 3, 4, 5];
  await lcuService.pollOnce();
  assert.deepEqual(lcuService.getStatus().personalChampionIds, []);

  responses[subsetPath] = [3, 2, 1];
  await lcuService.pollOnce();
  assert.deepEqual(lcuService.getStatus().personalChampionIds, [3, 2, 1]);
  requests.length = 0;
  me.championId = 2;
  await lcuService.pollOnce();
  assert.deepEqual(lcuService.getStatus().personalChampionIds, []);
  assert.equal(lcuService.getStatus().myChampionId, 2);
  me.championId = 0;
  session.timer.phase = 'FINALIZATION';
  await lcuService.pollOnce();
  session.timer.phase = 'BAN_PICK';
  session.allowSubsetChampionPicks = false;
  session.benchEnabled = true;
  await lcuService.pollOnce();
  assert.equal(requests.includes(subsetPath), false);
});

function mockOverlay(t) {
  const messages = [];
  t.mock.method(ocrService, '_sendToOverlay', (message) => messages.push(message));
  t.mock.method(ocrService, '_waitOverlayReady', async () => true);
  ocrService.overlayRunning = true;
  t.after(() => {
    ocrService.hideChampSelectOverlay();
    ocrService.overlayRunning = false;
  });
  return messages;
}

test('personal cards alone trigger the overlay, keep client order and refresh independently', async (t) => {
  const messages = mockOverlay(t);
  t.mock.method(dataService, 'getOverview', async () => overview);
  const update = (personalChampionIds) =>
    ocrService.syncChampSelectOverlay({ phase: 'ChampSelect', personalChampionIds });
  await update([1, 2]);
  await update([1, 2]);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].cmd, 'show_champ_select');
  assert.deepEqual(messages[0].personalChampions.map((champ) => champ.winRate), [0.49, 0.55]);
  await update([3, 2, 1]);
  assert.deepEqual(messages[1].personalChampions.map((champ) => champ.id), [3, 2, 1]);
  await update([]);
  assert.equal(messages.at(-1).cmd, 'hide_champ_select');
  assert.equal(ocrService.getStatus().champSelectOverlayVisible, false);
});

test('a delayed response cannot bring back the previous hand after picking', async (t) => {
  const messages = mockOverlay(t);
  let finish;
  const delayed = new Promise((resolve) => { finish = resolve; });
  const lookup = t.mock.method(dataService, 'getOverview', async () => overview);
  lookup.mock.mockImplementationOnce(() => delayed);
  const pending = ocrService.syncChampSelectOverlay({ phase: 'ChampSelect', personalChampionIds: [1, 2] });
  await ocrService.syncChampSelectOverlay({ phase: 'ChampSelect', myChampionId: 2, benchChampionIds: [1, 3] });
  finish(overview);
  await pending;
  assert.equal(messages.length, 1);
  assert.equal(messages[0].myChampion.id, 2);
  assert.deepEqual(messages[0].personalChampions, []);
  assert.deepEqual(messages[0].benchChampions.map((champ) => champ.id), [3, 1]);
});
