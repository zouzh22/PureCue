import './ui/styles.css';
import { TacticalBilliardAI } from './ai/tacticalAI';
import { BilliardAcousticSynth } from './audio/acousticSynth';
import {
  ErgonomicCameraController,
  PlayerPosture,
  StrokeTelemetry,
} from './camera/ergonomicCamera';
import {
  buildAimAidPreset,
  CUE_PRESETS,
  DEFAULT_CAMERA_ERGONOMICS,
  DEFAULT_TRAINING_AIDS,
  getDefaultCueForDiscipline,
  getDefaultRulesForDiscipline,
  getDefaultTableConditions,
} from './core/equipment';
import { buildTableBlueprint } from './core/tables';
import {
  AIDifficulty,
  AimAidPresetId,
  BallState,
  CameraErgonomicsConfig,
  CueSpec,
  DisciplineId,
  GameMode,
  QualityPresetId,
  ShotRecord,
  StrikeInput,
  TableBlueprint,
  TableConditionSpec,
  TrainingAidsConfig,
} from './core/types';
import { BilliardPhysicsEngine, cloneBalls } from './physics/engine';
import { PbrAssetLoader } from './render/pbrAssetLoader';
import { SceneManager } from './render/sceneManager';
import { ReplayCameraMode, ShotReplaySystem } from './replay/replaySystem';
import { PRO_DRILLS, TrainingDrill } from './rules/drills';
import { CueSportRuleEngine, RuleEngineStateSnapshot } from './rules/ruleEngine';
import { StudioHUDController } from './ui/hudController';

const STORAGE_KEY = 'purecue_sim_prefs_v5';

export class PureCueApplication {
  public discipline: DisciplineId = 'heyball';
  public mode: GameMode = 'solo_match';
  public aiDifficulty: AIDifficulty = 'semipro';

  public table: TableBlueprint;
  public conditions: TableConditionSpec;
  public cueCase: [CueSpec, CueSpec, CueSpec, CueSpec];
  public activeCueSlot = 0; // [0]=Playing, [1]=Break, [2]=Jump, [3]=Extension
  public ergonomics: CameraErgonomicsConfig;
  public trainingAids: TrainingAidsConfig;

  public physics: BilliardPhysicsEngine;
  public rules: CueSportRuleEngine;
  public sceneMgr: SceneManager;
  public audio: BilliardAcousticSynth;
  public camCtrl: ErgonomicCameraController;
  public replay: ShotReplaySystem;
  public hud: StudioHUDController;

  public shotHistory: ShotRecord[] = [];
  private preShotBallsBackup: BallState[] = [];
  private preShotRulesBackup: RuleEngineStateSnapshot | null = null;
  private preShotAimAzimuthBackup = 0;
  private bookmarkedBalls: BallState[] | null = null;
  private activeStrikeRecordMeta: {
    strike: StrikeInput;
    squirtDeg: number;
    initSpeed: number;
    initRpm: number;
    isMiscue: boolean;
  } | null = null;
  private lastStrokeTelemetry: StrokeTelemetry | null = null;

  private aiTurnTimer: number | null = null;
  private isAiThinkingOrAnimating = false;
  private aimPredictionDirty = true;

  private lastFrameTime = performance.now();
  private smoothedFps = 120;
  private isQaMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('qa');
  private lastQaRenderTime = 0;

