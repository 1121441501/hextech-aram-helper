import { useState } from 'react';
import {
  Crown,
  Eye,
  EyeOff,
  Loader2,
  Play,
  ScanSearch,
  Scale,
  ShoppingBag,
  Square,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { ChampionSummary, OcrStatus } from '../types';
import {
  formatLift,
  formatPct,
  liftColorClass,
  rarityStyle,
  winRateColorClass,
} from '../utils/format';

interface OcrOverlayPanelProps {
  ocr: OcrStatus | null;
  activeChampion: ChampionSummary | undefined;
  onStartAuto: () => Promise<void>;
  onStopAuto: () => Promise<void>;
  onScanOnce: () => Promise<string | void>;
  onTestPreview: () => Promise<void>;
  onToggleShopOverlay: (enabled: boolean) => Promise<void>;
  onTestShopPreview: () => Promise<void>;
  onToggleChampSelectOverlay: (enabled: boolean) => Promise<void>;
  onTestChampSelectPreview: () => Promise<void>;
  onClearOverlay: () => Promise<void>;
  onSyncToCompare: (champId: number, augIds: number[]) => void;
}

export function OcrOverlayPanel({
  ocr,
  activeChampion,
  onStartAuto,
  onStopAuto,
  onScanOnce,
  onTestPreview,
  onToggleShopOverlay,
  onTestShopPreview,
  onToggleChampSelectOverlay,
  onTestChampSelectPreview,
  onClearOverlay,
  onSyncToCompare,
}: OcrOverlayPanelProps) {
  const [busyAction, setBusyAction] = useState('');
  const [feedback, setFeedback] = useState('');

  const runAction = async (key: string, fn: () => Promise<string | void>, okMsg?: string) => {
    setBusyAction(key);
    setFeedback('');
    try {
      const msg = await fn();
      if (typeof msg === 'string' && msg) setFeedback(msg);
      else if (okMsg) setFeedback(okMsg);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusyAction('');
    }
  };

  const detected = ocr?.detectedCards || [];
  const autoRunning = Boolean(ocr?.autoRunning);
  const csOverlayEnabled = ocr?.champSelectOverlayEnabled !== false;
  const shopEnabled = ocr?.shopOverlayEnabled !== false;

  return (
    <div className="hextech-panel rounded-2xl p-3.5 sm:p-4 mb-5 border-[#0AC8B9]/25">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
              autoRunning
                ? 'bg-[#0AC8B9]/20 border-[#0AC8B9]/60 text-[#0AC8B9] shadow-[0_0_14px_rgba(10,200,185,0.28)]'
                : 'bg-slate-800/75 border-slate-700/80 text-[#C8AA6E]'
            }`}
          >
            <ScanSearch className={`w-4 h-4 ${autoRunning ? 'animate-pulse' : ''}`} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-[#F0E6D2]">
                实时 OCR · 海克斯与商店推荐
              </span>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full border ${
                  autoRunning
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
                    : 'bg-slate-800/80 text-slate-400 border-slate-700'
                }`}
              >
                {autoRunning
                  ? `实时监控中${ocr?.lastScanMs ? ` · ${ocr.lastScanMs}ms/帧` : ''}`
                  : '未开启自动扫描'}
              </span>
              {activeChampion && (
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-[#080D18] border border-slate-700 text-slate-300">
                  <img src={activeChampion.icon} alt="" className="w-3.5 h-3.5 rounded-sm" />
                  按「{activeChampion.name}」计算胜率
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              纯桌面截图 + 原生中文 OCR（无内存注入、无游戏钩子），自动在海克斯卡片上方显示胜率并高亮最高胜率项。
              <span className="text-[#C8AA6E] ml-1">
                快捷键：F8 扫一次 · F9 开关自动 · F10 隐藏浮窗（游戏请设为“无边框”模式）
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {autoRunning ? (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => runAction('stop', onStopAuto, '已关闭实时 OCR 与悬浮窗')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/20 text-rose-200 border border-rose-500/45 hover:bg-rose-500/30 transition cursor-pointer disabled:opacity-50"
            >
              {busyAction === 'stop' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              停止实时识别
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                runAction('start', onStartAuto, '实时 OCR 已启动！局内刷出海克斯将自动浮窗高亮')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0AC8B9] text-[#070B14] hover:bg-[#22dfd0] transition cursor-pointer disabled:opacity-50 shadow-[0_0_14px_rgba(10,200,185,0.28)]"
            >
              {busyAction === 'start' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              启动实时 OCR 悬浮窗
            </button>
          )}

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => runAction('scan', onScanOnce)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#080D18] text-slate-200 border border-slate-700 hover:border-[#0AC8B9]/60 hover:text-[#0AC8B9] transition cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'scan' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ScanSearch className="w-3.5 h-3.5" />
            )}
            立即扫一次 (F8)
          </button>

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              runAction(
                'preview',
                onTestPreview,
                '已在你的桌面弹出 10 秒局内海克斯悬浮窗预览（鼠标穿透，按 F10 可提前关闭）'
              )
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-fuchsia-500/15 text-fuchsia-200 border border-fuchsia-400/40 hover:bg-fuchsia-500/25 transition cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'preview' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            预览局内浮窗
          </button>

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              runAction(
                'cs-toggle',
                () => onToggleChampSelectOverlay(!csOverlayEnabled),
                !csOverlayEnabled
                  ? '已开启选人界面 T 度悬浮窗（进入选人阶段自动贴靠客户端显示）'
                  : '已关闭选人界面 T 度悬浮窗'
              )
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer disabled:opacity-50 ${
              csOverlayEnabled
                ? 'bg-[#C8AA6E]/15 text-[#F0E6D2] border-[#C8AA6E]/50 hover:bg-[#C8AA6E]/25'
                : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="进入大乱斗选人阶段时，自动在客户端旁显示当前英雄、我的可选英雄、备战席与队友的 T 度和胜率"
          >
            <Trophy className={`w-3.5 h-3.5 ${csOverlayEnabled ? 'text-[#F5C518]' : ''}`} />
            选人T度浮窗：{csOverlayEnabled ? '开' : '关'}
          </button>

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              runAction(
                'cs-preview',
                onTestChampSelectPreview,
                '已在桌面右上角弹出 10 秒选人界面 T 度悬浮窗预览（按 F10 可立即关闭）'
              )
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-200 border border-amber-400/40 hover:bg-amber-500/25 transition cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'cs-preview' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            预览选人浮窗
          </button>

          {(detected.length > 0 || ocr?.champSelectOverlayVisible || ocr?.shopOverlayVisible) && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => runAction('clear', onClearOverlay)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 transition cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
              隐藏浮窗
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 pt-3 border-t border-slate-800 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            role="switch"
            aria-label="商店浮窗"
            aria-checked={shopEnabled}
            disabled={!ocr || Boolean(busyAction)}
            onClick={() =>
              runAction(
                'shop-toggle',
                () => onToggleShopOverlay(!shopEnabled),
                shopEnabled
                  ? '已关闭商店浮窗，海克斯识别设置保持不变'
                  : autoRunning
                  ? '已开启商店浮窗，打开游戏商店即可查看推荐'
                  : '已开启商店浮窗，启动实时 OCR 后生效'
              )
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer disabled:opacity-50 ${
              shopEnabled
                ? 'bg-[#0AC8B9]/15 text-[#61E2D8] border-[#0AC8B9]/45 hover:bg-[#0AC8B9]/25'
                : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            商店浮窗 · {shopEnabled ? '开' : '关'}
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              runAction('shop-preview', onTestShopPreview, '商店浮窗预览持续 10 秒，按 F10 可提前关闭')
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#080D18] text-slate-200 border border-slate-700 hover:border-[#0AC8B9]/60 hover:text-[#0AC8B9] transition cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'shop-preview' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            预览商店浮窗
          </button>
        </div>
        <p className="flex-1 min-w-[min(100%,18rem)] text-xs leading-relaxed text-slate-400">
          启动实时 OCR 后，打开商店就会显示推荐三件套，无需额外按键。胜率标在鞋子图标旁，找不到图标时按鞋名列出。
        </p>
      </div>

      {(feedback || ocr?.lastError) && (
        <div className="mt-2 text-xs text-[#0AC8B9]">
          {ocr?.lastError ? (
            <span className="text-rose-400">OCR 提示：{ocr.lastError}</span>
          ) : (
            feedback
          )}
        </div>
      )}

      {detected.length > 0 && (
        <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-[#F0E6D2] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#0AC8B9]" />
              {ocr?.isPreview
                ? '悬浮窗预览数据（已同步显示在桌面）'
                : '实时 OCR 识别结果（已同步高亮在游戏上方）'}
            </span>
            {activeChampion && (
              <button
                type="button"
                onClick={() =>
                  onSyncToCompare(
                    activeChampion.id,
                    detected.map((d) => d.id)
                  )
                }
                className="inline-flex items-center gap-1 text-xs text-[#0AC8B9] hover:underline cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
                打开三选一完整对比
              </button>
            )}
          </div>

          <div
            className={`grid grid-cols-1 gap-2.5 ${
              detected.length >= 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
            }`}
          >
            {detected.map((card) => {
              const rs = rarityStyle(card.rarity);
              return (
                <div
                  key={card.id}
                  className={`rounded-xl p-2.5 border flex items-center justify-between gap-2 ${
                    card.isBest
                      ? 'bg-[#0c2630] border-[#0AC8B9] shadow-[0_0_16px_rgba(10,200,185,0.2)]'
                      : card.verdict.includes('陷阱')
                      ? 'bg-rose-950/25 border-rose-500/40'
                      : 'bg-[#080D18]/85 border-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {card.isBest && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#0AC8B9] text-[#070B14]">
                          <Crown className="w-3 h-3" />
                          推荐
                        </span>
                      )}
                      <span className={`text-[10px] px-1 rounded ${rs.badge}`}>
                        {card.rarityLabel}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#F0E6D2] truncate mt-1">
                      {card.name}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-sm font-bold ${winRateColorClass(card.winRate)}`}>
                      {formatPct(card.winRate)}
                    </div>
                    <div className={`text-[11px] ${liftColorClass(card.lift)}`}>
                      {formatLift(card.lift)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
