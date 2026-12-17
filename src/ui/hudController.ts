import {
  CLOTH_COLORS,
  CLOTH_PHYSICS,
  CUE_PRESETS,
  TIP_PHYSICS,
} from '../core/equipment';
import {
  AIDifficulty,
  ButtWood,
  CameraErgonomicsConfig,
  ClothColorPreset,
  ClothSpeedPreset,
  CueSpec,
  CustomRuleConfig,
  DisciplineId,
  FerruleMaterial,
  GameMode,
  HallThemeId,
  PowerPreset,
  QualityPresetId,
  ShaftMaterial,
  ShotRecord,
  TableConditionSpec,
  TipHardness,
  TrainingAidsConfig,
  WrapStyle,
} from '../core/types';
import { PlayerPosture, StrokeTelemetry } from '../camera/ergonomicCamera';
import { ReplayCameraMode, ShotReplaySystem } from '../replay/replaySystem';
import { PRO_DRILLS, TrainingDrill } from '../rules/drills';
import { CueSportRuleEngine, FoulDecisionOption } from '../rules/ruleEngine';

export type ActiveModalId =
  | null
  | 'lobby'
  | 'workshop'
  | 'rules_ergonomics'
  | 'drills_aids'
  | 'help'
  | 'foul_decision'
  | 'frame_over';

export const DISCIPLINE_META: Record<
  DisciplineId,
  { titleZh: string; shortZh: string; descZh: string }
> = {
  heyball: {
    titleZh: '中式八球 (CBSA 9尺紧袋赛台)',
    shortZh: '中式八球',
    descZh: '2540×1270mm 赛台 · 57.15mm 球 · 85mm 斯诺克式弧形紧袋角，最考验准度与母球细腻走位。',
  },
  snooker15: {
    titleZh: '英式斯诺克 · 15红球标准赛 (WPBSA 12尺)',
    shortZh: '斯诺克 15红',
    descZh: '3569×1778mm 巨型锦标赛台 · 52.5mm 球 · 定向顺毛台昵 · 完整红彩交替、彩球置点与 Miss/Free Ball 规则。',
  },
  snooker6: {
    titleZh: '英式斯诺克 · 6红球快棋赛 (WPBSA 12尺)',
    shortZh: '斯诺克 6红',
    descZh: '12 尺标准斯诺克球台搭配 6 颗红球紧凑攻防节奏，更快进入清彩高潮。',
  },
  american8: {
    titleZh: '美式八球 (WPA 9尺折角袋口)',
    shortZh: '美式八球',
    descZh: '112mm 直切折角宽容袋口 · 高速尼龙混纺台布 · 支持黑八指袋与冲跳杆战术。',
  },
  american9: {
    titleZh: '美式九球 (WPA 9尺钻石摆球)',
    shortZh: '美式九球',
    descZh: '必须首碰台面最小号球，支持黄金九、传球绝杀、冲球后 Push-Out 与三犯判负。',
  },
  pyramid: {
    titleZh: '俄式自由金字塔 (ICP 12尺 · 68mm重球极窄袋)',
    shortZh: '俄式金字塔',
    descZh: '68mm / 280g 巨型重球配 73mm 极限窄袋（仅余 5mm 缝隙）！任意球可作母球，“自落球”同样得分！',
  },
  carom3: {
    titleZh: '三库开伦 (UMB 10尺无袋恒温加热赛台)',
    shortZh: '三库开伦',
    descZh: '2840×1420mm 恒温无袋台 · 61.5mm 三球 · 碰第二颗目标球前母球须累计吃满 3 库，内置标准钻石颗星刻度。',
  },
  carom1: {
    titleZh: '一库/直轨开伦 (10尺无袋控球走位赛)',
    shortZh: '一库开伦',
    descZh: '适合练习精细薄厚球分离角、小范围母球聚球（Gathering）与开伦入门。',
  },
};

export interface HUDActions {
  onStartNewMatch: (
    discipline: DisciplineId,
    mode: GameMode,
    aiDifficulty: AIDifficulty
  ) => void;
  onStartDrill: (drill: TrainingDrill) => void;
  onUpdateCue: (cue: CueSpec) => void;
  onUpdateTableConditions: (cond: TableConditionSpec) => void;
  onUpdateCustomRules: (cfg: CustomRuleConfig) => void;
  onUpdateErgonomics: (erg: CameraErgonomicsConfig) => void;
  onUpdateTrainingAids: (aids: TrainingAidsConfig) => void;
  onUpdateQuality: (q: QualityPresetId) => void;
  onUpdateVolume: (vol: number) => void;
  onSetSpinAndElevation: (tx: number, ty: number, elevDeg: number) => void;
  onSelectPowerPreset: (index: number) => void;
  onSetExactSpeed: (speedMs: number) => void;
  onSaveCurrentToPreset: (index: number) => void;
  onTriggerPresetStrike: () => void;
  onManualTrackStrokeStart: () => void;
  onManualTrackStrokeDelta: (dyPx: number) => void;
  onManualTrackStrokeEnd: () => void;
  onSetPosture: (p: PlayerPosture) => void;
  onToggleZoom: () => void;
  onChalkCue: () => void;
  onRetryLastShot: () => void;
  onToggleSandboxDrag: () => void;
  onSavePositionBookmark: () => void;
  onLoadPositionBookmark: () => void;
  onCycleCueBall: () => void;
  onNominateSnookerColor: (colorId: number) => void;
  onCallPoolPocket: (pocketIdx: number) => void;
  onSnookerFoulDecision: (decision: 'play_on' | 'replay_opponent' | 'free_ball') => void;
  onNextFrameOrRematch: () => void;
  // Replay controls
  onOpenReplay: (shotIndex?: number) => void;
  onCloseReplay: () => void;
  onReplayTogglePause: () => void;
  onReplaySeek: (timeSec: number) => void;
  onReplaySetSpeed: (speed: number) => void;
  onReplaySetCamera: (mode: ReplayCameraMode) => void;
  onExportReplayJson: () => void;
}

export class StudioHUDController {
  private root: HTMLElement;
  private actions: HUDActions;
  public activeModal: ActiveModalId = null;

  // Persistent DOM elements for ultra-low-overhead 120/160Hz live updates
  private brandDisciplineBadge!: HTMLElement;
  private scoreboardEl!: HTMLElement;
  private contextSubbarEl!: HTMLElement;
  private perfPillEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private bannerTitleEl!: HTMLElement;
  private bannerDetailEl!: HTMLElement;
  private bannerTimer: number | null = null;

  private tipDotEl!: HTMLElement;
  private safeRingEl!: HTMLElement;
  private elevSliderEl!: HTMLInputElement;
  private elevValueEl!: HTMLElement;
  private spinTelemetryEl!: HTMLElement;

  private postureRowEl!: HTMLElement;
  private practiceRowEl!: HTMLElement;

  private presetGridEl!: HTMLElement;
  private speedSliderEl!: HTMLInputElement;
  private speedValueEl!: HTMLElement;
  private strokeFillEl!: HTMLElement;
  private strokeTelemetryEl!: HTMLElement;

  private replayBarEl!: HTMLElement;
  private modalHostEl!: HTMLElement;

  private pendingFoulDecisions: FoulDecisionOption[] = [];
  private frameSummaryTitle = '';
  private frameSummaryDetail = '';