  constructor() {
    if (this.isQaMode) {
      document.body.classList.add('qa-mode');
    }
    this.ergonomics = { ...DEFAULT_CAMERA_ERGONOMICS };
    this.trainingAids = { ...DEFAULT_TRAINING_AIDS };
    this.cueCase = this.buildDefaultCueCase('heyball');
    this.loadPersistedPrefs();

    this.conditions = getDefaultTableConditions(this.discipline);
    this.table = buildTableBlueprint(this.discipline, this.conditions.pocketTightnessDeltaM);

    const canvasContainer = document.getElementById('canvas-container')!;
    const hudRoot = document.getElementById('hud-root')!;

    this.sceneMgr = new SceneManager(canvasContainer);
    this.audio = new BilliardAcousticSynth();
    this.physics = new BilliardPhysicsEngine(this.table, this.conditions);
    this.rules = new CueSportRuleEngine(
      this.discipline,
      this.mode,
      getDefaultRulesForDiscipline(this.discipline),
      this.table
    );
    this.replay = new ShotReplaySystem();

    this.hud = new StudioHUDController(hudRoot, {
      onOpenMainMenuCinema: () => {
        if (this.camCtrl) {
          this.camCtrl.menuCinemaActive = true;
          this.camCtrl.releasePointerLock();
        }
      },
      onResumePlay: () => {
        this.camCtrl.menuCinemaActive = false;
        this.camCtrl.snapOrbitNow();
        this.camCtrl.requestTablePointerLock();
      },
      onStartNewMatch: (d, m, ai) => this.startNewMatch(d, m, ai),
      onStartDrill: (dr) => this.startTrainingDrill(dr),
      onSelectCueSlot: (slot) => this.switchCueSlot(slot),
      onUpdateCueInSlot: (slot, newCue) => {
        this.cueCase[slot] = newCue;
        if (slot === this.activeCueSlot) {
          this.sceneMgr.cueRenderer.rebuildCueMesh(this.activeCue);
        }
        this.aimPredictionDirty = true;
        this.persistPrefs();
        this.syncHudSnapshot();
      },
      onUpdateTableConditions: (newCond) => {
        this.conditions = newCond;
        this.table = buildTableBlueprint(this.discipline, this.conditions.pocketTightnessDeltaM);
        this.rules.table = this.table;
        this.physics.setTableAndConditions(this.table, this.conditions);
        this.sceneMgr.rebuildTableAndHall(
          this.table,
          this.conditions.clothColor,
          this.discipline,
          this.conditions.hallTheme
        );
        this.audio.setHallAcoustics(this.conditions.hallTheme);
        this.aimPredictionDirty = true;
        this.syncHudSnapshot();
      },
      onUpdateCustomRules: (cfg) => {
        this.rules.config = cfg;
        this.syncHudSnapshot();
      },
      onUpdateErgonomics: (erg) => {
        this.ergonomics = erg;
        this.camCtrl.ergonomics = erg;
        this.persistPrefs();
        this.syncHudSnapshot();
      },
      onUpdateTrainingAids: (aids) => {
        this.trainingAids = aids;
        this.aimPredictionDirty = true;
        this.persistPrefs();
        this.syncHudSnapshot();
      },
      onUpdateQuality: (q: QualityPresetId) => {
        this.sceneMgr.applyQualityPreset(q);
        this.syncHudSnapshot();
      },
      onUpdateVolume: (v) => {
        this.audio.setVolume(v);
        this.syncHudSnapshot();
      },
      onSetSpeedLockCap: (capMs) => {
        this.camCtrl.lockedSpeedCapMs = capMs;
        this.syncHudSnapshot();
      },
      onSavePositionBookmark: () => {
        this.bookmarkedBalls = cloneBalls(this.physics.balls);
        this.syncHudSnapshot();
        this.hud.showBanner('已保存球型', '', 1200);
      },
      onLoadPositionBookmark: () => {
        if (!this.bookmarkedBalls || this.physics.isRunning()) return;
        this.physics.setBalls(this.bookmarkedBalls);
        this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);
        this.aimPredictionDirty = true;
      },
      onToggleSandboxMode: () => {
        this.camCtrl.sandboxDragEnabled = !this.camCtrl.sandboxDragEnabled;
        this.syncHudSnapshot();
      },
      onNominateSnookerColor: (cid) => {
        this.rules.nominatedColorId = cid;
      },
      onCallPoolPocket: (pidx) => {
        this.rules.calledPocketIndex = pidx;
      },
      onSnookerFoulDecision: (dec) => {
        const updated = this.rules.applySnookerFoulDecision(dec, this.physics.balls);
        this.physics.setBalls(updated);
        this.sceneMgr.ballRenderer.syncFromPhysics(
          this.physics.balls,
          this.table,
          this.rules.ballInHand ? this.rules.activeCueBallId : false
        );
        this.autoAimAtNearestLegalTarget();
        this.maybeScheduleAITurn();
      },
      onNextFrameOrRematch: () => {
        if (this.rules.matchOver) {
          this.startNewMatch(this.discipline, this.mode, this.aiDifficulty);
        } else {
          const nextBreaker = ((this.rules.framesWon[0] + this.rules.framesWon[1]) % 2) as 0 | 1;
          const rack = this.rules.startNewFrame(nextBreaker);
          this.physics.setBalls(rack);
          this.preShotBallsBackup = cloneBalls(rack);
          this.preShotRulesBackup = this.rules.captureSnapshot();
          this.sceneMgr.ballRenderer.rebuildForBalls(this.physics.balls, this.discipline);
          this.sceneMgr.ballRenderer.setPostShotRibbon([], false);
          this.camCtrl.resetSpinAndElevation();
          this.autoAimAtNearestLegalTarget();
          this.maybeScheduleAITurn();
        }
      },
      onUndoLastShotFromModal: () => {
        this.retryLastShot();
      },
      onOpenReplay: (shotIdx) => {
        if (this.shotHistory.length === 0) {
          this.hud.showBanner('暂无回放', '', 1200);
          return;
        }
        this.camCtrl.releasePointerLock();
        const rec =
          shotIdx !== undefined && this.shotHistory[shotIdx]
            ? this.shotHistory[shotIdx]
            : this.shotHistory[this.shotHistory.length - 1];
        this.replay.startReplay(rec, this.replay.cameraMode);
      },
      onCloseReplay: () => {
        this.replay.stopReplay();
        this.sceneMgr.ballRenderer.syncFromPhysics(
          this.physics.balls,
          this.table,
          this.rules.ballInHand ? this.rules.activeCueBallId : false
        );
      },
      onReplayTogglePause: () => {
        this.replay.isPaused = !this.replay.isPaused;
      },
      onReplaySeek: (t) => {
        this.replay.isPaused = true;
        this.replay.seekTo(t);
      },
      onReplaySetSpeed: (s) => {
        this.replay.playbackSpeed = s;
      },
      onReplaySetCamera: (m: ReplayCameraMode) => {
        this.replay.cameraMode = m;
      },
      onExportReplayJson: () => this.exportActiveReplayJson(),
    });

