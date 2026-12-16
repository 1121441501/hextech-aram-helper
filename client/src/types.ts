export type RarityKey = 'kPrismatic' | 'kGold' | 'kSilver';
export type DataBand = 'all' | 'high' | 'mid' | 'casual';

export interface BandOption {
  key: DataBand;
  label: string;
  shortLabel: string;
}

export interface AugmentSlotStat {
  round: number;
  games: number;
  winRate: number;
  rawWinRate?: number;
  lift: number;
  show: boolean;
}

export interface TopAugmentSummary {
  id: number;
  name: string;
  icon: string;
  fallbackIcon: string;
  rarity: RarityKey;
  winRate: number;
  lift: number;
  score: number;
  pickRate: number;
  games: number;
}

export interface ChampionSynergy {
  id: number;
  name: string;
  title: string;
  icon: string;
  tier: string;
  winRate: number;
  expectedWinRate: number;
  lift: number;
  games: number;
}

export interface ChampionSummary {
  id: number;
  alias: string;
  name: string;
  title: string;
  fullName: string;
  nameEn: string;
  icon: string;
  tags: string[];
  roleLabels: string[];
  winRate: number;
  rawWinRate: number;
  games: number;
  rank: number;
  tier: 'OP' | 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | string;
  topAugments: {
    kPrismatic: TopAugmentSummary[];
    kGold: TopAugmentSummary[];
    kSilver: TopAugmentSummary[];
  };
  synergies: ChampionSynergy[];
}

export interface AugmentTopChampion {
  id: number;
  name: string;
  icon: string;
  tier: string;
  winRate: number;
  lift: number;
  pickRate: number;
  games: number;
}

export interface AugmentInfo {
  id: number;
  name: string;
  nameEn: string;
  apiName: string;
  rarity: RarityKey;
  rarityLabel: string;
  icon: string;
  fallbackIcon: string;
  description: string;
  descriptionEn: string;
  categories: string[];
  categoryLabels: string[];
  winRate: number;
  rawWinRate: number;
  lift: number;
  pickRate: number;
  games: number;
  slots: (AugmentSlotStat | null)[];
  topChampions: AugmentTopChampion[];
}

export interface OverviewResponse {
  source?: string;
  sourceLabel?: string;
  license?: string;
  band?: DataBand;
  bandLabel?: string;
  availableBands?: BandOption[];
  totalMatches?: number;
  snapshotAt?: string;
  patch: string;
  ddv: string;
  updatedAt: string;
  totalChampions: number;
  totalAugments: number;
  categories: { key: string; label: string }[];
  champions: ChampionSummary[];
  augments: AugmentInfo[];
}

export interface ChampionAugmentStat {
  id: number;
  name: string;
  nameEn: string;
  icon: string;
  fallbackIcon: string;
  rarity: RarityKey;
  rarityLabel: string;
  description: string;
  categories: string[];
  categoryLabels: string[];
  winRate: number;
  lift: number;
  score: number;
  lcb: number | null;
  pickRate: number;
  games: number;
  slots: (AugmentSlotStat | null)[];
  globalWinRate: number;
  isTrap: boolean;
  isTop: boolean;
}

export interface ItemInfo {
  id: string;
  name: string;
  nameEn?: string;
  plaintext?: string;
  gold?: number;
  icon: string;
  isPrismaticItem?: boolean;
  winRate?: number;
  lift?: number;
  pickRate?: number;
  games?: number;
  lane?: string;
}

export interface BuildCluster {
  name: string;
  nameEn: string;
  winRate: number;
  lift: number;
  pickRate: number;
  games: number;
  coreItems: ItemInfo[];
  options: ItemInfo[];
}

export interface CoreCombo {
  items: ItemInfo[];
  winRate: number;
  lift: number;
  pickRate: number;
  games: number;
}

export interface SummonerSpellPair {
  spells: { id: string; name: string; icon: string }[];
  winRate: number;
  lift: number;
  pickRate: number;
  games: number;
}

export interface SkillMastery {
  priority: string[];
  winRate: number;
  pickRate: number;
  games: number;
  order: string[];
}

export interface ChampionDetailResponse {
  champion: ChampionSummary;
  patch: string;
  updatedAt: string;
  augmentCount: number;
  allAugments: ChampionAugmentStat[];
  byRarity: {
    kPrismatic: ChampionAugmentStat[];
    kGold: ChampionAugmentStat[];
    kSilver: ChampionAugmentStat[];
  };
  trapAugments: ChampionAugmentStat[];
  augmentStyles: {
    name: string;
    nameEn: string;
    winRate: number;
    lift: number;
    pickRate: number;
    games: number;
  }[];
  buildClusters: BuildCluster[];
  coreCombos: CoreCombo[];
  singleItems: ItemInfo[];
  boots: ItemInfo[];
  summonerSpells: SummonerSpellPair[];
  skillMasteries: SkillMastery[];
  synergies: ChampionSynergy[];
}

export interface CompareItemResult extends ChampionAugmentStat {
  isFallbackGlobal: boolean;
  roundUsed: number | null;
  effectiveWinRate: number;
  effectiveLift: number;
  roundSlot: AugmentSlotStat | null;
  decisionScore: number;
  compareRank: number;
  isBest: boolean;
  diffFromBest: number;
  verdict: string;
}

export interface CompareResponse {
  champion: ChampionSummary | null;
  round: number | null;
  bestAugmentId: number | null;
  items: CompareItemResult[];
}

export interface LcuStatus {
  connected: boolean;
  demoMode: boolean;
  enabled?: boolean;
  connectionSource?: string;
  detectedLockfile?: string;
  phase: string;
  phaseLabel: string;
  summonerName: string;
  myChampionId: number | null;
  myTeamChampionIds: number[];
  personalChampionIds: number[];
  benchChampionIds: number[];
  inGameChampionName: string;
  lastUpdated: string;
}

export interface LcuConfig {
  lolPath: string;
  enabled: boolean;
  detectedLockfile?: string;
  connectionSource?: string;
}

export interface OcrDetectedCard {
  id: number;
  name: string;
  rarity: RarityKey;
  rarityLabel: string;
  winRate: number;
  lift: number;
  pickRate: number;
  games: number;
  isBest: boolean;
  compareRank: number;
  diffFromBest: number;
  verdict: string;
  confidence: number;
  box?: { x: number; y: number; w: number; h: number };
}

export interface OcrStatus {
  autoRunning: boolean;
  overlayRunning: boolean;
  champSelectOverlayEnabled?: boolean;
  champSelectOverlayVisible?: boolean;
  shopOverlayEnabled: boolean;
  shopOverlayVisible: boolean;
  workerReady: boolean;
  ocrLang: string;
  lastScanAt: string | null;
  lastScanMs: number;
  lastError: string;
  activeChampionId: number | null;
  round: number | null;
  detectedCards: OcrDetectedCard[];
  isPreview: boolean;
  screenW: number;
  screenH: number;
}
