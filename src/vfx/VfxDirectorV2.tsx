import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ASSET_MANIFEST_V2 } from '../assets/manifest.v2';
import { audioEngineV2 } from '../audio/AudioEngineV2';

export type VfxComboKey =
  | 'BOMB'
  | 'ROCKET'
  | 'AIRPLANE'
  | 'STRAIGHT'
  | 'PAIR_STRAIGHT'
  | 'SPRING'
  | 'ANTI_SPRING'
  | 'NOTARY_SWEEP';

export type SeatId = 'self' | 'left' | 'right';
export type CharacterMood = 'default' | 'smug' | 'bombed';

export interface VfxTriggerPayload {
  combo: VfxComboKey;
  actorSeat?: SeatId;
  label?: string;
  skipSfx?: boolean;
}

export interface VfxTimelineCombo {
  spriteSheet: string;
  frames: number;
  cols: number;
  rows: number;
  fps: number;
  durationMs: number;
  impactMs: number;
  shake: {
    amplitudePx: number;
    periodMs: number;
    decayMs: number;
  };
  flash?: {
    alpha: number;
    durationMs: number;
  };
  bgmDuckDb: number;
  bgmDuckReleaseMs: number;
  sfx: string;
  particles: string[];
}

export interface VfxTimelineConfigV2 {
  version: string;
  safeAreaBottomPct: number;
  elderlyReducedMotion: {
    maxShakePx: number;
    disableFlash: boolean;
    speedMultiplier: number;
  };
  combos: Record<string, VfxTimelineCombo>;
}

interface VfxSpritesAtlasConfig {
  grid: {
    cols: number;
    rows: number;
    frameW: number;
    frameH: number;
    sheetW: number;
    sheetH: number;
  };
}

interface ActiveParticle {
  img: HTMLImageElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vRot: number;
  lifeMs: number;
  maxLifeMs: number;
  gravity: number;
  isRing?: boolean;
}

interface ActiveEffect {
  id: number;
  combo: VfxComboKey;
  config: VfxTimelineCombo;
  spriteImg: HTMLImageElement | null;
  particleImgs: HTMLImageElement[];
  startedAt: number;
  impactFired: boolean;
  actorSeat?: SeatId;
  label?: string;
  skipSfx?: boolean;
  particles: ActiveParticle[];
}

export interface VfxDirectorHandle {
  trigger: (payload: VfxTriggerPayload) => void;
  clear: () => void;
}

export interface VfxDirectorV2Props {
  elderlyReducedMotion?: boolean;
  onShake?: (offset: { x: number; y: number }) => void;
  onMoodChange?: (moods: Partial<Record<SeatId, CharacterMood>>) => void;
}

const DEFAULT_ATLAS: VfxSpritesAtlasConfig = {
  grid: {
    cols: 4,
    rows: 2,
    frameW: 512,
    frameH: 512,
    sheetW: 2048,
    sheetH: 1024,
  },
};

