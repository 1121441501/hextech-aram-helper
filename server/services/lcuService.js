import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import https from 'node:https';
import path from 'node:path';
import { promisify } from 'node:util';
import { runtime } from './runtime.js';

const execFileAsync = promisify(execFile);
const CONFIG_FILE = runtime.configFile;

const localHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
});

function lcuRequest({ port, password, endpoint, timeout = 2000 }) {
  return new Promise((resolve, reject) => {
    const auth = Buffer.from(`riot:${password}`).toString('base64');
    const req = https.request(
      {
        hostname: '127.0.0.1',
        port: Number(port),
        path: endpoint,
        method: 'GET',
        agent: localHttpsAgent,
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
        },
        timeout,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch {
              resolve(body);
            }
          } else {
            reject(new Error(`LCU HTTP ${res.statusCode}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('LCU request timeout'));
    });
    req.end();
  });
}

async function getPersonalChampionIds(credentials, session, myChampionId) {
  // Personal ARAM cards are separate from the shared bench. Some clients
  // keep returning the last hand after the player has made a selection.
  const hasCards = session?.allowSubsetChampionPicks ?? session?.benchEnabled;
  if (!hasCards || myChampionId || session.timer?.phase === 'FINALIZATION') return [];

  const ids = await lcuRequest({
    ...credentials,
    endpoint: '/lol-lobby-team-builder/champ-select/v1/subset-champion-list',
    timeout: 500,
  }).catch(() => []);
  if (!Array.isArray(ids)) return [];
  const cards = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  return cards.length <= 3 ? cards : [];
}

function liveClientRequest(endpoint) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: '127.0.0.1',
        port: 2999,
        path: endpoint,
        method: 'GET',
        agent: localHttpsAgent,
        headers: { Accept: 'application/json' },
        timeout: 1500,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch {
              resolve(body);
            }
          } else {
            reject(new Error(`LiveClient HTTP ${res.statusCode}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('LiveClient timeout'));
    });
    req.end();
  });
}

const PHASE_LABELS = {
  None: '大厅空闲',
  Lobby: '房间组队中',
  Matchmaking: '正在匹配队列',
  ReadyCheck: '等待接受对局',
  ChampSelect: '英雄选择（骰子池）',
  GameStart: '正在启动游戏',
  InProgress: '对局进行中',
  WaitingForStats: '结算数据加载中',
  PreEndOfGame: '对局结束',
  EndOfGame: '结算界面',
  Reconnect: '等待重连',
};

