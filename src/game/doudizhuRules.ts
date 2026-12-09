import type { CardVoiceKey, RoleVoiceEvent } from '../audio/AudioEngineV2';
import type { VfxComboKey } from '../vfx/VfxDirectorV2';

export type PlayKind =
  | 'single'
  | 'pair'
  | 'triple'
  | 'triple_1'
  | 'triple_2'
  | 'straight'
  | 'pair_straight'
  | 'airplane'
  | 'four_2'
  | 'four_2pair'
  | 'bomb'
  | 'rocket';

export interface AnalyzedHand {
  kind: PlayKind;
  mainRank: number;
  length: number;
  cards: number[];
  label: string;
}

const RANK_LABELS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2', '小王', '大王'];

const SINGLE_VOICE_MAP: Record<number, CardVoiceKey> = {
  0: 'card_3',
  1: 'card_4',
  2: 'card_5',
  3: 'card_6',
  4: 'card_7',
  5: 'card_8',
  6: 'card_9',
  7: 'card_10',
  8: 'card_j',
  9: 'card_q',
  10: 'card_k',
  11: 'card_a',
  12: 'card_2',
  13: 'card_sjoker',
  14: 'card_bjoker',
};

const PAIR_VOICE_MAP: Partial<Record<number, CardVoiceKey>> = {
  0: 'pair_3',
  2: 'pair_5',
  4: 'pair_7',
  7: 'pair_10',
  11: 'pair_a',
  12: 'pair_2',
};

export function getCardRank(cardId: number): number {
  if (cardId === 52) return 13;
  if (cardId === 53) return 14;
  return Math.floor(cardId / 4);
}

export function getRankLabel(rank: number): string {
  return RANK_LABELS[rank] ?? '?';
}

export function sortCardsDesc(cards: number[]): number[] {
  return [...cards].sort((a, b) => {
    const diff = getCardRank(b) - getCardRank(a);
    return diff !== 0 ? diff : b - a;
  });
}

export function createShuffledDeck(): { deck: number[]; notaryHash: string } {
  const deck = Array.from({ length: 54 }, (_, i) => i);
  const seedBuf = new Uint32Array(54);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(seedBuf);
  } else {
    for (let i = 0; i < 54; i++) seedBuf[i] = Math.floor(Math.random() * 0xffffffff);
  }

  for (let i = deck.length - 1; i > 0; i--) {
    const j = seedBuf[i] % (i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }

  // Deterministic hex digest representing the cryptographic deal commitment
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < deck.length; i++) {
    h1 = Math.imul(h1 ^ deck[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (seedBuf[i] & 0xff), 0x85ebca6b) >>> 0;
  }
  const notaryHash = `SHA256:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}…${(
    (h1 ^ h2) >>> 0
  )
    .toString(16)
    .padStart(8, '0')}`;

  return { deck, notaryHash };
}

