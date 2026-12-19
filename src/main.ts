import * as THREE from 'three';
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
import {
  BilliardRoomConfig,
  buildDefaultPresetRooms,
  cloneRoomConfig,
  createRoomForDiscipline,
  deriveRuleEngineMode,
  formatSeatDisplayName,
  resolveNextFrameBreaker,
  sanitizePlayerDisplayName,
} from './core/room';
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
  TipHardness,
  TrainingAidsConfig,
} from './core/types';
import { BilliardPhysicsEngine, cloneBalls } from './physics/engine';
import { PbrAssetLoader } from './render/pbrAssetLoader';
import { SceneManager } from './render/sceneManager';
import { ReplayCameraMode, ShotReplaySystem } from './replay/replaySystem';
import { PRO_DRILLS, TrainingDrill } from './rules/drills';
import {
  CueSportRuleEngine,
  FoulDecisionOption,
  RuleEngineStateSnapshot,
} from './rules/ruleEngine';
import { StudioHUDController } from './ui/hudController';

const STORAGE_KEY = 'purecue_sim_prefs_v8';
const LEGACY_STORAGE_KEY = 'purecue_sim_prefs_v7';

export class PureCueApplication {
  public rooms: BilliardRoomConfig[];
  public activeRoom: BilliardRoomConfig;
  public discipline: DisciplineId = 'heyball';
  public mode: GameMode = 'solo_match';
  public aiDifficulty: AIDifficulty = 'semipro';

