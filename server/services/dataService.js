import fs from 'node:fs/promises';
import path from 'node:path';
import { runtime } from './runtime.js';

const CACHE_DIR = runtime.cacheDir;
const BAND_CACHE_DIR = path.join(CACHE_DIR, 'cn_bands');
const SKILLS_CACHE_DIR = path.join(CACHE_DIR, 'skills');

const DATA_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const STALE_RETRY_COOLDOWN_MS = 15 * 60 * 1000; // 15 min cooldown after offline fallback
const SKILLS_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// Primary CN data source: czgreat/aramhex-data (CC BY-NC 4.0, 35M+ CN server games)
// Multi-mirror with domestic-friendly CDNs first + sticky mirror selection
const ARAMHEX_MIRRORS = [
  'https://cdn.jsdmirror.com/gh/czgreat/aramhex-data@main',
  'https://fastly.jsdelivr.net/gh/czgreat/aramhex-data@main',
  'https://cdn.jsdelivr.net/gh/czgreat/aramhex-data@main',
  'https://gh-proxy.com/https://raw.githubusercontent.com/czgreat/aramhex-data/main',
  'https://ghfast.top/https://raw.githubusercontent.com/czgreat/aramhex-data/main',
  'https://raw.githubusercontent.com/czgreat/aramhex-data/main',
];
let preferredMirror = ARAMHEX_MIRRORS[0];
const CDRAGON_BASE = 'https://raw.communitydragon.org/latest';

export const VALID_BANDS = {
  all: { key: 'all', label: '国服全体', shortLabel: '全体', shrinkK: 1500 },
  high: { key: 'high', label: '前5%高分局 (≥2400)', shortLabel: '前5%高分', shrinkK: 260 },
  mid: { key: 'mid', label: '中分局 (1600–2400)', shortLabel: '中分局', shrinkK: 650 },
  casual: { key: 'casual', label: '娱乐局 (<1600)', shortLabel: '娱乐局', shrinkK: 700 },
};

function normalizeBand(band) {
  const k = String(band || 'all').toLowerCase();
  return VALID_BANDS[k] ? k : 'all';
}

const ROLE_LABELS_ZH = {
  Fighter: '战士',
  Tank: '坦克',
  Mage: '法师',
  Assassin: '刺客',
  Marksman: '射手',
  Support: '辅助',
};

const RARITY_MAP = {
  prismatic: { key: 'kPrismatic', label: '棱彩', order: 0 },
  gold: { key: 'kGold', label: '黄金', order: 1 },
  silver: { key: 'kSilver', label: '白银', order: 2 },
  kPrismatic: { key: 'kPrismatic', label: '棱彩', order: 0 },
  kGold: { key: 'kGold', label: '黄金', order: 1 },
  kSilver: { key: 'kSilver', label: '白银', order: 2 },
};

const DISPLAY_TAG_LABELS = {
  kDamage: { key: 'amp', label: '输出增伤' },
  kResilience: { key: 'tank', label: '坦度防守' },
  kUtility: { key: 'support', label: '功能辅助' },
  kMobility: { key: 'mechanic', label: '机动位移' },
  kAttackSpeed: { key: 'ad', label: '攻速普攻' },
  kCrit: { key: 'crit', label: '暴击' },
  kAbilityHaste: { key: 'cd', label: '技能急速' },
  kGold: { key: 'gold', label: '经济发育' },
  kGeneral: { key: 'general', label: '通用强化' },
};

const RIOT_ICON_TOKEN_MAP = {
  scaleap: '法强',
  scalead: '攻击力',
  scalecrit: '暴击',
  scalehealth: '生命值',
  scalearmor: '护甲',
  scalemr: '魔抗',
  scaleas: '攻速',
  scalems: '移速',
  scalemana: '法力值',
  scalelevel: '等级',
  scalespeed: '移速',
  augment: '海克斯强化',
  statanvil: '属性铁砧',
  gold: '金币',
  onhit: '攻击特效',
};

