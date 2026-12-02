import fs from 'node:fs/promises';
import path from 'node:path';
import { runtime } from './runtime.js';

const CACHE_DIR = runtime.cacheDir;
const CHAMP_CACHE_DIR = path.join(CACHE_DIR, 'champions');

const OVERVIEW_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours
const DETAIL_TTL_MS = 3 * 60 * 60 * 1000;

const ARAMMETA_BASE = 'https://arammeta.com';
const CDRAGON_BASE = 'https://raw.communitydragon.org/latest';

// Lightweight Traditional -> Simplified character map for common LoL gaming terms
// (used as fallback when arammeta desc_zh is Traditional Chinese)
const T2S_MAP = {
  '傷': '伤', '體': '体', '護': '护', '盾': '盾', '擊': '击', '殺': '杀',
  '敵': '敌', '軍': '军', '隊': '队', '友': '友', '時': '时', '間': '间',
  '獲': '获', '額': '额', '對': '对', '點': '点', '強': '强', '層': '层',
  '數': '数', '值': '值', '術': '术', '雙': '双', '單': '单', '範': '范',
  '圍': '围', '內': '内', '發': '发', '觸': '触', '減': '减', '緩': '缓',
  '暈': '晕', '眩': '眩', '綁': '绑', '禁': '禁', '錮': '锢', '擊': '击',
  '飛': '飞', '退': '退', '移': '移', '動': '动', '速': '速', '標': '标',
  '記': '记', '進': '进', '戰': '战', '鬥': '斗', '復': '复', '甦': '苏',
  '癒': '愈', '療': '疗', '過': '过', '超': '超', '疊': '叠', '積': '积',
  '轉': '转', '換': '换', '與': '与', '為': '为', '並': '并', '從': '从',
  '後': '后', '會': '会', '來': '来', '個': '个', '這': '这', '讓': '让',
  '無': '无', '法': '法', '將': '将', '當': '当', '開': '开', '關': '关',
  '裝': '装', '備': '备', '買': '买', '賣': '卖', '價': '价', '錢': '钱',
  '幣': '币', '隨': '随', '機': '机', '選': '选', '擇': '择', '給': '给',
  '予': '予', '附': '附', '帶': '带', '額': '额', '外': '外', '滿': '满',
  '級': '级', '階': '阶', '段': '段', '類': '类', '型': '型', '屬': '属',
  '線': '线', '軌': '轨', '跡': '迹', '彈': '弹', '道': '道', '射': '射',
  '程': '程', '視': '视', '野': '野', '隱': '隐', '現': '现', '顯': '显',
  '斬': '斩', '處': '处', '決': '决', '瀕': '濒', '臨': '临', '險': '险',
  '風': '风', '雷': '雷', '電': '电', '火': '火', '焰': '焰', '冰': '冰',
  '霜': '霜', '嵐': '岚', '劍': '剑', '刃': '刃', '槍': '枪', '盾': '盾',
  '甲': '甲', '靴': '靴', '戒': '戒', '鍊': '链', '鎖': '锁', '鉤': '钩',
  '錘': '锤', '斧': '斧', '弓': '弓', '箭': '箭', '杖': '杖', '書': '书',
  '師': '师', '戰': '战', '士': '士', '刺': '刺', '客': '客', '坦': '坦',
  '輔': '辅', '助': '助', '遠': '远', '近': '近', '稱': '称', '號': '号',
  '專': '专', '屬': '属', '獨': '独', '特': '特', '殊': '殊', '極': '极',
  '終': '终', '絕': '绝', '釋': '释', '放': '放', '詠': '咏', '唱': '唱',
  '導': '导', '引': '引', '爆': '爆', '炸': '炸', '衝': '冲', '鋒': '锋',
  '閃': '闪', '躍': '跃', '跳': '跳', '傳': '传', '送': '送', '召': '召',
  '喚': '唤', '物': '物', '靈': '灵', '魂': '魂', '氣': '气', '勢': '势',
  '勝': '胜', '負': '负', '輸': '输', '贏': '赢', '續': '续', '延': '延',
  '長': '长', '縮': '缩', '短': '短', '卻': '却', '冷': '冷', '卻': '却',
  '卻': '却', '適': '适', '韌': '韧', '穿': '穿', '透': '透', '吸': '吸',
  '飲': '饮', '奪': '夺', '竊': '窃', '偷': '偷', '燒': '烧', '灼': '灼',
  '毒': '毒', '蝕': '蚀', '裂': '裂', '破': '破', '碎': '碎', '震': '震',
  '蕩': '荡', '懾': '慑', '恐': '恐', '懼': '惧', '魅': '魅', '惑': '惑',
  '諷': '讽', '嘲': '嘲', '沉': '沉', '默': '默', '致': '致', '盲': '盲',
  '淨': '净', '驅': '驱', '散': '散', '免': '免', '疫': '疫', '霸': '霸',
  '實': '实', '真': '真', '魔': '魔', '攻': '攻', '防': '防', '禦': '御',
  '抗': '抗', '暴': '暴', '運': '运', '氣': '气', '獎': '奖', '勵': '励',
  '額': '额', '寶': '宝', '箱': '箱', '鍛': '锻', '造': '造', '砧': '砧',
  '鐵': '铁', '銀': '银', '金': '金', '稜': '棱', '彩': '彩', '鑽': '钻',
  '藍': '蓝', '紅': '红', '綠': '绿', '黃': '黄', '紫': '紫', '黑': '黑',
  '白': '白', '灰': '灰', '陰': '阴', '影': '影', '光': '光', '輝': '辉',
  '耀': '耀', '星': '星', '辰': '辰', '隕': '陨', '落': '落', '龍': '龙',
  '鳳': '凤', '虎': '虎', '狼': '狼', '鷹': '鹰', '貓': '猫', '鳥': '鸟',
  '魚': '鱼', '蟲': '虫', '獸': '兽', '惡': '恶', '聖': '圣', '神': '神',
  '鬼': '鬼', '王': '王', '皇': '皇', '帝': '帝', '霸': '霸', '主': '主',
  '頭': '头', '領': '领', '首': '首', '尾': '尾', '腳': '脚', '手': '手',
  '眼': '眼', '心': '心', '血': '血', '肉': '肉', '骨': '骨', '羽': '羽',
  '翼': '翼', '爪': '爪', '牙': '牙', '齒': '齿', '角': '角', '鱗': '鳞',
  '鄰': '邻', '邊': '边', '側': '侧', '周': '周', '圍': '围', '處': '处',
  '條': '条', '件': '件', '則': '则', '每': '每', '次': '次', '額': '额',
  '並': '并', '且': '且', '僅': '仅', '限': '限', '於': '于', '對': '对',
  '應': '应', '該': '该', '須': '须', '必': '必', '需': '需', '要': '要',
  '擁': '拥', '持': '持', '續': '续', '達': '达', '到': '到', '超': '超',
  '低': '低', '高': '高', '於': '于', '總': '总', '計': '计', '算': '算',
  '據': '据', '依': '依', '照': '照', '按': '按', '照': '照', '比': '比',
  '例': '例', '倍': '倍', '半': '半', '全': '全', '部': '部', '所': '所',
  '經': '经', '驗': '验', '升': '升', '等': '等', '層': '层', '疊': '叠',
  '盧': '卢', '登': '登', '風': '风', '暴': '暴', '湧': '涌', '動': '动',
  '殞': '陨', '祭': '祭', '蘇': '苏', '瑞': '瑞', '亞': '亚', '戰': '战',
  '歌': '歌', '衛': '卫', '號': '号', '角': '角', '凱': '凯', '爾': '尔',
  '薩': '萨', '達': '达', '萊': '莱', '歐': '欧', '娜': '娜', '諾': '诺',
  '克': '克', '絲': '丝', '維': '维', '傑': '杰', '澤': '泽', '麗': '丽',
  '瑪': '玛', '蓮': '莲', '華': '华', '瓊': '琼', '鏡': '镜', '夢': '梦',
  '魘': '魇', '禍': '祸', '災': '灾', '厄': '厄', '運': '运', '鐘': '钟',
  '錶': '表', '沙': '沙', '漏': '漏', '面': '面', '具': '具', '帽': '帽',
  '冠': '冠', '披': '披', '風': '风', '袍': '袍', '鎧': '铠', '腰': '腰',
  '帶': '带', '護': '护', '腕': '腕', '脛': '胫', '飾': '饰', '品': '品',
  '藥': '药', '劑': '剂', '水': '水', '瓶': '瓶', '球': '球', '珠': '珠',
  '核': '核', '晶': '晶', '石': '石', '符': '符', '文': '文', '印': '印',
  '記': '记', '紋': '纹', '章': '章', '旗': '旗', '幟': '帜', '號': '号',
  '令': '令', '契': '契', '約': '约', '誓': '誓', '言': '言', '咒': '咒',
  '語': '语', '詠': '咏', '嘆': '叹', '調': '调', '曲': '曲', '樂': '乐',
  '響': '响', '聲': '声', '音': '音', '波': '波', '浪': '浪', '潮': '潮',
  '汐': '汐', '泉': '泉', '池': '池', '河': '河', '海': '海', '洋': '洋',
  '澤': '泽', '沼': '沼', '森': '森', '林': '林', '樹': '树', '木': '木',
  '草': '草', '花': '花', '葉': '叶', '果': '果', '實': '实', '種': '种',
  '芽': '芽', '藤': '藤', '蔓': '蔓', '荊': '荆', '棘': '棘', '刺': '刺',
  '參': '参', '賦': '赋', '務': '务', '虛': '虚', '偽': '伪', '閃': '闪',
  '現': '现', '喚': '唤', '擊': '击', '毀': '毁', '壞': '坏', '儀': '仪',
  '雜': '杂', '亂': '乱', '變': '变', '質': '质', '階': '阶', '屬': '属',
  '疊': '叠', '護': '护', '雙': '双', '斬': '斩', '衝': '冲', '鋒': '锋',
  '衛': '卫', '奔': '奔', '疾': '疾', '緩': '缓', '減': '减', '額': '额',
};