  constructor(root: HTMLElement, actions: HUDActions) {
    this.root = root;
    this.actions = actions;
    this.buildBaseLayout();

    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'Escape' && this.activeModal && this.activeModal !== 'foul_decision') {
          e.preventDefault();
          this.closeModal();
          return;
        }
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        if (e.code === 'KeyH' && !e.repeat) {
          this.toggleModal('help');
        } else if (e.code === 'KeyM' && !e.repeat) {
          this.toggleModal('lobby');
        }
      },
      true
    );
  }

  private buildBaseLayout(): void {
    this.root.innerHTML = `
      <div class="top-bar">
        <div class="glass-panel brand-cluster hud-interactive">
          <div class="brand-logo"><span class="brand-dot"></span>PureCue</div>
          <span id="hud-discipline-badge" class="badge-pill">中式八球</span>
          <button class="hud-btn primary" id="btn-open-lobby">赛事与玩法 (M)</button>
        </div>

        <div class="scoreboard-wrap">
          <div class="glass-panel scoreboard hud-interactive" id="hud-scoreboard"></div>
          <div class="glass-panel context-subbar hud-interactive" id="hud-context-subbar" style="display:none;"></div>
        </div>

        <div class="glass-panel top-actions hud-interactive">
          <span class="perf-pill" id="hud-perf-pill">120 FPS · 2000Hz</span>
          <button class="hud-btn" id="btn-open-workshop">球杆与球房工坊</button>
          <button class="hud-btn" id="btn-open-rules">规则与视角校准</button>
          <button class="hud-btn" id="btn-open-drills">特训与辅助线</button>
          <button class="hud-btn" id="btn-open-replay">即时回放 (P)</button>
          <button class="hud-btn" id="btn-chalk">擦巧克 (C)</button>
          <button class="hud-btn" id="btn-open-help">键位 (H)</button>
        </div>
      </div>

      <div class="glass-panel shot-banner hidden" id="hud-banner">
        <div class="shot-banner-title" id="hud-banner-title"></div>
        <div class="shot-banner-detail" id="hud-banner-detail"></div>
      </div>

      <div class="bottom-dock">
        <div class="glass-panel spin-panel hud-interactive" id="hud-spin-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-weight:700;font-size:12px;">母球打点 & 抬杆角</span>
            <button class="hud-btn" id="btn-reset-spin" style="padding:2px 7px;font-size:11px;">中心点 (0)</button>
          </div>
          <div class="spin-row">
            <div class="cueball-pad" id="hud-cueball-pad" title="拖动或右键调整高/低/左/右塞打点">
              <div class="cueball-safe-ring" id="hud-safe-ring"></div>
              <div class="cueball-cross-h"></div>
              <div class="cueball-cross-v"></div>
              <div class="cueball-tip-dot" id="hud-tip-dot" style="left:50%;top:50%;"></div>
            </div>
            <div class="elev-col">
              <span style="font-size:11px;color:var(--text-muted);">抬杆</span>
              <input type="range" min="0" max="78" step="0.5" value="0" class="elev-slider" id="hud-elev-slider" />
              <span id="hud-elev-val" style="font-weight:700;font-size:12px;">0.0°</span>
            </div>
          </div>
          <div class="telemetry-mini" id="hud-spin-telemetry">中心纯平击 · 巧克 100%</div>
        </div>

        <div class="posture-strip">
          <div class="glass-panel posture-row hud-interactive" id="hud-practice-row" style="display:none;"></div>
          <div class="glass-panel posture-row hud-interactive" id="hud-posture-row"></div>
        </div>

        <div class="glass-panel stroke-panel hud-interactive" id="hud-stroke-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-weight:700;font-size:12px;">力度预设 (1-7) & 拟真出杆</span>
            <button class="hud-btn" id="btn-save-preset" style="padding:2px 7px;font-size:11px;" title="将当前球速与打点存入当前档位">存入档位</button>
          </div>
          <div class="preset-grid" id="hud-preset-grid"></div>
          <div class="speed-slider-row">
            <span style="font-size:11px;color:var(--text-muted);">初速</span>
            <input type="range" min="0.35" max="11.2" step="0.05" value="2.60" id="hud-speed-slider" />
            <span id="hud-speed-val" style="font-weight:700;min-width:54px;text-align:right;">2.60 m/s</span>
          </div>
          <div class="stroke-track" id="hud-stroke-track" title="按住向下拉杆蓄力，向上推杆击球 (或按住键盘 S 键移动鼠标)">
            <div class="stroke-fill" id="hud-stroke-fill"></div>
            <span class="stroke-track-label">按住此处(或按住 S)上下拉杆出杆</span>
          </div>
          <button class="hud-btn primary" id="btn-fire-preset" style="justify-content:center;padding:8px;">
            按预设力度精准出杆 (Enter)
          </button>
          <div class="telemetry-mini" id="hud-stroke-telemetry">待出杆 · 按住 Shift 进入 0.14x 精密微调</div>
        </div>
      </div>

      <div class="glass-panel replay-bar hud-interactive" id="hud-replay-bar" style="display:none;"></div>
      <div id="hud-modal-host"></div>
    `;

    this.brandDisciplineBadge = this.root.querySelector('#hud-discipline-badge')!;
    this.scoreboardEl = this.root.querySelector('#hud-scoreboard')!;
    this.contextSubbarEl = this.root.querySelector('#hud-context-subbar')!;
    this.perfPillEl = this.root.querySelector('#hud-perf-pill')!;
    this.bannerEl = this.root.querySelector('#hud-banner')!;
    this.bannerTitleEl = this.root.querySelector('#hud-banner-title')!;
    this.bannerDetailEl = this.root.querySelector('#hud-banner-detail')!;

    this.tipDotEl = this.root.querySelector('#hud-tip-dot')!;
    this.safeRingEl = this.root.querySelector('#hud-safe-ring')!;
    this.elevSliderEl = this.root.querySelector('#hud-elev-slider')!;
    this.elevValueEl = this.root.querySelector('#hud-elev-val')!;
    this.spinTelemetryEl = this.root.querySelector('#hud-spin-telemetry')!;

    this.postureRowEl = this.root.querySelector('#hud-posture-row')!;
    this.practiceRowEl = this.root.querySelector('#hud-practice-row')!;

    this.presetGridEl = this.root.querySelector('#hud-preset-grid')!;
    this.speedSliderEl = this.root.querySelector('#hud-speed-slider')!;
    this.speedValueEl = this.root.querySelector('#hud-speed-val')!;
    this.strokeFillEl = this.root.querySelector('#hud-stroke-fill')!;
    this.strokeTelemetryEl = this.root.querySelector('#hud-stroke-telemetry')!;

    this.replayBarEl = this.root.querySelector('#hud-replay-bar')!;
    this.modalHostEl = this.root.querySelector('#hud-modal-host')!;

    this.bindCoreHudInteractions();
  }

  private bindCoreHudInteractions(): void {
    this.root.querySelector('#btn-open-lobby')!.addEventListener('click', () => this.toggleModal('lobby'));
    this.root.querySelector('#btn-open-workshop')!.addEventListener('click', () => this.toggleModal('workshop'));
    this.root.querySelector('#btn-open-rules')!.addEventListener('click', () => this.toggleModal('rules_ergonomics'));
    this.root.querySelector('#btn-open-drills')!.addEventListener('click', () => this.toggleModal('drills_aids'));
    this.root.querySelector('#btn-open-replay')!.addEventListener('click', () => this.actions.onOpenReplay());
    this.root.querySelector('#btn-chalk')!.addEventListener('click', () => this.actions.onChalkCue());
    this.root.querySelector('#btn-open-help')!.addEventListener('click', () => this.toggleModal('help'));

    this.root.querySelector('#btn-reset-spin')!.addEventListener('click', () => {
      this.actions.onSetSpinAndElevation(0, 0, 0);
    });

    // Interactive Cue-Ball English Spin Pad
    const pad = this.root.querySelector('#hud-cueball-pad') as HTMLElement;
    let padDragging = false;
    const updatePadFromPointer = (clientX: number, clientY: number) => {
      const rect = pad.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
      let tx = nx / 0.82;
      let ty = ny / 0.82;
      const mag = Math.hypot(tx, ty);
      if (mag > 1) {
        tx /= mag;
        ty /= mag;
      }
      this.actions.onSetSpinAndElevation(tx, ty, parseFloat(this.elevSliderEl.value));
    };

    pad.addEventListener('pointerdown', (e) => {
      padDragging = true;
      pad.setPointerCapture(e.pointerId);
      updatePadFromPointer(e.clientX, e.clientY);
    });
    pad.addEventListener('pointermove', (e) => {
      if (padDragging) updatePadFromPointer(e.clientX, e.clientY);
    });
    pad.addEventListener('pointerup', () => {
      padDragging = false;
    });

    this.elevSliderEl.addEventListener('input', () => {
      const deg = parseFloat(this.elevSliderEl.value);
      const curTx = (parseFloat(this.tipDotEl.style.left) - 50) / 40;
      const curTy = -(parseFloat(this.tipDotEl.style.top) - 50) / 40;
      this.actions.onSetSpinAndElevation(curTx, curTy, deg);
    });

    this.speedSliderEl.addEventListener('input', () => {
      const spd = parseFloat(this.speedSliderEl.value);
      this.speedValueEl.textContent = `${spd.toFixed(2)} m/s`;
      this.actions.onSetExactSpeed(spd);
    });

    this.root.querySelector('#btn-fire-preset')!.addEventListener('click', () => {
      this.actions.onTriggerPresetStrike();
    });

    this.root.querySelector('#btn-save-preset')!.addEventListener('click', () => {
      const activeIdx = Array.from(this.presetGridEl.children).findIndex((el) =>
        el.classList.contains('active')
      );
      this.actions.onSaveCurrentToPreset(activeIdx >= 0 ? activeIdx : 0);
      this.showBanner('已保存至当前力度档位', '包含当前球速、高低左右打点与抬杆角');
    });

    // Interactive Touch/Mouse Cue Stroke Track
    const track = this.root.querySelector('#hud-stroke-track') as HTMLElement;
    let trackDragging = false;
    let lastTrackY = 0;
    track.addEventListener('pointerdown', (e) => {
      trackDragging = true;
      lastTrackY = e.clientY;
      track.setPointerCapture(e.pointerId);
      this.actions.onManualTrackStrokeStart();
    });
    track.addEventListener('pointermove', (e) => {
      if (!trackDragging) return;
      const dy = e.clientY - lastTrackY;
      lastTrackY = e.clientY;
      this.actions.onManualTrackStrokeDelta(dy * 1.45);
    });
    track.addEventListener('pointerup', () => {
      trackDragging = false;
      this.actions.onManualTrackStrokeEnd();
    });
  }

  public showBanner(titleZh: string, detailZh: string, durationMs = 3600): void {
    this.bannerTitleEl.textContent = titleZh;
    this.bannerDetailEl.textContent = detailZh;
    this.bannerEl.classList.remove('hidden');
    if (this.bannerTimer !== null) window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => {
      this.bannerEl.classList.add('hidden');
    }, durationMs);
  }

  public showSnookerFoulDecisionModal(decisions: FoulDecisionOption[]): void {
    this.pendingFoulDecisions = decisions;
    this.activeModal = 'foul_decision';
    this.renderActiveModal();
  }

  public showFrameOverModal(titleZh: string, detailZh: string): void {
    this.frameSummaryTitle = titleZh;
    this.frameSummaryDetail = detailZh;
    this.activeModal = 'frame_over';
    this.renderActiveModal();
  }

  public toggleModal(id: ActiveModalId): void {
    if (this.activeModal === id) {
      this.closeModal();
    } else {
      this.activeModal = id;
      this.renderActiveModal();
    }
  }

  public closeModal(): void {
    this.activeModal = null;
    this.modalHostEl.innerHTML = '';
  }

  // Context snapshot fed by main game state when rendering modals or live HUD
  private stateSnapshot: {
    discipline: DisciplineId;
    mode: GameMode;
    aiDifficulty: AIDifficulty;
    rules: CueSportRuleEngine;
    cue: CueSpec;
    conditions: TableConditionSpec;
    ergonomics: CameraErgonomicsConfig;
    aids: TrainingAidsConfig;
    presets: PowerPreset[];
    activePresetIdx: number;
    quality: QualityPresetId;
    volume: number;
    shotHistory: ShotRecord[];
    replay: ShotReplaySystem;
  } | null = null;

  public bindStateSnapshot(snap: NonNullable<StudioHUDController['stateSnapshot']>): void {
    this.stateSnapshot = snap;
  }

  /**
   * High-frequency HUD refresh (only mutates changed text/transforms).
   */
  public syncLiveHUD(params: {
    fps: number;
    tipOffsetX: number;
    tipOffsetY: number;
    userElevDeg: number;
    effectiveElevDeg: number;
    squirtDeg: number;
    pullBackMeters: number;
    selectedSpeedMs: number;
    posture: PlayerPosture;
    isZoomed: boolean;
    sandboxDrag: boolean;
    hasBookmark: boolean;
    lastShotRecord: ShotRecord | null;
    lastStrokeTelemetry: StrokeTelemetry | null;
  }): void {
    if (!this.stateSnapshot) return;
    const { discipline, mode, rules, cue, presets, activePresetIdx, replay, shotHistory } =
      this.stateSnapshot;

    this.brandDisciplineBadge.textContent = DISCIPLINE_META[discipline].shortZh;
    this.perfPillEl.textContent = `${Math.round(params.fps)} FPS · 2000Hz`;

    // 1. Scoreboard
    const p0Sub = this.formatPlayerTargetLabel(rules, 0);
    const p1Sub = this.formatPlayerTargetLabel(rules, 1);
    const modeTag =
      mode === 'practice'
        ? '自由练球'
        : mode === 'drill'
          ? '专项特训'
          : `局分 ${rules.framesWon[0]} - ${rules.framesWon[1]} (抢${rules.config.raceTo})`;

    this.scoreboardEl.innerHTML = `
      <div class="player-card ${rules.currentPlayer === 0 ? 'active-turn' : ''}">
        <div>
          <div class="player-name">${rules.playerNames[0]}</div>
          <div class="player-sub">${p0Sub}</div>
        </div>
        <div class="player-score">${rules.scores[0]}</div>
      </div>
      <div class="frame-mid">
        ${modeTag}${rules.currentBreak > 0 ? ` · 连杆 ${rules.currentBreak}` : ''}
      </div>
      ${
        mode === 'practice' || mode === 'drill'
          ? `<div class="player-card"><div class="player-sub">单杆最高: ${rules.highestBreaks[0]}</div></div>`
          : `<div class="player-card ${rules.currentPlayer === 1 ? 'active-turn' : ''}">
              <div class="player-score">${rules.scores[1]}</div>
              <div style="text-align:right;">
                <div class="player-name">${rules.playerNames[1]}</div>
                <div class="player-sub">${p1Sub}</div>
              </div>
            </div>`
      }
    `;

    // 2. Contextual subbar (Snooker color nomination / Pool Call-Pocket / Ball-in-Hand prompt)
    this.renderContextSubbar(rules);

    // 3. Cue-ball spin pad & safe miscue ring
    const tipProf = TIP_PHYSICS[cue.tipHardness];
    const chalkFactor = 0.56 + 0.44 * cue.chalkLevel;
    const safeFrac = (tipProf.maxSafeOffsetRatio * chalkFactor) / 0.8;
    const ringPct = Math.min(94, Math.max(46, safeFrac * 82));
    this.safeRingEl.style.width = `${ringPct}%`;
    this.safeRingEl.style.height = `${ringPct}%`;

    this.tipDotEl.style.left = `${50 + params.tipOffsetX * 40}%`;
    this.tipDotEl.style.top = `${50 - params.tipOffsetY * 40}%`;

    if (document.activeElement !== this.elevSliderEl) {
      this.elevSliderEl.value = params.userElevDeg.toFixed(1);
    }
    this.elevValueEl.textContent = `${params.effectiveElevDeg.toFixed(1)}°`;

    const sideLabel =
      Math.abs(params.tipOffsetX) < 0.04
        ? '无横塞'
        : params.tipOffsetX > 0
          ? `右塞 +${Math.round(params.tipOffsetX * 100)}%`
          : `左塞 ${Math.round(params.tipOffsetX * 100)}%`;
    const vertLabel =
      Math.abs(params.tipOffsetY) < 0.04
        ? '中杆'
        : params.tipOffsetY > 0
          ? `高杆 +${Math.round(params.tipOffsetY * 100)}%`
          : `低杆 ${Math.round(params.tipOffsetY * 100)}%`;
    this.spinTelemetryEl.textContent = `${vertLabel} · ${sideLabel} · 塞偏 ${params.squirtDeg >= 0 ? '+' : ''}${params.squirtDeg.toFixed(2)}° · 巧克 ${Math.round(cue.chalkLevel * 100)}%`;

    // 4. Posture & Practice Quick Strip
    this.renderPostureAndPracticeRows(params, rules, mode);

    // 5. Power presets & stroke telemetry
    this.renderPresetChips(presets, activePresetIdx);
    if (document.activeElement !== this.speedSliderEl) {
      this.speedSliderEl.value = params.selectedSpeedMs.toFixed(2);
      this.speedValueEl.textContent = `${params.selectedSpeedMs.toFixed(2)} m/s`;
    }
    const pullPct = Math.min(100, (params.pullBackMeters / 0.3) * 100);
    this.strokeFillEl.style.width = `${pullPct.toFixed(1)}%`;

    if (params.lastShotRecord) {
      const r = params.lastShotRecord;
      const st = params.lastStrokeTelemetry;
      this.strokeTelemetryEl.textContent = `上杆: 球速 ${r.initialBallSpeedMs.toFixed(2)} m/s · 转速 ${Math.round(r.initialSpinRpm)} RPM${st ? ` · ${st.tempoRatingZh}` : ''}`;
    }

    // 6. Hide/Show aiming panels vs Replay bar
    const hideAimHud = replay.isReplaying;
    (this.root.querySelector('#hud-spin-panel') as HTMLElement).style.display = hideAimHud ? 'none' : 'flex';
    (this.root.querySelector('#hud-stroke-panel') as HTMLElement).style.display = hideAimHud ? 'none' : 'flex';
    this.replayBarEl.style.display = replay.isReplaying ? 'flex' : 'none';
    if (replay.isReplaying) {
      this.renderReplayBar(replay, shotHistory);
    }
  }

  private renderContextSubbar(rules: CueSportRuleEngine): void {
    // Show Snooker Color Nomination pills when on nominated color
    const isSnookerNom =
      (rules.discipline === 'snooker15' || rules.discipline === 'snooker6') &&
      !rules.snookerOnRed &&
      !rules.isInClearancePhase &&
      rules.mode !== 'practice';

    const needCallPocket =
      (rules.discipline === 'heyball' || rules.discipline === 'american8') &&
      rules.config.callPocket !== 'none' &&
      rules.mode !== 'practice' &&
      (rules.config.callPocket === 'all_shots' ||
        (!rules.poolOpenTable && rules.scores[rules.currentPlayer] >= 7));

    if (rules.ballInHand) {
      const zoneZh =
        rules.ballInHand === 'd_zone'
          ? 'D 区内'
          : rules.ballInHand === 'behind_head_string'
            ? '开球线后方'
            : '全台面任意位置';
      this.contextSubbarEl.style.display = 'flex';
      this.contextSubbarEl.innerHTML = `<span style="color:#fde047;font-weight:700;">自由球放置 (${zoneZh})：直接用鼠标在台布上拖动母球调整位置，可按 T 切俯视更直观</span>`;
      return;
    }

    if (isSnookerNom) {
      const colors = [
        { id: 22, label: '黄 2', hex: '#eab308' },
        { id: 23, label: '绿 3', hex: '#16a34a' },
        { id: 24, label: '棕 4', hex: '#92400e' },
        { id: 25, label: '蓝 5', hex: '#2563eb' },
        { id: 26, label: '粉 6', hex: '#ec4899' },
        { id: 27, label: '黑 7', hex: '#334155' },
      ];
      this.contextSubbarEl.style.display = 'flex';
      this.contextSubbarEl.innerHTML =
        `<span style="color:#cbd5e1;">指定彩球：</span>` +
        colors
          .map(
            (c) =>
              `<button class="hud-btn ${rules.nominatedColorId === c.id ? 'active' : ''}" data-nom="${c.id}" style="padding:3px 8px;">
                <span style="width:8px;height:8px;border-radius:50%;background:${c.hex};display:inline-block;"></span>${c.label}
              </button>`
          )
          .join('');
      this.contextSubbarEl.querySelectorAll('[data-nom]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cid = Number((btn as HTMLElement).dataset.nom);
          this.actions.onNominateSnookerColor(cid);
        });
      });
      return;
    }

    if (needCallPocket) {
      const pNames = ['左上底袋', '上方中袋', '右上底袋', '左下底袋', '下方中袋', '右下底袋'];
      this.contextSubbarEl.style.display = 'flex';
      this.contextSubbarEl.innerHTML =
        `<span style="color:#fde047;font-weight:600;">指袋制选袋：</span>` +
        pNames
          .map(
            (nm, idx) =>
              `<button class="hud-btn ${rules.calledPocketIndex === idx ? 'active' : ''}" data-pkt="${idx}" style="padding:3px 8px;">${nm}</button>`
          )
          .join('');
      this.contextSubbarEl.querySelectorAll('[data-pkt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.actions.onCallPoolPocket(Number((btn as HTMLElement).dataset.pkt));
        });
      });
      return;
    }

    this.contextSubbarEl.style.display = 'none';
  }

  private renderPostureAndPracticeRows(
    params: {
      posture: PlayerPosture;
      isZoomed: boolean;
      sandboxDrag: boolean;
      hasBookmark: boolean;
    },
    rules: CueSportRuleEngine,
    mode: GameMode
  ): void {
    const keySig = `${params.posture}_${params.isZoomed}_${params.sandboxDrag}_${params.hasBookmark}_${mode}_${rules.discipline}_${rules.activeCueBallId}`;
    if (this.postureRowEl.dataset.sig === keySig) return;
    this.postureRowEl.dataset.sig = keySig;

    this.postureRowEl.innerHTML = `
      <button class="hud-btn ${params.posture === 'stance' ? 'active' : ''}" data-pos="stance">趴杆瞄准 (Space)</button>
      <button class="hud-btn ${params.posture === 'standing_line' ? 'active' : ''}" data-pos="standing_line">站立顺线 (Space)</button>
      <button class="hud-btn ${params.posture === 'free_walk' ? 'active' : ''}" data-pos="free_walk">自由绕台巡视 (F)</button>
      <button class="hud-btn ${params.posture === 'overhead_2d' ? 'active' : ''}" data-pos="overhead_2d">俯视全景 (T)</button>
      <button class="hud-btn ${params.isZoomed ? 'active' : ''}" id="btn-zoom-toggle">主视眼聚焦 (Z)</button>
    `;

    this.postureRowEl.querySelectorAll('[data-pos]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.onSetPosture((btn as HTMLElement).dataset.pos as PlayerPosture);
      });
    });
    this.postureRowEl.querySelector('#btn-zoom-toggle')!.addEventListener('click', () => {
      this.actions.onToggleZoom();
    });

    const isPractice = mode === 'practice' || mode === 'drill';
    const isFreePyramid = rules.discipline === 'pyramid' && rules.config.pyramidAnyCueBall && !rules.isBreakShot;

    if (isPractice || isFreePyramid) {
      this.practiceRowEl.style.display = 'flex';
      this.practiceRowEl.innerHTML = `
        ${
          isPractice
            ? `<button class="hud-btn gold" id="btn-retry-shot">重打上一杆 (R)</button>
               <button class="hud-btn ${params.sandboxDrag ? 'active' : ''}" id="btn-sandbox-drag">任意摆球沙盒 (B)</button>
               <button class="hud-btn" id="btn-save-bm">保存球型快照</button>
               ${params.hasBookmark ? `<button class="hud-btn" id="btn-load-bm">读取快照</button>` : ''}`
            : ''
        }
        ${
          isFreePyramid
            ? `<button class="hud-btn active" id="btn-cycle-cb">切换俄式击打母球 (Tab · 当前 #${rules.activeCueBallId})</button>`
            : ''
        }
      `;
      this.practiceRowEl.querySelector('#btn-retry-shot')?.addEventListener('click', () => this.actions.onRetryLastShot());
      this.practiceRowEl.querySelector('#btn-sandbox-drag')?.addEventListener('click', () => this.actions.onToggleSandboxDrag());
      this.practiceRowEl.querySelector('#btn-save-bm')?.addEventListener('click', () => this.actions.onSavePositionBookmark());
      this.practiceRowEl.querySelector('#btn-load-bm')?.addEventListener('click', () => this.actions.onLoadPositionBookmark());
      this.practiceRowEl.querySelector('#btn-cycle-cb')?.addEventListener('click', () => this.actions.onCycleCueBall());
    } else {
      this.practiceRowEl.style.display = 'none';
    }
  }

  private renderPresetChips(presets: PowerPreset[], activeIdx: number): void {
    const sig = `${activeIdx}_${presets.map((p) => p.cueSpeedMs.toFixed(2)).join(',')}`;
    if (this.presetGridEl.dataset.sig === sig) return;
    this.presetGridEl.dataset.sig = sig;

    this.presetGridEl.innerHTML = presets
      .map(
        (p, idx) =>
          `<div class="preset-chip ${idx === activePresetIdxValue(activeIdx) ? 'active' : ''}" data-pidx="${idx}" title="${p.name}: ${p.description}">
            ${idx + 1}档
          </div>`
      )
      .join('');

    function activePresetIdxValue(i: number) {
      return i;
    }

    this.presetGridEl.querySelectorAll('[data-pidx]').forEach((el) => {
      el.addEventListener('click', () => {
        this.actions.onSelectPowerPreset(Number((el as HTMLElement).dataset.pidx));
      });
    });
  }

  private renderReplayBar(replay: ShotReplaySystem, history: ShotRecord[]): void {
    const rec = replay.activeRecord;
    if (!rec) return;

    const sig = `${rec.shotNumber}_${history.length}_${replay.cameraMode}_${replay.playbackSpeed}_${replay.isPaused}`;
    if (this.replayBarEl.dataset.sig === sig) {
      // Fast zero-DOM-churn scrubber & clock update at 120/160Hz!
      const scrub = this.replayBarEl.querySelector('#replay-scrubber') as HTMLInputElement | null;
      const clock = this.replayBarEl.querySelector('#replay-clock') as HTMLElement | null;
      if (scrub && document.activeElement !== scrub) {
        scrub.value = replay.currentTime.toFixed(3);
      }
      if (clock) {
        clock.textContent = `${replay.currentTime.toFixed(2)}s / ${rec.duration.toFixed(2)}s`;
      }
      return;
    }
    this.replayBarEl.dataset.sig = sig;

    const camModes: Array<{ id: ReplayCameraMode; label: string }> = [
      { id: 'pov', label: '第一人称' },
      { id: 'broadcast', label: 'TV转播' },
      { id: 'follow_cue', label: '母球跟随' },
      { id: 'pocket_closeup', label: '袋口特写' },
      { id: 'free_orbit', label: '自由环绕' },
    ];
    const speeds = [0.1, 0.25, 0.5, 1.0, 2.0];

    this.replayBarEl.innerHTML = `
      <div class="replay-row">
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="badge-pill">120Hz 多机位回放</span>
          <select id="replay-shot-select" style="background:#141a24;color:#f8fafc;border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:4px 8px;font-size:12px;min-width:196px;">
            ${history
              .map(
                (h, idx) =>
                  `<option value="${idx}" ${h.shotNumber === rec.shotNumber ? 'selected' : ''}>第 ${h.shotNumber} 杆 · ${h.playerName} (${h.initialBallSpeedMs.toFixed(1)}m/s)</option>`
              )
              .join('')}
          </select>
        </div>
        <div style="display:flex;gap:5px;">
          ${camModes
            .map(
              (cm) =>
                `<button class="hud-btn ${replay.cameraMode === cm.id ? 'active' : ''}" data-rcam="${cm.id}" style="padding:4px 8px;">${cm.label}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="replay-row">
        <button class="hud-btn primary" id="btn-replay-playpause" style="min-width:64px;justify-content:center;">
          ${replay.isPaused ? '播放' : '暂停'}
        </button>
        <input type="range" id="replay-scrubber" min="0" max="${rec.duration.toFixed(3)}" step="0.008" value="${replay.currentTime.toFixed(3)}" style="flex:1;accent-color:var(--accent-cyan);" />
        <span id="replay-clock" style="font-variant-numeric:tabular-nums;font-size:12px;min-width:92px;text-align:right;white-space:nowrap;">
          ${replay.currentTime.toFixed(2)}s / ${rec.duration.toFixed(2)}s
        </span>
      </div>

      <div class="replay-row">
        <div style="display:flex;gap:4px;align-items:center;">
          <span style="font-size:11.5px;color:var(--text-muted);">慢放倍率：</span>
          ${speeds
            .map(
              (s) =>
                `<button class="hud-btn ${Math.abs(replay.playbackSpeed - s) < 0.01 ? 'active' : ''}" data-rspd="${s}" style="padding:3px 7px;">${s}x</button>`
            )
            .join('')}
        </div>
        <div style="display:flex;gap:6px;">
          <button class="hud-btn" id="btn-export-replay">导出回放 JSON</button>
          <button class="hud-btn gold" id="btn-exit-replay">退出回放继续击球 (P)</button>
        </div>
      </div>
    `;

    this.replayBarEl.querySelector('#btn-replay-playpause')!.addEventListener('click', () => {
      this.actions.onReplayTogglePause();
    });
    this.replayBarEl.querySelector('#replay-scrubber')!.addEventListener('input', (e) => {
      this.actions.onReplaySeek(parseFloat((e.target as HTMLInputElement).value));
    });
    this.replayBarEl.querySelector('#replay-shot-select')!.addEventListener('change', (e) => {
      this.actions.onOpenReplay(Number((e.target as HTMLSelectElement).value));
    });
    this.replayBarEl.querySelectorAll('[data-rcam]').forEach((b) => {
      b.addEventListener('click', () => {
        this.actions.onReplaySetCamera((b as HTMLElement).dataset.rcam as ReplayCameraMode);
      });
    });
    this.replayBarEl.querySelectorAll('[data-rspd]').forEach((b) => {
      b.addEventListener('click', () => {
        this.actions.onReplaySetSpeed(parseFloat((b as HTMLElement).dataset.rspd!));
      });
    });
    this.replayBarEl.querySelector('#btn-export-replay')!.addEventListener('click', () => {
      this.actions.onExportReplayJson();
    });
    this.replayBarEl.querySelector('#btn-exit-replay')!.addEventListener('click', () => {
      this.actions.onCloseReplay();
    });
  }

  private formatPlayerTargetLabel(rules: CueSportRuleEngine, playerIdx: 0 | 1): string {
    if (rules.mode === 'practice') return '单人自由练球 & 沙盒';
    if (rules.mode === 'drill') return '专项线路特训';

    switch (rules.discipline) {
      case 'heyball':
      case 'american8': {
        if (rules.poolOpenTable) return '开放球权 (全色/花色待定)';
        const grp = rules.playerGroups[playerIdx];
        if (rules.scores[playerIdx] >= 7) return '决胜目标：8 号黑球';
        return grp === 'solids'
          ? `全色球 1-7 (已进 ${rules.scores[playerIdx]}/7)`
          : `花色球 9-15 (已进 ${rules.scores[playerIdx]}/7)`;
      }
      case 'american9':
        return `目标：最小号球 (抢 ${rules.config.raceTo})`;
      case 'snooker15':
      case 'snooker6': {
        if (rules.currentPlayer !== playerIdx) return `最高单杆 ${rules.highestBreaks[playerIdx]}`;
        if (rules.isFreeBallActive) return '当前：自由球 (Free Ball)';
        if (rules.isInClearancePhase) return '当前：按序清彩阶段';
        return rules.snookerOnRed ? '当前目标：红球 (1分)' : '当前目标：指定彩球';
      }
      case 'pyramid':
        return `已进 ${rules.scores[playerIdx]}/${rules.config.raceTo} 球`;
      case 'carom3':
      case 'carom1':
        return `${playerIdx === 0 ? '主球：白球' : '主球：黄点球'} (目标 ${rules.config.raceTo} 分)`;
    }
  }

  public renderActiveModal(): void {
    if (!this.activeModal || !this.stateSnapshot) {
      this.modalHostEl.innerHTML = '';
      return;
    }

    const s = this.stateSnapshot;

    if (this.activeModal === 'lobby') {
      this.renderLobbyModal(s);
    } else if (this.activeModal === 'workshop') {
      this.renderWorkshopModal(s);
    } else if (this.activeModal === 'rules_ergonomics') {
      this.renderRulesErgonomicsModal(s);
    } else if (this.activeModal === 'drills_aids') {
      this.renderDrillsAndAidsModal(s);
    } else if (this.activeModal === 'help') {
      this.renderHelpModal();
    } else if (this.activeModal === 'foul_decision') {
      this.renderFoulDecisionModal();
    } else if (this.activeModal === 'frame_over') {
      this.renderFrameOverModal(s);
    }
  }

  private renderLobbyModal(s: NonNullable<StudioHUDController['stateSnapshot']>): void {
    let selDisc = s.discipline;
    let selMode: GameMode = s.mode === 'drill' ? 'vs_ai' : s.mode;
    let selAi: AIDifficulty = s.aiDifficulty;

    const draw = () => {
      this.modalHostEl.innerHTML = `
        <div class="modal-backdrop hud-interactive">
          <div class="modal-card">
            <div class="modal-header">
              <div class="modal-title">赛事与玩法选择大厅 (8 大官方规则体系)</div>
              <button class="hud-btn" id="modal-close">返回球台 (Esc)</button>
            </div>
            <div class="modal-body">
              <div>
                <div class="form-section-title">1. 选择台球运动项目 (真实物理球台尺寸、袋口几何与球重)</div>
                <div class="grid-cards">
                  ${(Object.keys(DISCIPLINE_META) as DisciplineId[])
                    .map(
                      (d) => `
                    <div class="choice-card ${selDisc === d ? 'selected' : ''}" data-disc="${d}">
                      <div class="choice-card-title">${DISCIPLINE_META[d].titleZh}</div>
                      <div class="choice-card-desc">${DISCIPLINE_META[d].descZh}</div>
                    </div>`
                    )
                    .join('')}
                </div>
              </div>

              <div class="grid-2">
                <div>
                  <div class="form-section-title">2. 对战与练球模式</div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button class="hud-btn ${selMode === 'vs_ai' ? 'active' : ''}" data-mode="vs_ai">单机人机对战 (VS AI)</button>
                    <button class="hud-btn ${selMode === 'hotseat_2p' ? 'active' : ''}" data-mode="hotseat_2p">同机双人对战 (2P)</button>
                    <button class="hud-btn ${selMode === 'practice' ? 'active' : ''}" data-mode="practice">单人自由练球 & 沙盒</button>
                  </div>
                </div>

                <div style="${selMode === 'vs_ai' ? '' : 'opacity:0.4;pointer-events:none;'}">
                  <div class="form-section-title">3. 物理推演 AI 对手水平</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${(
                      [
                        ['novice', '球房新手'],
                        ['amateur', '协会进阶'],
                        ['semipro', '省赛高手'],
                        ['master', '巡回赛宗师'],
                      ] as Array<[AIDifficulty, string]>
                    )
                      .map(
                        ([id, lbl]) =>
                          `<button class="hud-btn ${selAi === id ? 'active' : ''}" data-ai="${id}">${lbl}</button>`
                      )
                      .join('')}
                  </div>
                </div>
              </div>

              <div style="display:flex;justify-content:flex-end;gap:10px;padding-top:6px;">
                <button class="hud-btn" id="btn-goto-drills">前往专项特训题库 →</button>
                <button class="hud-btn primary" id="btn-launch-match" style="padding:9px 22px;font-size:13.5px;">
                  立即开球进入球房
                </button>
              </div>
            </div>
          </div>
        </div>
      `;

      this.modalHostEl.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());
      this.modalHostEl.querySelectorAll('[data-disc]').forEach((el) => {
        el.addEventListener('click', () => {
          selDisc = (el as HTMLElement).dataset.disc as DisciplineId;
          draw();
        });
      });
      this.modalHostEl.querySelectorAll('[data-mode]').forEach((el) => {
        el.addEventListener('click', () => {
          selMode = (el as HTMLElement).dataset.mode as GameMode;
          draw();
        });
      });
      this.modalHostEl.querySelectorAll('[data-ai]').forEach((el) => {
        el.addEventListener('click', () => {
          selAi = (el as HTMLElement).dataset.ai as AIDifficulty;
          draw();
        });
      });
      this.modalHostEl.querySelector('#btn-goto-drills')!.addEventListener('click', () => {
        this.toggleModal('drills_aids');
      });
      this.modalHostEl.querySelector('#btn-launch-match')!.addEventListener('click', () => {
        this.closeModal();
        this.actions.onStartNewMatch(selDisc, selMode, selAi);
      });
    };

    draw();
  }

  private renderWorkshopModal(s: NonNullable<StudioHUDController['stateSnapshot']>): void {
    const cue = { ...s.cue };
    const cond = { ...s.conditions };

    this.modalHostEl.innerHTML = `
      <div class="modal-backdrop hud-interactive">
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-title">球杆、皮头与球房物理实验室 (实时驱动 3D 模型与 2000Hz 物理参数)</div>
            <button class="hud-btn" id="modal-close">完成定制 (Esc)</button>
          </div>
          <div class="modal-body">
            <div>
              <div class="form-section-title">快速载入经典名杆原型</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${CUE_PRESETS.map(
                  (p) =>
                    `<button class="hud-btn ${cue.id === p.id ? 'active' : ''}" data-cuepreset="${p.id}">${p.name}</button>`
                ).join('')}
              </div>
            </div>

            <div class="form-section-title">球杆与皮头深度定制 (Custom Cue & Tip)</div>
            <div class="grid-2">
              <div class="control-field">
                <div class="control-field-header"><span>皮头直径 (Tip Diameter)</span><span id="lbl-tipd">${cue.tipDiameterMm.toFixed(1)} mm</span></div>
                <input type="range" id="inp-tipd" min="9.0" max="14.0" step="0.1" value="${cue.tipDiameterMm}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>球杆配重 (Cue Weight)</span><span id="lbl-mass">${cue.massOz.toFixed(1)} oz</span></div>
                <input type="range" id="inp-mass" min="15.0" max="25.0" step="0.2" value="${cue.massOz}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>皮头硬度与材质 (决定抓球极限、弹性与击球音色)</span></div>
                <select id="inp-hardness">
                  ${(Object.keys(TIP_PHYSICS) as TipHardness[])
                    .map(
                      (h) =>
                        `<option value="${h}" ${cue.tipHardness === h ? 'selected' : ''}>${TIP_PHYSICS[h].labelZh}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>前肢塞偏系数 (Squirt / End-Mass)</span><span id="lbl-squirt">${Math.round(cue.shaftDeflectionFactor * 100)}%</span></div>
                <input type="range" id="inp-squirt" min="0" max="1.1" step="0.02" value="${cue.shaftDeflectionFactor}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>前肢木料/科技材质</span></div>
                <select id="inp-shaft">
                  <option value="ash" ${cue.shaftMaterial === 'ash' ? 'selected' : ''}>英国箭纹白蜡木 (Ash Chevron)</option>
                  <option value="maple" ${cue.shaftMaterial === 'maple' ? 'selected' : ''}>北美硬枫木 (Hard Rock Maple)</option>
                  <option value="carbon" ${cue.shaftMaterial === 'carbon' ? 'selected' : ''}>3K 编织黑科技碳纤维 (Carbon LD)</option>
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>先角材质 & 后把木材 & 握把</span></div>
                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
                  <select id="inp-ferrule">
                    <option value="brass" ${cue.ferruleMaterial === 'brass' ? 'selected' : ''}>黄铜先角</option>
                    <option value="titanium" ${cue.ferruleMaterial === 'titanium' ? 'selected' : ''}>钛合金先角</option>
                    <option value="juma" ${cue.ferruleMaterial === 'juma' ? 'selected' : ''}>象牙白 Juma</option>
                    <option value="carbon" ${cue.ferruleMaterial === 'carbon' ? 'selected' : ''}>碳纤先角</option>
                  </select>
                  <select id="inp-butt">
                    <option value="ebony" ${cue.buttWood === 'ebony' ? 'selected' : ''}>非洲乌木</option>
                    <option value="rosewood" ${cue.buttWood === 'rosewood' ? 'selected' : ''}>印度紫檀</option>
                    <option value="birdseye" ${cue.buttWood === 'birdseye' ? 'selected' : ''}>鸟眼枫木</option>
                    <option value="walnut" ${cue.buttWood === 'walnut' ? 'selected' : ''}>北美胡桃木</option>
                    <option value="carbon_matte" ${cue.buttWood === 'carbon_matte' ? 'selected' : ''}>哑光全碳</option>
                  </select>
                  <select id="inp-wrap">
                    <option value="wrapless" ${cue.wrapStyle === 'wrapless' ? 'selected' : ''}>通杆光把</option>
                    <option value="leather" ${cue.wrapStyle === 'leather' ? 'selected' : ''}>压纹真皮</option>
                    <option value="linen" ${cue.wrapStyle === 'linen' ? 'selected' : ''}>爱尔兰亚麻</option>
                    <option value="rubber" ${cue.wrapStyle === 'rubber' ? 'selected' : ''}>竞技防滑胶</option>
                  </select>
                </div>
              </div>

              <label class="checkbox-row">
                <span>旋入尾部加长把 (+24cm 长度与后重心配重)</span>
                <input type="checkbox" id="inp-ext" ${cue.hasExtension ? 'checked' : ''} />
              </label>

              <label class="checkbox-row">
                <span>每杆自动补满巧克粉 (关闭后需按 C 手动擦巧克防滑杆)</span>
                <input type="checkbox" id="inp-autochalk" ${cue.autoChalk ? 'checked' : ''} />
              </label>
            </div>

            <div class="form-section-title">球房环境、台昵、库边与袋口松紧实验室</div>
            <div class="grid-2">
              <div class="control-field">
                <div class="control-field-header"><span>3D 球房空间与声学混响主题</span></div>
                <select id="inp-hall">
                  <option value="crucible_arena" ${cond.hallTheme === 'crucible_arena' ? 'selected' : ''}>克鲁斯堡聚光主赛场 (Crucible TV Arena)</option>
                  <option value="classic_club" ${cond.hallTheme === 'classic_club' ? 'selected' : ''}>紫荆经典胡桃木台球俱乐部 (Classic Club)</option>
                  <option value="modern_studio" ${cond.hallTheme === 'modern_studio' ? 'selected' : ''}>现代极简私享练球工坊 (Minimalist Studio)</option>
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>台昵配色 (Cloth Color)</span></div>
                <select id="inp-clothcolor">
                  ${(Object.keys(CLOTH_COLORS) as ClothColorPreset[])
                    .map(
                      (c) =>
                        `<option value="${c}" ${cond.clothColor === c ? 'selected' : ''}>${CLOTH_COLORS[c].labelZh}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>台昵滑行与滚动速度 (Cloth Speed)</span></div>
                <select id="inp-clothspeed">
                  ${(Object.keys(CLOTH_PHYSICS) as ClothSpeedPreset[])
                    .map(
                      (sp) =>
                        `<option value="${sp}" ${cond.clothSpeed === sp ? 'selected' : ''}>${CLOTH_PHYSICS[sp].labelZh}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header">
                  <span>袋口松紧度无级切削 (实时重塑 3D 袋角!)</span>
                  <span id="lbl-tight">${cond.pocketTightnessDeltaM >= 0 ? '+' : ''}${Math.round(cond.pocketTightnessDeltaM * 1000)} mm</span>
                </div>
                <input type="range" id="inp-tight" min="-0.006" max="0.010" step="0.001" value="${cond.pocketTightnessDeltaM}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>库边橡胶弹性倍率</span><span id="lbl-cush">${Math.round(cond.cushionRestitutionScale * 100)}%</span></div>
                <input type="range" id="inp-cush" min="0.85" max="1.08" step="0.01" value="${cond.cushionRestitutionScale}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>球面摩擦带球系数 (Throw μ)</span><span id="lbl-throw">${cond.ballFrictionCoeff.toFixed(3)}</span></div>
                <input type="range" id="inp-throw" min="0.030" max="0.095" step="0.005" value="${cond.ballFrictionCoeff}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>画质与高刷性能档位 (适配 Apple M5 / 160Hz)</span></div>
                <select id="inp-quality">
                  <option value="competitive_160" ${s.quality === 'competitive_160' ? 'selected' : ''}>160Hz 极速竞技档 (低负载满帧)</option>
                  <option value="balanced_high" ${s.quality === 'balanced_high' ? 'selected' : ''}>均衡高画质档 (推荐 · 2K 软阴影)</option>
                  <option value="ultra_cinema" ${s.quality === 'ultra_cinema' ? 'selected' : ''}>4K 极致超采样光影档</option>
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>物理合成器主音量</span><span id="lbl-vol">${Math.round(s.volume * 100)}%</span></div>
                <input type="range" id="inp-vol" min="0" max="1" step="0.02" value="${s.volume}" />
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());

    this.modalHostEl.querySelectorAll('[data-cuepreset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = CUE_PRESETS.find((x) => x.id === (btn as HTMLElement).dataset.cuepreset);
        if (found) {
          this.actions.onUpdateCue({ ...found });
          this.renderActiveModal();
        }
      });
    });

    const emitCue = () => {
      cue.id = 'custom';
      cue.tipDiameterMm = parseFloat((this.modalHostEl.querySelector('#inp-tipd') as HTMLInputElement).value);
      cue.massOz = parseFloat((this.modalHostEl.querySelector('#inp-mass') as HTMLInputElement).value);
      cue.tipHardness = (this.modalHostEl.querySelector('#inp-hardness') as HTMLSelectElement).value as TipHardness;
      cue.shaftDeflectionFactor = parseFloat((this.modalHostEl.querySelector('#inp-squirt') as HTMLInputElement).value);
      cue.shaftMaterial = (this.modalHostEl.querySelector('#inp-shaft') as HTMLSelectElement).value as ShaftMaterial;
      cue.ferruleMaterial = (this.modalHostEl.querySelector('#inp-ferrule') as HTMLSelectElement).value as FerruleMaterial;
      cue.buttWood = (this.modalHostEl.querySelector('#inp-butt') as HTMLSelectElement).value as ButtWood;
      cue.wrapStyle = (this.modalHostEl.querySelector('#inp-wrap') as HTMLSelectElement).value as WrapStyle;
      cue.hasExtension = (this.modalHostEl.querySelector('#inp-ext') as HTMLInputElement).checked;
      cue.autoChalk = (this.modalHostEl.querySelector('#inp-autochalk') as HTMLInputElement).checked;

      (this.modalHostEl.querySelector('#lbl-tipd') as HTMLElement).textContent = `${cue.tipDiameterMm.toFixed(1)} mm`;
      (this.modalHostEl.querySelector('#lbl-mass') as HTMLElement).textContent = `${cue.massOz.toFixed(1)} oz`;
      (this.modalHostEl.querySelector('#lbl-squirt') as HTMLElement).textContent = `${Math.round(cue.shaftDeflectionFactor * 100)}%`;

      this.actions.onUpdateCue({ ...cue });
    };

    for (const sel of ['#inp-tipd', '#inp-mass', '#inp-hardness', '#inp-squirt', '#inp-shaft', '#inp-ferrule', '#inp-butt', '#inp-wrap', '#inp-ext', '#inp-autochalk']) {
      this.modalHostEl.querySelector(sel)!.addEventListener('input', emitCue);
    }

    const emitCond = () => {
      cond.hallTheme = (this.modalHostEl.querySelector('#inp-hall') as HTMLSelectElement).value as HallThemeId;
      cond.clothColor = (this.modalHostEl.querySelector('#inp-clothcolor') as HTMLSelectElement).value as ClothColorPreset;
      cond.clothSpeed = (this.modalHostEl.querySelector('#inp-clothspeed') as HTMLSelectElement).value as ClothSpeedPreset;
      cond.pocketTightnessDeltaM = parseFloat((this.modalHostEl.querySelector('#inp-tight') as HTMLInputElement).value);
      cond.cushionRestitutionScale = parseFloat((this.modalHostEl.querySelector('#inp-cush') as HTMLInputElement).value);
      cond.ballFrictionCoeff = parseFloat((this.modalHostEl.querySelector('#inp-throw') as HTMLInputElement).value);

      (this.modalHostEl.querySelector('#lbl-tight') as HTMLElement).textContent =
        `${cond.pocketTightnessDeltaM >= 0 ? '+' : ''}${Math.round(cond.pocketTightnessDeltaM * 1000)} mm`;
      (this.modalHostEl.querySelector('#lbl-cush') as HTMLElement).textContent =
        `${Math.round(cond.cushionRestitutionScale * 100)}%`;
      (this.modalHostEl.querySelector('#lbl-throw') as HTMLElement).textContent =
        cond.ballFrictionCoeff.toFixed(3);

      this.actions.onUpdateTableConditions({ ...cond });
    };

    for (const sel of ['#inp-hall', '#inp-clothcolor', '#inp-clothspeed', '#inp-tight', '#inp-cush', '#inp-throw']) {
      this.modalHostEl.querySelector(sel)!.addEventListener('change', emitCond);
    }

    this.modalHostEl.querySelector('#inp-quality')!.addEventListener('change', (e) => {
      this.actions.onUpdateQuality((e.target as HTMLSelectElement).value as QualityPresetId);
    });
    this.modalHostEl.querySelector('#inp-vol')!.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      (this.modalHostEl.querySelector('#lbl-vol') as HTMLElement).textContent = `${Math.round(v * 100)}%`;
      this.actions.onUpdateVolume(v);
    });
  }

  private renderRulesErgonomicsModal(s: NonNullable<StudioHUDController['stateSnapshot']>): void {
    const erg = { ...s.ergonomics };
    const cfg = { ...s.rules.config };

    this.modalHostEl.innerHTML = `
      <div class="modal-backdrop hud-interactive">
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-title">第一人称视觉中心校准 & 自定义赛事规则</div>
            <button class="hud-btn" id="modal-close">保存并关闭 (Esc)</button>
          </div>
          <div class="modal-body">
            <div class="form-section-title">1. 第一人称人体工学与主视眼校准 (解决传统台球游戏趴杆失真瞄不准痛点)</div>
            <div class="grid-2">
              <div class="control-field">
                <div class="control-field-header"><span>趴杆下巴距杆高度 (Chin Height)</span><span id="lbl-chin">${erg.chinHeightCm.toFixed(1)} cm</span></div>
                <input type="range" id="inp-chin" min="3.2" max="22.0" step="0.3" value="${erg.chinHeightCm}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>主视眼横向偏置 (左眼 -30mm ~ 右眼 +30mm)</span><span id="lbl-eye">${erg.dominantEyeOffsetMm} mm</span></div>
                <input type="range" id="inp-eye" min="-30" max="30" step="1" value="${erg.dominantEyeOffsetMm}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>趴杆瞄准焦距视场角 (43° 零畸变人眼视角)</span><span id="lbl-fov">${erg.stanceFovDeg}°</span></div>
                <input type="range" id="inp-fov" min="36" max="58" step="1" value="${erg.stanceFovDeg}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>鼠标水平瞄准灵敏度</span><span id="lbl-sens">${erg.mouseAimSensitivity.toFixed(2)}x</span></div>
                <input type="range" id="inp-sens" min="0.2" max="2.5" step="0.05" value="${erg.mouseAimSensitivity}" />
              </div>

              <label class="checkbox-row">
                <span>硬核出杆直度检定 (鼠标拉杆侧偏将产生真实歪杆角误差)</span>
                <input type="checkbox" id="inp-strict" ${erg.strictStrokeDeviation ? 'checked' : ''} />
              </label>

              <label class="checkbox-row">
                <span>反转鼠标上下拉杆方向</span>
                <input type="checkbox" id="inp-invpull" ${erg.invertPullDirection ? 'checked' : ''} />
              </label>
            </div>

            <div class="form-section-title">2. 赛事细分规则自由定制 (Custom Rule Builder)</div>
            <div class="grid-2">
              <div class="control-field">
                <div class="control-field-header"><span>抢局数 / 目标获胜分 (Race To)</span><span id="lbl-race">${cfg.raceTo}</span></div>
                <input type="range" id="inp-race" min="1" max="35" step="1" value="${cfg.raceTo}" />
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>八球指袋规则 (Call Pocket)</span></div>
                <select id="inp-callpkt">
                  <option value="none" ${cfg.callPocket === 'none' ? 'selected' : ''}>无需指袋 (中式常规 / 流畅进攻)</option>
                  <option value="eight_only" ${cfg.callPocket === 'eight_only' ? 'selected' : ''}>仅决胜 8 号球指袋</option>
                  <option value="all_shots" ${cfg.callPocket === 'all_shots' ? 'selected' : ''}>全程每一球均须指袋 (WPA 严苛)</option>
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>普尔犯规自由球放置范围</span></div>
                <select id="inp-bih">
                  <option value="anywhere" ${cfg.foulBallInHand === 'anywhere' ? 'selected' : ''}>全台面自由球 (Ball in Hand Anywhere)</option>
                  <option value="behind_head_string" ${cfg.foulBallInHand === 'behind_head_string' ? 'selected' : ''}>仅限开球线后方 (Kitchen)</option>
                  <option value="play_as_lies" ${cfg.foulBallInHand === 'play_as_lies' ? 'selected' : ''}>母球原位击打 (无自由球)</option>
                </select>
              </div>

              <div class="control-field">
                <div class="control-field-header"><span>开伦有效吃库门槛 (0=直轨, 1=一库, 3=三库)</span><span id="lbl-caromc">${cfg.caromRequiredCushions} 库</span></div>
                <input type="range" id="inp-caromc" min="0" max="5" step="1" value="${cfg.caromRequiredCushions}" />
              </div>

              <label class="checkbox-row">
                <span>开球必须有球落袋或至少 4 颗目标球吃库</span>
                <input type="checkbox" id="inp-brk4" ${cfg.breakFourBallsRail ? 'checked' : ''} />
              </label>

              <label class="checkbox-row">
                <span>连续三次犯规直接判负本局 (3-Foul Rule)</span>
                <input type="checkbox" id="inp-3foul" ${cfg.threeFoulLoss ? 'checked' : ''} />
              </label>

              <label class="checkbox-row">
                <span>斯诺克启用 Foul & a Miss (复位强制重解) 与 Free Ball</span>
                <input type="checkbox" id="inp-snkmiss" ${cfg.snookerMissRule ? 'checked' : ''} />
              </label>

              <label class="checkbox-row">
                <span>俄式自由金字塔：任意球作母球 + 自落球 (Свояк) 得分</span>
                <input type="checkbox" id="inp-pyrfree" ${cfg.pyramidAnyCueBall ? 'checked' : ''} />
              </label>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());

    const emitErg = () => {
      erg.chinHeightCm = parseFloat((this.modalHostEl.querySelector('#inp-chin') as HTMLInputElement).value);
      erg.dominantEyeOffsetMm = parseInt((this.modalHostEl.querySelector('#inp-eye') as HTMLInputElement).value, 10);
      erg.stanceFovDeg = parseInt((this.modalHostEl.querySelector('#inp-fov') as HTMLInputElement).value, 10);
      erg.mouseAimSensitivity = parseFloat((this.modalHostEl.querySelector('#inp-sens') as HTMLInputElement).value);
      erg.strictStrokeDeviation = (this.modalHostEl.querySelector('#inp-strict') as HTMLInputElement).checked;
      erg.invertPullDirection = (this.modalHostEl.querySelector('#inp-invpull') as HTMLInputElement).checked;

      (this.modalHostEl.querySelector('#lbl-chin') as HTMLElement).textContent = `${erg.chinHeightCm.toFixed(1)} cm`;
      (this.modalHostEl.querySelector('#lbl-eye') as HTMLElement).textContent = `${erg.dominantEyeOffsetMm} mm`;
      (this.modalHostEl.querySelector('#lbl-fov') as HTMLElement).textContent = `${erg.stanceFovDeg}°`;
      (this.modalHostEl.querySelector('#lbl-sens') as HTMLElement).textContent = `${erg.mouseAimSensitivity.toFixed(2)}x`;

      this.actions.onUpdateErgonomics({ ...erg });
    };

    for (const sel of ['#inp-chin', '#inp-eye', '#inp-fov', '#inp-sens', '#inp-strict', '#inp-invpull']) {
      this.modalHostEl.querySelector(sel)!.addEventListener('input', emitErg);
    }

    const emitCfg = () => {
      cfg.raceTo = parseInt((this.modalHostEl.querySelector('#inp-race') as HTMLInputElement).value, 10);
      cfg.callPocket = (this.modalHostEl.querySelector('#inp-callpkt') as HTMLSelectElement).value as CustomRuleConfig['callPocket'];
      cfg.foulBallInHand = (this.modalHostEl.querySelector('#inp-bih') as HTMLSelectElement).value as CustomRuleConfig['foulBallInHand'];
      cfg.caromRequiredCushions = parseInt((this.modalHostEl.querySelector('#inp-caromc') as HTMLInputElement).value, 10);
      cfg.breakFourBallsRail = (this.modalHostEl.querySelector('#inp-brk4') as HTMLInputElement).checked;
      cfg.threeFoulLoss = (this.modalHostEl.querySelector('#inp-3foul') as HTMLInputElement).checked;
      const snk = (this.modalHostEl.querySelector('#inp-snkmiss') as HTMLInputElement).checked;
      cfg.snookerMissRule = snk;
      cfg.snookerFreeBall = snk;
      const pyr = (this.modalHostEl.querySelector('#inp-pyrfree') as HTMLInputElement).checked;
      cfg.pyramidAnyCueBall = pyr;
      cfg.pyramidOwnBallScores = pyr;

      (this.modalHostEl.querySelector('#lbl-race') as HTMLElement).textContent = String(cfg.raceTo);
      (this.modalHostEl.querySelector('#lbl-caromc') as HTMLElement).textContent = `${cfg.caromRequiredCushions} 库`;

      this.actions.onUpdateCustomRules({ ...cfg });
    };

    for (const sel of ['#inp-race', '#inp-callpkt', '#inp-bih', '#inp-caromc', '#inp-brk4', '#inp-3foul', '#inp-snkmiss', '#inp-pyrfree']) {
      this.modalHostEl.querySelector(sel)!.addEventListener('input', emitCfg);
    }
  }

  private renderDrillsAndAidsModal(s: NonNullable<StudioHUDController['stateSnapshot']>): void {
    const aids = { ...s.aids };

    this.modalHostEl.innerHTML = `
      <div class="modal-backdrop hud-interactive">
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-title">线上练球科学辅助 & 职业专项特训题库</div>
            <button class="hud-btn" id="modal-close">返回训练 (Esc)</button>
          </div>
          <div class="modal-body">
            <div>
              <div class="form-section-title">1. 物理教学可视化开关 (比赛时建议关闭保持纯拟真；练球时可直观对比“几何直线”与“塞偏+弧线”差异)</div>
              <div class="grid-2">
                <label class="checkbox-row">
                  <span>显示几何球杆中心延伸虚线 (Geometric Centerline)</span>
                  <input type="checkbox" id="aid-geom" ${aids.geometricAimLine ? 'checked' : ''} />
                </label>
                <label class="checkbox-row">
                  <span>显示假想球碰撞球框 (Ghost Ball Contact Sphere)</span>
                  <input type="checkbox" id="aid-ghost" ${aids.ghostBall ? 'checked' : ''} />
                </label>
                <label class="checkbox-row">
                  <span>显示真实母球塞偏 + 扎杆弧线 + 分离角轨迹 (Squirt & Swerve)</span>
                  <input type="checkbox" id="aid-real" ${aids.realDeflectedPath ? 'checked' : ''} />
                </label>
                <label class="checkbox-row">
                  <span>显示目标球含摩擦带球 (Throw CIT/SIT) 真实出射路线</span>
                  <input type="checkbox" id="aid-ob" ${aids.objectBallPath ? 'checked' : ''} />
                </label>
                <label class="checkbox-row">
                  <span>击球后保留三维运动状态彩带 (蓝=滑行 / 绿=纯滚 / 橙=腾空跳球)</span>
                  <input type="checkbox" id="aid-ribbon" ${aids.postShotRibbon ? 'checked' : ''} />
                </label>
              </div>
            </div>

            <div>
              <div class="form-section-title">2. 精选职业专项特训科目 (点击立即载入球型与教练要点，随时按 R 反复重打同一杆!)</div>
              <div class="grid-cards">
                ${PRO_DRILLS.map(
                  (d) => `
                  <div class="choice-card" data-drill="${d.id}">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <span class="badge-pill">${DISCIPLINE_META[d.discipline].shortZh}</span>
                      <span style="color:#fde047;font-size:11px;">${'★'.repeat(d.difficultyStars)}</span>
                    </div>
                    <div class="choice-card-title">${d.titleZh}</div>
                    <div class="choice-card-desc">${d.descriptionZh}</div>
                    <div style="font-size:11px;color:#7dd3fc;margin-top:4px;">要点：${d.coachingTipZh}</div>
                  </div>`
                ).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());

    const emitAids = () => {
      aids.geometricAimLine = (this.modalHostEl.querySelector('#aid-geom') as HTMLInputElement).checked;
      aids.ghostBall = (this.modalHostEl.querySelector('#aid-ghost') as HTMLInputElement).checked;
      aids.realDeflectedPath = (this.modalHostEl.querySelector('#aid-real') as HTMLInputElement).checked;
      aids.objectBallPath = (this.modalHostEl.querySelector('#aid-ob') as HTMLInputElement).checked;
      aids.postShotRibbon = (this.modalHostEl.querySelector('#aid-ribbon') as HTMLInputElement).checked;
      this.actions.onUpdateTrainingAids({ ...aids });
    };

    for (const sel of ['#aid-geom', '#aid-ghost', '#aid-real', '#aid-ob', '#aid-ribbon']) {
      this.modalHostEl.querySelector(sel)!.addEventListener('change', emitAids);
    }

    this.modalHostEl.querySelectorAll('[data-drill]').forEach((card) => {
      card.addEventListener('click', () => {
        const drill = PRO_DRILLS.find((d) => d.id === (card as HTMLElement).dataset.drill);
        if (drill) {
          this.closeModal();
          this.actions.onStartDrill(drill);
        }
      });
    });
  }

  private renderHelpModal(): void {
    const rows = [
      ['鼠标左键拖动 / A·D 键', '围绕母球顺滑水平旋转瞄准（亦可按 L 锁定原生鼠标指针免按键瞄准）'],
      ['按住 Shift + 瞄准 / Q·E 键', '0.14x 超低增益精密瞄准 & 0.02° 亚角度级微调（12 尺斯诺克长台利器）'],
      ['Space (空格键)', '生物力学顺滑起立观察 ↔ 入位趴杆（100% 锁定原瞄准平面不跑偏）'],
      ['按住 V 键 (或鼠标中键)', '锚定抬头/侧倾观察袋口与球堆角度，松开瞬间自动回弹至原下巴瞄准中心'],
      ['Z 键', '主视眼无畸变光学聚焦变焦（看清 3.5 米远台薄球接触点）'],
      ['F 键 (配合 WASD + Q/E)', '脱离球杆在 3D 球房内自由走动、蹲在目标袋口后方找点'],
      ['T 键', '战术垂直俯视全景机位（方便观察大局与拖动自由球）'],
      ['鼠标右键拖动 / Alt+鼠标 / 左下圆盘', '调节母球高杆/低杆/左右塞打点（红虚线外为当前皮头滑杆极限区）'],
      ['按住 G + 鼠标上下 / ↑·↓ 方向键', '抬高球杆角度（0°~78°，用于弧线扎杆 Massé 与跳球 Jump）'],
      ['按住 S + 鼠标前后拉推 (或右下运杆槽)', 'ShootersPool 式拟真运杆拉杆出杆（出杆快慢直接决定球速）'],
      ['数字键 1 ~ 7 + Enter (回车)', '选择已校准力度档位并一键执行标准匀速出杆（练走位神技；0 键归零打点）'],
      ['C 键 / P 键', '擦拭巧克粉 (Chalk) / 开启 120Hz 五机位慢动作即时回放 (Replay)'],
      ['R 键 / B 键 (练球与特训模式)', '一键复原上一杆球型反复重练 (Retry) / 开启任意摆球沙盒拖动 (Sandbox)'],
    ];

    this.modalHostEl.innerHTML = `
      <div class="modal-backdrop hud-interactive">
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-title">PureCue 第一人称操控与快捷键指南</div>
            <button class="hud-btn" id="modal-close">开始打球 (Esc)</button>
          </div>
          <div class="modal-body">
            <div style="display:flex;flex-direction:column;gap:7px;">
              ${rows
                .map(
                  ([k, desc]) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:rgba(255,255,255,0.04);border-radius:8px;gap:14px;">
                  <span class="kbd-tag" style="white-space:nowrap;">${k}</span>
                  <span style="color:#cbd5e1;text-align:right;font-size:12.5px;">${desc}</span>
                </div>`
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());
  }

  private renderFoulDecisionModal(): void {
    this.modalHostEl.innerHTML = `
      <div class="modal-backdrop hud-interactive">
        <div class="modal-card" style="width:min(520px,92vw);">
          <div class="modal-header">
            <div class="modal-title">对手斯诺克犯规 · 请选择裁决处理方式</div>
          </div>
          <div class="modal-body">
            ${this.pendingFoulDecisions
              .map(
                (d) => `
              <div class="choice-card" data-fdec="${d.id}">
                <div class="choice-card-title">${d.labelZh}</div>
                <div class="choice-card-desc">${d.descriptionZh}</div>
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelectorAll('[data-fdec]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.fdec as 'play_on' | 'replay_opponent' | 'free_ball';
        this.closeModal();
        this.actions.onSnookerFoulDecision(id);
      });
    });
  }

  private renderFrameOverModal(s: NonNullable<StudioHUDController['stateSnapshot']>): void {
    const isMatchDone = s.rules.matchOver;
    this.modalHostEl.innerHTML = `
      <div class="modal-backdrop hud-interactive">
        <div class="modal-card" style="width:min(480px,92vw);text-align:center;">
          <div class="modal-header" style="justify-content:center;">
            <div class="modal-title">${isMatchDone ? '整场比赛结束！' : '本局比赛结束'}</div>
          </div>
          <div class="modal-body" style="align-items:center;">
            <div style="font-size:18px;font-weight:800;color:#fde047;">${this.frameSummaryTitle}</div>
            <div style="color:#cbd5e1;font-size:13px;">${this.frameSummaryDetail}</div>
            <div style="display:flex;gap:10px;margin-top:10px;">
              <button class="hud-btn" id="btn-frame-replay">回放决胜一杆</button>
              <button class="hud-btn primary" id="btn-next-frame" style="padding:8px 20px;">
                ${isMatchDone ? '重新开始新比赛' : '开始下一局'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#btn-frame-replay')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onOpenReplay();
    });
    this.modalHostEl.querySelector('#btn-next-frame')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onNextFrameOrRematch();
    });
  }
}
