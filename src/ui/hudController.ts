import {
  buildAimAidPreset,
  CLOTH_COLORS,
  CLOTH_PHYSICS,
  CUE_PRESETS,
  TIP_PHYSICS,
} from '../core/equipment';
import {
  AIDifficulty,
  AimAidPresetId,
  AimLineColorPreset,
  AimLineStyle,
  ButtWood,
  CameraErgonomicsConfig,
  ClothColorPreset,
  ClothSpeedPreset,
  CueSpec,
  CustomRuleConfig,
  DisciplineId,
  FerruleMaterial,
  GameMode,
  GhostBallStyle,
  HallThemeId,
  QualityPresetId,
  ShaftMaterial,
  ShotRecord,
  TableConditionSpec,
  TipHardness,
  TrainingAidsConfig,
  WrapStyle,
} from '../core/types';
import {
  CueShowcaseRenderer,
  renderCueCardIllustrationSVG,
  ShowcaseFocusZone,
} from '../render/cueShowcaseRenderer';
import { ReplayCameraMode, ShotReplaySystem } from '../replay/replaySystem';
import { PRO_DRILLS, TrainingDrill } from '../rules/drills';
import { CueSportRuleEngine, FoulDecisionOption } from '../rules/ruleEngine';

export type MenuTabId =
  | 'match'
  | 'cue_armory'
  | 'aim_aids'
  | 'rules_venue'
  | 'controls';

export type SpecialModalId = null | 'pause_menu' | 'foul_decision' | 'frame_over';

export const DISCIPLINE_META: Record<
  DisciplineId,
  { titleZh: string; shortZh: string; descZh: string }