function toSimplified(str) {
  if (!str) return '';
  let out = '';
  for (const ch of str) {
    out += T2S_MAP[ch] || ch;
  }
  return out;
}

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

  // Replace Riot inline icon tokens like %i:scaleAP%
  text = text.replace(/%i:([A-Za-z0-9_]+)%/g, (_, token) => {
    return RIOT_ICON_TOKEN_MAP[token.toLowerCase()] || '';
  });

  // Replace {{ Item_Keyword_* }} template tokens
  text = text.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_, inner) => {
    const low = inner.toLowerCase();
    if (low.includes('onhit')) return '攻击特效';
    if (low.includes('omnivamp')) return '全能吸血';
    if (low.includes('grievous')) return '重伤';
    if (low.includes('shield')) return '护盾';
    if (low.includes('heal')) return '治疗';
    return '';
  });

  // Track if any placeholder could not be resolved
  let missingValues = 0;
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
    missingValues++;
    return '';
  });

  // If placeholders went missing leaving broken numbers like "获得%" or "持续秒", signal fallback
  if (missingValues > 0 || /(?:获得|造成|提升|降低|持续|失效|每|为)\s*[%秒层点]/.test(text)) {
    return '';
  }

  text = text
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

function resolveCDragonIcon(assetPath, fallbackArammetaIcon) {
  if (assetPath && typeof assetPath === 'string') {
    const rel = assetPath.replace(/^\/lol-game-data\/assets\//i, '').toLowerCase();
    return `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/${rel}`;
  }
  if (fallbackArammetaIcon) {
    return `${ARAMMETA_BASE}/${fallbackArammetaIcon.replace(/^\//, '')}`;
  }
  return '';
}

const ROLE_LABELS_ZH = {
  Fighter: '战士',
  Tank: '坦克',
  Mage: '法师',
  Assassin: '刺客',
  Marksman: '射手',
  Support: '辅助',
};

const CAT_LABELS_ZH = {
  ad: '物理 AD',
  ap: '法强 AP',
  crit: '暴击',
  amp: '增伤',
  tank: '坦度防守',
  support: '辅助护盾',
  cd: '技能急速',
  gold: '经济发育',
  mechanic: '特殊机制',
  new: '赛季新增',
};

const RARITY_META = {
  kPrismatic: { key: 'kPrismatic', label: '棱彩', order: 0 },
  kGold: { key: 'kGold', label: '黄金', order: 1 },
  kSilver: { key: 'kSilver', label: '白银', order: 2 },
};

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
  // Rank by Bayesian-adjusted win rate (wr) + slight sample weight
  const sorted = [...champions].sort((a, b) => b.winRate - a.winRate);
  const total = sorted.length || 1;
  const rankMap = new Map();
  sorted.forEach((c, idx) => {
    const pct = idx / total;
    let tier = 'T3';
    if (pct < 0.06) tier = 'OP';
    else if (pct < 0.22) tier = 'T1';
    else if (pct < 0.48) tier = 'T2';
    else if (pct < 0.74) tier = 'T3';
    else if (pct < 0.90) tier = 'T4';
    else tier = 'T5';
    rankMap.set(c.id, { rank: idx + 1, tier });
  });
  return champions.map((c) => {
    const r = rankMap.get(c.id) || { rank: 999, tier: 'T3' };
    return { ...c, rank: r.rank, tier: r.tier };
  });
}

