import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Crown,
  Dices,
  Loader2,
  RotateCcw,
  Scale,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { compareAugments, fetchChampionDetail } from '../api';
import type {
  AugmentInfo,
  ChampionAugmentStat,
  ChampionSummary,
  CompareItemResult,
  DataBand,
  RarityKey,
} from '../types';
import {
  formatGames,
  formatLift,
  formatPct,
  liftColorClass,
  rarityStyle,
  tierBadgeClass,
  winRateColorClass,
} from '../utils/format';
import { AugmentIcon } from './AugmentIcon';

interface AugmentComparatorProps {
  champions: ChampionSummary[];
  allAugments: AugmentInfo[];
  band: DataBand;
  initialChampionId: number | null;
  initialAugmentIds?: number[];
  onSelectChampionDetail: (id: number) => void;
}

type RarityFilter = 'ALL' | RarityKey;

export function AugmentComparator({
  champions,
  allAugments,
  band,
  initialChampionId,
  initialAugmentIds,
  onSelectChampionDetail,
}: AugmentComparatorProps) {
  const [championId, setChampionId] = useState<number>(
    initialChampionId || champions[0]?.id || 103
  );
  const [champSearch, setChampSearch] = useState('');
  const [champPickerOpen, setChampPickerOpen] = useState(false);

  const [round, setRound] = useState<number | null>(null);
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('ALL');

  const [slots, setSlots] = useState<(number | null)[]>([
    initialAugmentIds?.[0] ?? null,
    initialAugmentIds?.[1] ?? null,
    initialAugmentIds?.[2] ?? null,
  ]);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(0);
  const [augQuery, setAugQuery] = useState('');

  const [champPoolAugments, setChampPoolAugments] = useState<ChampionAugmentStat[]>([]);
  const [poolLoading, setPoolLoading] = useState(false);

  const [compareResults, setCompareResults] = useState<CompareItemResult[]>([]);
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    if (initialChampionId) setChampionId(initialChampionId);
  }, [initialChampionId]);

  useEffect(() => {
    if (initialAugmentIds && initialAugmentIds.length > 0) {
      setSlots([
        initialAugmentIds[0] ?? null,
        initialAugmentIds[1] ?? null,
        initialAugmentIds[2] ?? null,
      ]);
    }
  }, [initialAugmentIds]);

  useEffect(() => {
    let cancelled = false;
    setPoolLoading(true);
    fetchChampionDetail(championId, false, band)
      .then((res) => {
        if (!cancelled) setChampPoolAugments(res.allAugments || []);
      })
      .catch(() => {
        if (!cancelled) setChampPoolAugments([]);
      })
      .finally(() => {
        if (!cancelled) setPoolLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [championId, band]);

  const selectedChamp = useMemo(
    () => champions.find((c) => c.id === championId) || champions[0],
    [champions, championId]
  );

  const activeAugmentIds = useMemo(
    () => slots.filter((id): id is number => id !== null),
    [slots]
  );

  useEffect(() => {
    if (activeAugmentIds.length === 0) {
      setCompareResults([]);
      return;
    }
    let cancelled = false;
    setComparing(true);
    compareAugments({
      championId,
      augmentIds: activeAugmentIds,
      round,
      band,
    })
      .then((res) => {
        if (!cancelled) setCompareResults(res.items || []);
      })
      .catch(() => {
        if (!cancelled) setCompareResults([]);
      })
      .finally(() => {
        if (!cancelled) setComparing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [championId, activeAugmentIds, round, band]);

  const resultById = useMemo(
    () => new Map(compareResults.map((r) => [r.id, r])),
    [compareResults]
  );

  const pickerCandidates = useMemo(() => {
    const champStatMap = new Map(champPoolAugments.map((a) => [a.id, a]));
    const q = augQuery.trim().toLowerCase();

    return allAugments
      .map((g) => {
        const c = champStatMap.get(g.id);
        return {
          ...g,
          champWinRate: c?.winRate ?? null,
          champLift: c?.lift ?? null,
          champGames: c?.games ?? 0,
        };
      })
      .filter((a) => {
        if (rarityFilter !== 'ALL' && a.rarity !== rarityFilter) return false;
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.nameEn.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.categoryLabels.some((cat) => cat.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const aScore = a.champWinRate ?? a.winRate - 0.1;
        const bScore = b.champWinRate ?? b.winRate - 0.1;
        return bScore - aScore;
      });
  }, [allAugments, champPoolAugments, rarityFilter, augQuery]);

  const filteredChampions = useMemo(() => {
    const q = champSearch.trim().toLowerCase();
    if (!q) return champions.slice(0, 24);
    return champions
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.nameEn.toLowerCase().includes(q) ||
          c.alias.toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [champions, champSearch]);

  const assignSlot = (augId: number) => {
    setSlots((prev) => {
      const next = [...prev];
      const existingIdx = next.indexOf(augId);
      if (existingIdx !== -1) next[existingIdx] = null;
      next[activeSlotIdx] = augId;
      return next;
    });
    setActiveSlotIdx((cur) => {
      const nextSlots = [...slots];
      nextSlots[cur] = augId;
      const emptyIdx = nextSlots.findIndex((v) => v === null);
      return emptyIdx !== -1 ? emptyIdx : (cur + 1) % 3;
    });
  };

  const clearSlot = (idx: number) => {
    setSlots((prev) => {
      const next = [...prev];
      next[idx] = null;
      return next;
    });
    setActiveSlotIdx(idx);
  };

  const randomizeThree = () => {
    const targetRarity: RarityKey =
      rarityFilter === 'ALL'
        ? (['kPrismatic', 'kGold', 'kSilver'][Math.floor(Math.random() * 3)] as RarityKey)
        : rarityFilter;

    const pool = champPoolAugments.filter((a) => a.rarity === targetRarity);
    const source = pool.length >= 3 ? pool : allAugments.filter((a) => a.rarity === targetRarity);
    const copy = [...source];
    const picked: number[] = [];
    while (picked.length < 3 && copy.length > 0) {
      const idx = Math.floor(Math.random() * copy.length);
      picked.push(copy.splice(idx, 1)[0].id);
    }
    setSlots([picked[0] ?? null, picked[1] ?? null, picked[2] ?? null]);
  };

  return (
    <div className="space-y-5">
      {/* Control Header */}
      <div className="hextech-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#F0E6D2] flex items-center gap-2">
              <Scale className="w-5 h-5 text-[#0AC8B9]" />
              海克斯三选一速查决策器
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              选定英雄并填入局内刷出的 3 个海克斯强化，实时对比专属胜率、增幅（Lift）与对应轮次表现，5 秒做最优决策。
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={randomizeThree}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0AC8B9]/15 text-[#0AC8B9] border border-[#0AC8B9]/40 hover:bg-[#0AC8B9]/25 transition cursor-pointer"
            >
              <Dices className="w-3.5 h-3.5" />
              随机三选一试玩
            </button>
            <button
              type="button"
              onClick={() => {
                setSlots([null, null, null]);
                setActiveSlotIdx(0);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/80 text-slate-300 border border-slate-700 hover:bg-slate-700 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              清空槽位
            </button>
          </div>
        </div>

        {/* Champion Selector + Round Selector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-center pt-2 border-t border-slate-800/80">
          <div className="lg:col-span-5 relative">
            <div className="text-[11px] text-slate-400 mb-1">当前对局英雄</div>
            {selectedChamp && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setChampPickerOpen((o) => !o)}
                  className="flex-1 flex items-center justify-between gap-2 bg-[#080D18] border border-[#C8AA6E]/40 hover:border-[#C8AA6E] rounded-xl px-3 py-2 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img src={selectedChamp.icon} alt={selectedChamp.name} className="w-8 h-8 rounded-lg" />
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-[#F0E6D2] truncate">
                          {selectedChamp.name}
                        </span>
                        <span className={`text-[10px] px-1 rounded ${tierBadgeClass(selectedChamp.tier)}`}>
                          {selectedChamp.tier}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        基础胜率{' '}
                        <span className={winRateColorClass(selectedChamp.winRate)}>
                          {formatPct(selectedChamp.winRate)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <span className="text-xs text-[#C8AA6E]">切换英雄 ▾</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectChampionDetail(selectedChamp.id)}
                  className="px-3 py-2.5 rounded-xl bg-[#080D18] border border-slate-700 hover:border-[#0AC8B9] text-xs text-slate-300 hover:text-[#0AC8B9] transition cursor-pointer shrink-0"
                >
                  查看详情
                </button>
              </div>
            )}

            {champPickerOpen && (
              <div className="absolute z-30 left-0 right-0 mt-1.5 bg-[#0B1221] border border-[#C8AA6E]/45 rounded-xl shadow-2xl p-2.5 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    value={champSearch}
                    onChange={(e) => setChampSearch(e.target.value)}
                    placeholder="输入英雄名称搜索..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-[#F0E6D2] focus:outline-none focus:border-[#0AC8B9]"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto grid grid-cols-2 gap-1.5">
                  {filteredChampions.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setChampionId(c.id);
                        setChampPickerOpen(false);
                        setChampSearch('');
                      }}
                      className={`flex items-center gap-2 p-1.5 rounded-lg text-left transition cursor-pointer ${
                        c.id === championId
                          ? 'bg-[#0AC8B9]/20 border border-[#0AC8B9]/50'
                          : 'hover:bg-slate-800/80'
                      }`}
                    >
                      <img src={c.icon} alt={c.name} className="w-7 h-7 rounded-md" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#F0E6D2] truncate">{c.name}</div>
                        <div className={`text-[10px] ${winRateColorClass(c.winRate)}`}>
                          {formatPct(c.winRate, 1)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            <div className="text-[11px] text-slate-400 mb-1">
              海克斯选取轮次（不同轮次胜率略有差异，默认综合全轮次）
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { val: null, label: '综合全轮次' },
                { val: 1, label: '第 1 轮' },
                { val: 2, label: '第 2 轮' },
                { val: 3, label: '第 3 轮' },
                { val: 4, label: '第 4 轮' },
              ].map((opt) => (
                <button
                  key={String(opt.val)}
                  type="button"
                  onClick={() => setRound(opt.val)}
                  className={`px-3 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                    round === opt.val
                      ? 'bg-[#C8AA6E]/25 text-[#F0E6D2] border border-[#C8AA6E]/65'
                      : 'bg-[#080D18] text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {comparing && <Loader2 className="w-4 h-4 animate-spin text-[#0AC8B9] ml-2" />}
            </div>
          </div>
        </div>
      </div>

      {/* 3 Side-by-Side Comparison Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[0, 1, 2].map((slotIdx) => {
          const augId = slots[slotIdx];
          const res = augId ? resultById.get(augId) : undefined;
          const isFocused = activeSlotIdx === slotIdx;

          if (!augId || !res) {
            return (
              <button
                key={slotIdx}
                type="button"
                onClick={() => setActiveSlotIdx(slotIdx)}
                className={`rounded-2xl border-2 border-dashed p-6 min-h-[250px] flex flex-col items-center justify-center gap-2.5 transition cursor-pointer ${
                  isFocused
                    ? 'border-[#0AC8B9] bg-[#0AC8B9]/8 text-[#0AC8B9]'
                    : 'border-slate-700/80 bg-[#0A101E]/60 text-slate-400 hover:border-[#C8AA6E]/60 hover:text-slate-200'
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-lg font-bold">
                  {slotIdx + 1}
                </div>
                <div className="text-sm font-semibold">
                  {isFocused ? `正在选择槽位 ${slotIdx + 1}` : `点击填入海克斯 #${slotIdx + 1}`}
                </div>
                <p className="text-xs text-slate-500 text-center max-w-[200px]">
                  在下方列表搜索或点选游戏内刷出的海克斯强化
                </p>
              </button>
            );
          }

          const rs = rarityStyle(res.rarity);
          const barPct = Math.max(10, Math.min(100, (res.effectiveWinRate - 0.35) * 320));

          return (
            <div
              key={slotIdx}
              onClick={() => setActiveSlotIdx(slotIdx)}
              className={`rounded-2xl border p-4 relative transition cursor-pointer flex flex-col justify-between ${
                res.isBest
                  ? 'border-[#0AC8B9] ring-2 ring-[#0AC8B9]/35 bg-gradient-to-b from-[#0c2530]/95 to-[#0b1322]/95 shadow-[0_0_28px_rgba(10,200,185,0.2)]'
                  : isFocused
                  ? 'border-[#C8AA6E]/80 bg-[#10192b]/95'
                  : `${rs.card}`
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-1.5">
                    {res.isBest ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#0AC8B9] text-[#070B14]">
                        <Crown className="w-3.5 h-3.5" />
                        最佳推荐
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                          res.verdict.includes('陷阱')
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : 'bg-slate-800/90 text-slate-300 border-slate-700'
                        }`}
                      >
                        #{res.compareRank} {res.verdict}
                      </span>
                    )}
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${rs.badge}`}>
                      {rs.label}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      clearSlot(slotIdx);
                    }}
                    title="移除该槽位"
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800/80 transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <AugmentIcon
                    src={res.icon}
                    fallbackSrc={res.fallbackIcon}
                    alt={res.name}
                    rarity={res.rarity}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#F0E6D2] leading-snug">{res.name}</h3>
                    <div className="text-[11px] text-slate-400 truncate">{res.nameEn}</div>
                    {res.isFallbackGlobal && (
                      <span className="inline-block mt-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-400/30">
                        该英雄样本少，参考全局胜率
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 bg-[#070C16]/80 border border-white/5 rounded-xl p-3">
                  <div className="flex items-end justify-between">
                    <div>
                      <div className="text-[11px] text-slate-400">
                        {res.roundUsed ? `第 ${res.roundUsed} 轮专属胜率` : '英雄专属胜率'}
                      </div>
                      <div className={`text-2xl font-bold ${winRateColorClass(res.effectiveWinRate)}`}>
                        {formatPct(res.effectiveWinRate)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`text-sm ${liftColorClass(res.effectiveLift)}`}>
                        {formatLift(res.effectiveLift)} 增幅
                      </div>
                      {!res.isBest && (
                        <div className="text-[11px] text-slate-400">
                          较最佳 {formatLift(res.diffFromBest)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden mt-2.5">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        res.isBest
                          ? 'bg-gradient-to-r from-[#0AC8B9] to-[#34D399]'
                          : res.effectiveLift <= -0.03
                          ? 'bg-rose-500'
                          : 'bg-gradient-to-r from-[#C8AA6E] to-[#A855F7]'
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2">
                    <span>登场率 {formatPct(res.pickRate, 1)}</span>
                    <span>样本 {formatGames(res.games)} 场</span>
                  </div>
                </div>

                <p className="mt-3 text-xs text-slate-300/90 leading-relaxed">
                  {res.description || '暂无效果说明'}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Augment Picker Drawer */}
      <div className="hextech-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="w-4 h-4 text-[#C8AA6E]" />
            <span className="text-sm font-bold text-[#F0E6D2]">
              点选填入槽位 #{activeSlotIdx + 1}
            </span>
            <div className="flex items-center gap-1 ml-1">
              {(
                [
                  { key: 'ALL', label: '全部' },
                  { key: 'kPrismatic', label: '棱彩' },
                  { key: 'kGold', label: '黄金' },
                  { key: 'kSilver', label: '白银' },
                ] as const
              ).map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setRarityFilter(r.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs transition cursor-pointer ${
                    rarityFilter === r.key
                      ? 'bg-[#0AC8B9]/20 text-[#0AC8B9] border border-[#0AC8B9]/45'
                      : 'bg-[#080D18] text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={augQuery}
              onChange={(e) => setAugQuery(e.target.value)}
              placeholder="快速输入海克斯中文名/关键词（如：巫师帽 / 暴击 / 闪现）..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-[#080D18] border border-slate-700/80 text-xs text-[#F0E6D2] placeholder:text-slate-500 focus:outline-none focus:border-[#0AC8B9]"
            />
          </div>
        </div>

        {poolLoading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#0AC8B9]" />
            正在加载 {selectedChamp?.name} 的专属海克斯数据...
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 max-h-[380px] overflow-y-auto pr-1">
            {pickerCandidates.slice(0, 80).map((aug) => {
              const inSlotIdx = slots.indexOf(aug.id);
              const rs = rarityStyle(aug.rarity);
              return (
                <button
                  key={aug.id}
                  type="button"
                  onClick={() => assignSlot(aug.id)}
                  className={`flex items-center justify-between gap-2 p-2 rounded-xl border text-left transition cursor-pointer ${
                    inSlotIdx !== -1
                      ? 'bg-[#0AC8B9]/15 border-[#0AC8B9]/70'
                      : 'bg-[#080D18]/85 border-slate-800 hover:border-[#C8AA6E]/55 hover:bg-[#101a2d]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AugmentIcon
                      src={aug.icon}
                      fallbackSrc={aug.fallbackIcon}
                      alt={aug.name}
                      rarity={aug.rarity}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F0E6D2] truncate flex items-center gap-1">
                        {aug.name}
                        {inSlotIdx !== -1 && (
                          <Check className="w-3.5 h-3.5 text-[#0AC8B9] shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5">
                        <span className={`text-[9px] px-1 rounded ${rs.badge}`}>{rs.label}</span>
                        <span className="text-[10px] text-slate-500">
                          {aug.champWinRate !== null ? '专属' : '全局'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-xs ${winRateColorClass(aug.champWinRate ?? aug.winRate)}`}
                    >
                      {formatPct(aug.champWinRate ?? aug.winRate, 1)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
