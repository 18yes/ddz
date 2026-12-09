import React, { useEffect, useState } from 'react';
import { ASSET_MANIFEST_V2 } from '../assets/manifest.v2';

interface AtlasFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CardAtlasData {
  meta: {
    w: number;
    h: number;
    gpuSafeMax: number;
  };
  frames: Record<string, AtlasFrame>;
}

const DEFAULT_META = { w: 1980, h: 1896, gpuSafeMax: 2048 };
const atlasPromiseCache = new Map<string, Promise<CardAtlasData | null>>();

function getAtlasData(jsonUrl: string): Promise<CardAtlasData | null> {
  const existing = atlasPromiseCache.get(jsonUrl);
  if (existing) return existing;
  const p = fetch(jsonUrl)
    .then((r) => (r.ok ? (r.json() as Promise<CardAtlasData>) : null))
    .catch(() => null);
  atlasPromiseCache.set(jsonUrl, p);
  return p;
}

function getFallbackFrame(cardId: number): AtlasFrame {
  const safe = Math.max(0, Math.min(53, Math.floor(cardId)));
  const col = safe % 9;
  const row = Math.floor(safe / 9);
  return {
    x: 2 + col * 220,
    y: 2 + row * 316,
    w: 216,
    h: 312,
  };
}

export interface CardAtlasSpriteProps {
  cardId: number;
  elderlyMode?: boolean;
  width?: number;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}

/**
 * GPU 安全重排合图扑克牌渲染器
 * - 默认使用 cards_atlas.png (1980×1896 <= 2048 GPU Safe)
 * - 开启适老模式后无缝切换为 WCAG AAA 适老大字号四色合图 cards_atlas_elderly.png
 */
export const CardAtlasSprite: React.FC<CardAtlasSpriteProps> = ({
  cardId,
  elderlyMode = false,
  width = 86,
  selected = false,
  disabled = false,
  onClick,
  className = '',
}) => {
  const atlasUrl = elderlyMode
    ? ASSET_MANIFEST_V2.cards.elderlyAtlasImage
    : ASSET_MANIFEST_V2.cards.atlasImage;
  const jsonUrl = elderlyMode
    ? ASSET_MANIFEST_V2.cards.elderlyAtlasJson
    : ASSET_MANIFEST_V2.cards.atlasJson;

  const [atlas, setAtlas] = useState<CardAtlasData | null>(null);

  useEffect(() => {
    let active = true;
    void getAtlasData(jsonUrl).then((data) => {
      if (active && data) setAtlas(data);
    });
    return () => {
      active = false;
    };
  }, [jsonUrl]);

  const safeId = Math.max(0, Math.min(53, Math.floor(cardId)));
  const key = `card_${String(safeId).padStart(2, '0')}`;
  const frame = atlas?.frames?.[key] ?? getFallbackFrame(safeId);
  const meta = atlas?.meta ?? DEFAULT_META;

  const scale = width / frame.w;
  const height = Math.round(frame.h * scale);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || !onClick}
      aria-label={`扑克牌 ${key}`}
      className={[
        'relative shrink-0 rounded-lg transition-transform duration-150 focus:outline-none',
        onClick ? 'cursor-pointer hover:-translate-y-1.5' : 'cursor-default',
        selected ? '-translate-y-5 ring-2 ring-amber-400 shadow-[0_12px_24px_rgba(251,191,36,0.45)]' : 'shadow-[0_6px_16px_rgba(0,0,0,0.45)]',
        className,
      ].join(' ')}
      style={{
        width: `${width}px`,
        height: `${height}px`,
        backgroundImage: `url(${atlasUrl})`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${meta.w * scale}px ${meta.h * scale}px`,
        backgroundPosition: `-${frame.x * scale}px -${frame.y * scale}px`,
      }}
    />
  );
};