class DataService {
  constructor() {
    this.overviewCache = null;
    this.overviewFetchedAt = 0;
    this.overviewPromise = null;
    this.detailCache = new Map(); // champId -> { data, fetchedAt, hasSkills }
    this.detailInflight = new Map(); // cacheKey -> Promise
    this.ddItemsCache = null;
    this.ddSpellsCache = null;
  }

  async getOverview(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.overviewCache && now - this.overviewFetchedAt < OVERVIEW_TTL_MS) {
      return this.overviewCache;
    }

    const cacheFile = path.join(CACHE_DIR, 'overview.json');
    if (!forceRefresh) {
      const disk = await readCacheFile(cacheFile, OVERVIEW_TTL_MS);
      if (disk && disk.fresh) {
        this.overviewCache = disk.data;
        this.overviewFetchedAt = disk.mtime;
        return disk.data;
      }
    }

    if (this.overviewPromise) return this.overviewPromise;

    this.overviewPromise = this._fetchAndBuildOverview(cacheFile)
      .catch(async (err) => {
        console.error('[DataService] Live overview fetch failed:', err.message);
        const stale = await readCacheFile(cacheFile, Number.MAX_SAFE_INTEGER);
        if (stale) {
          console.warn('[DataService] Falling back to stale disk cache.');
          this.overviewCache = stale.data;
          this.overviewFetchedAt = stale.mtime;
          return { ...stale.data, fromStaleCache: true };
        }
        throw err;
      })
      .finally(() => {
        this.overviewPromise = null;
      });