function cleanRiotDescription(desc, dataValues = {}) {
  if (!desc) return '';
  let text = desc
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  text = text.replace(/%i:([A-Za-z0-9_]+)%/g, (_, token) => {
    return RIOT_ICON_TOKEN_MAP[token.toLowerCase()] || '';
  });

  text = text.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_, inner) => {
    const low = inner.toLowerCase();
    if (low.includes('onhit')) return '攻击特效';
    if (low.includes('omnivamp')) return '全能吸血';
    if (low.includes('grievous')) return '重伤';
    if (low.includes('shield')) return '护盾';
    if (low.includes('heal')) return '治疗';
    return '';
  });

  text = text.replace(/@([^@]+)@/g, (_, expr) => {
    const multMatch = expr.match(/^([A-Za-z0-9_]+)\*([0-9.]+)$/);
    const key = multMatch ? multMatch[1] : expr;
    const mult = multMatch ? Number(multMatch[2]) : 1;
    const foundKey = Object.keys(dataValues).find((k) => k.toLowerCase() === key.toLowerCase());
    if (foundKey !== undefined) {
      const raw = Array.isArray(dataValues[foundKey]) ? dataValues[foundKey][0] : dataValues[foundKey];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        const val = raw * mult;
        return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(1)));
      }
    }
    return '一定';
  });

  return text
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function resolveCDragonIcon(assetPath) {
  if (!assetPath || typeof assetPath !== 'string') return '';
  const rel = assetPath.replace(/^\/lol-game-data\/assets\//i, '').toLowerCase();
  return `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/${rel}`;
}

async function fetchJson(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'HextechAramHelper/1.0 (Local Desktop Assistant)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAramHexJson(relPath, timeoutMs = 10000) {
  const cleanRel = relPath.replace(/^\//, '');
  const ordered = [preferredMirror, ...ARAMHEX_MIRRORS.filter((m) => m !== preferredMirror)];
  const perMirrorTimeout = Math.min(timeoutMs, 10000);
  let lastErr = null;
  for (const base of ordered) {
    try {
      const data = await fetchJson(`${base}/${cleanRel}`, perMirrorTimeout);
      if (preferredMirror !== base) {
        preferredMirror = base;
        console.log(`[DataService] Active mirror switched to: ${base}`);
      }
      return data;
    } catch (err) {
      const reason = err?.cause?.code || err?.message || String(err);
      lastErr = new Error(`${reason} (${base})`);
    }
  }
  throw lastErr || new Error(`Failed to fetch ${cleanRel} from all mirrors`);
}

async function readCacheFile(filePath, maxAgeMs) {
  try {
    const stat = await fs.stat(filePath);
    const raw = await fs.readFile(filePath, 'utf8');
    const data = JSON.parse(raw);
    const fresh = Date.now() - stat.mtimeMs < maxAgeMs;
    return { data, fresh, mtime: stat.mtimeMs };
  } catch {
    return null;
  }
}

async function writeCacheFile(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data), 'utf8');
}

function assignChampionTiers(champions) {
  const sorted = [...champions].sort((a, b) => a.rank - b.rank || b.winRate - a.winRate);
  const total = sorted.length || 1;
  const tierMap = new Map();
  sorted.forEach((c, idx) => {
    const pct = idx / total;
    let tier = 'T3';
    if (pct < 0.06) tier = 'OP';
    else if (pct < 0.22) tier = 'T1';
    else if (pct < 0.48) tier = 'T2';
    else if (pct < 0.74) tier = 'T3';
    else if (pct < 0.90) tier = 'T4';
    else tier = 'T5';
    tierMap.set(c.id, { rank: c.rank || idx + 1, tier });
  });
  return champions.map((c) => {
    const r = tierMap.get(c.id) || { rank: 999, tier: 'T3' };
    return { ...c, rank: r.rank, tier: r.tier };
  });
}

function bootStats(itemMeta, holdings) {
  return Object.entries(itemMeta || {})
    .filter(([id, item]) => id !== '1001' && item?.types?.includes('Boots') && item.name)
    .map(([id, item]) => {
      const stat = holdings?.[id];
      const games = stat?.games || 0;
      return {
        id, name: item.name, games,
        winRate: games && Number.isFinite(stat.win_rate) ? stat.win_rate : null,
        lowSample: Boolean(stat?.low_sample),
      };
    })
    .sort((a, b) => b.games - a.games);
}

class DataService {
  constructor() {
    this.staticCache = null; // { latest, ddv, ddChamps, ddSpells, cherryById, arenaByApiName, augMeta, coreBuilds, heroItems, heroHoldings, itemMeta, fetchedAt }
    this.staticPromise = null;
    this.bandCache = new Map(); // band -> { overview, heroAugments, heroSpells, fetchedAt }
    this.bandPromises = new Map();
    this.skillsCache = new Map(); // champId -> { skillMasteries, fetchedAt }
  }

  get overviewCache() {
    return this.bandCache.get('all')?.overview || null;
  }

  prefetchChampion(champId) {
    if (!champId) return;
    // With czgreat/aramhex-data, all 173 champions' augment stats are already in RAM once the band loads!
    this.getBandBundle('all', false).catch(() => {});
  }

