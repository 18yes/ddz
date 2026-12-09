import { ASSET_MANIFEST_V2 } from '../assets/manifest.v2';

export type VoiceRole = 'll_m' | 'll_f' | 'fm_m' | 'fm_f';

export type RoleVoiceEvent =
  | 'airplane'
  | 'bomb'
  | 'call_landlord'
  | 'defeat'
  | 'double'
  | 'grab_landlord'
  | 'last_one'
  | 'last_two'
  | 'no_call'
  | 'no_double'
  | 'no_grab'
  | 'pair_straight'
  | 'pass_1'
  | 'pass_2'
  | 'rocket'
  | 'spring'
  | 'straight'
  | 'super_double'
  | 'triple_plus'
  | 'urge'
  | 'victory';

export type CardVoiceKey =
  | 'card_3'
  | 'card_4'
  | 'card_5'
  | 'card_6'
  | 'card_7'
  | 'card_8'
  | 'card_9'
  | 'card_10'
  | 'card_j'
  | 'card_q'
  | 'card_k'
  | 'card_a'
  | 'card_2'
  | 'card_sjoker'
  | 'card_bjoker'
  | 'pair_3'
  | 'pair_5'
  | 'pair_7'
  | 'pair_10'
  | 'pair_a'
  | 'pair_2'
  | 'triple'
  | 'triple_1'
  | 'triple_2'
  | 'four_2'
  | 'four_2pair';

export type SysVoiceKey =
  | 'sys_ai_joined'
  | 'sys_elderly_on'
  | 'sys_friend_fair'
  | 'sys_notary_locked'
  | 'sys_notary_verified'
  | 'sys_shield_active';

export type BgmState = 'lobby' | 'classic' | 'endgame' | 'highStakes' | 'practice';

export type SfxSingleKey = Exclude<
  keyof typeof ASSET_MANIFEST_V2.audio.sfx,
  'cardSelectPool' | 'cardSlapPool'
>;

export interface AudioBusConfigV2 {
  version: string;
  sampleRate: number;
  buses: {
    voice: {
      targetLufs: number;
      truePeakDb: number;
      duckBgmDb: number;
      attackMs: number;
      releaseMs: number;
    };
    sfx: {
      targetLufs: number;
      bombLufs: number;
      duckBgmOnBombDb: number;
      pitchJitterPct: number;
      roundRobinPool: number;
    };
    bgm: {
      targetLufs: number;
      crossfadeMs: number;
      states: string[];
    };
  };
  iosWechatResumeEvents: string[];
}

export interface AudioBusVolumes {
  master: number;
  voice: number;
  sfx: number;
  bgm: number;
}

export interface AudioTelemetry {
  contextState: AudioContextState | 'uninitialized';
  bgmState: BgmState | null;
  muted: boolean;
  duckDb: number;
  cachedBuffers: number;
  volumes: AudioBusVolumes;
}

const DEFAULT_BUS_CONFIG: AudioBusConfigV2 = {
  version: '2.0.0',
  sampleRate: 48000,
  buses: {
    voice: {
      targetLufs: -14.0,
      truePeakDb: -1.0,
      duckBgmDb: -6.0,
      attackMs: 30,
      releaseMs: 350,
    },
    sfx: {
      targetLufs: -14.5,
      bombLufs: -12.0,
      duckBgmOnBombDb: -9.0,
      pitchJitterPct: 4,
      roundRobinPool: 3,
    },
    bgm: {
      targetLufs: -18.0,
      crossfadeMs: 1200,
      states: ['lobby', 'classic', 'endgame', 'high_stakes', 'practice'],
    },
  },
  iosWechatResumeEvents: ['visibilitychange', 'pageshow', 'pointerdown', 'touchstart'],
};

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

interface ActiveBgmTrack {
  state: BgmState;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * 《欢乐斗地主 2.0》三总线音频引擎 (AudioEngineV2)
 * - 严格从 ASSET_MANIFEST_V2 读取真实配音、物理 SFX 与五态 BGM，零系统朗读 / 零蜂鸣占位
 * - 独立 voice / sfx / bgm 三条 GainNode 总线 + True-Peak 保护压限器
 * - iOS Safari / 微信浏览器自动唤醒
 * - Round-Robin 3 变体 + ±4% 音高微调
 * - 语音 -6dB 自动闪避 & 炸弹/王炸 -9dB 强闪避
 * - 五态自适应 BGM 1200ms 交叉淡入淡出
 */
export class AudioEngineV2 {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private bgmDuckGain: GainNode | null = null;