> = {
  heyball: {
    titleZh: '中式八球 (CBSA 9尺紧袋赛台)',
    shortZh: '中式八球',
    descZh: '2540×1270mm · 57.15mm 球 · 85mm 圆弧紧袋口 · 全色与花色分组清台。',
  },
  snooker15: {
    titleZh: '英式斯诺克 · 15红球标准赛 (12尺)',
    shortZh: '斯诺克 15红',
    descZh: '3569×1778mm · 52.5mm 球 · 顺毛台昵 · 完整红彩交替、彩球置点与犯规复位。',
  },
  snooker6: {
    titleZh: '英式斯诺克 · 6红球快棋赛 (12尺)',
    shortZh: '斯诺克 6红',
    descZh: '12 尺赛台配 6 颗红球快节奏攻防清彩对局。',
  },
  american8: {
    titleZh: '美式八球 (WPA 9尺宽袋赛台)',
    shortZh: '美式八球',
    descZh: '112mm 折角宽袋口 · 畅快进攻与冲跳杆清台。',
  },
  american9: {
    titleZh: '美式九球 (WPA 9尺钻石摆球)',
    shortZh: '美式九球',
    descZh: '每杆首碰台面最小号球 · 传球或单杆打进 9 号球即获胜。',
  },
  pyramid: {
    titleZh: '俄式自由金字塔 (12尺重球极窄袋)',
    shortZh: '俄式金字塔',
    descZh: '68mm 重球配 73mm 窄袋 · 台面任意球均可当母球击打，“自落球”同样得分。',
  },
  carom3: {
    titleZh: '三库开伦 (UMB 10尺无袋赛台)',
    shortZh: '三库开伦',
    descZh: '无袋加热赛台 · 母球触碰第二颗目标球前须累计吃满 3 库。',
  },
  carom1: {
    titleZh: '一库开伦 (10尺无袋走位赛)',
    shortZh: '一库开伦',
    descZh: '母球吃满 1 库并先后碰撞两颗目标球即得分，适合练习分离角与聚球。',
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

export class StudioHUDController {
  private root: HTMLElement;
  private actions: HUDActions;

  public activeModal: SpecialModalId = null;
  public activeTab: MenuTabId = 'match';
  public cueShowcase = new CueShowcaseRenderer();
  private activeShowcaseFocus: ShowcaseFocusZone = 'full';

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
      ['移动鼠标 (无需按键)', '平滑旋转瞄准线与视角俯仰 (按住 Shift 进入慢速精瞄)'],
      ['按住 S + 前后推拉鼠标', '前后运杆并向前加速出杆击球 (自由视角下按 S 立即归位趴杆)'],
      ['按住 V + 移动鼠标 (或 WASD)', '严格沿你当前视角朝向前后左右平移走动 (松开 V 自由转头观察)'],
      ['按住 M + 移动鼠标', '严格沿你当前屏幕上下左右方向平滑摆球 (零延迟，松手即停)'],
      ['按住 E + 移动鼠标', '调节母球高低左右打点加塞 (双击 E 归零中心点)'],
      ['按住 B + 移动鼠标', '上下调节抬杆仰角 (跳球/弧线球)，双击 B 恢复平杆'],
      ['按住 左键 + 前后移动 / 滚轮', '光学变焦拉近看清远台瞄准点 (或按 Z 切换)'],
      ['G 键 / K 键', '一键切换辅助线模式 (G) / 打开 3D 我的球杆装备库 (K)'],
      ['数字键 1 / 2 / 3 / 4', '秒切球杆袋：[1] 主战杆  [2] 冲球杆  [3] 跳球杆  [4] 备用加长杆'],
      ['Space (空格) / O 键', '站立顺线观察 ↔ 趴杆切换 / 俯视球台全景 (O)'],
      ['R / P / C', '重打上一杆 (R) / 120Hz 慢动作回放 (P) / 擦巧克粉 (C)'],
      ['Esc', '打开游戏主菜单 (玩法切换 / 3D 球杆库 / 辅助线定制 / 规则与灵敏度)'],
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
          <span>PureCue 操控速查 (松开 H 自动隐藏)</span>
          <span style="color:#7dd3fc;font-size:12px;">K 球杆库 · G 辅助线 · Esc 主菜单</span>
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
      if (defaultTab && this.activeTab !== defaultTab) {
        this.activeTab = defaultTab;
        this.renderActiveModal();
        return;
      }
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
    this.cueShowcase.unmount();
    this.pendingFoulDecisions = decisions;
    this.activeModal = 'foul_decision';
    document.body.classList.add('menu-open');
    this.renderActiveModal();
  }

  public showFrameOverModal(titleZh: string, detailZh: string): void {
    this.cueShowcase.unmount();
    this.frameSummaryTitle = titleZh;
    this.frameSummaryDetail = detailZh;
    this.activeModal = 'frame_over';
    document.body.classList.add('menu-open');
    this.renderActiveModal();
  }

  public closeModal(): void {
    this.cueShowcase.unmount();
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
    const {
      discipline,
      mode,
      rules,
      cueCase,
      activeCueSlot,
      ergonomics,
      speedLockCapMs,
      replay,
    } = this.stateSnapshot;
    const cue = cueCase[activeCueSlot];

    this.tickerEl.style.opacity = String(ergonomics.hudMinimalOpacity);

    const targetInfo = this.formatShortTargetInfo(rules);
    const bihHint = rules.ballInHand
      ? `自由球 (${rules.ballInHand === 'd_zone' ? 'D区内' : rules.ballInHand === 'behind_head_string' ? '开球线后' : '全台'})：按住 M + 移动鼠标平滑摆球`
      : !params.isPointerLocked && !this.isMenuOpen() && !replay.isReplaying
        ? '点击画面锁定无边界鼠标 · 按 K 打开3D球杆库 · 按 G 切换辅助线 · Esc 菜单'
        : '';

    const tickerSig = `${rules.currentPlayer}_${rules.scores[0]}_${rules.scores[1]}_${rules.framesWon[0]}_${rules.framesWon[1]}_${rules.currentBreak}_${discipline}_${mode}_${targetInfo}_${bihHint}`;
    if (this.tickerEl.dataset.sig !== tickerSig) {
      this.tickerEl.dataset.sig = tickerSig;
      this.tickerEl.innerHTML = `
        <div class="ticker-line">
          <span class="ticker-player ${rules.currentPlayer === 0 ? 'active' : ''}">
            ${rules.currentPlayer === 0 ? '<span class="ticker-turn-dot"></span>' : ''}
            <span>${rules.playerNames[0]}</span>
            <span class="ticker-score">${rules.scores[0]}</span>
          </span>
          ${
            mode !== 'practice' && mode !== 'drill'
              ? `
            <span class="ticker-sep">(${rules.framesWon[0]}-${rules.framesWon[1]})</span>
            <span class="ticker-player ${rules.currentPlayer === 1 ? 'active' : ''}">
              <span class="ticker-score">${rules.scores[1]}</span>
              <span>${rules.playerNames[1]}</span>
              ${rules.currentPlayer === 1 ? '<span class="ticker-turn-dot"></span>' : ''}
            </span>`
              : ''
          }
          <span class="ticker-sep">|</span>
          <span class="ticker-meta">${DISCIPLINE_META[discipline].shortZh} · ${targetInfo}</span>
          ${rules.currentBreak > 0 ? `<span class="ticker-hint">单杆 ${rules.currentBreak}</span>` : ''}
        </div>
        ${bihHint ? `<div class="ticker-hint">${bihHint}</div>` : ''}
        ${this.buildContextualRuleChipsHTML(rules)}
      `;

      this.tickerEl.querySelectorAll('[data-nom]').forEach((btn) =>
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.actions.onNominateSnookerColor(Number((btn as HTMLElement).dataset.nom));
        })
      );
      this.tickerEl.querySelectorAll('[data-pkt]').forEach((btn) =>
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.actions.onCallPoolPocket(Number((btn as HTMLElement).dataset.pkt));
        })
      );
    }

    const speedLockTag = speedLockCapMs > 0 ? ` · 定速 ${speedLockCapMs.toFixed(1)}m/s` : '';
    this.watermarkEl.textContent = `[${activeCueSlot + 1}] ${cue.name.split(' · ')[0]}${speedLockTag} · ${Math.round(params.fps)} FPS · S 出杆 | V 移视角 | M 摆球 | G 辅助线 | K 球杆库 | Esc 菜单`;

    if (params.showSpinContext) {
      this.spinReticleEl.classList.add('visible');
      const tipProfile = TIP_PHYSICS[cue.tipHardness];
      const safePct = Math.round(tipProfile.maxSafeOffsetRatio * (0.65 + 0.35 * cue.chalkLevel) * 86);
      this.spinSafeRingEl.style.width = `${safePct}%`;
      this.spinSafeRingEl.style.height = `${safePct}%`;

      const dotX = 50 + params.tipOffsetX * 38;
      const dotY = 50 - params.tipOffsetY * 38;
      this.spinDotEl.style.left = `${dotX}%`;
      this.spinDotEl.style.top = `${dotY}%`;

      const vLbl =
        params.tipOffsetY > 0.08
          ? `高杆 ${Math.round(params.tipOffsetY * 100)}%`
          : params.tipOffsetY < -0.08
            ? `低杆 ${Math.round(-params.tipOffsetY * 100)}%`
            : '中杆';
      const hLbl =
        params.tipOffsetX > 0.08
          ? `右塞 ${Math.round(params.tipOffsetX * 100)}%`
          : params.tipOffsetX < -0.08
            ? `左塞 ${Math.round(-params.tipOffsetX * 100)}%`
            : '无横塞';
      this.spinReadoutEl.innerHTML = `${vLbl} · ${hLbl}<br><span style="color:#7dd3fc;font-size:11px;">塞偏 ${params.squirtDeg >= 0 ? '+' : ''}${params.squirtDeg.toFixed(2)}° · 巧克 ${Math.round(cue.chalkLevel * 100)}%</span>`;
    } else {
      this.spinReticleEl.classList.remove('visible');
    }

    if (params.showBridgeContext) {
      this.bridgeBadgeEl.classList.add('visible');
      this.bridgeBadgeEl.textContent = `抬杆仰角 ${params.effectiveElevDeg.toFixed(1)}° · 手架距离 ${Math.round(params.bridgeDistanceM * 100)} cm`;
    } else {
      this.bridgeBadgeEl.classList.remove('visible');
    }

    if (params.isStroking) {
      this.strokeHairlineEl.classList.add('visible');
      const pct = Math.min(100, Math.round((params.pullBackMeters / 0.32) * 100));
      this.strokeFillEl.style.width = `${pct}%`;
    } else {
      this.strokeHairlineEl.classList.remove('visible');
    }

    if (params.isHoldingHelp && !this.isMenuOpen()) {
      this.holdHelpEl.classList.add('visible');
    } else {
      this.holdHelpEl.classList.remove('visible');
    }

    if (replay.isReplaying && replay.activeRecord) {
      this.replayBarEl.style.display = 'flex';
      this.syncReplayBarDOM(replay);
    } else {
      this.replayBarEl.style.display = 'none';
      delete this.replayBarEl.dataset.sig;
    }
  }

  private buildContextualRuleChipsHTML(rules: CueSportRuleEngine): string {
    const needNom =
      (rules.discipline === 'snooker15' || rules.discipline === 'snooker6') &&
      !rules.snookerOnRed &&
      !rules.isInClearancePhase;
    const grp = rules.playerGroups[rules.currentPlayer];
    const needPocket =
      (rules.discipline === 'heyball' || rules.discipline === 'american8') &&
      (rules.config.callPocket === 'all_shots' ||
        (rules.config.callPocket === 'eight_only' && grp !== null));

    if (!needNom && !needPocket) return '';

    if (needNom) {
      const colors: Array<[number, string, string]> = [
        [22, '黄2', '#eab308'],
        [23, '绿3', '#16a34a'],
        [24, '棕4', '#92400e'],
        [25, '蓝5', '#2563eb'],
        [26, '粉6', '#ec4899'],
        [27, '黑7', '#334155'],
      ];
      return `<div class="hud-interactive" style="display:flex;gap:5px;margin-top:4px;">
        <span style="font-size:11px;color:#cbd5e1;align-self:center;">指定彩球:</span>
        ${colors
          .map(
            ([id, lbl, hex]) =>
              `<button class="hud-btn ${rules.nominatedColorId === id ? 'active' : ''}" data-nom="${id}" style="padding:2px 8px;font-size:11px;border-left:3px solid ${hex};">${lbl}</button>`
          )
          .join('')}
      </div>`;
    }

    const pNames = ['左上底', '上中袋', '右上底', '左下底', '下中袋', '右下底'];
    return `<div class="hud-interactive" style="display:flex;gap:5px;margin-top:4px;">
      <span style="font-size:11px;color:#cbd5e1;align-self:center;">指袋:</span>
      ${pNames
        .map(
          (nm, idx) =>
            `<button class="hud-btn ${rules.calledPocketIndex === idx ? 'active' : ''}" data-pkt="${idx}" style="padding:2px 7px;font-size:11px;">${nm}</button>`
        )
        .join('')}
    </div>`;
  }

  private formatShortTargetInfo(rules: CueSportRuleEngine): string {
    const grp = rules.playerGroups[rules.currentPlayer];
    const snookerClearNames = ['黄球(2)', '绿球(3)', '棕球(4)', '蓝球(5)', '粉球(6)', '黑球(7)'];
    switch (rules.discipline) {
      case 'heyball':
      case 'american8':
        if (rules.poolOpenTable || !grp) return '开放球台';
        if (grp === 'solids') return '全色 1-7';
        return '花色 9-15';
      case 'american9':
        return '最小号目标球';
      case 'snooker15':
      case 'snooker6':
        if (rules.isInClearancePhase) return `清彩 ${snookerClearNames[rules.clearanceColorIndex] ?? '彩球'}`;
        if (rules.snookerOnRed) return '目标 红球';
        return '目标 彩球';
      case 'pyramid':
        return `自由母球 · 抢 ${rules.config.raceTo}`;
      case 'carom3':
      case 'carom1':
        return `需满 ${rules.config.caromRequiredCushions} 库`;
    }
  }

  private syncReplayBarDOM(replay: ShotReplaySystem): void {
    const rec = replay.activeRecord!;
    const cams: Array<[ReplayCameraMode, string]> = [
      ['broadcast', 'TV转播'],
      ['follow_cue', '跟母球'],
      ['pocket_closeup', '袋口微距'],
      ['free_orbit', '环绕'],
      ['pov', '原机位'],
    ];
    const speeds = [0.15, 0.25, 0.5, 1.0];
    const sig = `${rec.shotNumber}_${replay.isPaused}_${replay.playbackSpeed}_${replay.cameraMode}`;

    if (this.replayBarEl.dataset.sig !== sig) {
      this.replayBarEl.dataset.sig = sig;
      this.replayBarEl.innerHTML = `
        <div class="replay-row">
          <div style="display:flex;gap:5px;align-items:center;">
            <button class="hud-btn primary" id="rp-play">${replay.isPaused ? '▶ 播放' : '⏸ 暂停'}</button>
            ${speeds
              .map(
                (sp) =>
                  `<button class="hud-btn ${Math.abs(replay.playbackSpeed - sp) < 0.01 ? 'active' : ''}" data-rpspd="${sp}">${sp}x</button>`
              )
              .join('')}
          </div>
          <div style="display:flex;gap:4px;">
            ${cams
              .map(
                ([m, lbl]) =>
                  `<button class="hud-btn ${replay.cameraMode === m ? 'active' : ''}" data-rpcam="${m}">${lbl}</button>`
              )
              .join('')}
          </div>
          <div style="display:flex;gap:5px;">
            <button class="hud-btn" id="rp-json">导出</button>
            <button class="hud-btn" id="rp-exit">退出 (P)</button>
          </div>
        </div>
        <div class="replay-row">
          <span id="rp-clock" style="font-size:11px;color:#94a3b8;min-width:95px;"></span>
          <input type="range" id="rp-scrub" min="0" max="${Math.max(0.1, rec.duration).toFixed(3)}" step="0.005" value="${replay.currentTime.toFixed(3)}" style="flex:1;accent-color:#38bdf8;" />
        </div>
      `;

      this.replayBarEl.querySelector('#rp-play')!.addEventListener('click', () =>
        this.actions.onReplayTogglePause()
      );
      this.replayBarEl.querySelector('#rp-json')!.addEventListener('click', () =>
        this.actions.onExportReplayJson()
      );
      this.replayBarEl.querySelector('#rp-exit')!.addEventListener('click', () =>
        this.actions.onCloseReplay()
      );
      this.replayBarEl.querySelectorAll('[data-rpspd]').forEach((b) =>
        b.addEventListener('click', () =>
          this.actions.onReplaySetSpeed(parseFloat((b as HTMLElement).dataset.rpspd!))
        )
      );
      this.replayBarEl.querySelectorAll('[data-rpcam]').forEach((b) =>
        b.addEventListener('click', () =>
          this.actions.onReplaySetCamera((b as HTMLElement).dataset.rpcam as ReplayCameraMode)
        )
      );
      this.replayBarEl.querySelector('#rp-scrub')!.addEventListener('input', (e) =>
        this.actions.onReplaySeek(parseFloat((e.target as HTMLInputElement).value))
      );
    }

    const scrub = this.replayBarEl.querySelector('#rp-scrub') as HTMLInputElement | null;
    if (scrub && document.activeElement !== scrub) scrub.value = replay.currentTime.toFixed(3);
    const clk = this.replayBarEl.querySelector('#rp-clock');
    if (clk) clk.textContent = `${replay.currentTime.toFixed(2)}s / ${rec.duration.toFixed(2)}s`;
  }

  public renderActiveModal(): void {
    if (!this.stateSnapshot) return;
    if (this.activeModal === null) {
      this.cueShowcase.unmount();
      this.modalHostEl.innerHTML = '';
      return;
    }

    if (this.activeModal === 'foul_decision') {
      this.cueShowcase.unmount();
      this.renderFoulModal();
      return;
    }

    if (this.activeModal === 'frame_over') {
      this.cueShowcase.unmount();
      this.renderFrameOverModal(this.stateSnapshot);
      return;
    }

    if (this.activeTab !== 'cue_armory') {
      this.cueShowcase.unmount();
    }

    const s = this.stateSnapshot;
    const tabs: Array<{ id: MenuTabId; label: string }> = [
      { id: 'match', label: '开始打球 · 玩法模式' },
      { id: 'cue_armory', label: '我的球杆库 (3D装备)' },
      { id: 'aim_aids', label: '辅助线与练球设置' },
      { id: 'rules_venue', label: '比赛规则与球房场景' },
      { id: 'controls', label: '操控与视角灵敏度' },
    ];

    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div class="sim-menu-shell">
          <div class="sim-menu-sidebar">
            <div>
              <div class="sim-brand-title">PureCue 台球</div>
              ${tabs
                .map(
                  (t) =>
                    `<button class="sim-nav-btn ${this.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`
                )
                .join('')}
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <div style="font-size:11px;color:#94a3b8;line-height:1.5;padding:0 6px;">
                快捷呼出：<span class="kbd-tag">K</span> 球杆库 · <span class="kbd-tag">G</span> 辅助线
              </div>
              <button class="sim-resume-btn" id="btn-sim-resume">返回球台继续打球 (Esc)</button>
            </div>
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
      case 'match':
        this.fillMatchTab(body, s);
        break;
      case 'cue_armory':
        this.fillCueArmoryTab(body, s);
        break;
      case 'aim_aids':
        this.fillAimAidsTab(body, s);
        break;
      case 'rules_venue':
        this.fillRulesVenueTab(body, s);
        break;
      case 'controls':
        this.fillControlsTab(body, s);
        break;
    }
  }

  /* =========================================================================
     TAB 1: PLAY & MATCH MODES
     ========================================================================= */
  private fillMatchTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    let selDisc = s.discipline;
    let selMode: GameMode = s.mode === 'drill' ? 'vs_ai' : s.mode;
    let selAi = s.aiDifficulty;

    const render = () => {
      body.innerHTML = `
        <div class="sim-section-heading">选择台球玩法与对战模式</div>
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

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border-radius:10px;border:1px solid rgba(255,255,255,0.08);">
          <div style="display:flex;gap:6px;">
            <button class="hud-btn ${selMode === 'vs_ai' ? 'active' : ''}" data-mode="vs_ai">单机挑战电脑 (VS AI)</button>
            <button class="hud-btn ${selMode === 'hotseat_2p' ? 'active' : ''}" data-mode="hotseat_2p">本地双人对战 (2P)</button>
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
          <button class="hud-btn primary" id="btn-start-match" style="padding:8px 22px;">开始新对局</button>
        </div>

        <div class="sim-section-heading">残局与杆法挑战题库 (打球时按 R 可随时重打当前球)</div>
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

  /* =========================================================================
     TAB 2: 3D INTERACTIVE CUE ARMORY / EQUIPMENT SHOWCASE (`我的球杆库`)
     ========================================================================= */
  private computeCueVisualRatings(cue: CueSpec): {
    power: number;
    spin: number;
    accuracy: number;
    forgiveness: number;
  } {
    const tip = TIP_PHYSICS[cue.tipHardness];
    const power = Math.min(
      100,
      Math.round(((cue.massOz - 9) / 15) * 42 + ((tip.restitution - 0.65) / 0.24) * 58)
    );
    const spin = Math.min(
      100,
      Math.round(((tip.friction - 0.5) / 0.34) * 65 + ((14.2 - cue.tipDiameterMm) / 5.2) * 35)
    );
    const accuracy = Math.min(100, Math.round((1.05 - cue.shaftDeflectionFactor) * 95));
    const forgiveness = Math.min(
      100,
      Math.round(((cue.tipDiameterMm - 8.8) / 5.2) * 52 + tip.maxSafeOffsetRatio * 58)
    );
    return { power, spin, accuracy, forgiveness };
  }

  private fillCueArmoryTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const slotIdx = s.activeCueSlot;
    const cue = { ...s.cueCase[slotIdx] };
    const slotNames = ['[1] 主战杆', '[2] 开球冲杆', '[3] 凌空跳杆', '[4] 备用/加长杆'];
    const focusBtns: Array<[ShowcaseFocusZone, string]> = [
      ['full', '全景整杆'],
      ['tip_ferrule', '皮头与先角微距'],
      ['forearm_inlay', '前肢插角镶嵌'],
      ['butt_wrap', '握把与后把铭牌'],
    ];

    body.innerHTML = `
      <!-- Live 3D WebGL Cue Showcase Stage -->
      <div class="cue-showcase-stage">
        <canvas class="cue-showcase-canvas" id="cue-showcase-canvas"></canvas>
        <div class="cue-stage-header">
          <div class="cue-stage-badge">${cue.archetypeZh ?? '定制战杆'} · 装备槽 [${slotIdx + 1}]</div>
          <div class="cue-stage-title">${cue.name}</div>
          <div class="cue-stage-sub">${cue.subtitleZh ?? `${cue.tipDiameterMm.toFixed(1)}mm 皮头 · ${cue.massOz.toFixed(1)} oz · ${(cue.lengthM * 100).toFixed(0)} cm`}</div>
        </div>
        <div class="cue-stage-cam-bar">
          <div class="cue-cam-pills">
            ${focusBtns
              .map(
                ([z, lbl]) =>
                  `<button class="cue-cam-pill ${this.activeShowcaseFocus === z ? 'active' : ''}" data-focus="${z}">${lbl}</button>`
              )
              .join('')}
          </div>
          <span style="font-size:11px;color:#94a3b8;text-shadow:0 1px 4px #000;">鼠标拖拽可 360° 旋转检视 · 滚轮缩放</span>
        </div>
      </div>

      <!-- 4 Equipped Bag Slots (Keys 1..4 in gameplay) -->
      <div>
        <div style="font-size:12px;font-weight:700;color:#cbd5e1;margin-bottom:6px;">随身四槽球杆袋（打球时按数字键 1 / 2 / 3 / 4 秒切）</div>
        <div class="cue-bag-slots">
          ${slotNames
            .map((nm, idx) => {
              const sc = s.cueCase[idx];
              return `
              <button class="cue-slot-pill ${idx === slotIdx ? 'active' : ''}" data-slot="${idx}">
                <div style="font-size:11px;color:#7dd3fc;font-weight:700;">${nm}</div>
                <div style="font-size:12.5px;color:#ffffff;font-weight:700;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sc.name.split(' · ')[0]}</div>
                <div style="font-size:11px;color:#94a3b8;margin-top:1px;">${sc.tipDiameterMm.toFixed(1)}mm · ${sc.massOz.toFixed(1)}oz</div>
              </button>`;
            })
            .join('')}
        </div>
      </div>

      <!-- Visual Cue Collection Gallery -->
      <div class="sim-section-heading">馆藏名杆图鉴（点击即可装入当前 [${slotIdx + 1}] 号杆位）</div>
      <div class="cue-gallery-grid">
        ${CUE_PRESETS.map((p) => {
          const ratings = this.computeCueVisualRatings(p);
          const isEquipped = cue.id === p.id;
          return `
            <div class="cue-visual-card ${isEquipped ? 'equipped' : ''}" data-cpreset="${p.id}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span style="font-weight:800;font-size:13px;color:#ffffff;">${p.name}</span>
                <span style="font-size:10.5px;padding:2px 7px;border-radius:99px;background:rgba(255,255,255,0.08);color:${p.accentHex ?? '#fde047'};font-weight:700;white-space:nowrap;">${isEquipped ? '✓ 当前装备' : p.archetypeZh ?? '名杆'}</span>
              </div>
              <div class="cue-svg-box">${renderCueCardIllustrationSVG(p)}</div>
              <div style="font-size:11px;color:#94a3b8;">${p.subtitleZh ?? ''}</div>
              <div class="cue-stats-grid">
                <div class="stat-bar-row"><span>传力</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${ratings.power}%"></div></div><span>${ratings.power}</span></div>
                <div class="stat-bar-row"><span>旋转</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${ratings.spin}%"></div></div><span>${ratings.spin}</span></div>
                <div class="stat-bar-row"><span>准度</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${ratings.accuracy}%"></div></div><span>${ratings.accuracy}</span></div>
                <div class="stat-bar-row"><span>容错</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${ratings.forgiveness}%"></div></div><span>${ratings.forgiveness}</span></div>
              </div>
            </div>`;
        }).join('')}
      </div>

      <!-- Second-Level Collapsible Custom Cue Parts Workshop -->
      <details class="advanced-drawer">
        <summary>
          <span>▸ 二级配件改装工坊（自由更换皮头直径 / 硬度 / 先角 / 前肢木材 / 握把 / 25cm 加长把）</span>
          <span style="font-size:11px;color:#94a3b8;">点击展开</span>
        </summary>
        <div class="advanced-drawer-body">
          <div class="grid-2">
            <div class="control-field">
              <div class="control-field-header"><span>皮头直径 (9.4mm 斯诺克 ~ 13.5mm 冲跳)</span><span id="c-tipd">${cue.tipDiameterMm.toFixed(1)} mm</span></div>
              <input type="range" id="i-tipd" min="9.2" max="13.8" step="0.1" value="${cue.tipDiameterMm}" />
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>球杆配重</span><span id="c-mass">${cue.massOz.toFixed(1)} oz</span></div>
              <input type="range" id="i-mass" min="9.5" max="24.5" step="0.2" value="${cue.massOz}" />
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>皮头硬度层次</span></div>
              <select id="i-hard">
                ${(Object.keys(TIP_PHYSICS) as TipHardness[])
                  .map(
                    (h) =>
                      `<option value="${h}" ${cue.tipHardness === h ? 'selected' : ''}>${TIP_PHYSICS[h].labelZh}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>前肢材质 / 先角 / 后把木材</span></div>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;">
                <select id="i-shaft">
                  <option value="ash" ${cue.shaftMaterial === 'ash' ? 'selected' : ''}>箭纹白蜡木</option>
                  <option value="maple" ${cue.shaftMaterial === 'maple' ? 'selected' : ''}>北美硬枫木</option>
                  <option value="carbon" ${cue.shaftMaterial === 'carbon' ? 'selected' : ''}>3K斜纹碳纤</option>
                </select>
                <select id="i-ferr">
                  <option value="brass" ${cue.ferruleMaterial === 'brass' ? 'selected' : ''}>黄铜先角</option>
                  <option value="titanium" ${cue.ferruleMaterial === 'titanium' ? 'selected' : ''}>钛合金先角</option>
                  <option value="juma" ${cue.ferruleMaterial === 'juma' ? 'selected' : ''}>象牙白Juma</option>
                  <option value="carbon" ${cue.ferruleMaterial === 'carbon' ? 'selected' : ''}>黑电木先角</option>
                </select>
                <select id="i-butt">
                  <option value="ebony" ${cue.buttWood === 'ebony' ? 'selected' : ''}>乌木后把</option>
                  <option value="rosewood" ${cue.buttWood === 'rosewood' ? 'selected' : ''}>印度紫檀</option>
                  <option value="tulipwood" ${cue.buttWood === 'tulipwood' ? 'selected' : ''}>郁金香木</option>
                  <option value="purpleheart" ${cue.buttWood === 'purpleheart' ? 'selected' : ''}>南美紫芯木</option>
                  <option value="walnut" ${cue.buttWood === 'walnut' ? 'selected' : ''}>北美胡桃木</option>
                  <option value="birdseye" ${cue.buttWood === 'birdseye' ? 'selected' : ''}>鸟眼枫木</option>
                  <option value="carbon_matte" ${cue.buttWood === 'carbon_matte' ? 'selected' : ''}>哑光全碳</option>
                </select>
              </div>
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>握把包裹</span></div>
              <select id="i-wrap">
                <option value="wrapless" ${cue.wrapStyle === 'wrapless' ? 'selected' : ''}>通杆光把 (无缠线)</option>
                <option value="leather" ${cue.wrapStyle === 'leather' ? 'selected' : ''}>压纹小牛皮握把</option>
                <option value="linen" ${cue.wrapStyle === 'linen' ? 'selected' : ''}>爱尔兰亚麻缠线</option>
                <option value="rubber" ${cue.wrapStyle === 'rubber' ? 'selected' : ''}>分段防滑运动胶把</option>
              </select>
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>前肢抗塞偏调校</span><span id="c-sq">塞偏 ${Math.round(cue.shaftDeflectionFactor * 100)}%</span></div>
              <input type="range" id="i-sq" min="0" max="1.05" step="0.03" value="${cue.shaftDeflectionFactor}" />
            </div>
            <label class="checkbox-row">
              <span>尾部旋入 25cm 碳纤加长把</span>
              <input type="checkbox" id="i-ext" ${cue.hasExtension ? 'checked' : ''} />
            </label>
            <label class="checkbox-row">
              <span>每杆自动擦满巧克粉</span>
              <input type="checkbox" id="i-achk" ${cue.autoChalk ? 'checked' : ''} />
            </label>
          </div>
        </div>
      </details>
    `;

    // Mount live 3D showcase canvas!
    const canvas = body.querySelector('#cue-showcase-canvas') as HTMLCanvasElement;
    requestAnimationFrame(() => {
      if (this.activeModal === 'pause_menu' && this.activeTab === 'cue_armory') {
        this.cueShowcase.mountToCanvas(canvas, cue);
        this.cueShowcase.setFocusZone(this.activeShowcaseFocus, true);
      }
    });

    body.querySelectorAll('[data-focus]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const z = (btn as HTMLElement).dataset.focus as ShowcaseFocusZone;
        this.activeShowcaseFocus = z;
        body.querySelectorAll('[data-focus]').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        this.cueShowcase.setFocusZone(z, true);
      })
    );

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

    const emitCustom = () => {
      cue.id = 'custom_workshop';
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
      (body.querySelector('#c-sq') as HTMLElement).textContent = `塞偏 ${Math.round(cue.shaftDeflectionFactor * 100)}%`;

      this.actions.onUpdateCueInSlot(slotIdx, { ...cue });
      this.cueShowcase.setCueSpec(cue);
    };

    for (const sel of ['#i-tipd', '#i-mass', '#i-hard', '#i-sq', '#i-shaft', '#i-ferr', '#i-butt', '#i-wrap', '#i-ext', '#i-achk']) {
      body.querySelector(sel)!.addEventListener('input', emitCustom);
    }
  }

  /* =========================================================================
     TAB 3: RICH AIMING LINES & PRACTICE TOOLS (`辅助线与练球`)
     ========================================================================= */
  private fillAimAidsTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    let aids = { ...s.aids };

    const presets: Array<{ id: AimAidPresetId; title: string; desc: string }> = [
      {
        id: 'standard_dual',
        title: '标准双线 (推荐)',
        desc: '清晰实线 + 假想球接触圆环 + 目标球进球线 + 母球分离角短线。',
      },
      {
        id: 'short_club',
        title: '俱乐部短虚线',
        desc: '仅显示近距离瞄准虚线与短接触引导，锻炼远台目测准度。',
      },
      {
        id: 'corridor_drill',
        title: '双轨球宽防蹭走廊',
        desc: '绘出真实一颗球宽度的通球走廊与立体水晶假想球，防撞障碍球一目了然。',
      },
      {
        id: 'pro_master',
        title: '大师全路线 (含2库反弹)',
        desc: '全场满长瞄准线 + 两库解球反弹折线 + 完整母球塞偏弧线走位预测。',
      },
      {
        id: 'off',
        title: '纯净拟真 (关闭辅助线)',
        desc: '完全依靠肉眼瞄准与球感走位，还原真实线下台球桌体验。',
      },
    ];

    const styles: Array<[AimLineStyle, string]> = [
      ['solid', '精致实线'],
      ['dashed', '竞技虚线'],
      ['dotted', '微光点阵'],
      ['corridor', '双轨球宽走廊'],
    ];

    const colors: Array<[AimLineColorPreset, string, string]> = [
      ['classic_white', '经典纯白', '#f8fafc'],
      ['cyan_ice', '冰魄青蓝', '#38bdf8'],
      ['emerald_neon', '翡翠荧光', '#34d399'],
      ['amber_gold', '流金琥珀', '#fde047'],
    ];

    const ghosts: Array<[GhostBallStyle, string]> = [
      ['ring', '精密接触圆环'],
      ['crystal', '立体半透明水晶球'],
      ['off', '隐藏假想球'],
    ];

    body.innerHTML = `
      <div class="sim-section-heading">1. 辅助线一键预设（打球时按 G 键可随时循环切换）</div>
      <div class="grid-cards">
        ${presets
          .map(
            (p) => `
          <div class="choice-card ${aids.aimPreset === p.id ? 'selected' : ''}" data-apreset="${p.id}">
            <div class="choice-card-title">${p.title}</div>
            <div class="choice-card-desc">${p.desc}</div>
          </div>`
          )
          .join('')}
      </div>

      <div class="sim-section-heading">2. 辅助线样式、配色、长短与吃库反弹定制</div>
      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>辅助线线条样式</span></div>
          <div class="swatch-row">
            ${styles
              .map(
                ([id, lbl]) =>
                  `<button class="hud-btn ${aids.aimLineStyle === id && aids.geometricAimLine ? 'active' : ''}" data-lstyle="${id}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>辅助线主题配色</span></div>
          <div class="swatch-row">
            ${colors
              .map(
                ([id, lbl, hex]) =>
                  `<button class="color-swatch-btn ${aids.lineColorPreset === id ? 'active' : ''}" data-lcol="${id}"><span class="swatch-dot" style="background:${hex}"></span>${lbl}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>主瞄准线长度</span><span id="v-alen">${aids.geometricAimLine ? `${aids.aimLineLengthM.toFixed(2)} 米` : '已关闭'}</span></div>
          <input type="range" id="s-alen" min="0" max="4.0" step="0.1" value="${aids.geometricAimLine ? aids.aimLineLengthM : 0}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>目标球进球路线长度</span><span id="v-olen">${aids.objectBallPath && aids.objectLineLengthM > 0.04 ? `${aids.objectLineLengthM.toFixed(2)} 米` : '已关闭'}</span></div>
          <input type="range" id="s-olen" min="0" max="3.2" step="0.1" value="${aids.objectBallPath ? aids.objectLineLengthM : 0}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>母球分离角 / 加塞走位线长度</span><span id="v-clen">${aids.realDeflectedPath && aids.cuePathLengthM > 0.04 ? `${aids.cuePathLengthM.toFixed(2)} 米` : '已关闭'}</span></div>
          <input type="range" id="s-clen" min="0" max="3.0" step="0.1" value="${aids.realDeflectedPath ? aids.cuePathLengthM : 0}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>解球吃库反弹延伸段数</span></div>
          <div class="swatch-row">
            ${([0, 1, 2] as Array<0 | 1 | 2>)
              .map(
                (b) =>
                  `<button class="hud-btn ${aids.cushionBounces === b ? 'active' : ''}" data-lbounce="${b}">${b === 0 ? '不显示反弹' : `${b} 库反弹折线`}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>假想球 (碰撞接触点) 样式</span></div>
          <div class="swatch-row">
            ${ghosts
              .map(
                ([id, lbl]) =>
                  `<button class="hud-btn ${(aids.ghostBall ? aids.ghostBallStyle : 'off') === id ? 'active' : ''}" data-lghost="${id}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>线条粗细与透明度</span><span id="v-lvis">${aids.lineThicknessScale.toFixed(1)}x · ${Math.round(aids.lineOpacity * 100)}%</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <input type="range" id="s-lthick" min="0.6" max="2.2" step="0.1" value="${aids.lineThicknessScale}" title="线条粗细" />
            <input type="range" id="s-lopac" min="0.2" max="1.0" step="0.05" value="${aids.lineOpacity}" title="透明度" />
          </div>
        </div>
      </div>

      <div class="sim-section-heading">3. 练球沙盒工具与慢动作回放</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <button class="hud-btn ${s.sandboxEnabled ? 'active' : ''}" id="tr-sandbox">${s.sandboxEnabled ? '✓ 已开启任意摆球沙盒 (按住 M 可移台面任意球)' : '开启任意摆球沙盒模式'}</button>
        <button class="hud-btn" id="tr-save-bm">保存当前球型快照</button>
        ${s.hasBookmark ? `<button class="hud-btn" id="tr-load-bm">恢复已存球型快照</button>` : ''}
        <button class="hud-btn primary" id="tr-open-replay">观看上一杆 120Hz 多机位回放 (P)</button>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#cbd5e1;margin-left:6px;cursor:pointer;">
          <input type="checkbox" id="a-rib" ${aids.postShotRibbon ? 'checked' : ''} />
          <span>击球后保留母球滑滚轨迹彩带</span>
        </label>
      </div>
    `;

    body.querySelectorAll('[data-apreset]').forEach((el) =>
      el.addEventListener('click', () => {
        const pid = (el as HTMLElement).dataset.apreset as AimAidPresetId;
        aids = buildAimAidPreset(pid, aids);
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lstyle]').forEach((el) =>
      el.addEventListener('click', () => {
        aids.aimLineStyle = (el as HTMLElement).dataset.lstyle as AimLineStyle;
        aids.geometricAimLine = true;
        if (aids.aimLineLengthM < 0.2) aids.aimLineLengthM = 2.2;
        if (aids.aimPreset === 'off') aids.aimPreset = 'standard_dual';
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lcol]').forEach((el) =>
      el.addEventListener('click', () => {
        aids.lineColorPreset = (el as HTMLElement).dataset.lcol as AimLineColorPreset;
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lbounce]').forEach((el) =>
      el.addEventListener('click', () => {
        aids.cushionBounces = Number((el as HTMLElement).dataset.lbounce) as 0 | 1 | 2;
        if (aids.aimPreset === 'off') aids.aimPreset = 'standard_dual';
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lghost]').forEach((el) =>
      el.addEventListener('click', () => {
        const g = (el as HTMLElement).dataset.lghost as GhostBallStyle;
        aids.ghostBallStyle = g;
        aids.ghostBall = g !== 'off';
        if (g !== 'off' && aids.aimPreset === 'off') aids.aimPreset = 'standard_dual';
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    const syncSliders = () => {
      const alen = parseFloat((body.querySelector('#s-alen') as HTMLInputElement).value);
      const olen = parseFloat((body.querySelector('#s-olen') as HTMLInputElement).value);
      const clen = parseFloat((body.querySelector('#s-clen') as HTMLInputElement).value);
      aids.aimLineLengthM = alen;
      aids.geometricAimLine = alen > 0.05;
      aids.objectLineLengthM = olen;
      aids.objectBallPath = olen > 0.05;
      aids.cuePathLengthM = clen;
      aids.realDeflectedPath = clen > 0.05;
      aids.lineThicknessScale = parseFloat((body.querySelector('#s-lthick') as HTMLInputElement).value);
      aids.lineOpacity = parseFloat((body.querySelector('#s-lopac') as HTMLInputElement).value);
      aids.postShotRibbon = (body.querySelector('#a-rib') as HTMLInputElement).checked;
      if ((aids.geometricAimLine || aids.objectBallPath || aids.realDeflectedPath) && aids.aimPreset === 'off') {
        aids.aimPreset = 'standard_dual';
      }

      (body.querySelector('#v-alen') as HTMLElement).textContent = aids.geometricAimLine ? `${alen.toFixed(2)} 米` : '已关闭';
      (body.querySelector('#v-olen') as HTMLElement).textContent = aids.objectBallPath ? `${olen.toFixed(2)} 米` : '已关闭';
      (body.querySelector('#v-clen') as HTMLElement).textContent = aids.realDeflectedPath ? `${clen.toFixed(2)} 米` : '已关闭';
      (body.querySelector('#v-lvis') as HTMLElement).textContent = `${aids.lineThicknessScale.toFixed(1)}x · ${Math.round(aids.lineOpacity * 100)}%`;

      this.actions.onUpdateTrainingAids({ ...aids });
    };

    for (const sel of ['#s-alen', '#s-olen', '#s-clen', '#s-lthick', '#s-lopac', '#a-rib']) {
      body.querySelector(sel)!.addEventListener('input', syncSliders);
    }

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
  }

  /* =========================================================================
     TAB 4: RULES & 3D VENUE (Primary Rules + Collapsible Table Physics Lab)
     ========================================================================= */
  private fillRulesVenueTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const cfg = { ...s.rules.config };
    const cond = { ...s.conditions };

    const venues: Array<{ id: HallThemeId; title: string; desc: string }> = [
      {
        id: 'classic_club',
        title: '英伦胡桃木私人会所',
        desc: '立体凹凸护墙板、藻井木梁吊顶、百叶窗、三头黄铜绿罩台球吊灯与壁挂球杆柜。',
      },
      {
        id: 'crucible_arena',
        title: '世界锦标赛中央直播赛场',
        desc: '360° 环绕软包看台座椅、铝合金舞台灯光桁架、玻璃围栏与红毯主赛台。',
      },
      {
        id: 'modern_studio',
        title: '现代极简木格栅练球工坊',
        desc: '胡桃木吸音竖格栅墙面與线性悬浮竞赛灯带，清爽专注。',
      },
    ];

    body.innerHTML = `
      <div class="sim-section-heading">1. 比赛规则设置</div>
      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>比赛局制（抢几局 / 目标分）</span><span id="rv-race">${cfg.raceTo}</span></div>
          <input type="range" id="ri-race" min="1" max="35" step="1" value="${cfg.raceTo}" />
        </div>
        <div class="control-field">
          <div class="control-field-header"><span>八球指袋规则</span></div>
          <select id="ri-call">
            <option value="none" ${cfg.callPocket === 'none' ? 'selected' : ''}>无需指袋（普进算分）</option>
            <option value="eight_only" ${cfg.callPocket === 'eight_only' ? 'selected' : ''}>仅打黑八时需指袋</option>
            <option value="all_shots" ${cfg.callPocket === 'all_shots' ? 'selected' : ''}>全程每一杆均需指袋</option>
          </select>
        </div>
        <label class="checkbox-row">
          <span>连续三次犯规直接判负</span>
          <input type="checkbox" id="ri-3f" ${cfg.threeFoulLoss ? 'checked' : ''} />
        </label>
        <label class="checkbox-row">
          <span>斯诺克开启无意识救球复位 (Miss) 与自由彩球 (Free Ball)</span>
          <input type="checkbox" id="ri-snk" ${cfg.snookerMissRule ? 'checked' : ''} />
        </label>
      </div>

      <div class="sim-section-heading">2. 三维球房场景、台布配色与影音</div>
      <div class="grid-cards">
        ${venues
          .map(
            (v) => `
          <div class="choice-card ${cond.hallTheme === v.id ? 'selected' : ''}" data-venue="${v.id}">
            <div class="choice-card-title">${v.title}</div>
            <div class="choice-card-desc">${v.desc}</div>
          </div>`
          )
          .join('')}
      </div>

      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>台布颜色</span></div>
          <div class="swatch-row">
            ${(Object.keys(CLOTH_COLORS) as ClothColorPreset[])
              .map(
                (c) =>
                  `<button class="color-swatch-btn ${cond.clothColor === c ? 'active' : ''}" data-ccol="${c}"><span class="swatch-dot" style="background:${CLOTH_COLORS[c].mainHex}"></span>${CLOTH_COLORS[c].labelZh.split(' (')[0]}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>画面品质档位与主音量</span><span id="l-vol">音量 ${Math.round(s.volume * 100)}%</span></div>
          <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:8px;align-items:center;">
            <select id="t-qual">
              <option value="competitive_160" ${s.quality === 'competitive_160' ? 'selected' : ''}>高帧流畅档 (160Hz)</option>
              <option value="balanced_high" ${s.quality === 'balanced_high' ? 'selected' : ''}>均衡高画质档 (推荐)</option>
              <option value="ultra_cinema" ${s.quality === 'ultra_cinema' ? 'selected' : ''}>电影级极致光影档</option>
            </select>
            <input type="range" id="t-vol" min="0" max="1" step="0.02" value="${s.volume}" />
          </div>
        </div>
      </div>

      <!-- Second-Level Collapsible Advanced Table Physics Lab -->
      <details class="advanced-drawer">
        <summary>
          <span>▸ 高级球台物理与开伦规则微调（袋口松紧毫米切削 / 台布快慢 / 库边弹性 / 开伦吃库数）</span>
          <span style="font-size:11px;color:#94a3b8;">点击展开</span>
        </summary>
        <div class="advanced-drawer-body">
          <div class="grid-2">
            <div class="control-field">
              <div class="control-field-header"><span>袋口松紧度调节 (-6mm 魔鬼紧口 ~ +10mm 宽松娱乐口)</span><span id="l-tight">${cond.pocketTightnessDeltaM >= 0 ? '+' : ''}${Math.round(cond.pocketTightnessDeltaM * 1000)} mm</span></div>
              <input type="range" id="t-tight" min="-0.006" max="0.010" step="0.001" value="${cond.pocketTightnessDeltaM}" />
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>台布滑滚速度档位</span></div>
              <select id="t-spd">
                ${(Object.keys(CLOTH_PHYSICS) as ClothSpeedPreset[])
                  .map(
                    (sp) =>
                      `<option value="${sp}" ${cond.clothSpeed === sp ? 'selected' : ''}>${CLOTH_PHYSICS[sp].labelZh}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>库边橡胶反弹力度</span><span id="l-cush">${Math.round(cond.cushionRestitutionScale * 100)}%</span></div>
              <input type="range" id="t-cush" min="0.85" max="1.08" step="0.01" value="${cond.cushionRestitutionScale}" />
            </div>
            <div class="control-field">
              <div class="control-field-header"><span>开伦玩法要求吃库数</span><span id="rv-cc">${cfg.caromRequiredCushions} 库</span></div>
              <input type="range" id="ri-cc" min="0" max="5" step="1" value="${cfg.caromRequiredCushions}" />
            </div>
          </div>
        </div>
      </details>
    `;

    body.querySelectorAll('[data-venue]').forEach((el) =>
      el.addEventListener('click', () => {
        cond.hallTheme = (el as HTMLElement).dataset.venue as HallThemeId;
        this.actions.onUpdateTableConditions({ ...cond });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-ccol]').forEach((el) =>
      el.addEventListener('click', () => {
        cond.clothColor = (el as HTMLElement).dataset.ccol as ClothColorPreset;
        this.actions.onUpdateTableConditions({ ...cond });
        this.renderActiveModal();
      })
    );

    const syncRules = () => {
      cfg.raceTo = parseInt((body.querySelector('#ri-race') as HTMLInputElement).value, 10);
      cfg.callPocket = (body.querySelector('#ri-call') as HTMLSelectElement).value as CustomRuleConfig['callPocket'];
      cfg.threeFoulLoss = (body.querySelector('#ri-3f') as HTMLInputElement).checked;
      cfg.snookerMissRule = (body.querySelector('#ri-snk') as HTMLInputElement).checked;
      cfg.snookerFreeBall = cfg.snookerMissRule;
      cfg.caromRequiredCushions = parseInt((body.querySelector('#ri-cc') as HTMLInputElement).value, 10);

      (body.querySelector('#rv-race') as HTMLElement).textContent = String(cfg.raceTo);
      (body.querySelector('#rv-cc') as HTMLElement).textContent = `${cfg.caromRequiredCushions} 库`;
      this.actions.onUpdateCustomRules({ ...cfg });
    };

    for (const sel of ['#ri-race', '#ri-call', '#ri-3f', '#ri-snk', '#ri-cc']) {
      body.querySelector(sel)!.addEventListener('input', syncRules);
    }

    const syncCond = () => {
      cond.pocketTightnessDeltaM = parseFloat((body.querySelector('#t-tight') as HTMLInputElement).value);
      cond.clothSpeed = (body.querySelector('#t-spd') as HTMLSelectElement).value as ClothSpeedPreset;
      cond.cushionRestitutionScale = parseFloat((body.querySelector('#t-cush') as HTMLInputElement).value);
      (body.querySelector('#l-tight') as HTMLElement).textContent = `${cond.pocketTightnessDeltaM >= 0 ? '+' : ''}${Math.round(cond.pocketTightnessDeltaM * 1000)} mm`;
      (body.querySelector('#l-cush') as HTMLElement).textContent = `${Math.round(cond.cushionRestitutionScale * 100)}%`;
      this.actions.onUpdateTableConditions({ ...cond });
    };
    for (const sel of ['#t-tight', '#t-spd', '#t-cush']) {
      body.querySelector(sel)!.addEventListener('change', syncCond);
    }

    body.querySelector('#t-qual')!.addEventListener('change', (e) =>
      this.actions.onUpdateQuality((e.target as HTMLSelectElement).value as QualityPresetId)
    );
    body.querySelector('#t-vol')!.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      (body.querySelector('#l-vol') as HTMLElement).textContent = `音量 ${Math.round(v * 100)}%`;
      this.actions.onUpdateVolume(v);
    });
  }

  /* =========================================================================
     TAB 5: CLEAN 2-TIER CONTROLS & SENSITIVITY (`操控与视角设置`)
     Primary Level: ONLY 4 intuitive sliders/toggles + Visual Control Cards!
     Secondary Level: Collapsible `<details>` hiding advanced/ergonomic knobs!
     ========================================================================= */
  private fillControlsTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const erg = { ...s.ergonomics };
    const speedLocks = [
      { cap: 0, label: '自由真实运杆 (鼠标推杆快慢决定力度)' },
      { cap: 0.8, label: '定速练习：轻推防守 (0.8 m/s)' },
      { cap: 1.6, label: '定速练习：慢滚进袋 (1.6 m/s)' },
      { cap: 2.7, label: '定速练习：中力定杆 (2.7 m/s)' },
      { cap: 4.2, label: '定速练习：强力低杆 (4.2 m/s)' },
      { cap: 9.6, label: '定速练习：全力冲球 (9.6 m/s)' },
    ];

    body.innerHTML = `
      <div class="sim-section-heading">常用操控灵敏度（简洁一级设置）</div>
      <div class="grid-2">
        <div class="control-field">
          <div class="control-field-header"><span>视角转动与瞄准灵敏度</span><span id="v-yaw">${erg.aimYawSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-yaw" min="0.15" max="2.60" step="0.05" value="${erg.aimYawSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>出杆击球速度灵敏度 (按住 S 推杆)</span><span id="v-strk">${erg.strokeSpeedSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-strk" min="0.30" max="2.40" step="0.05" value="${erg.strokeSpeedSensitivity}" />
        </div>

        <div class="control-field">
          <div class="control-field-header"><span>自由走动移动速度 (按住 V / WASD)</span><span id="v-look">${erg.freeLookSensitivity.toFixed(2)}x</span></div>
          <input type="range" id="s-look" min="0.30" max="2.40" step="0.05" value="${erg.freeLookSensitivity}" />
        </div>

        <label class="checkbox-row">
          <span>反转鼠标上下抬头方向</span>
          <input type="checkbox" id="s-invy" ${erg.invertAimY ? 'checked' : ''} />
        </label>
      </div>

      <div class="sim-section-heading">核心操作一览</div>
      <div class="key-guide-grid">
        <div class="key-guide-card">
          <div><span class="kbd-tag">直接移动鼠标</span> <span class="kbd-tag">+ Shift 精瞄</span></div>
          <div style="font-size:11.5px;color:#cbd5e1;">无需按鼠标键即可左右旋转瞄准；按住左键前后移鼠标或滚轮可拉近变焦。</div>
        </div>
        <div class="key-guide-card">
          <div><span class="kbd-tag">按住 S</span> + <span class="kbd-tag">前后推拉鼠标</span></div>
          <div style="font-size:11.5px;color:#cbd5e1;">向后拉杆蓄力，向前推过母球即击球出杆（自由视角下按 S 自动回趴杆位）。</div>
        </div>
        <div class="key-guide-card">
          <div><span class="kbd-tag">按住 V</span> + <span class="kbd-tag">移动鼠标</span> (或 <span class="kbd-tag">WASD</span>)</div>
          <div style="font-size:11.5px;color:#cbd5e1;">严格沿当前视角朝向前后左右平移走动；松开 V 晃动鼠标即可自由转头看全场。</div>
        </div>
        <div class="key-guide-card">
          <div><span class="kbd-tag">按住 M</span> + <span class="kbd-tag">移动鼠标</span></div>
          <div style="font-size:11.5px;color:#cbd5e1;">自由球摆球：严格对应你当前屏幕的上下左右平滑移球，松手即停。</div>
        </div>
        <div class="key-guide-card">
          <div><span class="kbd-tag">按住 E</span> 打点加塞 · <span class="kbd-tag">按住 B</span> 抬杆跳球</div>
          <div style="font-size:11.5px;color:#cbd5e1;">按住 E 移鼠标调高低左右杆（双击归中）；按住 B 上下移鼠标抬高球杆。</div>
        </div>
        <div class="key-guide-card">
          <div><span class="kbd-tag">K</span> 3D球杆库 · <span class="kbd-tag">G</span> 辅助线 · <span class="kbd-tag">1-4</span> 切杆</div>
          <div style="font-size:11.5px;color:#cbd5e1;">随时按 G 切换辅助线模式，按 K 欣赏与更换 3D 球杆，按 R 重打上一杆。</div>
        </div>
      </div>

      <!-- Second-Level Collapsible Advanced & Biomechanical Settings -->
      <details class="advanced-drawer">
        <summary>
          <span>▸ 高级设置（Shift 微调倍率 / E·B 键独立灵敏度 / 发力曲线 / 定速锁 / 下巴高度与主视眼）</span>
          <span style="font-size:11px;color:#94a3b8;">点击展开二级目录</span>
        </summary>
        <div class="advanced-drawer-body">
          <div class="grid-2">
            <div class="control-field">
              <div class="control-field-header"><span>按住 Shift 精密微调减速倍率</span><span id="v-fine">${erg.fineAimMultiplier.toFixed(2)}x</span></div>
              <input type="range" id="s-fine" min="0.05" max="0.50" step="0.01" value="${erg.fineAimMultiplier}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>趴杆上下俯仰独立灵敏度</span><span id="v-pitch">${erg.aimPitchSensitivity.toFixed(2)}x</span></div>
              <input type="range" id="s-pitch" min="0.00" max="1.80" step="0.05" value="${erg.aimPitchSensitivity}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>按住 E 键母球打点灵敏度</span><span id="v-spin">${erg.spinAdjustSensitivity.toFixed(2)}x</span></div>
              <input type="range" id="s-spin" min="0.25" max="2.40" step="0.05" value="${erg.spinAdjustSensitivity}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>按住 B 键抬杆角度灵敏度</span><span id="v-elev">${erg.elevationAdjustSensitivity.toFixed(2)}x</span></div>
              <input type="range" id="s-elev" min="0.25" max="2.40" step="0.05" value="${erg.elevationAdjustSensitivity}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>出杆发力非线性曲线指数 (Gamma)</span><span id="v-gam">${erg.strokePowerCurveGamma.toFixed(2)}</span></div>
              <input type="range" id="s-gam" min="0.75" max="1.75" step="0.02" value="${erg.strokePowerCurveGamma}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>出杆定速训练锁</span></div>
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
              <div class="control-field-header"><span>趴杆视线距杆高度</span><span id="rv-chin">${erg.chinHeightCm.toFixed(1)} cm</span></div>
              <input type="range" id="ri-chin" min="3.5" max="20.0" step="0.5" value="${erg.chinHeightCm}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>主视眼左右偏置 (-左眼 / +右眼)</span><span id="rv-eye">${erg.dominantEyeOffsetMm} mm</span></div>
              <input type="range" id="ri-eye" min="-25" max="25" step="1" value="${erg.dominantEyeOffsetMm}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>默认趴杆视野角度 (FOV)</span><span id="rv-fov">${erg.stanceFovDeg}°</span></div>
              <input type="range" id="ri-fov" min="36" max="55" step="1" value="${erg.stanceFovDeg}" />
            </div>

            <div class="control-field">
              <div class="control-field-header"><span>左上角比分水印不透明度</span><span id="v-opac">${Math.round(erg.hudMinimalOpacity * 100)}%</span></div>
              <input type="range" id="s-opac" min="0.0" max="1.0" step="0.05" value="${erg.hudMinimalOpacity}" />
            </div>

            <label class="checkbox-row">
              <span>趴杆瞄准时锁定上下视角高度</span>
              <input type="checkbox" id="s-lockp" ${erg.lockPitchInStance ? 'checked' : ''} />
            </label>

            <label class="checkbox-row">
              <span>反转按住 S 键前后拉杆方向</span>
              <input type="checkbox" id="s-invs" ${erg.invertPullDirection ? 'checked' : ''} />
            </label>

            <label class="checkbox-row">
              <span>开启严苛出杆直度检定（推杆歪斜会产生角度偏差）</span>
              <input type="checkbox" id="s-strict" ${erg.strictStrokeDeviation ? 'checked' : ''} />
            </label>
          </div>
        </div>
      </details>
    `;

    const sync = () => {
      erg.aimYawSensitivity = parseFloat((body.querySelector('#s-yaw') as HTMLInputElement).value);
      erg.strokeSpeedSensitivity = parseFloat((body.querySelector('#s-strk') as HTMLInputElement).value);
      erg.freeLookSensitivity = parseFloat((body.querySelector('#s-look') as HTMLInputElement).value);
      erg.zoomSensitivity = erg.freeLookSensitivity;
      erg.invertAimY = (body.querySelector('#s-invy') as HTMLInputElement).checked;

      erg.fineAimMultiplier = parseFloat((body.querySelector('#s-fine') as HTMLInputElement).value);
      erg.aimPitchSensitivity = parseFloat((body.querySelector('#s-pitch') as HTMLInputElement).value);
      erg.spinAdjustSensitivity = parseFloat((body.querySelector('#s-spin') as HTMLInputElement).value);
      erg.elevationAdjustSensitivity = parseFloat((body.querySelector('#s-elev') as HTMLInputElement).value);
      erg.strokePowerCurveGamma = parseFloat((body.querySelector('#s-gam') as HTMLInputElement).value);
      erg.chinHeightCm = parseFloat((body.querySelector('#ri-chin') as HTMLInputElement).value);
      erg.dominantEyeOffsetMm = parseInt((body.querySelector('#ri-eye') as HTMLInputElement).value, 10);
      erg.stanceFovDeg = parseInt((body.querySelector('#ri-fov') as HTMLInputElement).value, 10);
      erg.hudMinimalOpacity = parseFloat((body.querySelector('#s-opac') as HTMLInputElement).value);
      erg.lockPitchInStance = (body.querySelector('#s-lockp') as HTMLInputElement).checked;
      erg.invertPullDirection = (body.querySelector('#s-invs') as HTMLInputElement).checked;
      erg.strictStrokeDeviation = (body.querySelector('#s-strict') as HTMLInputElement).checked;

      (body.querySelector('#v-yaw') as HTMLElement).textContent = `${erg.aimYawSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-strk') as HTMLElement).textContent = `${erg.strokeSpeedSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-look') as HTMLElement).textContent = `${erg.freeLookSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-fine') as HTMLElement).textContent = `${erg.fineAimMultiplier.toFixed(2)}x`;
      (body.querySelector('#v-pitch') as HTMLElement).textContent = `${erg.aimPitchSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-spin') as HTMLElement).textContent = `${erg.spinAdjustSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-elev') as HTMLElement).textContent = `${erg.elevationAdjustSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-gam') as HTMLElement).textContent = erg.strokePowerCurveGamma.toFixed(2);
      (body.querySelector('#rv-chin') as HTMLElement).textContent = `${erg.chinHeightCm.toFixed(1)} cm`;
      (body.querySelector('#rv-eye') as HTMLElement).textContent = `${erg.dominantEyeOffsetMm} mm`;
      (body.querySelector('#rv-fov') as HTMLElement).textContent = `${erg.stanceFovDeg}°`;
      (body.querySelector('#v-opac') as HTMLElement).textContent = `${Math.round(erg.hudMinimalOpacity * 100)}%`;

      this.actions.onUpdateErgonomics({ ...erg });
    };

    for (const sel of [
      '#s-yaw',
      '#s-strk',
      '#s-look',
      '#s-invy',
      '#s-fine',
      '#s-pitch',
      '#s-spin',
      '#s-elev',
      '#s-gam',
      '#ri-chin',
      '#ri-eye',
      '#ri-fov',
      '#s-opac',
      '#s-lockp',
      '#s-invs',
      '#s-strict',
    ]) {
      body.querySelector(sel)!.addEventListener('input', sync);
    }

    body.querySelector('#s-lockcap')!.addEventListener('change', (e) => {
      this.actions.onSetSpeedLockCap(parseFloat((e.target as HTMLSelectElement).value));
    });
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