const EXTENDED_FALLBACK_COMBOS: Record<VfxComboKey, VfxTimelineCombo> = {
  BOMB: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.bomb,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 18,
    durationMs: 1350,
    impactMs: 160,
    shake: { amplitudePx: 14, periodMs: 45, decayMs: 400 },
    flash: { alpha: 0.42, durationMs: 110 },
    bgmDuckDb: -9,
    bgmDuckReleaseMs: 400,
    sfx: ASSET_MANIFEST_V2.audio.sfx.bomb,
    particles: [
      '/assets/vfx/particles/pt_shockwave.png',
      '/assets/vfx/particles/pt_ember.png',
      '/assets/vfx/particles/pt_spark.png',
    ],
  },
  ROCKET: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.rocket,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 16,
    durationMs: 1850,
    impactMs: 320,
    shake: { amplitudePx: 20, periodMs: 40, decayMs: 560 },
    flash: { alpha: 0.55, durationMs: 140 },
    bgmDuckDb: -9,
    bgmDuckReleaseMs: 500,
    sfx: ASSET_MANIFEST_V2.audio.sfx.rocket,
    particles: [
      '/assets/vfx/particles/pt_shockwave.png',
      '/assets/vfx/particles/pt_lightning.png',
      '/assets/vfx/particles/pt_ember.png',
    ],
  },
  AIRPLANE: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.airplane,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 18,
    durationMs: 1300,
    impactMs: 180,
    shake: { amplitudePx: 6, periodMs: 60, decayMs: 280 },
    bgmDuckDb: -6,
    bgmDuckReleaseMs: 350,
    sfx: ASSET_MANIFEST_V2.audio.sfx.airplane,
    particles: ['/assets/vfx/particles/pt_trail.png', '/assets/vfx/particles/pt_spark.png'],
  },
  STRAIGHT: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.straight,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 18,
    durationMs: 1050,
    impactMs: 120,
    shake: { amplitudePx: 3, periodMs: 70, decayMs: 180 },
    bgmDuckDb: -3,
    bgmDuckReleaseMs: 260,
    sfx: ASSET_MANIFEST_V2.audio.sfx.cardSlapHeavy,
    particles: ['/assets/vfx/particles/pt_trail.png', '/assets/vfx/particles/pt_spark.png'],
  },
  PAIR_STRAIGHT: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.pairStraight,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 18,
    durationMs: 1150,
    impactMs: 140,
    shake: { amplitudePx: 4, periodMs: 65, decayMs: 220 },
    bgmDuckDb: -4,
    bgmDuckReleaseMs: 280,
    sfx: ASSET_MANIFEST_V2.audio.sfx.cardSlapHeavy,
    particles: ['/assets/vfx/particles/pt_halo.png', '/assets/vfx/particles/pt_spark.png'],
  },
  SPRING: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.spring,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 16,
    durationMs: 1500,
    impactMs: 120,
    shake: { amplitudePx: 5, periodMs: 70, decayMs: 240 },
    bgmDuckDb: -6,
    bgmDuckReleaseMs: 400,
    sfx: ASSET_MANIFEST_V2.audio.sfx.spring,
    particles: ['/assets/vfx/particles/pt_petal.png', '/assets/vfx/particles/pt_halo.png'],
  },
  ANTI_SPRING: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.antiSpring,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 16,
    durationMs: 1500,
    impactMs: 140,
    shake: { amplitudePx: 7, periodMs: 55, decayMs: 300 },
    bgmDuckDb: -6,
    bgmDuckReleaseMs: 400,
    sfx: ASSET_MANIFEST_V2.audio.sfx.antiSpring,
    particles: ['/assets/vfx/particles/pt_lightning.png', '/assets/vfx/particles/pt_petal.png'],
  },
  NOTARY_SWEEP: {
    spriteSheet: ASSET_MANIFEST_V2.vfx.sprites.notarySweep,
    frames: 8,
    cols: 4,
    rows: 2,
    fps: 20,
    durationMs: 850,
    impactMs: 80,
    shake: { amplitudePx: 0, periodMs: 0, decayMs: 0 },
    bgmDuckDb: -3,
    bgmDuckReleaseMs: 250,
    sfx: ASSET_MANIFEST_V2.audio.sfx.notaryVerified,
    particles: ['/assets/vfx/particles/pt_shield_glow.png'],
  },
};

const COMBO_LABELS: Record<VfxComboKey, string> = {
  BOMB: '炸弹 · ×2',
  ROCKET: '王炸 · 天崩地裂',
  AIRPLANE: '飞机带翅膀',
  STRAIGHT: '顺子连击',
  PAIR_STRAIGHT: '连对压制',
  SPRING: '春天 · ×2',
  ANTI_SPRING: '反春天 · ×2',
  NOTARY_SWEEP: '密码学公证已验证',
};

