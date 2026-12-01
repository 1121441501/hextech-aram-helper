import { useState } from 'react';
import type { RarityKey } from '../types';
import { rarityStyle } from '../utils/format';

interface AugmentIconProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  rarity: RarityKey | string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-6 h-6 rounded',
  sm: 'w-8 h-8 rounded-md',
  md: 'w-11 h-11 rounded-lg',
  lg: 'w-14 h-14 rounded-xl',
};

export function AugmentIcon({
  src,
  fallbackSrc,
  alt,
  rarity,
  size = 'md',
  className = '',
}: AugmentIconProps) {
  const [imgSrc, setImgSrc] = useState(src || fallbackSrc || '');
  const style = rarityStyle(rarity);

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-[#0B111E] ${SIZE_MAP[size]} ${style.ring} ${className}`}
    >
      {imgSrc ? (
        <img
          src={imgSrc}
          alt={alt}
          loading="lazy"
          className="w-full h-full object-cover"
          onError={() => {
            if (fallbackSrc && imgSrc !== fallbackSrc) {
              setImgSrc(fallbackSrc);
            } else {
              setImgSrc('');
            }
          }}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400 font-bold">
          HEX
        </div>
      )}
    </div>
  );
}