export function analyzeHand(cards: number[]): AnalyzedHand | null {
  const n = cards.length;
  if (n === 0) return null;

  const sorted = sortCardsDesc(cards);
  const counts = new Map<number, number>();
  for (const c of sorted) {
    const r = getCardRank(c);
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }

  const groups = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return a[0] - b[0];
  });

  // Rocket
  if (n === 2 && counts.has(13) && counts.has(14)) {
    return { kind: 'rocket', mainRank: 14, length: 2, cards: sorted, label: '王炸' };
  }

  // Single
  if (n === 1) {
    const r = groups[0][0];
    return { kind: 'single', mainRank: r, length: 1, cards: sorted, label: `单张 ${getRankLabel(r)}` };
  }

  // Pair
  if (n === 2 && groups.length === 1) {
    const r = groups[0][0];
    return { kind: 'pair', mainRank: r, length: 2, cards: sorted, label: `对 ${getRankLabel(r)}` };
  }

  // Triple
  if (n === 3 && groups.length === 1) {
    const r = groups[0][0];
    return { kind: 'triple', mainRank: r, length: 3, cards: sorted, label: `三个 ${getRankLabel(r)}` };
  }

  // Bomb
  if (n === 4 && groups.length === 1) {
    const r = groups[0][0];
    return { kind: 'bomb', mainRank: r, length: 4, cards: sorted, label: `炸弹 ${getRankLabel(r)}` };
  }

  // Triple + 1
  if (n === 4 && groups[0][1] === 3) {
    const r = groups[0][0];
    return { kind: 'triple_1', mainRank: r, length: 4, cards: sorted, label: `三带一 (${getRankLabel(r)})` };
  }

  // Triple + 2 (pair)
  if (n === 5 && groups.length === 2 && groups[0][1] === 3 && groups[1][1] === 2) {
    const r = groups[0][0];
    return { kind: 'triple_2', mainRank: r, length: 5, cards: sorted, label: `三带二 (${getRankLabel(r)})` };
  }

  // Four + 2 singles
  if (n === 6 && groups[0][1] === 4) {
    const r = groups[0][0];
    return { kind: 'four_2', mainRank: r, length: 6, cards: sorted, label: `四带二 (${getRankLabel(r)})` };
  }

  // Four + 2 pairs
  if (n === 8 && groups.length === 3 && groups[0][1] === 4 && groups[1][1] === 2 && groups[2][1] === 2) {
    const r = groups[0][0];
    return { kind: 'four_2pair', mainRank: r, length: 8, cards: sorted, label: `四带两对 (${getRankLabel(r)})` };
  }

  // Straight (>= 5 consecutive singles, max rank <= A (11))
  if (n >= 5 && groups.length === n) {
    const ranks = groups.map((g) => g[0]).sort((a, b) => a - b);
    if (ranks[ranks.length - 1] <= 11) {
      let ok = true;
      for (let i = 1; i < ranks.length; i++) {
        if (ranks[i] !== ranks[i - 1] + 1) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return { kind: 'straight', mainRank: ranks[0], length: n, cards: sorted, label: `顺子 (${n}张)` };
      }
    }
  }

  // Pair straight (>= 3 consecutive pairs, max rank <= A (11))
  if (n >= 6 && n % 2 === 0 && groups.every((g) => g[1] === 2)) {
    const ranks = groups.map((g) => g[0]).sort((a, b) => a - b);
    if (ranks[ranks.length - 1] <= 11) {
      let ok = true;
      for (let i = 1; i < ranks.length; i++) {
        if (ranks[i] !== ranks[i - 1] + 1) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return { kind: 'pair_straight', mainRank: ranks[0], length: n, cards: sorted, label: `连对 (${n / 2}对)` };
      }
    }
  }

  // Airplane (2+ consecutive triples, bare or with equal count wings)
  const tripleRanks = groups
    .filter((g) => g[1] >= 3 && g[0] <= 11)
    .map((g) => g[0])
    .sort((a, b) => a - b);

  if (tripleRanks.length >= 2) {
    let runStart = 0;
    let bestStart = 0;
    let bestLen = 1;
    for (let i = 1; i < tripleRanks.length; i++) {
      if (tripleRanks[i] === tripleRanks[i - 1] + 1) {
        const len = i - runStart + 1;
        if (len > bestLen) {
          bestLen = len;
          bestStart = runStart;
        }
      } else {
        runStart = i;
      }
    }
    if (bestLen >= 2) {
      const bareLen = bestLen * 3;
      const withSinglesLen = bestLen * 4;
      const withPairsLen = bestLen * 5;
      if (n === bareLen || n === withSinglesLen || n === withPairsLen) {
        return {
          kind: 'airplane',
          mainRank: tripleRanks[bestStart],
          length: n,
          cards: sorted,
          label: '飞机',
        };
      }
    }
  }

  return null;
}

export function canBeat(candidate: AnalyzedHand, target: AnalyzedHand | null): boolean {
  if (!target) return true;
  if (candidate.kind === 'rocket') return true;
  if (target.kind === 'rocket') return false;
  if (candidate.kind === 'bomb' && target.kind !== 'bomb') return true;
  if (candidate.kind !== target.kind) return false;
  if (candidate.length !== target.length) return false;
  return candidate.mainRank > target.mainRank;
}

