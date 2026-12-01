import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search, Sparkles } from 'lucide-react';
import type { AugmentInfo, RarityKey } from '../types';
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

interface AugmentEncyclopediaProps {
  augments: AugmentInfo[];
  categories: { key: string; label: string }[];
  onSelectChampion: (id: number) => void;
}

type RarityFilter = 'ALL' | RarityKey;
type SortKey = 'winRate' | 'lift' | 'pickRate' | 'games';

export function AugmentEncyclopedia({
  augments,
  categories,
  onSelectChampion,
}: AugmentEncyclopediaProps) {
  const [query, setQuery] = useState('');
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('ALL');
  const [catFilter, setCatFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('winRate');
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return augments
      .filter((a) => {
        if (rarityFilter !== 'ALL' && a.rarity !== rarityFilter) return false;
        if (catFilter !== 'ALL' && !a.categories.includes(catFilter)) return false;
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.nameEn.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.categoryLabels.some((l) => l.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'lift') return b.lift - a.lift;
        if (sortBy === 'pickRate') return b.pickRate - a.pickRate;
        if (sortBy === 'games') return b.games - a.games;
        return b.winRate - a.winRate;
      });
  }, [augments, query, rarityFilter, catFilter, sortBy]);

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="hextech-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索海克斯名称、英文名或效果关键词（如：暴击 / 护盾 / 冷却）..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#080D18] border border-slate-700/80 text-sm text-[#F0E6D2] placeholder:text-slate-500 focus:outline-none focus:border-[#0AC8B9]"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { key: 'ALL', label: `全部 (${augments.length})` },
                { key: 'kPrismatic', label: '棱彩' },
                { key: 'kGold', label: '黄金' },
                { key: 'kSilver', label: '白银' },
              ] as const
            ).map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRarityFilter(r.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  rarityFilter === r.key
                    ? 'bg-[#0AC8B9]/20 text-[#0AC8B9] border border-[#0AC8B9]/45'
                    : 'bg-[#080D18] text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="bg-[#080D18] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#0AC8B9]"
            >
              <option value="winRate">按全局胜率</option>
              <option value="lift">按胜率增幅</option>
              <option value="pickRate">按登场率</option>
              <option value="games">按总场次</option>
            </select>
          </div>
        </div>

        {/* Category pills */}
        <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-800/70">
          <span className="text-xs text-slate-400 mr-1">流派标签:</span>
          <button
            type="button"
            onClick={() => setCatFilter('ALL')}
            className={`px-2.5 py-1 rounded-md text-xs transition cursor-pointer ${
              catFilter === 'ALL'
                ? 'bg-[#C8AA6E]/25 text-[#F0E6D2] border border-[#C8AA6E]/60 font-semibold'
                : 'bg-[#080D18] text-slate-400 border border-slate-800 hover:text-slate-200'
            }`}
          >
            全部
          </button>
          {categories.map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => setCatFilter(cat.key)}
              className={`px-2.5 py-1 rounded-md text-xs transition cursor-pointer ${
                catFilter === cat.key
                  ? 'bg-[#C8AA6E]/25 text-[#F0E6D2] border border-[#C8AA6E]/60 font-semibold'
                  : 'bg-[#080D18] text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              {cat.label}
            </button>
          ))}
          <span className="ml-auto text-xs text-slate-400">
            显示 <strong className="text-[#F0E6D2]">{filtered.length}</strong> 个海克斯
          </span>
        </div>
      </div>

      {/* Augments Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {filtered.map((aug) => {
          const rs = rarityStyle(aug.rarity);
          const isOpen = expandedId === aug.id;
          return (
            <div key={aug.id} className={`rounded-2xl border p-4 transition ${rs.card}`}>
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
                      <h3 className="text-sm font-bold text-[#F0E6D2]">{aug.name}</h3>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded ${rs.badge}`}>
                        {rs.label}
                      </span>
                      {aug.categoryLabels.slice(0, 2).map((lbl) => (
                        <span
                          key={lbl}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300"
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-slate-300/85 mt-1.5 leading-relaxed">
                      {aug.description || '暂无描述'}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className={`text-base ${winRateColorClass(aug.winRate)}`}>
                    {formatPct(aug.winRate)}
                  </div>
                  <div className={`text-xs ${liftColorClass(aug.lift)}`}>
                    {formatLift(aug.lift)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {formatPct(aug.pickRate, 1)}选 · {formatGames(aug.games)}场
                  </div>
                </div>
              </div>

              {/* Best Champions Preview / Expand */}
              {aug.topChampions.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-[#C8AA6E]" />
                        最适配英雄:
                      </span>
                      {aug.topChampions.slice(0, isOpen ? 12 : 5).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onSelectChampion(c.id)}
                          title={`${c.name} · 胜率 ${formatPct(c.winRate)} (${formatLift(c.lift)})`}
                          className="inline-flex items-center gap-1 bg-[#080D18]/90 border border-slate-700/80 hover:border-[#0AC8B9] rounded-lg pr-1.5 pl-0.5 py-0.5 transition cursor-pointer"
                        >
                          <img src={c.icon} alt={c.name} className="w-5 h-5 rounded" />
                          <span className="text-[11px] text-slate-200">{c.name}</span>
                          <span className={`text-[10px] ${winRateColorClass(c.winRate)}`}>
                            {formatPct(c.winRate, 0)}
                          </span>
                        </button>
                      ))}
                    </div>

                    {aug.topChampions.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : aug.id)}
                        className="text-[11px] text-slate-400 hover:text-[#F0E6D2] inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                      >
                        {isOpen ? (
                          <>
                            收起 <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            更多 <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {isOpen && (
                    <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {aug.topChampions.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onSelectChampion(c.id)}
                          className="flex items-center justify-between gap-2 bg-[#080D18]/90 border border-slate-800 hover:border-[#C8AA6E]/60 rounded-lg p-1.5 text-left transition cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <img src={c.icon} alt={c.name} className="w-6 h-6 rounded" />
                            <span className="text-xs text-[#F0E6D2] truncate">{c.name}</span>
                            <span className={`text-[9px] px-1 rounded ${tierBadgeClass(c.tier)}`}>
                              {c.tier}
                            </span>
                          </div>
                          <span className={`text-xs shrink-0 ${winRateColorClass(c.winRate)}`}>
                            {formatPct(c.winRate, 1)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