  async _getStaticBundle(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.staticCache && now - this.staticCache.fetchedAt < DATA_TTL_MS) {
      return this.staticCache;
    }

    const cacheFile = path.join(CACHE_DIR, 'cn_static_bundle.json');
    if (!forceRefresh) {
      const disk = await readCacheFile(cacheFile, DATA_TTL_MS);
      if (disk && disk.fresh) {
        this.staticCache = { ...disk.data, fetchedAt: disk.mtime };
        return this.staticCache;
      }
    }

    if (this.staticPromise) return this.staticPromise;

    this.staticPromise = (async () => {
      console.log('[DataService] Fetching CN aramhex-data metadata + builds + Riot zh_CN static assets...');
      const latest = await fetchAramHexJson('latest.json', 15000);
      const patchPath = latest.path || `patches/${latest.patch || '16.23'}/normal`;

      const [ddVersions, augMeta, coreBuilds, heroItems, heroHoldings, itemMeta, cherryZh, arenaZh] =
        await Promise.all([
          fetchJson('https://ddragon.leagueoflegends.com/api/versions.json', 10000).catch(() => ['16.23.1']),
          fetchAramHexJson(`${patchPath}/augments.json`, 15000),
          fetchAramHexJson(`${patchPath}/core_builds.json`, 15000).catch(() => ({})),
          fetchAramHexJson(`${patchPath}/hero_items.json`, 20000).catch(() => ({})),
          fetchAramHexJson(`${patchPath}/hero_item_holdings.json`, 20000).catch(() => ({})),
          fetchAramHexJson(`${patchPath}/item_metadata.json`, 15000).catch(() => ({})),
          fetchJson(
            `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/zh_cn/v1/cherry-augments.json`,
            15000
          ).catch(() => []),
          fetchJson(`${CDRAGON_BASE}/cdragon/arena/zh_cn.json`, 15000).catch(() => ({ augments: [] })),
        ]);

      const ddv =
        (Array.isArray(ddVersions) &&
          (ddVersions.find((v) => v.startsWith(`${latest.patch}.`)) || ddVersions[0])) ||
        `${latest.patch || '16.23'}.1`;

      const [ddChampsRaw, ddSpellsRaw] = await Promise.all([
        fetchJson(`https://ddragon.leagueoflegends.com/cdn/${ddv}/data/zh_CN/champion.json`, 15000).catch(
          () => ({ data: {} })
        ),
        fetchJson(`https://ddragon.leagueoflegends.com/cdn/${ddv}/data/zh_CN/summoner.json`, 15000).catch(
          () => ({ data: {} })
        ),
      ]);

      const ddChamps = {};
      for (const c of Object.values(ddChampsRaw?.data || {})) {
        ddChamps[String(c.key)] = {
          id: c.id,
          name: c.title, // zh_CN: title is "阿狸", name is "九尾妖狐"
          title: c.name,
          tags: c.tags || [],
        };
      }

      const ddSpells = {};
      for (const sp of Object.values(ddSpellsRaw?.data || {})) {
        ddSpells[String(sp.key)] = {
          id: String(sp.key),
          key: sp.id,
          name: sp.name,
          description: sp.description,
          icon: `https://ddragon.leagueoflegends.com/cdn/${ddv}/img/spell/${sp.image?.full || `${sp.id}.png`}`,
        };
      }

      const cherryById = {};
      for (const item of cherryZh || []) {
        cherryById[String(item.id)] = {
          augmentNameId: item.augmentNameId || '',
          nameTRA: item.nameTRA || '',
          icon: resolveCDragonIcon(item.augmentLargeIconPath || item.augmentSmallIconPath),
          rarity: item.rarity || '',
          displayTags: item.augmentDisplayTags || [],
        };
      }

      const arenaDescByKey = {};
      for (const item of arenaZh?.augments || []) {
        const cleaned = cleanRiotDescription(item.desc, item.dataValues);
        if (!cleaned) continue;
        if (item.id !== undefined) arenaDescByKey[String(item.id)] = cleaned;
        if (item.apiName) arenaDescByKey[item.apiName.toLowerCase()] = cleaned;
      }

      const bundle = {
        latest,
        patchPath,
        ddv,
        ddChamps,
        ddSpells,
        cherryById,
        arenaDescByKey,
        augMeta,
        coreBuilds,
        heroItems,
        heroHoldings,
        itemMeta,
      };

      await writeCacheFile(cacheFile, bundle);
      this.staticCache = { ...bundle, fetchedAt: Date.now() };
      return this.staticCache;
    })()
      .catch(async (err) => {
        console.warn('[DataService] Static bundle fetch failed:', err.message);
        const stale = await readCacheFile(cacheFile, Number.MAX_SAFE_INTEGER);
        if (stale) {
          console.log('[DataService] Using local cached static bundle (will retry online in 15 min).');
          this.staticCache = {
            ...stale.data,
            fetchedAt: Date.now() - DATA_TTL_MS + STALE_RETRY_COOLDOWN_MS,
          };
          return this.staticCache;
        }
        throw err;
      })
      .finally(() => {
        this.staticPromise = null;
      });

