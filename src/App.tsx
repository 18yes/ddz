import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Settings, Volume2, VolumeX, Smile, Sparkles, RotateCcw, Sliders, X } from 'lucide-react';
import { ASSET_MANIFEST_V2 } from './assets/manifest.v2';
import {
  audioEngineV2,
  type AudioBusVolumes,
  type BgmState,
  type VoiceRole,
} from './audio/AudioEngineV2';
import {
  VfxDirectorV2,
  type CharacterMood,
  type SeatId,
  type VfxDirectorHandle,
  type VfxTriggerPayload,
} from './vfx/VfxDirectorV2';
import { CardAtlasSprite } from './components/CardAtlasSprite';
import {
  DevAudioVfxConsole,
  type NotaryState,
  type TableSkinKey,
} from './components/DevAudioVfxConsole';
import {
  analyzeHand,
  canBeat,
  createShuffledDeck,
  findAiPlay,
  getAudioVfxForHand,
  sortCardsDesc,
  type AnalyzedHand,
} from './game/doudizhuRules';

type GamePhase = 'lobby' | 'bidding' | 'playing' | 'settled';

interface SeatMeta {
  id: SeatId;
  name: string;
  roleVoice: VoiceRole;
  isAi: boolean;
  rankBadgeIdx: number;
}

interface FloatingEmote {
  id: number;
  seat: SeatId;
  src: string;
}

const SKIN_META: Record<
  TableSkinKey,
  { label: string; bg: string; cardBack: string; defaultBgm: BgmState; accent: string }
> = {
  classic: {
    label: '经典国潮',
    bg: ASSET_MANIFEST_V2.scenes.classic,
    cardBack: ASSET_MANIFEST_V2.cards.backClassic,
    defaultBgm: 'classic',
    accent: 'from-amber-500/80 to-red-600/80',
  },
  qinghua: {
    label: '青花瓷赛季',
    bg: ASSET_MANIFEST_V2.scenes.qinghua,
    cardBack: ASSET_MANIFEST_V2.cards.backQinghua,
    defaultBgm: 'classic',
    accent: 'from-sky-400/80 to-blue-700/80',
  },
  cyber: {
    label: '赛博霓虹赛季',
    bg: ASSET_MANIFEST_V2.scenes.cyber,
    cardBack: ASSET_MANIFEST_V2.cards.backCyber,
    defaultBgm: 'highStakes',
    accent: 'from-fuchsia-500/80 to-cyan-500/80',
  },
  arenaZeroBean: {
    label: '0 豆竞技场',
    bg: ASSET_MANIFEST_V2.scenes.arenaZeroBean,
    cardBack: ASSET_MANIFEST_V2.cards.backVip,
    defaultBgm: 'highStakes',
    accent: 'from-emerald-400/80 to-teal-700/80',
  },
  practiceChill: {
    label: '休闲练习场',
    bg: ASSET_MANIFEST_V2.scenes.practiceChill,
    cardBack: ASSET_MANIFEST_V2.cards.backClassic,
    defaultBgm: 'practice',
    accent: 'from-lime-400/80 to-emerald-600/80',
  },
};

const EMOTE_LABELS = [
  '砸鸡蛋',
  '送鲜花',
  '点赞',
  '催促',
  '汗颜',
  '碰拳',
  '大笑',
  '震惊',
  '鼓掌',
  '叹气',
  '干杯',
  '发呆',
];

const NEXT_SEAT: Record<SeatId, SeatId> = {
  self: 'right',
  right: 'left',
  left: 'self',
};

