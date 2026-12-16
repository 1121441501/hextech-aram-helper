import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Hexagon,
  Layers,
  Loader2,
  RefreshCw,
  Scale,
  Trophy,
  UserSearch,
} from 'lucide-react';
import {
  clearOcrOverlay,
  fetchLcuConfig,
  fetchLcuStatus,
  fetchOcrStatus,
  fetchOverview,
  scanOcrOnce,
  setChampSelectOverlay,
  setLcuDemo,
  setShopOverlay,
  startOcrAuto,
  stopOcrAuto,
  testChampSelectOverlay,
  testOcrOverlay,
  testShopOverlay,
  triggerRefresh,
  updateLcuConfig,
  updateOcrContext,
} from './api';
import { AugmentComparator } from './components/AugmentComparator';
import { AugmentEncyclopedia } from './components/AugmentEncyclopedia';
import { ChampionDetailView } from './components/ChampionDetailView';
import { ChampionTierList } from './components/ChampionTierList';
import { LcuBanner } from './components/LcuBanner';
import { OcrOverlayPanel } from './components/OcrOverlayPanel';
import type { DataBand, LcuConfig, LcuStatus, OcrStatus, OverviewResponse } from './types';

type ActiveView = 'tierlist' | 'champion' | 'compare' | 'augments';

const BAND_OPTIONS: { key: DataBand; label: string; shortLabel: string }[] = [
  { key: 'all', label: '国服全体', shortLabel: '全体' },
  { key: 'high', label: '前5%高分局 (≥2400)', shortLabel: '前5%高分' },
  { key: 'mid', label: '中分局 (1600–2400)', shortLabel: '中分局' },
  { key: 'casual', label: '娱乐局 (<1600)', shortLabel: '娱乐局' },
];

