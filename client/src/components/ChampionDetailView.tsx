import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Flame,
  Loader2,
  Scale,
  Search,
  Shield,
  Sparkles,
  Swords,
  Users,
} from 'lucide-react';
import { fetchChampionDetail } from '../api';
import type { ChampionDetailResponse, ChampionSummary, DataBand, RarityKey } from '../types';
import {
  formatGames,
  formatLift,
  formatPct,
  liftColorClass,
  rarityStyle,
  skillKeyColor,
  tierBadgeClass,
  winRateColorClass,
} from '../utils/format';
import { AugmentIcon } from './AugmentIcon';

interface ChampionDetailViewProps {
  championId: number;
  band: DataBand;
  allChampions: ChampionSummary[];
  onBack: () => void;
  onSelectChampion: (id: number) => void;
  onOpenCompare: (championId: number, presetAugmentIds?: number[]) => void;
}

type DetailTab = 'augments' | 'builds' | 'synergy';
type RarityFilter = 'ALL' | RarityKey;
type AugSort = 'score' | 'winRate' | 'lift' | 'pickRate';

export function ChampionDetailView({
  championId,
  band,
  allChampions,
  onBack,
  onSelectChampion,
  onOpenCompare,
}: ChampionDetailViewProps) {
  const [detail, setDetail] = useState<ChampionDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState<DetailTab>('augments');
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('ALL');
  const [augSearch, setAugSearch] = useState('');
  const [augSort, setAugSort] = useState<AugSort>('score');
  const [selectedForCompare, setSelectedForCompare] = useState<number[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setSelectedForCompare([]);
    fetchChampionDetail(championId, false, band)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || '加载英雄数据失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [championId, band]);

  const toggleComparePick = (augId: number) => {
    setSelectedForCompare((prev) => {
      if (prev.includes(augId)) return prev.filter((id) => id !== augId);
      if (prev.length >= 3) return [...prev.slice(1), augId];
      return [...prev, augId];
    });
  };

  const filteredAugments = useMemo(() => {
    if (!detail) return [];
    const q = augSearch.trim().toLowerCase();
    return detail.allAugments
      .filter((a) => {
        if (rarityFilter !== 'ALL' && a.rarity !== rarityFilter) return false;
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.nameEn.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.categoryLabels.some((c) => c.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (augSort === 'winRate') return b.winRate - a.winRate;
        if (augSort === 'lift') return b.lift - a.lift;
        if (augSort === 'pickRate') return b.pickRate - a.pickRate;
        return b.score - a.score;
      });
  }, [detail, rarityFilter, augSearch, augSort]);

  if (loading) {
    return (
      <div className="hextech-panel rounded-2xl py-24 flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-8 h-8 animate-spin text-[#0AC8B9]" />
        <p className="text-sm">正在拉取该英雄的海克斯大乱斗实时胜率、出装与技能数据...</p>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="hextech-panel rounded-2xl p-8 text-center space-y-3">
        <p className="text-rose-400 text-sm">{error || '未能找到该英雄数据'}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-lg bg-slate-800 text-sm text-slate-200 hover:bg-slate-700 cursor-pointer"
        >
          返回英雄梯队榜
        </button>
      </div>
    );
  }

  const { champion } = detail;
  const primarySkill = detail.skillMasteries[0];

  return (
    <div className="space-y-5">
      {/* Top Hero Header */}
      <div className="hextech-panel rounded-2xl p-5 relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-[#F0E6D2] transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            返回英雄梯队榜
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Quick champion switcher */}
            <select
              value={champion.id}
              onChange={(e) => onSelectChampion(Number(e.target.value))}
              className="bg-[#080D18] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-[#F0E6D2] focus:outline-none focus:border-[#0AC8B9]"
            >
              {allChampions.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.rank} {c.name} ({c.title}) · {formatPct(c.winRate, 1)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                onOpenCompare(
                  champion.id,
                  selectedForCompare.length > 0 ? selectedForCompare : undefined
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0AC8B9] text-[#070B14] hover:bg-[#24e2d3] transition cursor-pointer shadow-[0_0_16px_rgba(10,200,185,0.3)]"
            >
              <Scale className="w-3.5 h-3.5" />
              {selectedForCompare.length > 0
                ? `对比已勾海克斯 (${selectedForCompare.length}/3)`
                : '进入海克斯三选一对比'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Champion Identity */}
          <div className="lg:col-span-5 flex items-center gap-4">
            <div className="relative shrink-0">
              <img
                src={champion.icon}
                alt={champion.name}
                className="w-20 h-20 rounded-2xl border-2 border-[#C8AA6E]/70 shadow-[0_0_24px_rgba(200,170,110,0.22)]"
              />
              <span
                className={`absolute -bottom-2 -right-2 text-xs px-2 py-0.5 rounded-md ${tierBadgeClass(
                  champion.tier
                )}`}
              >
                {champion.tier}
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-2xl font-bold text-[#F0E6D2]">{champion.name}</h2>
                <span className="text-sm text-[#C8AA6E]">{champion.title}</span>
              </div>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span className="text-xs px-2 py-0.5 rounded bg-slate-800/90 text-slate-300">
                  全英雄第 #{champion.rank} 名
                </span>
                {champion.roleLabels.map((role) => (
                  <span
                    key={role}
                    className="text-xs px-2 py-0.5 rounded bg-[#0AC8B9]/10 text-[#0AC8B9] border border-[#0AC8B9]/25"
                  >
                    {role}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-5 mt-3 text-xs">
                <div>
                  <span className="text-slate-400">模式胜率 </span>
                  <span className={`text-base ${winRateColorClass(champion.winRate)}`}>
                    {formatPct(champion.winRate)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">样本场次 </span>
                  <span className="text-sm font-mono text-[#F0E6D2]">
                    {formatGames(champion.games)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">收录海克斯 </span>
                  <span className="text-sm font-mono text-[#F0E6D2]">{detail.augmentCount} 个</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Summoner Spells & Skill Order */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Summoner Spells */}
            <div className="bg-[#080D18]/85 border border-slate-800/90 rounded-xl p-3">
              <div className="text-[11px] text-slate-400 mb-2">推荐召唤师技能</div>
              <div className="space-y-2">
                {detail.summonerSpells.slice(0, 2).map((sp, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {sp.spells.map((s) => (
                        <img
                          key={s.id}
                          src={s.icon}
                          alt={s.name}
                          title={s.name}
                          className="w-7 h-7 rounded-md border border-slate-700 shrink-0"
                        />
                      ))}
                      <span className="text-xs text-slate-200 ml-1 truncate">
                        {sp.spells.map((s) => s.name).join(' + ')}
                      </span>
                    </div>
                    <div className="text-right shrink-0 whitespace-nowrap">
                      <span className={`text-xs ${winRateColorClass(sp.winRate)}`}>
                        {formatPct(sp.winRate, 1)}
                      </span>
                      <span className="text-[11px] text-slate-500 ml-1.5">
                        {formatPct(sp.pickRate, 1)}选
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Skill Priority */}
            <div className="bg-[#080D18]/85 border border-slate-800/90 rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] text-slate-400">推荐加点优先级 (OP.GG)</span>
                {primarySkill && (
                  <span className={`text-xs ${winRateColorClass(primarySkill.winRate)}`}>
                    胜率 {formatPct(primarySkill.winRate, 1)}
                  </span>
                )}
              </div>
              {primarySkill ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    {primarySkill.priority.map((key, idx) => (
                      <div key={key} className="flex items-center gap-1.5">
                        <span
                          className={`w-7 h-7 rounded-lg border flex items-center justify-center text-xs font-bold ${skillKeyColor(
                            key
                          )}`}
                        >
                          {key}
                        </span>
                        {idx < primarySkill.priority.length - 1 && (
                          <span className="text-slate-500 text-xs">&gt;</span>
                        )}
                      </div>
                    ))}
                    <span className="text-[11px] text-slate-400 ml-2">
                      登场 {formatPct(primarySkill.pickRate, 1)}
                    </span>
                  </div>
                  {primarySkill.order.length > 0 && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {primarySkill.order.slice(0, 10).map((k, idx) => (
                        <span
                          key={idx}
                          title={`${idx + 1}级加 ${k}`}
                          className={`w-5 h-5 rounded text-[10px] font-bold border flex items-center justify-center ${skillKeyColor(
                            k
                          )}`}
                        >
                          {k}
                        </span>
                      ))}
                      <span className="text-[10px] text-slate-500 ml-1">前10级</span>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500">暂无该英雄加点统计</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('augments')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer shrink-0 ${
            activeTab === 'augments'
              ? 'bg-[#C8AA6E]/20 text-[#F0E6D2] border border-[#C8AA6E]/55'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <Sparkles className="w-4 h-4 text-fuchsia-400" />
          海克斯强化胜率 ({detail.augmentCount})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('builds')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer shrink-0 ${
            activeTab === 'builds'
              ? 'bg-[#C8AA6E]/20 text-[#F0E6D2] border border-[#C8AA6E]/55'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <Swords className="w-4 h-4 text-[#0AC8B9]" />
          出装流派、棱彩装备与加点
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('synergy')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer shrink-0 ${
            activeTab === 'synergy'
              ? 'bg-[#C8AA6E]/20 text-[#F0E6D2] border border-[#C8AA6E]/55'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <Users className="w-4 h-4 text-amber-400" />
          队友协同与强化流派
        </button>
      </div>

      {/* TAB 1: AUGMENT WIN RATES */}
      {activeTab === 'augments' && (
        <div className="space-y-5">
          {/* Rarity Quick Summary Cards (Top 3 per rarity) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {(
              [
                { key: 'kPrismatic', title: '棱彩海克斯 Top 3', list: detail.byRarity.kPrismatic.slice(0, 3) },
                { key: 'kGold', title: '黄金海克斯 Top 3', list: detail.byRarity.kGold.slice(0, 3) },
                { key: 'kSilver', title: '白银海克斯 Top 3', list: detail.byRarity.kSilver.slice(0, 3) },
              ] as const
            ).map((group) => {
              const rs = rarityStyle(group.key);
              return (
                <div key={group.key} className={`rounded-2xl border p-3.5 ${rs.card}`}>
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-bold text-[#F0E6D2] flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${rs.dot}`} />
                      {group.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRarityFilter(group.key)}
                      className="text-[11px] text-slate-400 hover:text-[#F0E6D2] cursor-pointer"
                    >
                      只看{rs.label}
                    </button>
                  </div>
                  <div className="space-y-2">
                    {group.list.map((aug, idx) => (
                      <div
                        key={aug.id}
                        className="flex items-center justify-between gap-2 bg-[#080D18]/75 rounded-xl p-2 border border-white/5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-mono text-slate-500 w-3">{idx + 1}</span>
                          <AugmentIcon
                            src={aug.icon}
                            fallbackSrc={aug.fallbackIcon}
                            alt={aug.name}
                            rarity={aug.rarity}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F0E6D2] truncate">
                              {aug.name}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              登场 {formatPct(aug.pickRate, 1)} · {formatGames(aug.games)}场
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-xs ${winRateColorClass(aug.winRate)}`}>
                            {formatPct(aug.winRate)}
                          </div>
                          <div className={`text-[10px] ${liftColorClass(aug.lift)}`}>
                            {formatLift(aug.lift)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Search & Sort Controls */}
          <div className="hextech-panel rounded-2xl p-3.5 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { key: 'ALL', label: `全部 (${detail.allAugments.length})` },
                  { key: 'kPrismatic', label: `棱彩 (${detail.byRarity.kPrismatic.length})` },
                  { key: 'kGold', label: `黄金 (${detail.byRarity.kGold.length})` },
                  { key: 'kSilver', label: `白银 (${detail.byRarity.kSilver.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRarityFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                    rarityFilter === tab.key
                      ? 'bg-[#0AC8B9]/20 text-[#0AC8B9] border border-[#0AC8B9]/45'
                      : 'bg-[#080D18] text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={augSearch}
                  onChange={(e) => setAugSearch(e.target.value)}
                  placeholder="搜索海克斯名称或效果..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#080D18] border border-slate-700/80 text-xs text-[#F0E6D2] placeholder:text-slate-500 focus:outline-none focus:border-[#0AC8B9]"
                />
              </div>

              <select
                value={augSort}
                onChange={(e) => setAugSort(e.target.value as AugSort)}
                className="bg-[#080D18] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#0AC8B9]"
              >
                <option value="score">按综合推荐度排序</option>
                <option value="winRate">按英雄胜率排序</option>
                <option value="lift">按胜率增幅 (Lift) 排序</option>
                <option value="pickRate">按登场率排序</option>
              </select>
            </div>
          </div>

          {/* Detailed Augment List */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {filteredAugments.map((aug) => {
              const rs = rarityStyle(aug.rarity);
              const isPicked = selectedForCompare.includes(aug.id);
              const validSlots = (aug.slots || []).filter((s): s is NonNullable<typeof s> => Boolean(s && s.games >= 20));
              return (
                <div
                  key={aug.id}
                  className={`hextech-panel rounded-2xl p-3.5 border transition ${
                    isPicked
                      ? 'border-[#0AC8B9] ring-1 ring-[#0AC8B9]/40 bg-[#0d1c2e]'
                      : aug.isTrap
                      ? 'border-rose-500/30 bg-rose-950/10'
                      : 'hover:border-[#C8AA6E]/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <AugmentIcon
                        src={aug.icon}
                        fallbackSrc={aug.fallbackIcon}
                        alt={aug.name}
                        rarity={aug.rarity}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-[#F0E6D2]">{aug.name}</span>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded ${rs.badge}`}>
                            {rs.label}
                          </span>
                          {aug.isTrap && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              低胜率避坑
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed line-clamp-2" title={aug.description}>
                          {aug.description || '暂无描述'}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`text-base ${winRateColorClass(aug.winRate)}`}>
                        {formatPct(aug.winRate)}
                      </div>
                      <div className={`text-xs ${liftColorClass(aug.lift)}`}>
                        {formatLift(aug.lift)} 增幅
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatPct(aug.pickRate, 1)}选 · {formatGames(aug.games)}场
                      </div>
                    </div>
                  </div>

                  {/* Round Breakdown & Quick Compare Checkbox */}
                  <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {validSlots.length > 0 ? (
                        validSlots.map((slot) => (
                          <span
                            key={slot.round}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-[#080D18] border border-slate-800 text-slate-300"
                            title={`第${slot.round}轮选取：胜率 ${formatPct(slot.winRate)}（${formatGames(slot.games)}场）`}
                          >
                            {slot.round}轮:{' '}
                            <strong className={winRateColorClass(slot.winRate)}>
                              {formatPct(slot.winRate, 1)}
                            </strong>
                          </span>
                        ))
                      ) : (
                        <span className="text-[10px] text-slate-500">
                          全局均胜 {formatPct(aug.globalWinRate, 1)}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleComparePick(aug.id)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                        isPicked
                          ? 'bg-[#0AC8B9] text-[#070B14] border-[#0AC8B9] font-semibold'
                          : 'bg-[#080D18] text-slate-300 border-slate-700 hover:border-[#0AC8B9]/60 hover:text-[#0AC8B9]'
                      }`}
                    >
                      {isPicked ? '已加入三选一 ✓' : '+ 加入三选一对比'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Trap Augments Warning Section */}
          {detail.trapAugments.length > 0 && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-950/15 p-4">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-bold text-rose-200">
                  {champion.name} · 避坑低胜率海克斯（显著拉低胜率）
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {detail.trapAugments.slice(0, 6).map((aug) => (
                  <div
                    key={aug.id}
                    className="flex items-center justify-between gap-2 bg-[#090D18]/85 border border-rose-500/20 rounded-xl p-2.5"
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
                        <div className="text-xs font-semibold text-slate-200 truncate">{aug.name}</div>
                        <div className="text-[10px] text-slate-500">{formatGames(aug.games)}场</div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-semibold text-rose-400">{formatPct(aug.winRate)}</div>
                      <div className="text-[10px] text-rose-400/80">{formatLift(aug.lift)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BUILDS, ITEMS & FULL SKILL ORDER */}
      {activeTab === 'builds' && (
        <div className="space-y-5">
          {/* Item Build Clusters */}
          <div className="hextech-panel rounded-2xl p-4 space-y-3.5">
            <h3 className="text-sm font-bold text-[#F0E6D2] flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400" />
              主流核心出装流派
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {detail.buildClusters.map((cluster, idx) => (
                <div
                  key={idx}
                  className="bg-[#080D18]/85 border border-slate-800 rounded-xl p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-[#F0E6D2]">{cluster.name}</div>
                      <div className="text-[11px] text-slate-400">
                        登场 {formatPct(cluster.pickRate, 1)} · {formatGames(cluster.games)}场
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`text-sm ${winRateColorClass(cluster.winRate)}`}>
                        {formatPct(cluster.winRate)}
                      </div>
                      <div className={`text-[11px] ${liftColorClass(cluster.lift)}`}>
                        {formatLift(cluster.lift)}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-400 mb-1.5">核心装备购买顺序</div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {cluster.coreItems.map((it) => (
                        <div
                          key={it.id}
                          className="flex items-center gap-2 bg-[#0F172A] border border-[#C8AA6E]/30 rounded-lg pr-2.5 pl-1 py-1"
                        >
                          <img src={it.icon} alt={it.name} className="w-7 h-7 rounded" />
                          <span className="text-xs text-[#F0E6D2]">{it.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {cluster.options.length > 0 && (
                    <div>
                      <div className="text-[11px] text-slate-400 mb-1.5">后续高胜率备选装</div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {cluster.options.slice(0, 6).map((opt) => (
                          <div
                            key={opt.id}
                            title={opt.plaintext || opt.name}
                            className="flex items-center gap-1.5 bg-[#0C1322] border border-slate-800/80 rounded-lg p-1.5"
                          >
                            <img src={opt.icon} alt={opt.name} className="w-6 h-6 rounded shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-200 truncate">{opt.name}</div>
                              <div className={`text-[10px] ${winRateColorClass(opt.winRate || 0)}`}>
                                {formatPct(opt.winRate, 1)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Single OP / Prismatic Items + Boots */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 hextech-panel rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#F0E6D2] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-fuchsia-400" />
                高胜率单件神装 / 棱彩装备
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {detail.singleItems.map((it) => (
                  <div
                    key={it.id}
                    className={`flex items-center justify-between gap-2 rounded-xl p-2.5 border ${
                      it.isPrismaticItem
                        ? 'bg-fuchsia-500/10 border-fuchsia-400/35'
                        : 'bg-[#080D18]/85 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={it.icon} alt={it.name} className="w-9 h-9 rounded-lg border border-slate-700" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#F0E6D2] truncate">{it.name}</span>
                          {it.isPrismaticItem && (
                            <span className="text-[9px] px-1 py-0.2 rounded bg-fuchsia-500/30 text-fuchsia-200">
                              棱彩
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          登场 {formatPct(it.pickRate, 1)} · {formatGames(it.games)}场
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-xs ${winRateColorClass(it.winRate || 0)}`}>
                        {formatPct(it.winRate)}
                      </div>
                      <div className={`text-[10px] ${liftColorClass(it.lift || 0)}`}>
                        {formatLift(it.lift)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 hextech-panel rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#F0E6D2] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#0AC8B9]" />
                推荐鞋子
              </h3>
              <div className="space-y-2">
                {detail.boots.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-2 bg-[#080D18]/85 border border-slate-800 rounded-xl p-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={b.icon} alt={b.name} className="w-8 h-8 rounded-lg" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#F0E6D2] truncate">{b.name}</div>
                        <div className="text-[10px] text-slate-400">登场 {formatPct(b.pickRate, 1)}</div>
                      </div>
                    </div>
                    <div className={`text-xs ${winRateColorClass(b.winRate || 0)}`}>
                      {formatPct(b.winRate)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Full 1-15 Skill Progression Grid */}
          {detail.skillMasteries.length > 0 && (
            <div className="hextech-panel rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#F0E6D2]">完整 1–15 级技能加点方案</h3>
              <div className="space-y-3">
                {detail.skillMasteries.map((sm, idx) => (
                  <div key={idx} className="bg-[#080D18]/85 border border-slate-800 rounded-xl p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-slate-400">方案 {idx + 1}：</span>
                        <span className="font-bold text-[#F0E6D2]">{sm.priority.join(' > ')}</span>
                      </div>
                      <div className="text-xs space-x-3">
                        <span className={winRateColorClass(sm.winRate)}>
                          胜率 {formatPct(sm.winRate)}
                        </span>
                        <span className="text-slate-400">登场 {formatPct(sm.pickRate, 1)}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-5 sm:grid-cols-15 gap-1.5">
                      {sm.order.map((k, lvl) => (
                        <div key={lvl} className="text-center">
                          <div className="text-[10px] text-slate-500 mb-0.5">{lvl + 1}</div>
                          <div
                            className={`h-7 rounded-md border flex items-center justify-center text-xs font-bold ${skillKeyColor(
                              k
                            )}`}
                          >
                            {k}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SYNERGIES & AUGMENT STYLES */}
      {activeTab === 'synergy' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 hextech-panel rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#F0E6D2] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0AC8B9]" />
              最佳同队队友搭配（点击可跳转该英雄）
            </h3>
            {detail.synergies.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {detail.synergies.map((ally) => (
                  <button
                    key={ally.id}
                    type="button"
                    onClick={() => onSelectChampion(ally.id)}
                    className="flex items-center justify-between gap-2 bg-[#080D18]/85 border border-slate-800 hover:border-[#C8AA6E]/55 rounded-xl p-2.5 transition text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={ally.icon} alt={ally.name} className="w-10 h-10 rounded-xl" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-[#F0E6D2] truncate">
                            {ally.name}
                          </span>
                          <span className={`text-[10px] px-1 rounded ${tierBadgeClass(ally.tier)}`}>
                            {ally.tier}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          同队 {formatGames(ally.games)} 场
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-sm ${winRateColorClass(ally.winRate)}`}>
                        {formatPct(ally.winRate)}
                      </div>
                      <div className={`text-[11px] ${liftColorClass(ally.lift)}`}>
                        协同 {formatLift(ally.lift)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">暂无显著队友协同记录</p>
            )}
          </div>

          <div className="lg:col-span-5 hextech-panel rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#F0E6D2] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              适配海克斯流派方向
            </h3>
            {detail.augmentStyles.length > 0 ? (
              <div className="space-y-2.5">
                {detail.augmentStyles.map((st, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 bg-[#080D18]/85 border border-slate-800 rounded-xl p-3"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#F0E6D2]">{st.name}</div>
                      <div className="text-[11px] text-slate-400">
                        登场 {formatPct(st.pickRate, 1)} · {formatGames(st.games)} 场
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`text-sm ${winRateColorClass(st.winRate)}`}>
                        {formatPct(st.winRate)}
                      </div>
                      <div className={`text-[11px] ${liftColorClass(st.lift)}`}>
                        {formatLift(st.lift)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">暂无流派方向统计</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