    this.camCtrl = new ErgonomicCameraController(
      this.sceneMgr.camera,
      this.sceneMgr.renderer.domElement,
      this.ergonomics,
      {
        onExecuteShot: (speedMs, latErrRad, telemetry) => {
          if (this.canHumanShootNow()) {
            this.lastStrokeTelemetry = telemetry;
            this.fireLiveShot(speedMs, latErrRad);
          }
        },
        onChalkCue: () => this.chalkActiveCue(),
        onResetViewBanner: () => this.hud.showBanner('已复位标准瞄准视角', '', 950),
        onBlockedBallMoveHint: () =>
          this.hud.showBanner('当前非自由球', '犯规获自由球后可按 M 摆球，或在主菜单选自由无规则', 1350),
        onRetryLastShot: () => this.retryLastShot(),
        onCycleCueBall: () => this.cycleSelectableCueBall(),
        onToggleReplay: () => {
          if (this.replay.isReplaying) {
            this.replay.stopReplay();
          } else if (this.shotHistory.length > 0) {
            this.camCtrl.releasePointerLock();
            this.replay.startReplay(this.shotHistory[this.shotHistory.length - 1]);
          }
        },
        onSwitchCueSlot: (slotIdx) => this.switchCueSlot(slotIdx),
        onTogglePauseMenu: () => {
          if (this.replay.isReplaying) {
            this.replay.stopReplay();
            return;
          }
          if (!this.hud.isMenuOpen()) {
            this.camCtrl.releasePointerLock();
            this.syncHudSnapshot();
          }
          this.hud.togglePauseMenu();
        },
        onToggleCueArmory: () => {
          if (this.replay.isReplaying) {
            this.replay.stopReplay();
          }
          if (!this.hud.isMenuOpen()) {
            this.camCtrl.releasePointerLock();
            this.syncHudSnapshot();
          }
          this.hud.togglePauseMenu('cue_armory');
        },
        onCycleAimAidPreset: () => {
          const order: AimAidPresetId[] = [
            'shooters_pro',
            'standard_dual',
            'short_club',
            'corridor_drill',
            'pro_master',
            'off',
          ];
          const names: Record<AimAidPresetId, string> = {
            shooters_pro: '光学精瞄',
            standard_dual: '标准双线',
            short_club: '短虚线',
            corridor_drill: '球宽走廊',
            pro_master: '双库全线',
            off: '关闭辅助线',
          };
          const idx = order.indexOf(this.trainingAids.aimPreset);
          const next = order[(idx + 1) % order.length];
          this.trainingAids = buildAimAidPreset(next, this.trainingAids);
          this.aimPredictionDirty = true;
          this.persistPrefs();
          this.syncHudSnapshot();
          this.hud.showBanner(names[next], '', 1100);
        },
        onAimOrSpinChanged: () => {
          this.aimPredictionDirty = true;
          this.rules.autoDetectSnookerNomination(this.physics.balls, this.camCtrl.aimAzimuthRad);
          this.sceneMgr.ballRenderer.syncFromPhysics(
            this.physics.balls,
            this.table,
            this.camCtrl.isMovingBallKey ? this.rules.activeCueBallId : false
          );
        },
        isMenuOpen: () => this.hud.isMenuOpen() || this.replay.isReplaying,
      }
    );

    const canvasEl = this.sceneMgr.renderer.domElement;
    canvasEl.addEventListener('mousedown', () => this.audio.unlock());

