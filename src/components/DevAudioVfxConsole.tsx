import React, { useEffect, useState } from 'react';
import { Sliders, Volume2, Sparkles, ShieldCheck, X } from 'lucide-react';
import {
  audioEngineV2,
  type BgmState,
  type CardVoiceKey,
  type RoleVoiceEvent,
  type SysVoiceKey,
  type VoiceRole,
} from '../audio/AudioEngineV2';
import type { VfxComboKey, VfxTriggerPayload } from '../vfx/VfxDirectorV2';

export type TableSkinKey = 'classic' | 'qinghua' | 'cyber' | 'arenaZeroBean' | 'practiceChill';
export type NotaryState = 'locked' | 'verified' | 'alert';

export interface DevAudioVfxConsoleProps {
  open: boolean;
  onClose: () => void;
  skin: TableSkinKey;
  onSkinChange: (skin: TableSkinKey) => void;
  elderlyMode: boolean;
  onToggleElderly: (next: boolean) => void;
  notaryState: NotaryState;
  onNotaryStateChange: (state: NotaryState) => void;
  onTriggerVfx: (payload: VfxTriggerPayload) => void;
}

const ROLES: { id: VoiceRole; name: string }[] = [
  { id: 'll_m', name: '男地主 (ll_m)' },
  { id: 'll_f', name: '女地主 (ll_f)' },
  { id: 'fm_m', name: '男农民 (fm_m)' },
  { id: 'fm_f', name: '女农民 (fm_f)' },
];

const BGM_STATES: { id: BgmState; label: string }[] = [
  { id: 'lobby', label: '大厅国潮' },
  { id: 'classic', label: '经典对局' },
  { id: 'endgame', label: '残局紧张' },
  { id: 'highStakes', label: '高倍冲刺' },
  { id: 'practice', label: '轻松练习' },
];

const SKINS: { id: TableSkinKey; label: string }[] = [
  { id: 'classic', label: '经典国潮' },
  { id: 'qinghua', label: '青花瓷赛季' },
  { id: 'cyber', label: '赛博霓虹' },
  { id: 'arenaZeroBean', label: '0豆竞技场' },
  { id: 'practiceChill', label: '休闲练习场' },
];

const VFX_COMBOS: { id: VfxComboKey; label: string; voice?: RoleVoiceEvent }[] = [
  { id: 'BOMB', label: '炸弹 (impact 160ms)', voice: 'bomb' },
  { id: 'ROCKET', label: '王炸 (impact 320ms)', voice: 'rocket' },
  { id: 'AIRPLANE', label: '飞机 (impact 180ms)', voice: 'airplane' },
  { id: 'STRAIGHT', label: '顺子', voice: 'straight' },
  { id: 'PAIR_STRAIGHT', label: '连对', voice: 'pair_straight' },
  { id: 'SPRING', label: '春天', voice: 'spring' },
  { id: 'ANTI_SPRING', label: '反春天', voice: 'spring' },
  { id: 'NOTARY_SWEEP', label: '公证扫光' },
];

const ROLE_EVENTS: { id: RoleVoiceEvent; label: string }[] = [
  { id: 'call_landlord', label: '叫地主' },
  { id: 'grab_landlord', label: '抢地主' },
  { id: 'double', label: '加倍' },
  { id: 'super_double', label: '超级加倍' },
  { id: 'pass_1', label: '不要1' },
  { id: 'pass_2', label: '不要2' },
  { id: 'last_one', label: '只剩一张' },
  { id: 'last_two', label: '只剩两张' },
  { id: 'urge', label: '快点儿吧' },
  { id: 'victory', label: '胜利' },
  { id: 'defeat', label: '失败' },
];

const SAMPLE_CARD_VOICES: { id: CardVoiceKey; label: string }[] = [
  { id: 'card_a', label: '单A' },
  { id: 'card_2', label: '单2' },
  { id: 'card_bjoker', label: '大王' },
  { id: 'pair_2', label: '对2' },
  { id: 'triple_1', label: '三带一' },
  { id: 'four_2pair', label: '四带两对' },
];

