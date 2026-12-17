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
  QualityPresetId,
  ShaftMaterial,
  ShotRecord,
  TableConditionSpec,
  TipHardness,
  TrainingAidsConfig,
  WrapStyle,
} from '../core/types';
import { ReplayCameraMode, ShotReplaySystem } from '../replay/replaySystem';
import { PRO_DRILLS, TrainingDrill } from '../rules/drills';
import { CueSportRuleEngine, FoulDecisionOption } from '../rules/ruleEngine';

export type MenuTabId =
  | 'match'
  | 'sensitivity'
  | 'cue_case'
  | 'venue_table'
  | 'rules_vision'
  | 'training';

export type SpecialModalId = null | 'pause_menu' | 'foul_decision' | 'frame_over';

export const DISCIPLINE_META: Record<
  DisciplineId,
  { titleZh: string; shortZh: string; descZh: string }
> = {
  heyball: {
    titleZh: '中式八球 (CBSA 9尺紧袋赛台)',
    shortZh: '中式八球',
    descZh: '2540×1270mm · 57.15mm 球 · 85mm 英式圆弧紧袋角。',
  },
  snooker15: {
    titleZh: '英式斯诺克 · 15红球标准赛 (12尺)',
    shortZh: '斯诺克 15红',
    descZh: '3569×1778mm · 52.5mm 球 · 定向顺毛台昵 · 完整红彩交替、置点与 Miss/Free Ball。',
  },
  snooker6: {
    titleZh: '英式斯诺克 · 6红球快棋赛 (12尺)',
    shortZh: '斯诺克 6红',
    descZh: '12 尺标准台配 6 红球快速攻防清彩赛制。',
  },
  american8: {
    titleZh: '美式八球 (WPA 9尺折角袋口)',
    shortZh: '美式八球',
    descZh: '112mm 直切折角袋口 · 支持指袋与冲跳杆战术。',
  },
  american9: {
    titleZh: '美式九球 (WPA 9尺钻石摆球)',
    shortZh: '美式九球',
    descZh: '首碰最小号球 · 传球与黄金九制胜 · 三犯判负。',
  },
  pyramid: {
    titleZh: '俄式自由金字塔 (12尺 · 68mm重球极窄袋)',
    shortZh: '俄式金字塔',
    descZh: '68mm / 280g 重球配 73mm 极限窄袋 · 任意球可作母球，“自落球”得分。',
  },
  carom3: {
    titleZh: '三库开伦 (UMB 10尺无袋恒温赛台)',
    shortZh: '三库开伦',
    descZh: '2840×1420mm 恒温无袋台 · 触碰第二颗目标球前母球须累计吃满 3 库。',
  },
  carom1: {
    titleZh: '一库/直轨开伦 (10尺无袋控球赛)',
    shortZh: '一库开伦',
    descZh: '小范围薄厚球分离角与聚球控制专项玩法。',
  },
};

export interface HUDActions {
  onResumePlay: () => void;
  onStartNewMatch: (
    discipline: DisciplineId,
    mode: GameMode,
    aiDifficulty: AIDifficulty
  ) => void;
  onStartDrill: (drill: TrainingDrill) => void;
  onSelectCueSlot: (slotIdx: number) => void;
  onUpdateCueInSlot: (slotIdx: number, cue: CueSpec) => void;
  onUpdateTableConditions: (cond: TableConditionSpec) => void;
  onUpdateCustomRules: (cfg: CustomRuleConfig) => void;
  onUpdateErgonomics: (erg: CameraErgonomicsConfig) => void;
  onUpdateTrainingAids: (aids: TrainingAidsConfig) => void;
  onUpdateQuality: (q: QualityPresetId) => void;
  onUpdateVolume: (vol: number) => void;
  onSetSpeedLockCap: (capMs: number) => void;
  onSavePositionBookmark: () => void;
  onLoadPositionBookmark: () => void;
  onToggleSandboxMode: () => void;
  onNominateSnookerColor: (colorId: number) => void;
  onCallPoolPocket: (pocketIdx: number) => void;
  onSnookerFoulDecision: (decision: 'play_on' | 'replay_opponent' | 'free_ball') => void;
  onNextFrameOrRematch: () => void;
  onOpenReplay: (shotIndex?: number) => void;
  onCloseReplay: () => void;
  onReplayTogglePause: () => void;
  onReplaySeek: (timeSec: number) => void;
  onReplaySetSpeed: (speed: number) => void;
  onReplaySetCamera: (mode: ReplayCameraMode) => void;
  onExportReplayJson: () => void;
}

/**
 * V2 Zero-Clutter Minimalist ShootersPool-Style Simulator HUD & Esc Command Menu.
 * During live aiming & play, zero buttons or panels obstruct the 3D viewport.
 * Spin reticle, elevation badge, stroke hairline, and keybind guide appear ONLY
 * contextually while holding E, B, S, or H, and fade cleanly to 0% opacity at rest.
 */
export class StudioHUDController {
  private root: HTMLElement;
  private actions: HUDActions;

  public activeModal: SpecialModalId = null;
  public activeTab: MenuTabId = 'sensitivity';

  private tickerEl!: HTMLElement;
  private watermarkEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private toastTitleEl!: HTMLElement;
  private toastSubEl!: HTMLElement;
  private toastTimer: number | null = null;

  private spinReticleEl!: HTMLElement;
  private spinSafeRingEl!: HTMLElement;
  private spinDotEl!: HTMLElement;
  private spinReadoutEl!: HTMLElement;

  private bridgeBadgeEl!: HTMLElement;
  private strokeHairlineEl!: HTMLElement;
  private strokeFillEl!: HTMLElement;
  private holdHelpEl!: HTMLElement;

  private replayBarEl!: HTMLElement;
  private modalHostEl!: HTMLElement;

  private pendingFoulDecisions: FoulDecisionOption[] = [];
  private frameSummaryTitle = '';
  private frameSummaryDetail = '';

  constructor(root: HTMLElement, actions: HUDActions) {
    this.root = root;
    this.actions = actions;
    this.buildMinimalLiveDOM();
  }