const imageCache = new Map<string, HTMLImageElement>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function spawnParticles(
  combo: VfxComboKey,
  imgs: HTMLImageElement[],
  cx: number,
  cy: number,
  reduced: boolean,
): ActiveParticle[] {
  if (imgs.length === 0) return [];
  const count = reduced
    ? 10
    : combo === 'ROCKET'
      ? 34
      : combo === 'BOMB'
        ? 26
        : combo === 'SPRING' || combo === 'ANTI_SPRING'
          ? 24
          : 16;

  const list: ActiveParticle[] = [];
  for (let i = 0; i < count; i++) {
    const img = imgs[i % imgs.length];
    const isRing = img.src.includes('shockwave') || img.src.includes('halo') || img.src.includes('shield_glow');

    if (isRing && i < 2) {
      list.push({
        img,
        x: cx,
        y: cy,
        vx: 0,
        vy: 0,
        size: 90 + i * 50,
        rotation: 0,
        vRot: (i === 0 ? 1 : -1) * 0.4,
        lifeMs: 0,
        maxLifeMs: 520 + i * 180,
        gravity: 0,
        isRing: true,
      });
      continue;
    }

    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const speed =
      combo === 'SPRING'
        ? 90 + Math.random() * 180
        : combo === 'NOTARY_SWEEP'
          ? 60 + Math.random() * 140
          : 160 + Math.random() * 340;

    list.push({
      img,
      x: cx + (Math.random() - 0.5) * 32,
      y: cy + (Math.random() - 0.5) * 24,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (combo === 'SPRING' ? 80 : 40),
      size: 24 + Math.random() * 36,
      rotation: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 7,
      lifeMs: 0,
      maxLifeMs: 650 + Math.random() * 500,
      gravity: combo === 'SPRING' ? 140 : 320,
    });
  }
  return list;
}

/**
 * 《欢乐斗地主 2.0》时间轴多帧 VFX 导演 (VfxDirectorV2)
 * - 读取 vfx_timeline.v2.json 与 vfx_sprites_atlas.json (4×2, 2048×1024)
 * - requestAnimationFrame 驱动 8 帧透明序列帧 + Canvas 粒子爆发
 * - 严格以 impactMs 为锚点对齐：震屏、全屏闪光、BGM 闪避、角色情绪切换（1.8s 自动恢复 default）
 * - 严格遵守 safeAreaBottomPct: 32（永不遮挡底部手牌）与适老减动效参数（maxShakePx: 3, disableFlash: true）
 */
