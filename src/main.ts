import './ui/styles.css';
import { TacticalBilliardAI } from './ai/tacticalAI';
import { BilliardAcousticSynth } from './audio/acousticSynth';
import {
  ErgonomicCameraController,
  PlayerPosture,
  StrokeTelemetry,
} from './camera/ergonomicCamera';
import {
  DEFAULT_CAMERA_ERGONOMICS,
  DEFAULT_POWER_PRESETS,
  DEFAULT_TRAINING_AIDS,
  getDefaultCueForDiscipline,
  getDefaultRulesForDiscipline,
  getDefaultTableConditions,
} from './core/equipment';
import { buildTableBlueprint } from './core/tables';
import {
  AIDifficulty,
  BallState,
  CameraErgonomicsConfig,
  CueSpec,
  CustomRuleConfig,
  DisciplineId,
  GameMode,
  PowerPreset,
  QualityPresetId,
  ShotRecord,
  StrikeInput,
  TableBlueprint,
  TableConditionSpec,
  TrainingAidsConfig,
} from './core/types';
import { BilliardPhysicsEngine, cloneBalls } from './physics/engine';
import { SceneManager } from './render/sceneManager';
import { ReplayCameraMode, ShotReplaySystem } from './replay/replaySystem';
import { PRO_DRILLS, TrainingDrill } from './rules/drills';
import { CueSportRuleEngine } from './rules/ruleEngine';
import { DISCIPLINE_META, StudioHUDController } from './ui/hudController';

const STORAGE_KEY = 'purecue_user_prefs_v1';

export class PureCueApplication {
  public discipline: DisciplineId = 'heyball';
  public mode: GameMode = 'vs_ai';
  public aiDifficulty: AIDifficulty = 'semipro';

  public table: TableBlueprint;
  public conditions: TableConditionSpec;
  public cue: CueSpec;
  public ergonomics: CameraErgonomicsConfig;
  public trainingAids: TrainingAidsConfig;
  public presets: PowerPreset[];
  public activePresetIdx = 3; // Default 4档 (3.05 m/s)

  public physics: BilliardPhysicsEngine;
  public rules: CueSportRuleEngine;
  public sceneMgr: SceneManager;
  public audio: BilliardAcousticSynth;
  public camCtrl: ErgonomicCameraController;
  public replay: ShotReplaySystem;
  public hud: StudioHUDController;

  public shotHistory: ShotRecord[] = [];
  private preShotBallsBackup: BallState[] = [];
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

