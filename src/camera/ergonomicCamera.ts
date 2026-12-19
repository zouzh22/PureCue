import * as THREE from 'three';
import {
  BallState,
  CameraErgonomicsConfig,
  TableBlueprint,
  Vec3,
} from '../core/types';
import { isValidBallPlacement } from '../physics/engine';

export type PlayerPosture = 'stance' | 'standing_line' | 'free_walk' | 'overhead_2d';

export interface StrokeTelemetry {
  backswingCm: number;
  peakForwardSpeedMs: number;
  lateralDeviationDeg: number;
  tempoRatingZh: string;
}

export interface ControllerCallbacks {
  onExecuteShot: (
    cueSpeedMs: number,
    strokeLateralErrorRad: number,
    telemetry: StrokeTelemetry
  ) => void;
  onChalkCue: () => void;
  onResetViewBanner?: () => void;
  onBlockedBallMoveHint?: () => void;
  onRetryLastShot: () => void;
  onCycleCueBall: () => void;
  onToggleReplay: () => void;
  onSwitchCueSlot: (slotIndex: number) => void;
  onTogglePauseMenu: () => void;
  onToggleCueArmory: () => void;
  onCycleAimAidPreset: () => void;
  onAimOrSpinChanged: () => void;
  onOverheadPointerClick?: (clientX: number, clientY: number) => void;
  onOverheadPointerHover?: (clientX: number, clientY: number) => void;
  onOverheadModeChanged?: (isOverhead2D: boolean) => void;
  onFoulDecisionHotkey?: (digit: 5 | 6 | 7) => boolean;
  isReplayActive?: () => boolean;
  onReplayOrbitDrag?: (dx: number, dy: number) => void;
  onReplayPanDrag?: (dx: number, dy: number) => void;
  onReplayWheelZoom?: (deltaY: number) => void;
  onReplayTogglePause?: () => void;
  isMenuOpen: () => boolean;
}

/**
 * PureCue V4 ShootersPool-Authentic Spherical Cue-Ball Orbit & Camera-Relative Controller:
 *
 * 1. Unlimited 360° Horizontal Rotation (`aimAzimuthRad` unclamped in `(-∞, +∞)`):
 *    Players can spin freely 360° on ANY shot (including break shots).
 * 2. True Cue-Ball Centered Spherical Vertical Orbit (`orbitPitchDeg` in `[3.2°, 76.0°]`):
 *    Moving Mouse Y orbits the camera smoothly on a sphere centered at the Cue Ball—from ultra-low
 *    `3.2°` chin-on-cue macro aiming all the way up to `76°` tactical bird's-eye survey—with
 *    unified non-inverted gaze pitch (`dy > 0` pitches gaze down = camera rises up over cue ball;
 *    `dy < 0` pitches gaze up = camera lowers down behind cue shaft).
 * 3. Natural Progressive Stroke Kinematics (`Hold S + Mouse`):
 *    Zero-crossing interpolated velocity with physical backswing speed envelope so soft touch shots,
 *    crisp `1.8~2.6 m/s` positional strokes, and full `30cm` power breaks feel natural and weighty.
 */
export class ErgonomicCameraController {
  public camera: THREE.PerspectiveCamera;
  public domElement: HTMLElement;
  public ergonomics: CameraErgonomicsConfig;

  public posture: PlayerPosture = 'stance';
  public menuCinemaActive = false;
  private cinemaAngleRad = -0.58;

  public aimAzimuthRad = 0; // Unclamped (-inf, +inf) 360° rotation!
  /** Pre-shot vertical orbit offset relative to standard chin-on-cue shooting pitch `computeStandardShootingPitchDeg()` */
  public aimPitchDeltaDeg = 0;
  /** ShootersPool LMB forward/backward camera dolly offset along cue line [-0.42m .. +1.35m] */
  public stanceDistanceOffsetM = 0;
  private smoothedStanceDistOffsetM = 0;

  /** ShootersPool RMB click toggle: 360°-rotatable & WASD-movable high panoramic full-table overview (preserves cue aim!) */
  public isPanoramicOverview = false;
  public panoramicYawRad = 0;
  public panoramicPitchDeg = 50.0;
  public panoramicDistOffsetM = 0;
  public panoramicPanX = 0;
  public panoramicPanZ = 0;
  private smoothedPanoramicDistOffsetM = 0;
  private smoothedPanoramicPanX = 0;
  private smoothedPanoramicPanZ = 0;

  /** Head micro-look offsets active ONLY while holding S + LMB/RMB during shooting preparation! */
  public headMicroYawRad = 0;
  public headMicroPitchDeg = 0;
  private smoothedOrbitPitchDeg = 8.2;
  private smoothedMicroYawRad = 0;
  private smoothedMicroPitchDeg = 0;
  private smoothedZoomFovOffsetDeg = 0;
  private manualAimRecentTimer = 0;
  private liveSmoothedFocus = new THREE.Vector3();
  private hasLiveSmoothedFocus = false;

  /**
   * Inertialized Cylindrical + Spherical-Gaze Camera Transition & Cooperative Auto-Azimuth Glide:
   * - Zero 1-frame position/gaze/FOV jump on any view switch (`post-shot`, `turn-switch`, `RMB panoramic`, `Space`, `F`, `V`)
   * - Unifies `aimAzimuthRad` with camera sightline from t=0 on post-shot transitions so mouse aiming is 100% 1:1
   *   and immediately disengages automatic rotation smoothly (~80ms C^1 cushion) with zero competing drift!
   */
  public isGlidingToStance = false;
  private hasTransCapture = false;
  private transPendingInit = false;
  private transElapsed = 0;
  private transDuration = 0.65;
  private transCapturePos = new THREE.Vector3();
  private transCaptureDir = new THREE.Vector3(1, 0, 0);
  private transCaptureFov = 41;
  private transDeltaAngle0 = 0;
  private transDeltaRadius0 = 0;
  private transDeltaHeight0 = 0;
  private transDeltaGazeYaw0 = 0;
  private transDeltaGazePitch0 = 0;
  private transDeltaFov0 = 0;

  private glideAutoAzTotal = 0;
  private glideAutoAzElapsed = 0;
  private glideAutoAzDuration = 1.0;
  private glideAutoAzAuthority = 0;
  private glideAutoAzVel = 0;
  private spectatorStepTimer = 0;
  private spectatorStepVel = new THREE.Vector3();
  private lastLiveShotTime = 999;
  private initialShotForward = new THREE.Vector2(1, 0);
  private prevLiveBallIds = new Set<number>();
  private recentPotWatchers: Array<{
    x: number;
    y: number;
    z: number;
    expireSimTime: number;
  }> = [];

  public userElevationDeg = 0;
  public effectiveElevationDeg = 0;
  public bridgeDistanceM = 0.24;
  public tipOffsetX = 0;
  public tipOffsetY = 0;

  public lockedSpeedCapMs = 0;
  public selectedSpeedMs = 2.4;

  public pullBackMeters = 0;
  public isStrokingMode = false;
  private shouldPullToStandardPitchOnS = false;
  public isAdjustingSpin = false;
  public isAdjustingBridge = false;
  public isFreeViewing = false;
  public isMovingBallKey = false;
  public isHoldingHelp = false;
  public isHelpPinned = false;
  private helpKeyDownAtMs = 0;
  public isLmbHeld = false;
  public isRmbHeld = false;
  public isHeadMicroLooking = false;
  public isPointerLocked = false;

  public lastSpinEditTime = -9999;
  public lastBridgeEditTime = -9999;

  public zoomFovOffsetDeg = 0;
  public sandboxDragEnabled = false;

  public freeWalkPos = new THREE.Vector3(-2.1, 0.82, 0);
  public freeWalkYaw = 0;
  public freeWalkPitch = -0.28;

  private lastETapMs = 0;
  private lastBTapMs = 0;

  private strokeHistory: Array<{ t: number; dtMs: number; pullM: number; latPx: number }> = [];
  private maxPullDuringStrokeM = 0;
  private lateralAccumPx = 0;

  private animStrokeActive = false;
  private animStrokeTime = 0;
  private animTargetSpeedMs = 2.4;

  private keysDown = new Set<string>();
  private hasLastClientPos = false;
  private lastClientX = 0;
  private lastClientY = 0;
  private activeMoveBallId: number | null = null;

  private liveBallsRef: BallState[] = [];
  private liveActiveCueBallId = 0;
  private liveTableRef: TableBlueprint | null = null;
  private liveBallInHandZone: false | 'anywhere' | 'behind_head_string' | 'd_zone' = false;
  private liveCanPlayerAim = true;

  private callbacks: ControllerCallbacks;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    ergonomics: CameraErgonomicsConfig,
    callbacks: ControllerCallbacks
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.ergonomics = ergonomics;
    this.callbacks = callbacks;

