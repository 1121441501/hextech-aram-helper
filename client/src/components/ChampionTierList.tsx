import { useMemo, useState } from 'react';
import { ArrowUpDown, ChevronRight, Scale, Search, Sparkles } from 'lucide-react';
import type { ChampionSummary } from '../types';
import {
  formatGames,
  formatPct,
  tierBadgeClass,
  winRateColorClass,
} from '../utils/format';
import { AugmentIcon } from './AugmentIcon';

interface ChampionTierListProps {
  champions: ChampionSummary[];
  onSelectChampion: (id: number) => void;
  onOpenCompare: (id: number) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

const ROLES = [
  { key: 'ALL', label: '全部定位' },
  { key: 'Mage', label: '法师' },
  { key: 'Marksman', label: '射手' },
  { key: 'Fighter', label: '战士' },
  { key: 'Tank', label: '坦克' },
  { key: 'Assassin', label: '刺客' },
  { key: 'Support', label: '辅助' },
];

const TIERS = ['ALL', 'OP', 'T1', 'T2', 'T3', 'T4', 'T5'];

type SortKey = 'rank' | 'winRate' | 'games';

export function ChampionTierList({
  champions,
  onSelectChampion,
  onOpenCompare,
  searchInputRef,
}: ChampionTierListProps) {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('winRate');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(key);
      setSortDir(key === 'rank' ? 'asc' : 'desc');
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return champions
      .filter((c) => {
        if (roleFilter !== 'ALL' && !c.tags.includes(roleFilter)) return false;
        if (tierFilter !== 'ALL' && c.tier !== tierFilter) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.fullName.toLowerCase().includes(q) ||
          c.nameEn.toLowerCase().includes(q) ||
          c.alias.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const mult = sortDir === 'desc' ? -1 : 1;
        if (sortBy === 'rank') return (a.rank - b.rank) * mult;
        if (sortBy === 'games') return (a.games - b.games) * mult;
        return (a.winRate - b.winRate) * mult;
      });
  }, [champions, query, roleFilter, tierFilter, sortBy, sortDir]);

  const topPicks = useMemo(() => champions.slice(0, 4), [champions]);

  return (
    <div className="space-y-5">
      {/* Top 4 Meta Highlights */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {topPicks.map((champ) => {
          const bestPris = champ.topAugments.kPrismatic[0];
          const bestGold = champ.topAugments.kGold[0];
          return (
            <div
              key={champ.id}
              onClick={() => onSelectChampion(champ.id)}
              className="hextech-panel rounded-2xl p-3.5 hover:border-[#C8AA6E]/50 hover:bg-[#111b2e]/90 transition cursor-pointer group"
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative shrink-0">
                    <img
                      src={champ.icon}
                      alt={champ.name}
                      className="w-12 h-12 rounded-xl border border-[#C8AA6E]/45 group-hover:scale-105 transition"
                    />
                    <span
                      className={`absolute -top-1.5 -left-1.5 text-[10px] px-1.5 py-0.5 rounded-md ${tierBadgeClass(
                        champ.tier
                      )}`}
                    >
                      {champ.tier}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#F0E6D2] truncate group-hover:text-[#0AC8B9] transition">
                      {champ.name}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{champ.title}</div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className={`text-base ${winRateColorClass(champ.winRate)}`}>
                    {formatPct(champ.winRate)}
                  </div>
                  <div className="text-[11px] text-slate-400">{formatGames(champ.games)} 场</div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {bestPris && (
                    <div
                      title={`最强棱彩：${bestPris.name} (${formatPct(bestPris.winRate)})`}
                      className="flex items-center gap-1.5 bg-fuchsia-500/10 border border-fuchsia-400/25 rounded-lg px-1.5 py-1 min-w-0"
                    >
                      <AugmentIcon
                        src={bestPris.icon}
                        fallbackSrc={bestPris.fallbackIcon}
                        alt={bestPris.name}
                        rarity="kPrismatic"
                        size="xs"
                      />
                      <span className="text-[11px] text-fuchsia-200 truncate max-w-[82px]">
                        {bestPris.name}
                      </span>
                    </div>
                  )}
                  {bestGold && (
                    <div
                      title={`最强黄金：${bestGold.name} (${formatPct(bestGold.winRate)})`}
                      className="hidden xl:flex items-center gap-1 bg-amber-500/10 border border-amber-400/25 rounded-lg px-1.5 py-1"
                    >
                      <AugmentIcon
                        src={bestGold.icon}
                        fallbackSrc={bestGold.fallbackIcon}
                        alt={bestGold.name}
                        rarity="kGold"
                        size="xs"
                      />
                    </div>
                  )}
                </div>
                <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-[#C8AA6E] group-hover:translate-x-0.5 transition shrink-0" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter & Search Toolbar */}
      <div className="hextech-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索英雄中文名、称号或英文名（如：阿狸 / 凯尔 / Jinx）... 按 / 聚焦"
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#080D18] border border-slate-700/80 text-sm text-[#F0E6D2] placeholder:text-slate-500 focus:outline-none focus:border-[#0AC8B9]/70 transition"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ROLES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRoleFilter(r.key)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  roleFilter === r.key
                    ? 'bg-[#0AC8B9]/20 text-[#0AC8B9] border border-[#0AC8B9]/45'
                    : 'bg-[#090F1D] text-slate-400 border border-slate-800 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-slate-400 mr-1">梯度筛选:</span>
            {TIERS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTierFilter(t)}
                className={`px-2.5 py-1 rounded-md text-xs transition cursor-pointer ${
                  tierFilter === t
                    ? 'bg-[#C8AA6E]/25 text-[#F0E6D2] border border-[#C8AA6E]/60 font-semibold'
                    : 'bg-[#090F1D] text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {t === 'ALL' ? '全部' : t}
              </button>
            ))}
          </div>
          <div className="text-xs text-slate-400">
            共显示 <span className="text-[#F0E6D2] font-semibold">{filtered.length}</span> / {champions.length} 位英雄
          </div>
        </div>
      </div>

      {/* Main Champion Table */}
      <div className="hextech-panel rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#C8AA6E]/15 bg-[#090F1D]/80 text-xs text-slate-400 uppercase tracking-wider">
                <th className="py-3 px-4 w-16">
                  <button
                    type="button"
                    onClick={() => toggleSort('rank')}
                    className="inline-flex items-center gap-1 hover:text-[#F0E6D2] cursor-pointer"
                  >
                    排名 <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4">英雄</th>
                <th className="py-3 px-3 w-20 text-center">梯队</th>
                <th className="py-3 px-4 w-32">
                  <button
                    type="button"
                    onClick={() => toggleSort('winRate')}
                    className="inline-flex items-center gap-1 hover:text-[#F0E6D2] cursor-pointer"
                  >
                    胜率 <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4 w-28 hidden sm:table-cell">
                  <button
                    type="button"
                    onClick={() => toggleSort('games')}
                    className="inline-flex items-center gap-1 hover:text-[#F0E6D2] cursor-pointer"
                  >
                    样本场次 <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4 hidden md:table-cell">
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-fuchsia-400" />
                    招牌海克斯（棱彩 / 黄金 / 白银）
                  </span>
                </th>
                <th className="py-3 px-4 w-28 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.map((champ) => {
                const previewAugs = [
                  champ.topAugments.kPrismatic[0],
                  champ.topAugments.kGold[0],
                  champ.topAugments.kSilver[0],
                ].filter(Boolean);

                return (
                  <tr
                    key={champ.id}
                    onClick={() => onSelectChampion(champ.id)}
                    className="hover:bg-[#131F36]/75 transition cursor-pointer group"
                  >
                    <td className="py-3 px-4 text-sm font-mono text-slate-400">
                      #{champ.rank}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <img
                          src={champ.icon}
                          alt={champ.name}
                          loading="lazy"
                          className="w-10 h-10 rounded-xl border border-slate-700 group-hover:border-[#C8AA6E]/70 transition"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F0E6D2] group-hover:text-[#0AC8B9] transition flex items-center gap-1.5">
                            <span>{champ.name}</span>
                            <span className="text-xs font-normal text-slate-400 hidden sm:inline">
                              {champ.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 mt-0.5">
                            {champ.roleLabels.map((role) => (
                              <span
                                key={role}
                                className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800/90 text-slate-400"
                              >
                                {role}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-block min-w-[38px] text-center text-xs px-2 py-0.5 rounded-md ${tierBadgeClass(
                          champ.tier
                        )}`}
                      >
                        {champ.tier}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className={`text-sm ${winRateColorClass(champ.winRate)}`}>
                        {formatPct(champ.winRate)}
                      </div>
                      <div className="w-20 h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#0AC8B9] to-[#C084FC]"
                          style={{
                            width: `${Math.max(8, Math.min(100, (champ.winRate - 0.4) * 500))}%`,
                          }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300 hidden sm:table-cell font-mono">
                      {formatGames(champ.games)}
                    </td>
                    <td className="py-3 px-4 hidden md:table-cell">
                      <div className="flex items-center gap-2">
                        {previewAugs.map((aug) => (
                          <div
                            key={aug.id}
                            title={`${aug.name} · 胜率 ${formatPct(aug.winRate)}`}
                            className="flex items-center gap-1.5 bg-[#090F1D]/90 border border-slate-800 rounded-lg pr-2 pl-1 py-1 max-w-[148px]"
                          >
                            <AugmentIcon
                              src={aug.icon}
                              fallbackSrc={aug.fallbackIcon}
                              alt={aug.name}
                              rarity={aug.rarity}
                              size="xs"
                            />
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-200 truncate">{aug.name}</div>
                              <div className={`text-[10px] ${winRateColorClass(aug.winRate)}`}>
                                {formatPct(aug.winRate, 1)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td
                      className="py-3 px-4 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenCompare(champ.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#0AC8B9]/12 text-[#0AC8B9] border border-[#0AC8B9]/35 hover:bg-[#0AC8B9]/25 transition cursor-pointer"
                      >
                        <Scale className="w-3.5 h-3.5" />
                        三选一
                      </button>
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-400">
                    没有找到匹配的英雄，请尝试更换搜索词或筛选条件。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