  private buildMinimalLiveDOM(): void {
    const keyRows = [
      ['移动鼠标 (无需按键)', '平滑旋转第一人称瞄准线与视角俯仰'],
      ['按住 Shift + 移动鼠标', '精密微调阻尼模式 (长台远台薄球)'],
      ['按住 S + 前后推拉鼠标', '运杆蓄力并向前加速出杆击球 (自由视角下按 S 立即归位趴杆)'],
      ['按住 E + 移动鼠标', '调节母球高低左右打点 (双击 E 归零中心点)'],
      ['按住 B + 移动鼠标', '上下调节抬杆仰角 (扎杆/跳球)，左右调节手架距离 (双击 B 归零)'],
      ['按住 左键 + 前后移动 / 滚轮', '无畸变光学变焦拉近观察目标球接触点 (或按 Z 切换)'],
      ['按住 V + 移动鼠标 (或 WASD)', '围绕球台自由移动视角观察球堆与袋口线路'],
      ['Space (空格) / O 键', '站立顺线观察 ↔ 入位趴杆切换 / 垂直俯视球台全景 (O)'],
      ['按住 M + 移动鼠标', '自由球放置 (练球沙盒模式下可移动台面任意球)'],
      ['数字键 1 / 2 / 3 / 4', '快捷切换球杆盒：[1] 主打杆  [2] 冲球杆  [3] 跳球杆  [4] 加长杆'],
      ['C / P / R / Tab', '擦巧克 (C) / 120Hz 多机位回放 (P) / 重打上一杆 (R) / 俄式切母球 (Tab)'],
      ['Esc', '打开模拟器设置菜单 (鼠标灵敏度调校 / 球杆定制 / 规则与赛事)'],
    ];

    this.root.innerHTML = `
      <div class="minimal-ticker" id="hud-ticker"></div>

      <div class="minimal-toast hidden" id="hud-toast">
        <div class="minimal-toast-title" id="hud-toast-title"></div>
        <div class="minimal-toast-sub" id="hud-toast-sub"></div>
      </div>

      <div class="contextual-bridge-badge" id="hud-bridge-badge">抬杆 0.0° · 手架 24cm</div>

      <div class="contextual-spin-reticle" id="hud-spin-reticle">
        <div class="reticle-ball">
          <div class="reticle-safe-ring" id="hud-reticle-ring"></div>
          <div class="reticle-cross-h"></div>
          <div class="reticle-cross-v"></div>
          <div class="reticle-dot" id="hud-reticle-dot" style="left:50%;top:50%;"></div>
        </div>
        <div class="reticle-readout" id="hud-reticle-readout"></div>
      </div>

      <div class="contextual-stroke-hairline" id="hud-stroke-hairline">
        <div class="contextual-stroke-fill" id="hud-stroke-fill"></div>
      </div>

      <div class="micro-watermark" id="hud-watermark"></div>

      <div class="hold-help-overlay" id="hud-hold-help">
        <div style="font-weight:800;font-size:14px;margin-bottom:10px;color:#ffffff;display:flex;justify-content:space-between;">
          <span>PureCue 第一人称操控速查 (松开 H 自动隐藏)</span>
          <span style="color:#7dd3fc;font-size:12px;">Esc 打开灵敏度与器材菜单</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;">
          ${keyRows
            .map(
              ([k, d]) => `
            <div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06);">
              <span class="kbd-tag" style="white-space:nowrap;">${k}</span>
              <span style="color:#cbd5e1;text-align:right;">${d}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="replay-bar hud-interactive" id="hud-replay-bar" style="display:none;"></div>
      <div id="hud-modal-host"></div>
    `;

    this.tickerEl = this.root.querySelector('#hud-ticker')!;
    this.watermarkEl = this.root.querySelector('#hud-watermark')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.toastTitleEl = this.root.querySelector('#hud-toast-title')!;
    this.toastSubEl = this.root.querySelector('#hud-toast-sub')!;

    this.spinReticleEl = this.root.querySelector('#hud-spin-reticle')!;
    this.spinSafeRingEl = this.root.querySelector('#hud-reticle-ring')!;
    this.spinDotEl = this.root.querySelector('#hud-reticle-dot')!;
    this.spinReadoutEl = this.root.querySelector('#hud-reticle-readout')!;

    this.bridgeBadgeEl = this.root.querySelector('#hud-bridge-badge')!;
    this.strokeHairlineEl = this.root.querySelector('#hud-stroke-hairline')!;
    this.strokeFillEl = this.root.querySelector('#hud-stroke-fill')!;
    this.holdHelpEl = this.root.querySelector('#hud-hold-help')!;

    this.replayBarEl = this.root.querySelector('#hud-replay-bar')!;
    this.modalHostEl = this.root.querySelector('#hud-modal-host')!;
  }

  public showBanner(titleZh: string, subZh: string, durationMs = 2800): void {
    this.toastTitleEl.textContent = titleZh;
    this.toastSubEl.textContent = subZh;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, durationMs);
  }

  public isMenuOpen(): boolean {
    return this.activeModal !== null;
  }

  public togglePauseMenu(defaultTab?: MenuTabId): void {
    if (this.activeModal === 'pause_menu') {
      this.closeModal();
      this.actions.onResumePlay();
    } else if (this.activeModal === null) {
      if (defaultTab) this.activeTab = defaultTab;
      this.activeModal = 'pause_menu';
      document.body.classList.add('menu-open');
      this.renderActiveModal();
    }
  }

  public showSnookerFoulDecisionModal(decisions: FoulDecisionOption[]): void {
    this.pendingFoulDecisions = decisions;
    this.activeModal = 'foul_decision';
    document.body.classList.add('menu-open');
    this.renderActiveModal();
  }

  public showFrameOverModal(titleZh: string, detailZh: string): void {
    this.frameSummaryTitle = titleZh;
    this.frameSummaryDetail = detailZh;
    this.activeModal = 'frame_over';
    document.body.classList.add('menu-open');
    this.renderActiveModal();
  }

  public closeModal(): void {
    this.activeModal = null;
    document.body.classList.remove('menu-open');
    this.modalHostEl.innerHTML = '';
  }

  private stateSnapshot: {
    discipline: DisciplineId;
    mode: GameMode;
    aiDifficulty: AIDifficulty;
    rules: CueSportRuleEngine;
    cueCase: [CueSpec, CueSpec, CueSpec, CueSpec];
    activeCueSlot: number;
    conditions: TableConditionSpec;
    ergonomics: CameraErgonomicsConfig;
    aids: TrainingAidsConfig;
    speedLockCapMs: number;
    sandboxEnabled: boolean;
    hasBookmark: boolean;
    quality: QualityPresetId;
    volume: number;
    shotHistory: ShotRecord[];
    replay: ShotReplaySystem;
  } | null = null;

  public bindStateSnapshot(snap: NonNullable<StudioHUDController['stateSnapshot']>): void {
    this.stateSnapshot = snap;
  }

  public syncLiveHUD(params: {
    fps: number;
    tipOffsetX: number;
    tipOffsetY: number;
    effectiveElevDeg: number;
    bridgeDistanceM: number;
    squirtDeg: number;
    pullBackMeters: number;
    isStroking: boolean;
    showSpinContext: boolean;
    showBridgeContext: boolean;
    isHoldingHelp: boolean;
    isPointerLocked: boolean;
  }): void {
    if (!this.stateSnapshot) return;
    const { discipline, mode, rules, cueCase, activeCueSlot, ergonomics, speedLockCapMs, replay, shotHistory } =
      this.stateSnapshot;
    const cue = cueCase[activeCueSlot];

    this.tickerEl.style.opacity = String(ergonomics.hudMinimalOpacity);

    // 1. Frameless Minimalist Broadcast Ticker (Top-Left)
    const targetInfo = this.formatShortTargetInfo(rules);
    const bihHint = rules.ballInHand
      ? `自由球 (${rules.ballInHand === 'd_zone' ? 'D区内' : rules.ballInHand === 'behind_head_string' ? '开球线后' : '全台'})：按住 M + 移动鼠标放置`
      : !params.isPointerLocked && !this.isMenuOpen() && !replay.isReplaying
        ? '点击画面锁定原生无边界鼠标瞄准 · 按 Esc 打开灵敏度与设置菜单'
        : '';

    const tickerSig = `${rules.currentPlayer}_${rules.scores[0]}_${rules.scores[1]}_${rules.framesWon[0]}_${rules.framesWon[1]}_${rules.currentBreak}_${discipline}_${mode}_${targetInfo}_${bihHint}`;
    if (this.tickerEl.dataset.sig !== tickerSig) {
      this.tickerEl.dataset.sig = tickerSig;
      this.tickerEl.innerHTML = `
        <div class="ticker-line">
          <span class="ticker-player ${rules.currentPlayer === 0 ? 'active' : ''}">
            ${rules.currentPlayer === 0 ? '<span class="ticker-turn-dot"></span>' : ''}
            ${rules.playerNames[0]}
            <span class="ticker-score">${rules.scores[0]}</span>
          </span>
          ${
            mode === 'practice' || mode === 'drill'
              ? ''
              : `<span class="ticker-sep">(${rules.framesWon[0]}-${rules.framesWon[1]})</span>
                 <span class="ticker-player ${rules.currentPlayer === 1 ? 'active' : ''}">
                   <span class="ticker-score">${rules.scores[1]}</span>
                   ${rules.playerNames[1]}
                   ${rules.currentPlayer === 1 ? '<span class="ticker-turn-dot"></span>' : ''}
                 </span>`
          }
          <span class="ticker-sep">|</span>
          <span class="ticker-meta">${DISCIPLINE_META[discipline].shortZh} · ${targetInfo}${rules.currentBreak > 0 ? ` · 单杆 ${rules.currentBreak}` : ''}</span>
        </div>
        ${bihHint ? `<div class="ticker-hint">${bihHint}</div>` : ''}
      `;
    }

    // 2. Contextual Spin Reticle (ONLY visible while holding E or within 0.7s of spin adjustment!)
    this.spinReticleEl.classList.toggle('visible', params.showSpinContext && !replay.isReplaying);
    if (params.showSpinContext) {
      const tipProf = TIP_PHYSICS[cue.tipHardness];
      const chalkFactor = 0.56 + 0.44 * cue.chalkLevel;
      const ringPct = Math.min(94, Math.max(46, ((tipProf.maxSafeOffsetRatio * chalkFactor) / 0.8) * 82));
      this.spinSafeRingEl.style.width = `${ringPct}%`;
      this.spinSafeRingEl.style.height = `${ringPct}%`;
      this.spinDotEl.style.left = `${50 + params.tipOffsetX * 40}%`;
      this.spinDotEl.style.top = `${50 - params.tipOffsetY * 40}%`;

      const side =
        Math.abs(params.tipOffsetX) < 0.03
          ? '中线'
          : params.tipOffsetX > 0
            ? `右塞 ${Math.round(params.tipOffsetX * 100)}%`
            : `左塞 ${Math.round(Math.abs(params.tipOffsetX) * 100)}%`;
      const vert =
        Math.abs(params.tipOffsetY) < 0.03
          ? '平击'
          : params.tipOffsetY > 0
            ? `高杆 ${Math.round(params.tipOffsetY * 100)}%`
            : `低杆 ${Math.round(Math.abs(params.tipOffsetY) * 100)}%`;
      this.spinReadoutEl.innerHTML = `${vert} · ${side}<br><span style="color:#7dd3fc;font-size:11px;">塞偏 ${params.squirtDeg >= 0 ? '+' : ''}${params.squirtDeg.toFixed(2)}° · 巧克 ${Math.round(cue.chalkLevel * 100)}%</span>`;
    }

    // 3. Contextual Bridge / Elevation Badge (ONLY visible while holding B!)
    this.bridgeBadgeEl.classList.toggle('visible', params.showBridgeContext && !replay.isReplaying);
    if (params.showBridgeContext) {
      this.bridgeBadgeEl.textContent = `抬杆仰角 ${params.effectiveElevDeg.toFixed(1)}° · 手架距离 ${Math.round(params.bridgeDistanceM * 100)} cm`;
    }

    // 4. Contextual Thin Stroke Hairline (ONLY visible while holding S!)
    this.strokeHairlineEl.classList.toggle('visible', params.isStroking && !replay.isReplaying);
    if (params.isStroking) {
      this.strokeFillEl.style.width = `${Math.min(100, (params.pullBackMeters / 0.32) * 100).toFixed(1)}%`;
    }

    // 5. Hold-H Translucent Keybind Peek
    this.holdHelpEl.classList.toggle('visible', params.isHoldingHelp && !this.isMenuOpen());

    // 6. Faint Bottom-Right Micro Status Watermark
    const lockTag = speedLockCapMs > 0 ? ` · 定速训练 ${speedLockCapMs.toFixed(1)}m/s` : '';
    this.watermarkEl.textContent = `[${activeCueSlot + 1}] ${cue.name.split(' ')[0]}${lockTag}  ·  ${Math.round(params.fps)} FPS  ·  按住 S 出杆 | E 打点 | B 抬杆 | V 视角 | H 键位 | Esc 菜单`;

    // 7. Replay Bar
    this.replayBarEl.style.display = replay.isReplaying ? 'flex' : 'none';
    if (replay.isReplaying) {
      this.renderReplayBar(replay, shotHistory);
    }
  }

  private formatShortTargetInfo(rules: CueSportRuleEngine): string {
    if (rules.mode === 'practice') return '自由练球';
    if (rules.mode === 'drill') return '专项特训';
    switch (rules.discipline) {
      case 'heyball':
      case 'american8': {
        if (rules.poolOpenTable) return '开放球台';
        const grp = rules.playerGroups[rules.currentPlayer];
        if (rules.scores[rules.currentPlayer] >= 7) return '决胜黑八';
        return grp === 'solids' ? '全色 1-7' : '花色 9-15';
      }
      case 'american9':
        return '最小号球';
      case 'snooker15':
      case 'snooker6':
        if (rules.isFreeBallActive) return '自由球 Free Ball';
        if (rules.isInClearancePhase) return '按序清彩';
        return rules.snookerOnRed ? '目标红球' : `彩球 (${this.snookerColorName(rules.nominatedColorId)})`;
      case 'pyramid':
        return `母球 #${rules.activeCueBallId} (抢${rules.config.raceTo})`;
      case 'carom3':
      case 'carom1':
        return `${rules.config.caromRequiredCushions}库得分`;
    }
  }

  private snookerColorName(id: number): string {
    const m: Record<number, string> = { 22: '黄2', 23: '绿3', 24: '棕4', 25: '蓝5', 26: '粉6', 27: '黑7' };
    return m[id] ?? '黑7';
  }

  private renderReplayBar(replay: ShotReplaySystem, history: ShotRecord[]): void {
    const rec = replay.activeRecord;
    if (!rec) return;

    const sig = `${rec.shotNumber}_${history.length}_${replay.cameraMode}_${replay.playbackSpeed}_${replay.isPaused}`;
    if (this.replayBarEl.dataset.sig === sig) {
      const scrub = this.replayBarEl.querySelector('#replay-scrubber') as HTMLInputElement | null;
      const clock = this.replayBarEl.querySelector('#replay-clock') as HTMLElement | null;
      if (scrub && document.activeElement !== scrub) scrub.value = replay.currentTime.toFixed(3);
      if (clock) clock.textContent = `${replay.currentTime.toFixed(2)}s / ${rec.duration.toFixed(2)}s`;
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
        <select id="replay-shot-select" style="background:#121721;color:#f8fafc;border:1px solid rgba(255,255,255,0.18);border-radius:6px;padding:4px 8px;font-size:12px;">
          ${history
            .map(
              (h, idx) =>
                `<option value="${idx}" ${h.shotNumber === rec.shotNumber ? 'selected' : ''}>第 ${h.shotNumber} 杆 · ${h.playerName} (${h.initialBallSpeedMs.toFixed(1)}m/s)</option>`
            )
            .join('')}
        </select>
        <div style="display:flex;gap:4px;">
          ${camModes
            .map(
              (cm) =>
                `<button class="hud-btn ${replay.cameraMode === cm.id ? 'active' : ''}" data-rcam="${cm.id}">${cm.label}</button>`
            )
            .join('')}
        </div>
      </div>
      <div class="replay-row">
        <button class="hud-btn primary" id="btn-replay-playpause">${replay.isPaused ? '播放' : '暂停'}</button>
        <input type="range" id="replay-scrubber" min="0" max="${rec.duration.toFixed(3)}" step="0.008" value="${replay.currentTime.toFixed(3)}" style="flex:1;accent-color:var(--accent-cyan);" />
        <span id="replay-clock" style="font-size:12px;min-width:88px;text-align:right;font-variant-numeric:tabular-nums;">
          ${replay.currentTime.toFixed(2)}s / ${rec.duration.toFixed(2)}s
        </span>
      </div>
      <div class="replay-row">
        <div style="display:flex;gap:4px;align-items:center;">
          ${speeds
            .map(
              (s) =>
                `<button class="hud-btn ${Math.abs(replay.playbackSpeed - s) < 0.01 ? 'active' : ''}" data-rspd="${s}">${s}x</button>`
            )
            .join('')}
        </div>
        <div style="display:flex;gap:6px;">
          <button class="hud-btn" id="btn-export-replay">导出 JSON</button>
          <button class="hud-btn primary" id="btn-exit-replay">返回球台 (P)</button>
        </div>
      </div>
    `;

    this.replayBarEl.querySelector('#btn-replay-playpause')!.addEventListener('click', () => this.actions.onReplayTogglePause());
    this.replayBarEl.querySelector('#replay-scrubber')!.addEventListener('input', (e) =>
      this.actions.onReplaySeek(parseFloat((e.target as HTMLInputElement).value))
    );
    this.replayBarEl.querySelector('#replay-shot-select')!.addEventListener('change', (e) =>
      this.actions.onOpenReplay(Number((e.target as HTMLSelectElement).value))
    );
    this.replayBarEl.querySelectorAll('[data-rcam]').forEach((b) =>
      b.addEventListener('click', () => this.actions.onReplaySetCamera((b as HTMLElement).dataset.rcam as ReplayCameraMode))
    );
    this.replayBarEl.querySelectorAll('[data-rspd]').forEach((b) =>
      b.addEventListener('click', () => this.actions.onReplaySetSpeed(parseFloat((b as HTMLElement).dataset.rspd!)))
    );
    this.replayBarEl.querySelector('#btn-export-replay')!.addEventListener('click', () => this.actions.onExportReplayJson());
    this.replayBarEl.querySelector('#btn-exit-replay')!.addEventListener('click', () => this.actions.onCloseReplay());
  }

  public renderActiveModal(): void {
    if (!this.activeModal || !this.stateSnapshot) {
      this.modalHostEl.innerHTML = '';
      return;
    }

    if (this.activeModal === 'foul_decision') {
      this.renderFoulModal();
      return;
    }
    if (this.activeModal === 'frame_over') {
      this.renderFrameOverModal(this.stateSnapshot);
      return;
    }

    const s = this.stateSnapshot;
    const tabs: Array<{ id: MenuTabId; label: string }> = [
      { id: 'sensitivity', label: '鼠标灵敏度与手感' },
      { id: 'match', label: '赛事与专项特训' },
      { id: 'cue_case', label: '我的球杆盒 [1-4]' },
      { id: 'venue_table', label: '球房画质与袋口实验室' },
      { id: 'rules_vision', label: '规则定制与主视眼' },
      { id: 'training', label: '练球辅助与回放' },
    ];

    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div class="sim-menu-shell">
          <div class="sim-menu-sidebar">
            <div>
              <div class="sim-brand-title">PureCue Simulator</div>
              ${tabs
                .map(
                  (t) =>
                    `<button class="sim-nav-btn ${this.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`
                )
                .join('')}
            </div>
            <button class="sim-resume-btn" id="btn-sim-resume">返回球台继续打球 (Esc)</button>
          </div>
          <div class="sim-menu-content" id="sim-tab-body"></div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#btn-sim-resume')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onResumePlay();
    });
    this.modalHostEl.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = (btn as HTMLElement).dataset.tab as MenuTabId;
        this.renderActiveModal();
      });
    });

    const body = this.modalHostEl.querySelector('#sim-tab-body') as HTMLElement;
    switch (this.activeTab) {
      case 'sensitivity':
        this.fillSensitivityTab(body, s);
        break;
      case 'match':
        this.fillMatchTab(body, s);
        break;
      case 'cue_case':
        this.fillCueCaseTab(body, s);
        break;
      case 'venue_table':
        this.fillVenueTableTab(body, s);
        break;
      case 'rules_vision':
        this.fillRulesVisionTab(body, s);
        break;
      case 'training':
        this.fillTrainingTab(body, s);
        break;
    }
  }

  private fillSensitivityTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const erg = { ...s.ergonomics };
    const speedLocks = [
      { cap: 0, label: '自由真运杆 (由鼠标推杆快慢决定球速)' },
      { cap: 0.8, label: '定速训练：轻推防守 (0.80 m/s)' },
      { cap: 1.6, label: '定速训练：慢滚袋口 (1.60 m/s)' },
      { cap: 2.7, label: '定速训练：中力定杆 (2.70 m/s)' },
      { cap: 4.2, label: '定速训练：强力缩杆 (4.20 m/s)' },
      { cap: 9.6, label: '定速训练：暴力冲球 (9.60 m/s)' },
    ];

    body.innerHTML = `
      <div class="sim-section-heading">鼠标瞄准、组合键 (E/B/S/V) 与出杆发力曲线调校</div>
      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>水平瞄准灵敏度 (Mouse X Aim)</span><span id="v-yaw">${erg.aimYawSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-yaw" min="0.10" max="3.00" step="0.05" value="${erg.aimYawSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>垂直俯仰灵敏度 (Mouse Y Tilt)</span><span id="v-pitch">${erg.aimPitchSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-pitch" min="0.00" max="2.00" step="0.05" value="${erg.aimPitchSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>按住 Shift 精密微调阻尼倍率</span><span id="v-fine">${erg.fineAimMultiplier.toFixed(2)}x</span></div>
          <input type="range" id="s-fine" min="0.05" max="0.50" step="0.01" value="${erg.fineAimMultiplier}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>按住 E 键母球打点鼠标灵敏度</span><span id="v-spin">${erg.spinAdjustSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-spin" min="0.20" max="2.50" step="0.05" value="${erg.spinAdjustSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>按住 B 键抬杆仰角鼠标灵敏度</span><span id="v-elev">${erg.elevationAdjustSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-elev" min="0.20" max="2.50" step="0.05" value="${erg.elevationAdjustSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>按住 S 键运杆出杆速度增益</span><span id="v-strk">${erg.strokeSpeedSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-strk" min="0.30" max="2.50" step="0.05" value="${erg.strokeSpeedSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>出杆发力非线性指数 (Gamma)</span><span id="v-gam">${erg.strokePowerCurveGamma.toFixed(2)}</span></div>
          <input type="range" id="s-gam" min="0.70" max="1.80" step="0.02" value="${erg.strokePowerCurveGamma}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>按住 V 自由视角 / 左键变焦灵敏度</span><span id="v-look">${erg.freeLookSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-look" min="0.20" max="2.50" step="0.05" value="${erg.freeLookSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>出杆力度预设模式 (控速走位训练用)</span></div>
          <select id="s-lockcap">
            ${speedLocks
              .map(
                (sl) =>
                  `<option value="${sl.cap}" ${Math.abs(s.speedLockCapMs - sl.cap) < 0.05 ? 'selected' : ''}>${sl.label}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>左上极简比分水印透明度</span><span id="v-opac">${Math.round(erg.hudMinimalOpacity * 100)}%</span></div>
          <input type="range" id="s-opac" min="0.0" max="1.0" step="0.05" value="${erg.hudMinimalOpacity}" />
        </div>

        <label class="checkbox-row">
          <span>趴杆瞄准状态下锁定垂直视角高度 (仅响应水平旋转瞄准)</span>
          <input type="checkbox" id="s-lockp" ${erg.lockPitchInStance ? 'checked' : ''} />
        </label>

        <label class="checkbox-row">
          <span>严格出杆直度检定 (鼠标推杆横向偏移产生真实歪杆误差)</span>
          <input type="checkbox" id="s-strict" ${erg.strictStrokeDeviation ? 'checked' : ''} />
        </label>

        <label class="checkbox-row">
          <span>反转视角垂直鼠标轴 (Invert Aim Y)</span>
          <input type="checkbox" id="s-invy" ${erg.invertAimY ? 'checked' : ''} />
        </label>

        <label class="checkbox-row">
          <span>反转按住 S 键前后拉杆方向 (Invert Stroke Y)</span>
          <input type="checkbox" id="s-invs" ${erg.invertPullDirection ? 'checked' : ''} />
        </label>
      </div>
    `;

    const sync = () => {
      erg.aimYawSensitivity = parseFloat((body.querySelector('#s-yaw') as HTMLInputElement).value);
      erg.aimPitchSensitivity = parseFloat((body.querySelector('#s-pitch') as HTMLInputElement).value);
      erg.fineAimMultiplier = parseFloat((body.querySelector('#s-fine') as HTMLInputElement).value);
      erg.spinAdjustSensitivity = parseFloat((body.querySelector('#s-spin') as HTMLInputElement).value);
      erg.elevationAdjustSensitivity = parseFloat((body.querySelector('#s-elev') as HTMLInputElement).value);
      erg.strokeSpeedSensitivity = parseFloat((body.querySelector('#s-strk') as HTMLInputElement).value);
      erg.strokePowerCurveGamma = parseFloat((body.querySelector('#s-gam') as HTMLInputElement).value);
      erg.freeLookSensitivity = parseFloat((body.querySelector('#s-look') as HTMLInputElement).value);
      erg.zoomSensitivity = erg.freeLookSensitivity;
      erg.hudMinimalOpacity = parseFloat((body.querySelector('#s-opac') as HTMLInputElement).value);
      erg.lockPitchInStance = (body.querySelector('#s-lockp') as HTMLInputElement).checked;
      erg.strictStrokeDeviation = (body.querySelector('#s-strict') as HTMLInputElement).checked;
      erg.invertAimY = (body.querySelector('#s-invy') as HTMLInputElement).checked;
      erg.invertPullDirection = (body.querySelector('#s-invs') as HTMLInputElement).checked;

      (body.querySelector('#v-yaw') as HTMLElement).textContent = `${erg.aimYawSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-pitch') as HTMLElement).textContent = `${erg.aimPitchSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-fine') as HTMLElement).textContent = `${erg.fineAimMultiplier.toFixed(2)}x`;
      (body.querySelector('#v-spin') as HTMLElement).textContent = `${erg.spinAdjustSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-elev') as HTMLElement).textContent = `${erg.elevationAdjustSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-strk') as HTMLElement).textContent = `${erg.strokeSpeedSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-gam') as HTMLElement).textContent = erg.strokePowerCurveGamma.toFixed(2);
      (body.querySelector('#v-look') as HTMLElement).textContent = `${erg.freeLookSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-opac') as HTMLElement).textContent = `${Math.round(erg.hudMinimalOpacity * 100)}%`;

      this.actions.onUpdateErgonomics({ ...erg });
    };

    for (const sel of ['#s-yaw', '#s-pitch', '#s-fine', '#s-spin', '#s-elev', '#s-strk', '#s-gam', '#s-look', '#s-opac', '#s-lockp', '#s-strict', '#s-invy', '#s-invs']) {
      body.querySelector(sel)!.addEventListener('input', sync);
    }
    body.querySelector('#s-lockcap')!.addEventListener('change', (e) => {
      this.actions.onSetSpeedLockCap(parseFloat((e.target as HTMLSelectElement).value));
    });
  }

  private fillMatchTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    let selDisc = s.discipline;
    let selMode: GameMode = s.mode === 'drill' ? 'vs_ai' : s.mode;
    let selAi = s.aiDifficulty;

    const render = () => {
      body.innerHTML = `
        <div class="sim-section-heading">1. 切换台球运动项目与对战模式</div>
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

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:8px 0;">
          <div style="display:flex;gap:6px;">
            <button class="hud-btn ${selMode === 'vs_ai' ? 'active' : ''}" data-mode="vs_ai">人机对战 (VS AI)</button>
            <button class="hud-btn ${selMode === 'hotseat_2p' ? 'active' : ''}" data-mode="hotseat_2p">同机双人 (2P)</button>
            <button class="hud-btn ${selMode === 'practice' ? 'active' : ''}" data-mode="practice">自由练球沙盒</button>
          </div>
          <div style="display:flex;gap:6px;${selMode === 'vs_ai' ? '' : 'opacity:0.35;pointer-events:none;'}">
            ${(
              [
                ['novice', '新手'],
                ['amateur', '进阶'],
                ['semipro', '高手'],
                ['master', '宗师'],
              ] as Array<[AIDifficulty, string]>
            )
              .map(
                ([id, lbl]) =>
                  `<button class="hud-btn ${selAi === id ? 'active' : ''}" data-ai="${id}">AI: ${lbl}</button>`
              )
              .join('')}
          </div>
          <button class="hud-btn primary" id="btn-start-match" style="padding:8px 20px;">开新局进入球台</button>
        </div>

        <div class="sim-section-heading">2. 专项线路特训题库 (随时按 R 重打同一杆)</div>
        <div class="grid-cards">
          ${PRO_DRILLS.map(
            (dr) => `
            <div class="choice-card" data-drill="${dr.id}">
              <div class="choice-card-title">${dr.titleZh}</div>
              <div class="choice-card-desc">${dr.descriptionZh}</div>
            </div>`
          ).join('')}
        </div>
      `;

      body.querySelectorAll('[data-disc]').forEach((el) =>
        el.addEventListener('click', () => {
          selDisc = (el as HTMLElement).dataset.disc as DisciplineId;
          render();
        })
      );
      body.querySelectorAll('[data-mode]').forEach((el) =>
        el.addEventListener('click', () => {
          selMode = (el as HTMLElement).dataset.mode as GameMode;
          render();
        })
      );
      body.querySelectorAll('[data-ai]').forEach((el) =>
        el.addEventListener('click', () => {
          selAi = (el as HTMLElement).dataset.ai as AIDifficulty;
          render();
        })
      );
      body.querySelector('#btn-start-match')!.addEventListener('click', () => {
        this.closeModal();
        this.actions.onStartNewMatch(selDisc, selMode, selAi);
        this.actions.onResumePlay();
      });
      body.querySelectorAll('[data-drill]').forEach((el) =>
        el.addEventListener('click', () => {
          const dr = PRO_DRILLS.find((x) => x.id === (el as HTMLElement).dataset.drill);
          if (dr) {
            this.closeModal();
            this.actions.onStartDrill(dr);
            this.actions.onResumePlay();
          }
        })
      );
    };

    render();
  }

  private fillCueCaseTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const slotIdx = s.activeCueSlot;
    const cue = { ...s.cueCase[slotIdx] };
    const slotLabels = ['[1] 主打杆 (Playing)', '[2] 冲球杆 (Break)', '[3] 跳球杆 (Jump)', '[4] 加长杆 (Ext)'];

    body.innerHTML = `
      <div class="sim-section-heading">我的四槽球杆盒 (打球时按数字键 1 / 2 / 3 / 4 秒切球杆)</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${slotLabels
          .map(
            (lbl, idx) =>
              `<button class="hud-btn ${idx === slotIdx ? 'active' : ''}" data-slot="${idx}">${lbl} · ${s.cueCase[idx].tipDiameterMm.toFixed(1)}mm</button>`
          )
          .join('')}
      </div>

      <div class="sim-section-heading">当前槽位 [${slotIdx + 1}] 名杆原型与手工定制</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${CUE_PRESETS.map(
          (p) => `<button class="hud-btn" data-cpreset="${p.id}">${p.name}</button>`
        ).join('')}
      </div>

      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>皮头直径</span><span id="c-tipd">${cue.tipDiameterMm.toFixed(1)} mm</span></div>
          <input type="range" id="i-tipd" min="9.0" max="14.0" step="0.1" value="${cue.tipDiameterMm}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>球杆总配重</span><span id="c-mass">${cue.massOz.toFixed(1)} oz</span></div>
          <input type="range" id="i-mass" min="9.5" max="25.0" step="0.2" value="${cue.massOz}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>皮头硬度与材质 (同步驱动弹性、滑杆极限与音色)</span></div>
          <select id="i-hard">
            ${(Object.keys(TIP_PHYSICS) as TipHardness[])
              .map(
                (h) => `<option value="${h}" ${cue.tipHardness === h ? 'selected' : ''}>${TIP_PHYSICS[h].labelZh}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>前肢塞偏系数 (Squirt)</span><span id="c-sq">${Math.round(cue.shaftDeflectionFactor * 100)}%</span></div>
          <input type="range" id="i-sq" min="0" max="1.1" step="0.02" value="${cue.shaftDeflectionFactor}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>前肢材质 / 先角 / 四插后把名木</span></div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
            <select id="i-shaft">
              <option value="ash" ${cue.shaftMaterial === 'ash' ? 'selected' : ''}>箭纹白蜡木</option>
              <option value="maple" ${cue.shaftMaterial === 'maple' ? 'selected' : ''}>北美硬枫木</option>
              <option value="carbon" ${cue.shaftMaterial === 'carbon' ? 'selected' : ''}>3K黑科技碳纤</option>
            </select>
            <select id="i-ferr">
              <option value="brass" ${cue.ferruleMaterial === 'brass' ? 'selected' : ''}>黄铜先角</option>
              <option value="titanium" ${cue.ferruleMaterial === 'titanium' ? 'selected' : ''}>钛合金先角</option>
              <option value="juma" ${cue.ferruleMaterial === 'juma' ? 'selected' : ''}>象牙白Juma</option>
              <option value="carbon" ${cue.ferruleMaterial === 'carbon' ? 'selected' : ''}>碳纤先角</option>
            </select>
            <select id="i-butt">
              <option value="ebony" ${cue.buttWood === 'ebony' ? 'selected' : ''}>乌木四插火焰纹</option>
              <option value="rosewood" ${cue.buttWood === 'rosewood' ? 'selected' : ''}>印度紫檀四插</option>
              <option value="walnut" ${cue.buttWood === 'walnut' ? 'selected' : ''}>胡桃木四插</option>
              <option value="birdseye" ${cue.buttWood === 'birdseye' ? 'selected' : ''}>鸟眼枫木四插</option>
              <option value="carbon_matte" ${cue.buttWood === 'carbon_matte' ? 'selected' : ''}>哑光全碳</option>
            </select>
          </div>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>握把包裹材质</span></div>
          <select id="i-wrap">
            <option value="wrapless" ${cue.wrapStyle === 'wrapless' ? 'selected' : ''}>通杆光把 (Wrapless)</option>
            <option value="leather" ${cue.wrapStyle === 'leather' ? 'selected' : ''}>4K 压纹真皮握把</option>
            <option value="linen" ${cue.wrapStyle === 'linen' ? 'selected' : ''}>爱尔兰亚麻线把</option>
            <option value="rubber" ${cue.wrapStyle === 'rubber' ? 'selected' : ''}>竞技防滑胶把</option>
          </select>
        </div>

        <label class="checkbox-row">
          <span>旋入尾部 25cm 加长把</span>
          <input type="checkbox" id="i-ext" ${cue.hasExtension ? 'checked' : ''} />
        </label>

        <label class="checkbox-row">
          <span>每杆自动补满巧克粉 (关闭后按 C 手动擦拭)</span>
          <input type="checkbox" id="i-achk" ${cue.autoChalk ? 'checked' : ''} />
        </label>
      </div>
    `;

    body.querySelectorAll('[data-slot]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onSelectCueSlot(Number((b as HTMLElement).dataset.slot));
        this.renderActiveModal();
      })
    );
    body.querySelectorAll('[data-cpreset]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = CUE_PRESETS.find((x) => x.id === (b as HTMLElement).dataset.cpreset);
        if (p) {
          this.actions.onUpdateCueInSlot(slotIdx, { ...p });
          this.renderActiveModal();
        }
      })
    );

    const emit = () => {
      cue.tipDiameterMm = parseFloat((body.querySelector('#i-tipd') as HTMLInputElement).value);
      cue.massOz = parseFloat((body.querySelector('#i-mass') as HTMLInputElement).value);
      cue.tipHardness = (body.querySelector('#i-hard') as HTMLSelectElement).value as TipHardness;
      cue.shaftDeflectionFactor = parseFloat((body.querySelector('#i-sq') as HTMLInputElement).value);
      cue.shaftMaterial = (body.querySelector('#i-shaft') as HTMLSelectElement).value as ShaftMaterial;
      cue.ferruleMaterial = (body.querySelector('#i-ferr') as HTMLSelectElement).value as FerruleMaterial;
      cue.buttWood = (body.querySelector('#i-butt') as HTMLSelectElement).value as ButtWood;
      cue.wrapStyle = (body.querySelector('#i-wrap') as HTMLSelectElement).value as WrapStyle;
      cue.hasExtension = (body.querySelector('#i-ext') as HTMLInputElement).checked;
      cue.autoChalk = (body.querySelector('#i-achk') as HTMLInputElement).checked;

      (body.querySelector('#c-tipd') as HTMLElement).textContent = `${cue.tipDiameterMm.toFixed(1)} mm`;
      (body.querySelector('#c-mass') as HTMLElement).textContent = `${cue.massOz.toFixed(1)} oz`;
      (body.querySelector('#c-sq') as HTMLElement).textContent = `${Math.round(cue.shaftDeflectionFactor * 100)}%`;

      this.actions.onUpdateCueInSlot(slotIdx, { ...cue });
    };

    for (const sel of ['#i-tipd', '#i-mass', '#i-hard', '#i-sq', '#i-shaft', '#i-ferr', '#i-butt', '#i-wrap', '#i-ext', '#i-achk']) {
      body.querySelector(sel)!.addEventListener('input', emit);
    }
  }

  private fillVenueTableTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const cond = { ...s.conditions };

    body.innerHTML = `
      <div class="sim-section-heading">4K PBR 球房建筑空间、台昵参数与袋口切削实验室</div>
      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>3D 球房场馆 (含 32-bit HDRI 光场与空间混响 IR)</span></div>
          <select id="t-hall">
            <option value="crucible_arena" ${cond.hallTheme === 'crucible_arena' ? 'selected' : ''}>克鲁斯堡锦标赛主赛场 (Crucible TV Arena)</option>
            <option value="classic_club" ${cond.hallTheme === 'classic_club' ? 'selected' : ''}>紫荆经典红砖胡桃木俱乐部 (Classic Club)</option>
            <option value="modern_studio" ${cond.hallTheme === 'modern_studio' ? 'selected' : ''}>现代极简建筑采光练球工坊 (Studio Loft)</option>
          </select>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>天鹅绒毛昵配色</span></div>
          <select id="t-col">
            ${(Object.keys(CLOTH_COLORS) as ClothColorPreset[])
              .map(
                (c) => `<option value="${c}" ${cond.clothColor === c ? 'selected' : ''}>${CLOTH_COLORS[c].labelZh}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>台昵滑行与滚动速度</span></div>
          <select id="t-spd">
            ${(Object.keys(CLOTH_PHYSICS) as ClothSpeedPreset[])
              .map(
                (sp) => `<option value="${sp}" ${cond.clothSpeed === sp ? 'selected' : ''}>${CLOTH_PHYSICS[sp].labelZh}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>袋口松紧度无级切削 (实时重塑三维袋角)</span><span id="l-tight">${cond.pocketTightnessDeltaM >= 0 ? '+' : ''}${Math.round(cond.pocketTightnessDeltaM * 1000)} mm</span></div>
          <input type="range" id="t-tight" min="-0.006" max="0.010" step="0.001" value="${cond.pocketTightnessDeltaM}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>库边橡胶弹性倍率</span><span id="l-cush">${Math.round(cond.cushionRestitutionScale * 100)}%</span></div>
          <input type="range" id="t-cush" min="0.85" max="1.08" step="0.01" value="${cond.cushionRestitutionScale}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>球面摩擦带球系数 (Throw μ)</span><span id="l-thr">${cond.ballFrictionCoeff.toFixed(3)}</span></div>
          <input type="range" id="t-thr" min="0.030" max="0.095" step="0.005" value="${cond.ballFrictionCoeff}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>后处理光影与高刷画质档位 (N8AO + HDR Bloom + SMAA)</span></div>
          <select id="t-qual">
            <option value="competitive_160" ${s.quality === 'competitive_160' ? 'selected' : ''}>160Hz 极速直通竞技档 (关闭 SSAO/Bloom)</option>
            <option value="balanced_high" ${s.quality === 'balanced_high' ? 'selected' : ''}>均衡次世代画质档 (推荐 · N8AO + HDR Bloom + 2K阴影)</option>
            <option value="ultra_cinema" ${s.quality === 'ultra_cinema' ? 'selected' : ''}>4K 极致超采样电影光影档 (高精度 N8AO + 4K阴影)</option>
          </select>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>48kHz 多层声学采样器主音量</span><span id="l-vol">${Math.round(s.volume * 100)}%</span></div>
          <input type="range" id="t-vol" min="0" max="1" step="0.02" value="${s.volume}" />
        </div>
      </div>
    `;

    const emitCond = () => {
      cond.hallTheme = (body.querySelector('#t-hall') as HTMLSelectElement).value as HallThemeId;
      cond.clothColor = (body.querySelector('#t-col') as HTMLSelectElement).value as ClothColorPreset;
      cond.clothSpeed = (body.querySelector('#t-spd') as HTMLSelectElement).value as ClothSpeedPreset;
      cond.pocketTightnessDeltaM = parseFloat((body.querySelector('#t-tight') as HTMLInputElement).value);
      cond.cushionRestitutionScale = parseFloat((body.querySelector('#t-cush') as HTMLInputElement).value);
      cond.ballFrictionCoeff = parseFloat((body.querySelector('#t-thr') as HTMLInputElement).value);

      (body.querySelector('#l-tight') as HTMLElement).textContent =
        `${cond.pocketTightnessDeltaM >= 0 ? '+' : ''}${Math.round(cond.pocketTightnessDeltaM * 1000)} mm`;
      (body.querySelector('#l-cush') as HTMLElement).textContent = `${Math.round(cond.cushionRestitutionScale * 100)}%`;
      (body.querySelector('#l-thr') as HTMLElement).textContent = cond.ballFrictionCoeff.toFixed(3);

      this.actions.onUpdateTableConditions({ ...cond });
    };

    for (const sel of ['#t-hall', '#t-col', '#t-spd', '#t-tight', '#t-cush', '#t-thr']) {
      body.querySelector(sel)!.addEventListener('change', emitCond);
    }
    body.querySelector('#t-qual')!.addEventListener('change', (e) =>
      this.actions.onUpdateQuality((e.target as HTMLSelectElement).value as QualityPresetId)
    );
    body.querySelector('#t-vol')!.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      (body.querySelector('#l-vol') as HTMLElement).textContent = `${Math.round(v * 100)}%`;
      this.actions.onUpdateVolume(v);
    });
  }

  private fillRulesVisionTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const erg = { ...s.ergonomics };
    const cfg = { ...s.rules.config };

    body.innerHTML = `
      <div class="sim-section-heading">1. 第一人称趴杆视觉中心与主视眼校准</div>
      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>下巴距杆高度 (Chin Height)</span><span id="rv-chin">${erg.chinHeightCm.toFixed(1)} cm</span></div>
          <input type="range" id="ri-chin" min="3.2" max="22.0" step="0.3" value="${erg.chinHeightCm}" />
        </div>
        <div class="control-field">
          <div class="control-field-header"><span>主视眼横向偏置 (-30mm 左眼 ~ +30mm 右眼)</span><span id="rv-eye">${erg.dominantEyeOffsetMm} mm</span></div>
          <input type="range" id="ri-eye" min="-30" max="30" step="1" value="${erg.dominantEyeOffsetMm}" />
        </div>
        <div class="control-field">
          <div class="control-field-header"><span>趴杆默认视场焦距 (42° 人眼无畸变视角)</span><span id="rv-fov">${erg.stanceFovDeg}°</span></div>
          <input type="range" id="ri-fov" min="36" max="56" step="1" value="${erg.stanceFovDeg}" />
        </div>
      </div>

      <div class="sim-section-heading">2. 赛事规则深度自定义</div>
      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>抢局数 / 目标分</span><span id="rv-race">${cfg.raceTo}</span></div>
          <input type="range" id="ri-race" min="1" max="35" step="1" value="${cfg.raceTo}" />
        </div>
        <div class="control-field">
          <div class="control-field-header"><span>八球指袋制</span></div>
          <select id="ri-call">
            <option value="none" ${cfg.callPocket === 'none' ? 'selected' : ''}>无需指袋</option>
            <option value="eight_only" ${cfg.callPocket === 'eight_only' ? 'selected' : ''}>仅黑八指袋</option>
            <option value="all_shots" ${cfg.callPocket === 'all_shots' ? 'selected' : ''}>全程每一球指袋</option>
          </select>
        </div>
        <div class="control-field">
          <div class="control-field-header"><span>开伦有效吃库数 (0=直轨, 3=三库)</span><span id="rv-cc">${cfg.caromRequiredCushions} 库</span></div>
          <input type="range" id="ri-cc" min="0" max="5" step="1" value="${cfg.caromRequiredCushions}" />
        </div>
        <label class="checkbox-row">
          <span>斯诺克启用 Foul & a Miss 复位重解与 Free Ball</span>
          <input type="checkbox" id="ri-snk" ${cfg.snookerMissRule ? 'checked' : ''} />
        </label>
        <label class="checkbox-row">
          <span>俄式自由金字塔：任意球作母球 + 自落球得分</span>
          <input type="checkbox" id="ri-pyr" ${cfg.pyramidAnyCueBall ? 'checked' : ''} />
        </label>
        <label class="checkbox-row">
          <span>连续三次犯规判负 (3-Foul Rule)</span>
          <input type="checkbox" id="ri-3f" ${cfg.threeFoulLoss ? 'checked' : ''} />
        </label>
      </div>
    `;

    for (const sel of ['#ri-chin', '#ri-eye', '#ri-fov']) {
      body.querySelector(sel)!.addEventListener('input', () => {
        erg.chinHeightCm = parseFloat((body.querySelector('#ri-chin') as HTMLInputElement).value);
        erg.dominantEyeOffsetMm = parseInt((body.querySelector('#ri-eye') as HTMLInputElement).value, 10);
        erg.stanceFovDeg = parseInt((body.querySelector('#ri-fov') as HTMLInputElement).value, 10);
        (body.querySelector('#rv-chin') as HTMLElement).textContent = `${erg.chinHeightCm.toFixed(1)} cm`;
        (body.querySelector('#rv-eye') as HTMLElement).textContent = `${erg.dominantEyeOffsetMm} mm`;
        (body.querySelector('#rv-fov') as HTMLElement).textContent = `${erg.stanceFovDeg}°`;
        this.actions.onUpdateErgonomics({ ...erg });
      });
    }

    for (const sel of ['#ri-race', '#ri-call', '#ri-cc', '#ri-snk', '#ri-pyr', '#ri-3f']) {
      body.querySelector(sel)!.addEventListener('input', () => {
        cfg.raceTo = parseInt((body.querySelector('#ri-race') as HTMLInputElement).value, 10);
        cfg.callPocket = (body.querySelector('#ri-call') as HTMLSelectElement).value as CustomRuleConfig['callPocket'];
        cfg.caromRequiredCushions = parseInt((body.querySelector('#ri-cc') as HTMLInputElement).value, 10);
        cfg.snookerMissRule = (body.querySelector('#ri-snk') as HTMLInputElement).checked;
        cfg.snookerFreeBall = cfg.snookerMissRule;
        cfg.pyramidAnyCueBall = (body.querySelector('#ri-pyr') as HTMLInputElement).checked;
        cfg.pyramidOwnBallScores = cfg.pyramidAnyCueBall;
        cfg.threeFoulLoss = (body.querySelector('#ri-3f') as HTMLInputElement).checked;
        (body.querySelector('#rv-race') as HTMLElement).textContent = String(cfg.raceTo);
        (body.querySelector('#rv-cc') as HTMLElement).textContent = `${cfg.caromRequiredCushions} 库`;
        this.actions.onUpdateCustomRules({ ...cfg });
      });
    }
  }

  private fillTrainingTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const aids = { ...s.aids };

    body.innerHTML = `
      <div class="sim-section-heading">1. 练球沙盒工具与即时回放</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="hud-btn primary" id="tr-open-replay">进入 120Hz 多机位慢动作回放 (P)</button>
        <button class="hud-btn ${s.sandboxEnabled ? 'active' : ''}" id="tr-sandbox">任意摆球沙盒模式 (开启后按住 M 移任意球)</button>
        <button class="hud-btn" id="tr-save-bm">保存当前残局快照</button>
        ${s.hasBookmark ? `<button class="hud-btn" id="tr-load-bm">读取残局快照</button>` : ''}
      </div>

      <div class="sim-section-heading">2. 物理辅助可视化 (默认全关以保持纯净拟真)</div>
      <div class="grid-2">
        <label class="checkbox-row">
          <span>几何球杆中心瞄准虚线</span>
          <input type="checkbox" id="a-geom" ${aids.geometricAimLine ? 'checked' : ''} />
        </label>
        <label class="checkbox-row">
          <span>假想球碰撞球框 (Ghost Ball)</span>
          <input type="checkbox" id="a-ghost" ${aids.ghostBall ? 'checked' : ''} />
        </label>
        <label class="checkbox-row">
          <span>真实塞偏 + 扎杆弧线轨迹预测 (Squirt & Swerve)</span>
          <input type="checkbox" id="a-real" ${aids.realDeflectedPath ? 'checked' : ''} />
        </label>
        <label class="checkbox-row">
          <span>目标球摩擦带球出射路线 (Throw CIT/SIT)</span>
          <input type="checkbox" id="a-ob" ${aids.objectBallPath ? 'checked' : ''} />
        </label>
        <label class="checkbox-row">
          <span>击球后显示母球滑滚状态三维轨迹线</span>
          <input type="checkbox" id="a-rib" ${aids.postShotRibbon ? 'checked' : ''} />
        </label>
      </div>
    `;

    body.querySelector('#tr-open-replay')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onOpenReplay();
    });
    body.querySelector('#tr-sandbox')!.addEventListener('click', () => {
      this.actions.onToggleSandboxMode();
      this.renderActiveModal();
    });
    body.querySelector('#tr-save-bm')!.addEventListener('click', () => {
      this.actions.onSavePositionBookmark();
      this.renderActiveModal();
    });
    body.querySelector('#tr-load-bm')?.addEventListener('click', () => {
      this.closeModal();
      this.actions.onLoadPositionBookmark();
      this.actions.onResumePlay();
    });

    const emitAids = () => {
      aids.geometricAimLine = (body.querySelector('#a-geom') as HTMLInputElement).checked;
      aids.ghostBall = (body.querySelector('#a-ghost') as HTMLInputElement).checked;
      aids.realDeflectedPath = (body.querySelector('#a-real') as HTMLInputElement).checked;
      aids.objectBallPath = (body.querySelector('#a-ob') as HTMLInputElement).checked;
      aids.postShotRibbon = (body.querySelector('#a-rib') as HTMLInputElement).checked;
      this.actions.onUpdateTrainingAids({ ...aids });
    };
    for (const sel of ['#a-geom', '#a-ghost', '#a-real', '#a-ob', '#a-rib']) {
      body.querySelector(sel)!.addEventListener('change', emitAids);
    }
  }

  private renderFoulModal(): void {
    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div style="background:var(--panel-bg);border:1px solid rgba(255,255,255,0.16);border-radius:12px;padding:22px;width:min(460px,90vw);display:flex;flex-direction:column;gap:10px;">
          <div style="font-size:15px;font-weight:700;">对手斯诺克犯规 · 请选择裁决方式</div>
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
    `;
    this.modalHostEl.querySelectorAll('[data-fdec]').forEach((el) =>
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.fdec as 'play_on' | 'replay_opponent' | 'free_ball';
        this.closeModal();
        this.actions.onSnookerFoulDecision(id);
        this.actions.onResumePlay();
      })
    );
  }

  private renderFrameOverModal(s: NonNullable<StudioHUDController['stateSnapshot']>): void {
    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div style="background:var(--panel-bg);border:1px solid rgba(255,255,255,0.16);border-radius:12px;padding:26px;width:min(440px,90vw);text-align:center;display:flex;flex-direction:column;gap:12px;align-items:center;">
          <div style="font-size:17px;font-weight:800;color:#fde047;">${this.frameSummaryTitle}</div>
          <div style="font-size:13px;color:#cbd5e1;">${this.frameSummaryDetail}</div>
          <div style="display:flex;gap:10px;margin-top:6px;">
            <button class="hud-btn" id="btn-fr-rep">回放决胜杆</button>
            <button class="hud-btn primary" id="btn-fr-next">${s.rules.matchOver ? '重新开赛' : '下一局'}</button>
          </div>
        </div>
      </div>
    `;
    this.modalHostEl.querySelector('#btn-fr-rep')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onOpenReplay();
    });
    this.modalHostEl.querySelector('#btn-fr-next')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onNextFrameOrRematch();
      this.actions.onResumePlay();
    });
  }
}