function buildCandidateLockfiles(customPath) {
  const candidates = [];

  const pushDirVariants = (dir) => {
    if (!dir) return;
    const clean = dir.trim().replace(/^["']|["']$/g, '').replace(/[\\/]+$/, '');
    if (!clean) return;
    if (clean.toLowerCase().endsWith('lockfile')) {
      candidates.push(clean);
      return;
    }
    candidates.push(path.join(clean, 'lockfile'));
    candidates.push(path.join(clean, 'LeagueClient', 'lockfile'));
    candidates.push(path.join(clean, '英雄联盟', 'LeagueClient', 'lockfile'));
  };

  if (customPath) {
    pushDirVariants(customPath);
  }
  if (process.env.LOL_PATH) {
    pushDirVariants(process.env.LOL_PATH);
  }

  // Common WeGame / Tencent CN & Riot install roots across drives C-G
  const drives = ['C:', 'D:', 'E:', 'F:', 'G:'];
  const relPaths = [
    'WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
    'WeGame\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
    '英雄联盟\\LeagueClient\\lockfile',
    'Tencent Games\\英雄联盟\\LeagueClient\\lockfile',
    'Tencent\\英雄联盟\\LeagueClient\\lockfile',
    'Program Files\\腾讯游戏\\英雄联盟\\LeagueClient\\lockfile',
    'Program Files (x86)\\腾讯游戏\\英雄联盟\\LeagueClient\\lockfile',
    'Program Files\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
    'Games\\英雄联盟\\LeagueClient\\lockfile',
    'Riot Games\\League of Legends\\lockfile',
  ];

  for (const drive of drives) {
    for (const rel of relPaths) {
      candidates.push(`${drive}\\${rel}`);
    }
  }

  return [...new Set(candidates)];
}

function isPidAlive(pid) {
  if (!pid || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means process EXISTS (often elevated WeGame process!), ESRCH means dead!
    return !(err && err.code === 'ESRCH');
  }
}

async function parseLockfile(filePath) {
  try {
    const raw = (await fs.readFile(filePath, 'utf8')).trim();
    // Format: LeagueClient:PID:PORT:PASSWORD:https
    const parts = raw.split(':');
    if (parts.length < 5) return null;
    const pid = Number(parts[1]);
    const port = Number(parts[2]);
    const password = parts[3];
    if (!port || !password) return null;

    // Verify the PID is still alive (or port responds) so stale lockfiles are ignored
    if (!isPidAlive(pid)) {
      return null;
    }

    return {
      port,
      password,
      source: 'lockfile',
      lockfilePath: filePath,
    };
  } catch {
    return null;
  }
}

async function parseUxLogFile(filePath) {
  try {
    const base = path.basename(filePath);
    const pidMatch = base.match(/_(\d+)_(\d+)_LeagueClientUx\.log$/i);
    if (pidMatch) {
      const appPid = Number(pidMatch[1]);
      const uxPid = Number(pidMatch[2]);
      if (!isPidAlive(appPid) || !isPidAlive(uxPid)) {
        return null;
      }
    }

    const fh = await fs.open(filePath, 'r');
    let head = '';
    try {
      const buf = Buffer.alloc(16384);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      head = buf.toString('utf8', 0, bytesRead);
    } finally {
      await fh.close();
    }

    const portMatch = head.match(/--app-port=(\d+)/);
    const tokenMatch = head.match(/--remoting-auth-token=([\w-]+)/);
    if (!portMatch || !tokenMatch) return null;

    const appPidMatch = head.match(/--app-pid=(\d+)/);
    if (appPidMatch && !isPidAlive(Number(appPidMatch[1]))) {
      return null;
    }

    return {
      port: Number(portMatch[1]),
      password: tokenMatch[1],
      source: 'uxlog',
      lockfilePath: filePath,
    };
  } catch {
    return null;
  }
}

class LcuService {
  constructor() {
    this.credentials = null;
    this.lastCredentialScan = 0;
    this.demoState = null;
    this.config = {
      lolPath: '',
      enabled: true,
    };
    this.championResolver = null; // optional fn(name) => championId
    this.onChampionDetected = null; // optional fn(championId) for background prefetch
    this.onStateChange = null; // optional fn(status) for ChampSelect floating tier overlay
    this.lastPrefetchedChampId = null;
    this.state = {
      connected: false,
      demoMode: false,
      enabled: true,
      connectionSource: '',
      detectedLockfile: '',
      phase: 'None',
      phaseLabel: '未检测到运行中的 LOL 客户端',
      summonerName: '',
      myChampionId: null,
      personalChampionIds: [],
      myTeamChampionIds: [],
      benchChampionIds: [],
      inGameChampionName: '',
      lastUpdated: new Date().toISOString(),
    };
    this.pollTimer = null;
    this.isPolling = false;
    this._loadConfig();
  }

  setChampionResolver(fn) {
    this.championResolver = fn;
  }

  setOnChampionDetected(fn) {
    this.onChampionDetected = fn;
  }

  setOnStateChange(fn) {
    this.onStateChange = fn;
  }

  _notifyStateChange() {
    if (!this.onStateChange) return;
    try {
      this.onStateChange(this.getStatus());
    } catch {
      // ignore state listener errors
    }
  }

  _notifyChampionDetected(champId) {
    if (!champId || champId === this.lastPrefetchedChampId) return;
    this.lastPrefetchedChampId = champId;
    if (this.onChampionDetected) {
      try {
        this.onChampionDetected(champId);
      } catch {
        // ignore prefetch callback errors
      }
    }
  }

  async _loadConfig() {
    try {
      const raw = await fs.readFile(CONFIG_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      this.config = {
        lolPath: typeof parsed.lolPath === 'string' ? parsed.lolPath : '',
        enabled: parsed.enabled !== false,
      };
      this.state.enabled = this.config.enabled;
    } catch {
      // default config
    }
  }

  async _saveConfig() {
    await fs.mkdir(path.dirname(CONFIG_FILE), { recursive: true });
    await fs.writeFile(CONFIG_FILE, JSON.stringify(this.config, null, 2), 'utf8');
  }

  getConfig() {
    return {
      ...this.config,
      detectedLockfile: this.state.detectedLockfile || '',
      connectionSource: this.state.connectionSource || '',
    };
  }

  async updateConfig({ lolPath, enabled }) {
    if (typeof lolPath === 'string') {
      this.config.lolPath = lolPath.trim();
    }
    if (typeof enabled === 'boolean') {
      this.config.enabled = enabled;
      this.state.enabled = enabled;
      if (!enabled) {
        this.credentials = null;
        this.state = {
          ...this.state,
          connected: false,
          enabled: false,
          connectionSource: '',
          phase: 'None',
          phaseLabel: '纯查表模式（已关闭客户端连接）',
          myChampionId: null,
          personalChampionIds: [],
          myTeamChampionIds: [],
          benchChampionIds: [],
          inGameChampionName: '',
          lastUpdated: new Date().toISOString(),
        };
        this._notifyStateChange();
      }
    }
    await this._saveConfig();
    this.credentials = null;
    this.lastCredentialScan = 0;
    if (this.config.enabled && !this.demoState) {
      await this.pollOnce();
    }
    return { config: this.getConfig(), status: this.getStatus() };
  }

  startPolling(intervalMs = 2500) {
    if (this.pollTimer) return;
    const poll = async () => {
      const timer = this.pollTimer;
      await this.pollOnce();
      if (this.pollTimer !== timer) return;
      // The initial card choice is short. React promptly as the lobby opens.
      const { phase, myChampionId } = this.state;
      const choosing = phase === 'ReadyCheck' || (phase === 'ChampSelect' && !myChampionId);
      this.pollTimer = setTimeout(poll, choosing ? Math.min(500, intervalMs) : intervalMs);
    };
    this.pollTimer = setTimeout(poll, 0);
  }

  stopPolling() {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  getStatus() {
    if (this.demoState) {
      return {
        ...this.demoState,
        demoMode: true,
        connected: true,
        enabled: this.config.enabled,
        lastUpdated: new Date().toISOString(),
      };
    }
    return { ...this.state, demoMode: false, enabled: this.config.enabled };
  }

  setDemoState({ enabled, championIds = [] }) {
    if (!enabled) {
      this.demoState = null;
      this._notifyStateChange();
      return this.getStatus();
    }
    const pool = [...championIds];
    const pickRandom = (count) => {
      const picked = [];
      while (picked.length < count && pool.length > 0) {
        const idx = Math.floor(Math.random() * pool.length);
        picked.push(pool.splice(idx, 1)[0]);
      }
      return picked;
    };

    const chosen = pickRandom(14);
    const myChampionId = chosen[0] ?? 103;
    const myTeamChampionIds = chosen.slice(0, 5);
    const benchChampionIds = chosen.slice(5, 11);

    this.demoState = {
      connected: true,
      demoMode: true,
      connectionSource: 'demo',
      detectedLockfile: '',
      phase: 'ChampSelect',
      phaseLabel: '演示模式 · 选人阶段（含骰子池）',
      summonerName: '海克斯体验官',
      myChampionId,
      personalChampionIds: chosen.slice(11, 14),
      myTeamChampionIds,
      benchChampionIds,
      inGameChampionName: '',
      lastUpdated: new Date().toISOString(),
    };
    this._notifyStateChange();
    return this.getStatus();
  }

  async _discoverRegistryPaths() {
    if (process.platform !== 'win32') return [];
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `
          $paths = @()
          foreach ($rk in @(
            'HKCU:\\Software\\Tencent\\LOL',
            'HKLM:\\SOFTWARE\\Tencent\\LOL',
            'HKLM:\\SOFTWARE\\WOW6432Node\\Tencent\\LOL'
          )) {
            if (Test-Path $rk) {
              $p = Get-ItemProperty $rk -ErrorAction SilentlyContinue
              if ($p.InstallPath) { $paths += $p.InstallPath }
              if ($p.installPath) { $paths += $p.installPath }
            }
          }
          $paths | Select-Object -Unique
          `,
        ],
        { timeout: 2500, windowsHide: true }
      );
      return (stdout || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  async _getCandidateLockfiles() {
    const regPaths = await this._discoverRegistryPaths();
    const candidates = [
      ...buildCandidateLockfiles(this.config.lolPath),
      ...regPaths.flatMap((p) => buildCandidateLockfiles(p)),
    ];
    return [...new Set(candidates)];
  }

  async _discoverFromLockfile(candidates) {
    for (const filePath of candidates) {
      const creds = await parseLockfile(filePath);
      if (creds) {
        return creds;
      }
    }
    return null;
  }

  async _discoverFromUxLog(candidates) {
    const dirs = [];
    for (const filePath of candidates) {
      const dir = path.dirname(filePath);
      dirs.push(dir);
      dirs.push(path.join(dir, '..', 'Game', 'Logs', 'LeagueClient Logs'));
    }
    const uniqueDirs = [...new Set(dirs)];

    for (const dir of uniqueDirs) {
      let entries;
      try {
        entries = await fs.readdir(dir);
      } catch {
        continue;
      }
      const uxLogs = entries
        .filter((name) => /_LeagueClientUx\.log$/i.test(name))
        .sort((a, b) => b.localeCompare(a))
        .slice(0, 5);

      for (const name of uxLogs) {
        const creds = await parseUxLogFile(path.join(dir, name));
        if (creds) {
          return creds;
        }
      }
    }
    return null;
  }

  async _discoverFromProcess() {
    if (process.platform !== 'win32') return null;
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "(Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" | Select-Object -First 1 -ExpandProperty CommandLine)",
        ],
        { timeout: 3000, windowsHide: true }
      );

      const cmd = (stdout || '').trim();
      if (!cmd) return null;

      const portMatch = cmd.match(/--app-port=(\d+)/);
      const tokenMatch = cmd.match(/--remoting-auth-token=([\w-]+)/);
      if (!portMatch || !tokenMatch) return null;

      return {
        port: Number(portMatch[1]),
        password: tokenMatch[1],
        source: 'process',
        lockfilePath: '',
      };
    } catch {
      return null;
    }
  }

  async _discoverCredentials() {
    const candidates = await this._getCandidateLockfiles();

    // Strategy 1: Admin-free lockfile discovery (works even when WeGame launches LOL as Admin!)
    const lockCreds = await this._discoverFromLockfile(candidates);
    if (lockCreds) return lockCreds;

    // Strategy 2: Admin-free LeagueClientUx.log discovery (for CN WeGame clients where lockfile is 0 bytes!)
    const uxLogCreds = await this._discoverFromUxLog(candidates);
    if (uxLogCreds) return uxLogCreds;

    // Strategy 3: Fallback to process command line
    return this._discoverFromProcess();
  }

  async _probeLiveClientInGame() {
    try {
      const live = await liveClientRequest('/liveclientdata/allgamedata');
      const activeName =
        live?.activePlayer?.riotIdGameName ||
        live?.activePlayer?.summonerName ||
        live?.activePlayer?.riotId;
      const activePlayer = (live?.allPlayers || []).find(
        (p) =>
          (activeName && (p.riotIdGameName === activeName || p.summonerName === activeName || p.riotId === activeName)) ||
          (live?.activePlayer?.riotId && p.riotId === live.activePlayer.riotId)
      );
      if (activePlayer?.championName) {
        const champName = activePlayer.championName;
        const resolvedId = this.championResolver ? this.championResolver(champName) : null;
        return { champName, championId: resolvedId };
      }
    } catch {
      // not in game
    }
    return null;
  }

  async pollOnce() {
    if (this.isPolling || this.demoState) return;
    if (!this.config.enabled) {
      this.state = {
        ...this.state,
        connected: false,
        enabled: false,
        phase: 'None',
        phaseLabel: '纯查表模式（已关闭客户端连接）',
        personalChampionIds: [],
        lastUpdated: new Date().toISOString(),
      };
      return;
    }

    this.isPolling = true;
    try {
      const now = Date.now();
      if (!this.credentials && now - this.lastCredentialScan > 4500) {
        this.lastCredentialScan = now;
        this.credentials = await this._discoverCredentials();
      }

      if (!this.credentials) {
        // Even if LCU isn't connected, try Riot Live Client Data API (port 2999) in case user is already in-game!
        const liveInGame = await this._probeLiveClientInGame();
        if (liveInGame) {
          const detectedId = liveInGame.championId || this.state.myChampionId;
          this.state = {
            ...this.state,
            connected: true,
            connectionSource: 'liveclient',
            phase: 'InProgress',
            phaseLabel: '对局进行中（实时接口）',
            myChampionId: detectedId,
            personalChampionIds: [],
            myTeamChampionIds: [],
            benchChampionIds: [],
            inGameChampionName: liveInGame.champName,
            lastUpdated: new Date().toISOString(),
          };
          this._notifyChampionDetected(detectedId);
          this._notifyStateChange();
          return;
        }

        this.state = {
          ...this.state,
          connected: false,
          connectionSource: '',
          phase: 'None',
          phaseLabel: '未检测到运行中的 LOL 客户端',
          myChampionId: null,
          personalChampionIds: [],
          myTeamChampionIds: [],
          benchChampionIds: [],
          inGameChampionName: '',
          lastUpdated: new Date().toISOString(),
        };
        this._notifyStateChange();
        return;
      }

      const phaseRaw = await lcuRequest({
        ...this.credentials,
        endpoint: '/lol-gameflow/v1/gameflow-phase',
      });
      const phase =
        typeof phaseRaw === 'string' ? phaseRaw.replace(/"/g, '') : String(phaseRaw || 'None');

      let summonerName = this.state.summonerName;
      if (!summonerName) {
        try {
          const me = await lcuRequest({
            ...this.credentials,
            endpoint: '/lol-summoner/v1/current-summoner',
          });
          summonerName = me?.gameName
            ? `${me.gameName}${me.tagLine ? `#${me.tagLine}` : ''}`
            : me?.displayName || '';
        } catch {
          // optional
        }
      }

      let myChampionId = null;
      let personalChampionIds = [];
      let myTeamChampionIds = [];
      let benchChampionIds = [];
      let inGameChampionName = '';

      if (phase === 'ChampSelect') {
        try {
          const session = await lcuRequest({
            ...this.credentials,
            endpoint: '/lol-champ-select/v1/session',
          });
          const localCellId = session?.localPlayerCellId;
          const myTeam = Array.isArray(session?.myTeam) ? session.myTeam : [];
          const me = myTeam.find((m) => m.cellId === localCellId);
          if (me?.championId && me.championId > 0) {
            myChampionId = me.championId;
          }
          myTeamChampionIds = myTeam
            .map((m) => m.championId)
            .filter((id) => typeof id === 'number' && id > 0);
          benchChampionIds = (session?.benchChampions || [])
            .map((b) => b.championId)
            .filter((id) => typeof id === 'number' && id > 0);
          personalChampionIds = await getPersonalChampionIds(this.credentials, session, myChampionId);
        } catch {
          // momentary transition
        }
      } else if (phase === 'InProgress' || phase === 'GameStart') {
        myChampionId = this.state.myChampionId;
        const liveInGame = await this._probeLiveClientInGame();
        if (liveInGame) {
          inGameChampionName = liveInGame.champName;
          if (liveInGame.championId) {
            myChampionId = liveInGame.championId;
          }
        }
      }

      if (!this.config.enabled || this.demoState) return;
      this.state = {
        connected: true,
        demoMode: false,
        enabled: true,
        connectionSource: this.credentials.source || 'lockfile',
        detectedLockfile: this.credentials.lockfilePath || '',
        phase,
        phaseLabel: PHASE_LABELS[phase] || phase,
        summonerName,
        myChampionId,
        personalChampionIds,
        myTeamChampionIds,
        benchChampionIds,
        inGameChampionName,
        lastUpdated: new Date().toISOString(),
      };
      this._notifyChampionDetected(myChampionId);
      this._notifyStateChange();
    } catch {
      this.credentials = null;
      this.state = {
        ...this.state,
        connected: false,
        connectionSource: '',
        phase: 'None',
        phaseLabel: '未检测到运行中的 LOL 客户端',
        myChampionId: null,
        personalChampionIds: [],
        myTeamChampionIds: [],
        benchChampionIds: [],
        inGameChampionName: '',
        lastUpdated: new Date().toISOString(),
      };
      this._notifyStateChange();
    } finally {
      this.isPolling = false;
    }
  }
}

export const lcuService = new LcuService();
