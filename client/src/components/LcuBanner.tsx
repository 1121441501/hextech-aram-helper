import { useState } from 'react';
import {
  Dices,
  FolderCog,
  Radio,
  Scale,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { ChampionSummary, LcuConfig, LcuStatus } from '../types';
import { formatPct, tierBadgeClass, winRateColorClass } from '../utils/format';

interface LcuBannerProps {
  lcu: LcuStatus | null;
  lcuConfig: LcuConfig | null;
  championsById: Map<number, ChampionSummary>;
  selectedChampionId: number | null;
  onSelectChampion: (id: number) => void;
  onOpenCompare: (championId: number) => void;
  onToggleDemo: (enabled: boolean) => void;
  onSaveLcuConfig: (payload: { lolPath?: string; enabled?: boolean }) => Promise<void>;
  demoLoading: boolean;
}

const SOURCE_LABELS: Record<string, string> = {
  lockfile: '国服/WeGame lockfile · 免管理员',
  uxlog: '国服/WeGame 日志 · 免管理员',
  process: '进程参数连接',
  liveclient: '局内实时接口 (2999)',
  demo: '演示模式',
};

export function LcuBanner({
  lcu,
  lcuConfig,
  championsById,
  selectedChampionId,
  onSelectChampion,
  onOpenCompare,
  onToggleDemo,
  onSaveLcuConfig,
  demoLoading,
}: LcuBannerProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pathInput, setPathInput] = useState(lcuConfig?.lolPath || '');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');

  const myChamp = lcu?.myChampionId ? championsById.get(lcu.myChampionId) : null;
  const resolveChampions = (ids?: number[]) =>
    (ids ?? []).map((id) => championsById.get(id)).filter((c): c is ChampionSummary => Boolean(c));
  const personalChamps = resolveChampions(lcu?.personalChampionIds);
  const bestPersonalRate = personalChamps.length > 1
    ? Math.max(...personalChamps.map((champ) => champ.winRate))
    : null;
  const benchChamps = resolveChampions(lcu?.benchChampionIds).sort((a, b) => b.winRate - a.winRate);

  const bestBench = benchChamps[0] || null;
  const shouldSwapHint = Boolean(
    myChamp && bestBench && bestBench.winRate - myChamp.winRate >= 0.025
  );

  const isLcuEnabled = lcuConfig?.enabled !== false;
  const sourceBadge = lcu?.connectionSource ? SOURCE_LABELS[lcu.connectionSource] : '';

  const handleOpenSettings = () => {
    setPathInput(lcuConfig?.lolPath || '');
    setSaveMsg('');
    setSettingsOpen((o) => !o);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMsg('');
    try {
      await onSaveLcuConfig({ lolPath: pathInput });
      setSaveMsg('已保存并重新扫描国服 lockfile');
    } catch {
      setSaveMsg('保存失败，请检查路径');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async () => {
    setSaving(true);
    try {
      await onSaveLcuConfig({ enabled: !isLcuEnabled });
    } finally {
      setSaving(false);
    }
  };

  const renderChampion = (champ: ChampionSummary, highlight: boolean) => (
    <button
      key={champ.id}
      type="button"
      onClick={() => onSelectChampion(champ.id)}
      className={`shrink-0 flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition cursor-pointer ${
        champ.id === selectedChampionId
          ? 'bg-[#C8AA6E]/20 border-[#C8AA6E]/70'
          : highlight
          ? 'bg-emerald-500/10 border-emerald-400/40 hover:bg-emerald-500/15'
          : 'bg-[#090F1D]/80 border-slate-700/70 hover:border-[#C8AA6E]/45'
      }`}
    >
      <img src={champ.icon} alt={champ.name} className="w-8 h-8 rounded-lg" />
      <div className="text-left">
        <div className="flex items-center gap-1">
          <span className="text-xs font-semibold text-[#F0E6D2]">{champ.name}</span>
          <span className={`text-[10px] px-1 rounded ${tierBadgeClass(champ.tier)}`}>
            {champ.tier}
          </span>
        </div>
        <div className={`text-[11px] ${winRateColorClass(champ.winRate)}`}>
          {formatPct(champ.winRate)}
        </div>
      </div>
    </button>
  );

  return (
    <div className="hextech-panel rounded-2xl p-3.5 sm:p-4 mb-3.5 transition-all">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex items-center justify-center w-9 h-9 rounded-xl border shrink-0 ${
              lcu?.connected
                ? lcu.demoMode
                  ? 'bg-fuchsia-500/15 border-fuchsia-400/40 text-fuchsia-300'
                  : 'bg-[#0AC8B9]/15 border-[#0AC8B9]/40 text-[#0AC8B9]'
                : 'bg-slate-800/70 border-slate-700/70 text-slate-400'
            }`}
          >
            {lcu?.connected ? (
              lcu.demoMode ? (
                <Sparkles className="w-4 h-4" />
              ) : (
                <Wifi className="w-4 h-4" />
              )
            ) : (
              <WifiOff className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-[#F0E6D2]">
                LOL 客户端自动识别（国服 WeGame 免管理员）
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border ${
                  lcu?.connected
                    ? lcu.demoMode
                      ? 'bg-fuchsia-500/15 border-fuchsia-400/35 text-fuchsia-200'
                      : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                    : 'bg-slate-800/80 border-slate-700 text-slate-400'
                }`}
              >
                <Radio className={`w-3 h-3 ${lcu?.connected ? 'animate-pulse' : ''}`} />
                {lcu?.phaseLabel || '正在检测客户端...'}
              </span>
              {sourceBadge && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#0AC8B9]/10 text-[#0AC8B9] border border-[#0AC8B9]/30">
                  {sourceBadge}
                </span>
              )}
              {lcu?.summonerName && (
                <span className="text-xs text-[#C8AA6E]/90 truncate max-w-[180px]">
                  {lcu.summonerName}
                </span>
              )}
            </div>
            {!lcu?.connected && isLcuEnabled && (
              <p className="text-xs text-slate-400 mt-0.5">
                已开启国服 WeGame 常见目录与注册表 lockfile 自动扫描（纯只读接口，无需管理员权限）。如未自动识别可点右侧设置安装路径。
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleOpenSettings}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
              settingsOpen
                ? 'bg-[#C8AA6E]/20 text-[#F0E6D2] border-[#C8AA6E]/60'
                : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:border-[#C8AA6E]/50'
            }`}
          >
            <FolderCog className="w-3.5 h-3.5 text-[#C8AA6E]" />
            国服路径 / 开关
          </button>

          {lcu?.demoMode ? (
            <>
              <button
                type="button"
                disabled={demoLoading}
                onClick={() => onToggleDemo(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0AC8B9]/15 text-[#0AC8B9] border border-[#0AC8B9]/35 hover:bg-[#0AC8B9]/25 transition cursor-pointer disabled:opacity-50"
              >
                <Dices className="w-3.5 h-3.5" />
                重随骰子池
              </button>
              <button
                type="button"
                disabled={demoLoading}
                onClick={() => onToggleDemo(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/80 text-slate-300 border border-slate-700 hover:bg-slate-700/80 transition cursor-pointer"
              >
                退出演示
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={demoLoading}
              onClick={() => onToggleDemo(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#C8AA6E]/15 text-[#F0E6D2] border border-[#C8AA6E]/35 hover:bg-[#C8AA6E]/25 transition cursor-pointer disabled:opacity-50"
            >
              <Dices className="w-3.5 h-3.5 text-[#C8AA6E]" />
              模拟选人演示
            </button>
          )}
        </div>
      </div>

      {/* Collapsible WeGame / CN Path & Pure Lookup Mode Settings */}
      {settingsOpen && (
        <div className="mt-3 pt-3 border-t border-[#C8AA6E]/15 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-8 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="可选：粘贴国服英雄联盟目录，如 D:\WeGameApps\英雄联盟"
              className="flex-1 px-3 py-1.5 rounded-lg bg-[#080D18] border border-slate-700 text-xs text-[#F0E6D2] placeholder:text-slate-500 focus:outline-none focus:border-[#0AC8B9]"
            />
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0AC8B9] text-[#070B14] hover:bg-[#22dfd0] transition cursor-pointer disabled:opacity-50 shrink-0"
            >
              保存并扫描
            </button>
          </div>
          <div className="lg:col-span-4 flex items-center justify-between sm:justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleToggleEnabled}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                isLcuEnabled
                  ? 'bg-emerald-500/12 text-emerald-300 border-emerald-400/35 hover:bg-emerald-500/20'
                  : 'bg-amber-500/15 text-amber-200 border-amber-400/40 hover:bg-amber-500/25'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {isLcuEnabled ? '已开启只读客户端连接（点此切换纯查表）' : '纯查表模式中（点击恢复连接）'}
            </button>
          </div>
          {(saveMsg || lcuConfig?.detectedLockfile) && (
            <div className="lg:col-span-12 text-[11px] text-slate-400 flex flex-wrap gap-3">
              {saveMsg && <span className="text-[#0AC8B9]">{saveMsg}</span>}
              {lcuConfig?.detectedLockfile && (
                <span>已自动定位 lockfile：{lcuConfig.detectedLockfile}</span>
              )}
            </div>
          )}
        </div>
      )}

      {(myChamp || personalChamps.length > 0 || benchChamps.length > 0) && (
        <div className="mt-3.5 pt-3.5 border-t border-[#C8AA6E]/15 grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-center">
          {myChamp && (
            <div className="lg:col-span-4 flex items-center justify-between gap-3 bg-[#090F1D]/90 border border-[#0AC8B9]/35 rounded-xl p-2.5">
              <button
                type="button"
                onClick={() => onSelectChampion(myChamp.id)}
                className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer group"
              >
                <div className="relative shrink-0">
                  <img
                    src={myChamp.icon}
                    alt={myChamp.name}
                    className="w-11 h-11 rounded-lg border border-[#0AC8B9]/60"
                  />
                  <span
                    className={`absolute -bottom-1 -right-1 text-[10px] px-1 rounded ${tierBadgeClass(
                      myChamp.tier
                    )}`}
                  >
                    {myChamp.tier}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[#0AC8B9] font-medium">当前已选英雄</div>
                  <div className="text-sm font-bold text-[#F0E6D2] truncate group-hover:text-[#0AC8B9] transition">
                    {myChamp.name}
                    <span className="text-xs font-normal text-slate-400 ml-1">{myChamp.title}</span>
                  </div>
                  <div className="text-xs text-slate-300">
                    胜率{' '}
                    <span className={winRateColorClass(myChamp.winRate)}>
                      {formatPct(myChamp.winRate)}
                    </span>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onOpenCompare(myChamp.id)}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0AC8B9] text-[#070B14] hover:bg-[#22dfd0] transition cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
                三选一
              </button>
            </div>
          )}

          {personalChamps.length > 0 && (
            <div className={myChamp ? 'lg:col-span-8' : 'lg:col-span-12'}>
              <div className="mb-1.5 text-xs font-medium text-[#0AC8B9]">我的可选英雄</div>
              <div className="flex flex-wrap items-center gap-2">
                {personalChamps.map((champ) => renderChampion(champ, champ.winRate === bestPersonalRate))}
              </div>
            </div>
          )}

          {benchChamps.length > 0 && (
            <div className={myChamp && personalChamps.length === 0 ? 'lg:col-span-8' : 'lg:col-span-12'}>
              <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1">
                <span className="text-xs font-medium text-[#C8AA6E]">
                  骰子池备战席英雄（已按海克斯大乱斗胜率从高到低排序）
                </span>
                {shouldSwapHint && bestBench && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
                    建议换选：{bestBench.name}（+
                    {((bestBench.winRate - (myChamp?.winRate || 0)) * 100).toFixed(1)}%）
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {benchChamps.map((champ, idx) => renderChampion(champ, idx === 0))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