  public table: TableBlueprint;
  public conditions: TableConditionSpec;
  public cueCase: [CueSpec, CueSpec, CueSpec, CueSpec];
  public activeCueSlot = 0; // [0]=Playing, [1]=Break, [2]=Jump, [3]=Extension
  public ergonomics: CameraErgonomicsConfig;
  public trainingAids: TrainingAidsConfig;
  private savedActiveAimAids: TrainingAidsConfig = { ...DEFAULT_TRAINING_AIDS };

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
  private nextFrameAutoTimer: number | null = null;
  private aiTurnToken = 0;
  private isAiThinkingOrAnimating = false;
  private inAiSpectatorCam = false;
  private lastFrameWinnerIdx: number | null = null;
  private aiCuePose = {
    active: false,
    aimAzimuthRad: 0,
    elevationDeg: 0,
    tipOffsetX: 0,
    tipOffsetY: 0,
    pullBackMeters: 0,
  };
  private aimPredictionDirty = true;
  private lastPreviewStrokeMeters = 0;
  private lastPreviewElevDeg = 0;
  private lastAutoGlidePredictMs = -999;
  private activeDrill: TrainingDrill | null = null;
  private shotClockRemaining: number | null = null;
  private activeFoulDecisions: FoulDecisionOption[] = [];
  private userDesignatedBallId: number | null = null;
  private overheadHoverTarget: {
    x: number;
    z: number;
    radius: number;
    isPocket: boolean;
  } | null = null;
  private tacticalRaycaster = new THREE.Raycaster();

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
    this.rooms = buildDefaultPresetRooms();
    this.activeRoom = cloneRoomConfig(this.rooms[0]);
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
        // If returning to the table ("返回球台") after a frame or match has already ended,
        // automatically rack a fresh frame/match so the player NEVER lands on an empty finished table!
        if (this.rules.frameOver) {
          this.advanceToNextFrameOrFreshMatch();
        }
        this.camCtrl.menuCinemaActive = false;
        this.camCtrl.snapOrbitNow();
        this.camCtrl.requestTablePointerLock();
      },
      onEnterRoom: (roomCfg) => this.enterRoom(roomCfg),
      onSaveRoomConfig: (roomCfg, restartMatch) => this.applyRoomConfiguration(roomCfg, restartMatch),
      onDeleteCustomRoom: (roomId) => this.deleteCustomRoom(roomId),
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
        this.activeRoom.conditions = { ...newCond };
        this.activeRoom.venueTheme = newCond.hallTheme;
        this.upsertActiveRoomInList();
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
        this.persistPrefs();
        this.syncHudSnapshot();
      },
      onUpdateCustomRules: (cfg) => {
        this.rules.config = cfg;
        this.activeRoom.rules = { ...cfg };
        this.resetShotClock();
        this.upsertActiveRoomInList();
        this.persistPrefs();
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
        if (aids.aimPreset !== 'off') {
          this.savedActiveAimAids = { ...aids };
        }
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
        this.aimPredictionDirty = true;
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
        this.rules.nominateSnookerColor(cid, this.physics.balls);
        this.userDesignatedBallId = cid;
        this.audio.playTacticalSelectTick();
        const cb = this.physics.balls.find(
          (b) => b.id === this.rules.activeCueBallId && b.phase !== 'potted'
        );
        const tb = this.physics.balls.find((b) => b.id === cid && b.phase !== 'potted');
        if (cb && tb && this.canHumanShootNow()) {
          this.camCtrl.alignAimTowardPoint(cb.pos, tb.pos.x, tb.pos.z);
        }
        this.hud.showBanner(`已指定 ${this.rules.getSnookerBallNameZh(cid)}`, '', 1150);
      },
      onCallPoolPocket: (pidx) => {
        this.rules.selectCalledPocket(pidx);
        this.audio.playTacticalSelectTick();
      },
      onToggleOverheadTactical: () => {
        if (!this.physics.isRunning() && !this.replay.isReplaying && !this.hud.isMenuOpen()) {
          this.camCtrl.toggleOverheadTacticalView();
        }
      },
      onToggleKeyGuide: () => {
        this.camCtrl.isHelpPinned = !this.camCtrl.isHelpPinned;
        this.camCtrl.isHoldingHelp = this.camCtrl.isHelpPinned;
        if (this.camCtrl.isHelpPinned) {
          this.camCtrl.releasePointerLock();
        }
      },
      onSnookerFoulDecision: (dec) => {
        this.applyNonBlockingSnookerFoulChoice(dec);
      },
      onNextFrameOrRematch: () => {
        this.advanceToNextFrameOrFreshMatch();
      },
      onRestartCurrentFrame: () => {
        this.restartCurrentFrameFresh();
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
        document.body.classList.add('replay-active');
        const rec =
          shotIdx !== undefined && this.shotHistory[shotIdx]
            ? this.shotHistory[shotIdx]
            : this.shotHistory[this.shotHistory.length - 1];
        this.replay.startReplay(rec, this.replay.cameraMode);
      },
      onCloseReplay: () => {
        this.closeReplayCleanly();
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
        this.replay.setCameraMode(m, this.table);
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
            this.closeReplayCleanly();
          } else if (this.shotHistory.length > 0) {
            this.camCtrl.releasePointerLock();
            document.body.classList.add('replay-active');
            this.replay.startReplay(
              this.shotHistory[this.shotHistory.length - 1],
              this.replay.cameraMode
            );
          } else {
            this.hud.showBanner('暂无回放', '完成至少一杆击球后可按 P 查看回放', 1200);
          }
        },
        onSwitchCueSlot: (slotIdx) => this.switchCueSlot(slotIdx),
        onTogglePauseMenu: () => {
          if (this.replay.isReplaying) {
            this.closeReplayCleanly();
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
            document.body.classList.remove('replay-active', 'replay-dragging');
          }
          if (!this.hud.isMenuOpen()) {
            this.camCtrl.releasePointerLock();
            this.syncHudSnapshot();
          }
          this.hud.togglePauseMenu('cue_armory');
        },
        onCycleAimAidPreset: () => {
          if (this.trainingAids.aimPreset !== 'off') {
            this.savedActiveAimAids = { ...this.trainingAids };
            this.trainingAids = buildAimAidPreset('off', this.trainingAids);
            this.hud.showBanner('辅助线：关', '', 950);
          } else {
            const baseRestore =
              this.savedActiveAimAids.aimPreset !== 'off'
                ? this.savedActiveAimAids
                : DEFAULT_TRAINING_AIDS;
            this.trainingAids = {
              ...baseRestore,
              postShotRibbon: this.trainingAids.postShotRibbon,
              speedSpinTelemetry: this.trainingAids.speedSpinTelemetry,
            };
            this.hud.showBanner('辅助线：开', '', 950);
          }
          this.aimPredictionDirty = true;
          this.persistPrefs();
          this.syncHudSnapshot();
        },
        onAimOrSpinChanged: () => {
          this.aimPredictionDirty = true;
          this.sceneMgr.ballRenderer.syncFromPhysics(
            this.physics.balls,
            this.table,
            this.camCtrl.isMovingBallKey ? this.rules.activeCueBallId : false
          );
        },
        onOverheadModeChanged: (isOv2D) => {
          if (!isOv2D) {
            this.overheadHoverTarget = null;
          } else {
            this.rules.autoUpdateCalledPocketFromAim(
              this.physics.balls,
              this.camCtrl.aimAzimuthRad
            );
          }
        },
        onOverheadPointerHover: (cx, cy) => this.handleOverheadTacticalPointer(cx, cy, false),
        onOverheadPointerClick: (cx, cy) => this.handleOverheadTacticalPointer(cx, cy, true),
        onFoulDecisionHotkey: (digit) => {
          if (this.activeFoulDecisions.length === 0 || !this.canHumanShootNow()) return false;
          const map: Record<5 | 6 | 7, FoulDecisionOption['id']> = {
            5: 'replay_here',
            6: 'replay_opponent',
            7: 'free_ball',
          };
          const targetId = map[digit];
          if (!this.activeFoulDecisions.some((d) => d.id === targetId)) return false;
          this.applyNonBlockingSnookerFoulChoice(targetId);
          return true;
        },
        isReplayActive: () => this.replay.isReplaying,
        onReplayOrbitDrag: (dx, dy) => this.replay.orbitByPixels(this.sceneMgr.camera, dx, dy),
        onReplayPanDrag: (dx, dy) =>
          this.replay.panByPixels(this.sceneMgr.camera, dx, dy, this.table),
        onReplayWheelZoom: (deltaY) => this.replay.zoomByWheel(deltaY),
        onReplayTogglePause: () => {
          this.replay.isPaused = !this.replay.isPaused;
        },
        isMenuOpen: () => this.hud.isMenuOpen(),
      }
    );

    const canvasEl = this.sceneMgr.renderer.domElement;
    canvasEl.addEventListener('mousedown', () => this.audio.unlock());
    window.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
    window.addEventListener('keydown', () => this.audio.unlock(), { passive: true });

    this.enterRoom(this.activeRoom);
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

  public isSeatAI(seatIdx: 0 | 1): boolean {
    if (this.rules.isRulelessMode() || this.mode === 'drill') return false;
    return this.activeRoom.seats[seatIdx].occupantType === 'ai_bot';
  }

  public isCurrentTurnAI(): boolean {
    return !this.rules.frameOver && this.isSeatAI(this.rules.currentPlayer);
  }

  private upsertActiveRoomInList(): void {
    const idx = this.rooms.findIndex((r) => r.roomId === this.activeRoom.roomId);
    if (idx >= 0) {
      this.rooms[idx] = cloneRoomConfig(this.activeRoom);
    } else {
      this.rooms.push(cloneRoomConfig(this.activeRoom));
    }
  }

  private closeReplayCleanly(): void {
    this.replay.stopReplay();
    this.audio.updateReplayRollingClothAudio(null, true);
    this.sceneMgr.ballRenderer.updateReplayFoulMarker(false, null, false, 0);
    document.body.classList.remove('replay-active', 'replay-dragging');
    this.sceneMgr.ballRenderer.syncFromPhysics(
      this.physics.balls,
      this.table,
      this.rules.ballInHand ? this.rules.activeCueBallId : false
    );
    if (this.rules.frameOver) {
      // Exiting replay of a frame-ending shot immediately deals the next continuous room frame (zero popup modal!)
      this.advanceToNextFrameOrFreshMatch(true);
    }
  }

  private clearNextFrameAutoTimer(): void {
    if (this.nextFrameAutoTimer !== null) {
      window.clearTimeout(this.nextFrameAutoTimer);
      this.nextFrameAutoTimer = null;
    }
  }

  /**
   * ShootersPool-style persistent room loop: never pops a blocking end-of-frame dialog.
   * Displays a non-blocking HUD toast with the updated room score and automatically racks the next frame
   * (deferring while Replay `P` or Pause `Esc` is open). Players exit at any time via `Esc -> 退出球房`.
   */
  private scheduleContinuousRoomNextFrame(
    titleZh: string,
    detailZh: string,
    isFoul = false
  ): void {
    this.clearNextFrameAutoTimer();
    this.shotClockRemaining = null;
    this.activeFoulDecisions = [];
    this.hud.clearNonBlockingFoulChoices();
    this.syncHudSnapshot();

    const setCompleteNote = this.rules.matchOver ? ' · 新一轮自动开局' : ' · 即将自动开下一盘';
    this.hud.showBanner(
      titleZh || '本盘结束',
      `${detailZh || ''}${setCompleteNote}`,
      2100,
      isFoul
    );

    this.nextFrameAutoTimer = window.setTimeout(() => {
      this.nextFrameAutoTimer = null;
      if (!this.rules.frameOver) return;
      if (this.replay.isReplaying || this.hud.isMenuOpen()) return;
      this.advanceToNextFrameOrFreshMatch(true);
    }, 1150);
  }

  private resetShotClock(): void {
    const limit = this.rules.config.shotClockSeconds;
    if (limit > 0 && !this.rules.isRulelessMode() && !this.rules.frameOver) {
      this.shotClockRemaining = limit;
    } else {
      this.shotClockRemaining = null;
    }
  }

  public advanceToNextFrameOrFreshMatch(smoothGlide = false): void {
    this.clearNextFrameAutoTimer();
    if (this.mode === 'drill' && this.activeDrill) {
      this.startTrainingDrill(this.activeDrill);
      return;
    }
    // Keep the persistent 3D room alive continuously without rebuilding the Three.js hall/table!
    if (this.rules.matchOver) {
      this.rules.framesWon = [0, 0];
      this.rules.matchOver = false;
      this.rules.winnerIndex = null;
    }
    if (this.rules.isRulelessMode()) {
      this.setupFreshFrameWithBreaker(this.activeRoom.firstBreaker, smoothGlide);
      return;
    }
    const nextBreaker = resolveNextFrameBreaker(
      this.activeRoom,
      this.rules.framesWon,
      this.lastFrameWinnerIdx
    );
    this.setupFreshFrameWithBreaker(nextBreaker, smoothGlide);
  }

  public restartCurrentFrameFresh(): void {
    this.clearNextFrameAutoTimer();
    if (this.aiTurnTimer !== null) {
      window.clearTimeout(this.aiTurnTimer);
      this.aiTurnTimer = null;
    }
    this.aiTurnToken++;
    this.isAiThinkingOrAnimating = false;
    this.aiCuePose.active = false;
    if (this.mode === 'drill' && this.activeDrill) {
      this.startTrainingDrill(this.activeDrill);
      return;
    }
    const curBreaker = resolveNextFrameBreaker(
      this.activeRoom,
      this.rules.framesWon,
      this.lastFrameWinnerIdx
    );
    this.setupFreshFrameWithBreaker(curBreaker, false);
  }

  private setupFreshFrameWithBreaker(breaker: 0 | 1, smoothGlide = false): void {
    this.clearNextFrameAutoTimer();
    this.activeFoulDecisions = [];
    this.userDesignatedBallId = null;
    this.overheadHoverTarget = null;
    this.hud.clearNonBlockingFoulChoices();
    this.replay.stopReplay();

    const rack = this.rules.startNewFrame(breaker);
    this.physics.setBalls(rack);
    this.preShotBallsBackup = cloneBalls(rack);
    this.preShotRulesBackup = this.rules.captureSnapshot();
    this.sceneMgr.ballRenderer.rebuildForBalls(this.physics.balls, this.discipline);
    this.sceneMgr.ballRenderer.setPostShotRibbon([], false);
    this.camCtrl.resetSpinAndElevation();
    this.aimPredictionDirty = true;
    this.resetShotClock();

    if (this.isCurrentTurnAI()) {
      this.camCtrl.enterSpectatorFreeView(this.table);
      this.inAiSpectatorCam = true;
      this.maybeScheduleAITurn();
    } else if (smoothGlide) {
      this.camCtrl.capturePreTransitionCamera();
      this.inAiSpectatorCam = false;
      this.camCtrl.setPosture('stance', false);
      const suggestedAz = this.computeSuggestedNextAimAzimuth();
      this.camCtrl.beginPostShotCameraGlide(
        this.physics.balls,
        this.rules.activeCueBallId,
        suggestedAz,
        true
      );
      this.rules.autoDetectSnookerNomination(this.physics.balls, suggestedAz);
      this.rules.autoUpdateCalledPocketFromAim(this.physics.balls, suggestedAz);
      this.preShotAimAzimuthBackup = suggestedAz;
    } else {
      this.inAiSpectatorCam = false;
      this.camCtrl.setPosture('stance');
      this.autoAimAtNearestLegalTarget();
      this.camCtrl.update(
        0,
        this.physics.balls,
        this.rules.activeCueBallId,
        this.table,
        this.canHumanShootNow(),
        this.rules.ballInHand
      );
      this.camCtrl.snapOrbitNow();
      this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    }
    this.syncHudSnapshot();
  }

  public deleteCustomRoom(roomId: string): void {
    const idx = this.rooms.findIndex((r) => r.roomId === roomId && r.isCustom);
    if (idx < 0) return;
    this.rooms.splice(idx, 1);
    if (this.activeRoom.roomId === roomId) {
      this.activeRoom = cloneRoomConfig(this.rooms[0]);
    }
    this.persistPrefs();
    this.syncHudSnapshot();
  }

  public applyRoomConfiguration(roomCfg: BilliardRoomConfig, restartMatch: boolean): void {
    const prevDisc = this.discipline;
    const prevMode = this.mode;
    this.activeRoom = cloneRoomConfig(roomCfg);
    this.activeRoom.conditions.hallTheme = this.activeRoom.venueTheme;
    this.upsertActiveRoomInList();
    this.persistPrefs();

    const nextMode = deriveRuleEngineMode(this.activeRoom);
    if (restartMatch || prevDisc !== this.activeRoom.discipline || prevMode !== nextMode) {
      this.enterRoom(this.activeRoom);
      return;
    }

    // Live in-room update without wiping balls on table!
    this.mode = nextMode;
    this.rules.mode = nextMode;
    this.rules.config = { ...this.activeRoom.rules };
    this.rules.playerNames = [
      formatSeatDisplayName(this.activeRoom.seats[0]),
      formatSeatDisplayName(this.activeRoom.seats[1]),
    ];
    this.camCtrl.sandboxDragEnabled = this.rules.isRulelessMode();
    this.conditions = { ...this.activeRoom.conditions };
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

    if (this.isCurrentTurnAI() && !this.physics.isRunning()) {
      this.camCtrl.enterSpectatorFreeView(this.table);
      this.inAiSpectatorCam = true;
      this.maybeScheduleAITurn();
    } else if (!this.isCurrentTurnAI() && (this.aiTurnTimer !== null || this.isAiThinkingOrAnimating)) {
      if (this.aiTurnTimer !== null) {
        window.clearTimeout(this.aiTurnTimer);
        this.aiTurnTimer = null;
      }
      this.aiTurnToken++;
      this.isAiThinkingOrAnimating = false;
      this.aiCuePose.active = false;
      this.inAiSpectatorCam = false;
      this.camCtrl.setPosture('stance');
      this.camCtrl.snapOrbitNow();
    }
    this.resetShotClock();
    this.syncHudSnapshot();
  }

  public enterRoom(roomCfg: BilliardRoomConfig): void {
    this.clearNextFrameAutoTimer();
    if (this.aiTurnTimer !== null) {
      window.clearTimeout(this.aiTurnTimer);
      this.aiTurnTimer = null;
    }
    this.aiTurnToken++;
    this.isAiThinkingOrAnimating = false;
    this.inAiSpectatorCam = false;
    this.aiCuePose.active = false;
    this.lastFrameWinnerIdx = null;
    this.activeDrill = null;
    this.activeFoulDecisions = [];
    this.userDesignatedBallId = null;
    this.overheadHoverTarget = null;
    this.hud.clearNonBlockingFoulChoices();
    this.replay.stopReplay();

    this.activeRoom = cloneRoomConfig(roomCfg);
    this.activeRoom.conditions.hallTheme = this.activeRoom.venueTheme;
    this.upsertActiveRoomInList();
    this.persistPrefs();

    const discipline = this.activeRoom.discipline;
    const mode = deriveRuleEngineMode(this.activeRoom);
    const isFreeSandbox = mode === 'free_sandbox' || mode === 'practice';
    this.camCtrl.sandboxDragEnabled = isFreeSandbox;

    this.discipline = discipline;
    this.mode = mode;
    const aiSeat = this.activeRoom.seats.find((s) => s.occupantType === 'ai_bot');
    this.aiDifficulty = aiSeat ? aiSeat.aiDifficulty : 'semipro';

    this.conditions = { ...this.activeRoom.conditions };
    this.table = buildTableBlueprint(discipline, this.conditions.pocketTightnessDeltaM);
    this.cueCase[0] = getDefaultCueForDiscipline(discipline);
    this.cueCase[3] = {
      ...this.cueCase[0],
      name: `${this.cueCase[0].name.split(' · ')[0]} · 加长把`,
      hasExtension: true,
    };
    this.activeCueSlot = 0;

    this.rules = new CueSportRuleEngine(
      discipline,
      mode,
      { ...this.activeRoom.rules },
      this.table
    );
    this.rules.playerNames = [
      formatSeatDisplayName(this.activeRoom.seats[0]),
      formatSeatDisplayName(this.activeRoom.seats[1]),
    ];

    const openingBalls = this.rules.startNewFrame(this.activeRoom.firstBreaker);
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

    if (this.isCurrentTurnAI()) {
      this.camCtrl.resetSpinAndElevation();
      this.camCtrl.enterSpectatorFreeView(this.table);
      this.inAiSpectatorCam = true;
      this.maybeScheduleAITurn();
    } else {
      this.camCtrl.setPosture('stance');
      this.camCtrl.resetSpinAndElevation();
      this.autoAimAtNearestLegalTarget();
      this.camCtrl.update(
        0,
        this.physics.balls,
        this.rules.activeCueBallId,
        this.table,
        this.canHumanShootNow(),
        this.rules.ballInHand
      );
      this.camCtrl.snapOrbitNow();
      this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    }

    this.resetShotClock();
    this.syncHudSnapshot();
  }

  public startNewMatch(
    discipline: DisciplineId,
    mode: GameMode,
    aiDifficulty: AIDifficulty
  ): void {
    if (mode === 'drill') {
      // Handled directly below for tactical drills
      const drillRoom = createRoomForDiscipline({
        roomId: this.activeRoom.roomId,
        roomName: this.activeRoom.roomName,
        discipline,
        venueTheme: this.conditions?.hallTheme ?? 'classic_club',
        ruleMode: 'official_match',
      });
      this.enterRoom(drillRoom);
      this.mode = 'drill';
      this.rules.mode = 'drill';
      this.rules.playerNames = ['残局训练', '训练台'];
      this.syncHudSnapshot();
      return;
    }
    const discZhMap: Record<DisciplineId, string> = {
      heyball: '中式八球',
      snooker15: '斯诺克15红',
      snooker6: '斯诺克6红',
      american9: '美式九球',
      american8: '美式八球',
      pyramid: '俄式金字塔',
      carom3: '三库开伦',
      carom1: '一库开伦',
    };
    const builtRoom = createRoomForDiscipline({
      roomId: `quick_${discipline}_${mode}`,
      roomName: `${discZhMap[discipline]}球房`,
      discipline,
      venueTheme: this.conditions?.hallTheme,
      ruleMode: mode === 'free_sandbox' || mode === 'practice' ? 'free_table' : 'official_match',
      seat1:
        mode === 'vs_ai'
          ? {
              occupantType: 'ai_bot',
              playerName: '',
              aiDifficulty,
              avatarHex: '#ef4444',
            }
          : {
              occupantType: 'local_human',
              playerName: 'Bob',
              aiDifficulty,
              avatarHex: '#f59e0b',
            },
    });
    this.enterRoom(builtRoom);
  }

  public startTrainingDrill(drill: TrainingDrill): void {
    const savedTheme = this.conditions.hallTheme;
    this.startNewMatch(drill.discipline, 'drill', this.aiDifficulty);
    this.activeDrill = drill;
    this.rules.drillGoal = drill.goal;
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
    this.camCtrl.aimAzimuthRad = drill.recommendedAimRad;
    this.rules.autoDetectSnookerNomination(this.physics.balls, drill.recommendedAimRad);
    this.rules.autoUpdateCalledPocketFromAim(this.physics.balls, drill.recommendedAimRad);
    this.aimPredictionDirty = true;
    this.camCtrl.snapOrbitNow();
    this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    this.resetShotClock();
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
    // Official ruled matches (Chinese 8-Ball, Snooker, 9-Ball, etc.) strictly forbid shot undo/reset!
    // Only ruleless Free Sandbox (`free_table`) and dedicated Endgame Drills (`drill`) allow Cmd/Ctrl+Z shot retry.
    if (!this.rules.isRulelessMode() && this.mode !== 'drill') {
      return;
    }
    if (
      this.isSeatAI(0) ||
      this.isSeatAI(1) ||
      this.physics.isRunning() ||
      this.preShotBallsBackup.length === 0 ||
      this.shotHistory.length === 0
    ) {
      return;
    }
    this.replay.stopReplay();
    this.clearNextFrameAutoTimer();
    if (this.hud.activeModal === 'frame_over' || this.hud.activeModal === 'foul_decision') {
      this.hud.closeModal();
    }
    if (this.preShotRulesBackup) {
      this.rules.restoreSnapshot(this.preShotRulesBackup);
    }
    this.physics.setBalls(this.preShotBallsBackup);
    this.camCtrl.resetSpinAndElevation();
    this.camCtrl.aimAzimuthRad = this.preShotAimAzimuthBackup;
    this.camCtrl.snapOrbitNow();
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
    this.camCtrl.capturePreTransitionCamera();
    this.rules.activeCueBallId = selectable[(idx + 1) % selectable.length];
    const suggestedAz = this.computeSuggestedNextAimAzimuth();
    this.camCtrl.beginPostShotCameraGlide(
      this.physics.balls,
      this.rules.activeCueBallId,
      suggestedAz,
      false
    );
    this.hud.showBanner(`当前击打母球 → #${this.rules.activeCueBallId}`, '', 1400);
  }

  private canHumanShootNow(): boolean {
    if (this.physics.isRunning() || this.replay.isReplaying || this.rules.frameOver) return false;
    if (this.hud.isMenuOpen()) return false;
    if (this.isAiThinkingOrAnimating) return false;
    if (this.isCurrentTurnAI()) return false;
    return true;
  }

  private applyNonBlockingSnookerFoulChoice(
    dec: 'play_on' | 'replay_here' | 'replay_opponent' | 'free_ball'
  ): void {
    this.activeFoulDecisions = [];
    this.hud.clearNonBlockingFoulChoices();
    this.audio.playTacticalSelectTick();

    const updated = this.rules.applySnookerFoulDecision(dec, this.physics.balls);
    this.physics.setBalls(updated);
    this.sceneMgr.ballRenderer.syncFromPhysics(
      this.physics.balls,
      this.table,
      this.rules.ballInHand ? this.rules.activeCueBallId : false
    );
    this.aimPredictionDirty = true;

    if (dec === 'replay_here') {
      this.hud.showBanner('已选择：让对方接着打', '', 1500);
    } else if (dec === 'replay_opponent') {
      this.hud.showBanner('已复位球型 · 由对方重新击球', '', 1600);
    } else if (dec === 'free_ball') {
      const fbName =
        this.rules.nominatedFreeBallId !== null
          ? this.rules.getSnookerBallNameZh(this.rules.nominatedFreeBallId)
          : '任选目标球';
      this.hud.showBanner(`已声明自由球 (${fbName})`, '按 F 可进入俯视图点击切换自由球', 2200);
    }

    if (this.isCurrentTurnAI()) {
      this.camCtrl.resetSpinAndElevation();
      this.camCtrl.enterSpectatorFreeView(this.table);
      this.inAiSpectatorCam = true;
      this.maybeScheduleAITurn();
    } else {
      this.camCtrl.capturePreTransitionCamera();
      this.inAiSpectatorCam = false;
      if (this.camCtrl.posture !== 'stance') {
        this.camCtrl.setPosture('stance', false);
      }
      this.camCtrl.resetSpinAndElevation();
      const suggestedAz = this.computeSuggestedNextAimAzimuth();
      this.camCtrl.beginPostShotCameraGlide(
        this.physics.balls,
        this.rules.activeCueBallId,
        suggestedAz,
        true
      );
    }
    this.resetShotClock();
  }

  private handleOverheadTacticalPointer(
    clientX: number,
    clientY: number,
    isClick: boolean
  ): void {
    const dom = this.sceneMgr.renderer.domElement;
    const rect = dom.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.sceneMgr.camera.updateMatrixWorld();
    this.tacticalRaycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.sceneMgr.camera);

    const R = this.table.ballDiameter * 0.5;
    const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -R);
    const hitPt = new THREE.Vector3();
    if (!this.tacticalRaycaster.ray.intersectPlane(tablePlane, hitPt)) {
      this.overheadHoverTarget = null;
      return;
    }

    const wx = hitPt.x;
    const wz = hitPt.z;
    const isSnk = this.discipline === 'snooker15' || this.discipline === 'snooker6';

    // 1. Check Pockets (`指袋`) for pocketed pool / pyramid games
    let bestPocketIdx: number | null = null;
    let bestPocketDist = Infinity;
    if (this.table.hasPockets && !isSnk) {
      for (let i = 0; i < this.table.pockets.length; i++) {
        const p = this.table.pockets[i];
        const d = Math.hypot(wx - p.fallCenterX, wz - p.fallCenterZ);
        if (d <= p.fallRadius * 1.85 && d < bestPocketDist) {
          bestPocketDist = d;
          bestPocketIdx = i;
        }
      }
    }

    // 2. Check Target Balls & Selectable Cue Balls (`指定彩球 / 自由球 / 切换母球 / 目标球`)
    const selectableCueIds = this.rules.getSelectableCueBallIds(this.physics.balls);
    const canSwitchCueBall = selectableCueIds.length > 1;
    let candidateBalls: BallState[] = [];
    if (isSnk) {
      if (this.rules.isFreeBallActive) {
        const savedFree = this.rules.isFreeBallActive;
        this.rules.isFreeBallActive = false;
        const realOn = this.rules.getLegalTargetBallIds(this.physics.balls);
        this.rules.isFreeBallActive = savedFree;
        candidateBalls = this.physics.balls.filter(
          (b) =>
            b.id !== 0 &&
            b.phase !== 'potted' &&
            b.phase !== 'off_table' &&
            !realOn.includes(b.id)
        );
      } else if (!this.rules.snookerOnRed && !this.rules.isInClearancePhase) {
        candidateBalls = this.physics.balls.filter(
          (b) => b.id >= 22 && b.id <= 27 && b.phase !== 'potted'
        );
      } else {
        const legal = this.rules.getLegalTargetBallIds(this.physics.balls);
        candidateBalls = this.physics.balls.filter(
          (b) => legal.includes(b.id) && b.phase !== 'potted'
        );
      }
    } else if (canSwitchCueBall) {
      candidateBalls = this.physics.balls.filter(
        (b) => selectableCueIds.includes(b.id) && b.phase !== 'potted' && b.phase !== 'off_table'
      );
    } else {
      const legal = this.rules.getLegalTargetBallIds(this.physics.balls);
      candidateBalls = this.physics.balls.filter(
        (b) => legal.includes(b.id) && b.phase !== 'potted' && b.phase !== 'off_table'
      );
    }

    let bestBall: BallState | null = null;
    let bestBallDist = Infinity;
    for (const b of candidateBalls) {
      const d = Math.hypot(wx - b.pos.x, wz - b.pos.z);
      if (d <= b.radius * 1.95 && d < bestBallDist) {
        bestBallDist = d;
        bestBall = b;
      }
    }

    if (!isClick) {
      if (bestBall && (!bestPocketIdx || bestBallDist < bestPocketDist * 0.8)) {
        this.overheadHoverTarget = {
          x: bestBall.pos.x,
          z: bestBall.pos.z,
          radius: bestBall.radius * 1.38,
          isPocket: false,
        };
      } else if (bestPocketIdx !== null) {
        const pk = this.table.pockets[bestPocketIdx];
        this.overheadHoverTarget = {
          x: pk.fallCenterX,
          z: pk.fallCenterZ,
          radius: pk.fallRadius * 1.12,
          isPocket: true,
        };
      } else {
        this.overheadHoverTarget = null;
      }
      return;
    }

    // Left-click selection!
    if (bestBall && (bestPocketIdx === null || bestBallDist < bestPocketDist * 0.8)) {
      this.audio.playTacticalSelectTick();
      if (canSwitchCueBall && selectableCueIds.includes(bestBall.id)) {
        this.rules.activeCueBallId = bestBall.id;
        this.userDesignatedBallId = null;
        this.aimPredictionDirty = true;
        if (this.canHumanShootNow()) {
          const az = this.computeSuggestedNextAimAzimuth();
          this.camCtrl.aimAzimuthRad = az;
        }
        this.hud.showBanner(`已选定本杆母球 #${bestBall.id}`, '', 1200);
        return;
      }

      this.userDesignatedBallId = bestBall.id;
      if (isSnk) {
        if (
          this.rules.isFreeBallActive ||
          (!this.rules.snookerOnRed && !this.rules.isInClearancePhase && bestBall.id >= 22)
        ) {
          this.rules.nominateSnookerColor(bestBall.id, this.physics.balls);
          const tag = this.rules.isFreeBallActive ? '自由球已指定：' : '彩球已指定：';
          this.hud.showBanner(`${tag}${this.rules.getSnookerBallNameZh(bestBall.id)}`, '', 1300);
        } else {
          this.hud.showBanner(`目标：${this.rules.getSnookerBallNameZh(bestBall.id)}`, '', 1100);
        }
      } else {
        this.hud.showBanner(`已标记目标球 #${bestBall.id}`, '', 1100);
      }
      const cb = this.physics.balls.find(
        (b) => b.id === this.rules.activeCueBallId && b.phase !== 'potted'
      );
      if (cb && this.canHumanShootNow()) {
        this.camCtrl.alignAimTowardPoint(cb.pos, bestBall.pos.x, bestBall.pos.z);
      }
      return;
    }

    if (bestPocketIdx !== null) {
      this.rules.selectCalledPocket(bestPocketIdx);
      this.audio.playTacticalSelectTick();
      const pNames = ['左上袋', '中上袋', '右上袋', '左下袋', '中下袋', '右下袋'];
      this.hud.showBanner(`已指定袋口：${pNames[bestPocketIdx] ?? ''}`, '', 1200);
    }
  }

  private fireLiveShot(
    cueSpeedMs: number,
    strokeAngleErrorRad = 0,
    overrideStrike?: StrikeInput
  ): void {
    this.audio.unlock();
    this.activeFoulDecisions = [];
    this.hud.clearNonBlockingFoulChoices();
    this.userDesignatedBallId = null;
    this.overheadHoverTarget = null;

    const wasBreak = this.rules.isBreakShot;
    this.preShotBallsBackup = cloneBalls(this.physics.balls);
    this.preShotRulesBackup = this.rules.captureSnapshot();
    if (!overrideStrike) {
      this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    }
    this.shotClockRemaining = null;
    if (!this.rules.isRulelessMode()) {
      this.camCtrl.sandboxDragEnabled = false;
    }
    this.sceneMgr.ballRenderer.updateTrainingGuides(null, 0, null, this.trainingAids);
    this.sceneMgr.ballRenderer.updateDesignationIndicators({
      timeSec: 0,
      isOverhead2D: false,
      visible: false,
      designatedBall: null,
      cueBallPos: null,
      designatedPocket: null,
      hoverTarget: null,
    });

    const strike: StrikeInput = overrideStrike
      ? {
          ...overrideStrike,
          cueSpeedMs,
          strokeAngleErrorRad,
        }
      : {
          cueBallId: this.rules.activeCueBallId,
          aimAzimuthRad: this.camCtrl.aimAzimuthRad,
          elevationDeg: this.camCtrl.effectiveElevationDeg,
          tipOffsetX: this.camCtrl.tipOffsetX,
          tipOffsetY: this.camCtrl.tipOffsetY,
          cueSpeedMs,
          strokeAngleErrorRad,
        };

    // Refresh unlocked Snooker colour nomination & 8-Ball / Pyramid called pocket at the exact shot speed
    // (accounting for real-speed squirt, swerve, throw, and multi-rail bank paths before evaluation)!
    if (!overrideStrike && !this.rules.isRulelessMode()) {
      const exactPred = this.physics.predictAimTrajectory(strike, this.activeCue);
      const isSnk = this.discipline === 'snooker15' || this.discipline === 'snooker6';
      if (
        isSnk &&
        (this.rules.isFreeBallActive ||
          (!this.rules.snookerOnRed &&
            !this.rules.isInClearancePhase &&
            !this.rules.snookerNominationLocked))
      ) {
        this.rules.autoDetectSnookerNomination(
          this.physics.balls,
          strike.aimAzimuthRad,
          exactPred.firstTargetBallId
        );
      }
      this.rules.autoUpdateCalledPocketFromAim(
        this.physics.balls,
        strike.aimAzimuthRad,
        exactPred.targetBallPath,
        exactPred.firstTargetBallId
      );
    }

    const res = this.physics.executeStrike(strike, this.activeCue);
    this.camCtrl.notifyShotStarted();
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
    const prevPlayer = this.rules.currentPlayer;
    const shooterName = this.rules.playerNames[prevPlayer];
    const postBalls = cloneBalls(this.physics.balls);
    const events = [...this.physics.currentShotEvents];
    const outcome = this.rules.evaluateCompletedShot(this.preShotBallsBackup, postBalls, events);
    if (outcome.frameWinnerIndex !== null) {
      this.lastFrameWinnerIdx = outcome.frameWinnerIndex;
    }

    this.physics.setBalls(postBalls);

    if (this.activeStrikeRecordMeta) {
      const shotDuration = Math.max(0.1, this.physics.simTime);
      const diag = this.buildShotRefereeDiagnostics(
        this.activeStrikeRecordMeta.strike.cueBallId,
        this.preShotBallsBackup,
        postBalls,
        events,
        shotDuration,
        outcome.isFoul,
        outcome.foulReasonZh,
        this.activeStrikeRecordMeta.isMiscue
      );
      const rec: ShotRecord = {
        shotNumber: this.shotHistory.length + 1,
        playerName: shooterName,
        discipline: this.discipline,
        strike: this.activeStrikeRecordMeta.strike,
        cueSpec: { ...this.activeCue },
        preShotBalls: cloneBalls(this.preShotBallsBackup),
        postShotBalls: cloneBalls(postBalls),
        events,
        cueBallRibbon: [...this.physics.currentCueBallRibbon],
        replayFrames: [...this.physics.currentReplayFrames],
        duration: shotDuration,
        squirtAngleDeg: this.activeStrikeRecordMeta.squirtDeg,
        initialBallSpeedMs: this.activeStrikeRecordMeta.initSpeed,
        initialSpinRpm: this.activeStrikeRecordMeta.initRpm,
        isMiscue: this.activeStrikeRecordMeta.isMiscue,
        summaryText: outcome.bannerTitleZh,
        isFoul: outcome.isFoul,
        foulReasonZh: outcome.foulReasonZh ?? (outcome.isFoul ? outcome.bannerTitleZh : null),
        foulTimeSec: diag.foulTimeSec,
        foulPos: diag.foulPos,
        foulBallId: diag.foulBallId,
        refereeAuditZh: diag.refereeAuditZh,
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
    this.aiCuePose.active = false;
    this.aimPredictionDirty = true;

    if (outcome.frameOver) {
      this.scheduleContinuousRoomNextFrame(
        outcome.bannerTitleZh,
        outcome.bannerDetailZh,
        outcome.isFoul
      );
      return;
    }

    if (outcome.bannerTitleZh) {
      this.hud.showBanner(
        outcome.bannerTitleZh,
        outcome.isFoul ? outcome.bannerDetailZh : '',
        outcome.isFoul ? 2500 : 1550,
        outcome.isFoul
      );
    }

    const playerSwitched = prevPlayer !== this.rules.currentPlayer;
    const nextIsAi = this.isCurrentTurnAI();

    if (nextIsAi) {
      this.activeFoulDecisions = [];
      this.hud.clearNonBlockingFoulChoices();
      if (
        outcome.isFoul &&
        outcome.isSnookeredAfterFoul &&
        this.rules.config.snookerFreeBall &&
        outcome.foulDecisions?.some((d) => d.id === 'free_ball')
      ) {
        this.rules.applySnookerFoulDecision('free_ball', this.physics.balls);
      }
      // Opponent AI's turn: smoothly transition player into 360° rotatable/walkable Spectator Free Camera!
      this.camCtrl.resetSpinAndElevation();
      this.camCtrl.enterSpectatorFreeView(this.table);
      this.inAiSpectatorCam = true;
      this.maybeScheduleAITurn();
    } else {
      // Non-blocking ShootersPool Foul Keystrip: default straight into Play-On aiming control!
      if (outcome.foulDecisions && outcome.foulDecisions.length > 0) {
        this.activeFoulDecisions = outcome.foulDecisions;
        this.hud.showNonBlockingFoulChoices(outcome.foulDecisions);
      } else {
        this.activeFoulDecisions = [];
        this.hud.clearNonBlockingFoulChoices();
      }
      // Human turn: capture exact current camera pose & unify sightline azimuth from t=0!
      const isTurnSwitch = playerSwitched || this.inAiSpectatorCam;
      this.camCtrl.capturePreTransitionCamera();
      if (this.inAiSpectatorCam || this.camCtrl.posture !== 'stance') {
        this.inAiSpectatorCam = false;
        this.camCtrl.setPosture('stance', false);
      }
      this.camCtrl.resetSpinAndElevation();
      const suggestedAz = this.computeSuggestedNextAimAzimuth();
      this.camCtrl.beginPostShotCameraGlide(
        this.physics.balls,
        this.rules.activeCueBallId,
        suggestedAz,
        isTurnSwitch
      );
      this.rules.autoUpdateCalledPocketFromAim(this.physics.balls, this.camCtrl.aimAzimuthRad);
    }
    this.resetShotClock();
    void this.lastStrokeTelemetry;
  }

  private handleShotClockExpired(): void {
    const prevPlayer = this.rules.currentPlayer;
    const outcome = this.rules.evaluateTimeoutFoul(this.physics.balls);
    if (outcome.frameWinnerIndex !== null) {
      this.lastFrameWinnerIdx = outcome.frameWinnerIndex;
    }
    this.camCtrl.isStrokingMode = false;
    this.camCtrl.pullBackMeters = 0;
    this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);
    this.aimPredictionDirty = true;

    if (outcome.frameOver) {
      this.scheduleContinuousRoomNextFrame(
        outcome.bannerTitleZh,
        outcome.bannerDetailZh,
        true
      );
      return;
    }

    if (outcome.bannerTitleZh) {
      this.hud.showBanner(outcome.bannerTitleZh, outcome.bannerDetailZh, 2600, true);
    }

    const playerSwitched = prevPlayer !== this.rules.currentPlayer;
    if (this.isCurrentTurnAI()) {
      this.activeFoulDecisions = [];
      this.hud.clearNonBlockingFoulChoices();
      this.camCtrl.resetSpinAndElevation();
      this.camCtrl.enterSpectatorFreeView(this.table);
      this.inAiSpectatorCam = true;
      this.maybeScheduleAITurn();
    } else {
      if (outcome.foulDecisions && outcome.foulDecisions.length > 0) {
        this.activeFoulDecisions = outcome.foulDecisions;
        this.hud.showNonBlockingFoulChoices(outcome.foulDecisions);
      }
      if (playerSwitched) {
        this.camCtrl.capturePreTransitionCamera();
        this.camCtrl.resetSpinAndElevation();
        const suggestedAz = this.computeSuggestedNextAimAzimuth();
        this.camCtrl.beginPostShotCameraGlide(
          this.physics.balls,
          this.rules.activeCueBallId,
          suggestedAz,
          true
        );
      }
    }
    this.resetShotClock();
  }

  private maybeScheduleAITurn(): void {
    if (!this.isCurrentTurnAI()) {
      return;
    }
    this.isAiThinkingOrAnimating = true;
    this.inAiSpectatorCam = true;
    this.camCtrl.enterSpectatorFreeView(this.table);
    const token = ++this.aiTurnToken;
    const activeSeat = this.activeRoom.seats[this.rules.currentPlayer];
    const seatAiTier = activeSeat.aiDifficulty;

    this.aiTurnTimer = window.setTimeout(() => {
      if (token !== this.aiTurnToken || !this.isCurrentTurnAI()) {
        return;
      }

      const plan = TacticalBilliardAI.planShot(
        this.physics.balls,
        this.rules,
        this.table,
        this.conditions,
        this.activeCue,
        seatAiTier
      );

      if (plan.selectedCueBallId !== undefined) {
        this.rules.activeCueBallId = plan.selectedCueBallId;
      }
      if (plan.placedCueBallPos && this.rules.ballInHand) {
        const cb = this.physics.balls.find((b) => b.id === this.rules.activeCueBallId);
        if (cb) {
          cb.pos.x = plan.placedCueBallPos.x;
          cb.pos.z = plan.placedCueBallPos.z;
          cb.pos.y = cb.radius;
        }
      }
      if (plan.nominatedColorId !== undefined) {
        this.rules.nominateSnookerColor(plan.nominatedColorId, this.physics.balls);
      }
      if (plan.calledPocketIndex !== undefined) {
        this.rules.selectCalledPocket(plan.calledPocketIndex);
      }

      this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);

      const cb = this.physics.balls.find(
        (b) => b.id === this.rules.activeCueBallId && b.phase !== 'potted'
      );
      const minClearDeg = cb
        ? this.camCtrl.computeMinimumClearanceElevation(
            cb,
            this.physics.balls,
            this.table,
            plan.strike.aimAzimuthRad,
            plan.strike.tipOffsetX,
            plan.strike.tipOffsetY
          )
        : 0;
      const visElevDeg = Math.max(minClearDeg, plan.strike.elevationDeg);
      const effectiveStrike: StrikeInput = {
        ...plan.strike,
        elevationDeg: visElevDeg,
      };

      this.aiCuePose = {
        active: true,
        aimAzimuthRad: effectiveStrike.aimAzimuthRad,
        elevationDeg: visElevDeg,
        tipOffsetX: effectiveStrike.tipOffsetX,
        tipOffsetY: effectiveStrike.tipOffsetY,
        pullBackMeters: 0,
      };

      let t = 0;
      const pullAmp = Math.min(0.26, 0.06 + effectiveStrike.cueSpeedMs * 0.022);
      const stepAnim = () => {
        if (token !== this.aiTurnToken || !this.isCurrentTurnAI()) {
          this.aiCuePose.active = false;
          return;
        }
        t += 0.016;
        if (t < 0.48) {
          this.aiCuePose.pullBackMeters = Math.sin((t / 0.48) * Math.PI * 0.5) * pullAmp;
          requestAnimationFrame(stepAnim);
        } else if (t < 0.6) {
          const u = (t - 0.48) / 0.12;
          this.aiCuePose.pullBackMeters = (1 - u * u) * pullAmp;
          requestAnimationFrame(stepAnim);
        } else {
          this.aiCuePose.pullBackMeters = 0;
          this.aiCuePose.active = false;
          this.fireLiveShot(effectiveStrike.cueSpeedMs, 0, effectiveStrike);
        }
      };
      requestAnimationFrame(stepAnim);
    }, 650);
  }

  private computeSuggestedNextAimAzimuth(): number {
    const cb = this.physics.balls.find(
      (b) => b.id === this.rules.activeCueBallId && b.phase !== 'potted'
    );
    if (!cb) return this.camCtrl.aimAzimuthRad;
    if (this.rules.isBreakShot) {
      return Math.atan2(0 - cb.pos.z, this.table.footSpotX - cb.pos.x);
    }

    if (
      (this.discipline === 'snooker15' || this.discipline === 'snooker6') &&
      !this.rules.isRulelessMode() &&
      !this.rules.snookerOnRed &&
      !this.rules.isInClearancePhase &&
      !this.rules.snookerNominationLocked
    ) {
      // After potting a red, scan ALL 6 active colours (not a stale previous nomination!) and pick the nearest playable one
      const colors = this.physics.balls.filter(
        (x) => x.spec.group === 'color' && x.phase !== 'potted' && x.phase !== 'off_table'
      );
      let nearestCol: BallState | null = null;
      let nearestD = Infinity;
      for (const c of colors) {
        const d = Math.hypot(c.pos.x - cb.pos.x, c.pos.z - cb.pos.z);
        if (d < nearestD) {
          nearestD = d;
          nearestCol = c;
        }
      }
      if (nearestCol) {
        this.rules.nominatedColorId = nearestCol.id;
        return Math.atan2(nearestCol.pos.z - cb.pos.z, nearestCol.pos.x - cb.pos.x);
      }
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
      return Math.atan2(bestTarget.pos.z - cb.pos.z, bestTarget.pos.x - cb.pos.x);
    }
    return this.camCtrl.aimAzimuthRad;
  }

  private autoAimAtNearestLegalTarget(): void {
    const az = this.computeSuggestedNextAimAzimuth();
    this.camCtrl.aimAzimuthRad = az;
    this.rules.autoDetectSnookerNomination(this.physics.balls, az);
    this.rules.autoUpdateCalledPocketFromAim(this.physics.balls, az);
    this.aimPredictionDirty = true;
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

    const isFull2DTableOnly =
      !this.replay.isReplaying &&
      !this.camCtrl.menuCinemaActive &&
      this.camCtrl.posture === 'overhead_2d';
    this.sceneMgr.setHallEnvironmentVisible(!isFull2DTableOnly);

    const hideLampForHighView =
      !this.replay.isReplaying &&
      !this.camCtrl.menuCinemaActive &&
      (this.camCtrl.posture === 'overhead_2d' ||
        this.camCtrl.isPanoramicOverview ||
        this.sceneMgr.camera.position.y > 1.42);
    this.sceneMgr.setOverheadLampVisible(!hideLampForHighView);

    // Modulate continuous rolling-cloth rumble audio!
    this.audio.updateRollingClothAudio(
      this.physics.balls,
      this.replay.isReplaying || this.hud.isMenuOpen() || !this.physics.isRunning()
    );

    document.body.classList.toggle('replay-active', this.replay.isReplaying);

    if (this.replay.isReplaying) {
      if (this.camCtrl.isPointerLocked) {
        this.camCtrl.releasePointerLock();
      }
      this.sceneMgr.ballRenderer.setGuidesVisible(false);
      const pan = this.camCtrl.getReplayKeyboardPan();
      if (pan.forward !== 0 || pan.right !== 0) {
        this.replay.panByKeyboard(
          this.sceneMgr.camera,
          pan.forward,
          pan.right,
          dt,
          this.table
        );
      }
      const frameBalls = this.replay.update(dt, this.sceneMgr.camera, this.table);
      const dueReplayAudio = this.replay.consumeDueAudioEvents();
      if (dueReplayAudio.length > 0) {
        this.playAudioForEvents(dueReplayAudio, this.replay.activeRecord?.cueSpec.tipHardness);
      }
      this.audio.updateReplayRollingClothAudio(frameBalls, this.replay.isPaused);
      if (frameBalls) {
        this.sceneMgr.ballRenderer.syncFromReplayFrame(frameBalls, this.table);
      }
      const activeRec = this.replay.activeRecord;
      if (activeRec?.isFoul && activeRec.foulPos) {
        const nearFoul =
          activeRec.foulTimeSec !== null &&
          activeRec.foulTimeSec !== undefined &&
          Math.abs(this.replay.currentTime - activeRec.foulTimeSec) <= 0.38;
        this.sceneMgr.ballRenderer.updateReplayFoulMarker(
          true,
          activeRec.foulPos,
          nearFoul,
          now * 0.001
        );
      } else {
        this.sceneMgr.ballRenderer.updateReplayFoulMarker(false, null, false, now * 0.001);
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
        this.rules.activeCueBallId,
        this.table
      );
      this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);
      this.sceneMgr.cueRenderer.root.visible = false;

      if (!this.physics.isRunning()) {
        this.handleShotSettled();
      }
    } else {
      const inCinemaMenu = this.camCtrl.menuCinemaActive;
      const isAiTurn = this.isCurrentTurnAI();
      const canAim = this.canHumanShootNow();

      // Advance live Shot Clock when active!
      if (
        this.shotClockRemaining !== null &&
        !inCinemaMenu &&
        !this.hud.isMenuOpen() &&
        !this.rules.frameOver
      ) {
        this.shotClockRemaining = Math.max(0, this.shotClockRemaining - dt);
        if (this.shotClockRemaining <= 0 && !isAiTurn) {
          this.handleShotClockExpired();
        }
      }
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
        if (isAiTurn) {
          this.sceneMgr.ballRenderer.setGuidesVisible(false);
          if (this.aiCuePose.active) {
            this.sceneMgr.cueRenderer.updatePose(
              cb.pos,
              cb.radius,
              this.aiCuePose.aimAzimuthRad,
              this.aiCuePose.elevationDeg,
              this.aiCuePose.tipOffsetX,
              this.aiCuePose.tipOffsetY,
              this.aiCuePose.pullBackMeters,
              true
            );
          } else {
            this.sceneMgr.cueRenderer.root.visible = false;
          }
        } else {
          const isOv2D = this.camCtrl.posture === 'overhead_2d';
          const hideDuringWalk = !isOv2D && this.camCtrl.isMidTurnWalk();
          this.sceneMgr.ballRenderer.setGuidesVisible(!hideDuringWalk);
          this.sceneMgr.cueRenderer.updatePose(
            cb.pos,
            cb.radius,
            this.camCtrl.aimAzimuthRad,
            this.camCtrl.effectiveElevationDeg,
            this.camCtrl.tipOffsetX,
            this.camCtrl.tipOffsetY,
            this.camCtrl.pullBackMeters,
            !this.camCtrl.isMovingBallKey && !hideDuringWalk
          );

          this.updateTacticalDesignationArrows(now * 0.001, isOv2D, !hideDuringWalk, cb);

          const anyAidActive =
            this.trainingAids.aimPreset !== 'off' &&
            (this.trainingAids.geometricAimLine ||
              this.trainingAids.ghostBall ||
              this.trainingAids.realDeflectedPath ||
              this.trainingAids.objectBallPath);

          const needSnookerTargetRollout =
            (this.discipline === 'snooker15' || this.discipline === 'snooker6') &&
            !this.rules.isRulelessMode() &&
            (this.rules.isFreeBallActive ||
              (!this.rules.snookerOnRed &&
                !this.rules.isInClearancePhase &&
                !this.rules.snookerNominationLocked));

          const livePull = this.camCtrl.isStrokingMode ? this.camCtrl.pullBackMeters : 0;
          if (Math.abs(livePull - this.lastPreviewStrokeMeters) > 0.012) {
            this.lastPreviewStrokeMeters = livePull;
            this.aimPredictionDirty = true;
          }
          if (Math.abs(this.camCtrl.effectiveElevationDeg - this.lastPreviewElevDeg) > 0.04) {
            this.lastPreviewElevDeg = this.camCtrl.effectiveElevationDeg;
            this.aimPredictionDirty = true;
          }

          const needCallPocketRollout = this.rules.isCallPocketRequiredNow(this.physics.balls);
          const throttleAutoGlide =
            hideDuringWalk ||
            (this.camCtrl.isAutoGlidingAzimuth() && now - this.lastAutoGlidePredictMs < 45);

          if (
            (anyAidActive || needSnookerTargetRollout || needCallPocketRollout) &&
            this.aimPredictionDirty &&
            !throttleAutoGlide
          ) {
            this.aimPredictionDirty = false;
            this.lastAutoGlidePredictMs = now;
            const previewSpeedMs =
              this.camCtrl.lockedSpeedCapMs > 0
                ? this.camCtrl.lockedSpeedCapMs
                : livePull > 0.015
                  ? Math.max(0.65, Math.min(6.2, (livePull / 0.3) * 4.8))
                  : 2.8;
            const pred = this.physics.predictAimTrajectory(
              {
                cueBallId: cb.id,
                aimAzimuthRad: this.camCtrl.aimAzimuthRad,
                elevationDeg: this.camCtrl.effectiveElevationDeg,
                tipOffsetX: this.camCtrl.tipOffsetX,
                tipOffsetY: this.camCtrl.tipOffsetY,
                cueSpeedMs: previewSpeedMs,
              },
              this.activeCue
            );
            if (needSnookerTargetRollout) {
              this.rules.autoDetectSnookerNomination(
                this.physics.balls,
                this.camCtrl.aimAzimuthRad,
                pred.firstTargetBallId
              );
            }
            this.rules.autoUpdateCalledPocketFromAim(
              this.physics.balls,
              this.camCtrl.aimAzimuthRad,
              pred.targetBallPath,
              pred.firstTargetBallId
            );
            if (anyAidActive) {
              this.sceneMgr.ballRenderer.updateTrainingGuides(
                cb.pos,
                this.camCtrl.aimAzimuthRad,
                pred,
                this.trainingAids,
                this.table
              );
            } else {
              this.sceneMgr.ballRenderer.updateTrainingGuides(null, 0, null, this.trainingAids);
            }
          } else {
            if (this.aimPredictionDirty && !throttleAutoGlide) {
              this.aimPredictionDirty = false;
              this.rules.autoUpdateCalledPocketFromAim(
                this.physics.balls,
                this.camCtrl.aimAzimuthRad
              );
            }
            if (!anyAidActive) {
              this.sceneMgr.ballRenderer.updateTrainingGuides(null, 0, null, this.trainingAids);
            }
          }
        }
      } else {
        this.sceneMgr.ballRenderer.setGuidesVisible(false);
        this.sceneMgr.cueRenderer.root.visible = false;
        this.sceneMgr.ballRenderer.updateDesignationIndicators({
          timeSec: now * 0.001,
          isOverhead2D: false,
          visible: false,
          designatedBall: null,
          cueBallPos: null,
          designatedPocket: null,
          hoverTarget: null,
        });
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

  private updateTacticalDesignationArrows(
    timeSec: number,
    isOv2D: boolean,
    visible: boolean,
    cb: BallState
  ): void {
    if (!visible) {
      this.sceneMgr.ballRenderer.updateDesignationIndicators({
        timeSec,
        isOverhead2D: isOv2D,
        visible: false,
        designatedBall: null,
        cueBallPos: null,
        designatedPocket: null,
        hoverTarget: null,
      });
      return;
    }

    const isSnk = this.discipline === 'snooker15' || this.discipline === 'snooker6';
    let targetBallId: number | null = null;
    if (isSnk && !this.rules.isRulelessMode()) {
      if (this.rules.isFreeBallActive && this.rules.nominatedFreeBallId !== null) {
        targetBallId = this.rules.nominatedFreeBallId;
      } else if (!this.rules.snookerOnRed && !this.rules.isInClearancePhase) {
        targetBallId = this.rules.nominatedColorId;
      } else if (this.rules.isInClearancePhase) {
        targetBallId = this.rules.getLegalTargetBallIds(this.physics.balls)[0] ?? null;
      } else if (this.userDesignatedBallId !== null) {
        targetBallId = this.userDesignatedBallId;
      }
    } else if (this.userDesignatedBallId !== null) {
      targetBallId = this.userDesignatedBallId;
    }

    const tb =
      targetBallId !== null
        ? this.physics.balls.find(
            (b) => b.id === targetBallId && b.phase !== 'potted' && b.phase !== 'off_table'
          ) ?? null
        : null;

    const showPocket =
      this.table.hasPockets &&
      !isSnk &&
      this.rules.calledPocketIndex !== null &&
      (isOv2D ||
        this.rules.calledPocketLocked ||
        this.rules.isCallPocketRequiredNow(this.physics.balls));
    const pk =
      showPocket && this.rules.calledPocketIndex !== null
        ? this.table.pockets[this.rules.calledPocketIndex] ?? null
        : null;

    this.sceneMgr.ballRenderer.updateDesignationIndicators({
      timeSec,
      isOverhead2D: isOv2D,
      visible: Boolean(tb || pk || (isOv2D && this.overheadHoverTarget)),
      designatedBall: tb
        ? {
            x: tb.pos.x,
            y: tb.pos.y,
            z: tb.pos.z,
            radius: tb.radius,
            colorHex: tb.spec.primaryColor,
          }
        : null,
      cueBallPos: { x: cb.pos.x, z: cb.pos.z },
      designatedPocket: pk
        ? { x: pk.fallCenterX, z: pk.fallCenterZ, radius: pk.fallRadius }
        : null,
      hoverTarget: this.overheadHoverTarget,
    });
  }

  private updateLiveHudFrame(nowMs: number, squirtDeg: number): void {
    const showSpinContext =
      this.camCtrl.isAdjustingSpin || nowMs - this.camCtrl.lastSpinEditTime < 750;
    const showBridgeContext =
      this.camCtrl.isAdjustingBridge || nowMs - this.camCtrl.lastBridgeEditTime < 750;

    this.hud.syncLiveHUD({
      fps: this.smoothedFps,
      balls: this.physics.balls,
      tipOffsetX: this.camCtrl.tipOffsetX,
      tipOffsetY: this.camCtrl.tipOffsetY,
      effectiveElevDeg: this.camCtrl.effectiveElevationDeg,
      bridgeDistanceM: this.camCtrl.bridgeDistanceM,
      squirtDeg,
      pullBackMeters: this.camCtrl.pullBackMeters,
      isStroking: this.camCtrl.isStrokingMode || this.camCtrl.isAnimatingStrike(),
      showSpinContext,
      showBridgeContext,
      isHoldingHelp: this.camCtrl.isHoldingHelp || this.camCtrl.isHelpPinned,
      isPointerLocked: this.camCtrl.isPointerLocked,
      isOverhead2D: this.camCtrl.posture === 'overhead_2d',
      shotClockRemainingSec: this.shotClockRemaining,
    });
  }

  private playAudioForEvents(
    events: typeof this.physics.currentShotEvents,
    tipOverride?: TipHardness
  ): void {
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
      tipOverride ?? this.activeCue.tipHardness
    );
  }

  private syncHudSnapshot(): void {
    this.hud.bindStateSnapshot({
      rooms: this.rooms,
      activeRoom: this.activeRoom,
      discipline: this.discipline,
      mode: this.mode,
      aiDifficulty: this.aiDifficulty,
      rules: this.rules,
      balls: this.physics.balls,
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

  private formatBallAuditNameZh(ballId: number, refBalls: BallState[]): string {
    if (this.discipline === 'snooker15' || this.discipline === 'snooker6') {
      return ballId === 0 ? '母球' : this.rules.getSnookerBallNameZh(ballId);
    }
    if (this.discipline === 'carom3' || this.discipline === 'carom1') {
      return ballId === 0 ? '白母球' : ballId === 1 ? '黄母球' : '红球';
    }
    if (this.discipline === 'pyramid') {
      return ballId === 0 ? '红母球' : `#${ballId}白球`;
    }
    if (ballId === 0) return '母球';
    if (ballId === 8 && (this.discipline === 'heyball' || this.discipline === 'american8')) {
      return '#8黑八';
    }
    const b = refBalls.find((x) => x.id === ballId);
    if (b && (this.discipline === 'heyball' || this.discipline === 'american8')) {
      const gTag = b.spec.group === 'solids' ? '全色' : b.spec.group === 'stripes' ? '花色' : '';
      return `#${ballId}${gTag}`;
    }
    return `#${ballId}号球`;
  }

  private buildShotRefereeDiagnostics(
    cueBallId: number,
    preBalls: BallState[],
    postBalls: BallState[],
    events: typeof this.physics.currentShotEvents,
    durationSec: number,
    isFoul: boolean,
    foulReasonZh: string | null,
    isMiscue: boolean
  ): {
    foulTimeSec: number | null;
    foulPos: { x: number; y: number; z: number } | null;
    foulBallId: number | null;
    refereeAuditZh: string;
  } {
    const pocketNames = ['左上袋', '中上袋', '右上袋', '左下袋', '中下袋', '右下袋'];
    const firstHitEv = events.find(
      (e) => e.type === 'ball_ball' && (e.ballA === cueBallId || e.ballB === cueBallId)
    );
    const firstHitId = firstHitEv
      ? firstHitEv.ballA === cueBallId
        ? (firstHitEv.ballB ?? null)
        : firstHitEv.ballA
      : null;

    const firstHitSegment =
      firstHitEv && firstHitId !== null
        ? `首碰：${this.formatBallAuditNameZh(firstHitId, preBalls)} (${firstHitEv.time.toFixed(2)}s)`
        : '首碰：无';

    const postContactRailEvents = firstHitEv
      ? events.filter(
          (e) =>
            (e.type === 'ball_cushion' || e.type === 'ball_jaw') &&
            e.time >= firstHitEv.time - 1e-6
        )
      : events.filter((e) => e.type === 'ball_cushion' || e.type === 'ball_jaw');
    const railSegment = firstHitEv
      ? `碰后吃库：${postContactRailEvents.length}次`
      : `吃库：${postContactRailEvents.length}次`;

    const potEvents = events.filter((e) => e.type === 'ball_potted');
    const potSegment =
      potEvents.length > 0
        ? `落袋：${potEvents
            .map((p) => {
              const pName =
                p.pocketIndex !== undefined ? pocketNames[p.pocketIndex] ?? '袋口' : '袋口';
              return `${this.formatBallAuditNameZh(p.ballA, preBalls)}(${pName})`;
            })
            .join('、')}`
        : '落袋：无';

    const refereeAuditZh = `${firstHitSegment} · ${railSegment} · ${potSegment}`;

    if (!isFoul) {
      return {
        foulTimeSec: null,
        foulPos: null,
        foulBallId: null,
        refereeAuditZh,
      };
    }

    const reason = foulReasonZh ?? '';

    // 1. Miscue at strike moment
    const miscueEv = events.find((e) => e.type === 'miscue');
    if (isMiscue || (miscueEv && reason.includes('滑杆'))) {
      const cbPre = preBalls.find((b) => b.id === cueBallId);
      return {
        foulTimeSec: miscueEv ? miscueEv.time : 0,
        foulPos: miscueEv ? { ...miscueEv.pos } : cbPre ? { ...cbPre.pos } : null,
        foulBallId: cueBallId,
        refereeAuditZh,
      };
    }

    // 2. Cue ball scratch into pocket
    const scratchEv = potEvents.find((e) => e.ballA === cueBallId);
    if (scratchEv && (reason.includes('洗袋') || reason.includes('母球落袋'))) {
      return {
        foulTimeSec: scratchEv.time,
        foulPos: { ...scratchEv.pos },
        foulBallId: cueBallId,
        refereeAuditZh,
      };
    }

    // 3. Ball jumped off table
    const offEv = events.find((e) => e.type === 'ball_off_table');
    if (offEv && (reason.includes('飞出') || reason.includes('跳出') || reason.includes('出界'))) {
      return {
        foulTimeSec: offEv.time,
        foulPos: { ...offEv.pos },
        foulBallId: offEv.ballA,
        refereeAuditZh,
      };
    }

    // 4. Illegal object-ball pot (wrong pocket / 8-ball early pot / wrong Snooker colour pot)
    const illegalPotEv =
      potEvents.find((e) => e.ballA === 8 && reason.includes('黑八')) ??
      potEvents.find((e) => e.ballA !== cueBallId);
    if (
      illegalPotEv &&
      (reason.includes('落袋') || reason.includes('指定袋') || reason.includes('黑八违规'))
    ) {
      return {
        foulTimeSec: illegalPotEv.time,
        foulPos: { ...illegalPotEv.pos },
        foulBallId: illegalPotEv.ballA,
        refereeAuditZh,
      };
    }

    // 5. Wrong first ball contacted
    if (
      firstHitEv &&
      firstHitId !== null &&
      (reason.includes('首碰') || reason.includes('误碰') || reason.includes('先击打'))
    ) {
      const hitBallPre = preBalls.find((b) => b.id === firstHitId);
      return {
        foulTimeSec: firstHitEv.time,
        foulPos: hitBallPre ? { ...hitBallPre.pos } : { ...firstHitEv.pos },
        foulBallId: firstHitId,
        refereeAuditZh,
      };
    }

    // 6. Empty shot (no contact) or insufficient post-contact rails: highlight final cue-ball stop position
    const cbPost =
      postBalls.find((b) => b.id === cueBallId) ?? preBalls.find((b) => b.id === cueBallId);
    return {
      foulTimeSec: Math.max(0, durationSec - 0.04),
      foulPos: cbPost ? { ...cbPost.pos } : firstHitEv ? { ...firstHitEv.pos } : null,
      foulBallId: cueBallId,
      refereeAuditZh,
    };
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
          savedActiveAimAids: this.savedActiveAimAids,
          cueCase: this.cueCase,
          rooms: this.rooms,
          activeRoomId: this.activeRoom.roomId,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadPersistedPrefs(): void {
    try {
      const currentRaw = localStorage.getItem(STORAGE_KEY);
      const isMigratingV7 = !currentRaw;
      const raw = currentRaw ?? localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.ergonomics) {
        Object.assign(this.ergonomics, parsed.ergonomics);
        if (isMigratingV7 || parsed.ergonomics.chinHeightCm === 11) {
          this.ergonomics.strokePowerCurveGamma = DEFAULT_CAMERA_ERGONOMICS.strokePowerCurveGamma;
          this.ergonomics.chinHeightCm = DEFAULT_CAMERA_ERGONOMICS.chinHeightCm;
        }
        if (this.ergonomics.chinHeightCm < 4.5) {
          this.ergonomics.chinHeightCm = 4.5;
        }
      }
      if (parsed.trainingAids) {
        Object.assign(this.trainingAids, parsed.trainingAids);
        if (this.trainingAids.aimPreset !== 'off') {
          this.savedActiveAimAids = { ...this.trainingAids };
        }
      }
      if (parsed.savedActiveAimAids && parsed.savedActiveAimAids.aimPreset !== 'off') {
        this.savedActiveAimAids = { ...DEFAULT_TRAINING_AIDS, ...parsed.savedActiveAimAids };
      }
      if (Array.isArray(parsed.cueCase) && parsed.cueCase.length === 4) {
        this.cueCase = parsed.cueCase as [CueSpec, CueSpec, CueSpec, CueSpec];
      }
      if (Array.isArray(parsed.rooms) && parsed.rooms.length >= 1) {
        this.rooms = (parsed.rooms as BilliardRoomConfig[]).map((r) => {
          const copy = cloneRoomConfig(r);
          for (const seat of copy.seats) {
            if (seat.occupantType === 'local_human') {
              seat.playerName = sanitizePlayerDisplayName(seat.playerName, seat.seatIndex);
            }
          }
          return copy;
        });
        const found = this.rooms.find((r) => r.roomId === parsed.activeRoomId);
        this.activeRoom = cloneRoomConfig(found ?? this.rooms[0]);
      }
      if (isMigratingV7) {
        this.persistPrefs();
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