const SYS_VOICES: { id: SysVoiceKey; label: string }[] = [
  { id: 'sys_elderly_on', label: '适老开启' },
  { id: 'sys_ai_joined', label: '透明AI入场' },
  { id: 'sys_notary_locked', label: '公证锁定' },
  { id: 'sys_notary_verified', label: '公证通过' },
  { id: 'sys_shield_active', label: '破产护盾' },
  { id: 'sys_friend_fair', label: '好友房公平' },
];

/**
 * Alt+V 音画震联调面板（开发态 & 质检验收专用）
 */
export const DevAudioVfxConsole: React.FC<DevAudioVfxConsoleProps> = ({
  open,
  onClose,
  skin,
  onSkinChange,
  elderlyMode,
  onToggleElderly,
  notaryState,
  onNotaryStateChange,
  onTriggerVfx,
}) => {
  const [selectedRole, setSelectedRole] = useState<VoiceRole>('ll_m');
  const [telemetry, setTelemetry] = useState(() => audioEngineV2.getTelemetry());

  useEffect(() => {
    if (!open) return;
    setTelemetry(audioEngineV2.getTelemetry());
    return audioEngineV2.subscribe(() => {
      setTelemetry(audioEngineV2.getTelemetry());
    });
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-y-4 right-4 z-50 flex w-[410px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-amber-400/40 bg-slate-950/92 text-slate-100 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-white/10 bg-gradient-to-r from-amber-500/20 to-cyan-500/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-amber-300" />
          <span className="text-sm font-bold tracking-wide text-amber-200">
            Alt+V 音画震联调台 v2.0
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {/* Telemetry Banner */}
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/10 bg-white/5 p-2.5">
          <div>
            <div className="text-[10px] text-slate-400">AudioContext</div>
            <div className="font-mono font-semibold text-emerald-300">{telemetry.contextState}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400">BGM 闪避</div>
            <div className="font-mono font-semibold text-amber-300">{telemetry.duckDb} dB</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400">缓存缓冲</div>
            <div className="font-mono font-semibold text-cyan-300">{telemetry.cachedBuffers} 条</div>
          </div>
        </div>

        {/* 1. Four-role voice + VFX sync */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 font-semibold text-amber-200">
            <Sparkles className="h-3.5 w-3.5" /> 四角色情感配音 × 时间轴 VFX 联调
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {ROLES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRole(r.id)}
                className={`rounded-lg border px-2 py-1.5 text-left transition ${
                  selectedRole === r.id
                    ? 'border-amber-400 bg-amber-400/20 text-amber-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {r.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            {VFX_COMBOS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.voice) {
                    void audioEngineV2.playRoleVoice(selectedRole, item.voice);
                  } else if (item.id === 'NOTARY_SWEEP') {
                    void audioEngineV2.playSysVoice('sys_notary_verified');
                  }
                  onTriggerVfx({ combo: item.id, actorSeat: 'self' });
                }}
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 font-medium text-amber-100 transition hover:bg-amber-500/25"
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5 pt-1">
            {ROLE_EVENTS.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => void audioEngineV2.playRoleVoice(selectedRole, ev.id)}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-slate-200 hover:bg-white/15"
              >
                {ev.label}
              </button>
            ))}
          </div>
        </section>

        {/* 2. 5-state Adaptive BGM + Stingers + Physics SFX */}
        <section className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center gap-1.5 font-semibold text-cyan-200">
            <Volume2 className="h-3.5 w-3.5" /> 五态自适应 BGM (1200ms Crossfade) & 物理 SFX
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {BGM_STATES.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => void audioEngineV2.setBgmState(b.id)}
                className={`rounded-lg border px-2 py-1.5 transition ${
                  telemetry.bgmState === b.id
                    ? 'border-cyan-400 bg-cyan-400/20 text-cyan-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {b.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => audioEngineV2.stopBgm()}
              className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2 py-1.5 text-rose-200 hover:bg-rose-500/20"
            >
              停止 BGM
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void audioEngineV2.playStinger('victory')}
              className="rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-1 text-emerald-200 hover:bg-emerald-500/25"
            >
              胜利 Stinger
            </button>
            <button
              type="button"
              onClick={() => void audioEngineV2.playStinger('defeat')}
              className="rounded-md border border-rose-400/30 bg-rose-500/15 px-2 py-1 text-rose-200 hover:bg-rose-500/25"
            >
              失败 Stinger
            </button>
            <button
              type="button"
              onClick={() => void audioEngineV2.playCardSelect()}
              className="rounded-md border border-white/10 bg-white/5 px-2 py-1 hover:bg-white/15"
            >
              选牌 Pool (RR±4%)
            </button>
            <button
              type="button"
              onClick={() => void audioEngineV2.playCardSlap(false)}
              className="rounded-md border border-white/10 bg-white/5 px-2 py-1 hover:bg-white/15"
            >
              拍牌 Pool
            </button>
            <button
              type="button"
              onClick={() => void audioEngineV2.playSfx('beanRain')}
              className="rounded-md border border-white/10 bg-white/5 px-2 py-1 hover:bg-white/15"
            >
              欢乐豆雨
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_CARD_VOICES.map((cv) => (
              <button
                key={cv.id}
                type="button"
                onClick={() => void audioEngineV2.playCardVoice(cv.id)}
                className="rounded-md border border-indigo-400/25 bg-indigo-500/10 px-2 py-1 text-indigo-200 hover:bg-indigo-500/25"
              >
                报点:{cv.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SYS_VOICES.map((sv) => (
              <button
                key={sv.id}
                type="button"
                onClick={() => void audioEngineV2.playSysVoice(sv.id)}
                className="rounded-md border border-teal-400/25 bg-teal-500/10 px-2 py-1 text-teal-200 hover:bg-teal-500/25"
              >
                系统:{sv.label}
              </button>
            ))}
          </div>
        </section>

        {/* 3. Visual Skins, Elderly AAA Mode & Notary Shield */}
        <section className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-200">
            <ShieldCheck className="h-3.5 w-3.5" /> 视觉皮肤、适老 WCAG AAA 与公证盾牌
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {SKINS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSkinChange(s.id)}
                className={`rounded-lg border px-2 py-1.5 transition ${
                  skin === s.id
                    ? 'border-emerald-400 bg-emerald-400/20 text-emerald-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2">
            <div>
              <div className="font-semibold text-amber-100">WCAG AAA 适老大字号四色合图</div>
              <div className="text-[10px] text-amber-200/75">
                开启同步启用减动效 (maxShake 3px / 关闪光) 并播报 sys_elderly_on
              </div>
            </div>
            <button
              type="button"
              onClick={() => onToggleElderly(!elderlyMode)}
              className={`rounded-full px-3 py-1 font-bold transition ${
                elderlyMode ? 'bg-emerald-400 text-slate-950' : 'bg-white/15 text-slate-200'
              }`}
            >
              {elderlyMode ? '已开启' : '未开启'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(['locked', 'verified', 'alert'] as NotaryState[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  onNotaryStateChange(st);
                  if (st === 'verified') {
                    onTriggerVfx({ combo: 'NOTARY_SWEEP' });
                    void audioEngineV2.playSysVoice('sys_notary_verified');
                  } else if (st === 'locked') {
                    void audioEngineV2.playSfx('notaryLock');
                    void audioEngineV2.playSysVoice('sys_notary_locked');
                  } else {
                    void audioEngineV2.playSfx('bankruptcyShield');
                  }
                }}
                className={`rounded-lg border px-2 py-1.5 uppercase transition ${
                  notaryState === st
                    ? 'border-amber-400 bg-amber-400/20 text-amber-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                公证: {st}
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