    this.bindEvents();
  }

  public alignAimTowardPoint(cueBallPos: Vec3, targetX: number, targetZ: number): void {
    this.aimAzimuthRad = Math.atan2(targetZ - cueBallPos.z, targetX - cueBallPos.x);
    this.callbacks.onAimOrSpinChanged();
  }

  private getDefaultStanceDistM(): number {
    // True anatomical eye-to-cue-ball horizontal distance:
    // ~24cm bridge hand to cue ball + ~46cm bridge hand to chin/eye = 70cm standard shooting stance!
    return 0.46 + this.bridgeDistanceM;
  }

  public computeBaseStanceDistanceM(): number {
    return Math.max(0.34, Math.min(2.15, this.getDefaultStanceDistM() + this.stanceDistanceOffsetM));
  }

  private getActiveCueBallRadius(): number {
    const cb = this.liveBallsRef.find(
      (b) =>
        b.id === this.liveActiveCueBallId &&
        b.phase !== 'potted' &&
        b.phase !== 'off_table'
    );
    if (cb) return cb.radius;
    if (this.liveTableRef) return this.liveTableRef.ballDiameter * 0.5;
    return 0.028575;
  }

  private getClampedTipSpinUnit(): { ux: number; uy: number } {
    let ux = this.tipOffsetX;
    let uy = this.tipOffsetY;
    const mag = Math.hypot(ux, uy);
    if (mag > 1) {
      ux /= mag;
      uy /= mag;
    }
    return { ux, uy };
  }

  /**
   * Computes the standard chin-on-cue shooting sightline elevation angle (degrees),
   * staying strictly above the cue shaft at any forced (rear-snooker / rail) or manual (`B`) elevation!
   */
  public computeStandardShootingPitchDeg(): number {
    const chinM = Math.max(0.045, this.ergonomics.chinHeightCm * 0.01);
    const dist = this.computeBaseStanceDistanceM();
    const { uy } = this.getClampedTipSpinUnit();
    const R = this.getActiveCueBallRadius();
    const topSpinLiftM = Math.max(0, uy * 0.8 * R * 0.75);
    const chinAboveShaftDeg = (Math.atan2(chinM + topSpinLiftM, dist) * 180) / Math.PI;
    return Math.max(
      this.computeMinAllowedPitchDeg(),
      Math.min(78.0, this.effectiveElevationDeg + chinAboveShaftDeg)
    );
  }

  /**
   * Exact 3D Physical Minimum Aiming Pitch Above the Tapered Cue Shaft & Table Rail:
   * - Uses exact spherical-to-shaft perpendicular clearance `R_sphere * sin(phi - E) - b >= r_cue(s) + 0.028m`
   *   so the camera eye and near plane (`0.012m`) ALWAYS maintain >= 2.8 cm clear air above the top wood surface
   *   of the 3D cue stick across ALL cue elevations (0°..80°), ALL topspin/draw tip offsets, and ALL LMB dolly distances!
   * - Simultaneously enforces >= 3.8 cm vertical clearance above cue-ball center (~6.4-6.7 cm above slate)
   *   so low draw shots never dip into the hardwood rail cap or +11.5mm raised cowhide pocket leather hoods.
   */
  public computeMinAllowedPitchDeg(): number {
    const chinM = Math.max(0.045, this.ergonomics.chinHeightCm * 0.01);
    const baseStanceDist = this.computeBaseStanceDistanceM();
    const sphereRadius = Math.max(0.34, Math.hypot(baseStanceDist, chinM));

    const { uy } = this.getClampedTipSpinUnit();
    const R = this.getActiveCueBallRadius();
    const b = uy * 0.8 * R;

    const shaftOuterR = 0.0072 + 0.0092 * Math.min(1, Math.max(0, baseStanceDist / 1.45));
    const minAxisClearanceM = shaftOuterR + 0.028;

    const sinAboveShaft = Math.max(
      0.018,
      Math.min(0.96, (b + minAxisClearanceM) / sphereRadius)
    );
    const minAboveShaftDeg =
      this.effectiveElevationDeg + (Math.asin(sinAboveShaft) * 180) / Math.PI;

    const sinAboveRail = Math.min(0.92, 0.038 / sphereRadius);
    const minAboveTableDeg = (Math.asin(sinAboveRail) * 180) / Math.PI;

    return Math.min(78.0, Math.max(minAboveTableDeg, minAboveShaftDeg));
  }

  public get orbitPitchDeg(): number {
    const std = this.computeStandardShootingPitchDeg();
    const minP = this.computeMinAllowedPitchDeg();
    return Math.max(minP, Math.min(78.5, std + this.aimPitchDeltaDeg + this.headMicroPitchDeg));
  }

  public set orbitPitchDeg(targetDeg: number) {
    const std = this.computeStandardShootingPitchDeg();
    const minP = this.computeMinAllowedPitchDeg();
    const clamped = Math.max(minP, Math.min(78.5, targetDeg));
    this.aimPitchDeltaDeg = clamped - std - this.headMicroPitchDeg;
  }

  public resetSpinAndElevation(): void {
    this.tipOffsetX = 0;
    this.tipOffsetY = 0;
    this.userElevationDeg = 0;
    this.bridgeDistanceM = 0.24;
    this.aimPitchDeltaDeg = 0;
    this.stanceDistanceOffsetM = 0;
    this.isPanoramicOverview = false;
    this.headMicroYawRad = 0;
    this.headMicroPitchDeg = 0;
    this.liveCanPlayerAim = true;
    this.callbacks.onAimOrSpinChanged();
  }

  public resetCameraToStandardStance(): void {
    this.capturePreTransitionCamera();
    if (this.posture !== 'stance') {
      this.setPosture('stance', false);
    }
    this.isPanoramicOverview = false;
    this.panoramicDistOffsetM = 0;
    this.panoramicPanX = 0;
    this.panoramicPanZ = 0;
    this.aimPitchDeltaDeg = 0;
    this.stanceDistanceOffsetM = 0;
    this.headMicroYawRad = 0;
    this.headMicroPitchDeg = 0;
    this.zoomFovOffsetDeg = 0;
    this.armCameraPoseTransition(0.48);
    this.callbacks.onResetViewBanner?.();
  }

  public togglePanoramicOverview(): void {
    this.capturePreTransitionCamera();
    if (this.posture === 'free_walk' || this.posture === 'overhead_2d') {
      this.setPosture('stance', false);
      this.isPanoramicOverview = false;
      this.panoramicPanX = 0;
      this.panoramicPanZ = 0;
      this.armCameraPoseTransition(0.58);
      return;
    }
    this.isPanoramicOverview = !this.isPanoramicOverview;
    if (this.isPanoramicOverview) {
      this.glideAutoAzAuthority = 0;
      this.glideAutoAzVel = 0;
      this.panoramicYawRad = this.aimAzimuthRad;
      this.panoramicPitchDeg = 50.0;
      this.panoramicDistOffsetM = 0;
      this.panoramicPanX = 0;
      this.panoramicPanZ = 0;
      this.smoothedPanoramicDistOffsetM = 0;
      this.smoothedPanoramicPanX = 0;
      this.smoothedPanoramicPanZ = 0;
      this.armCameraPoseTransition(0.54);
    } else {
      this.armCameraPoseTransition(0.58);
    }
  }

  public toggleOverheadTacticalView(): void {
    this.setPosture(this.posture === 'overhead_2d' ? 'stance' : 'overhead_2d');
  }

  public notifyShotStarted(): void {
    this.liveCanPlayerAim = false;
    this.isGlidingToStance = false;
    this.hasTransCapture = false;
    this.transPendingInit = false;
    this.glideAutoAzAuthority = 0;
    this.glideAutoAzVel = 0;
    this.manualAimRecentTimer = 0;
    this.hasLiveSmoothedFocus = false;
  }

  public capturePreTransitionCamera(): void {
    this.camera.updateMatrixWorld();
    this.transCapturePos.copy(this.camera.position);
    this.camera.getWorldDirection(this.transCaptureDir);
    if (this.transCaptureDir.lengthSq() < 1e-6) {
      this.transCaptureDir.set(Math.cos(this.aimAzimuthRad), 0, Math.sin(this.aimAzimuthRad));
    } else {
      this.transCaptureDir.normalize();
    }
    this.transCaptureFov = this.camera.fov || 41;
    this.hasTransCapture = true;
  }

  public armCameraPoseTransition(durationSec = 0.62): void {
    if (!this.hasTransCapture) {
      this.capturePreTransitionCamera();
    }
    this.hasTransCapture = false;
    this.smoothedOrbitPitchDeg = this.orbitPitchDeg;
    this.smoothedStanceDistOffsetM = this.stanceDistanceOffsetM;
    this.smoothedMicroYawRad = this.headMicroYawRad;
    this.smoothedMicroPitchDeg = this.headMicroPitchDeg;
    this.smoothedZoomFovOffsetDeg = this.zoomFovOffsetDeg;
    this.manualAimRecentTimer = 0;
    this.transElapsed = 0;
    this.transDuration = Math.max(0.18, durationSec);
    this.transPendingInit = true;
    this.isGlidingToStance = true;
  }

  /**
   * Transitions player into comfortable standing Spectator Free Camera during AI opponent's turn
   * with ZERO 1-frame camera jump: preserves exact current camera position & gaze on frame 0,
   * then gently steps back & stands up out of the AI's way while giving immediate 360° free-look/WASD!
   */
  public enterSpectatorFreeView(table: TableBlueprint): void {
    this.isStrokingMode = false;
    this.isHeadMicroLooking = false;
    this.isPanoramicOverview = false;
    this.isGlidingToStance = false;
    this.transPendingInit = false;
    this.glideAutoAzAuthority = 0;
    this.glideAutoAzVel = 0;
    if (this.posture !== 'free_walk') {
      this.camera.updateMatrixWorld();
      this.freeWalkPos.copy(this.camera.position);
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const horizLen = Math.hypot(dir.x, dir.z);
      if (horizLen > 1e-4) {
        this.freeWalkYaw = Math.atan2(dir.z, dir.x);
        this.freeWalkPitch = Math.max(
          -1.15,
          Math.min(0.55, Math.asin(Math.max(-0.96, Math.min(0.96, dir.y))))
        );
      } else {
        this.freeWalkYaw = this.aimAzimuthRad;
        this.freeWalkPitch = -0.35;
      }

      // Compute a gentle 1.0s step-back & stand-up velocity so spectator naturally clears the table rail
      const outX = this.freeWalkPos.x;
      const outZ = this.freeWalkPos.z;
      const outLen = Math.hypot(outX, outZ);
      const nx = outLen > 1e-3 ? outX / outLen : -1;
      const nz = outLen > 1e-3 ? outZ / outLen : 0;
      const targetY = Math.max(this.freeWalkPos.y, 1.06);
      const minClearR = Math.hypot(table.playLength * 0.42, table.playWidth * 0.5 + 0.75);
      const stepOutM = outLen < minClearR ? Math.min(0.65, minClearR - outLen) : 0.28;
      this.spectatorStepVel.set(nx * stepOutM, targetY - this.freeWalkPos.y, nz * stepOutM);
      this.spectatorStepTimer = 1.0;
      this.posture = 'free_walk';
    }
  }

  /**
   * Unifies `aimAzimuthRad` with the current camera-to-cue-ball sightline at t=0 and glides smoothly
   * along a C^2 quintic S-curve toward `suggestedAzimuthRad` — yielding cleanly (~80ms) the instant
   * the player moves their mouse so auto-glide and manual aiming NEVER fight!
   */
  public beginPostShotCameraGlide(
    balls: BallState[],
    activeCueBallId: number,
    suggestedAzimuthRad: number,
    isTurnSwitch = false
  ): void {
    if (!this.hasTransCapture) {
      this.capturePreTransitionCamera();
    }
    const cueBall =
      balls.find(
        (b) =>
          b.id === activeCueBallId &&
          b.phase !== 'potted' &&
          b.phase !== 'off_table' &&
          b.phase !== 'falling_pocket'
      ) ??
      balls.find(
        (b) => b.phase !== 'potted' && b.phase !== 'off_table' && b.phase !== 'falling_pocket'
      );

    let startAz = suggestedAzimuthRad;
    if (cueBall) {
      const vx = cueBall.pos.x - this.transCapturePos.x;
      const vz = cueBall.pos.z - this.transCapturePos.z;
      if (Math.hypot(vx, vz) > 0.04) {
        startAz = Math.atan2(vz, vx);
      }
    }

    this.aimAzimuthRad = startAz;
    const deltaAz = Math.atan2(
      Math.sin(suggestedAzimuthRad - startAz),
      Math.cos(suggestedAzimuthRad - startAz)
    );
    this.glideAutoAzTotal = deltaAz;
    this.glideAutoAzElapsed = 0;
    this.glideAutoAzDuration =
      (isTurnSwitch ? 1.12 : 0.76) +
      (Math.abs(deltaAz) / Math.PI) * (isTurnSwitch ? 0.54 : 0.42);
    this.glideAutoAzAuthority = Math.abs(deltaAz) > 1e-3 ? 1.0 : 0.0;
    this.glideAutoAzVel = 0;

    this.armCameraPoseTransition(Math.min(1.05, this.glideAutoAzDuration * 0.86));
    this.callbacks.onAimOrSpinChanged();
  }

  public isMidTurnWalk(): boolean {
    return (
      this.isGlidingToStance &&
      this.glideAutoAzAuthority > 0.65 &&
      this.transElapsed < 0.24
    );
  }

  public isAutoGlidingAzimuth(): boolean {
    return this.glideAutoAzAuthority > 0.05;
  }

  public snapOrbitNow(): void {
    if (this.liveBallsRef.length > 0 && this.liveTableRef) {
      const cb = this.liveBallsRef.find(
        (b) => b.id === this.liveActiveCueBallId && b.phase !== 'potted' && b.phase !== 'off_table'
      );
      const minG = cb
        ? this.computeMinimumClearanceElevation(cb, this.liveBallsRef, this.liveTableRef, this.aimAzimuthRad)
        : 0;
      this.effectiveElevationDeg = Math.max(minG, this.userElevationDeg);
    }
    this.smoothedOrbitPitchDeg = this.orbitPitchDeg;
    this.smoothedStanceDistOffsetM = this.stanceDistanceOffsetM;
    this.smoothedMicroYawRad = this.headMicroYawRad;
    this.smoothedMicroPitchDeg = this.headMicroPitchDeg;
    this.smoothedZoomFovOffsetDeg = this.zoomFovOffsetDeg;
    this.smoothedPanoramicDistOffsetM = this.panoramicDistOffsetM;
    this.smoothedPanoramicPanX = this.panoramicPanX;
    this.smoothedPanoramicPanZ = this.panoramicPanZ;
    this.isGlidingToStance = false;
    this.hasTransCapture = false;
    this.transPendingInit = false;
    this.glideAutoAzAuthority = 0;
    this.glideAutoAzVel = 0;
    this.manualAimRecentTimer = 0;
  }

  public requestTablePointerLock(): void {
    if (
      this.callbacks.isMenuOpen() ||
      this.callbacks.isReplayActive?.() ||
      this.isHelpPinned ||
      this.posture === 'overhead_2d'
    ) {
      return;
    }
    if (document.pointerLockElement !== this.domElement) {
      try {
        const req = (
          this.domElement as unknown as {
            requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
          }
        ).requestPointerLock({ unadjustedMovement: true });
        if (req && typeof (req as Promise<void>).catch === 'function') {
          (req as Promise<void>).catch(() => {
            try {
              const fallback = this.domElement.requestPointerLock?.() as unknown as
                | Promise<void>
                | undefined;
              if (fallback && typeof fallback.catch === 'function') {
                fallback.catch(() => {});
              }
            } catch {
              // Ignore browser gesture check
            }
          });
        }
      } catch {
        try {
          const fallback = this.domElement.requestPointerLock?.() as unknown as
            | Promise<void>
            | undefined;
          if (fallback && typeof fallback.catch === 'function') {
            fallback.catch(() => {});
          }
        } catch {
          // Ignore
        }
      }
    }
  }

  public releasePointerLock(): void {
    this.isPointerLocked = false;
    document.body.classList.remove('pointer-locked');
    const nativeLocked = Boolean(
      (window as unknown as Record<string, unknown>).__NATIVE_POINTER_LOCKED__
    );
    if (
      document.pointerLockElement ||
      nativeLocked ||
      typeof document.exitPointerLock === 'function'
    ) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore
      }
    }
  }

  public getReplayKeyboardPan(): { forward: number; right: number } {
    let forward = 0;
    let right = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) forward += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) forward -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) right += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) right -= 1;
    return { forward, right };
  }

  public triggerAnimatedPresetStrike(speedMs: number): void {
    if (this.animStrokeActive) return;
    this.selectedSpeedMs = speedMs;
    this.animTargetSpeedMs = speedMs;
    this.animStrokeTime = 0;
    this.animStrokeActive = true;
  }

  public isAnimatingStrike(): boolean {
    return this.animStrokeActive;
  }

  public setPosture(p: PlayerPosture, smoothTransition = true): void {
    const prevPosture = this.posture;
    const wasOverhead = prevPosture === 'overhead_2d';
    if (smoothTransition && p === 'stance' && prevPosture !== 'stance') {
      this.capturePreTransitionCamera();
    }
    if (p === 'overhead_2d') {
      this.isPanoramicOverview = false;
      this.isStrokingMode = false;
      this.isHeadMicroLooking = false;
      this.isGlidingToStance = false;
      this.transPendingInit = false;
      this.glideAutoAzAuthority = 0;
      this.glideAutoAzVel = 0;
    } else if (p === 'free_walk' && this.posture !== 'free_walk') {
      this.isGlidingToStance = false;
      this.transPendingInit = false;
      this.glideAutoAzAuthority = 0;
      this.glideAutoAzVel = 0;
      this.camera.updateMatrixWorld();
      this.freeWalkPos.copy(this.camera.position);
      if (this.freeWalkPos.y < 0.58) {
        this.freeWalkPos.y = 0.68;
      }
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const horizLen = Math.hypot(dir.x, dir.z);
      if (horizLen > 1e-3) {
        this.freeWalkYaw = Math.atan2(dir.z, dir.x);
        this.freeWalkPitch = Math.max(
          -0.85,
          Math.min(0.45, Math.asin(Math.max(-0.95, Math.min(0.95, dir.y))))
        );
      } else {
        this.freeWalkYaw = this.aimAzimuthRad;
        this.freeWalkPitch = -0.26;
      }
    } else if (p === 'standing_line') {
      this.orbitPitchDeg = Math.max(28.0, this.computeStandardShootingPitchDeg() + 18.0);
    } else if (p === 'stance') {
      this.aimPitchDeltaDeg = 0;
      if (this.posture === 'free_walk') {
        const cb = this.liveBallsRef.find(
          (b) =>
            b.id === this.liveActiveCueBallId &&
            b.phase !== 'potted' &&
            b.phase !== 'off_table'
        );
        if (cb) {
          const toCbX = cb.pos.x - this.freeWalkPos.x;
          const toCbZ = cb.pos.z - this.freeWalkPos.z;
          if (Math.hypot(toCbX, toCbZ) > 0.18) {
            const angleToCb = Math.atan2(toCbZ, toCbX);
            let diff = angleToCb - this.freeWalkYaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) < Math.PI * 0.28) {
              this.aimAzimuthRad = this.freeWalkYaw;
              this.callbacks.onAimOrSpinChanged();
            }
          }
        }
      }
    }
    this.posture = p;
    if (smoothTransition && p === 'stance' && prevPosture !== 'stance') {
      this.armCameraPoseTransition(wasOverhead ? 0.52 : 0.6);
    }
    if (p === 'overhead_2d') {
      this.releasePointerLock();
      this.callbacks.onOverheadModeChanged?.(true);
    } else if (wasOverhead) {
      this.callbacks.onOverheadModeChanged?.(false);
      if (!this.callbacks.isMenuOpen()) {
        this.requestTablePointerLock();
      }
    }
  }

  public getCameraHorizontalBasis(): { rx: number; rz: number; fx: number; fz: number } {
    this.camera.updateMatrixWorld();
    const e = this.camera.matrixWorld.elements;
    let rx = e[0];
    let rz = e[2];
    const rLen = Math.hypot(rx, rz);
    if (rLen > 1e-5) {
      rx /= rLen;
      rz /= rLen;
    } else {
      rx = -Math.sin(this.aimAzimuthRad);
      rz = Math.cos(this.aimAzimuthRad);
    }
    const fx = rz;
    const fz = -rx;
    return { rx, rz, fx, fz };
  }

  public update(
    dt: number,
    balls: BallState[],
    activeCueBallId: number,
    table: TableBlueprint,
    canPlayerAim: boolean,
    ballInHandZone: false | 'anywhere' | 'behind_head_string' | 'd_zone'
  ): void {
    this.liveBallsRef = balls;
    this.liveActiveCueBallId = activeCueBallId;
    this.liveTableRef = table;
    this.liveBallInHandZone = ballInHandZone;
    this.liveCanPlayerAim = canPlayerAim;

    // Live Animated 3D Main Menu Camera Orbit!
    if (this.menuCinemaActive) {
      this.cinemaAngleRad += dt * 0.11;
      const radX = table.playLength * 0.68 + 0.65;
      const radZ = table.playWidth * 0.72 + 0.62;
      this.camera.up.set(0, 1, 0);
      this.camera.fov = 40;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        Math.cos(this.cinemaAngleRad) * radX,
        0.74 + Math.sin(this.cinemaAngleRad * 0.7) * 0.12,
        Math.sin(this.cinemaAngleRad) * radZ
      );
      this.camera.lookAt(table.playLength * 0.08, 0.04, 0);
      return;
    }

    const cueBall =
      balls.find(
        (b) =>
          b.id === activeCueBallId &&
          b.phase !== 'potted' &&
          b.phase !== 'off_table' &&
          b.phase !== 'falling_pocket'
      ) ??
      balls.find(
        (b) =>
          b.phase !== 'potted' &&
          b.phase !== 'off_table' &&
          b.phase !== 'falling_pocket'
      );

    const minGuardDeg = cueBall
      ? this.computeMinimumClearanceElevation(cueBall, balls, table, this.aimAzimuthRad)
      : 0;
    const targetElevationDeg = Math.max(minGuardDeg, this.userElevationDeg);
    if (this.isStrokingMode || this.animStrokeActive || this.isAdjustingBridge) {
      // Snap immediately when actively stroking or holding 'B' so cue clearance & manual bridge feel 1:1
      this.effectiveElevationDeg = targetElevationDeg;
    } else if (targetElevationDeg >= this.effectiveElevationDeg) {
      // Fast asymmetric rise (rate 34/s) as cue sweeps over a rail or rear obstacle ball
      this.effectiveElevationDeg +=
        (targetElevationDeg - this.effectiveElevationDeg) * (1 - Math.exp(-dt * 34));
    } else {
      // Silky damped settle (rate 15/s) when sweeping past an obstacle ball — eliminates vertical cue/camera snaps!
      this.effectiveElevationDeg +=
        (targetElevationDeg - this.effectiveElevationDeg) * (1 - Math.exp(-dt * 15));
      if (Math.abs(targetElevationDeg - this.effectiveElevationDeg) < 0.01) {
        this.effectiveElevationDeg = targetElevationDeg;
      }
    }

    this.smoothedZoomFovOffsetDeg +=
      (this.zoomFovOffsetDeg - this.smoothedZoomFovOffsetDeg) * (1 - Math.exp(-dt * 18));
    if (this.manualAimRecentTimer > 0) {
      this.manualAimRecentTimer = Math.max(0, this.manualAimRecentTimer - dt);
    }

    if (!this.animStrokeActive && !this.callbacks.isMenuOpen()) {
      this.processContinuousKeyboard(dt, table);
    }

    if (this.animStrokeActive) {
      this.animStrokeTime += dt;
      const pullAmp = Math.min(0.28, 0.055 + this.animTargetSpeedMs * 0.024);
      if (this.animStrokeTime < 0.2) {
        this.pullBackMeters = Math.sin((this.animStrokeTime / 0.2) * Math.PI) * (pullAmp * 0.35);
      } else if (this.animStrokeTime < 0.48) {
        const u = (this.animStrokeTime - 0.2) / 0.28;
        this.pullBackMeters = u * u * (3 - 2 * u) * pullAmp;
      } else if (this.animStrokeTime < 0.59) {
        const u = (this.animStrokeTime - 0.48) / 0.11;
        this.pullBackMeters = (1 - u * u) * pullAmp;
      } else {
        this.pullBackMeters = 0;
        this.animStrokeActive = false;
        this.callbacks.onExecuteShot(this.animTargetSpeedMs, 0, {
          backswingCm: Math.round(pullAmp * 100),
          peakForwardSpeedMs: this.animTargetSpeedMs,
          lateralDeviationDeg: 0,
          tempoRatingZh: '匀速校准出杆',
        });
      }
    } else if (!this.isStrokingMode) {
      this.pullBackMeters += (0 - this.pullBackMeters) * Math.min(1, dt * 16);
    }

    if (this.posture === 'overhead_2d') {
      const fov = 18;
      const aspect = Math.max(
        1.0,
        this.camera.aspect || window.innerWidth / Math.max(1, window.innerHeight)
      );
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      const tanHalfY = Math.tan((fov * 0.5 * Math.PI) / 180);
      const tanHalfX = tanHalfY * aspect;
      // Full-screen table-only framing: outer rails fill 96.8% of viewport width & 90.5% of height!
      const outerHalfX = table.playLength * 0.5 + 0.145;
      const outerHalfZ = table.playWidth * 0.5 + 0.145;
      const heightForX = outerHalfX / 0.968 / tanHalfX;
      const heightForZ = outerHalfZ / 0.905 / tanHalfY;
      const height = Math.max(heightForX, heightForZ);
      this.camera.position.set(0, height, 0.0004);
      this.camera.up.set(0, 0, -1);
      this.camera.lookAt(0, 0, 0);
      return;
    }

    this.camera.up.set(0, 1, 0);

    if (this.posture === 'free_walk') {
      this.applySpectatorGentleStep(dt, table);
      const fov = Math.max(
        18,
        Math.min(64, this.ergonomics.surveyFovDeg + this.smoothedZoomFovOffsetDeg)
      );
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.freeWalkPos);
      const lookX =
        this.freeWalkPos.x + Math.cos(this.freeWalkPitch) * Math.cos(this.freeWalkYaw);
      const lookY = this.freeWalkPos.y + Math.sin(this.freeWalkPitch);
      const lookZ =
        this.freeWalkPos.z + Math.cos(this.freeWalkPitch) * Math.sin(this.freeWalkYaw);
      this.camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    if (!cueBall) return;

    // When holding 'S' (shooting stance):
    // 1) Exit panoramic overview if active;
    // 2) If the player's current camera pitch is ALREADY within the comfortable adjustable shooting range
    //    (above cue-shaft clearance floor and `aimPitchDeltaDeg <= 13.5°`), DO NOT forcibly yank it to 0 — preserve their chosen sighting position!
    //    Only glide down to 0 if they were standing high above the shooting range (`aimPitchDeltaDeg > 13.5°`).
    // 3) Keep any S+LMB/RMB micro-adjustment (`headMicroYawRad`, `headMicroPitchDeg`) intact on release of mouse buttons during the current shot
    //    (resets cleanly on next turn via `resetSpinAndElevation()` or manually via `C`).
    if (this.isStrokingMode || this.animStrokeActive) {
      if (this.isPanoramicOverview) {
        this.capturePreTransitionCamera();
        this.isPanoramicOverview = false;
        this.aimPitchDeltaDeg = 0;
        this.shouldPullToStandardPitchOnS = false;
        this.armCameraPoseTransition(0.42);
      } else if (this.shouldPullToStandardPitchOnS) {
        this.aimPitchDeltaDeg += (0 - this.aimPitchDeltaDeg) * (1 - Math.exp(-dt * 10.5));
        if (Math.abs(this.aimPitchDeltaDeg) < 0.02) {
          this.aimPitchDeltaDeg = 0;
          this.shouldPullToStandardPitchOnS = false;
        }
      }
      this.glideAutoAzAuthority = 0;
    }

    // Cooperative C^2 Quintic Auto-Azimuth Integrator: yields smoothly (~80ms) on manual mouse input!
    if (this.glideAutoAzAuthority > 1e-3 || Math.abs(this.glideAutoAzVel) > 1e-4) {
      this.glideAutoAzElapsed += this.isStrokingMode ? dt * 3.0 : dt;
      const T = Math.max(0.2, this.glideAutoAzDuration);
      const uAz = Math.min(1, this.glideAutoAzElapsed / T);
      const duRate = uAz < 1 ? (30 * uAz * uAz * (1 - uAz) * (1 - uAz)) / T : 0;
      const desiredOmega = this.glideAutoAzAuthority * this.glideAutoAzTotal * duRate;
      const brakeRate = this.glideAutoAzAuthority < 0.98 ? 26.0 : 65.0;
      this.glideAutoAzVel +=
        (desiredOmega - this.glideAutoAzVel) * (1 - Math.exp(-dt * brakeRate));
      if (uAz >= 1 && this.glideAutoAzAuthority >= 0.98) {
        this.glideAutoAzAuthority = 0;
      }
      if (this.glideAutoAzAuthority <= 1e-3 && Math.abs(this.glideAutoAzVel) < 1e-3) {
        this.glideAutoAzAuthority = 0;
        this.glideAutoAzVel = 0;
      } else {
        this.aimAzimuthRad += this.glideAutoAzVel * dt;
        this.callbacks.onAimOrSpinChanged();
      }
    }

    const damp22 = 1 - Math.exp(-dt * 22);
    this.smoothedStanceDistOffsetM +=
      (this.stanceDistanceOffsetM - this.smoothedStanceDistOffsetM) * damp22;
    const minPitchNow = this.computeMinAllowedPitchDeg();
    const targetPitchDeg = this.orbitPitchDeg;
    this.smoothedOrbitPitchDeg +=
      (targetPitchDeg - this.smoothedOrbitPitchDeg) * damp22;
    if (this.smoothedOrbitPitchDeg < minPitchNow) {
      // Instantaneous physical floor contact when cue elevation rises over a rail or rear obstacle ball:
      // lifts camera directly on top of the cue shaft with zero transient lag through the wood!
      this.smoothedOrbitPitchDeg = minPitchNow;
    }
    this.smoothedMicroYawRad +=
      (this.headMicroYawRad - this.smoothedMicroYawRad) * damp22;
    this.smoothedMicroPitchDeg +=
      (this.headMicroPitchDeg - this.smoothedMicroPitchDeg) * damp22;

    const az = this.aimAzimuthRad;
    const fx = Math.cos(az);
    const fz = Math.sin(az);
    const rx = -fz;
    const rz = fx;

    const chinM = Math.max(0.045, this.ergonomics.chinHeightCm * 0.01);
    const eyeOffsetM = this.ergonomics.dominantEyeOffsetMm * 0.001;

    const cueElevRad = (this.effectiveElevationDeg * Math.PI) / 180;
    const cueElevSin = Math.sin(cueElevRad);
    const effPitchDeg = Math.max(minPitchNow, this.smoothedOrbitPitchDeg);
    const phiRad = (effPitchDeg * Math.PI) / 180;

    // Exact 1:1 physical eye geometry (ZERO tOrbit or +0.2*chinM inflation in standard shooting stance!):
    // At standard stance (`effPitchDeg === stdPitchDeg`), `tOrbit === 0`, `horizBack === baseStanceDist (~70cm)`,
    // and `vertOffset === chinM (~7.8cm above cue-ball center)`!
    const defaultStanceDist = this.getDefaultStanceDistM();
    const baseStanceDist = Math.max(
      0.34,
      Math.min(2.15, defaultStanceDist + this.smoothedStanceDistOffsetM)
    );
    const stdPitchDeg = this.computeStandardShootingPitchDeg();
    const tOrbit = Math.max(
      0,
      Math.min(1, (effPitchDeg - stdPitchDeg) / Math.max(10.0, 76.0 - stdPitchDeg))
    );
    const baseHypot = Math.hypot(baseStanceDist, chinM);
    const sphereRadius = baseHypot + 1.04 * Math.pow(tOrbit, 0.85);

    const horizBack = Math.cos(phiRad) * sphereRadius;
    const vertOffset = Math.sin(phiRad) * sphereRadius;

    // Zero lateral shift on forced or manual cue elevation (`elevSideClearM === 0`):
    // Sightline remains 100% centered in the vertical aiming plane directly over the cue shaft!
    const microHeadLeanM = Math.sin(this.smoothedMicroYawRad) * 0.13;
    const latOffset = eyeOffsetM * (1 - tOrbit * 0.7) + microHeadLeanM;

    const rawStanceCam = this.enforceCueShaftCameraClearance(
      cueBall,
      cueBall.pos.x - fx * horizBack + rx * latOffset,
      Math.max(cueBall.pos.y + 0.036, cueBall.pos.y + vertOffset),
      cueBall.pos.z - fz * horizBack + rz * latOffset
    );
    const stanceCamX = rawStanceCam.x;
    const stanceCamY = rawStanceCam.y;
    const stanceCamZ = rawStanceCam.z;

    const gazeAz = az + this.smoothedMicroYawRad * 0.65;
    const gfx = Math.cos(gazeAz);
    const gfz = Math.sin(gazeAz);
    const forwardLeadM =
      0.26 * Math.pow(1 - tOrbit, 1.5) * (1 - cueElevSin * 0.5) +
      Math.abs(this.smoothedMicroYawRad) * 0.35;
    const stanceLookX = cueBall.pos.x + gfx * forwardLeadM + rx * latOffset * 0.22;
    const stanceLookY = cueBall.pos.y * 1.05 + this.smoothedMicroPitchDeg * 0.004;
    const stanceLookZ = cueBall.pos.z + gfz * forwardLeadM + rz * latOffset * 0.22;

    let pivX = cueBall.pos.x;
    const pivY = cueBall.pos.y;
    let pivZ = cueBall.pos.z;
    let finalCamX = stanceCamX;
    let finalCamY = stanceCamY;
    let finalCamZ = stanceCamZ;
    let finalLookX = stanceLookX;
    let finalLookY = stanceLookY;
    let finalLookZ = stanceLookZ;
    const stanceBaseFov =
      this.ergonomics.stanceFovDeg +
      (this.ergonomics.surveyFovDeg - this.ergonomics.stanceFovDeg) * tOrbit;
    let baseFov = stanceBaseFov;

    if (this.isPanoramicOverview) {
      // High 360°-rotatable & WASD-pannable Panoramic Full-Table Overview (Right-Click toggle!)
      const panDamp = 1 - Math.exp(-dt * 24);
      this.smoothedPanoramicDistOffsetM +=
        (this.panoramicDistOffsetM - this.smoothedPanoramicDistOffsetM) * panDamp;
      this.smoothedPanoramicPanX +=
        (this.panoramicPanX - this.smoothedPanoramicPanX) * panDamp;
      this.smoothedPanoramicPanZ +=
        (this.panoramicPanZ - this.smoothedPanoramicPanZ) * panDamp;

      const panPhi = (this.panoramicPitchDeg * Math.PI) / 180;
      const panR = Math.max(
        0.95,
        Math.min(
          table.playLength * 1.15 + 1.35,
          table.playLength * 0.65 + 0.62 + this.smoothedPanoramicDistOffsetM
        )
      );
      const panPivotX = cueBall.pos.x * 0.22 + this.smoothedPanoramicPanX;
      const panPivotZ = cueBall.pos.z * 0.22 + this.smoothedPanoramicPanZ;
      pivX = panPivotX;
      pivZ = panPivotZ;
      finalCamX = panPivotX - Math.cos(this.panoramicYawRad) * Math.cos(panPhi) * panR;
      finalCamZ = panPivotZ - Math.sin(this.panoramicYawRad) * Math.cos(panPhi) * panR;
      finalCamY = Math.sin(panPhi) * panR;
      finalLookX = panPivotX;
      finalLookY = 0.02;
      finalLookZ = panPivotZ;
      baseFov = this.ergonomics.surveyFovDeg;
    }

    let finalFov = Math.max(15, Math.min(62, baseFov + this.smoothedZoomFovOffsetDeg));

    // Inertialized Cylindrical + Spherical-Gaze Transition (zero frame-0 snap, zero chord whip, 100% 1:1 mouse response!)
    if (this.isGlidingToStance) {
      const rt = Math.hypot(finalCamX - pivX, finalCamZ - pivZ);
      const angT =
        rt > 1e-4 ? Math.atan2(finalCamZ - pivZ, finalCamX - pivX) : this.aimAzimuthRad + Math.PI;
      const ht = finalCamY - pivY;

      if (this.transPendingInit) {
        this.transPendingInit = false;
        const r0 = Math.hypot(this.transCapturePos.x - pivX, this.transCapturePos.z - pivZ);
        const ang0 =
          r0 > 1e-4
            ? Math.atan2(this.transCapturePos.z - pivZ, this.transCapturePos.x - pivX)
            : angT;
        const h0 = this.transCapturePos.y - pivY;
        this.transDeltaAngle0 = Math.atan2(Math.sin(ang0 - angT), Math.cos(ang0 - angT));
        this.transDeltaRadius0 = r0 - rt;
        this.transDeltaHeight0 = h0 - ht;
        this.transDeltaFov0 = this.transCaptureFov - finalFov;

        const refDx0 = finalLookX - this.transCapturePos.x;
        const refDy0 = finalLookY - this.transCapturePos.y;
        const refDz0 = finalLookZ - this.transCapturePos.z;
        const refLen0 = Math.hypot(refDx0, refDy0, refDz0) || 1;
        const refYaw0 = Math.atan2(refDz0 / refLen0, refDx0 / refLen0);
        const refPitch0 = Math.asin(Math.max(-0.995, Math.min(0.995, refDy0 / refLen0)));
        const capYaw0 = Math.atan2(this.transCaptureDir.z, this.transCaptureDir.x);
        const capPitch0 = Math.asin(
          Math.max(-0.995, Math.min(0.995, this.transCaptureDir.y))
        );
        this.transDeltaGazeYaw0 = Math.atan2(
          Math.sin(capYaw0 - refYaw0),
          Math.cos(capYaw0 - refYaw0)
        );
        this.transDeltaGazePitch0 = capPitch0 - refPitch0;
      }

      const manualAccel = this.manualAimRecentTimer > 0 ? 2.6 : 1.0;
      this.transElapsed += dt * (this.isStrokingMode ? 2.8 : manualAccel);
      const u = Math.min(1, this.transElapsed / Math.max(0.18, this.transDuration));
      // Quintic smootherstep: 0 velocity & 0 acceleration at both endpoints!
      const e = u * u * u * (u * (u * 6 - 15) + 10);
      const w = 1 - e;
      const wGaze = Math.pow(w, 1.35);

      const outArc =
        Math.sin(Math.PI * e) * Math.min(0.22, Math.abs(this.transDeltaAngle0) * 0.09);
      const ang = angT + this.transDeltaAngle0 * w;
      const r = Math.max(0.08, rt + this.transDeltaRadius0 * w + outArc);

      finalCamX = pivX + Math.cos(ang) * r;
      finalCamZ = pivZ + Math.sin(ang) * r;
      finalCamY = Math.max(0.08, pivY + ht + this.transDeltaHeight0 * w);
      if (!this.isPanoramicOverview) {
        const safeTransCam = this.enforceCueShaftCameraClearance(
          cueBall,
          finalCamX,
          finalCamY,
          finalCamZ
        );
        finalCamX = safeTransCam.x;
        finalCamY = safeTransCam.y;
        finalCamZ = safeTransCam.z;
      }
      finalFov = finalFov + this.transDeltaFov0 * w;

      const refDx = finalLookX - finalCamX;
      const refDy = finalLookY - finalCamY;
      const refDz = finalLookZ - finalCamZ;
      const refLen = Math.hypot(refDx, refDy, refDz) || 1;
      const gazeYaw =
        Math.atan2(refDz / refLen, refDx / refLen) + this.transDeltaGazeYaw0 * wGaze;
      const gazePitch = Math.max(
        -1.48,
        Math.min(
          1.28,
          Math.asin(Math.max(-0.995, Math.min(0.995, refDy / refLen))) +
            this.transDeltaGazePitch0 * wGaze
        )
      );
      const cosP = Math.cos(gazePitch);
      const gDirX = cosP * Math.cos(gazeYaw);
      const gDirY = Math.sin(gazePitch);
      const gDirZ = cosP * Math.sin(gazeYaw);

      if (u >= 1) {
        this.isGlidingToStance = false;
      }

      this.camera.position.set(finalCamX, finalCamY, finalCamZ);
      this.camera.lookAt(finalCamX + gDirX, finalCamY + gDirY, finalCamZ + gDirZ);
      if (Math.abs(this.camera.fov - finalFov) > 0.02) {
        this.camera.fov = finalFov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    this.camera.position.set(finalCamX, finalCamY, finalCamZ);
    this.camera.lookAt(finalLookX, finalLookY, finalLookZ);

    if (Math.abs(this.camera.fov - finalFov) > 0.02) {
      this.camera.fov = finalFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public updateDuringLiveShot(
    dt: number,
    simTime: number,
    balls: BallState[],
    activeCueBallId: number,
    table?: TableBlueprint
  ): void {
    if (this.posture === 'overhead_2d') return;
    this.smoothedZoomFovOffsetDeg +=
      (this.zoomFovOffsetDeg - this.smoothedZoomFovOffsetDeg) * (1 - Math.exp(-dt * 18));
    if (this.posture === 'free_walk') {
      if (table) {
        this.applySpectatorGentleStep(dt, table);
        if (!this.callbacks.isMenuOpen()) {
          this.processContinuousKeyboard(dt, table);
        }
      }
      const fov = Math.max(
        18,
        Math.min(64, this.ergonomics.surveyFovDeg + this.smoothedZoomFovOffsetDeg)
      );
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.freeWalkPos);
      const lookX =
        this.freeWalkPos.x + Math.cos(this.freeWalkPitch) * Math.cos(this.freeWalkYaw);
      const lookY = this.freeWalkPos.y + Math.sin(this.freeWalkPitch);
      const lookZ =
        this.freeWalkPos.z + Math.cos(this.freeWalkPitch) * Math.sin(this.freeWalkYaw);
      this.camera.lookAt(lookX, lookY, lookZ);
      return;
    }
    if (simTime < this.lastLiveShotTime) {
      // New shot just started: record initial stance forward axis & active on-table ball set
      this.initialShotForward.set(Math.cos(this.aimAzimuthRad), Math.sin(this.aimAzimuthRad));
      this.recentPotWatchers = [];
      this.hasLiveSmoothedFocus = false;
      this.prevLiveBallIds.clear();
      for (const b of balls) {
        if (b.phase !== 'potted' && b.phase !== 'off_table') {
          this.prevLiveBallIds.add(b.id);
        }
      }
    }
    this.lastLiveShotTime = simTime;

    // Record newly potted balls so camera keeps framing the pocket for 0.6s while the ball drops!
    for (const b of balls) {
      if (b.phase === 'potted' && this.prevLiveBallIds.has(b.id)) {
        this.prevLiveBallIds.delete(b.id);
        this.recentPotWatchers.push({
          x: b.pos.x,
          y: 0.0,
          z: b.pos.z,
          expireSimTime: simTime + 0.6,
        });
      }
    }
    this.recentPotWatchers = this.recentPotWatchers.filter((w) => simTime < w.expireSimTime);

    if (simTime < 0.015) return;

    const activeTable = table ?? this.liveTableRef;
    const maxFx = activeTable ? activeTable.playLength * 0.5 + 0.45 : 1.8;
    const maxFz = activeTable ? activeTable.playWidth * 0.5 + 0.45 : 1.1;

    const cb = balls.find(
      (b) => b.id === activeCueBallId && b.phase !== 'potted' && b.phase !== 'off_table'
    );

    // Collect Joint Action Set: Cue Ball + ALL currently moving object balls + recently potted pockets!
    const actionPts: Array<{
      x: number;
      y: number;
      z: number;
      weight: number;
      mustFit: boolean;
    }> = [];

    if (cb) {
      const cbSpd = Math.hypot(cb.vel.x, cb.vel.z);
      const isOff = cb.offTableSince !== undefined;
      actionPts.push({
        x: Math.max(-maxFx, Math.min(maxFx, cb.pos.x)),
        y: isOff ? Math.max(-0.36, cb.pos.y) : cb.pos.y,
        z: Math.max(-maxFz, Math.min(maxFz, cb.pos.z)),
        weight: 1.05 + Math.min(2.2, cbSpd * 0.35),
        mustFit: !isOff,
      });
    }

    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.id === activeCueBallId || b.phase === 'potted' || b.phase === 'off_table') continue;
      const spd = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
      if (spd > 0.0025 || b.phase === 'falling_pocket') {
        const isOff = b.offTableSince !== undefined;
        // C^1 smoothstep fade [0.0025 .. 0.060 m/s] eliminates 1-frame focus snaps when object balls settle!
        const uSpd =
          b.phase === 'falling_pocket'
            ? 1.0
            : Math.min(1, Math.max(0, (spd - 0.0025) / 0.0575));
        const smoothW = uSpd * uSpd * (3 - 2 * uSpd);
        actionPts.push({
          x: Math.max(-maxFx, Math.min(maxFx, b.pos.x)),
          y: isOff ? Math.max(-0.36, b.pos.y) : Math.max(-0.03, b.pos.y),
          z: Math.max(-maxFz, Math.min(maxFz, b.pos.z)),
          weight: smoothW * (1.15 + Math.min(3.4, spd * 0.85)),
          mustFit: !isOff && (b.phase === 'falling_pocket' || spd > 0.032),
        });
      }
    }

    for (const w of this.recentPotWatchers) {
      const rem = Math.max(0, (w.expireSimTime - simTime) / 0.6);
      actionPts.push({
        x: Math.max(-maxFx, Math.min(maxFx, w.x)),
        y: w.y,
        z: Math.max(-maxFz, Math.min(maxFz, w.z)),
        weight: 0.9 * rem,
        mustFit: rem > 0.25,
      });
    }

    if (actionPts.length === 0) return;

    let sumW = 0;
    let wx = 0;
    let wy = 0;
    let wz = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let fitCount = 0;

    for (const p of actionPts) {
      sumW += p.weight;
      wx += p.x * p.weight;
      wy += p.y * p.weight;
      wz += p.z * p.weight;
      if (p.mustFit) {
        fitCount++;
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
    }

    const centX = wx / Math.max(1e-5, sumW);
    const centY = wy / Math.max(1e-5, sumW);
    const centZ = wz / Math.max(1e-5, sumW);
    const envMidX = fitCount > 0 ? 0.5 * (minX + maxX) : centX;
    const envMidZ = fitCount > 0 ? 0.5 * (minZ + maxZ) : centZ;
    const span = fitCount > 1 ? Math.hypot(maxX - minX, maxZ - minZ) : 0;

    // Stand up naturally proportional to ball spread across the table (0.76m .. 1.48m) & widen FOV!
    const desiredStandY = Math.min(1.48, 0.76 + span * 0.26);
    if (simTime > 0.04 && this.camera.position.y < desiredStandY) {
      this.camera.position.y +=
        (desiredStandY - this.camera.position.y) * (1 - Math.exp(-dt * 5.6));
    }
    const targetLiveFov = Math.max(
      this.camera.fov,
      Math.min(58, this.ergonomics.surveyFovDeg + span * 2.5)
    );
    if (Math.abs(this.camera.fov - targetLiveFov) > 0.05) {
      this.camera.fov += (targetLiveFov - this.camera.fov) * (1 - Math.exp(-dt * 6.8));
      this.camera.updateProjectionMatrix();
    }

    // Step camera back if ANY tracked ball approaches closer than 0.62m along shot/view axis
    const curDir = new THREE.Vector3();
    this.camera.getWorldDirection(curDir);
    let hDirX = curDir.x;
    let hDirZ = curDir.z;
    const hLen = Math.hypot(hDirX, hDirZ);
    if (hLen > 1e-4) {
      hDirX /= hLen;
      hDirZ /= hLen;
    } else {
      hDirX = this.initialShotForward.x;
      hDirZ = this.initialShotForward.y;
    }

    let minAlong = Infinity;
    for (const p of actionPts) {
      if (!p.mustFit) continue;
      const dxCam = p.x - this.camera.position.x;
      const dzCam = p.z - this.camera.position.z;
      const along = dxCam * hDirX + dzCam * hDirZ;
      if (along < minAlong) minAlong = along;
    }
    const reqMinAlong = Math.min(1.15, 0.62 + span * 0.16);
    if (minAlong < reqMinAlong) {
      const pushBack =
        minAlong < 0.54
          ? 0.54 - minAlong + 0.08 * (1 - Math.exp(-dt * 16.0))
          : (reqMinAlong - minAlong) * (1 - Math.exp(-dt * 13.0));
      this.camera.position.x = Math.max(-5.8, Math.min(5.8, this.camera.position.x - hDirX * pushBack));
      this.camera.position.z = Math.max(-4.6, Math.min(4.6, this.camera.position.z - hDirZ * pushBack));
    }

    // Focus halfway between action-weighted centroid and bounding-box midpoint, exponentially damped for silky tracking!
    const rawFocusX = centX * 0.46 + envMidX * 0.54;
    const rawFocusY = centY;
    const rawFocusZ = centZ * 0.46 + envMidZ * 0.54;
    if (!this.hasLiveSmoothedFocus) {
      this.liveSmoothedFocus.set(rawFocusX, rawFocusY, rawFocusZ);
      this.hasLiveSmoothedFocus = true;
    } else {
      const focusAlpha = 1 - Math.exp(-dt * 16.0);
      this.liveSmoothedFocus.x += (rawFocusX - this.liveSmoothedFocus.x) * focusAlpha;
      this.liveSmoothedFocus.y += (rawFocusY - this.liveSmoothedFocus.y) * focusAlpha;
      this.liveSmoothedFocus.z += (rawFocusZ - this.liveSmoothedFocus.z) * focusAlpha;
    }
    const focusX = this.liveSmoothedFocus.x;
    const focusY = this.liveSmoothedFocus.y;
    const focusZ = this.liveSmoothedFocus.z;

    const desiredDir = new THREE.Vector3(
      focusX - this.camera.position.x,
      focusY - this.camera.position.y,
      focusZ - this.camera.position.z
    );
    if (desiredDir.lengthSq() > 1e-6) {
      desiredDir.normalize();
      const dot = Math.max(-1, Math.min(1, curDir.dot(desiredDir)));
      const angleRad = Math.acos(dot);
      const angleDeg = (angleRad * 180) / Math.PI;
      const halfFovDeg = (this.camera.fov || 48) * 0.5;
      const edgeUrgency = Math.max(
        0,
        (angleDeg - halfFovDeg * 0.25) / Math.max(4, halfFovDeg * 0.28)
      );
      const trackRate = 13.5 + Math.min(34.0, edgeUrgency * edgeUrgency * 11.0);
      const alpha = 1 - Math.exp(-dt * trackRate);
      curDir.lerp(desiredDir, alpha).normalize();
      this.camera.lookAt(
        this.camera.position.x + curDir.x,
        this.camera.position.y + curDir.y,
        this.camera.position.z + curDir.z
      );
    }

    // Joint Multi-Ball Frustum Envelope Check: if simultaneous moving balls + cue ball span wider than
    // 78% of the screen frustum, smoothly step back & elevate so ZERO moving balls fall into a blind spot!
    if (fitCount >= 1) {
      this.camera.updateMatrixWorld();
      this.camera.updateProjectionMatrix();
      const tmpV = new THREE.Vector3();
      let worstRatio = 0;
      for (const p of actionPts) {
        if (!p.mustFit) continue;
        tmpV.set(p.x, p.y, p.z).project(this.camera);
        const rx = Math.abs(tmpV.x) / 0.78;
        const ry = Math.abs(tmpV.y) / 0.76;
        const r = tmpV.z > 1.0 ? 2.0 : Math.max(rx, ry);
        if (r > worstRatio) worstRatio = r;
      }
      if (worstRatio > 1.0) {
        const needPull = Math.min(0.32, (worstRatio - 1.0) * 1.45) * (1 - Math.exp(-dt * 14.0));
        this.camera.position.x = Math.max(-5.8, Math.min(5.8, this.camera.position.x - hDirX * needPull));
        this.camera.position.z = Math.max(-4.6, Math.min(4.6, this.camera.position.z - hDirZ * needPull));
        this.camera.position.y = Math.min(1.64, this.camera.position.y + needPull * 0.36);
        this.camera.lookAt(
          this.camera.position.x + curDir.x,
          this.camera.position.y + curDir.y,
          this.camera.position.z + curDir.z
        );
      }
    }
  }

  private bindEvents(): void {
    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.domElement;
      document.body.classList.toggle('pointer-locked', this.isPointerLocked);
    });

    (window as unknown as Record<string, unknown>).__NATIVE_MOUSE_DELTA__ = (
      dx: number,
      dy: number,
      dtMs?: number
    ) => {
      if (!this.callbacks.isMenuOpen() && !this.callbacks.isReplayActive?.()) {
        this.handleMouseDelta(dx, dy, dtMs);
      }
    };

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        if (this.isHelpPinned) {
          this.isHelpPinned = false;
          this.isHoldingHelp = false;
          return;
        }
        this.callbacks.onTogglePauseMenu();
        return;
      }

      if (e.code === 'KeyK' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleCueArmory();
        return;
      }

      if (this.callbacks.isMenuOpen()) {
        if ((e.code === 'KeyH' || (e.code === 'Slash' && e.shiftKey)) && !e.repeat && this.isHelpPinned) {
          this.isHelpPinned = false;
          this.isHoldingHelp = false;
        }
        return;
      }

      if (this.callbacks.isReplayActive?.()) {
        if (!e.metaKey && !e.ctrlKey && e.code !== 'F11' && e.code !== 'F12') {
          e.preventDefault();
        }
        this.keysDown.add(e.code);
        if (e.code === 'KeyP' && !e.repeat) {
          this.callbacks.onToggleReplay();
        } else if (e.code === 'Space' && !e.repeat) {
          this.callbacks.onReplayTogglePause?.();
        } else if ((e.code === 'KeyH' || (e.code === 'Slash' && e.shiftKey)) && !e.repeat) {
          this.helpKeyDownAtMs = performance.now();
          this.isHoldingHelp = true;
        }
        return;
      }

      if (!e.metaKey && !e.ctrlKey && e.code !== 'F11' && e.code !== 'F12') {
        // Consume every held/repeated gameplay key event so macOS WKWebView/AppKit never fires NSBeep()!
        e.preventDefault();
      }
      this.keysDown.add(e.code);

      const isCursorUnlockKey =
        e.code === 'KeyF' ||
        e.code === 'KeyO' ||
        e.code === 'KeyT' ||
        e.code === 'KeyP' ||
        e.code === 'KeyH' ||
        e.code === 'Slash';
      if (
        !this.isPointerLocked &&
        this.posture !== 'overhead_2d' &&
        !this.isHelpPinned &&
        !isCursorUnlockKey &&
        (window as unknown as Record<string, unknown>).__IS_NATIVE_MACOS_APP__
      ) {
        this.requestTablePointerLock();
      }

      if (
        (e.code === 'Digit5' || e.code === 'Digit6' || e.code === 'Digit7') &&
        !e.repeat
      ) {
        const digit = parseInt(e.code.replace('Digit', ''), 10) as 5 | 6 | 7;
        if (this.callbacks.onFoulDecisionHotkey?.(digit)) {
          return;
        }
      }

      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onRetryLastShot();
        return;
      }

      if (e.code === 'KeyG' && !e.repeat) {
        this.callbacks.onCycleAimAidPreset();
        return;
      }

      if (e.code === 'KeyS' && !e.repeat) {
        if (!this.liveCanPlayerAim) return;
        // In Right-Click Panoramic Overview (`右键俯视`) or Free-Walk (`自由移动`), 'S' is WASD backward movement!
        // Click Right-Mouse again (or press C / Space) to return to shooting stance on the cue stick.
        if (this.posture === 'free_walk' || this.isPanoramicOverview) {
          return;
        }
        if (this.posture === 'overhead_2d') {
          this.setPosture('stance');
        }
        this.beginManualStroke();
        if (this.isLmbHeld || this.isRmbHeld) {
          this.isHeadMicroLooking = true;
        }
      } else if (e.code === 'KeyE' && !e.repeat) {
        if (!this.liveCanPlayerAim) return;
        const now = performance.now();
        if (now - this.lastETapMs < 270) {
          this.tipOffsetX = 0;
          this.tipOffsetY = 0;
          this.callbacks.onAimOrSpinChanged();
        }
        this.lastETapMs = now;
        this.isAdjustingSpin = true;
        this.lastSpinEditTime = now;
      } else if (e.code === 'KeyB' && !e.repeat) {
        if (!this.liveCanPlayerAim) return;
        const now = performance.now();
        if (now - this.lastBTapMs < 270) {
          this.userElevationDeg = 0;
          this.bridgeDistanceM = 0.24;
          this.callbacks.onAimOrSpinChanged();
        }
        this.lastBTapMs = now;
        this.isAdjustingBridge = true;
        this.lastBridgeEditTime = now;
      } else if (e.code === 'KeyV' && !e.repeat) {
        this.isFreeViewing = true;
        if (this.posture !== 'free_walk') {
          this.setPosture('free_walk');
        }
      } else if (e.code === 'KeyM' && !e.repeat) {
        if (!this.liveBallInHandZone && !this.sandboxDragEnabled) {
          this.callbacks.onBlockedBallMoveHint?.();
        } else {
          this.isMovingBallKey = true;
          this.activeMoveBallId = null;
        }
      } else if ((e.code === 'KeyH' || (e.code === 'Slash' && e.shiftKey)) && !e.repeat) {
        this.helpKeyDownAtMs = performance.now();
        this.isHoldingHelp = true;
      } else if ((e.code === 'KeyF' || e.code === 'KeyO' || e.code === 'KeyT') && !e.repeat) {
        this.toggleOverheadTacticalView();
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (this.posture === 'free_walk' || this.posture === 'overhead_2d' || this.isPanoramicOverview) {
          this.capturePreTransitionCamera();
          this.isPanoramicOverview = false;
          this.panoramicPanX = 0;
          this.panoramicPanZ = 0;
          this.setPosture('stance', false);
          this.armCameraPoseTransition(0.54);
        } else {
          this.capturePreTransitionCamera();
          this.aimPitchDeltaDeg = this.aimPitchDeltaDeg < 10 ? 22.0 : 0;
          this.armCameraPoseTransition(0.44);
        }
      } else if (e.code === 'KeyZ' && !e.metaKey && !e.ctrlKey && !e.repeat) {
        this.zoomFovOffsetDeg = this.zoomFovOffsetDeg < -8 ? 0 : -20;
      } else if (e.code === 'KeyC' && !e.repeat) {
        this.resetCameraToStandardStance();
      } else if (e.code === 'KeyX' && !e.repeat) {
        this.callbacks.onChalkCue();
      } else if (e.code === 'Tab' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onCycleCueBall();
      } else if (e.code === 'KeyP' && !e.repeat) {
        this.callbacks.onToggleReplay();
      } else if (
        (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4') &&
        !e.repeat
      ) {
        const slot = parseInt(e.code.replace('Digit', ''), 10) - 1;
        this.callbacks.onSwitchCueSlot(slot);
      } else if (e.code === 'Digit0' && !e.repeat) {
        this.resetSpinAndElevation();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
      if (e.code === 'KeyS') {
        this.isStrokingMode = false;
        this.shouldPullToStandardPitchOnS = false;
        this.isHeadMicroLooking = false;
        this.strokeHistory = [];
      } else if (e.code === 'KeyE') {
        this.isAdjustingSpin = false;
        this.lastSpinEditTime = performance.now();
      } else if (e.code === 'KeyB') {
        this.isAdjustingBridge = false;
        this.lastBridgeEditTime = performance.now();
      } else if (e.code === 'KeyV') {
        this.isFreeViewing = false;
      } else if (e.code === 'KeyM') {
        this.isMovingBallKey = false;
        this.activeMoveBallId = null;
      } else if (e.code === 'KeyH' || e.code === 'Slash') {
        const heldMs = performance.now() - this.helpKeyDownAtMs;
        if (heldMs < 280) {
          // Quick tap toggles the Unified Keybinding Guide open/closed!
          this.isHelpPinned = !this.isHelpPinned;
          this.isHoldingHelp = this.isHelpPinned;
          if (this.isHelpPinned) {
            this.releasePointerLock();
          }
        } else {
          // Long hold closes on key release
          this.isHelpPinned = false;
          this.isHoldingHelp = false;
        }
      }
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.isStrokingMode = false;
      this.isAdjustingSpin = false;
      this.isAdjustingBridge = false;
      this.isFreeViewing = false;
      this.isMovingBallKey = false;
      this.isHoldingHelp = false;
      this.isLmbHeld = false;
      this.isRmbHeld = false;
      this.isHeadMicroLooking = false;
      this.hasLastClientPos = false;
    });

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener('mousedown', (e) => {
      if (this.callbacks.isMenuOpen()) return;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      this.hasLastClientPos = true;

      if (this.isHelpPinned) {
        this.isHelpPinned = false;
        this.isHoldingHelp = false;
      }

      // Interactive Replay Camera (`P`): cursor stays 100% visible, Left-drag orbits 360°, Right/Middle-drag pans!
      if (this.callbacks.isReplayActive?.()) {
        e.preventDefault();
        if (e.button === 0) {
          this.isLmbHeld = true;
          document.body.classList.add('replay-dragging');
        } else if (e.button === 2 || e.button === 1) {
          this.isRmbHeld = true;
          document.body.classList.add('replay-dragging');
        }
        return;
      }

      // Locked 2D Top-Down Tactical Cursor View (`F`): visible custom arrow cursor selects Pocket / Ball!
      if (this.posture === 'overhead_2d') {
        e.preventDefault();
        if (e.button === 0) {
          this.callbacks.onOverheadPointerClick?.(e.clientX, e.clientY);
        } else if (e.button === 2 || e.button === 1) {
          this.setPosture('stance');
        }
        return;
      }

      if (!this.isPointerLocked) {
        this.requestTablePointerLock();
      }

      if (e.button === 1) {
        e.preventDefault();
        if (this.liveCanPlayerAim) {
          this.resetCameraToStandardStance();
        }
        return;
      }

      if (e.button === 0) {
        this.isLmbHeld = true;
        if (this.isStrokingMode && this.liveCanPlayerAim) {
          // Holding S + LMB = Micro-adjust head gaze while cue stick stays locked!
          this.isHeadMicroLooking = true;
        }
      } else if (e.button === 2) {
        this.isRmbHeld = true;
        if (this.isStrokingMode && this.liveCanPlayerAim) {
          // Holding S + RMB = Micro-adjust head gaze while cue stick stays locked!
          this.isHeadMicroLooking = true;
        } else if (this.posture === 'free_walk') {
          // In Spectator / Free-Walk camera (e.g. during opponent AI's turn):
          // Hold RMB = translate camera position freely; Hold LMB = zoom/dolly distance!
          this.spectatorStepTimer = 0;
        } else {
          // ShootersPool Right-Click in aiming stance: instant toggle into/out of Panoramic Overview!
          this.togglePanoramicOverview();
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isLmbHeld = false;
        if (!this.keysDown.has('KeyV')) {
          this.isFreeViewing = false;
        }
      } else if (e.button === 2 || e.button === 1) {
        this.isRmbHeld = false;
      }
      if (!this.isLmbHeld && !this.isRmbHeld) {
        this.isHeadMicroLooking = false;
        document.body.classList.remove('replay-dragging');
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.callbacks.isMenuOpen()) {
        this.hasLastClientPos = false;
        return;
      }
      if (this.callbacks.isReplayActive?.()) {
        let rdx = 0;
        let rdy = 0;
        if (this.hasLastClientPos) {
          rdx = e.clientX - this.lastClientX;
          rdy = e.clientY - this.lastClientY;
        }
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        this.hasLastClientPos = true;
        if (rdx !== 0 || rdy !== 0) {
          if (this.isLmbHeld) {
            this.callbacks.onReplayOrbitDrag?.(rdx, rdy);
          } else if (this.isRmbHeld) {
            this.callbacks.onReplayPanDrag?.(rdx, rdy);
          }
        }
        return;
      }
      if (this.posture === 'overhead_2d') {
        this.callbacks.onOverheadPointerHover?.(e.clientX, e.clientY);
        return;
      }
      if ((window as unknown as Record<string, unknown>).__NATIVE_POINTER_LOCKED__) {
        return;
      }

      // Native macOS Desktop App Seamless Re-Capture:
      // After switching to another app and returning to PureCue, moving the mouse inside the active 3D table
      // (outside top window chrome & HUD corner buttons) automatically re-engages boundless CoreGraphics delta capture
      // so aiming NEVER dies at the window border!
      if (
        (window as unknown as Record<string, unknown>).__IS_NATIVE_MACOS_APP__ &&
        document.hasFocus() &&
        e.clientY > 18 &&
        !(e.target as HTMLElement | null)?.closest?.('.hud-interactive')
      ) {
        this.requestTablePointerLock();
        return;
      }

      let dx = 0;
      let dy = 0;
      if (document.pointerLockElement === this.domElement) {
        dx = e.movementX;
        dy = e.movementY;
      } else {
        if (this.hasLastClientPos) {
          dx = e.clientX - this.lastClientX;
          dy = e.clientY - this.lastClientY;
        }
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        this.hasLastClientPos = true;
      }

      if (dx === 0 && dy === 0) return;
      this.handleMouseDelta(dx, dy);
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.callbacks.isMenuOpen()) return;
        e.preventDefault();
        if (this.callbacks.isReplayActive?.()) {
          this.callbacks.onReplayWheelZoom?.(e.deltaY);
          return;
        }
        if (this.isFreeViewing && this.posture === 'free_walk') {
          this.freeWalkPos.y = Math.max(
            0.14,
            Math.min(2.35, this.freeWalkPos.y - e.deltaY * 0.0018 * this.ergonomics.freeLookSensitivity)
          );
          return;
        }
        // Allow deep macro zoom (-25 deg -> 16 deg ultra-telephoto macro inspection of cloth & balls!)
        this.zoomFovOffsetDeg = Math.max(
          -25,
          Math.min(14, this.zoomFovOffsetDeg + e.deltaY * 0.018 * this.ergonomics.zoomSensitivity)
        );
      },
      { passive: false }
    );

    let touchLastX = 0;
    let touchLastY = 0;
    this.domElement.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) {
          touchLastX = e.touches[0].clientX;
          touchLastY = e.touches[0].clientY;
        }
      },
      { passive: true }
    );
    this.domElement.addEventListener(
      'touchmove',
      (e) => {
        if (this.callbacks.isMenuOpen()) return;
        e.preventDefault();
        if (e.touches.length === 1) {
          const dx = e.touches[0].clientX - touchLastX;
          const dy = e.touches[0].clientY - touchLastY;
          touchLastX = e.touches[0].clientX;
          touchLastY = e.touches[0].clientY;
          this.handleMouseDelta(dx * 0.85, dy * 0.85);
        }
      },
      { passive: false }
    );
  }

  /**
   * Hard 3D Tapered-Capsule Cue-Shaft Clearance Guard (1:1 unified with `CueRenderer.updatePose`):
   * Guarantees `camera.position` NEVER intersects, clips via `camera.near` (12mm), or drops underneath
   * the 3D cue shaft mesh across ALL elevations, spins, backswing positions, micro-looks, and transitions.
   * Lifts strictly along `+uCue` (`uCue · rightVec === 0`), introducing 0.000mm lateral shift!
   */
  public enforceCueShaftCameraClearance(
    cueBall: BallState,
    camX: number,
    camY: number,
    camZ: number
  ): { x: number; y: number; z: number } {
    const elevRad = Math.max(0, Math.min(82, this.effectiveElevationDeg)) * (Math.PI / 180);
    const cosE = Math.cos(elevRad);
    const sinE = Math.sin(elevRad);

    const fhX = Math.cos(this.aimAzimuthRad);
    const fhZ = Math.sin(this.aimAzimuthRad);
    const rightX = -fhZ;
    const rightZ = fhX;

    // Exact cue basis matching CueRenderer.updatePose:
    const dCueX = cosE * fhX;
    const dCueY = -sinE;
    const dCueZ = cosE * fhZ;

    const uCueX = sinE * fhX;
    const uCueY = cosE;
    const uCueZ = sinE * fhZ;

    const { ux, uy } = this.getClampedTipSpinUnit();
    const R = cueBall.radius;
    const a = ux * 0.8 * R;
    const b = uy * 0.8 * R;
    const c = Math.sqrt(Math.max(0.05 * R * R, R * R - a * a - b * b));
    const tipGap = 0.003 + Math.max(0, this.pullBackMeters);

    const tipX = cueBall.pos.x + rightX * a + uCueX * b - dCueX * (c + tipGap);
    const tipY = cueBall.pos.y + uCueY * b - dCueY * (c + tipGap);
    const tipZ = cueBall.pos.z + rightZ * a + uCueZ * b - dCueZ * (c + tipGap);

    const relX = camX - tipX;
    const relY = camY - tipY;
    const relZ = camZ - tipZ;

    // Station `s` along cue shaft from tip (0) toward butt/extension (1.76m)
    const sRaw = -(relX * dCueX + relY * dCueY + relZ * dCueZ);
    if (sRaw < -0.05 || sRaw > 1.82) {
      return { x: camX, y: camY, z: camZ };
    }
    const s = Math.max(0, Math.min(1.75, sRaw));

    const qX = tipX - dCueX * s;
    const qY = tipY - dCueY * s;
    const qZ = tipZ - dCueZ * s;

    const dx = camX - qX;
    const dy = camY - qY;
    const dz = camZ - qZ;

    const perpLat = dx * rightX + dz * rightZ;
    const perpUp = dx * uCueX + dy * uCueY + dz * uCueZ;

    const shaftOuterR = 0.0072 + 0.0092 * Math.min(1, Math.max(0, s / 1.45));
    const minCenterDist = shaftOuterR + 0.027;
    const radialReqUp = Math.sqrt(
      Math.max(0, minCenterDist * minCenterDist - perpLat * perpLat)
    );
    const reqUp = Math.max(shaftOuterR + 0.023, radialReqUp);

    if (perpUp < reqUp) {
      const lift = reqUp - perpUp;
      return {
        x: camX + uCueX * lift,
        y: camY + uCueY * lift,
        z: camZ + uCueZ * lift,
      };
    }

    return { x: camX, y: camY, z: camZ };
  }

  public beginManualStroke(): void {
    if (this.animStrokeActive) return;
    this.isStrokingMode = true;
    const stdP = this.computeStandardShootingPitchDeg();
    const minP = this.computeMinAllowedPitchDeg();
    if (stdP + this.aimPitchDeltaDeg + this.headMicroPitchDeg < minP) {
      this.aimPitchDeltaDeg = minP - stdP - this.headMicroPitchDeg;
    }
    this.shouldPullToStandardPitchOnS = this.aimPitchDeltaDeg > 13.5;
    this.strokeHistory = [{ t: performance.now(), dtMs: 8.33, pullM: this.pullBackMeters, latPx: 0 }];
    this.maxPullDuringStrokeM = this.pullBackMeters;
    this.lateralAccumPx = 0;
  }

  /**
   * ShootersPool-Calibrated Human-Ergonomic Cue Stroke Kinematics:
   * - Uses exact native monotonic `dtMs` when running inside macOS `PureCue.app` (zero WebKit IPC timing jitter),
   *   and avoids misclassifying 19-35ms render frames as stationary pauses (`> 60ms` threshold).
   * - Evaluates forward delivery velocity across a stable 55ms forward push window blended with contact speed,
   *   modulated by backswing travel envelope (short 3-6cm feathering backswings naturally tame twitchy touch shots,
   *   while full 20-32cm backswings unlock full break power).
   * - Applies de-accelerating curve compression (`default gamma = 0.66` around `1.80 m/s` anchor) + soft ergonomic
   *   bounds (`0.36 .. 6.60 m/s` cue speed -> `~0.48 .. 8.9 m/s` ball speed) to counteract macOS ballistic pointer
   *   acceleration and quadratic rolling-distance scaling (`d ~ v^2`).
   */
  public feedManualStrokeDelta(dyPx: number, dxPx = 0, explicitDtMs?: number): void {
    if (!this.isStrokingMode || this.animStrokeActive) return;

    const dirSign = this.ergonomics.invertPullDirection ? -1 : 1;
    const strokeGain = this.ergonomics.strokeSpeedSensitivity;
    const deltaPull = dyPx * 0.00088 * dirSign * strokeGain;
    const prevPull = this.pullBackMeters;
    const nextPull = this.pullBackMeters + deltaPull;
    const now = performance.now();

    const prevEntry =
      this.strokeHistory.length > 0 ? this.strokeHistory[this.strokeHistory.length - 1] : null;
    const wallGapMs = prevEntry ? Math.max(2.0, now - prevEntry.t) : 8.33;
    const sampleDtMs =
      explicitDtMs !== undefined && explicitDtMs > 0
        ? Math.max(3.5, Math.min(55.0, explicitDtMs))
        : wallGapMs > 60.0
          ? 10.5
          : Math.max(3.5, wallGapMs);

    this.lateralAccumPx = this.lateralAccumPx * 0.85 + dxPx;
    this.strokeHistory.push({
      t: prevEntry ? prevEntry.t + sampleDtMs : now,
      dtMs: sampleDtMs,
      pullM: nextPull,
      latPx: this.lateralAccumPx,
    });
    if (this.strokeHistory.length > 36) this.strokeHistory.shift();

    if (nextPull > this.maxPullDuringStrokeM) {
      this.maxPullDuringStrokeM = Math.min(0.4, nextPull);
    }

    if (deltaPull < 0 && prevPull > 0 && nextPull <= 0.0001 && this.maxPullDuringStrokeM >= 0.008) {
      const lastIdx = this.strokeHistory.length - 1;
      const prevIdx = Math.max(0, lastIdx - 1);
      const stepDtMs = this.strokeHistory[lastIdx].dtMs;
      const stepSpan = Math.max(1e-6, prevPull - nextPull);
      const zeroFrac = Math.max(0.15, Math.min(1.0, prevPull / stepSpan));

      const contactStepSpeedMs = stepSpan / Math.max(0.004, stepDtMs * 0.001);

      // Integrate contiguous forward-moving stroke segments up to 58ms before contact
      let accPullM = prevPull;
      let accDtMs = Math.max(2.5, stepDtMs * zeroFrac);
      for (let i = prevIdx - 1; i >= 0; i--) {
        const cur = this.strokeHistory[i];
        const nxt = this.strokeHistory[i + 1];
        if (cur.pullM <= nxt.pullM) break; // Reached top of backswing turnaround
        const segDtMs = nxt.dtMs;
        if (accDtMs + segDtMs > 62.0 && accDtMs >= 14.0) break;
        accPullM = cur.pullM;
        accDtMs += segDtMs;
        if (accDtMs >= 52.0) break;
      }

      const windowSpeedMs = accPullM / Math.max(0.006, accDtMs * 0.001);
      const blendedRawMs = 0.62 * windowSpeedMs + 0.38 * contactStepSpeedMs;

      // Natural backswing travel envelope: short 2-6cm backswing gives gentle touch control (0.54x..0.76x),
      // medium/full >= 21cm backswing gives 1.00x full stroke transfer!
      const pullNorm = Math.min(1.0, Math.max(0.0, this.maxPullDuringStrokeM / 0.21));
      const backswingEnvelope = 0.50 + 0.50 * Math.pow(pullNorm, 0.55);
      const effRawMs = Math.max(0.08, blendedRawMs * backswingEnvelope);

      // De-accelerating ergonomic curve anchored at comfortable medium pot speed (1.80 m/s)
      const gamma = Math.max(0.45, Math.min(1.35, this.ergonomics.strokePowerCurveGamma));
      const anchorMs = 1.80;
      const compressedMs = anchorMs * Math.pow(effRawMs / anchorMs, gamma);

      // Soft ergonomic lower bound (never dies in 5cm on a gentle stroke) & smooth asymptotic pro-break ceiling (6.6 m/s)
      const minCueMs = 0.38;
      const maxCueMs = 6.60;
      const spanMs = maxCueMs - minCueMs;
      const x = Math.max(0, compressedMs - 0.16);
      let cueSpeedMs = minCueMs + (spanMs * x) / Math.pow(Math.pow(spanMs, 2.2) + Math.pow(x, 2.2), 1 / 2.2);
      cueSpeedMs = Math.max(minCueMs, Math.min(maxCueMs, cueSpeedMs));

      if (this.lockedSpeedCapMs > 0) {
        cueSpeedMs = this.lockedSpeedCapMs;
      }

      const latErrRad = this.ergonomics.strictStrokeDeviation
        ? Math.max(-0.032, Math.min(0.032, this.lateralAccumPx * 0.00024))
        : 0;
      const latDeg = (this.lateralAccumPx * 0.00024 * 180) / Math.PI;
      const backCm = Math.round(this.maxPullDuringStrokeM * 100);
      const absLat = Math.abs(latDeg);
      const tempoRatingZh =
        absLat < 0.25 ? '笔直' : absLat < 0.7 ? '微偏' : '偏斜';

      this.pullBackMeters = 0;
      this.isStrokingMode = false;
      this.strokeHistory = [];

      this.callbacks.onExecuteShot(cueSpeedMs, latErrRad, {
        backswingCm: backCm,
        peakForwardSpeedMs: cueSpeedMs,
        lateralDeviationDeg: Number(latDeg.toFixed(2)),
        tempoRatingZh,
      });
      return;
    }

    this.pullBackMeters = Math.max(0, Math.min(0.4, nextPull));
  }

  private yieldAutoGlideOnManualAim(dAz: number, dyPx: number): void {
    this.manualAimRecentTimer = 0.16;
    // 1. Symmetric instant disengage of automatic horizontal rotation in ALL directions (zero post-stop coasting drift!)
    if (this.glideAutoAzAuthority > 0 || Math.abs(this.glideAutoAzVel) > 1e-4) {
      const decay = Math.exp(-(Math.abs(dAz) * 58.0 + Math.abs(dyPx) * 0.048));
      this.glideAutoAzAuthority *= decay;
      this.glideAutoAzVel *= decay * decay;
      if (this.glideAutoAzAuthority < 0.02) {
        this.glideAutoAzAuthority = 0;
        this.glideAutoAzVel = 0;
      }
    }
    // 2. Smoothly absorb residual cylindrical/gaze transition offsets symmetrically when user manually steers!
    if (this.isGlidingToStance && !this.transPendingInit) {
      const u = Math.min(1, this.transElapsed / Math.max(0.18, this.transDuration));
      const e = u * u * u * (u * (u * 6 - 15) + 10);
      const w = Math.max(0.1, 1 - e);
      if (Math.abs(this.transDeltaAngle0) > 1e-4 && dAz * this.transDeltaAngle0 > 0) {
        const absorb = (dAz * 0.85) / w;
        this.transDeltaAngle0 =
          Math.abs(absorb) >= Math.abs(this.transDeltaAngle0)
            ? 0
            : this.transDeltaAngle0 - absorb;
      }
      const gazeDecay = Math.exp(-(Math.abs(dAz) * 18.0 + Math.abs(dyPx) * 0.014));
      this.transDeltaGazeYaw0 *= gazeDecay;
      this.transDeltaGazePitch0 *= gazeDecay;
    }
  }

  public handleMouseDelta(dx: number, dy: number, explicitDtMs?: number): void {
    // Locked 2D Overhead Tactical View (`F`): strictly non-rotatable!
    if (this.posture === 'overhead_2d') {
      return;
    }
    // While live shot balls are rolling (and not in free_walk / panoramic), keep aiming azimuth clean!
    if (!this.liveCanPlayerAim && this.posture !== 'free_walk' && !this.isPanoramicOverview) {
      return;
    }

    const fine =
      this.keysDown.has('ShiftLeft') ||
      this.keysDown.has('ShiftRight') ||
      this.keysDown.has('ControlLeft');
    const fineMult = fine ? this.ergonomics.fineAimMultiplier : 1.0;

    // 1. Hold 'S' -> Shooting Stance:
    //    - If S + LMB/RMB is held (`isHeadMicroLooking`), pause cue stroke and micro-adjust head gaze!
    //    - Otherwise, linear cue stroke back-and-forth!
    if (this.isStrokingMode) {
      if (this.isHeadMicroLooking || this.isLmbHeld || this.isRmbHeld) {
        const yDir = this.ergonomics.invertAimY ? -1 : 1;
        this.headMicroYawRad = Math.max(
          -0.42,
          Math.min(0.42, this.headMicroYawRad + dx * 0.0018 * this.ergonomics.aimYawSensitivity * fineMult)
        );
        const stdP = this.computeStandardShootingPitchDeg();
        const minP = this.computeMinAllowedPitchDeg();
        const minMicroPitch = minP - (stdP + this.aimPitchDeltaDeg);
        const maxMicroPitch = Math.max(minMicroPitch, Math.min(26.0, 78.5 - (stdP + this.aimPitchDeltaDeg)));
        this.headMicroPitchDeg = Math.max(
          minMicroPitch,
          Math.min(
            maxMicroPitch,
            this.headMicroPitchDeg + yDir * dy * 0.095 * this.ergonomics.aimPitchSensitivity * fineMult
          )
        );
      } else {
        this.feedManualStrokeDelta(dy, dx, explicitDtMs);
      }
      return;
    }

    // 2. Hold 'E' -> Tip Spin / English on Cue Ball
    if (this.isAdjustingSpin) {
      const sGain = 0.0046 * this.ergonomics.spinAdjustSensitivity * fineMult;
      this.tipOffsetX += dx * sGain;
      this.tipOffsetY -= dy * sGain;
      const mag = Math.hypot(this.tipOffsetX, this.tipOffsetY);
      if (mag > 1) {
        this.tipOffsetX /= mag;
        this.tipOffsetY /= mag;
      }
      this.lastSpinEditTime = performance.now();
      this.callbacks.onAimOrSpinChanged();
      return;
    }

    // 3. Hold 'B' -> Bridge & Butt Elevation Angle
    if (this.isAdjustingBridge) {
      const bGain = this.ergonomics.elevationAdjustSensitivity * fineMult;
      const bSign = this.ergonomics.invertElevationB ? -1 : 1;
      this.userElevationDeg = Math.max(
        0,
        Math.min(80, this.userElevationDeg + bSign * dy * 0.19 * bGain)
      );
      this.bridgeDistanceM = Math.max(
        0.15,
        Math.min(0.44, this.bridgeDistanceM + dx * 0.0007 * bGain)
      );
      this.lastBridgeEditTime = performance.now();
      this.callbacks.onAimOrSpinChanged();
      return;
    }

    // 4. Hold 'M' -> 100% Camera-Relative Tangent-Plane Ball Placement
    if (this.isMovingBallKey) {
      this.applyDirectCameraRelativeBallMove(dx, dy, fineMult);
      return;
    }

    // 5. ShootersPool Hold Left Mouse Button (outside 'S' & outside free_walk):
    //    Move camera physically forward / backward along the cue line (adjusting distance to cue ball 0.34m ~ 2.15m!)
    //    while allowing smooth fine horizontal aiming on dx!
    if (this.isLmbHeld && this.posture !== 'free_walk' && !this.isPanoramicOverview) {
      const defaultDist = this.getDefaultStanceDistM();
      const minOffset = Math.min(-0.12, 0.34 - defaultDist);
      const maxOffset = Math.max(0.6, 2.15 - defaultDist);
      const distGain = 0.0028 * this.ergonomics.freeLookSensitivity * fineMult;
      const lmbSign = this.ergonomics.invertLmbDolly ? 1 : -1;
      this.stanceDistanceOffsetM = Math.max(
        minOffset,
        Math.min(maxOffset, this.stanceDistanceOffsetM + lmbSign * dy * distGain)
      );
      const zoomDamping = Math.max(0.3, (this.camera.fov || 41) / 41);
      const dAz = dx * 0.0012 * this.ergonomics.aimYawSensitivity * fineMult * zoomDamping;
      this.aimAzimuthRad += dAz;
      this.yieldAutoGlideOnManualAim(dAz, dy);
      this.callbacks.onAimOrSpinChanged();
      return;
    }

    // 5b. Panoramic Full-Table Overview (Right-Click toggled):
    //     Orbit 360° freely around the full table without disturbing your lined-up cue stick!
    //     Hold LMB in panoramic view to zoom/dolly distance smoothly (ZERO simultaneous double-rotation!).
    if (this.isPanoramicOverview && this.posture === 'stance') {
      if (this.isLmbHeld) {
        const lmbSign = this.ergonomics.invertLmbDolly ? 1 : -1;
        const distGain = 0.0036 * this.ergonomics.freeLookSensitivity * fineMult;
        this.panoramicDistOffsetM = Math.max(
          -1.05,
          Math.min(1.85, this.panoramicDistOffsetM + lmbSign * dy * distGain)
        );
        return;
      }
      const yDir = this.ergonomics.invertAimY ? -1 : 1;
      this.panoramicYawRad += dx * 0.0022 * this.ergonomics.aimYawSensitivity * fineMult;
      this.panoramicPitchDeg = Math.max(
        24.0,
        Math.min(
          78.0,
          this.panoramicPitchDeg + yDir * dy * 0.11 * this.ergonomics.aimPitchSensitivity * fineMult
        )
      );
      return;
    }

    // 6. Free-Walk / AI-Turn Spectator Free Camera:
    //    - Hold LMB: dolly / zoom distance forward & backward along 3D gaze vector
    //    - Hold RMB (or Hold 'V'): translate camera position across the room
    //    - Unpressed mouse: smooth 360° free head look
    if (this.posture === 'free_walk' || this.isFreeViewing) {
      if (this.posture !== 'free_walk') {
        this.setPosture('free_walk');
      }
      const lookSens = this.ergonomics.freeLookSensitivity * fineMult;
      const maxX = (this.liveTableRef ? this.liveTableRef.playLength * 0.5 : 1.8) + 2.55;
      const maxZ = (this.liveTableRef ? this.liveTableRef.playWidth * 0.5 : 0.9) + 2.45;

      if (this.isLmbHeld && !this.isRmbHeld) {
        this.spectatorStepTimer = 0;
        const lmbSign = this.ergonomics.invertLmbDolly ? 1 : -1;
        // Negative distDelta = zoom closer along 3D gaze ray; positive = pull back away
        const forwardStep = -lmbSign * dy * 0.0052 * lookSens;
        const gx = Math.cos(this.freeWalkPitch) * Math.cos(this.freeWalkYaw);
        const gy = Math.sin(this.freeWalkPitch);
        const gz = Math.cos(this.freeWalkPitch) * Math.sin(this.freeWalkYaw);
        this.freeWalkPos.x = Math.max(-maxX, Math.min(maxX, this.freeWalkPos.x + gx * forwardStep));
        this.freeWalkPos.y = Math.max(0.16, Math.min(2.42, this.freeWalkPos.y + gy * forwardStep));
        this.freeWalkPos.z = Math.max(-maxZ, Math.min(maxZ, this.freeWalkPos.z + gz * forwardStep));
      } else if (this.isRmbHeld || this.isFreeViewing) {
        this.spectatorStepTimer = 0;
        const fx = Math.cos(this.freeWalkYaw);
        const fz = Math.sin(this.freeWalkYaw);
        const rx = -fz;
        const rz = fx;
        const step = 0.0044 * lookSens;
        this.freeWalkPos.x = Math.max(
          -maxX,
          Math.min(maxX, this.freeWalkPos.x + (rx * dx + fx * -dy) * step)
        );
        this.freeWalkPos.z = Math.max(
          -maxZ,
          Math.min(maxZ, this.freeWalkPos.z + (rz * dx + fz * -dy) * step)
        );
      } else {
        this.freeWalkYaw += dx * 0.0022 * this.ergonomics.aimYawSensitivity * fineMult;
        const ySign = this.ergonomics.invertAimY ? 1 : -1;
        this.freeWalkPitch = Math.max(
          -1.35,
          Math.min(
            0.85,
            this.freeWalkPitch + ySign * dy * 0.002 * this.ergonomics.aimYawSensitivity * fineMult
          )
        );
      }
      return;
    }

    // 7. Default ShootersPool 360° Unlimited Cue-Ball Spherical Orbit:
    //    - Mouse X: unlimited 360° azimuth around cue ball
    //    - Mouse Y: unified non-inverted spherical pitch orbit [3.2° .. 76.0°] centered on cue ball!
    const zoomDamping = Math.max(0.3, (this.camera.fov || 41) / 41);
    const dAz = dx * 0.0018 * this.ergonomics.aimYawSensitivity * fineMult * zoomDamping;
    this.aimAzimuthRad += dAz;
    this.yieldAutoGlideOnManualAim(dAz, dy);

    if (!this.ergonomics.lockPitchInStance) {
      const yDir = this.ergonomics.invertAimY ? -1 : 1;
      const nextPitch =
        this.orbitPitchDeg +
        yDir * dy * 0.115 * this.ergonomics.aimPitchSensitivity * fineMult * zoomDamping;
      this.orbitPitchDeg = nextPitch;
    }

    this.callbacks.onAimOrSpinChanged();
  }

  private applyDirectCameraRelativeBallMove(dx: number, dy: number, fineMult: number): void {
    if (!this.liveCanPlayerAim || !this.liveTableRef) return;
    if (!this.liveBallInHandZone && !this.sandboxDragEnabled) return;

    const balls = this.liveBallsRef;
    const table = this.liveTableRef;

    if (this.activeMoveBallId === null) {
      if (this.liveBallInHandZone && !this.sandboxDragEnabled) {
        this.activeMoveBallId = this.liveActiveCueBallId;
      } else {
        this.camera.updateMatrixWorld();
        const camPos = this.camera.position;
        const camDir = new THREE.Vector3();
        this.camera.getWorldDirection(camDir);
        let bestId = this.liveActiveCueBallId;
        let bestPerp = Infinity;
        for (const b of balls) {
          if (b.phase === 'potted' || b.phase === 'off_table') continue;
          const vx = b.pos.x - camPos.x;
          const vy = b.pos.y - camPos.y;
          const vz = b.pos.z - camPos.z;
          const t = vx * camDir.x + vy * camDir.y + vz * camDir.z;
          if (t <= 0.05) continue;
          const px = vx - camDir.x * t;
          const py = vy - camDir.y * t;
          const pz = vz - camDir.z * t;
          const perp = Math.hypot(px, py, pz);
          if (perp < bestPerp) {
            bestPerp = perp;
            bestId = b.id;
          }
        }
        this.activeMoveBallId = bestId;
      }
    }

    const targetBall = balls.find(
      (b) => b.id === this.activeMoveBallId && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    if (!targetBall) return;

    const { rx, rz, fx, fz } = this.getCameraHorizontalBasis();
    const distToCam = Math.hypot(
      targetBall.pos.x - this.camera.position.x,
      targetBall.pos.y - this.camera.position.y,
      targetBall.pos.z - this.camera.position.z
    );
    const gain = 0.00155 * Math.max(0.55, Math.min(2.1, distToCam * 0.85)) * fineMult;

    const nextX = targetBall.pos.x + (rx * dx + fx * -dy) * gain;
    const nextZ = targetBall.pos.z + (rz * dx + fz * -dy) * gain;

    const zone = this.sandboxDragEnabled ? 'anywhere' : this.liveBallInHandZone || 'anywhere';
    this.moveBallSafelyWithSliding(targetBall, nextX, nextZ, balls, table, zone);
    this.callbacks.onAimOrSpinChanged();
  }

  private clampToAllowedZone(
    rawX: number,
    rawZ: number,
    R: number,
    table: TableBlueprint,
    zone: 'anywhere' | 'behind_head_string' | 'd_zone'
  ): { x: number; z: number } {
    const hx = table.playLength / 2 - R - 0.004;
    const hz = table.playWidth / 2 - R - 0.004;
    let x = Math.max(-hx, Math.min(hx, rawX));
    let z = Math.max(-hz, Math.min(hz, rawZ));

    if (zone === 'behind_head_string') {
      x = Math.min(table.headStringX, x);
    } else if (zone === 'd_zone' && table.dZoneRadius > 0) {
      x = Math.min(table.headStringX, x);
      const dx = x - table.headStringX;
      const d = Math.hypot(dx, z);
      if (d > table.dZoneRadius) {
        const s = (table.dZoneRadius - 0.0005) / d;
        x = table.headStringX + dx * s;
        z = z * s;
      }
    }

    if (table.hasPockets) {
      for (const p of table.pockets) {
        const dx = x - p.fallCenterX;
        const dz = z - p.fallCenterZ;
        const d = Math.hypot(dx, dz);
        const minPocketDist = p.fallRadius + R * 0.32;
        if (d < minPocketDist) {
          if (d > 1e-5) {
            x = p.fallCenterX + (dx / d) * minPocketDist;
            z = p.fallCenterZ + (dz / d) * minPocketDist;
          } else {
            x = p.fallCenterX - Math.sign(p.fallCenterX || 1) * minPocketDist;
          }
          x = Math.max(-hx, Math.min(hx, x));
          z = Math.max(-hz, Math.min(hz, z));
        }
      }
    }
    return { x, z };
  }

  private moveBallSafelyWithSliding(
    ball: BallState,
    rawX: number,
    rawZ: number,
    balls: BallState[],
    table: TableBlueprint,
    zone: 'anywhere' | 'behind_head_string' | 'd_zone'
  ): void {
    const R = table.ballDiameter / 2;
    let { x, z } = this.clampToAllowedZone(rawX, rawZ, R, table, zone);

    const minSep = table.ballDiameter + 0.0012;
    for (let iter = 0; iter < 2; iter++) {
      for (const other of balls) {
        if (other.id === ball.id || other.phase === 'potted' || other.phase === 'off_table') continue;
        const dx = x - other.pos.x;
        const dz = z - other.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < minSep) {
          if (d > 1e-5) {
            x = other.pos.x + (dx / d) * minSep;
            z = other.pos.z + (dz / d) * minSep;
          } else {
            x = other.pos.x - minSep;
          }
          const clamped = this.clampToAllowedZone(x, z, R, table, zone);
          x = clamped.x;
          z = clamped.z;
        }
      }
    }

    if (isValidBallPlacement(x, z, ball.id, balls, table, zone)) {
      ball.pos.x = x;
      ball.pos.z = z;
      ball.pos.y = R;
    }
  }

  private applySpectatorGentleStep(dt: number, table: TableBlueprint): void {
    if (this.spectatorStepTimer <= 0) return;
    if (
      this.isFreeViewing ||
      this.keysDown.has('KeyW') ||
      this.keysDown.has('KeyA') ||
      this.keysDown.has('KeyS') ||
      this.keysDown.has('KeyD') ||
      this.keysDown.has('ArrowUp') ||
      this.keysDown.has('ArrowDown') ||
      this.keysDown.has('ArrowLeft') ||
      this.keysDown.has('ArrowRight')
    ) {
      this.spectatorStepTimer = 0;
      return;
    }
    const prevT = this.spectatorStepTimer;
    this.spectatorStepTimer = Math.max(0, this.spectatorStepTimer - dt);
    // Smooth cosine ease-out step weight over [0..1]
    const u0 = 1 - prevT;
    const u1 = 1 - this.spectatorStepTimer;
    const e0 = u0 * (2 - u0);
    const e1 = u1 * (2 - u1);
    const dw = e1 - e0;
    this.freeWalkPos.addScaledVector(this.spectatorStepVel, dw);
    const maxX = table.playLength * 0.5 + 2.55;
    const maxZ = table.playWidth * 0.5 + 2.45;
    this.freeWalkPos.x = Math.max(-maxX, Math.min(maxX, this.freeWalkPos.x));
    this.freeWalkPos.z = Math.max(-maxZ, Math.min(maxZ, this.freeWalkPos.z));
  }

  /**
   * Exact 3D Tapered Cue-Shaft Clearance Solver (1:1 geometrically unified with `CueRenderer.updatePose`):
   * - Accounts for vertical tip offset (`tipOffsetY > 0` Follow/Topspin raises tip contact height on the sphere,
   *   allowing a near-rail or frozen-to-cushion cue stick to lie nearly flat; `tipOffsetY < 0` Draw jacks butt up!).
   * - Accounts for lateral tip offset (`tipOffsetX` left/right English shifts shaft horizontally around rear obstacle balls).
   * - Accounts for open pocket mouth cutouts (shooting out of pocket jaws lays cue naturally into the pocket opening
   *   instead of jacking up over an imaginary closed rail).
   */
  public computeMinimumClearanceElevation(
    cueBall: BallState,
    balls: BallState[],
    table: TableBlueprint,
    azimuthRad: number,
    tipOffX = this.tipOffsetX,
    tipOffY = this.tipOffsetY
  ): number {
    const fhX = Math.cos(azimuthRad);
    const fhZ = Math.sin(azimuthRad);
    const backX = -fhX;
    const backZ = -fhZ;
    const rightX = -fhZ;
    const rightZ = fhX;

    let ux = tipOffX;
    let uy = tipOffY;
    const mag = Math.hypot(ux, uy);
    if (mag > 1) {
      ux /= mag;
      uy /= mag;
    }

    const R = cueBall.radius;
    const a = ux * 0.8 * R;
    const b = uy * 0.8 * R;
    const c = Math.sqrt(Math.max(0.05 * R * R, R * R - a * a - b * b));
    const tipGap = 0.003;
    const shaftRadiusAt = (s: number) => 0.0055 + Math.min(1.42, Math.max(0, s)) * 0.0066;

    const originX = cueBall.pos.x + rightX * a;
    const originZ = cueBall.pos.z + rightZ * a;

    // Precompute rail intersection station along horizontal shaft centerline
    const hx = table.playLength * 0.5;
    const hz = table.playWidth * 0.5;
    const noseY = table.cushionNoseHeightRatio * (2 * R);
    const railTopY = noseY + 0.0115;

    let uRail = Infinity;
    if (Math.abs(backX) > 1e-5) {
      const tx = ((backX > 0 ? hx : -hx) - originX) / backX;
      if (tx > 0) uRail = Math.min(uRail, tx);
    }
    if (Math.abs(backZ) > 1e-5) {
      const tz = ((backZ > 0 ? hz : -hz) - originZ) / backZ;
      if (tz > 0) uRail = Math.min(uRail, tz);
    }

    const railStations: Array<[number, number]> = [];
    if (uRail < 1.32) {
      // Exact K-66/L-77 45mm sloped rubber cushion top (`noseY` at `uRail` -> `railTopY` at `uRail + 0.045`)
      // + 110mm hardwood rail deck (`uRail + 0.045 .. uRail + 0.155`), matching `cad_build_tables.py`!
      const rawStations: Array<[number, number]> = [
        [uRail, noseY],
        [uRail + 0.022, noseY + 0.0058],
        [uRail + 0.045, railTopY],
        [uRail + 0.095, railTopY],
        [uRail + 0.15, railTopY + 0.0014],
      ];
      for (const [u, surfY] of rawStations) {
        const wx = originX + backX * u;
        const wz = originZ + backZ * u;
        let inOpenPocketHole = false;
        if (table.hasPockets) {
          for (let pIdx = 0; pIdx < table.pockets.length; pIdx++) {
            const p = table.pockets[pIdx];
            const dHole = Math.hypot(wx - p.fallCenterX, wz - p.fallCenterZ);
            if (dHole < p.fallRadius - 0.003) {
              inOpenPocketHole = true;
              break;
            }
          }
        }
        if (!inOpenPocketHole) {
          railStations.push([u, surfY]);
        }
      }
    }

    // Pre-filter candidate rear obstacle balls near shaft corridor
    const rearObstacles: BallState[] = [];
    for (let i = 0; i < balls.length; i++) {
      const ob = balls[i];
      if (ob.id === cueBall.id || ob.phase === 'potted' || ob.phase === 'off_table') continue;
      const dx = ob.pos.x - originX;
      const dz = ob.pos.z - originZ;
      const along = dx * backX + dz * backZ;
      if (along < -R * 0.5 || along > 1.42) continue;
      const perp = Math.abs(dx * rightX + dz * rightZ);
      if (perp < ob.radius + 0.024) {
        rearObstacles.push(ob);
      }
    }

    if (railStations.length === 0 && rearObstacles.length === 0) {
      return 0;
    }

    const clearsAtDeg = (deg: number): boolean => {
      const rad = (deg * Math.PI) / 180;
      const cosE = Math.cos(rad);
      const sinE = Math.sin(rad);

      // 1. Check rail nose & hardwood deck clearance
      for (let i = 0; i < railStations.length; i++) {
        const [u, surfY] = railStations[i];
        const s = (u + b * sinE) / Math.max(0.08, cosE) - (c + tipGap);
        if (s < -0.003 || s > 1.45) continue;
        const sc = Math.max(0, s);
        const yCenter = cueBall.pos.y + b * cosE + (c + tipGap + sc) * sinE;
        const yBottom = yCenter - shaftRadiusAt(sc) * cosE;
        if (yBottom < surfY + 0.0014) {
          return false;
        }
      }

      // 2. Check 3D tapered-capsule vs rear obstacle spheres
      if (rearObstacles.length > 0) {
        const tipDistBack = (c + tipGap) * cosE - b * sinE;
        const tipX = originX + backX * tipDistBack;
        const tipZ = originZ + backZ * tipDistBack;
        const tipY = cueBall.pos.y + b * cosE + (c + tipGap) * sinE;
        const axisBackX = cosE * backX;
        const axisBackY = sinE;
        const axisBackZ = cosE * backZ;

        for (let i = 0; i < rearObstacles.length; i++) {
          const ob = rearObstacles[i];
          const vx = ob.pos.x - tipX;
          const vy = ob.pos.y - tipY;
          const vz = ob.pos.z - tipZ;
          const sClosest = Math.max(
            0,
            Math.min(1.44, vx * axisBackX + vy * axisBackY + vz * axisBackZ)
          );
          const qx = tipX + axisBackX * sClosest;
          const qy = tipY + axisBackY * sClosest;
          const qz = tipZ + axisBackZ * sClosest;
          const dist = Math.hypot(ob.pos.x - qx, ob.pos.y - qy, ob.pos.z - qz);
          const req = ob.radius + shaftRadiusAt(sClosest) + 0.0018;
          if (dist < req) {
            return false;
          }
        }
      }

      return true;
    };

    if (clearsAtDeg(0)) return 0;

    let lo = 0;
    let hi = 75;
    for (let iter = 0; iter < 11; iter++) {
      const mid = (lo + hi) * 0.5;
      if (clearsAtDeg(mid)) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return Math.min(75, hi);
  }

  private processContinuousKeyboard(dt: number, table: TableBlueprint): void {
    const fine = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');

    // 1. In Right-Click Panoramic Overview (`右键俯视全景`), W / A / S / D (and Arrow keys) smoothly translate
    //    the panoramic camera center in all 4 directions (`W` forward, `S` backward, `A` left, `D` right)!
    if (this.isPanoramicOverview && this.posture === 'stance') {
      const speed = (fine ? 0.65 : 2.05) * this.ergonomics.freeLookSensitivity * dt;
      const fx = Math.cos(this.panoramicYawRad);
      const fz = Math.sin(this.panoramicYawRad);
      const rx = -fz;
      const rz = fx;

      if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) {
        this.panoramicPanX += fx * speed;
        this.panoramicPanZ += fz * speed;
      }
      if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) {
        this.panoramicPanX -= fx * speed;
        this.panoramicPanZ -= fz * speed;
      }
      if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) {
        this.panoramicPanX += rx * speed;
        this.panoramicPanZ += rz * speed;
      }
      if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) {
        this.panoramicPanX -= rx * speed;
        this.panoramicPanZ -= rz * speed;
      }

      const maxPanX = table.playLength * 0.5 + 1.85;
      const maxPanZ = table.playWidth * 0.5 + 1.85;
      this.panoramicPanX = Math.max(-maxPanX, Math.min(maxPanX, this.panoramicPanX));
      this.panoramicPanZ = Math.max(-maxPanZ, Math.min(maxPanZ, this.panoramicPanZ));
      return;
    }

    if (
      this.posture !== 'free_walk' &&
      !this.isPanoramicOverview &&
      (this.keysDown.has('KeyW') || this.keysDown.has('KeyA') || this.keysDown.has('KeyD')) &&
      !this.isStrokingMode
    ) {
      this.setPosture('free_walk');
    }

    if (this.posture === 'free_walk') {
      const speed = (fine ? 0.68 : 2.15) * this.ergonomics.freeLookSensitivity * dt;
      const fx = Math.cos(this.freeWalkYaw);
      const fz = Math.sin(this.freeWalkYaw);
      const rx = -fz;
      const rz = fx;

      if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) {
        this.freeWalkPos.x += fx * speed;
        this.freeWalkPos.z += fz * speed;
      }
      if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) {
        this.freeWalkPos.x -= fx * speed;
        this.freeWalkPos.z -= fz * speed;
      }
      if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) {
        this.freeWalkPos.x += rx * speed;
        this.freeWalkPos.z += rz * speed;
      }
      if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) {
        this.freeWalkPos.x -= rx * speed;
        this.freeWalkPos.z -= rz * speed;
      }
      if (this.keysDown.has('KeyQ') && !this.isAdjustingSpin) {
        this.freeWalkPos.y = Math.max(0.14, this.freeWalkPos.y - speed * 0.55);
      }

      const maxX = table.playLength * 0.5 + 2.55;
      const maxZ = table.playWidth * 0.5 + 2.45;
      this.freeWalkPos.x = Math.max(-maxX, Math.min(maxX, this.freeWalkPos.x));
      this.freeWalkPos.z = Math.max(-maxZ, Math.min(maxZ, this.freeWalkPos.z));
      return;
    }

    let changed = false;
    const rotRate = (fine ? 0.12 : 0.75) * dt;
    if (this.keysDown.has('ArrowLeft')) {
      this.aimAzimuthRad -= rotRate;
      changed = true;
    }
    if (this.keysDown.has('ArrowRight')) {
      this.aimAzimuthRad += rotRate;
      changed = true;
    }
    if (changed) {
      this.callbacks.onAimOrSpinChanged();
    }
  }
}