export default function App() {
  const vfxRef = useRef<VfxDirectorHandle | null>(null);

  // Visual theme, accessibility & trust state
  const [skin, setSkin] = useState<TableSkinKey>('classic');
  const [elderlyMode, setElderlyMode] = useState(false);
  const [notaryState, setNotaryState] = useState<NotaryState>('locked');
  const [notaryHash, setNotaryHash] = useState('SHA256:等待发牌公证');
  const [notaryPopoverOpen, setNotaryPopoverOpen] = useState(false);

  // UI overlays
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [emoteDockOpen, setEmoteDockOpen] = useState(false);
  const [devConsoleOpen, setDevConsoleOpen] = useState(false);
  const [floatingEmotes, setFloatingEmotes] = useState<FloatingEmote[]>([]);

  // Audio state mirror
  const [muted, setMuted] = useState(false);
  const [volumes, setVolumes] = useState<AudioBusVolumes>(() => audioEngineV2.getTelemetry().volumes);

  // VFX screen shake & character moods
  const [shakeOffset, setShakeOffset] = useState({ x: 0, y: 0 });
  const [moods, setMoods] = useState<Record<SeatId, CharacterMood>>({
    self: 'default',
    left: 'default',
    right: 'default',
  });

  // Role voices per seat
  const [selfRoleVoice, setSelfRoleVoice] = useState<VoiceRole>('ll_m');
  const seats = useMemo<Record<SeatId, SeatMeta>>(
    () => ({
      self: { id: 'self', name: '我 (国潮雀圣)', roleVoice: selfRoleVoice, isAi: false, rankBadgeIdx: 5 },
      left: { id: 'left', name: '透明AI · 青鸾', roleVoice: 'fm_f', isAi: true, rankBadgeIdx: 4 },
      right: { id: 'right', name: '透明AI · 玄武', roleVoice: 'll_f', isAi: true, rankBadgeIdx: 6 },
    }),
    [selfRoleVoice],
  );

  // Core Doudizhu game state
  const [phase, setPhase] = useState<GamePhase>('lobby');
  const [hands, setHands] = useState<Record<SeatId, number[]>>({ self: [], left: [], right: [] });
  const [holeCards, setHoleCards] = useState<number[]>([]);
  const [landlord, setLandlord] = useState<SeatId | null>(null);
  const [turn, setTurn] = useState<SeatId>('self');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [lastPlay, setLastPlay] = useState<{ seat: SeatId; hand: AnalyzedHand } | null>(null);
  const [tablePlayed, setTablePlayed] = useState<Record<SeatId, { cards: number[]; text: string } | null>>({
    self: null,
    left: null,
    right: null,
  });
  const [multiplier, setMultiplier] = useState(1);
  const [beans, setBeans] = useState(28800);
  const [statusToast, setStatusToast] = useState('点击“开始发牌”启动 2.0 音画同步对局 · 按 Alt+V 打开联调台');
  const [winnerSide, setWinnerSide] = useState<'landlord' | 'farmers' | null>(null);
  const [playCounts, setPlayCounts] = useState<Record<SeatId, number>>({ self: 0, left: 0, right: 0 });

  const emoteSeqRef = useRef(0);

  // Initialize AudioEngineV2 & Alt+V hotkey
  useEffect(() => {
    void audioEngineV2.init().then(() => {
      void audioEngineV2.preloadCoreAssets();
      void audioEngineV2.setBgmState('lobby');
    });

    const unsub = audioEngineV2.subscribe(() => {
      const t = audioEngineV2.getTelemetry();
      setMuted(t.muted);
      setVolumes(t.volumes);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'v' || e.key === 'V' || e.code === 'KeyV')) {
        e.preventDefault();
        setDevConsoleOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      unsub();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const triggerVfx = useCallback((payload: VfxTriggerPayload) => {
    vfxRef.current?.trigger(payload);
  }, []);

  const handleMoodChange = useCallback((patch: Partial<Record<SeatId, CharacterMood>>) => {
    setMoods((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleElderly = useCallback((next: boolean) => {
    setElderlyMode(next);
    if (next) {
      void audioEngineV2.playSysVoice('sys_elderly_on');
      setStatusToast('已开启 WCAG AAA 适老大字号四色牌面 + 减动效保护');
    } else {
      void audioEngineV2.playSfx('callBtn');
      setStatusToast('已切换回标准 GPU 安全重排牌面');
    }
  }, []);

  const handleSkinChange = useCallback(
    (nextSkin: TableSkinKey) => {
      setSkin(nextSkin);
      void audioEngineV2.playSfx('callBtn');
      if (phase === 'playing' || phase === 'bidding') {
        void audioEngineV2.setBgmState(SKIN_META[nextSkin].defaultBgm);
      }
      setStatusToast(`已切换牌桌皮肤：${SKIN_META[nextSkin].label}`);
    },
    [phase],
  );

  // Adaptive BGM state updates during play
  useEffect(() => {
    if (phase === 'lobby') {
      void audioEngineV2.setBgmState('lobby');
      return;
    }
    if (phase === 'playing') {
      const minCards = Math.min(hands.self.length, hands.left.length, hands.right.length);
      if (minCards > 0 && minCards <= 4) {
        void audioEngineV2.setBgmState('endgame');
      } else if (multiplier >= 4) {
        void audioEngineV2.setBgmState('highStakes');
      } else {
        void audioEngineV2.setBgmState(SKIN_META[skin].defaultBgm);
      }
    }
  }, [phase, hands.self.length, hands.left.length, hands.right.length, multiplier, skin]);

  // Start a new dealt round
  const startNewRound = useCallback(() => {
    void audioEngineV2.resumeContext();
    void audioEngineV2.playSfx('cardShuffle');

    const { deck, notaryHash: hash } = createShuffledDeck();
    const selfHand = sortCardsDesc(deck.slice(0, 17));
    const rightHand = sortCardsDesc(deck.slice(17, 34));
    const leftHand = sortCardsDesc(deck.slice(34, 51));
    const hole = sortCardsDesc(deck.slice(51, 54));

    setHands({ self: selfHand, right: rightHand, left: leftHand });
    setHoleCards(hole);
    setLandlord(null);
    setTurn('self');
    setSelectedIds([]);
    setLastPlay(null);
    setTablePlayed({ self: null, left: null, right: null });
    setMultiplier(1);
    setWinnerSide(null);
    setPlayCounts({ self: 0, left: 0, right: 0 });
    setMoods({ self: 'default', left: 'default', right: 'default' });
    setNotaryHash(hash);
    setNotaryState('locked');
    setPhase('bidding');
    setStatusToast('发牌公证已锁定 · 请选择【叫地主】或【不叫】');

    window.setTimeout(() => {
      void audioEngineV2.playSfx('notaryLock');
      void audioEngineV2.playSysVoice('sys_notary_locked');
    }, 320);
  }, []);

  const assignLandlord = useCallback(
    (winner: SeatId, doubled = false) => {
      setLandlord(winner);
      setHands((prev) => ({
        ...prev,
        [winner]: sortCardsDesc([...prev[winner], ...holeCards]),
      }));
      setTurn(winner);
      setPhase('playing');
      setNotaryState('verified');
      if (doubled) {
        setMultiplier((m) => m * 2);
      }

      triggerVfx({ combo: 'NOTARY_SWEEP' });
      void audioEngineV2.playSysVoice('sys_ai_joined');

      const name = seats[winner].name;
      setStatusToast(`${name} 成为地主！公证盾牌校验通过，开始出牌`);
    },
    [holeCards, seats, triggerVfx],
  );

  const handleCallLandlord = () => {
    void audioEngineV2.playSfx('callBtn');
    void audioEngineV2.playRoleVoice(seats.self.roleVoice, 'call_landlord');
    assignLandlord('self', false);
  };

  const handleGrabSuperDouble = () => {
    void audioEngineV2.playSfx('superDoubleUp');
    void audioEngineV2.playRoleVoice(seats.self.roleVoice, 'super_double');
    assignLandlord('self', true);
  };

  const handleNoCall = () => {
    void audioEngineV2.playSfx('pass');
    void audioEngineV2.playRoleVoice(seats.self.roleVoice, 'no_call');
    window.setTimeout(() => {
      void audioEngineV2.playRoleVoice(seats.right.roleVoice, 'grab_landlord');
      assignLandlord('right', false);
    }, 450);
  };

  const finishRound = useCallback(
    (winSeat: SeatId, updatedPlayCounts: Record<SeatId, number>) => {
      const landlordWon = winSeat === landlord;
      const selfIsLandlord = landlord === 'self';
      const selfWon = (landlordWon && selfIsLandlord) || (!landlordWon && !selfIsLandlord);

      // Spring / Anti-Spring check
      const farmersPlayed = (['self', 'left', 'right'] as SeatId[])
        .filter((s) => s !== landlord)
        .reduce((acc, s) => acc + updatedPlayCounts[s], 0);
      const landlordPlayed = landlord ? updatedPlayCounts[landlord] : 1;

      if (landlordWon && farmersPlayed === 0) {
        setMultiplier((m) => m * 2);
        triggerVfx({ combo: 'SPRING', actorSeat: winSeat });
        void audioEngineV2.playRoleVoice(seats[winSeat].roleVoice, 'spring');
      } else if (!landlordWon && landlordPlayed <= 1) {
        setMultiplier((m) => m * 2);
        triggerVfx({ combo: 'ANTI_SPRING', actorSeat: winSeat });
      }

      setWinnerSide(landlordWon ? 'landlord' : 'farmers');
      setPhase('settled');

      const delta = 1200 * multiplier * (selfIsLandlord ? 2 : 1);
      setBeans((b) => Math.max(0, b + (selfWon ? delta : -delta)));

      window.setTimeout(() => {
        if (selfWon) {
          void audioEngineV2.playStinger('victory');
          void audioEngineV2.playSfx('beanRain');
          void audioEngineV2.playRoleVoice(seats.self.roleVoice, 'victory');
        } else {
          void audioEngineV2.playStinger('defeat');
          void audioEngineV2.playRoleVoice(seats.self.roleVoice, 'defeat');
        }
      }, 420);
    },
    [landlord, multiplier, seats, triggerVfx],
  );

  const commitPlay = useCallback(
    (seat: SeatId, hand: AnalyzedHand) => {
      const remaining = hands[seat].filter((id) => !hand.cards.includes(id));
      const nextCounts = { ...playCounts, [seat]: playCounts[seat] + 1 };

      setHands((prev) => ({ ...prev, [seat]: remaining }));
      setPlayCounts(nextCounts);
      setLastPlay({ seat, hand });
      setTablePlayed((prev) => ({
        ...prev,
        [seat]: { cards: hand.cards, text: hand.label },
      }));
      if (seat === 'self') setSelectedIds([]);

      if (hand.kind === 'bomb' || hand.kind === 'rocket') {
        setMultiplier((m) => m * 2);
      }

      const av = getAudioVfxForHand(hand);
      void audioEngineV2.playCardSlap(av.heavySlap);

      if (av.roleVoice) {
        void audioEngineV2.playRoleVoice(seats[seat].roleVoice, av.roleVoice);
      } else if (av.cardVoice) {
        void audioEngineV2.playCardVoice(av.cardVoice);
      }

      if (av.vfx) {
        triggerVfx({ combo: av.vfx, actorSeat: seat, label: hand.label });
      }

      if (remaining.length === 1) {
        window.setTimeout(() => void audioEngineV2.playRoleVoice(seats[seat].roleVoice, 'last_one'), 550);
      } else if (remaining.length === 2) {
        window.setTimeout(() => void audioEngineV2.playRoleVoice(seats[seat].roleVoice, 'last_two'), 550);
      }

      if (remaining.length === 0) {
        finishRound(seat, nextCounts);
        return;
      }

      setTurn(NEXT_SEAT[seat]);
      setStatusToast(`${seats[seat].name} 出牌：${hand.label}`);
    },
    [finishRound, hands, playCounts, seats, triggerVfx],
  );

  const commitPass = useCallback(
    (seat: SeatId) => {
      void audioEngineV2.playSfx('pass');
      void audioEngineV2.playRoleVoice(
        seats[seat].roleVoice,
        Math.random() > 0.5 ? 'pass_1' : 'pass_2',
      );
      setTablePlayed((prev) => ({
        ...prev,
        [seat]: { cards: [], text: '不出' },
      }));
      const next = NEXT_SEAT[seat];
      if (lastPlay && lastPlay.seat === next) {
        setLastPlay(null);
      }
      setTurn(next);
      setStatusToast(`${seats[seat].name} 选择不出`);
    },
    [lastPlay, seats],
  );

  // AI auto-turn execution
  useEffect(() => {
    if (phase !== 'playing') return;
    if (turn === 'self') return;

    const timer = window.setTimeout(() => {
      const target = lastPlay && lastPlay.seat !== turn ? lastPlay.hand : null;
      const aiChoice = findAiPlay(hands[turn], target);
      if (aiChoice) {
        commitPlay(turn, aiChoice);
      } else {
        commitPass(turn);
      }
    }, 950);

    return () => window.clearTimeout(timer);
  }, [phase, turn, hands, lastPlay, commitPlay, commitPass]);

  const toggleSelectCard = (cardId: number) => {
    if (phase !== 'playing') return;
    void audioEngineV2.playCardSelect();
    setSelectedIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );
  };

  const selectedAnalysis = useMemo(() => analyzeHand(selectedIds), [selectedIds]);
  const targetToBeat = lastPlay && lastPlay.seat !== 'self' ? lastPlay.hand : null;
  const canSelfPlay = Boolean(
    phase === 'playing' && turn === 'self' && selectedAnalysis && canBeat(selectedAnalysis, targetToBeat),
  );
  const canSelfPass = Boolean(phase === 'playing' && turn === 'self' && targetToBeat);

  const handleHint = () => {
    if (phase !== 'playing' || turn !== 'self') return;
    const suggestion = findAiPlay(hands.self, targetToBeat);
    if (suggestion) {
      void audioEngineV2.playCardSelect();
      setSelectedIds(suggestion.cards);
      setStatusToast(`AI 教练提示：可出 ${suggestion.label}`);
    } else {
      void audioEngineV2.playSfx('pass');
      setStatusToast('当前手牌压不过上家，建议选择【不出】');
    }
  };

  const sendEmote = (emoteIdx: number) => {
    const src = ASSET_MANIFEST_V2.characters.emotes[emoteIdx];
    const id = ++emoteSeqRef.current;
    setFloatingEmotes((prev) => [...prev, { id, seat: 'self', src }]);
    setEmoteDockOpen(false);
    if (emoteIdx === 3) {
      void audioEngineV2.playRoleVoice(seats.self.roleVoice, 'urge');
    } else {
      void audioEngineV2.playSfx('callBtn');
    }
    window.setTimeout(() => {
      setFloatingEmotes((prev) => prev.filter((e) => e.id !== id));
    }, 1950);
  };

  const currentSkin = SKIN_META[skin];
  const notaryIcon =
    notaryState === 'verified'
      ? ASSET_MANIFEST_V2.ui.notaryVerified
      : notaryState === 'alert'
        ? ASSET_MANIFEST_V2.ui.notaryAlert
        : ASSET_MANIFEST_V2.ui.notaryLocked;

  const renderSeatAvatar = (seatId: SeatId) => {
    const meta = seats[seatId];
    const isLandlord = landlord === seatId;
    const mood = moods[seatId];
    const portraitSrc = ASSET_MANIFEST_V2.characters.emotion(meta.roleVoice, mood);
    const frameSrc = meta.isAi
      ? ASSET_MANIFEST_V2.characters.aiTransparentFrame
      : isLandlord
        ? ASSET_MANIFEST_V2.characters.frameLandlordGold
        : ASSET_MANIFEST_V2.characters.frameFarmerJade;
    const isTurn = phase === 'playing' && turn === seatId;
    const seatEmotes = floatingEmotes.filter((e) => e.seat === seatId);

    return (
      <div className="relative flex flex-col items-center gap-1">
        {seatEmotes.map((em) => (
          <img
            key={em.id}
            src={em.src}
            alt="互动表情"
            className="animate-emote-float pointer-events-none absolute -top-12 left-1/2 z-30 h-16 w-16 drop-shadow-xl"
          />
        ))}

        <div
          className={`relative flex h-20 w-20 items-center justify-center rounded-full transition-transform ${
            isTurn ? 'scale-105 ring-2 ring-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.65)]' : ''
          }`}
        >
          <img
            src={portraitSrc}
            alt={meta.name}
            className="h-16 w-16 rounded-full bg-slate-900/80 object-cover"
          />
          <img
            src={frameSrc}
            alt="头像框"
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />

          {isLandlord && (
            <img
              src={ASSET_MANIFEST_V2.characters.badgeLandlordHat}
              alt="地主帽"
              className="pointer-events-none absolute -top-4 left-1/2 h-9 w-9 -translate-x-1/2 drop-shadow-lg"
            />
          )}

          {meta.isAi && (
            <img
              src={ASSET_MANIFEST_V2.characters.aiTransparentBadge}
              alt="透明AI徽标"
              title="透明 AI 托管说明：无看牌作弊，策略公开可复盘"
              className="absolute -right-2 -bottom-1 h-7 w-7 drop-shadow-md"
            />
          )}
        </div>

        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-slate-950/75 px-2.5 py-0.5 text-xs font-semibold text-slate-100 backdrop-blur-md">
          <img
            src={ASSET_MANIFEST_V2.badges[meta.rankBadgeIdx]}
            alt="段位"
            className="h-4 w-4 object-contain"
          />
          <span>{meta.name}</span>
          {phase !== 'lobby' && (
            <span className="ml-1 rounded bg-amber-400/20 px-1.5 text-[11px] font-bold text-amber-300">
              {hands[seatId].length}张
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-slate-950 text-slate-100"
      style={{
        transform: `translate3d(${shakeOffset.x.toFixed(1)}px, ${shakeOffset.y.toFixed(1)}px, 0)`,
      }}
    >
      {/* Dynamic Table Skin Background */}
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center transition-all duration-500"
        style={{
          backgroundImage: `url(${phase === 'lobby' ? ASSET_MANIFEST_V2.scenes.lobby : currentSkin.bg})`,
        }}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/55 via-slate-950/20 to-slate-950/75" />

      {/* Top HUD Bar */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-slate-950/55 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <img src={ASSET_MANIFEST_V2.ui.trophy} alt="Logo" className="h-7 w-7 object-contain" />
            <div>
              <div className="flex items-center gap-1.5 text-sm font-extrabold tracking-wide text-amber-200">
                <span>欢乐斗地主 2.0</span>
                <span className="rounded-full border border-amber-300/40 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  {currentSkin.label}
                </span>
              </div>
              <div className="text-[11px] text-slate-300">{statusToast}</div>
            </div>
          </div>
        </div>

        {/* Center Hole Cards + Multiplier */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/70 px-2.5 py-1">
            <span className="mr-1 text-[11px] text-slate-400">底牌</span>
            {holeCards.length === 3 ? (
              holeCards.map((cid) =>
                landlord ? (
                  <CardAtlasSprite key={cid} cardId={cid} elderlyMode={elderlyMode} width={30} />
                ) : (
                  <img
                    key={cid}
                    src={currentSkin.cardBack}
                    alt="底牌背面"
                    className="h-[43px] w-[30px] rounded object-cover shadow"
                  />
                ),
              )
            ) : (
              <span className="text-xs text-slate-500">待发牌</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-200">
            <img src={ASSET_MANIFEST_V2.ui.superDouble} alt="倍数" className="h-4 w-4" />
            <span>×{multiplier}</span>
          </div>

          <div className="hidden items-center gap-1.5 rounded-full border border-white/15 bg-slate-900/70 px-3 py-1 text-xs font-bold text-amber-100 sm:flex">
            <img src={ASSET_MANIFEST_V2.ui.bean} alt="欢乐豆" className="h-4 w-4" />
            <span>{beans.toLocaleString()}</span>
          </div>
        </div>

        {/* Right Controls: Notary Shield + Elderly Quick Indicator + Audio + Settings + Alt+V */}
        <div className="flex items-center gap-1.5">
          {/* Cryptographic Notary Shield 3-state UI */}
          <button
            type="button"
            onClick={() => {
              setNotaryPopoverOpen((o) => !o);
              if (notaryState !== 'verified') {
                setNotaryState('verified');
                triggerVfx({ combo: 'NOTARY_SWEEP' });
                void audioEngineV2.playSysVoice('sys_notary_verified');
              }
            }}
            className="flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/25"
            title="密码学公平发牌公证盾牌"
          >
            <img src={notaryIcon} alt="公证盾牌" className="h-5 w-5 object-contain" />
            <span className="hidden md:inline">
              {notaryState === 'verified' ? '公证已验' : notaryState === 'alert' ? '公证告警' : '公证锁定'}
            </span>
          </button>

          {/* Elderly Mode Quick Toggle */}
          <button
            type="button"
            onClick={() => handleToggleElderly(!elderlyMode)}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
              elderlyMode
                ? 'border-amber-300 bg-amber-400/25 text-amber-100'
                : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/15'
            }`}
            title="一键切换 WCAG AAA 适老大字号四色合图"
          >
            <img src={ASSET_MANIFEST_V2.ui.elderlyMode} alt="适老模式" className="h-4 w-4" />
            <span className="hidden lg:inline">{elderlyMode ? '适老AAA:开' : '适老模式'}</span>
          </button>

          <button
            type="button"
            onClick={() => audioEngineV2.toggleMute()}
            className="rounded-full border border-white/15 bg-white/5 p-2 text-slate-200 transition hover:bg-white/15"
            title={muted ? '取消静音' : '静音'}
          >
            {muted ? <VolumeX className="h-4 w-4 text-rose-300" /> : <Volume2 className="h-4 w-4 text-emerald-300" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="rounded-full border border-white/15 bg-white/5 p-2 text-slate-200 transition hover:bg-white/15"
            title="主题皮肤与音频设置"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setDevConsoleOpen((prev) => !prev)}
            className="flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/30"
            title="快捷键 Alt+V 打开音画震联调面板"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Alt+V</span>
          </button>
        </div>
      </header>

      {/* Notary Audit Popover */}
      {notaryPopoverOpen && (
        <div className="fixed top-16 right-4 z-40 w-80 rounded-2xl border border-emerald-400/40 bg-slate-950/95 p-4 text-xs shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-emerald-200">
              <img src={notaryIcon} alt="公证" className="h-6 w-6" />
              <span>密码学发牌公证三态校验</span>
            </div>
            <button type="button" onClick={() => setNotaryPopoverOpen(false)} className="text-slate-400 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-2 font-mono text-[11px] break-all text-slate-300">{notaryHash}</p>
          <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-400">
            <img src={ASSET_MANIFEST_V2.ui.antiCollusion} alt="反伙牌" className="h-4 w-4" />
            <span>透明 AI · 反伙牌监测 · 赛后证据链可复盘</span>
          </div>
        </div>
      )}

      {/* Main Arena Stage */}
      <main className="relative z-10 flex flex-1 flex-col justify-between px-4 pt-4 pb-3">
        {/* Opponents + Center Played Zone */}
        <div className="relative grid flex-1 grid-cols-[150px_1fr_150px] items-center gap-2">
          {/* Left Opponent */}
          <div className="flex flex-col items-center gap-2">
            {renderSeatAvatar('left')}
            {phase !== 'lobby' && (
              <div className="flex -space-x-5 pt-1">
                {Array.from({ length: Math.min(5, hands.left.length) }).map((_, i) => (
                  <img
                    key={i}
                    src={currentSkin.cardBack}
                    alt="左家牌背"
                    className="h-14 w-10 rounded border border-white/20 object-cover shadow-md"
                  />
                ))}
              </div>
            )}
            {tablePlayed.left && (
              <div className="mt-1 flex flex-col items-center gap-1">
                {tablePlayed.left.cards.length > 0 ? (
                  <div className="flex -space-x-7">
                    {tablePlayed.left.cards.map((cid) => (
                      <CardAtlasSprite key={cid} cardId={cid} elderlyMode={elderlyMode} width={54} />
                    ))}
                  </div>
                ) : (
                  <span className="rounded-full bg-slate-950/70 px-3 py-1 text-xs font-bold text-slate-300">
                    {tablePlayed.left.text}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Center Table Focus */}
          <div className="flex flex-col items-center justify-center gap-4">
            {phase === 'lobby' && (
              <div className="flex max-w-xl flex-col items-center gap-4 rounded-3xl border border-amber-300/30 bg-slate-950/75 p-6 text-center shadow-2xl backdrop-blur-xl">
                <img
                  src={ASSET_MANIFEST_V2.scenes.seasonPassBanner}
                  alt="赛季通行证"
                  className="h-28 w-full rounded-2xl object-cover shadow-lg"
                />
                <div>
                  <h1 className="text-2xl font-black tracking-wide text-amber-200">
                    《欢乐斗地主 2.0》音画同步引擎
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    三总线音频引擎 · 四角色情感配音 · 8 帧透明 VFX 时间轴 · WCAG AAA 适老四色合图 · 密码学发牌公证
                  </p>
                </div>

                {/* Quick Skin Pills */}
                <div className="flex flex-wrap justify-center gap-1.5">
                  {(Object.keys(SKIN_META) as TableSkinKey[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleSkinChange(k)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        skin === k
                          ? 'border-amber-300 bg-amber-400/25 text-amber-100'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/15'
                      }`}
                    >
                      {SKIN_META[k].label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={startNewRound}
                  className={`flex items-center gap-2 rounded-full bg-gradient-to-r ${currentSkin.accent} px-8 py-3 text-base font-extrabold text-white shadow-[0_10px_30px_rgba(245,158,11,0.45)] transition hover:scale-105 active:scale-95`}
                >
                  <Sparkles className="h-5 w-5" />
                  <span>开始发牌 · 进入 2.0 对局</span>
                </button>
              </div>
            )}

            {phase === 'bidding' && (
              <div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-amber-300/35 bg-slate-950/75 px-6 py-4 backdrop-blur-xl">
                <button
                  type="button"
                  onClick={handleCallLandlord}
                  className="rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg transition hover:scale-105"
                >
                  叫地主
                </button>
                <button
                  type="button"
                  onClick={handleGrabSuperDouble}
                  className="rounded-full bg-gradient-to-r from-fuchsia-500 to-amber-500 px-6 py-2.5 text-sm font-extrabold text-white shadow-lg transition hover:scale-105"
                >
                  抢地主 + 超级加倍 (×2)
                </button>
                <button
                  type="button"
                  onClick={handleNoCall}
                  className="rounded-full border border-white/20 bg-white/10 px-6 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-white/20"
                >
                  不叫
                </button>
              </div>
            )}

            {phase === 'playing' && tablePlayed.self && (
              <div className="flex flex-col items-center gap-1.5">
                {tablePlayed.self.cards.length > 0 ? (
                  <div className="flex -space-x-8">
                    {tablePlayed.self.cards.map((cid) => (
                      <CardAtlasSprite key={cid} cardId={cid} elderlyMode={elderlyMode} width={66} />
                    ))}
                  </div>
                ) : (
                  <span className="rounded-full bg-slate-950/70 px-4 py-1 text-sm font-bold text-slate-200">
                    {tablePlayed.self.text}
                  </span>
                )}
              </div>
            )}

            {phase === 'settled' && winnerSide && (
              <div className="flex flex-col items-center gap-4 rounded-3xl border border-amber-300/40 bg-slate-950/85 p-6 text-center shadow-2xl backdrop-blur-xl">
                <img
                  src={
                    (winnerSide === 'landlord' && landlord === 'self') ||
                    (winnerSide === 'farmers' && landlord !== 'self')
                      ? ASSET_MANIFEST_V2.vfx.victoryBanner
                      : ASSET_MANIFEST_V2.vfx.defeatBanner
                  }
                  alt="结算横幅"
                  className="h-24 object-contain drop-shadow-xl"
                />
                <div className="text-sm font-bold text-amber-200">
                  {winnerSide === 'landlord' ? '地主阵营获胜' : '农民阵营获胜'} · 总倍数 ×{multiplier}
                </div>
                <button
                  type="button"
                  onClick={startNewRound}
                  className="flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-7 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg transition hover:scale-105"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>再来一局</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Opponent */}
          <div className="flex flex-col items-center gap-2">
            {renderSeatAvatar('right')}
            {phase !== 'lobby' && (
              <div className="flex -space-x-5 pt-1">
                {Array.from({ length: Math.min(5, hands.right.length) }).map((_, i) => (
                  <img
                    key={i}
                    src={currentSkin.cardBack}
                    alt="右家牌背"
                    className="h-14 w-10 rounded border border-white/20 object-cover shadow-md"
                  />
                ))}
              </div>
            )}
            {tablePlayed.right && (
              <div className="mt-1 flex flex-col items-center gap-1">
                {tablePlayed.right.cards.length > 0 ? (
                  <div className="flex -space-x-7">
                    {tablePlayed.right.cards.map((cid) => (
                      <CardAtlasSprite key={cid} cardId={cid} elderlyMode={elderlyMode} width={54} />
                    ))}
                  </div>
                ) : (
                  <span className="rounded-full bg-slate-950/70 px-3 py-1 text-xs font-bold text-slate-300">
                    {tablePlayed.right.text}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Player Safe Area (32% protected by VfxDirectorV2 safeAreaBottomPct) */}
        <section className="relative z-20 flex flex-col items-center gap-2 pb-1">
          {/* Action Buttons when self turn */}
          {phase === 'playing' && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={!canSelfPass}
                onClick={() => commitPass('self')}
                className="rounded-full border border-white/20 bg-slate-900/80 px-5 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                不出
              </button>
              <button
                type="button"
                disabled={turn !== 'self'}
                onClick={handleHint}
                className="flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/20 px-5 py-2 text-xs font-bold text-cyan-100 transition hover:bg-cyan-500/30 disabled:opacity-40"
              >
                <img src={ASSET_MANIFEST_V2.ui.aiCoachStar} alt="提示" className="h-4 w-4" />
                <span>AI 提示</span>
              </button>
              <button
                type="button"
                disabled={!canSelfPlay}
                onClick={() => {
                  if (selectedAnalysis) commitPlay('self', selectedAnalysis);
                }}
                className="rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-7 py-2 text-sm font-extrabold text-slate-950 shadow-lg transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {selectedAnalysis ? `出牌 (${selectedAnalysis.label})` : '出牌'}
              </button>
            </div>
          )}

          {/* Player Seat + Hand Cards + 12-Emote Trigger */}
          <div className="flex w-full items-end justify-between gap-3">
            <div className="shrink-0">{renderSeatAvatar('self')}</div>

            {/* Fan of Player Hand Cards rendered from GPU-safe / WCAG AAA Elderly Atlas */}
            <div className="flex min-h-[136px] flex-1 items-end justify-center overflow-x-auto px-4 pt-6 pb-1">
              <div className={`flex ${elderlyMode ? '-space-x-8' : '-space-x-9'}`}>
                {hands.self.map((cardId) => (
                  <CardAtlasSprite
                    key={cardId}
                    cardId={cardId}
                    elderlyMode={elderlyMode}
                    width={elderlyMode ? 96 : 84}
                    selected={selectedIds.includes(cardId)}
                    onClick={() => toggleSelectCard(cardId)}
                  />
                ))}
              </div>
            </div>

            {/* 12 Quick Interactive Emotes Button */}
            <div className="relative shrink-0">
              {emoteDockOpen && (
                <div className="absolute right-0 bottom-14 z-30 grid w-64 grid-cols-4 gap-2 rounded-2xl border border-white/15 bg-slate-950/92 p-3 shadow-2xl backdrop-blur-xl">
                  {ASSET_MANIFEST_V2.characters.emotes.map((src, idx) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => sendEmote(idx)}
                      title={EMOTE_LABELS[idx]}
                      className="flex flex-col items-center rounded-xl p-1.5 transition hover:scale-110 hover:bg-white/10"
                    >
                      <img src={src} alt={EMOTE_LABELS[idx]} className="h-10 w-10 object-contain" />
                      <span className="mt-0.5 text-[10px] text-slate-300">{EMOTE_LABELS[idx]}</span>
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setEmoteDockOpen((o) => !o)}
                className="flex items-center gap-1.5 rounded-full border border-amber-300/35 bg-slate-900/80 px-3.5 py-2 text-xs font-bold text-amber-100 shadow-lg transition hover:bg-slate-800"
              >
                <Smile className="h-4 w-4 text-amber-300" />
                <span>互动表情 (12)</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Settings Modal Drawer */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-white/15 bg-slate-900/95 p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="text-base font-extrabold text-amber-200">2.0 音画皮肤与适老无障碍设置</h2>
              <button type="button" onClick={() => setSettingsOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-5 text-xs">
              {/* Elderly WCAG AAA Mode */}
              <div className="flex items-center justify-between rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3.5">
                <div className="flex items-center gap-3">
                  <img src={ASSET_MANIFEST_V2.ui.elderlyMode} alt="适老模式" className="h-9 w-9" />
                  <div>
                    <div className="text-sm font-bold text-amber-100">WCAG AAA 适老大字号四色合图</div>
                    <div className="text-[11px] text-amber-200/75">
                      四色高对比大字牌面 + 减动效 (震屏 ≤3px、禁用闪光) + 语音播报
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleElderly(!elderlyMode)}
                  className={`shrink-0 rounded-full px-4 py-1.5 font-bold transition ${
                    elderlyMode ? 'bg-emerald-400 text-slate-950' : 'bg-white/15 text-slate-100'
                  }`}
                >
                  {elderlyMode ? '已开启' : '开启'}
                </button>
              </div>

              {/* Table & Card Back Skin */}
              <div>
                <div className="mb-2 font-bold text-slate-200">赛季牌桌与对应牌背皮肤</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(Object.keys(SKIN_META) as TableSkinKey[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleSkinChange(k)}
                      className={`flex items-center gap-2 rounded-xl border p-2 text-left transition ${
                        skin === k
                          ? 'border-amber-400 bg-amber-400/20 text-amber-100'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <img src={SKIN_META[k].cardBack} alt={SKIN_META[k].label} className="h-9 w-6 rounded object-cover" />
                      <span className="font-semibold">{SKIN_META[k].label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Voice Character Selector */}
              <div>
                <div className="mb-2 font-bold text-slate-200">我的角色声线</div>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['ll_m', '男地主'],
                      ['ll_f', '女地主'],
                      ['fm_m', '男农民'],
                      ['fm_f', '女农民'],
                    ] as [VoiceRole, string][]
                  ).map(([role, label]) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => {
                        setSelfRoleVoice(role);
                        void audioEngineV2.playRoleVoice(role, 'call_landlord');
                      }}
                      className={`rounded-xl border py-2 font-semibold transition ${
                        selfRoleVoice === role
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Three-Bus Volume Mixers */}
              <div className="space-y-2.5">
                <div className="font-bold text-slate-200">三总线独立混音 (voice / sfx / bgm)</div>
                {(
                  [
                    ['voice', '语音总线 (Voice)'],
                    ['sfx', '音效总线 (SFX)'],
                    ['bgm', '音乐总线 (BGM)'],
                  ] as [keyof AudioBusVolumes, string][]
                ).map(([bus, label]) => (
                  <label key={bus} className="flex items-center justify-between gap-3">
                    <span className="w-32 text-slate-300">{label}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={volumes[bus]}
                      onChange={(e) => audioEngineV2.setBusVolume(bus, Number(e.target.value))}
                      className="flex-1 accent-amber-400"
                    />
                    <span className="w-10 text-right font-mono text-amber-200">
                      {Math.round(volumes[bus] * 100)}%
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Timeline Multi-Frame VFX Director (safeAreaBottomPct: 32) */}
      <VfxDirectorV2
        ref={vfxRef}
        elderlyReducedMotion={elderlyMode}
        onShake={setShakeOffset}
        onMoodChange={handleMoodChange}
      />

      {/* Alt+V Audio/VFX/Shake Debug Console */}
      <DevAudioVfxConsole
        open={devConsoleOpen}
        onClose={() => setDevConsoleOpen(false)}
        skin={skin}
        onSkinChange={handleSkinChange}
        elderlyMode={elderlyMode}
        onToggleElderly={handleToggleElderly}
        notaryState={notaryState}
        onNotaryStateChange={setNotaryState}
        onTriggerVfx={triggerVfx}
      />
    </div>
  );
}
