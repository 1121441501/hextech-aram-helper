import type { RarityKey } from '../types';

export function formatPct(val: number | undefined | null, digits = 2): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '--';
  return `${(val * 100).toFixed(digits)}%`;
}

export function formatLift(val: number | undefined | null): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '--';
  const pct = (val * 100).toFixed(2);
  return val > 0 ? `+${pct}%` : `${pct}%`;
}

export function formatGames(val: number | undefined | null): string {
  if (!val) return '0';
  if (val >= 10000) return `${(val / 10000).toFixed(1)}万`;
  return val.toLocaleString('zh-CN');
}

export function winRateColorClass(wr: number): string {
  if (wr >= 0.56) return 'text-[#C084FC] font-semibold';
  if (wr >= 0.53) return 'text-[#0AC8B9] font-semibold';
  if (wr >= 0.50) return 'text-[#E2E8F0]';
  if (wr >= 0.47) return 'text-[#F59E0B]';
  return 'text-[#F87171]';
}

export function liftColorClass(lift: number): string {
  if (lift >= 0.03) return 'text-[#34D399] font-semibold';
  if (lift > 0.005) return 'text-[#0AC8B9]';
  if (lift >= -0.005) return 'text-slate-400';
  if (lift >= -0.03) return 'text-[#FBBF24]';
  return 'text-[#F87171] font-semibold';
}

export function tierBadgeClass(tier: string): string {
  switch (tier) {
    case 'OP':
      return 'op-badge font-extrabold shadow-[0_0_12px_rgba(192,132,252,0.45)]';
    case 'T1':
      return 'bg-[#FF5A3C]/20 text-[#FF7B61] border border-[#FF5A3C]/45 font-bold';
    case 'T2':
      return 'bg-[#F5C518]/18 text-[#FACC15] border border-[#F5C518]/40 font-bold';
    case 'T3':
      return 'bg-[#8EC441]/16 text-[#A3E635] border border-[#8EC441]/35 font-semibold';
    case 'T4':
      return 'bg-[#3AA0FF]/15 text-[#60A5FA] border border-[#3AA0FF]/35 font-semibold';
    default:
      return 'bg-slate-700/40 text-slate-400 border border-slate-600/40 font-medium';
  }
}

export function rarityStyle(rarity: RarityKey | string) {
  switch (rarity) {
    case 'kPrismatic':
      return {
        label: '棱彩',
        badge: 'bg-gradient-to-r from-fuchsia-500/25 via-purple-500/25 to-cyan-500/25 text-fuchsia-200 border border-fuchsia-400/50',
        ring: 'ring-1 ring-fuchsia-400/60 shadow-[0_0_12px_rgba(192,132,252,0.3)]',
        card: 'rarity-prismatic-card',
        dot: 'bg-fuchsia-400',
      };
    case 'kGold':
      return {
        label: '黄金',
        badge: 'bg-amber-500/20 text-amber-200 border border-amber-400/50',
        ring: 'ring-1 ring-amber-400/60 shadow-[0_0_10px_rgba(245,197,24,0.22)]',
        card: 'rarity-gold-card',
        dot: 'bg-amber-400',
      };
    default:
      return {
        label: '白银',
        badge: 'bg-slate-400/15 text-slate-200 border border-slate-400/40',
        ring: 'ring-1 ring-slate-300/45',
        card: 'rarity-silver-card',
        dot: 'bg-slate-300',
      };
  }
}

export function skillKeyColor(key: string): string {
  switch (key) {
    case 'Q':
      return 'bg-sky-500/25 text-sky-300 border-sky-400/45';
    case 'W':
      return 'bg-emerald-500/25 text-emerald-300 border-emerald-400/45';
    case 'E':
      return 'bg-amber-500/25 text-amber-300 border-amber-400/45';
    case 'R':
      return 'bg-fuchsia-500/25 text-fuchsia-300 border-fuchsia-400/55';
    default:
      return 'bg-slate-700/40 text-slate-300 border-slate-600/40';
  }
}