    return this.overviewPromise;
  }

  async _fetchAndBuildOverview(cacheFile) {
    console.log('[DataService] Fetching live ARAM: Mayhem stats + official Riot zh_CN data...');
    const tierData = await fetchJson(`${ARAMMETA_BASE}/api/tier-list.json`, 20000);
    const ddv = tierData.ddv || '16.23.1';

    const [cherryZh, arenaZh, ddChamps, ddItems, ddSpells] = await Promise.all([
      fetchJson(`${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/zh_cn/v1/cherry-augments.json`, 15000).catch(() => []),
      fetchJson(`${CDRAGON_BASE}/cdragon/arena/zh_cn.json`, 15000).catch(() => ({ augments: [] })),
      fetchJson(`https://ddragon.leagueoflegends.com/cdn/${ddv}/data/zh_CN/champion.json`, 15000).catch(() => ({ data: {} })),
      fetchJson(`https://ddragon.leagueoflegends.com/cdn/${ddv}/data/zh_CN/item.json`, 15000).catch(() => ({ data: {} })),
      fetchJson(`https://ddragon.leagueoflegends.com/cdn/${ddv}/data/zh_CN/summoner.json`, 15000).catch(() => ({ data: {} })),
    ]);

    // Index CommunityDragon zh_CN augments by id & apiName
    const cherryById = new Map();
    for (const item of cherryZh || []) {
      cherryById.set(String(item.id), item);
    }

    const arenaByApiName = new Map();
    for (const item of arenaZh?.augments || []) {
      if (item.apiName) {
        arenaByApiName.set(item.apiName.toLowerCase(), item);
      }
      if (item.id !== undefined) {
        arenaByApiName.set(String(item.id), item);
      }
    }

    // Index DataDragon zh_CN champions by numeric key
    const ddChampByKey = new Map();
    for (const c of Object.values(ddChamps?.data || {})) {
      ddChampByKey.set(String(c.key), c);
    }

    // Index DataDragon zh_CN items & spells for later detail enrichment
    const itemsMap = {};
    for (const [itemId, item] of Object.entries(ddItems?.data || {})) {
      itemsMap[itemId] = {
        id: itemId,
        name: item.name,
        plaintext: item.plaintext || '',
        gold: item.gold?.total || 0,
        icon: `https://ddragon.leagueoflegends.com/cdn/${ddv}/img/item/${itemId}.png`,
      };
    }
    // Also merge arammeta itemLut for ARAM/Arena-exclusive & prismatic items
    for (const [itemId, lut] of Object.entries(tierData.itemLut || {})) {
      if (!itemsMap[itemId]) {
        const baseId = Number(itemId) > 100000 ? String(Number(itemId) % 100000) : itemId;
        const ddFallback = itemsMap[baseId];
        itemsMap[itemId] = {
          id: itemId,
          name: ddFallback?.name || toSimplified(lut.z) || lut.e || `装备 #${itemId}`,
          nameEn: lut.e || '',
          plaintext: toSimplified(lut.dz || '').split('\n')[0] || '',
          gold: lut.p || ddFallback?.gold || 0,
          icon: ddFallback?.icon || `https://ddragon.leagueoflegends.com/cdn/${ddv}/img/item/${baseId}.png`,
          role: lut.r || '',
        };
      } else if (!itemsMap[itemId].nameEn && lut.e) {
        itemsMap[itemId].nameEn = lut.e;
      }
    }

    const spellsMap = {};
    for (const sp of Object.values(ddSpells?.data || {})) {
      spellsMap[String(sp.key)] = {
        id: String(sp.key),
        key: sp.id,
        name: sp.name,
        description: sp.description,
        icon: `https://ddragon.leagueoflegends.com/cdn/${ddv}/img/spell/${sp.image?.full || `${sp.id}.png`}`,
      };
    }

    // Build unified augments dictionary
    const augmentsById = {};
    for (const [augId, raw] of Object.entries(tierData.augs || {})) {
      const c = cherryById.get(String(augId));
      const cleanApiName = c?.augmentNameId?.replace(/^ARAM_/i, '').toLowerCase();
      const arenaMatch =
        arenaByApiName.get(String(augId)) ||
        (c?.augmentNameId ? arenaByApiName.get(c.augmentNameId.toLowerCase()) : null) ||
        (cleanApiName ? arenaByApiName.get(cleanApiName) : null);

      const nameZh = c?.nameTRA || toSimplified(raw.name_zh || raw.name) || raw.name_en;
      const arenaDesc = arenaMatch?.desc ? cleanRiotDescription(arenaMatch.desc, arenaMatch.dataValues) : '';
      const fallbackDesc = toSimplified(raw.desc_zh || raw.desc || '');
      // Prefer arammeta desc if arenaDesc still has missing numbers or is empty; otherwise prefer official zh_CN
      const description =
        arenaDesc && !arenaDesc.includes('  ') && arenaDesc.length >= 12
          ? arenaDesc
          : fallbackDesc || arenaDesc || raw.desc_en || '';

      const rarity = RARITY_META[raw.rarity] ? raw.rarity : c?.rarity || 'kGold';
      const icon = resolveCDragonIcon(c?.augmentLargeIconPath || c?.augmentSmallIconPath, raw.icon);
      const fallbackIcon = raw.icon ? `${ARAMMETA_BASE}/${raw.icon.replace(/^\//, '')}` : icon;

      // Global slots: [[games, wr, lift, show], ...]
      const slots = (raw.slots || []).map((s, idx) =>
        Array.isArray(s)
          ? { round: idx + 1, games: s[0] || 0, winRate: s[1] || 0, lift: s[2] || 0, show: Boolean(s[3]) }
          : null
      );

      augmentsById[String(augId)] = {
        id: Number(augId),
        name: nameZh,
        nameEn: raw.name_en || c?.augmentNameId || '',
        apiName: c?.augmentNameId || '',
        rarity,
        rarityLabel: RARITY_META[rarity]?.label || '黄金',
        icon,
        fallbackIcon,
        description,
        descriptionEn: raw.desc_en || '',
        categories: raw.cats || [],
        categoryLabels: (raw.cats || []).map((cat) => CAT_LABELS_ZH[cat] || cat),
        winRate: raw.wr || 0,
        rawWinRate: raw.rawWr || raw.wr || 0,
        lift: raw.lift || 0,
        pickRate: raw.pick || 0,
        games: raw.g || 0,
        slots,
        topChampions: [], // populated below
      };
    }

    // Build unified champions list
    const rawChampions = [];
    for (const [champId, raw] of Object.entries(tierData.champs || {})) {
      const dd = ddChampByKey.get(String(champId));
      const alias = dd?.id || raw.alias || raw.name_en;
      // In zh_CN DataDragon: dd.name is title like "九尾妖狐", dd.title is name like "阿狸"
      const shortName = dd?.title || toSimplified(raw.name_zh || raw.name) || raw.name_en;
      const title = dd?.name || '';
      const fullName = title ? `${title} ${shortName}` : shortName;
      const tags = dd?.tags || raw.tags || [];
      const icon = `https://ddragon.leagueoflegends.com/cdn/${ddv}/img/champion/${alias}.png`;

      const formatTopList = (list = []) =>
        list.map((entry) => {
          const aug = augmentsById[String(entry.id)];
          return {
            id: entry.id,
            name: aug?.name || `#${entry.id}`,
            icon: aug?.icon || '',
            fallbackIcon: aug?.fallbackIcon || '',
            rarity: aug?.rarity || 'kGold',
            winRate: entry.wr || 0,
            lift: entry.lift || 0,
            score: entry.score || 0,
            pickRate: entry.pick || 0,
            games: entry.g || 0,
          };
        });

      const topAugments = {
        kPrismatic: formatTopList(raw.top?.kPrismatic),
        kGold: formatTopList(raw.top?.kGold),
        kSilver: formatTopList(raw.top?.kSilver),
      };

      rawChampions.push({
        id: Number(champId),
        alias,
        name: shortName,
        title,
        fullName,
        nameEn: raw.name_en || alias,
        icon,
        tags,
        roleLabels: tags.map((t) => ROLE_LABELS_ZH[t] || t),
        winRate: raw.wr || 0,
        rawWinRate: raw.rawWr || raw.wr || 0,
        games: raw.g || 0,
        topAugments,
        pairs: (raw.pairs || []).slice(0, 8),
        destinyItem: raw.destinyItem || null,
      });
    }

    const champions = assignChampionTiers(rawChampions);
    const champById = new Map(champions.map((c) => [c.id, c]));

    // Populate topChampions for each augment based on champion top pools
    for (const champ of champions) {
      for (const rarity of ['kPrismatic', 'kGold', 'kSilver']) {
        for (const entry of champ.topAugments[rarity] || []) {
          const aug = augmentsById[String(entry.id)];
          if (aug) {
            aug.topChampions.push({
              id: champ.id,
              name: champ.name,
              icon: champ.icon,
              tier: champ.tier,
              winRate: entry.winRate,
              lift: entry.lift,
              pickRate: entry.pickRate,
              games: entry.games,
            });
          }
        }
      }
    }

    for (const aug of Object.values(augmentsById)) {
      aug.topChampions.sort((a, b) => b.winRate - a.winRate);
      aug.topChampions = aug.topChampions.slice(0, 12);
    }

    // Resolve teammate pair names
    for (const champ of champions) {
      champ.synergies = (champ.pairs || [])
        .map((p) => {
          const ally = champById.get(Number(p.id));
          if (!ally) return null;
          return {
            id: ally.id,
            name: ally.name,
            title: ally.title,
            icon: ally.icon,
            tier: ally.tier,
            winRate: p.wr || 0,
            expectedWinRate: p.expected || 0,
            lift: p.lift || 0,
            games: p.g || 0,
          };
        })
        .filter(Boolean);
      delete champ.pairs;
    }

    const overview = {
      patch: tierData.patch_prefix || ddv.split('.').slice(0, 2).join('.'),
      ddv,
      updatedAt: new Date().toISOString(),
      totalChampions: champions.length,
      totalAugments: Object.keys(augmentsById).length,
      categories: Object.entries(CAT_LABELS_ZH).map(([key, label]) => ({ key, label })),
      champions: champions.sort((a, b) => a.rank - b.rank),
      augments: Object.values(augmentsById).sort((a, b) => b.winRate - a.winRate),
      itemsMap,
      spellsMap,
    };

    this.overviewCache = overview;
    this.overviewFetchedAt = Date.now();
    await writeCacheFile(cacheFile, overview);
    console.log(`[DataService] Built overview: Patch ${overview.patch}, ${overview.totalChampions} champs, ${overview.totalAugments} augments.`);
    return overview;
  }

  prefetchChampion(champId) {
    if (!champId) return;
    // Warm up champion augment stats in background (no OP.GG skills blocking!)
    this.getChampionDetail(champId, false, { includeSkills: false }).catch(() => {});
  }

  async getChampionDetail(champId, forceRefresh = false, { includeSkills = true } = {}) {
    const idStr = String(champId);
    const now = Date.now();
    const mem = this.detailCache.get(idStr);
    if (
      !forceRefresh &&
      mem &&
      now - mem.fetchedAt < DETAIL_TTL_MS &&
      (!includeSkills || mem.hasSkills)
    ) {
      return mem.data;
    }

    const cacheFile = path.join(CHAMP_CACHE_DIR, `${idStr}.json`);
    if (!forceRefresh) {
      const disk = await readCacheFile(cacheFile, DETAIL_TTL_MS);
      if (disk && disk.fresh) {
        const diskHasSkills = Array.isArray(disk.data?.skillMasteries) && disk.data.skillMasteries.length > 0;
        if (!includeSkills || diskHasSkills) {
          this.detailCache.set(idStr, {
            data: disk.data,
            fetchedAt: disk.mtime,
            hasSkills: diskHasSkills,
          });
          return disk.data;
        }
      }
    }

    const inflightKey = `${idStr}:${includeSkills ? 'full' : 'fast'}`;
    if (!forceRefresh && this.detailInflight.has(inflightKey)) {
      return this.detailInflight.get(inflightKey);
    }

    const task = this._fetchChampionDetailInternal(idStr, cacheFile, { includeSkills })
      .finally(() => {
        this.detailInflight.delete(inflightKey);
      });
    this.detailInflight.set(inflightKey, task);
    return task;
  }

  async _fetchChampionDetailInternal(idStr, cacheFile, { includeSkills = true } = {}) {
    const overview = await this.getOverview();
    const champ = overview.champions.find((c) => String(c.id) === idStr);
    if (!champ) {
      throw new Error(`Champion ${idStr} not found`);
    }

    const augById = new Map(overview.augments.map((a) => [String(a.id), a]));

    // If fast augment-only mode (used by OCR overlay & /api/compare), NEVER wait on OP.GG!
    // Even in full detail mode, cap OP.GG timeout to 3000ms so slow CN routes don't hang.
    const [rawDetail, opggAram] = await Promise.all([
      fetchJson(`${ARAMMETA_BASE}/api/champions/${idStr}.json`, 12000),
      includeSkills
        ? fetchJson(`https://lol-api-champion.op.gg/api/global/champions/aram/${idStr}/none`, 3000).catch(() => null)
        : Promise.resolve(null),
    ]);

    // Merge all champion-specific augment stats (top + bot + poolAugments)
    const champAugMap = new Map();

    const upsertAugStat = (entry, rarityHint, bucket) => {
      if (!entry || entry.id === undefined) return;
      const key = String(entry.id);
      const baseAug = augById.get(key);
      const existing = champAugMap.get(key) || {};
      const rarity = baseAug?.rarity || rarityHint || existing.rarity || 'kGold';
      const slots = Array.isArray(entry.slots)
        ? entry.slots.map((s, idx) =>
            s
              ? {
                  round: idx + 1,
                  games: s.g || 0,
                  winRate: s.wr || 0,
                  rawWinRate: s.rawWr || s.wr || 0,
                  lift: s.lift || 0,
                  show: Boolean(s.show),
                }
              : null
          )
        : existing.slots || baseAug?.slots || [];

      const wr = entry.wr ?? existing.winRate ?? 0;
      const lift = entry.lift ?? existing.lift ?? (wr && champ.winRate ? wr - champ.winRate : 0);

      champAugMap.set(key, {
        id: Number(entry.id),
        name: baseAug?.name || `#${entry.id}`,
        nameEn: baseAug?.nameEn || '',
        icon: baseAug?.icon || '',
        fallbackIcon: baseAug?.fallbackIcon || '',
        rarity,
        rarityLabel: RARITY_META[rarity]?.label || '黄金',
        description: baseAug?.description || '',
        categories: baseAug?.categories || [],
        categoryLabels: baseAug?.categoryLabels || [],
        winRate: wr,
        lift,
        score: entry.score ?? existing.score ?? lift,
        lcb: entry.lcb ?? existing.lcb ?? null,
        pickRate: entry.pick ?? existing.pickRate ?? 0,
        games: entry.g ?? existing.games ?? 0,
        slots,
        globalWinRate: baseAug?.winRate || 0,
        isTrap: bucket === 'bot' || existing.isTrap || false,
        isTop: bucket === 'top' || existing.isTop || false,
      });
    };

    for (const p of rawDetail.poolAugments || []) {
      upsertAugStat(p, null, 'pool');
    }
    for (const rarity of ['kPrismatic', 'kGold', 'kSilver']) {
      for (const entry of rawDetail.top?.[rarity] || []) {
        upsertAugStat(entry, rarity, 'top');
      }
      for (const entry of rawDetail.bot?.[rarity] || []) {
        upsertAugStat(entry, rarity, 'bot');
      }
    }

    const allAugments = Array.from(champAugMap.values()).sort((a, b) => b.score - a.score);

    const byRarity = {
      kPrismatic: allAugments.filter((a) => a.rarity === 'kPrismatic' && !a.isTrap),
      kGold: allAugments.filter((a) => a.rarity === 'kGold' && !a.isTrap),
      kSilver: allAugments.filter((a) => a.rarity === 'kSilver' && !a.isTrap),
    };

    const trapAugments = allAugments
      .filter((a) => a.isTrap || a.lift <= -0.04)
      .sort((a, b) => a.lift - b.lift)
      .slice(0, 12);

    // Helper to resolve item IDs to Simplified Chinese metadata
    const resolveItem = (itemId) => {
      const key = String(itemId);
      const found = overview.itemsMap[key];
      if (found) return found;
      const baseId = Number(itemId) > 100000 ? String(Number(itemId) % 100000) : key;
      return (
        overview.itemsMap[baseId] || {
          id: key,
          name: `装备 #${key}`,
          plaintext: '',
          gold: 0,
          icon: `https://ddragon.leagueoflegends.com/cdn/${overview.ddv}/img/item/${baseId}.png`,
        }
      );
    };

    const resolveSlugItems = (slug) =>
      String(slug || '')
        .split('+')
        .filter(Boolean)
        .map((id) => resolveItem(id));

    // Item build clusters (archetypes)
    const buildClusters = (rawDetail.itemClusters?.groups || []).slice(0, 6).map((g) => ({
      name: toSimplified(g.name_zh || g.name_en || '核心流派'),
      nameEn: g.name_en || '',
      winRate: g.wr || 0,
      lift: g.lift || 0,
      pickRate: g.pick || 0,
      games: g.g || 0,
      coreItems: (g.core || []).map((ci) => resolveItem(ci.id)),
      options: (g.options || []).slice(0, 6).map((opt) => ({
        ...resolveItem(opt.id),
        winRate: opt.wr || 0,
        lift: opt.lift || 0,
        pickRate: opt.pick || 0,
        games: opt.g || 0,
        lane: opt.lane || 'popular',
      })),
    }));

    // 2-item core combos
    const coreCombos = (rawDetail.items?.top || []).slice(0, 8).map((c) => ({
      items: resolveSlugItems(c.slug),
      winRate: c.wr || 0,
      lift: c.lift || 0,
      pickRate: c.pick || 0,
      games: c.g || 0,
    }));

    // Single strong items (often highlights Prismatic/OP items!)
    const singleItems = (rawDetail.singleItems?.top || []).slice(0, 12).map((s) => ({
      ...resolveItem(s.slug),
      isPrismaticItem: Number(s.slug) > 100000,
      winRate: s.wr || 0,
      lift: s.lift || 0,
      pickRate: s.pick || 0,
      games: s.g || 0,
    }));

    // Boots
    const boots = (rawDetail.boots?.top || []).slice(0, 5).map((b) => ({
      ...resolveItem(b.slug),
      winRate: b.wr || 0,
      lift: b.lift || 0,
      pickRate: b.pick || 0,
      games: b.g || 0,
    }));

    // Summoner spells
    const summonerSpells = (rawDetail.spells?.top || []).slice(0, 4).map((sp) => {
      const ids = String(sp.slug || '').split('+').filter(Boolean);
      return {
        spells: ids.map(
          (sid) =>
            overview.spellsMap[sid] || {
              id: sid,
              name: `技能 #${sid}`,
              icon: '',
            }
        ),
        winRate: sp.wr || 0,
        lift: sp.lift || 0,
        pickRate: sp.pick || 0,
        games: sp.g || 0,
      };
    });

    // Augment playstyles / synergies tags
    const augmentStyles = (rawDetail.augTypes?.top || []).slice(0, 6).map((t) => ({
      name: toSimplified(t.name_zh || t.name_en || ''),
      nameEn: t.name_en || '',
      winRate: t.wr || 0,
      lift: t.lift || 0,
      pickRate: t.pick || 0,
      games: t.g || 0,
    }));

    // Skill max order from OP.GG ARAM (graceful optional)
    const skillMasteries = (opggAram?.data?.skill_masteries || []).slice(0, 2).map((sm) => ({
      priority: sm.ids || [],
      winRate: sm.play ? sm.win / sm.play : 0,
      pickRate: sm.pick_rate || 0,
      games: sm.play || 0,
      order: sm.builds?.[0]?.order || [],
    }));

    const existingMem = this.detailCache.get(idStr);
    const hasSkills = includeSkills && skillMasteries.length > 0;
    const finalSkills = hasSkills
      ? skillMasteries
      : existingMem?.data?.skillMasteries || skillMasteries;

    const detail = {
      champion: champ,
      patch: overview.patch,
      updatedAt: new Date().toISOString(),
      augmentCount: allAugments.length,
      allAugments,
      byRarity,
      trapAugments,
      augmentStyles,
      buildClusters,
      coreCombos,
      singleItems,
      boots,
      summonerSpells,
      skillMasteries: finalSkills,
      synergies: champ.synergies || [],
    };

    this.detailCache.set(idStr, {
      data: detail,
      fetchedAt: Date.now(),
      hasSkills: finalSkills.length > 0,
    });
    await writeCacheFile(cacheFile, detail);
    return detail;
  }

  async compareAugments({ championId, augmentIds, round }) {
    const overview = await this.getOverview();
    // Fast path: skip OP.GG skills request so in-game OCR overlay never blocks on OP.GG!
    const detail = championId
      ? await this.getChampionDetail(championId, false, { includeSkills: false }).catch(() => null)
      : null;
    const champAugById = new Map((detail?.allAugments || []).map((a) => [String(a.id), a]));
    const globalAugById = new Map(overview.augments.map((a) => [String(a.id), a]));

    const roundNum = Number(round) >= 1 && Number(round) <= 4 ? Number(round) : null;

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
          isFallbackGlobal: true,
        };

        const roundSlot = roundNum
          ? base.slots?.find((s) => s && s.round === roundNum && s.games >= 30)
          : null;
        const effectiveWinRate = roundSlot ? roundSlot.winRate : base.winRate;
        const effectiveLift = roundSlot ? roundSlot.lift : base.lift;

        const confidenceBonus = Math.min(0.008, Math.log10(Math.max(10, base.games)) * 0.0018);
        const decisionScore =
          (effectiveWinRate || 0.5) +
          (effectiveLift || 0) * 0.5 +
          (base.isFallbackGlobal ? -0.02 : confidenceBonus);

        return {
          ...base,
          isFallbackGlobal: Boolean(!cAug),
          roundUsed: roundSlot ? roundNum : null,
          effectiveWinRate,
          effectiveLift,
          roundSlot,
          decisionScore,
        };
      })
      .filter(Boolean);

    const ranked = [...results].sort((a, b) => b.decisionScore - a.decisionScore);
    const bestId = ranked[0]?.id ?? null;

    return {
      champion: detail?.champion || null,
      round: roundNum,
      bestAugmentId: bestId,
      items: results.map((item) => {
        const rankIdx = ranked.findIndex((r) => r.id === item.id);
        const diffFromBest = ranked[0] ? item.effectiveWinRate - ranked[0].effectiveWinRate : 0;
        let verdict = '可选';
        if (rankIdx === 0) verdict = '最佳推荐';
        else if (item.effectiveLift <= -0.03) verdict = '慎选/陷阱';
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