export const VfxDirectorV2 = React.forwardRef<VfxDirectorHandle, VfxDirectorV2Props>(
  function VfxDirectorV2({ elderlyReducedMotion = false, onShake, onMoodChange }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const timelineRef = useRef<VfxTimelineConfigV2>({
      version: '2.0.0',
      safeAreaBottomPct: 32,
      elderlyReducedMotion: {
        maxShakePx: 3,
        disableFlash: true,
        speedMultiplier: 0.85,
      },
      combos: EXTENDED_FALLBACK_COMBOS,
    });
    const atlasRef = useRef<VfxSpritesAtlasConfig>(DEFAULT_ATLAS);

    const activeEffectsRef = useRef<ActiveEffect[]>([]);
    const effectIdRef = useRef(0);
    const rafRef = useRef<number | null>(null);
    const lastFrameTsRef = useRef<number>(0);
    const moodResetTimerRef = useRef<number | null>(null);

    const [safeAreaBottomPct, setSafeAreaBottomPct] = useState(32);
    const [flashAlpha, setFlashAlpha] = useState(0);
    const [activeBanner, setActiveBanner] = useState<{ text: string; combo: VfxComboKey } | null>(null);

    const reducedRef = useRef(elderlyReducedMotion);
    reducedRef.current = elderlyReducedMotion;

    const onShakeRef = useRef(onShake);
    onShakeRef.current = onShake;

    const onMoodChangeRef = useRef(onMoodChange);
    onMoodChangeRef.current = onMoodChange;

    // Load vfx_timeline.v2.json & vfx_sprites_atlas.json
    useEffect(() => {
      let cancelled = false;
      Promise.all([
        fetch(ASSET_MANIFEST_V2.vfx.timelineV2)
          .then((r) => (r.ok ? (r.json() as Promise<VfxTimelineConfigV2>) : null))
          .catch(() => null),
        fetch(ASSET_MANIFEST_V2.vfx.spritesAtlasJson)
          .then((r) => (r.ok ? (r.json() as Promise<VfxSpritesAtlasConfig>) : null))
          .catch(() => null),
      ]).then(([timeline, atlas]) => {
        if (cancelled) return;
        if (timeline) {
          timelineRef.current = {
            ...timeline,
            combos: {
              ...EXTENDED_FALLBACK_COMBOS,
              ...timeline.combos,
            },
          };
          setSafeAreaBottomPct(timeline.safeAreaBottomPct ?? 32);
        }
        if (atlas?.grid) {
          atlasRef.current = atlas;
        }
      });

      return () => {
        cancelled = true;
      };
    }, []);

    const scheduleMoodReaction = (combo: VfxComboKey, actorSeat?: SeatId) => {
      if (!onMoodChangeRef.current || !actorSeat) return;
      const isBombLike = combo === 'BOMB' || combo === 'ROCKET' || combo === 'AIRPLANE' || combo === 'SPRING' || combo === 'ANTI_SPRING';
      if (!isBombLike) return;

      const allSeats: SeatId[] = ['self', 'left', 'right'];
      const nextMoods: Partial<Record<SeatId, CharacterMood>> = {};
      for (const s of allSeats) {
        nextMoods[s] = s === actorSeat ? 'smug' : 'bombed';
      }
      onMoodChangeRef.current(nextMoods);

      if (moodResetTimerRef.current !== null) {
        window.clearTimeout(moodResetTimerRef.current);
      }
      moodResetTimerRef.current = window.setTimeout(() => {
        onMoodChangeRef.current?.({
          self: 'default',
          left: 'default',
          right: 'default',
        });
        moodResetTimerRef.current = null;
      }, 1800);
    };

    const ensureLoopRunning = () => {
      if (rafRef.current !== null) return;
      lastFrameTsRef.current = performance.now();

      const step = (now: number) => {
        const dtSec = Math.min(0.05, Math.max(0.001, (now - lastFrameTsRef.current) / 1000));
        lastFrameTsRef.current = now;

        const canvas = canvasRef.current;
        const effects = activeEffectsRef.current;

        if (!canvas || effects.length === 0) {
          if (canvas) {
            const ctx = canvas.getContext('2d');
            ctx?.clearRect(0, 0, canvas.width, canvas.height);
          }
          onShakeRef.current?.({ x: 0, y: 0 });
          setFlashAlpha(0);
          setActiveBanner(null);
          rafRef.current = null;
          return;
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.round(rect.width * dpr));
        const targetH = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          rafRef.current = requestAnimationFrame(step);
          return;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);

        const reduced = reducedRef.current;
        const reducedCfg = timelineRef.current.elderlyReducedMotion;
        const speedMult = reduced ? (reducedCfg.speedMultiplier ?? 0.85) : 1.0;

        let shakeX = 0;
        let shakeY = 0;
        let maxFlash = 0;

        const remaining: ActiveEffect[] = [];

        for (const fx of effects) {
          const elapsedMs = (now - fx.startedAt) * speedMult;
          const cfg = fx.config;

          if (elapsedMs >= cfg.durationMs) {
            continue;
          }

          // Strict impactMs anchor: triggers SFX, BGM ducking, particles, and character mood reaction
          if (!fx.impactFired && elapsedMs >= cfg.impactMs) {
            fx.impactFired = true;
            if (!fx.skipSfx && cfg.sfx) {
              void audioEngineV2.playSfxByUrl(cfg.sfx, {
                gain: fx.combo === 'ROCKET' || fx.combo === 'BOMB' ? 1.15 : 1.0,
              });
            }
            if (cfg.bgmDuckDb < 0) {
              audioEngineV2.duckBgm(
                cfg.bgmDuckDb,
                Math.max(300, cfg.durationMs - cfg.impactMs),
                cfg.bgmDuckReleaseMs,
              );
            }
            scheduleMoodReaction(fx.combo, fx.actorSeat);
            fx.particles = spawnParticles(
              fx.combo,
              fx.particleImgs,
              rect.width * 0.5,
              rect.height * 0.48,
              reduced,
            );
          }

          // Impact-anchored screen shake
          if (elapsedMs >= cfg.impactMs && cfg.shake.amplitudePx > 0 && cfg.shake.decayMs > 0) {
            const sinceImpact = elapsedMs - cfg.impactMs;
            if (sinceImpact < cfg.shake.decayMs) {
              const decay = 1 - sinceImpact / cfg.shake.decayMs;
              const rawAmp = cfg.shake.amplitudePx * decay * decay;
              const amp = reduced ? Math.min(rawAmp, reducedCfg.maxShakePx ?? 3) : rawAmp;
              const period = Math.max(20, cfg.shake.periodMs || 45);
              const phase = (sinceImpact / period) * Math.PI * 2;
              shakeX += Math.sin(phase) * amp;
              shakeY += Math.cos(phase * 1.37) * amp * 0.72;
            }
          }

          // Impact-anchored full-screen flash (strictly disabled in elderly reduced motion mode)
          if (
            !reduced &&
            !(reduced && reducedCfg.disableFlash) &&
            cfg.flash &&
            elapsedMs >= cfg.impactMs
          ) {
            const sinceImpact = elapsedMs - cfg.impactMs;
            if (sinceImpact < cfg.flash.durationMs) {
              const k = 1 - sinceImpact / cfg.flash.durationMs;
              maxFlash = Math.max(maxFlash, cfg.flash.alpha * k);
            }
          }

          // Draw 4x2 sprite sheet frame
          if (fx.spriteImg && fx.spriteImg.naturalWidth > 0) {
            const cols = cfg.cols || atlasRef.current.grid.cols || 4;
            const rows = cfg.rows || atlasRef.current.grid.rows || 2;
            const totalFrames = cfg.frames || cols * rows;
            const frameW = fx.spriteImg.naturalWidth / cols;
            const frameH = fx.spriteImg.naturalHeight / rows;

            const frameFloat = (elapsedMs / 1000) * cfg.fps;
            const frameIdx = Math.min(totalFrames - 1, Math.max(0, Math.floor(frameFloat)));
            const col = frameIdx % cols;
            const row = Math.floor(frameIdx / cols);

            // Fade out smoothly in the last 18% of duration
            const progress = elapsedMs / cfg.durationMs;
            const alpha = progress > 0.82 ? Math.max(0, (1 - progress) / 0.18) : 1;

            const baseSize = Math.min(rect.width * 0.62, rect.height * 0.82, 460);
            const scaleBoost =
              fx.combo === 'ROCKET' ? 1.12 : fx.combo === 'BOMB' ? 1.06 : 0.96;
            const drawSize = baseSize * scaleBoost;

            let dx = rect.width * 0.5 - drawSize * 0.5;
            let dy = rect.height * 0.48 - drawSize * 0.5;

            if (fx.combo === 'AIRPLANE') {
              dx += (progress - 0.5) * rect.width * 0.45;
              dy += (0.5 - progress) * rect.height * 0.22;
            } else if (fx.combo === 'STRAIGHT') {
              dx += (progress - 0.5) * rect.width * 0.3;
            }

            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.drawImage(
              fx.spriteImg,
              col * frameW,
              row * frameH,
              frameW,
              frameH,
              dx,
              dy,
              drawSize,
              drawSize,
            );
            ctx.restore();
          }

          // Update & draw Canvas particles
          for (const p of fx.particles) {
            p.lifeMs += dtSec * 1000 * speedMult;
            if (p.lifeMs >= p.maxLifeMs) continue;
            const t = p.lifeMs / p.maxLifeMs;

            if (p.isRing) {
              const radius = p.size + t * 280;
              ctx.save();
              ctx.globalAlpha = Math.max(0, (1 - t) * 0.85);
              ctx.translate(p.x, p.y);
              ctx.rotate(p.rotation + t * p.vRot);
              ctx.drawImage(p.img, -radius * 0.5, -radius * 0.5, radius, radius);
              ctx.restore();
            } else {
              p.vy += p.gravity * dtSec;
              p.x += p.vx * dtSec;
              p.y += p.vy * dtSec;
              p.rotation += p.vRot * dtSec;

              ctx.save();
              ctx.globalAlpha = Math.max(0, 1 - t);
              ctx.translate(p.x, p.y);
              ctx.rotate(p.rotation);
              const s = p.size * (1 - t * 0.35);
              ctx.drawImage(p.img, -s * 0.5, -s * 0.5, s, s);
              ctx.restore();
            }
          }

          remaining.push(fx);
        }

        activeEffectsRef.current = remaining;
        onShakeRef.current?.({ x: shakeX, y: shakeY });
        setFlashAlpha(reduced ? 0 : maxFlash);

        if (remaining.length === 0) {
          setActiveBanner(null);
        }

        rafRef.current = requestAnimationFrame(step);
      };

      rafRef.current = requestAnimationFrame(step);
    };

    useImperativeHandle(ref, () => ({
      trigger: ({ combo, actorSeat, label, skipSfx }: VfxTriggerPayload) => {
        const cfg = timelineRef.current.combos[combo] ?? EXTENDED_FALLBACK_COMBOS[combo];
        if (!cfg) return;

        const id = ++effectIdRef.current;
        const effect: ActiveEffect = {
          id,
          combo,
          config: cfg,
          spriteImg: imageCache.get(cfg.spriteSheet) ?? null,
          particleImgs: cfg.particles
            .map((url) => imageCache.get(url))
            .filter((img): img is HTMLImageElement => Boolean(img)),
          startedAt: performance.now(),
          impactFired: false,
          actorSeat,
          label: label ?? COMBO_LABELS[combo],
          skipSfx,
          particles: [],
        };

        // Load sprite sheet & particles if not cached yet
        void loadImage(cfg.spriteSheet).then((img) => {
          if (img) effect.spriteImg = img;
        });
        void Promise.all(cfg.particles.map((u) => loadImage(u))).then((imgs) => {
          effect.particleImgs = imgs.filter((img): img is HTMLImageElement => Boolean(img));
        });

        activeEffectsRef.current.push(effect);
        setActiveBanner({ text: effect.label ?? COMBO_LABELS[combo], combo });
        ensureLoopRunning();
      },
      clear: () => {
        activeEffectsRef.current = [];
        onShakeRef.current?.({ x: 0, y: 0 });
        setFlashAlpha(0);
        setActiveBanner(null);
      },
    }));

    useEffect(() => {
      return () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        if (moodResetTimerRef.current !== null) window.clearTimeout(moodResetTimerRef.current);
      };
    }, []);

    return (
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-40 overflow-hidden"
        style={{ bottom: `${safeAreaBottomPct}%` }}
        aria-hidden="true"
      >
        <canvas ref={canvasRef} className="h-full w-full" />

        {flashAlpha > 0.005 && !elderlyReducedMotion && (
          <div
            className="pointer-events-none fixed inset-0 z-50 bg-amber-100"
            style={{ opacity: flashAlpha }}
          />
        )}

        {activeBanner && (
          <div className="pointer-events-none absolute inset-x-0 top-10 flex justify-center">
            <div className="rounded-full border border-amber-300/60 bg-slate-950/75 px-6 py-2 text-lg font-extrabold tracking-wider text-amber-200 shadow-[0_0_28px_rgba(251,191,36,0.45)] backdrop-blur-md">
              {activeBanner.text}
            </div>
          </div>
        )}
      </div>
    );
  },
);