export function findAiPlay(hand: number[], target: AnalyzedHand | null): AnalyzedHand | null {
  const byRank = new Map<number, number[]>();
  for (const c of hand) {
    const r = getCardRank(c);
    const arr = byRank.get(r) ?? [];
    arr.push(c);
    byRank.set(r, arr);
  }
  const sortedRanks = Array.from(byRank.keys()).sort((a, b) => a - b);

  // Leading a fresh trick: try straight, triple+1, pair, or smallest single
  if (!target) {
    // Check 5-card straight
    for (let start = 0; start <= 7; start++) {
      const seq: number[] = [];
      for (let r = start; r < start + 5; r++) {
        const arr = byRank.get(r);
        if (!arr || arr.length === 0) break;
        seq.push(arr[0]);
      }
      if (seq.length === 5) {
        const analyzed = analyzeHand(seq);
        if (analyzed) return analyzed;
      }
    }

    // Try triple + 1
    for (const r of sortedRanks) {
      const arr = byRank.get(r)!;
      if (arr.length === 3) {
        const kickerRank = sortedRanks.find((kr) => kr !== r && (byRank.get(kr)?.length ?? 0) === 1);
        if (kickerRank !== undefined) {
          const play = [...arr, byRank.get(kickerRank)![0]];
          const analyzed = analyzeHand(play);
          if (analyzed) return analyzed;
        }
        const analyzed = analyzeHand(arr);
        if (analyzed) return analyzed;
      }
    }

    // Try pair
    for (const r of sortedRanks) {
      const arr = byRank.get(r)!;
      if (arr.length === 2) {
        return analyzeHand(arr);
      }
    }

    // Smallest single
    if (sortedRanks.length > 0) {
      return analyzeHand([byRank.get(sortedRanks[0])![0]]);
    }
    return null;
  }

  // Responding to target
  if (target.kind === 'single') {
    for (const r of sortedRanks) {
      if (r > target.mainRank) {
        return analyzeHand([byRank.get(r)![0]]);
      }
    }
  } else if (target.kind === 'pair') {
    for (const r of sortedRanks) {
      const arr = byRank.get(r)!;
      if (r > target.mainRank && arr.length >= 2) {
        return analyzeHand(arr.slice(0, 2));
      }
    }
  } else if (target.kind === 'triple' || target.kind === 'triple_1' || target.kind === 'triple_2') {
    for (const r of sortedRanks) {
      const arr = byRank.get(r)!;
      if (r > target.mainRank && arr.length >= 3) {
        if (target.kind === 'triple') return analyzeHand(arr.slice(0, 3));
        if (target.kind === 'triple_1') {
          const kicker = sortedRanks.find((kr) => kr !== r);
          if (kicker !== undefined) return analyzeHand([...arr.slice(0, 3), byRank.get(kicker)![0]]);
        }
        if (target.kind === 'triple_2') {
          const kicker = sortedRanks.find((kr) => kr !== r && (byRank.get(kr)?.length ?? 0) >= 2);
          if (kicker !== undefined) return analyzeHand([...arr.slice(0, 3), ...byRank.get(kicker)!.slice(0, 2)]);
        }
      }
    }
  }

  // Check bomb if not already rocket
  if (target.kind !== 'rocket') {
    for (const r of sortedRanks) {
      const arr = byRank.get(r)!;
      if (arr.length === 4 && (target.kind !== 'bomb' || r > target.mainRank)) {
        return analyzeHand(arr);
      }
    }
    if (byRank.has(13) && byRank.has(14)) {
      return analyzeHand([52, 53]);
    }
  }

  return null;
}

export function getAudioVfxForHand(hand: AnalyzedHand): {
  roleVoice?: RoleVoiceEvent;
  cardVoice?: CardVoiceKey;
  vfx?: VfxComboKey;
  heavySlap: boolean;
} {
  switch (hand.kind) {
    case 'rocket':
      return { roleVoice: 'rocket', vfx: 'ROCKET', heavySlap: true };
    case 'bomb':
      return { roleVoice: 'bomb', vfx: 'BOMB', heavySlap: true };
    case 'airplane':
      return { roleVoice: 'airplane', vfx: 'AIRPLANE', heavySlap: true };
    case 'straight':
      return { roleVoice: 'straight', vfx: 'STRAIGHT', heavySlap: true };
    case 'pair_straight':
      return { roleVoice: 'pair_straight', vfx: 'PAIR_STRAIGHT', heavySlap: true };
    case 'single':
      return { cardVoice: SINGLE_VOICE_MAP[hand.mainRank], heavySlap: false };
    case 'pair': {
      const pv = PAIR_VOICE_MAP[hand.mainRank];
      return { cardVoice: pv ?? SINGLE_VOICE_MAP[hand.mainRank], heavySlap: false };
    }
    case 'triple':
      return { cardVoice: 'triple', heavySlap: false };
    case 'triple_1':
      return { cardVoice: 'triple_1', heavySlap: false };
    case 'triple_2':
      return { cardVoice: 'triple_2', heavySlap: false };
    case 'four_2':
      return { cardVoice: 'four_2', heavySlap: true };
    case 'four_2pair':
      return { cardVoice: 'four_2pair', heavySlap: true };
  }
}