export default function App() {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [band, setBand] = useState<DataBand>('all');
  const [bandSwitching, setBandSwitching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [view, setView] = useState<ActiveView>('tierlist');
  const [selectedChampionId, setSelectedChampionId] = useState<number>(157); // Default Yasuo (#1 CN)
  const [compareChampionId, setCompareChampionId] = useState<number | null>(157);
  const [comparePresetAugs, setComparePresetAugs] = useState<number[] | undefined>(undefined);

  const [lcu, setLcu] = useState<LcuStatus | null>(null);
  const [lcuConfig, setLcuConfig] = useState<LcuConfig | null>(null);
  const [ocr, setOcr] = useState<OcrStatus | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const lastAutoChampRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadOverview = useCallback(
    async (force = false, targetBand: DataBand = band) => {
      try {
        if (!force && !overview) setLoading(true);
        else setBandSwitching(true);
        setError('');
        const data = await fetchOverview(force, targetBand);
        setOverview(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载国服数据失败');
      } finally {
        setLoading(false);
        setBandSwitching(false);
      }
    },
    [band, overview]
  );

  useEffect(() => {
    loadOverview(false, band);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [band]);

  useEffect(() => {
    fetchLcuConfig().then(setLcuConfig).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    const poll = () => {
      fetchLcuStatus()
        .then((status) => {
          if (!active) return;
          setLcu(status);
          if (status.myChampionId && status.myChampionId !== lastAutoChampRef.current) {
            lastAutoChampRef.current = status.myChampionId;
            setSelectedChampionId(status.myChampionId);
            setCompareChampionId(status.myChampionId);
          }
        })
        .catch(() => {});

      fetchOcrStatus()
        .then((status) => {
          if (active) setOcr(status);
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Keep backend OCR context synced with selected champion & selected CN Elo band
  useEffect(() => {
    updateOcrContext({ championId: selectedChampionId, band }).catch(() => {});
  }, [selectedChampionId, band]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        setView('tierlist');
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const championsById = useMemo(() => {
    const map = new Map<number, OverviewResponse['champions'][number]>();
    for (const c of overview?.champions || []) {
      map.set(c.id, c);
    }
    return map;
  }, [overview]);

  const activeOcrChampion = useMemo(() => {
    const id = lcu?.myChampionId || ocr?.activeChampionId || selectedChampionId;
    return championsById.get(id);
  }, [championsById, lcu, ocr, selectedChampionId]);

  const handleSelectChampion = (id: number) => {
    setSelectedChampionId(id);
    setView('champion');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCompare = (champId: number, presetAugs?: number[]) => {
    setCompareChampionId(champId);
    setComparePresetAugs(presetAugs);
    setView('compare');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleDemo = async (enabled: boolean) => {
    setDemoLoading(true);
    try {
      const status = await setLcuDemo(enabled);
      setLcu(status);
      if (enabled && status.myChampionId) {
        lastAutoChampRef.current = status.myChampionId;
        setSelectedChampionId(status.myChampionId);
        setCompareChampionId(status.myChampionId);
      } else {
        lastAutoChampRef.current = null;
      }
    } finally {
      setDemoLoading(false);
    }
  };

  const handleSaveLcuConfig = async (payload: { lolPath?: string; enabled?: boolean }) => {
    const res = await updateLcuConfig(payload);
    setLcuConfig(res.config);
    setLcu(res.status);
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await triggerRefresh(band);
      await loadOverview(true, band);
    } finally {
      setRefreshing(false);
    }
  };

  const matchLabel = overview?.totalMatches
    ? `${Math.round(overview.totalMatches / 10000).toLocaleString('zh-CN')}万局`
    : '';

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 border-b border-[#C8AA6E]/20 bg-[#070B14]/92 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setView('tierlist')}
            className="flex items-center gap-2 text-left cursor-pointer group shrink-0"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-[#0AC8B9]/25 to-[#C8AA6E]/25 border border-[#C8AA6E]/55 flex items-center justify-center shadow-[0_0_16px_rgba(10,200,185,0.2)]">
              <Hexagon className="w-4 h-4 sm:w-5 sm:h-5 text-[#0AC8B9] group-hover:rotate-30 transition-transform" />
            </div>
            <div>
              <div className="text-sm sm:text-base font-bold tracking-wide hextech-gold-text leading-tight">
                海克斯大乱斗助手
              </div>
              <div className="text-[10px] text-slate-400 tracking-wider uppercase hidden sm:block">
                国服七大区数据 · ARAM: Mayhem
              </div>
            </div>
          </button>

          <nav className="flex items-center flex-wrap gap-1 sm:gap-1.5">
            {(
              [
                { id: 'tierlist', label: '英雄胜率榜', icon: Trophy },
                { id: 'champion', label: '英雄详情', icon: UserSearch },
                { id: 'compare', label: '海克斯三选一', icon: Scale },
                { id: 'augments', label: '海克斯图鉴', icon: BookOpen },
              ] as const
            ).map((nav) => {
              const Icon = nav.icon;
              const active = view === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setView(nav.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition cursor-pointer shrink-0 ${
                    active
                      ? 'bg-[#C8AA6E]/20 text-[#F0E6D2] border border-[#C8AA6E]/55 shadow-[0_0_14px_rgba(200,170,110,0.15)]'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${active ? 'text-[#0AC8B9]' : ''}`} />
                  <span>{nav.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {overview && (
              <span className="text-xs px-2 py-1 rounded-lg bg-[#0AC8B9]/12 border border-[#0AC8B9]/35 text-[#0AC8B9] font-mono">
                国服 {overview.patch}
                {matchLabel ? ` · ${matchLabel}` : ''}
              </span>
            )}
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="强制从线上刷新最新国服海克斯大乱斗胜率数据"
              className="p-1.5 sm:p-2 rounded-lg bg-slate-800/70 border border-slate-700/80 text-slate-300 hover:text-[#F0E6D2] hover:border-[#C8AA6E]/50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#0AC8B9]' : ''}`} />
            </button>
          </div>
        </div>

        {/* CN Server Elo Band Switcher Strip */}
        <div className="border-t border-slate-800/70 bg-[#080D18]/80">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-slate-400 inline-flex items-center gap-1 mr-1">
                <Layers className="w-3.5 h-3.5 text-[#C8AA6E]" />
                国服分段口径:
              </span>
              {BAND_OPTIONS.map((opt) => {
                const active = band === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={bandSwitching}
                    onClick={() => setBand(opt.key)}
                    title={opt.label}
                    className={`px-2.5 py-0.5 rounded-lg transition cursor-pointer ${
                      active
                        ? 'bg-[#0AC8B9]/20 text-[#0AC8B9] border border-[#0AC8B9]/50 font-semibold'
                        : 'bg-slate-900/80 text-slate-400 border border-slate-800 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
              {bandSwitching && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0AC8B9] ml-1" />}
            </div>
            <div className="text-[11px] text-slate-500 hidden sm:block">
              切换分段后，英雄榜、英雄详情中的海克斯、三选一及局内海克斯浮窗将同步更新
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5">
        {loading ? (
          <div className="hextech-panel rounded-2xl py-28 flex flex-col items-center justify-center gap-3.5 text-slate-300">
            <Loader2 className="w-9 h-9 animate-spin text-[#0AC8B9]" />
            <div className="text-sm font-medium">
              正在拉取国服七大区海克斯大乱斗真实数据（3,585 万局样本）...
            </div>
            <p className="text-xs text-slate-500">
              首次启动会自动缓存到本地，后续打开与局内悬浮窗 0ms 秒级响应
            </p>
          </div>
        ) : error || !overview ? (
          <div className="hextech-panel rounded-2xl p-10 text-center space-y-4">
            <p className="text-rose-400 font-medium">{error || '数据加载异常'}</p>
            <button
              type="button"
              onClick={() => loadOverview(true, band)}
              className="px-4 py-2 rounded-xl bg-[#0AC8B9] text-[#070B14] text-sm font-semibold hover:bg-[#22dfd0] transition cursor-pointer"
            >
              重试拉取数据
            </button>
          </div>
        ) : (
          <>
            <LcuBanner
              lcu={lcu}
              lcuConfig={lcuConfig}
              championsById={championsById}
              selectedChampionId={selectedChampionId}
              onSelectChampion={handleSelectChampion}
              onOpenCompare={(id) => handleOpenCompare(id)}
              onToggleDemo={handleToggleDemo}
              onSaveLcuConfig={handleSaveLcuConfig}
              demoLoading={demoLoading}
            />

            <OcrOverlayPanel
              ocr={ocr}
              activeChampion={activeOcrChampion}
              onStartAuto={async () => {
                const st = await startOcrAuto({
                  championId: activeOcrChampion?.id || selectedChampionId,
                  band,
                });
                setOcr(st);
              }}
              onStopAuto={async () => {
                const st = await stopOcrAuto(true);
                setOcr(st);
              }}
              onScanOnce={async () => {
                const res = await scanOcrOnce(activeOcrChampion?.id || selectedChampionId);
                setOcr(res.status);
                return res.message;
              }}
              onTestPreview={async () => {
                const res = await testOcrOverlay(activeOcrChampion?.id || selectedChampionId, band);
                setOcr(res.status);
              }}
              onToggleShopOverlay={async (enabled) => {
                setOcr(await setShopOverlay(enabled));
              }}
              onTestShopPreview={async () => {
                const res = await testShopOverlay(lcu?.myChampionId || selectedChampionId, band);
                setOcr(res.status);
              }}
              onToggleChampSelectOverlay={async (enabled) => {
                const st = await setChampSelectOverlay(enabled);
                setOcr(st);
              }}
              onTestChampSelectPreview={async () => {
                const res = await testChampSelectOverlay(band);
                setOcr(res.status);
              }}
              onClearOverlay={async () => {
                const st = await clearOcrOverlay();
                setOcr(st);
              }}
              onSyncToCompare={(champId, augIds) => handleOpenCompare(champId, augIds)}
            />

            {view === 'tierlist' && (
              <ChampionTierList
                champions={overview.champions}
                onSelectChampion={handleSelectChampion}
                onOpenCompare={(id) => handleOpenCompare(id)}
                searchInputRef={searchInputRef}
              />
            )}

            {view === 'champion' && (
              <ChampionDetailView
                championId={selectedChampionId}
                band={band}
                allChampions={overview.champions}
                onBack={() => setView('tierlist')}
                onSelectChampion={handleSelectChampion}
                onOpenCompare={handleOpenCompare}
              />
            )}

            {view === 'compare' && (
              <AugmentComparator
                champions={overview.champions}
                allAugments={overview.augments}
                band={band}
                initialChampionId={compareChampionId || selectedChampionId}
                initialAugmentIds={comparePresetAugs}
                onSelectChampionDetail={handleSelectChampion}
              />
            )}

            {view === 'augments' && (
              <AugmentEncyclopedia
                augments={overview.augments}
                categories={overview.categories}
                onSelectChampion={handleSelectChampion}
              />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-slate-800/70 py-4 px-4 text-center text-xs text-slate-500">
        海克斯大乱斗助手 · 国服数据源自{' '}
        <a
          href="https://github.com/czgreat/aramhex-data"
          target="_blank"
          rel="noreferrer"
          className="text-[#C8AA6E] hover:underline"
        >
          czgreat/aramhex-data
        </a>{' '}
        (CC BY-NC 4.0) · 图标与中文资料源自 Riot DataDragon / CommunityDragon &amp; OP.GG
      </footer>
    </div>
  );
}