  private config: AudioBusConfigV2 = DEFAULT_BUS_CONFIG;
  private configLoaded = false;
  private configPromise: Promise<AudioBusConfigV2> | null = null;

  private bufferCache = new Map<string, AudioBuffer>();
  private inflightLoads = new Map<string, Promise<AudioBuffer | null>>();

  private activeBgm: ActiveBgmTrack | null = null;
  private currentBgmState: BgmState | null = null;
  private pendingBgmState: BgmState | null = null;
  private bgmTransitionToken = 0;

  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeVoiceReleaseTimer: number | null = null;
  private activeDuckReleaseTimer: number | null = null;
  private currentDuckDb = 0;

  private selectPoolIdx = 0;
  private slapPoolIdx = 0;

  private muted = false;
  private volumes: AudioBusVolumes = {
    master: 0.9,
    voice: 1.0,
    sfx: 0.92,
    bgm: 0.42,
  };

  private resumeListenersAttached = false;
  private listeners = new Set<() => void>();

  public async init(): Promise<void> {
    await this.loadBusConfig();
    this.ensureContext();
    this.attachResumeEvents();
    await this.resumeContext();
  }

  public async loadBusConfig(): Promise<AudioBusConfigV2> {
    if (this.configLoaded) return this.config;
    if (!this.configPromise) {
      this.configPromise = fetch(ASSET_MANIFEST_V2.audio.busConfig)
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const parsed = (await res.json()) as AudioBusConfigV2;
          this.config = parsed;
          this.configLoaded = true;
          this.attachResumeEvents();
          return parsed;
        })
        .catch(() => {
          this.configLoaded = true;
          return this.config;
        });
    }
    return this.configPromise;
  }

  public getBusConfig(): AudioBusConfigV2 {
    return this.config;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  public getTelemetry(): AudioTelemetry {
    return {
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      bgmState: this.currentBgmState,
      muted: this.muted,
      duckDb: this.currentDuckDb,
      cachedBuffers: this.bufferCache.size,
      volumes: { ...this.volumes },
    };
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return null;

    const ctx = new AudioCtxCtor({
      sampleRate: this.config.sampleRate || 48000,
    });

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = this.config.buses.voice.truePeakDb ?? -1.0;
    compressor.knee.value = 6;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.12;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.volumes.master;

    const voiceBus = ctx.createGain();
    voiceBus.gain.value = this.volumes.voice;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.volumes.sfx;

    const bgmDuckGain = ctx.createGain();
    bgmDuckGain.gain.value = 1.0;

    const bgmBus = ctx.createGain();
    bgmBus.gain.value = this.volumes.bgm;

    voiceBus.connect(masterGain);
    sfxBus.connect(masterGain);
    bgmDuckGain.connect(bgmBus);
    bgmBus.connect(masterGain);

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.voiceBus = voiceBus;
    this.sfxBus = sfxBus;
    this.bgmBus = bgmBus;
    this.bgmDuckGain = bgmDuckGain;

    this.attachResumeEvents();
    this.emit();
    return ctx;
  }

  private handleResumeTrigger = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    void this.resumeContext();
  };

  private attachResumeEvents(): void {
    if (this.resumeListenersAttached || typeof window === 'undefined') return;
    this.resumeListenersAttached = true;

    const events = this.config.iosWechatResumeEvents?.length
      ? this.config.iosWechatResumeEvents
      : ['visibilitychange', 'pageshow', 'pointerdown', 'touchstart'];

    for (const evt of events) {
      if (evt === 'visibilitychange') {
        document.addEventListener(evt, this.handleResumeTrigger, { passive: true });
      } else {
        window.addEventListener(evt, this.handleResumeTrigger, { passive: true });
      }
    }

    // WeChat JSBridge auto-unlock hook if present
    document.addEventListener('WeixinJSBridgeReady', this.handleResumeTrigger, false);
  }

  public async resumeContext(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    if (ctx.state === 'running' && this.pendingBgmState) {
      const target = this.pendingBgmState;
      this.pendingBgmState = null;
      void this.setBgmState(target);
    }
    this.emit();
    return ctx.state === 'running';
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volumes.master, this.ctx.currentTime, 0.02);
    }
    this.emit();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setBusVolume(bus: keyof AudioBusVolumes, value: number): void {
    const clamped = Math.max(0, Math.min(1.5, value));
    this.volumes[bus] = clamped;
    if (!this.ctx) {
      this.emit();
      return;
    }
    const now = this.ctx.currentTime;
    if (bus === 'master' && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : clamped, now, 0.02);
    } else if (bus === 'voice' && this.voiceBus) {
      this.voiceBus.gain.setTargetAtTime(clamped, now, 0.02);
    } else if (bus === 'sfx' && this.sfxBus) {
      this.sfxBus.gain.setTargetAtTime(clamped, now, 0.02);
    } else if (bus === 'bgm' && this.bgmBus) {
      this.bgmBus.gain.setTargetAtTime(clamped, now, 0.03);
    }
    this.emit();
  }

  private async loadBuffer(url: string): Promise<AudioBuffer | null> {
    const existing = this.bufferCache.get(url);
    if (existing) return existing;

    const inflight = this.inflightLoads.get(url);
    if (inflight) return inflight;

    const ctx = this.ensureContext();
    if (!ctx) return null;

    const promise = fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to fetch audio ${url}: ${res.status}`);
        const arrayBuf = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        this.bufferCache.set(url, decoded);
        this.emit();
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.inflightLoads.delete(url);
      });

    this.inflightLoads.set(url, promise);
    return promise;
  }

  public async preloadCoreAssets(): Promise<void> {
    await this.loadBusConfig();
    const urls: string[] = [
      ...ASSET_MANIFEST_V2.audio.sfx.cardSelectPool,
      ...ASSET_MANIFEST_V2.audio.sfx.cardSlapPool,
      ASSET_MANIFEST_V2.audio.sfx.cardSlapHeavy,
      ASSET_MANIFEST_V2.audio.sfx.bomb,
      ASSET_MANIFEST_V2.audio.sfx.rocket,
      ASSET_MANIFEST_V2.audio.sfx.pass,
      ASSET_MANIFEST_V2.audio.sfx.callBtn,
    ];
    await Promise.allSettled(urls.map((u) => this.loadBuffer(u)));
  }

  /**
   * 对 BGM 总线执行精准增益闪避（支持语音 -6dB 与炸弹/王炸 -9dB）
   */
  public duckBgm(duckDb: number, holdMs: number, releaseMs?: number): void {
    const ctx = this.ctx;
    const duckGain = this.bgmDuckGain;
    if (!ctx || !duckGain) return;

    const targetDb = Math.min(0, duckDb);
    // Keep strongest duck if already ducked deeper
    const appliedDb = Math.min(this.currentDuckDb, targetDb);
    this.currentDuckDb = appliedDb;

    const attackSec = (this.config.buses.voice.attackMs ?? 30) / 1000;
    const relSec = (releaseMs ?? this.config.buses.voice.releaseMs ?? 350) / 1000;
    const now = ctx.currentTime;

    duckGain.gain.cancelScheduledValues(now);
    duckGain.gain.setValueAtTime(duckGain.gain.value, now);
    duckGain.gain.linearRampToValueAtTime(dbToLinear(appliedDb), now + attackSec);

    if (this.activeDuckReleaseTimer !== null) {
      window.clearTimeout(this.activeDuckReleaseTimer);
    }

    this.activeDuckReleaseTimer = window.setTimeout(() => {
      if (!this.ctx || !this.bgmDuckGain) return;
      const t = this.ctx.currentTime;
      this.bgmDuckGain.gain.cancelScheduledValues(t);
      this.bgmDuckGain.gain.setValueAtTime(this.bgmDuckGain.gain.value, t);
      this.bgmDuckGain.gain.linearRampToValueAtTime(1.0, t + relSec);
      this.currentDuckDb = 0;
      this.activeDuckReleaseTimer = null;
      this.emit();
    }, Math.max(80, holdMs));

    this.emit();
  }

  private async playOnVoiceBus(url: string, interrupt = true): Promise<void> {
    await this.loadBusConfig();
    const ok = await this.resumeContext();
    if (!ok || !this.ctx || !this.voiceBus) return;

    const buffer = await this.loadBuffer(url);
    if (!buffer || !this.ctx || !this.voiceBus) return;

    if (interrupt && this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // already stopped
      }
      this.activeVoiceSource = null;
    }

    if (this.activeVoiceReleaseTimer !== null) {
      window.clearTimeout(this.activeVoiceReleaseTimer);
      this.activeVoiceReleaseTimer = null;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.voiceBus);

    const durationMs = Math.ceil(buffer.duration * 1000);
    this.duckBgm(
      this.config.buses.voice.duckBgmDb ?? -6.0,
      durationMs,
      this.config.buses.voice.releaseMs ?? 350,
    );

    src.onended = () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
      }
    };

    this.activeVoiceSource = src;
    src.start(0);
  }

  /**
   * 播放四角色（ll_m / ll_f / fm_m / fm_f）21 种情感牌局语音
   */
  public playRoleVoice(role: VoiceRole, event: RoleVoiceEvent): Promise<void> {
    const url = ASSET_MANIFEST_V2.audio.voiceByRole(role, event);
    return this.playOnVoiceBus(url, true);
  }

  /**
   * 播放 26 种单张/对子/三带/四带报点语音
   */
  public playCardVoice(cardKey: CardVoiceKey): Promise<void> {
    const url = ASSET_MANIFEST_V2.audio.voiceCard(cardKey);
    return this.playOnVoiceBus(url, true);
  }

  /**
   * 播放 6 种 2.0 系统播报语音
   */
  public playSysVoice(sysKey: SysVoiceKey): Promise<void> {
    const url = ASSET_MANIFEST_V2.audio.voiceSys(sysKey);
    return this.playOnVoiceBus(url, false);
  }

  private getJitteredRate(): number {
    const pct = (this.config.buses.sfx.pitchJitterPct ?? 4) / 100;
    const offset = (Math.random() * 2 - 1) * pct;
    return 1 + offset;
  }

  public async playSfxByUrl(
    url: string,
    options?: { jitter?: boolean; gain?: number; duckBgmDb?: number; duckHoldMs?: number; duckReleaseMs?: number },
  ): Promise<void> {
    await this.loadBusConfig();
    const ok = await this.resumeContext();
    if (!ok || !this.ctx || !this.sfxBus) return;

    const buffer = await this.loadBuffer(url);
    if (!buffer || !this.ctx || !this.sfxBus) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (options?.jitter) {
      src.playbackRate.value = this.getJitteredRate();
    }

    const nodeGain = this.ctx.createGain();
    nodeGain.gain.value = options?.gain ?? 1.0;

    src.connect(nodeGain);
    nodeGain.connect(this.sfxBus);

    if (typeof options?.duckBgmDb === 'number' && options.duckBgmDb < 0) {
      this.duckBgm(
        options.duckBgmDb,
        options.duckHoldMs ?? Math.min(900, Math.ceil(buffer.duration * 1000)),
        options.duckReleaseMs ?? 400,
      );
    }

    src.start(0);
  }

  /**
   * 3 变体 Round-Robin + ±4% 随机音高微调选牌音效
   */
  public playCardSelect(): Promise<void> {
    const pool = ASSET_MANIFEST_V2.audio.sfx.cardSelectPool;
    const url = pool[this.selectPoolIdx % pool.length];
    this.selectPoolIdx = (this.selectPoolIdx + 1) % pool.length;
    return this.playSfxByUrl(url, { jitter: true, gain: 0.9 });
  }

  /**
   * 3 变体 Round-Robin + ±4% 随机音高微调拍牌音效（支持重拍变体）
   */
  public playCardSlap(heavy = false): Promise<void> {
    if (heavy) {
      return this.playSfxByUrl(ASSET_MANIFEST_V2.audio.sfx.cardSlapHeavy, {
        jitter: true,
        gain: 1.08,
      });
    }
    const pool = ASSET_MANIFEST_V2.audio.sfx.cardSlapPool;
    const url = pool[this.slapPoolIdx % pool.length];
    this.slapPoolIdx = (this.slapPoolIdx + 1) % pool.length;
    return this.playSfxByUrl(url, { jitter: true, gain: 1.0 });
  }

  /**
   * 播放物理分层 SFX；炸弹/王炸自动触发 -9dB BGM 强闪避
   */
  public playSfx(key: SfxSingleKey): Promise<void> {
    const url = ASSET_MANIFEST_V2.audio.sfx[key];
    const isHeavyImpact = key === 'bomb' || key === 'rocket';
    return this.playSfxByUrl(url, {
      jitter: key === 'cardDeal' || key === 'cardShuffle',
      gain: isHeavyImpact ? 1.15 : 1.0,
      duckBgmDb: isHeavyImpact ? (this.config.buses.sfx.duckBgmOnBombDb ?? -9.0) : undefined,
      duckHoldMs: isHeavyImpact ? 950 : undefined,
      duckReleaseMs: isHeavyImpact ? 450 : undefined,
    });
  }

  /**
   * 五态自适应 BGM 切换（1200ms 交叉淡入淡出）
   */
  public async setBgmState(state: BgmState): Promise<void> {
    await this.loadBusConfig();
    if (this.currentBgmState === state && this.activeBgm) return;

    const ctx = this.ensureContext();
    if (!ctx || !this.bgmDuckGain) {
      this.pendingBgmState = state;
      return;
    }

    if (ctx.state === 'suspended') {
      this.pendingBgmState = state;
      this.currentBgmState = state;
      this.emit();
      return;
    }

    const token = ++this.bgmTransitionToken;
    const url = ASSET_MANIFEST_V2.audio.bgmStates[state];
    const buffer = await this.loadBuffer(url);
    if (!buffer || token !== this.bgmTransitionToken || !this.ctx || !this.bgmDuckGain) return;

    const fadeSec = (this.config.buses.bgm.crossfadeMs ?? 1200) / 1000;
    const now = this.ctx.currentTime;

    // Fade out outgoing track
    const prev = this.activeBgm;
    if (prev) {
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
      prev.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      window.setTimeout(() => {
        try {
          prev.source.stop();
          prev.source.disconnect();
          prev.gain.disconnect();
        } catch {
          // ignore
        }
      }, Math.ceil(fadeSec * 1000) + 80);
    }

    // Fade in incoming loop
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const trackGain = this.ctx.createGain();
    trackGain.gain.setValueAtTime(0.0001, now);
    trackGain.gain.linearRampToValueAtTime(1.0, now + fadeSec);

    src.connect(trackGain);
    trackGain.connect(this.bgmDuckGain);
    src.start(0);

    this.activeBgm = { state, source: src, gain: trackGain };
    this.currentBgmState = state;
    this.emit();
  }

  public stopBgm(fadeMs = 500): void {
    this.bgmTransitionToken++;
    this.pendingBgmState = null;
    if (!this.activeBgm || !this.ctx) {
      this.currentBgmState = null;
      this.emit();
      return;
    }
    const prev = this.activeBgm;
    this.activeBgm = null;
    this.currentBgmState = null;
    const now = this.ctx.currentTime;
    const fadeSec = fadeMs / 1000;
    prev.gain.gain.cancelScheduledValues(now);
    prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
    prev.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    window.setTimeout(() => {
      try {
        prev.source.stop();
        prev.source.disconnect();
        prev.gain.disconnect();
      } catch {
        // ignore
      }
    }, fadeMs + 60);
    this.emit();
  }

  /**
   * 播放胜/负结算 Stinger，同时短暂压低 BGM
   */
  public async playStinger(result: 'victory' | 'defeat'): Promise<void> {
    const url =
      result === 'victory'
        ? ASSET_MANIFEST_V2.audio.bgmStates.stingerVictory
        : ASSET_MANIFEST_V2.audio.bgmStates.stingerDefeat;
    await this.playSfxByUrl(url, {
      gain: 1.05,
      duckBgmDb: -9.0,
      duckHoldMs: 2200,
      duckReleaseMs: 600,
    });
  }
}

export const audioEngineV2 = new AudioEngineV2();