    this.startNewMatch('heyball', 'solo_match', 'semipro');
    const autoStart =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('autostart');
    if (!autoStart) {
      this.hud.openMainMenu();
    }
    this.exposeAutomationAPI();
    this.animate();
  }

  public get activeCue(): CueSpec {
    return this.cueCase[this.activeCueSlot];
  }

  private buildDefaultCueCase(
    discipline: DisciplineId
  ): [CueSpec, CueSpec, CueSpec, CueSpec] {
    const main = getDefaultCueForDiscipline(discipline);
    const brk = { ...(CUE_PRESETS.find((c) => c.id === 'heavy_break_cue') ?? main) };
    const jmp = { ...(CUE_PRESETS.find((c) => c.id === 'pro_jump_cue') ?? main) };
    const ext = { ...main, name: `${main.name.split(' ')[0]} (加长把)`, hasExtension: true };
    return [main, brk, jmp, ext];
  }

  public switchCueSlot(slotIdx: number): void {
    if (slotIdx < 0 || slotIdx > 3) return;
    this.activeCueSlot = slotIdx;
    this.sceneMgr.cueRenderer.rebuildCueMesh(this.activeCue);
    this.aimPredictionDirty = true;
    this.syncHudSnapshot();
    this.hud.showBanner(
      `已切换球杆 [${slotIdx + 1}] · ${this.activeCue.name}`,
      `皮头 ${this.activeCue.tipDiameterMm.toFixed(1)}mm · 配重 ${this.activeCue.massOz.toFixed(1)}oz`,
      1600
    );
  }

  public startNewMatch(
    discipline: DisciplineId,
    mode: GameMode,
    aiDifficulty: AIDifficulty
  ): void {
    if (this.aiTurnTimer !== null) {
      window.clearTimeout(this.aiTurnTimer);
      this.aiTurnTimer = null;
    }
    this.isAiThinkingOrAnimating = false;
    this.replay.stopReplay();
    const isFreeSandbox = mode === 'free_sandbox' || mode === 'practice';
    this.camCtrl.sandboxDragEnabled = isFreeSandbox;

    this.discipline = discipline;
    this.mode = mode;
    this.aiDifficulty = aiDifficulty;

    this.conditions = getDefaultTableConditions(discipline);
    this.table = buildTableBlueprint(discipline, this.conditions.pocketTightnessDeltaM);
    this.cueCase[0] = getDefaultCueForDiscipline(discipline);
    this.cueCase[3] = { ...this.cueCase[0], name: `${this.cueCase[0].name.split(' · ')[0]} · 加长把`, hasExtension: true };
    this.activeCueSlot = 0;

    this.rules = new CueSportRuleEngine(
      discipline,
      mode,
      getDefaultRulesForDiscipline(discipline),
      this.table
    );
    const aiZhMap: Record<AIDifficulty, string> = {
      novice: '新手',
      amateur: '进阶',
      semipro: '高手',
      master: '宗师',
    };
    this.rules.playerNames =
      mode === 'vs_ai'
        ? ['邹卓恒', `AI (${aiZhMap[aiDifficulty]})`]
        : isFreeSandbox
          ? ['自由练球', '自由台']
          : mode === 'drill'
            ? ['残局训练', '训练台']
            : ['选手 1', '选手 2'];

    const openingBalls = this.rules.startNewFrame(0);
    this.physics.setTableAndConditions(this.table, this.conditions);
    this.physics.setBalls(openingBalls);
    this.preShotBallsBackup = cloneBalls(openingBalls);
    this.preShotRulesBackup = this.rules.captureSnapshot();
    this.shotHistory = [];

    this.sceneMgr.rebuildTableAndHall(
      this.table,
      this.conditions.clothColor,
      discipline,
      this.conditions.hallTheme
    );
    this.sceneMgr.ballRenderer.rebuildForBalls(this.physics.balls, discipline);
    this.sceneMgr.ballRenderer.setPostShotRibbon([], false);
    this.sceneMgr.cueRenderer.rebuildCueMesh(this.activeCue);
    this.audio.setHallAcoustics(this.conditions.hallTheme);

    this.camCtrl.setPosture('stance');
    this.camCtrl.resetSpinAndElevation();
    this.autoAimAtNearestLegalTarget();
    this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;

    this.syncHudSnapshot();
  }

  public startTrainingDrill(drill: TrainingDrill): void {
    const savedTheme = this.conditions.hallTheme;
    this.startNewMatch(drill.discipline, 'drill', this.aiDifficulty);
    this.activeCueSlot = 0;
    this.sceneMgr.cueRenderer.rebuildCueMesh(this.activeCue);
    if (savedTheme !== this.conditions.hallTheme) {
      this.conditions.hallTheme = savedTheme;
      this.sceneMgr.rebuildTableAndHall(
        this.table,
        this.conditions.clothColor,
        this.discipline,
        this.conditions.hallTheme
      );
      this.audio.setHallAcoustics(this.conditions.hallTheme);
    }
    const balls = drill.buildBalls();
    this.rules.isBreakShot = false;
    this.rules.ballInHand = false;
    this.physics.setBalls(balls);
    this.preShotBallsBackup = cloneBalls(balls);
    this.preShotRulesBackup = this.rules.captureSnapshot();
    this.sceneMgr.ballRenderer.rebuildForBalls(this.physics.balls, this.discipline);
    this.autoAimAtNearestLegalTarget();
    this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    this.syncHudSnapshot();
    this.hud.showBanner(drill.titleZh, '', 1600);
  }

  private chalkActiveCue(): void {
    this.activeCue.chalkLevel = 1.0;
    this.sceneMgr.cueRenderer.rebuildCueMesh(this.activeCue);
    this.audio.playChalkBrush();
    this.hud.showBanner('已擦拭巧克粉 (100%)', '', 1200);
  }

  private retryLastShot(): void {
    if (
      this.mode === 'vs_ai' ||
      this.physics.isRunning() ||
      this.preShotBallsBackup.length === 0 ||
      this.shotHistory.length === 0
    ) {
      return;
    }
    this.replay.stopReplay();
    if (this.hud.activeModal === 'frame_over' || this.hud.activeModal === 'foul_decision') {
      this.hud.closeModal();
    }
    if (this.preShotRulesBackup) {
      this.rules.restoreSnapshot(this.preShotRulesBackup);
    }
    this.physics.setBalls(this.preShotBallsBackup);
    this.camCtrl.resetSpinAndElevation();
    this.camCtrl.aimAzimuthRad = this.preShotAimAzimuthBackup;
    this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);
    this.aimPredictionDirty = true;
    this.syncHudSnapshot();
    this.hud.showBanner('已撤回并复位至上一杆', '', 1200);
  }

  private cycleSelectableCueBall(): void {
    if (!this.canHumanShootNow()) return;
    const selectable = this.rules.getSelectableCueBallIds(this.physics.balls);
    if (selectable.length <= 1) return;
    const idx = selectable.indexOf(this.rules.activeCueBallId);
    this.rules.activeCueBallId = selectable[(idx + 1) % selectable.length];
    this.autoAimAtNearestLegalTarget();
    this.hud.showBanner(`当前击打母球 → #${this.rules.activeCueBallId}`, '', 1400);
  }

  private canHumanShootNow(): boolean {
    if (this.physics.isRunning() || this.replay.isReplaying || this.rules.frameOver) return false;
    if (this.hud.isMenuOpen()) return false;
    if (this.isAiThinkingOrAnimating) return false;
    if (this.mode === 'vs_ai' && this.rules.currentPlayer === 1) return false;
    return true;
  }

  private fireLiveShot(cueSpeedMs: number, strokeAngleErrorRad = 0): void {
    this.audio.unlock();
    const wasBreak = this.rules.isBreakShot;
    this.preShotBallsBackup = cloneBalls(this.physics.balls);
    this.preShotRulesBackup = this.rules.captureSnapshot();
    this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    this.rules.ballInHand = false;
    if (!this.rules.isRulelessMode()) {
      this.camCtrl.sandboxDragEnabled = false;
    }
    this.sceneMgr.ballRenderer.updateTrainingGuides(null, 0, null, this.trainingAids);

    this.rules.autoDetectSnookerNomination(this.physics.balls, this.camCtrl.aimAzimuthRad);

    const strike: StrikeInput = {
      cueBallId: this.rules.activeCueBallId,
      aimAzimuthRad: this.camCtrl.aimAzimuthRad,
      elevationDeg: this.camCtrl.effectiveElevationDeg,
      tipOffsetX: this.camCtrl.tipOffsetX,
      tipOffsetY: this.camCtrl.tipOffsetY,
      cueSpeedMs,
      strokeAngleErrorRad,
    };

    const res = this.physics.executeStrike(strike, this.activeCue);
    this.activeStrikeRecordMeta = {
      strike,
      squirtDeg: (res.squirtAngleRad * 180) / Math.PI,
      initSpeed: res.initialSpeedMs,
      initRpm: res.initialSpinRpm,
      isMiscue: res.isMiscue,
    };

    this.playAudioForEvents(this.physics.currentShotEvents);

    if (this.activeCue.autoChalk) {
      this.activeCue.chalkLevel = 1.0;
    } else {
      this.activeCue.chalkLevel = Math.max(0.08, this.activeCue.chalkLevel - 0.14);
      this.sceneMgr.cueRenderer.rebuildCueMesh(this.activeCue);
    }

    // Auto-switch from Break Cue [2] back to Playing Cue [1] after break shot!
    if (wasBreak && this.activeCueSlot === 1) {
      this.activeCueSlot = 0;
      this.sceneMgr.cueRenderer.rebuildCueMesh(this.activeCue);
    }
  }

  private handleShotSettled(): void {
    const postBalls = cloneBalls(this.physics.balls);
    const events = [...this.physics.currentShotEvents];
    const outcome = this.rules.evaluateCompletedShot(this.preShotBallsBackup, postBalls, events);

    this.physics.setBalls(postBalls);

    if (this.activeStrikeRecordMeta) {
      const rec: ShotRecord = {
        shotNumber: this.shotHistory.length + 1,
        playerName: this.rules.playerNames[this.rules.currentPlayer],
        discipline: this.discipline,
        strike: this.activeStrikeRecordMeta.strike,
        cueSpec: { ...this.activeCue },
        preShotBalls: cloneBalls(this.preShotBallsBackup),
        postShotBalls: cloneBalls(postBalls),
        events,
        cueBallRibbon: [...this.physics.currentCueBallRibbon],
        replayFrames: [...this.physics.currentReplayFrames],
        duration: Math.max(0.1, this.physics.simTime),
        squirtAngleDeg: this.activeStrikeRecordMeta.squirtDeg,
        initialBallSpeedMs: this.activeStrikeRecordMeta.initSpeed,
        initialSpinRpm: this.activeStrikeRecordMeta.initRpm,
        isMiscue: this.activeStrikeRecordMeta.isMiscue,
        summaryText: outcome.bannerTitleZh,
      };
      this.shotHistory.push(rec);
      if (this.shotHistory.length > 30) this.shotHistory.shift();
    }

    this.sceneMgr.ballRenderer.setPostShotRibbon(
      this.physics.currentCueBallRibbon,
      this.trainingAids.postShotRibbon
    );
    this.sceneMgr.ballRenderer.syncFromPhysics(
      this.physics.balls,
      this.table,
      false
    );

    this.isAiThinkingOrAnimating = false;
    this.aimPredictionDirty = true;

    if (outcome.frameOver) {
      this.camCtrl.releasePointerLock();
      this.hud.showFrameOverModal(outcome.bannerTitleZh, outcome.bannerDetailZh);
      return;
    }

    if (outcome.bannerTitleZh) {
      this.hud.showBanner(
        outcome.bannerTitleZh,
        outcome.isFoul ? outcome.bannerDetailZh : '',
        1600
      );
    }

    if (outcome.foulDecisions && outcome.foulDecisions.length > 1) {
      this.camCtrl.releasePointerLock();
      this.hud.showSnookerFoulDecisionModal(outcome.foulDecisions);
      return;
    }

    // Always reset tip spin & manual cue elevation to clean center-ball standard stance after EVERY shot!
    this.camCtrl.resetSpinAndElevation();

    this.autoAimAtNearestLegalTarget();
    this.maybeScheduleAITurn();
    void this.lastStrokeTelemetry;
  }

  private maybeScheduleAITurn(): void {
    if (this.mode !== 'vs_ai' || this.rules.currentPlayer !== 1 || this.rules.frameOver) {
      return;
    }
    this.isAiThinkingOrAnimating = true;
    this.aiTurnTimer = window.setTimeout(() => {
      const plan = TacticalBilliardAI.planShot(
        this.physics.balls,
        this.rules,
        this.table,
        this.conditions,
        this.activeCue,
        this.aiDifficulty
      );

      if (plan.placedCueBallPos && this.rules.ballInHand) {
        const cb = this.physics.balls.find((b) => b.id === this.rules.activeCueBallId);
        if (cb) {
          cb.pos.x = plan.placedCueBallPos.x;
          cb.pos.z = plan.placedCueBallPos.z;
          cb.pos.y = cb.radius;
        }
        this.rules.ballInHand = false;
      }
      if (plan.nominatedColorId !== undefined) {
        this.rules.nominatedColorId = plan.nominatedColorId;
      }

      this.camCtrl.aimAzimuthRad = plan.strike.aimAzimuthRad;
      this.camCtrl.tipOffsetX = plan.strike.tipOffsetX;
      this.camCtrl.tipOffsetY = plan.strike.tipOffsetY;
      this.camCtrl.userElevationDeg = plan.strike.elevationDeg;
      this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);

      let t = 0;
      const pullAmp = Math.min(0.26, 0.06 + plan.strike.cueSpeedMs * 0.022);
      const stepAnim = () => {
        t += 0.016;
        if (t < 0.45) {
          this.camCtrl.pullBackMeters = Math.sin((t / 0.45) * Math.PI * 0.5) * pullAmp;
          requestAnimationFrame(stepAnim);
        } else if (t < 0.56) {
          const u = (t - 0.45) / 0.11;
          this.camCtrl.pullBackMeters = (1 - u * u) * pullAmp;
          requestAnimationFrame(stepAnim);
        } else {
          this.camCtrl.pullBackMeters = 0;
          this.fireLiveShot(plan.strike.cueSpeedMs, 0);
        }
      };
      requestAnimationFrame(stepAnim);
    }, 650);
  }

  private autoAimAtNearestLegalTarget(): void {
    const cb = this.physics.balls.find(
      (b) => b.id === this.rules.activeCueBallId && b.phase !== 'potted'
    );
    if (!cb) return;
    if (this.rules.isBreakShot) {
      this.camCtrl.alignAimTowardPoint(cb.pos, this.table.footSpotX, 0);
      return;
    }

    const legalIds = this.rules.getLegalTargetBallIds(this.physics.balls);
    let bestTarget: BallState | null = null;
    let bestDist = Infinity;
    for (const id of legalIds) {
      const b = this.physics.balls.find((x) => x.id === id && x.phase !== 'potted');
      if (!b) continue;
      const d = Math.hypot(b.pos.x - cb.pos.x, b.pos.z - cb.pos.z);
      if (d < bestDist) {
        bestDist = d;
        bestTarget = b;
      }
    }
    if (bestTarget) {
      this.camCtrl.alignAimTowardPoint(cb.pos, bestTarget.pos.x, bestTarget.pos.z);
    }
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    if ((window as unknown as Record<string, unknown>).__QA_PAUSE_RAF__) {
      return;
    }

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) * 0.001));
    this.lastFrameTime = now;
    this.smoothedFps = this.smoothedFps * 0.92 + (1 / dt) * 0.08;

    this.sceneMgr.setOverheadLampVisible(
      !this.replay.isReplaying && this.camCtrl.posture === 'overhead_2d' ? false : true
    );

    // Modulate continuous rolling-cloth rumble audio!
    this.audio.updateRollingClothAudio(
      this.physics.balls,
      this.replay.isReplaying || this.hud.isMenuOpen() || !this.physics.isRunning()
    );

    if (this.replay.isReplaying) {
      this.sceneMgr.ballRenderer.setGuidesVisible(false);
      const frameBalls = this.replay.update(dt, this.sceneMgr.camera, this.table);
      if (frameBalls) {
        this.sceneMgr.ballRenderer.syncFromReplayFrame(frameBalls, this.table);
      }
      this.sceneMgr.cueRenderer.root.visible = false;
      if (!this.isQaMode || now - this.lastQaRenderTime > 2500) {
      this.sceneMgr.render();
      this.lastQaRenderTime = now;
    }
      this.updateLiveHudFrame(now, 0);
      return;
    }

    if (this.physics.isRunning()) {
      this.sceneMgr.ballRenderer.setGuidesVisible(false);
      const newEvents = this.physics.stepRealtime(dt);
      if (newEvents.length > 0) {
        this.playAudioForEvents(newEvents);
      }
      this.camCtrl.updateDuringLiveShot(
        dt,
        this.physics.simTime,
        this.physics.balls,
        this.rules.activeCueBallId
      );
      this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);
      this.sceneMgr.cueRenderer.root.visible = false;

      if (!this.physics.isRunning()) {
        this.handleShotSettled();
      }
    } else {
      const inCinemaMenu = this.camCtrl.menuCinemaActive;
      this.sceneMgr.ballRenderer.setGuidesVisible(!inCinemaMenu);
      const canAim = this.canHumanShootNow();
      this.camCtrl.update(
        dt,
        this.physics.balls,
        this.rules.activeCueBallId,
        this.table,
        canAim,
        this.rules.ballInHand
      );

      const cb = this.physics.balls.find(
        (b) => b.id === this.rules.activeCueBallId && b.phase !== 'potted'
      );
      if (cb && !this.rules.frameOver && !inCinemaMenu) {
        this.sceneMgr.cueRenderer.updatePose(
          cb.pos,
          cb.radius,
          this.camCtrl.aimAzimuthRad,
          this.camCtrl.effectiveElevationDeg,
          this.camCtrl.tipOffsetX,
          this.camCtrl.tipOffsetY,
          this.camCtrl.pullBackMeters,
          !this.camCtrl.isMovingBallKey
        );

        const anyAidActive =
          this.trainingAids.aimPreset !== 'off' &&
          (this.trainingAids.geometricAimLine ||
            this.trainingAids.ghostBall ||
            this.trainingAids.realDeflectedPath ||
            this.trainingAids.objectBallPath);

        if (anyAidActive && this.aimPredictionDirty) {
          this.aimPredictionDirty = false;
          const pred = this.physics.predictAimTrajectory(
            {
              cueBallId: cb.id,
              aimAzimuthRad: this.camCtrl.aimAzimuthRad,
              elevationDeg: this.camCtrl.effectiveElevationDeg,
              tipOffsetX: this.camCtrl.tipOffsetX,
              tipOffsetY: this.camCtrl.tipOffsetY,
              cueSpeedMs: this.camCtrl.lockedSpeedCapMs > 0 ? this.camCtrl.lockedSpeedCapMs : 2.8,
            },
            this.activeCue
          );
          this.sceneMgr.ballRenderer.updateTrainingGuides(
            cb.pos,
            this.camCtrl.aimAzimuthRad,
            pred,
            this.trainingAids,
            this.table
          );
        } else if (!anyAidActive) {
          this.sceneMgr.ballRenderer.updateTrainingGuides(null, 0, null, this.trainingAids);
        }
      } else {
        this.sceneMgr.cueRenderer.root.visible = false;
      }
    }

    if (!this.isQaMode || now - this.lastQaRenderTime > 2500) {
      this.sceneMgr.render();
      this.lastQaRenderTime = now;
    }

    const squirtRad =
      -this.activeCue.shaftDeflectionFactor *
      0.0535 *
      (this.camCtrl.tipOffsetX * 0.8) *
      Math.cos((this.camCtrl.effectiveElevationDeg * Math.PI) / 180);
    this.updateLiveHudFrame(now, (squirtRad * 180) / Math.PI);
  };

  private updateLiveHudFrame(nowMs: number, squirtDeg: number): void {
    const showSpinContext =
      this.camCtrl.isAdjustingSpin || nowMs - this.camCtrl.lastSpinEditTime < 750;
    const showBridgeContext =
      this.camCtrl.isAdjustingBridge || nowMs - this.camCtrl.lastBridgeEditTime < 750;

    this.hud.syncLiveHUD({
      fps: this.smoothedFps,
      tipOffsetX: this.camCtrl.tipOffsetX,
      tipOffsetY: this.camCtrl.tipOffsetY,
      effectiveElevDeg: this.camCtrl.effectiveElevationDeg,
      bridgeDistanceM: this.camCtrl.bridgeDistanceM,
      squirtDeg,
      pullBackMeters: this.camCtrl.pullBackMeters,
      isStroking: this.camCtrl.isStrokingMode || this.camCtrl.isAnimatingStrike(),
      showSpinContext,
      showBridgeContext,
      isHoldingHelp: this.camCtrl.isHoldingHelp,
      isPointerLocked: this.camCtrl.isPointerLocked,
    });
  }

  private playAudioForEvents(events: typeof this.physics.currentShotEvents): void {
    if (events.length === 0) return;
    const camPos = this.sceneMgr.camera.position;
    const right = {
      x: this.sceneMgr.camera.matrixWorld.elements[0],
      y: 0,
      z: this.sceneMgr.camera.matrixWorld.elements[2],
    };
    this.audio.playEvents(
      events,
      { x: camPos.x, y: camPos.y, z: camPos.z },
      right,
      this.activeCue.tipHardness
    );
  }

  private syncHudSnapshot(): void {
    this.hud.bindStateSnapshot({
      discipline: this.discipline,
      mode: this.mode,
      aiDifficulty: this.aiDifficulty,
      rules: this.rules,
      cueCase: this.cueCase,
      activeCueSlot: this.activeCueSlot,
      conditions: this.conditions,
      ergonomics: this.ergonomics,
      aids: this.trainingAids,
      speedLockCapMs: this.camCtrl.lockedSpeedCapMs,
      sandboxEnabled: this.camCtrl.sandboxDragEnabled,
      hasBookmark: this.bookmarkedBalls !== null,
      quality: this.sceneMgr.currentQuality,
      volume: this.audio.masterVolume,
      shotHistory: this.shotHistory,
      replay: this.replay,
    });
  }

  private exportActiveReplayJson(): void {
    const rec = this.replay.activeRecord;
    if (!rec) return;
    const blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `purecue_replay_${rec.discipline}_shot${rec.shotNumber}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private persistPrefs(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ergonomics: this.ergonomics,
          trainingAids: this.trainingAids,
          cueCase: this.cueCase,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadPersistedPrefs(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.ergonomics) Object.assign(this.ergonomics, parsed.ergonomics);
      if (parsed.trainingAids) Object.assign(this.trainingAids, parsed.trainingAids);
      if (Array.isArray(parsed.cueCase) && parsed.cueCase.length === 4) {
        this.cueCase = parsed.cueCase as [CueSpec, CueSpec, CueSpec, CueSpec];
      }
    } catch {
      // Ignore malformed storage
    }
  }

  private exposeAutomationAPI(): void {
    (window as unknown as Record<string, unknown>).__PURECUE__ = {
      app: this,
      getState: () => ({
        discipline: this.discipline,
        mode: this.mode,
        fps: Math.round(this.smoothedFps),
        posture: this.camCtrl.posture,
        aimAzimuthRad: this.camCtrl.aimAzimuthRad,
        tipOffsetX: this.camCtrl.tipOffsetX,
        tipOffsetY: this.camCtrl.tipOffsetY,
        elevationDeg: this.camCtrl.effectiveElevationDeg,
        activeCueSlot: this.activeCueSlot,
        isMenuOpen: this.hud.isMenuOpen(),
        isSimulating: this.physics.isRunning(),
        isReplaying: this.replay.isReplaying,
        hallTheme: this.conditions.hallTheme,
        shotHistoryCount: this.shotHistory.length,
      }),
      switchDiscipline: (d: DisciplineId, mode: GameMode = 'solo_match') =>
        this.startNewMatch(d, mode, 'semipro'),
      setVenue: (theme: TableConditionSpec['hallTheme']) => {
        this.conditions.hallTheme = theme;
        this.sceneMgr.rebuildTableAndHall(
          this.table,
          this.conditions.clothColor,
          this.discipline,
          theme
        );
      },
      loadDrill: (drillId: string) => {
        const dr = PRO_DRILLS.find((x) => x.id === drillId);
        if (dr) this.startTrainingDrill(dr);
      },
      shootWithParams: (opts: {
        aimRad?: number;
        speedMs?: number;
        tx?: number;
        ty?: number;
        elevDeg?: number;
      }) => {
        if (opts.aimRad !== undefined) this.camCtrl.aimAzimuthRad = opts.aimRad;
        if (opts.tx !== undefined) this.camCtrl.tipOffsetX = opts.tx;
        if (opts.ty !== undefined) this.camCtrl.tipOffsetY = opts.ty;
        if (opts.elevDeg !== undefined) this.camCtrl.userElevationDeg = opts.elevDeg;
        this.fireLiveShot(opts.speedMs ?? 3.5, 0);
      },
      setPosture: (p: PlayerPosture) => this.camCtrl.setPosture(p),
      whenAssetsIdle: () => PbrAssetLoader.whenIdle(),
    };
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new PureCueApplication();
});