    return this.staticPromise;
  }

  async getBandBundle(bandInput = 'all', forceRefresh = false) {
    const band = normalizeBand(bandInput);
    const now = Date.now();
    const mem = this.bandCache.get(band);
    if (!forceRefresh && mem && now - mem.fetchedAt < DATA_TTL_MS) {
      return mem;
    }

    const cacheFile = path.join(BAND_CACHE_DIR, `${band}.json`);
    if (!forceRefresh) {
      const disk = await readCacheFile(cacheFile, DATA_TTL_MS);
      if (disk && disk.fresh) {
        const hydrated = { ...disk.data, fetchedAt: disk.mtime };
        this.bandCache.set(band, hydrated);
        return hydrated;
      }
    }

    if (this.bandPromises.has(band)) {
      return this.bandPromises.get(band);
    }

    const task = this._fetchAndBuildBand(band, cacheFile, forceRefresh)
      .catch(async (err) => {
        console.warn(`[DataService] Band(${band}) fetch failed:`, err.message);
        const stale = await readCacheFile(cacheFile, Number.MAX_SAFE_INTEGER);
        if (stale) {
          console.log(`[DataService] Using local cached band(${band}) data (will retry online in 15 min).`);
          const hydrated = {
            ...stale.data,
            fetchedAt: Date.now() - DATA_TTL_MS + STALE_RETRY_COOLDOWN_MS,
          };
          this.bandCache.set(band, hydrated);
          return hydrated;
        }
        throw err;
      })
      .finally(() => {
        this.bandPromises.delete(band);
      });

    this.bandPromises.set(band, task);
    return task;
  }

  async _fetchAndBuildBand(band, cacheFile, forceRefresh) {
    const staticBundle = await this._getStaticBundle(forceRefresh);
    const { latest, patchPath, ddv, ddChamps, cherryById, arenaDescByKey, augMeta } = staticBundle;
    const bandMeta = VALID_BANDS[band];
    const bandPrefix = band === 'all' ? patchPath : `${patchPath}/bands/${band}`;

    console.log(`[DataService] Fetching CN aramhex-data band="${band}" (${bandPrefix})...`);
    const [heroesRaw, heroAugmentsRaw, heroSpellsRaw] = await Promise.all([
      fetchAramHexJson(`${bandPrefix}/heroes.json`, 15000),
      fetchAramHexJson(`${bandPrefix}/hero_augments.json`, 20000),
      fetchAramHexJson(`${bandPrefix}/hero_spells.json`, 15000).catch(() => ({})),
    ]);

    // Build augment metadata + aggregate global stats across all champions for this band
    const augAgg = new Map();
    for (const [augId, raw] of Object.entries(augMeta || {})) {
      const c = cherryById[String(augId)];
      const cleanApiName = c?.augmentNameId?.replace(/^ARAM_/i, '').toLowerCase();
      const desc =
        arenaDescByKey[String(augId)] ||
        (c?.augmentNameId ? arenaDescByKey[c.augmentNameId.toLowerCase()] : '') ||
        (cleanApiName ? arenaDescByKey[cleanApiName] : '') ||
        '';
      const rInfo = RARITY_MAP[raw.rarity] || RARITY_MAP[c?.rarity] || RARITY_MAP.gold;

      const cats = [];
      const catLabels = [];
      for (const dt of c?.displayTags || []) {
        const mapped = DISPLAY_TAG_LABELS[dt];
        if (mapped && !cats.includes(mapped.key)) {
          cats.push(mapped.key);
          catLabels.push(mapped.label);
        }
      }

      augAgg.set(String(augId), {
        id: Number(augId),
        name: raw.name || c?.nameTRA || `#${augId}`,
        nameEn: c?.augmentNameId?.replace(/^ARAM_/i, '') || '',
        apiName: c?.augmentNameId || '',
        rarity: rInfo.key,
        rarityLabel: rInfo.label,
        icon: c?.icon || '',
        fallbackIcon: c?.icon || '',
        description: desc,
        descriptionEn: '',
        categories: cats,
        categoryLabels: catLabels,
        totalGames: 0,
        totalWins: 0,
        weightedLiftSum: 0,
        topChampions: [],
      });
    }

    let totalHeroParticipations = 0;
    for (const h of Object.values(heroesRaw || {})) {
      totalHeroParticipations += h?.games || 0;
    }

    const rawChampions = [];
    const shrinkK = bandMeta.shrinkK;

    for (const [champId, raw] of Object.entries(heroesRaw || {})) {
      const dd = ddChamps[String(champId)];
      const alias = dd?.id || raw.alias || String(champId);
      const shortName = raw.name || dd?.name || `#${champId}`;
      const title = raw.title || dd?.title || '';
      const fullName = title ? `${title} ${shortName}` : shortName;
      const tags = dd?.tags || [];
      const icon = `https://ddragon.leagueoflegends.com/cdn/${ddv}/img/champion/${alias}.png`;
      const baseWr = raw.win_rate || 0.5;
      const champGames = raw.games || 0;

      const champAugsObj = heroAugmentsRaw[String(champId)] || {};
      const byRarityBuckets = { kPrismatic: [], kGold: [], kSilver: [] };

      for (const [augId, stat] of Object.entries(champAugsObj)) {
        const aug = augAgg.get(String(augId));
        if (!aug || !stat || !stat.games) continue;
        const wr = stat.win_rate || 0;
        const lift = wr - baseWr;
        const pickRate = champGames > 0 ? stat.games / champGames : 0;
        const shrink = stat.games / (stat.games + shrinkK);
        const score = lift * shrink - (stat.low_sample ? 0.02 : 0);

        aug.totalGames += stat.games;
        aug.totalWins += stat.wins || Math.round(wr * stat.games);
        aug.weightedLiftSum += lift * stat.games;

        const entry = {
          id: Number(augId),
          name: aug.name,
          icon: aug.icon,
          fallbackIcon: aug.fallbackIcon,
          rarity: aug.rarity,
          winRate: wr,
          lift,
          score,
          pickRate,
          games: stat.games,
          lowSample: Boolean(stat.low_sample),
        };
        if (byRarityBuckets[aug.rarity]) {
          byRarityBuckets[aug.rarity].push(entry);
        }
      }

      const sortTop = (arr) =>
        arr
          .filter((a) => !a.lowSample || arr.length <= 5)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);

      rawChampions.push({
        id: Number(champId),
        alias,
        name: shortName,
        title,
        fullName,
        nameEn: alias,
        icon,
        tags,
        roleLabels: tags.map((t) => ROLE_LABELS_ZH[t] || t),
        winRate: baseWr,
        rawWinRate: baseWr,
        pickRate: raw.pick_rate || 0,
        games: champGames,
        rank: raw.rank || 999,
        topAugments: {
          kPrismatic: sortTop(byRarityBuckets.kPrismatic),
          kGold: sortTop(byRarityBuckets.kGold),
          kSilver: sortTop(byRarityBuckets.kSilver),
        },
        synergies: [],
      });
    }

    const champions = assignChampionTiers(rawChampions);

    // Populate topChampions for each augment from non-low-sample entries
    for (const champ of champions) {
      const champAugsObj = heroAugmentsRaw[String(champ.id)] || {};
      for (const [augId, stat] of Object.entries(champAugsObj)) {
        if (!stat || stat.low_sample || !stat.games) continue;
        const aug = augAgg.get(String(augId));
        if (!aug) continue;
        const wr = stat.win_rate || 0;
        const lift = wr - champ.winRate;
        const pickRate = champ.games > 0 ? stat.games / champ.games : 0;
        aug.topChampions.push({
          id: champ.id,
          name: champ.name,
          icon: champ.icon,
          tier: champ.tier,
          winRate: wr,
          lift,
          pickRate,
          games: stat.games,
        });
      }
    }

    const augments = [];
    for (const aug of augAgg.values()) {
      const wr = aug.totalGames > 0 ? aug.totalWins / aug.totalGames : 0.5;
      const avgLift = aug.totalGames > 0 ? aug.weightedLiftSum / aug.totalGames : 0;
      const pickRate = totalHeroParticipations > 0 ? aug.totalGames / totalHeroParticipations : 0;
      aug.topChampions.sort((a, b) => b.lift - a.lift || b.winRate - a.winRate);

      augments.push({
        id: aug.id,
        name: aug.name,
        nameEn: aug.nameEn,
        apiName: aug.apiName,
        rarity: aug.rarity,
        rarityLabel: aug.rarityLabel,
        icon: aug.icon,
        fallbackIcon: aug.fallbackIcon,
        description: aug.description,
        descriptionEn: aug.descriptionEn,
        categories: aug.categories,
        categoryLabels: aug.categoryLabels,
        winRate: wr,
        rawWinRate: wr,
        lift: avgLift,
        pickRate,
        games: aug.totalGames,
        slots: [],
        topChampions: aug.topChampions.slice(0, 12),
      });
    }

    const categoryMap = new Map();
    for (const a of augments) {
      a.categories.forEach((k, i) => {
        if (!categoryMap.has(k)) categoryMap.set(k, a.categoryLabels[i] || k);
      });
    }

    const overview = {
      source: 'czgreat/aramhex-data',
      sourceLabel: `国服七大区 · ${bandMeta.label}`,
      license: 'CC BY-NC 4.0',
      band,
      bandLabel: bandMeta.label,
      availableBands: Object.values(VALID_BANDS).map(({ key, label, shortLabel }) => ({
        key,
        label,
        shortLabel,
      })),
      patch: latest.patch || '16.23',
      ddv,
      totalMatches: latest.matches || 0,
      snapshotAt: latest.snapshot_at || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      totalChampions: champions.length,
      totalAugments: augments.length,
      categories: Array.from(categoryMap.entries()).map(([key, label]) => ({ key, label })),
      champions: champions.sort((a, b) => a.rank - b.rank),
      augments: augments.sort((a, b) => b.winRate - a.winRate),
    };

    const bundle = {
      overview,
      heroAugments: heroAugmentsRaw,
      heroSpells: heroSpellsRaw,
    };

    await writeCacheFile(cacheFile, bundle);
    const hydrated = { ...bundle, fetchedAt: Date.now() };
    this.bandCache.set(band, hydrated);
    console.log(
      `[DataService] Built CN band="${band}": Patch ${overview.patch}, ${overview.totalChampions} champs, ${overview.totalAugments} augments, ${(overview.totalMatches / 10000).toFixed(0)}万 matches.`
    );
    return hydrated;
  }

  async getOverview(forceRefresh = false, band = 'all') {
    const bundle = await this.getBandBundle(band, forceRefresh);
    return bundle.overview;
  }

  async _getOpggSkillMasteries(champId) {
    const idStr = String(champId);
    const now = Date.now();
    const mem = this.skillsCache.get(idStr);
    if (mem && now - mem.fetchedAt < SKILLS_TTL_MS) {
      return mem.skillMasteries;
    }

    const cacheFile = path.join(SKILLS_CACHE_DIR, `${idStr}.json`);
    const disk = await readCacheFile(cacheFile, SKILLS_TTL_MS);
    if (disk && disk.fresh) {
      this.skillsCache.set(idStr, { skillMasteries: disk.data, fetchedAt: disk.mtime });
      return disk.data;
    }

    const opggAram = await fetchJson(
      `https://lol-api-champion.op.gg/api/global/champions/aram/${idStr}/none`,
      3000
    ).catch(() => null);

    const skillMasteries = (opggAram?.data?.skill_masteries || []).slice(0, 2).map((sm) => ({
      priority: sm.ids || [],
      winRate: sm.play ? sm.win / sm.play : 0,
      pickRate: sm.pick_rate || 0,
      games: sm.play || 0,
      order: sm.builds?.[0]?.order || [],
    }));

    if (skillMasteries.length > 0) {
      this.skillsCache.set(idStr, { skillMasteries, fetchedAt: Date.now() });
      await writeCacheFile(cacheFile, skillMasteries).catch(() => {});
    }
    return skillMasteries;
  }

  // These two item datasets are shared by all bands. Keep the author's build
  // ranking and purchase order, never infer a trio from individual win rates.
  async getShopItems(champId) {
    const { coreBuilds, itemMeta, heroHoldings, ddv } = await this._getStaticBundle();
    const first = coreBuilds?.[champId]?.find((b) =>
      b.items?.length === 3 && b.games > 0 && Number.isFinite(b.win) &&
      b.items.every((id) => itemMeta?.[id]?.name));
    return {
      ddv,
      build: first ? {
        items: first.items.map((id) => itemMeta[id].name),
        winRate: first.win,
        games: first.games,
      } : null,
      boots: bootStats(itemMeta, heroHoldings?.[champId]),
    };
  }

  async getChampionDetail(champId, forceRefresh = false, { includeSkills = true, band = 'all' } = {}) {
    const idStr = String(champId);
    const normBand = normalizeBand(band);
    const [bandBundle, staticBundle] = await Promise.all([
      this.getBandBundle(normBand, forceRefresh),
      this._getStaticBundle(forceRefresh),
    ]);

    const { overview, heroAugments, heroSpells } = bandBundle;
    const { ddv, ddSpells, coreBuilds, heroItems, heroHoldings, itemMeta } = staticBundle;

    const champ = overview.champions.find((c) => String(c.id) === idStr);
    if (!champ) {
      throw new Error(`Champion ${idStr} not found`);
    }

    const augById = new Map(overview.augments.map((a) => [String(a.id), a]));
    const shrinkK = VALID_BANDS[normBand].shrinkK;
    const champAugsObj = heroAugments[idStr] || {};

    const allAugments = [];
    for (const [augId, stat] of Object.entries(champAugsObj)) {
      const baseAug = augById.get(String(augId));
      if (!baseAug || !stat || !stat.games) continue;
      const wr = stat.win_rate || 0;
      const lift = wr - champ.winRate;
      const pickRate = champ.games > 0 ? stat.games / champ.games : 0;
      const shrink = stat.games / (stat.games + shrinkK);
      const score = lift * shrink - (stat.low_sample ? 0.025 : 0);
      const isTrap = !stat.low_sample && lift <= -0.035;

      allAugments.push({
        id: baseAug.id,
        name: baseAug.name,
        nameEn: baseAug.nameEn,
        icon: baseAug.icon,
        fallbackIcon: baseAug.fallbackIcon,
        rarity: baseAug.rarity,
        rarityLabel: baseAug.rarityLabel,
        description: baseAug.description,
        categories: baseAug.categories,
        categoryLabels: baseAug.categoryLabels,
        winRate: wr,
        lift,
        score,
        lcb: null,
        pickRate,
        games: stat.games,
        lowSample: Boolean(stat.low_sample),
        slots: [],
        globalWinRate: baseAug.winRate,
        isTrap,
        isTop: !stat.low_sample && lift >= 0.02,
      });
    }

    allAugments.sort((a, b) => b.score - a.score);

    const byRarity = {
      kPrismatic: allAugments.filter((a) => a.rarity === 'kPrismatic' && !a.isTrap),
      kGold: allAugments.filter((a) => a.rarity === 'kGold' && !a.isTrap),
      kSilver: allAugments.filter((a) => a.rarity === 'kSilver' && !a.isTrap),
    };

    const trapAugments = allAugments
      .filter((a) => !a.lowSample && a.lift <= -0.03)
      .sort((a, b) => a.lift - b.lift)
      .slice(0, 12);

    const resolveItem = (itemId) => {
      const key = String(itemId);
      const meta = itemMeta?.[key];
      const baseId = Number(itemId) > 100000 ? String(Number(itemId) % 100000) : key;
      return {
        id: key,
        name: meta?.name || `装备 #${key}`,
        plaintext: '',
        gold: meta?.total || 0,
        icon:
          meta?.icon ||
          `https://ddragon.leagueoflegends.com/cdn/${ddv}/img/item/${baseId}.png`,
        types: meta?.types || [],
      };
    };

    // High-elo ordered 3-item core builds from core_builds.json
    const buildClusters = (coreBuilds?.[idStr] || []).slice(0, 6).map((b, idx) => ({
      name: `国服高玩三件套 #${idx + 1}`,
      nameEn: `Core Build #${idx + 1}`,
      winRate: b.win || 0,
      lift: (b.win || 0) - champ.winRate,
      pickRate: b.pick || 0,
      games: b.games || 0,
      coreItems: (b.items || []).map((id) => resolveItem(id)),
      options: [],
    }));

    // Single completed items from hero_items.json (all CN games)
    const allChampGames = this.bandCache.get('all')?.overview?.champions?.find((c) => String(c.id) === idStr)?.games || champ.games;
    const rawSingleItems = Object.entries(heroItems?.[idStr] || {})
      .map(([itemId, st]) => {
        if (!st || !st.games || st.low_sample) return null;
        const info = resolveItem(itemId);
        const wr = st.win_rate || 0;
        const lift = wr - champ.winRate;
        const pickRate = allChampGames > 0 ? st.games / allChampGames : 0;
        const score = lift * (st.games / (st.games + 1500));
        return {
          ...info,
          isPrismaticItem: Number(itemId) > 100000 || info.gold >= 4000,
          winRate: wr,
          lift,
          pickRate,
          games: st.games,
          score,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);

    const singleItems = rawSingleItems.slice(0, 12);

    // Boots from hero_item_holdings.json (exclude basic 300g boots 1001)
    const boots = bootStats(itemMeta, heroHoldings?.[idStr])
      .filter((b) => b.winRate != null && !b.lowSample)
      .slice(0, 5)
      .map(({ id, games, winRate }) => ({
        ...resolveItem(id), games, winRate,
        lift: winRate - champ.winRate,
        pickRate: allChampGames > 0 ? games / allChampGames : 0,
      }));

    // Summoner spells from band-specific hero_spells.json
    const totalSpellGames = Object.values(heroSpells?.[idStr] || {}).reduce(
      (sum, s) => sum + (s?.games || 0),
      0
    );
    const summonerSpells = Object.entries(heroSpells?.[idStr] || {})
      .map(([slug, st]) => {
        if (!st || !st.games || st.low_sample) return null;
        const ids = String(slug).split('+').filter(Boolean);
        return {
          spells: ids.map(
            (sid) =>
              ddSpells?.[sid] || {
                id: sid,
                name: `技能 #${sid}`,
                icon: '',
              }
          ),
          winRate: st.win_rate || 0,
          lift: (st.win_rate || 0) - champ.winRate,
          pickRate: totalSpellGames > 0 ? st.games / totalSpellGames : 0,
          games: st.games,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.games - a.games)
      .slice(0, 4);

    const skillMasteries = includeSkills ? await this._getOpggSkillMasteries(idStr) : [];

    return {
      champion: champ,
      band: normBand,
      bandLabel: VALID_BANDS[normBand].label,
      patch: overview.patch,
      updatedAt: overview.updatedAt,
      augmentCount: allAugments.length,
      allAugments,
      byRarity,
      trapAugments,
      augmentStyles: [],
      buildClusters,
      coreCombos: [],
      singleItems,
      boots,
      summonerSpells,
      skillMasteries,
      synergies: [],
    };
  }

  async compareAugments({ championId, augmentIds, round, band = 'all' }) {
    const normBand = normalizeBand(band);
    const overview = await this.getOverview(false, normBand);
    // 0ms RAM lookup once band is loaded! Never waits on OP.GG!
    const detail = championId
      ? await this.getChampionDetail(championId, false, { includeSkills: false, band: normBand }).catch(
          () => null
        )
      : null;

    const champAugById = new Map((detail?.allAugments || []).map((a) => [String(a.id), a]));
    const globalAugById = new Map(overview.augments.map((a) => [String(a.id), a]));

    const results = (augmentIds || [])
      .filter((id) => id !== null && id !== undefined && id !== '')
      .map((id) => {
        const key = String(id);
        const cAug = champAugById.get(key);
        const gAug = globalAugById.get(key);
        if (!cAug && !gAug) return null;

        const base = cAug || {
          ...gAug,
          score: gAug.lift,
          lowSample: true,
          isFallbackGlobal: true,
        };

        const effectiveWinRate = base.winRate;
        const effectiveLift = base.lift;

        // Prioritize Bayesian-shrunk score + raw winRate; lightly penalize low_sample flukes
        const confidenceBonus = Math.min(0.01, Math.log10(Math.max(10, base.games)) * 0.002);
        const lowSamplePenalty = base.lowSample ? -0.025 : 0;
        const decisionScore =
          (effectiveWinRate || 0.5) +
          (base.score ?? effectiveLift ?? 0) * 0.65 +
          confidenceBonus +
          lowSamplePenalty +
          (base.isFallbackGlobal ? -0.02 : 0);

        return {
          ...base,
          isFallbackGlobal: Boolean(!cAug),
          roundUsed: null,
          effectiveWinRate,
          effectiveLift,
          roundSlot: null,
          decisionScore,
        };
      })
      .filter(Boolean);

    const ranked = [...results].sort((a, b) => b.decisionScore - a.decisionScore);
    const bestId = ranked[0]?.id ?? null;

    return {
      champion: detail?.champion || null,
      band: normBand,
      bandLabel: VALID_BANDS[normBand].label,
      round: round ? Number(round) : null,
      bestAugmentId: bestId,
      items: results.map((item) => {
        const rankIdx = ranked.findIndex((r) => r.id === item.id);
        const diffFromBest = ranked[0] ? item.effectiveWinRate - ranked[0].effectiveWinRate : 0;
        let verdict = '可选';
        if (rankIdx === 0) verdict = '最佳推荐';
        else if (item.effectiveLift <= -0.03 && !item.lowSample) verdict = '慎选/陷阱';
        else if (diffFromBest >= -0.015) verdict = '强力备选';
        return {
          ...item,
          compareRank: rankIdx + 1,
          isBest: item.id === bestId,
          diffFromBest,
          verdict,
        };
      }),
    };
  }
}

export const dataService = new DataService();