  constructor() {
    this.ergonomics = { ...DEFAULT_CAMERA_ERGONOMICS };
    this.trainingAids = { ...DEFAULT_TRAINING_AIDS };
    this.presets = DEFAULT_POWER_PRESETS.map((p) => ({ ...p }));
    this.loadPersistedPrefs();

    this.conditions = getDefaultTableConditions(this.discipline);
    this.table = buildTableBlueprint(this.discipline, this.conditions.pocketTightnessDeltaM);
    this.cue = getDefaultCueForDiscipline(this.discipline);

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
        onRetryLastShot: () => this.retryLastShot(),
        onCycleCueBall: () => this.cycleSelectableCueBall(),
        onToggleReplay: () => {
          if (this.replay.isReplaying) this.replay.stopReplay();
          else if (this.shotHistory.length > 0) {
            this.replay.startReplay(this.shotHistory[this.shotHistory.length - 1]);
          }
        },
        onSelectPowerPresetIndex: (idx) => this.selectPowerPreset(idx),
        onAimOrSpinChanged: () => {
          this.aimPredictionDirty = true;
          this.rules.autoDetectSnookerNomination(this.physics.balls, this.camCtrl.aimAzimuthRad);
        },
      }
    );

    // Wire 3D canvas ball-in-hand & sandbox dragging
    const canvasEl = this.sceneMgr.renderer.domElement;
    canvasEl.addEventListener('mousedown', (e) => {
      this.audio.unlock();
      if (e.button === 0 && this.canHumanShootNow()) {
        const grabbed = this.camCtrl.tryHandleBallDragPointerDown(
          e.clientX,
          e.clientY,
          this.physics.balls,
          this.rules.activeCueBallId,
          this.table,
          this.rules.ballInHand
        );
        if (grabbed) {
          this.sceneMgr.ballRenderer.syncFromPhysics(
            this.physics.balls,
            this.table,
            this.rules.ballInHand ? this.rules.activeCueBallId : false
          );
          this.aimPredictionDirty = true;
        }
      }
      // Replay free-orbit mouse dragging
      if (this.replay.isReplaying && this.replay.cameraMode === 'free_orbit') {
        const startX = e.clientX;
        const startY = e.clientY;
        const baseAz = this.replay.orbitAzimuth;
        const baseEl = this.replay.orbitElevation;
        const onMove = (me: MouseEvent) => {
          this.replay.orbitAzimuth = baseAz + (me.clientX - startX) * 0.006;
          this.replay.orbitElevation = Math.max(
            0.12,
            Math.min(1.42, baseEl + (me.clientY - startY) * 0.005)
          );
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.camCtrl.isDraggingBall()) {
        this.camCtrl.handleBallDragPointerMove(
          e.clientX,
          e.clientY,
          this.physics.balls,
          this.table,
          this.rules.ballInHand
        );
        this.sceneMgr.ballRenderer.syncFromPhysics(
          this.physics.balls,
          this.table,
          this.rules.ballInHand ? this.rules.activeCueBallId : false
        );
        this.aimPredictionDirty = true;
      }
    });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'KeyB' && !e.repeat && (this.mode === 'practice' || this.mode === 'drill')) {
        this.toggleSandboxDrag();
      }
    });

    this.hud = new StudioHUDController(hudRoot, {
      onStartNewMatch: (d, m, ai) => this.startNewMatch(d, m, ai),
      onStartDrill: (drill) => this.startTrainingDrill(drill),
      onUpdateCue: (newCue) => {
        this.cue = newCue;
        this.sceneMgr.cueRenderer.rebuildCueMesh(this.cue);
        this.aimPredictionDirty = true;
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
      onUpdateQuality: (q) => {
        this.sceneMgr.applyQualityPreset(q);
        this.syncHudSnapshot();
      },
      onUpdateVolume: (v) => {
        this.audio.setVolume(v);
        this.syncHudSnapshot();
      },
      onSetSpinAndElevation: (tx, ty, elev) => {
        this.camCtrl.tipOffsetX = tx;
        this.camCtrl.tipOffsetY = ty;
        this.camCtrl.userElevationDeg = elev;
        this.aimPredictionDirty = true;
      },
      onSelectPowerPreset: (idx) => this.selectPowerPreset(idx),
      onSetExactSpeed: (spd) => {
        this.camCtrl.selectedSpeedMs = spd;
        this.aimPredictionDirty = true;
      },
      onSaveCurrentToPreset: (idx) => {
        const p = this.presets[idx];
        if (!p) return;
        p.cueSpeedMs = this.camCtrl.selectedSpeedMs;
        p.savedTipOffsetX = this.camCtrl.tipOffsetX;
        p.savedTipOffsetY = this.camCtrl.tipOffsetY;
        p.savedElevationDeg = this.camCtrl.userElevationDeg;
        this.persistPrefs();
        this.syncHudSnapshot();
      },
      onTriggerPresetStrike: () => {
        if (this.canHumanShootNow()) {
          this.camCtrl.triggerAnimatedPresetStrike(this.camCtrl.selectedSpeedMs);
        }
      },
      onManualTrackStrokeStart: () => {
        if (this.canHumanShootNow()) this.camCtrl.beginManualStroke();
      },
      onManualTrackStrokeDelta: (dy) => {
        if (this.canHumanShootNow()) this.camCtrl.feedManualStrokeDelta(dy, 0);
      },
      onManualTrackStrokeEnd: () => {
        this.camCtrl.isStrokingMode = false;
      },
      onSetPosture: (p) => this.camCtrl.setPosture(p),
      onToggleZoom: () => {
        this.camCtrl.isOpticalZoomed = !this.camCtrl.isOpticalZoomed;
      },
      onChalkCue: () => this.chalkActiveCue(),
      onRetryLastShot: () => this.retryLastShot(),
      onToggleSandboxDrag: () => this.toggleSandboxDrag(),
      onSavePositionBookmark: () => {
        this.bookmarkedBalls = cloneBalls(this.physics.balls);
        this.hud.showBanner('已保存球型快照', '随时可点击“读取快照”恢复此残局反复演练');
      },
      onLoadPositionBookmark: () => {
        if (!this.bookmarkedBalls || this.physics.isRunning()) return;
        this.physics.setBalls(this.bookmarkedBalls);
        this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);
        this.aimPredictionDirty = true;
        this.hud.showBanner('已恢复保存的球型快照', '可尝试不同打点与球速对比走位路线');
      },
      onCycleCueBall: () => this.cycleSelectableCueBall(),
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
          this.sceneMgr.ballRenderer.rebuildForBalls(this.physics.balls, this.discipline);
          this.sceneMgr.ballRenderer.setPostShotRibbon([], false);
          this.autoAimAtNearestLegalTarget();
          this.maybeScheduleAITurn();
        }
      },
      onOpenReplay: (shotIdx) => {
        if (this.shotHistory.length === 0) {
          this.hud.showBanner('暂无回放记录', '完成至少一杆击球后即可随时开启 120Hz 多机位慢动作回放');
          return;
        }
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

    this.startNewMatch('heyball', 'vs_ai', 'semipro');
    this.exposeAutomationAPI();
    this.animate();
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
    this.camCtrl.sandboxDragEnabled = false;

    this.discipline = discipline;
    this.mode = mode;
    this.aiDifficulty = aiDifficulty;

    this.conditions = getDefaultTableConditions(discipline);
    this.table = buildTableBlueprint(discipline, this.conditions.pocketTightnessDeltaM);
    this.cue = getDefaultCueForDiscipline(discipline);

    this.rules = new CueSportRuleEngine(
      discipline,
      mode,
      getDefaultRulesForDiscipline(discipline),
      this.table
    );
    this.rules.playerNames =
      mode === 'vs_ai'
        ? ['玩家 (邹卓恒)', `AI (${aiDifficulty.toUpperCase()})`]
        : mode === 'hotseat_2p'
          ? ['选手 1', '选手 2']
          : ['单人训练 (邹卓恒)', '训练台'];

    const openingBalls = this.rules.startNewFrame(0);
    this.physics.setTableAndConditions(this.table, this.conditions);
    this.physics.setBalls(openingBalls);
    this.preShotBallsBackup = cloneBalls(openingBalls);
    this.shotHistory = [];

    this.sceneMgr.rebuildTableAndHall(
      this.table,
      this.conditions.clothColor,
      discipline,
      this.conditions.hallTheme
    );
    this.sceneMgr.ballRenderer.rebuildForBalls(this.physics.balls, discipline);
    this.sceneMgr.ballRenderer.setPostShotRibbon([], false);
    this.sceneMgr.cueRenderer.rebuildCueMesh(this.cue);
    this.audio.setHallAcoustics(this.conditions.hallTheme);

    this.camCtrl.setPosture('stance');
    this.camCtrl.resetSpinAndElevation();
    this.selectPowerPreset(discipline === 'carom3' ? 4 : rulesIsBreakDefaultPreset(discipline));
    this.autoAimAtNearestLegalTarget();

    this.syncHudSnapshot();
    this.hud.showBanner(
      `${DISCIPLINE_META[discipline].titleZh}`,
      mode === 'practice'
        ? '自由练球已开启：按 B 可任意摆球，按 R 可无限重打上一杆，按 H 查看全部键位'
        : '按住鼠标左键拖动瞄准，Shift 精密微调，Space 站立/趴杆切换，按住 S 拉杆或按 Enter 击球'
    );
  }

  public startTrainingDrill(drill: TrainingDrill): void {
    const savedTheme = this.conditions.hallTheme;
    const savedCustomCue = this.cue.id === 'custom' ? { ...this.cue } : null;
    this.startNewMatch(drill.discipline, 'drill', this.aiDifficulty);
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
    if (savedCustomCue) {
      this.cue = savedCustomCue;
      this.sceneMgr.cueRenderer.rebuildCueMesh(this.cue);
    }
    const balls = drill.buildBalls();
    this.rules.isBreakShot = false;
    this.rules.ballInHand = false;
    this.physics.setBalls(balls);
    this.preShotBallsBackup = cloneBalls(balls);
    this.sceneMgr.ballRenderer.rebuildForBalls(this.physics.balls, this.discipline);
    this.autoAimAtNearestLegalTarget();
    this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    this.selectPowerPreset(2);
    this.syncHudSnapshot();
    this.hud.showBanner(`专项特训：${drill.titleZh}`, drill.coachingTipZh, 5500);
  }

  public selectPowerPreset(index: number): void {
    const p = this.presets[index];
    if (!p) return;
    this.activePresetIdx = index;
    this.camCtrl.selectedSpeedMs = p.cueSpeedMs;
    if (p.savedTipOffsetX !== undefined) this.camCtrl.tipOffsetX = p.savedTipOffsetX;
    if (p.savedTipOffsetY !== undefined) this.camCtrl.tipOffsetY = p.savedTipOffsetY;
    if (p.savedElevationDeg !== undefined) this.camCtrl.userElevationDeg = p.savedElevationDeg;
    this.aimPredictionDirty = true;
    this.syncHudSnapshot();
  }

  private chalkActiveCue(): void {
    this.cue.chalkLevel = 1.0;
    this.sceneMgr.cueRenderer.rebuildCueMesh(this.cue);
    this.audio.playChalkBrush();
    this.hud.showBanner('已擦拭巧克粉 (Chalk 100%)', '皮头抓球摩擦力恢复至最佳极限');
  }

  private retryLastShot(): void {
    if (
      (this.mode !== 'practice' && this.mode !== 'drill') ||
      this.physics.isRunning() ||
      this.preShotBallsBackup.length === 0
    ) {
      return;
    }
    this.replay.stopReplay();
    this.physics.setBalls(this.preShotBallsBackup);
    this.camCtrl.aimAzimuthRad = this.preShotAimAzimuthBackup;
    this.sceneMgr.ballRenderer.syncFromPhysics(this.physics.balls, this.table, false);
    this.aimPredictionDirty = true;
    this.hud.showBanner('已复原至上一杆击球前球型与瞄准线', '可微调打点、塞偏补偿或力度再次尝试');
  }

  private toggleSandboxDrag(): void {
    this.camCtrl.sandboxDragEnabled = !this.camCtrl.sandboxDragEnabled;
    if (this.camCtrl.sandboxDragEnabled) {
      this.hud.showBanner('任意摆球沙盒已开启 (B)', '直接在球台上按住左键拖动任意台球即可布置残局；再按 B 锁定恢复瞄准');
    } else {
      this.preShotBallsBackup = cloneBalls(this.physics.balls);
      this.hud.showBanner('已锁定残局位置', '可开始瞄准出杆或点击“保存球型快照”');
    }
  }

  private cycleSelectableCueBall(): void {
    if (!this.canHumanShootNow()) return;
    const selectable = this.rules.getSelectableCueBallIds(this.physics.balls);
    if (selectable.length <= 1) return;
    const idx = selectable.indexOf(this.rules.activeCueBallId);
    this.rules.activeCueBallId = selectable[(idx + 1) % selectable.length];
    this.autoAimAtNearestLegalTarget();
    this.hud.showBanner(
      `已切换击打母球 → #${this.rules.activeCueBallId} 号球`,
      '俄式自由金字塔规则：台面任意球均可作为本杆主球击打'
    );
  }

  private canHumanShootNow(): boolean {
    if (this.physics.isRunning() || this.replay.isReplaying || this.rules.frameOver) return false;
    if (this.hud.activeModal !== null) return false;
    if (this.isAiThinkingOrAnimating) return false;
    if (this.mode === 'vs_ai' && this.rules.currentPlayer === 1) return false;
    return true;
  }

  private fireLiveShot(cueSpeedMs: number, strokeAngleErrorRad = 0): void {
    this.audio.unlock();
    this.preShotBallsBackup = cloneBalls(this.physics.balls);
    this.preShotAimAzimuthBackup = this.camCtrl.aimAzimuthRad;
    this.rules.ballInHand = false;
    this.camCtrl.sandboxDragEnabled = false;
    this.sceneMgr.ballRenderer.updateTrainingGuides(null, 0, null, this.trainingAids);

    // Auto-nominate Snooker color along aim line right before strike if needed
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

    const res = this.physics.executeStrike(strike, this.cue);
    this.activeStrikeRecordMeta = {
      strike,
      squirtDeg: (res.squirtAngleRad * 180) / Math.PI,
      initSpeed: res.initialSpeedMs,
      initRpm: res.initialSpinRpm,
      isMiscue: res.isMiscue,
    };

    // Play immediate cue-tip strike / miscue audio
    this.playAudioForEvents(this.physics.currentShotEvents);

    // Chalk wear mechanics
    if (this.cue.autoChalk) {
      this.cue.chalkLevel = 1.0;
    } else {
      this.cue.chalkLevel = Math.max(0.08, this.cue.chalkLevel - 0.14);
      this.sceneMgr.cueRenderer.rebuildCueMesh(this.cue);
    }
  }

  private handleShotSettled(): void {
    const postBalls = cloneBalls(this.physics.balls);
    const events = [...this.physics.currentShotEvents];
    const outcome = this.rules.evaluateCompletedShot(this.preShotBallsBackup, postBalls, events);

    // Sync any rule-engine respotted balls (Snooker colors, scratched cue ball, 9-ball) back to physics
    this.physics.setBalls(postBalls);

    if (this.activeStrikeRecordMeta) {
      const rec: ShotRecord = {
        shotNumber: this.shotHistory.length + 1,
        playerName: this.rules.playerNames[this.rules.currentPlayer],
        discipline: this.discipline,
        strike: this.activeStrikeRecordMeta.strike,
        cueSpec: { ...this.cue },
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
      this.rules.ballInHand ? this.rules.activeCueBallId : false
    );

    this.isAiThinkingOrAnimating = false;
    this.aimPredictionDirty = true;

    if (outcome.frameOver) {
      this.hud.showFrameOverModal(outcome.bannerTitleZh, outcome.bannerDetailZh);
      return;
    }

    this.hud.showBanner(outcome.bannerTitleZh, outcome.bannerDetailZh);

    if (outcome.foulDecisions && outcome.foulDecisions.length > 1) {
      this.hud.showSnookerFoulDecisionModal(outcome.foulDecisions);
      return;
    }

    // Reset spin to neutral center for next shot unless user is repeating practice drill
    if (this.mode !== 'practice' && this.mode !== 'drill') {
      this.camCtrl.resetSpinAndElevation();
      if (!this.rules.isBreakShot && this.activePresetIdx === 6) {
        this.selectPowerPreset(3);
      }
    }

    this.autoAimAtNearestLegalTarget();
    this.maybeScheduleAITurn();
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
        this.cue,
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

      // Animate AI cue action visibly, then fire!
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

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) * 0.001));
    this.lastFrameTime = now;
    const instFps = 1 / dt;
    this.smoothedFps = this.smoothedFps * 0.92 + instFps * 0.08;

    // Hide overhead lamp fixture whenever top-down 2D blueprint view is active!
    this.sceneMgr.setOverheadLampVisible(!this.replay.isReplaying && this.camCtrl.posture === 'overhead_2d' ? false : true);

    // 1. Replay Mode Update
    if (this.replay.isReplaying) {
      this.sceneMgr.ballRenderer.setGuidesVisible(false);
      const frameBalls = this.replay.update(dt, this.sceneMgr.camera, this.table);
      if (frameBalls) {
        this.sceneMgr.ballRenderer.syncFromReplayFrame(frameBalls, this.table);
      }
      this.sceneMgr.cueRenderer.root.visible = false;
      this.sceneMgr.render();
      this.updateLiveHudFrame(0);
      return;
    }

    // 2. Live 2000Hz Physics Simulation Update
    const wasRunning = this.physics.isRunning();
    if (wasRunning) {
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
      // 3. Aiming / Survey / AI Preparation State
      this.sceneMgr.ballRenderer.setGuidesVisible(true);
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
      if (cb && !this.rules.frameOver) {
        this.sceneMgr.cueRenderer.updatePose(
          cb.pos,
          cb.radius,
          this.camCtrl.aimAzimuthRad,
          this.camCtrl.effectiveElevationDeg,
          this.camCtrl.tipOffsetX,
          this.camCtrl.tipOffsetY,
          this.camCtrl.pullBackMeters,
          !this.camCtrl.sandboxDragEnabled && !this.camCtrl.isDraggingBall()
        );

        // Live Training Trajectory Prediction (only recomputed when aim/spin/speed changed!)
        const anyAidActive =
          this.trainingAids.geometricAimLine ||
          this.trainingAids.ghostBall ||
          this.trainingAids.realDeflectedPath ||
          this.trainingAids.objectBallPath;

        if (anyAidActive && this.aimPredictionDirty) {
          this.aimPredictionDirty = false;
          const pred = this.physics.predictAimTrajectory(
            {
              cueBallId: cb.id,
              aimAzimuthRad: this.camCtrl.aimAzimuthRad,
              elevationDeg: this.camCtrl.effectiveElevationDeg,
              tipOffsetX: this.camCtrl.tipOffsetX,
              tipOffsetY: this.camCtrl.tipOffsetY,
              cueSpeedMs: this.camCtrl.selectedSpeedMs,
            },
            this.cue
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

    this.sceneMgr.render();

    const squirtRad =
      -this.cue.shaftDeflectionFactor *
      0.0535 *
      (this.camCtrl.tipOffsetX * 0.8) *
      Math.cos((this.camCtrl.effectiveElevationDeg * Math.PI) / 180);
    this.updateLiveHudFrame((squirtRad * 180) / Math.PI);
  };

  private updateLiveHudFrame(squirtDeg: number): void {
    this.hud.syncLiveHUD({
      fps: this.smoothedFps,
      tipOffsetX: this.camCtrl.tipOffsetX,
      tipOffsetY: this.camCtrl.tipOffsetY,
      userElevDeg: this.camCtrl.userElevationDeg,
      effectiveElevDeg: this.camCtrl.effectiveElevationDeg,
      squirtDeg,
      pullBackMeters: this.camCtrl.pullBackMeters,
      selectedSpeedMs: this.camCtrl.selectedSpeedMs,
      posture: this.camCtrl.posture,
      isZoomed: this.camCtrl.isOpticalZoomed,
      sandboxDrag: this.camCtrl.sandboxDragEnabled,
      hasBookmark: this.bookmarkedBalls !== null,
      lastShotRecord:
        this.shotHistory.length > 0 ? this.shotHistory[this.shotHistory.length - 1] : null,
      lastStrokeTelemetry: this.lastStrokeTelemetry,
    });
  }

  private playAudioForEvents(events: typeof this.physics.currentShotEvents): void {
    if (events.length === 0) return;
    const camPos = this.sceneMgr.camera.position;
    const right = { x: 1, y: 0, z: 0 };
    right.x = this.sceneMgr.camera.matrixWorld.elements[0];
    right.z = this.sceneMgr.camera.matrixWorld.elements[2];
    this.audio.playEvents(
      events,
      { x: camPos.x, y: camPos.y, z: camPos.z },
      right,
      this.cue.tipHardness
    );
  }

  private syncHudSnapshot(): void {
    this.hud.bindStateSnapshot({
      discipline: this.discipline,
      mode: this.mode,
      aiDifficulty: this.aiDifficulty,
      rules: this.rules,
      cue: this.cue,
      conditions: this.conditions,
      ergonomics: this.ergonomics,
      aids: this.trainingAids,
      presets: this.presets,
      activePresetIdx: this.activePresetIdx,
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
          presets: this.presets,
        })
      );
    } catch {
      // Ignore storage quota errors in private sandboxes
    }
  }

  private loadPersistedPrefs(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.ergonomics) Object.assign(this.ergonomics, parsed.ergonomics);
      if (parsed.trainingAids) Object.assign(this.trainingAids, parsed.trainingAids);
      if (Array.isArray(parsed.presets) && parsed.presets.length === this.presets.length) {
        this.presets = parsed.presets;
      }
    } catch {
      // Ignore malformed storage
    }
  }

  /**
   * Clean inspection & testing API for automated visual/gameplay verification & custom scripting.
   */
  private exposeAutomationAPI(): void {
    (window as unknown as Record<string, unknown>).__PURECUE__ = {
      app: this,
      getState: () => ({
        discipline: this.discipline,
        mode: this.mode,
        fps: Math.round(this.smoothedFps),
        posture: this.camCtrl.posture,
        isSimulating: this.physics.isRunning(),
        isReplaying: this.replay.isReplaying,
        activeCueBallId: this.rules.activeCueBallId,
        currentPlayer: this.rules.currentPlayer,
        scores: [...this.rules.scores],
        ballCountActive: this.physics.balls.filter((b) => b.phase !== 'potted').length,
        shotHistoryCount: this.shotHistory.length,
        hallTheme: this.conditions.hallTheme,
        clothColor: this.conditions.clothColor,
      }),
      switchDiscipline: (d: DisciplineId, mode: GameMode = 'practice') =>
        this.startNewMatch(d, mode, 'semipro'),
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
    };
  }
}

function rulesIsBreakDefaultPreset(d: DisciplineId): number {
  if (d === 'snooker15' || d === 'snooker6') return 3; // Controlled Snooker safety break speed
  if (d === 'carom3' || d === 'carom1') return 4;
  return 6; // 7档 full break power for Pool & Pyramid
}

window.addEventListener('DOMContentLoaded', () => {
  new PureCueApplication();
});
