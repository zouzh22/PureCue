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

  /** ShootersPool RMB click toggle: 360°-rotatable high panoramic full-table overview (preserves cue aim!) */
  public isPanoramicOverview = false;
  public panoramicYawRad = 0;
  public panoramicPitchDeg = 50.0;
  public panoramicDistOffsetM = 0;
  private panoramicBlend = 0; // Smooth [0..1] transition between stance and panoramic overview

  /** Head micro-look offsets active ONLY while holding S + LMB/RMB during shooting preparation! */
  public headMicroYawRad = 0;
  public headMicroPitchDeg = 0;
  private smoothedOrbitPitchDeg = 8.2;
  private smoothedMicroYawRad = 0;
  private smoothedMicroPitchDeg = 0;

  /** Calm quintic S-curve orbital camera glide between shots / turn switches (zero dizzy 1-frame teleports!) */
  public isGlidingToStance = false;
  private glideElapsed = 0;
  private glideDuration = 1.35;
  private glideDurationResolved = true;
  private glideIsTurnSwitch = false;
  private glideFromPos = new THREE.Vector3();
  private glideFromLook = new THREE.Vector3();
  private glideFromFov = 41;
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
  public isAdjustingSpin = false;
  public isAdjustingBridge = false;
  public isFreeViewing = false;
  public isMovingBallKey = false;
  public isHoldingHelp = false;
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

  private strokeHistory: Array<{ t: number; pullM: number; latPx: number }> = [];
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

  public computeBaseStanceDistanceM(): number {
    const chinM = this.ergonomics.chinHeightCm * 0.01;
    const defaultDist = 0.34 + this.bridgeDistanceM + chinM * 0.7;
    return Math.max(0.34, Math.min(2.15, defaultDist + this.stanceDistanceOffsetM));
  }

  /**
   * Computes the standard chin-on-cue shooting sightline elevation angle (degrees),
   * staying strictly above the cue shaft at any forced (rear-snooker / rail) or manual (`B`) elevation!
   */
  public computeStandardShootingPitchDeg(): number {
    const chinM = this.ergonomics.chinHeightCm * 0.01;
    const dist = this.computeBaseStanceDistanceM();
    const chinAboveShaftDeg = (Math.atan2(chinM, dist) * 180) / Math.PI;
    return Math.min(78.0, this.effectiveElevationDeg + chinAboveShaftDeg);
  }

  /**
   * Minimum allowed aiming pitch:
   * - When cue is flat (<= 1.5°), allows dipping down to 1.8° (slightly below shaft height for table-level line sighting);
   * - When cue is forced up by rear snooker / rail or raised via `B`, rises smoothly with the cue shaft (`effectiveElevationDeg + 3.6°`)
   *   so the camera NEVER drops underneath an elevated cue stick!
   */
  public computeMinAllowedPitchDeg(): number {
    if (this.effectiveElevationDeg <= 1.2) {
      return 1.8;
    }
    const blend = Math.min(1, (this.effectiveElevationDeg - 1.2) / 3.5);
    const elevatedFloor = Math.min(77.0, this.effectiveElevationDeg + 3.6);
    return 1.8 * (1 - blend) + elevatedFloor * blend;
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
    this.callbacks.onAimOrSpinChanged();
  }

  public resetCameraToStandardStance(): void {
    if (this.posture !== 'stance') {
      this.setPosture('stance');
    }
    this.isPanoramicOverview = false;
    this.panoramicDistOffsetM = 0;
    this.aimPitchDeltaDeg = 0;
    this.stanceDistanceOffsetM = 0;
    this.headMicroYawRad = 0;
    this.headMicroPitchDeg = 0;
    this.zoomFovOffsetDeg = 0;
    this.callbacks.onResetViewBanner?.();
  }

  public togglePanoramicOverview(): void {
    if (this.posture === 'free_walk' || this.posture === 'overhead_2d') {
      this.setPosture('stance');
      this.isPanoramicOverview = false;
      return;
    }
    this.isPanoramicOverview = !this.isPanoramicOverview;
    if (this.isPanoramicOverview) {
      this.panoramicYawRad = this.aimAzimuthRad;
      this.panoramicPitchDeg = 50.0;
      this.panoramicDistOffsetM = 0;
    }
  }

  public toggleOverheadTacticalView(): void {
    this.setPosture(this.posture === 'overhead_2d' ? 'stance' : 'overhead_2d');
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
   * Captures current camera pose at the end of a shot and initiates a calm, dizziness-free
   * angle-adaptive quintic S-curve orbital walk around the table to the next shot's stance!
   */
  public beginPostShotCameraGlide(isTurnSwitch = false): void {
    this.camera.updateMatrixWorld();
    this.glideFromPos.copy(this.camera.position);
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.glideFromLook.copy(this.camera.position).addScaledVector(dir, 1.35);
    this.glideFromFov = this.camera.fov;
    this.glideElapsed = 0;
    this.glideIsTurnSwitch = isTurnSwitch;
    this.glideDuration = isTurnSwitch ? 1.65 : 1.2;
    this.glideDurationResolved = false;
    this.isGlidingToStance = true;
  }

  public isMidTurnWalk(): boolean {
    return this.isGlidingToStance && this.glideElapsed < this.glideDuration * 0.62;
  }

  public snapOrbitNow(): void {
    this.smoothedOrbitPitchDeg = this.orbitPitchDeg;
    this.smoothedStanceDistOffsetM = this.stanceDistanceOffsetM;
    this.smoothedMicroYawRad = this.headMicroYawRad;
    this.smoothedMicroPitchDeg = this.headMicroPitchDeg;
    this.panoramicBlend = this.isPanoramicOverview ? 1 : 0;
    this.isGlidingToStance = false;
  }

  public requestTablePointerLock(): void {
    if (this.callbacks.isMenuOpen()) return;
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
    document.body.classList.remove('pointer-locked');
    if (document.pointerLockElement || this.isPointerLocked) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore
      }
    }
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

  public setPosture(p: PlayerPosture): void {
    const wasOverhead = this.posture === 'overhead_2d';
    if (p === 'overhead_2d') {
      this.isPanoramicOverview = false;
      this.isStrokingMode = false;
      this.isHeadMicroLooking = false;
    } else if (p === 'free_walk' && this.posture !== 'free_walk') {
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
    this.effectiveElevationDeg = Math.max(minGuardDeg, this.userElevationDeg);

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
      const fov = 39;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      const span = Math.max(table.playLength * 0.64, table.playWidth * 1.12);
      const height = span / Math.tan((fov * 0.5 * Math.PI) / 180);
      this.camera.position.set(0, height, 0.001);
      this.camera.up.set(0, 0, -1);
      this.camera.lookAt(0, 0, 0);
      return;
    }

    this.camera.up.set(0, 1, 0);

    if (this.posture === 'free_walk') {
      this.applySpectatorGentleStep(dt, table);
      const fov = Math.max(18, Math.min(64, this.ergonomics.surveyFovDeg + this.zoomFovOffsetDeg));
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

    // Micro-look ONLY exists while holding 'S' (shooting stance); outside 'S', smoothly return to 0!
    if (!this.isStrokingMode && !this.animStrokeActive) {
      this.headMicroYawRad += (0 - this.headMicroYawRad) * Math.min(1, dt * 18);
      this.headMicroPitchDeg += (0 - this.headMicroPitchDeg) * Math.min(1, dt * 18);
      if (Math.abs(this.headMicroYawRad) < 1e-4) this.headMicroYawRad = 0;
      if (Math.abs(this.headMicroPitchDeg) < 1e-3) this.headMicroPitchDeg = 0;
    } else {
      // When holding 'S', exit panoramic overview and glide pre-shot vertical orbit delta back to 0
      // (standard shooting sightline height above cue stick), while preserving any S+LMB/RMB micro-look!
      this.isPanoramicOverview = false;
      this.aimPitchDeltaDeg += (0 - this.aimPitchDeltaDeg) * (1 - Math.exp(-dt * 10.5));
    }

    const targetPanBlend = this.isPanoramicOverview ? 1 : 0;
    this.panoramicBlend += (targetPanBlend - this.panoramicBlend) * (1 - Math.exp(-dt * 5.2));

    this.smoothedStanceDistOffsetM +=
      (this.stanceDistanceOffsetM - this.smoothedStanceDistOffsetM) * Math.min(1, dt * 20);
    const targetPitchDeg = this.orbitPitchDeg;
    this.smoothedOrbitPitchDeg +=
      (targetPitchDeg - this.smoothedOrbitPitchDeg) * Math.min(1, dt * 20);
    this.smoothedMicroYawRad +=
      (this.headMicroYawRad - this.smoothedMicroYawRad) * Math.min(1, dt * 20);
    this.smoothedMicroPitchDeg +=
      (this.headMicroPitchDeg - this.smoothedMicroPitchDeg) * Math.min(1, dt * 20);

    const az = this.aimAzimuthRad;
    const fx = Math.cos(az);
    const fz = Math.sin(az);
    const rx = -fz;
    const rz = fx;

    const chinM = this.ergonomics.chinHeightCm * 0.01;
    const eyeOffsetM = this.ergonomics.dominantEyeOffsetMm * 0.001;

    const cueElevRad = (this.effectiveElevationDeg * Math.PI) / 180;
    const cueElevSin = Math.sin(cueElevRad);
    const effPitchDeg = this.smoothedOrbitPitchDeg;
    const phiRad = (effPitchDeg * Math.PI) / 180;

    // Normalized orbit height parameter t in [0, 1]
    const tOrbit = Math.max(0, Math.min(1, (effPitchDeg - 3.2) / (76.0 - 3.2)));

    const defaultStanceDist = 0.34 + this.bridgeDistanceM + chinM * 0.7;
    const baseStanceDist = Math.max(
      0.34,
      Math.min(2.15, defaultStanceDist + this.smoothedStanceDistOffsetM)
    );
    const sphereRadius = baseStanceDist + 1.04 * Math.pow(tOrbit, 0.85);

    const horizBack = Math.cos(phiRad) * sphereRadius;
    const vertOffset = Math.sin(phiRad) * sphereRadius + chinM * 0.2 * (1 - tOrbit);

    const elevSideClearM =
      this.effectiveElevationDeg > 6
        ? -Math.sin(((this.effectiveElevationDeg - 6) * Math.PI) / 180) * 0.055 * (1 - tOrbit * 0.6)
        : 0;
    const microHeadLeanM = Math.sin(this.smoothedMicroYawRad) * 0.13;
    const latOffset = (eyeOffsetM + elevSideClearM) * (1 - tOrbit * 0.7) + microHeadLeanM;

    const stanceCamX = cueBall.pos.x - fx * horizBack + rx * latOffset;
    const stanceCamZ = cueBall.pos.z - fz * horizBack + rz * latOffset;
    const stanceCamY = Math.max(cueBall.pos.y + 0.018, cueBall.pos.y + vertOffset);

    const gazeAz = az + this.smoothedMicroYawRad * 0.65;
    const gfx = Math.cos(gazeAz);
    const gfz = Math.sin(gazeAz);
    const forwardLeadM =
      0.26 * Math.pow(1 - tOrbit, 1.5) * (1 - cueElevSin * 0.5) +
      Math.abs(this.smoothedMicroYawRad) * 0.35;
    const stanceLookX = cueBall.pos.x + gfx * forwardLeadM + rx * latOffset * 0.22;
    const stanceLookY = cueBall.pos.y * 1.05 + this.smoothedMicroPitchDeg * 0.004;
    const stanceLookZ = cueBall.pos.z + gfz * forwardLeadM + rz * latOffset * 0.22;

    let finalCamX = stanceCamX;
    let finalCamY = stanceCamY;
    let finalCamZ = stanceCamZ;
    let finalLookX = stanceLookX;
    let finalLookY = stanceLookY;
    let finalLookZ = stanceLookZ;

    if (this.panoramicBlend > 0.002) {
      // High 360°-rotatable Panoramic Full-Table Overview (Right-Click toggle!)
      const panPhi = (this.panoramicPitchDeg * Math.PI) / 180;
      const panR = Math.max(
        0.95,
        Math.min(
          table.playLength * 1.15 + 1.35,
          table.playLength * 0.65 + 0.62 + this.panoramicDistOffsetM
        )
      );
      const panPivotX = cueBall.pos.x * 0.22;
      const panPivotZ = cueBall.pos.z * 0.22;
      const panCamX = panPivotX - Math.cos(this.panoramicYawRad) * Math.cos(panPhi) * panR;
      const panCamZ = panPivotZ - Math.sin(this.panoramicYawRad) * Math.cos(panPhi) * panR;
      const panCamY = Math.sin(panPhi) * panR;

      const b = this.panoramicBlend;
      finalCamX = stanceCamX * (1 - b) + panCamX * b;
      finalCamY = stanceCamY * (1 - b) + panCamY * b;
      finalCamZ = stanceCamZ * (1 - b) + panCamZ * b;
      finalLookX = stanceLookX * (1 - b) + panPivotX * b;
      finalLookY = stanceLookY * (1 - b) + 0.02 * b;
      finalLookZ = stanceLookZ * (1 - b) + panPivotZ * b;
    }

    const stanceBaseFov =
      this.ergonomics.stanceFovDeg +
      (this.ergonomics.surveyFovDeg - this.ergonomics.stanceFovDeg) * tOrbit;
    const baseFov =
      stanceBaseFov * (1 - this.panoramicBlend) +
      this.ergonomics.surveyFovDeg * this.panoramicBlend;
    let finalFov = Math.max(15, Math.min(62, baseFov + this.zoomFovOffsetDeg));

    // Calm Angle-Adaptive Quintic S-Curve Post-Shot / Turn-Switch Orbital Glide (eliminates dizzy snaps!)
    if (this.isGlidingToStance) {
      const r0 = Math.hypot(
        this.glideFromPos.x - cueBall.pos.x,
        this.glideFromPos.z - cueBall.pos.z
      );
      const r1 = Math.hypot(finalCamX - cueBall.pos.x, finalCamZ - cueBall.pos.z);
      const ang0 =
        r0 > 1e-4
          ? Math.atan2(this.glideFromPos.z - cueBall.pos.z, this.glideFromPos.x - cueBall.pos.x)
          : this.aimAzimuthRad + Math.PI;
      const ang1 =
        r1 > 1e-4
          ? Math.atan2(finalCamZ - cueBall.pos.z, finalCamX - cueBall.pos.x)
          : this.aimAzimuthRad + Math.PI;
      const dAng = Math.atan2(Math.sin(ang1 - ang0), Math.cos(ang1 - ang0));

      if (!this.glideDurationResolved) {
        const spatialDist = Math.hypot(
          finalCamX - this.glideFromPos.x,
          finalCamZ - this.glideFromPos.z
        );
        const baseSec = this.glideIsTurnSwitch ? 1.35 : 1.02;
        const angleExtraSec =
          (Math.abs(dAng) / Math.PI) * (this.glideIsTurnSwitch ? 0.72 : 0.55);
        const distExtraSec = Math.min(0.22, spatialDist * 0.08);
        this.glideDuration = baseSec + angleExtraSec + distExtraSec;
        this.glideDurationResolved = true;
      }

      this.glideElapsed += this.isStrokingMode ? dt * 3.0 : dt;
      const u = Math.min(1, this.glideElapsed / this.glideDuration);
      // Quintic smootherstep: 0 velocity & 0 acceleration at both endpoints!
      const e = u * u * u * (u * (u * 6 - 15) + 10);

      const ang = ang0 + dAng * e;
      const outwardArc = Math.sin(Math.PI * e) * Math.min(0.42, Math.abs(dAng) * 0.16);
      const r = r0 * (1 - e) + r1 * e + outwardArc;
      const walkHeightArc = Math.sin(Math.PI * e) * Math.min(0.26, Math.abs(dAng) * 0.11);

      finalCamX = cueBall.pos.x + Math.cos(ang) * r;
      finalCamZ = cueBall.pos.z + Math.sin(ang) * r;
      finalCamY = this.glideFromPos.y * (1 - e) + finalCamY * e + walkHeightArc;

      finalLookX = this.glideFromLook.x * (1 - e) + finalLookX * e;
      finalLookY = this.glideFromLook.y * (1 - e) + finalLookY * e;
      finalLookZ = this.glideFromLook.z * (1 - e) + finalLookZ * e;
      finalFov = this.glideFromFov * (1 - e) + finalFov * e;

      if (u >= 1) {
        this.isGlidingToStance = false;
      }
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
    if (this.posture === 'free_walk') {
      if (table) {
        this.applySpectatorGentleStep(dt, table);
        if (!this.callbacks.isMenuOpen()) {
          this.processContinuousKeyboard(dt, table);
        }
      }
      const fov = Math.max(18, Math.min(64, this.ergonomics.surveyFovDeg + this.zoomFovOffsetDeg));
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
      if (spd > 0.014 || b.phase === 'falling_pocket') {
        const isOff = b.offTableSince !== undefined;
        actionPts.push({
          x: Math.max(-maxFx, Math.min(maxFx, b.pos.x)),
          y: isOff ? Math.max(-0.36, b.pos.y) : Math.max(-0.03, b.pos.y),
          z: Math.max(-maxFz, Math.min(maxFz, b.pos.z)),
          weight: 1.15 + Math.min(3.4, spd * 0.85),
          mustFit: !isOff,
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

    // Focus halfway between action-weighted centroid and bounding-box midpoint so BOTH white ball AND moving balls stay framed!
    const focusX = centX * 0.46 + envMidX * 0.54;
    const focusY = centY;
    const focusZ = centZ * 0.46 + envMidZ * 0.54;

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
        (angleDeg - halfFovDeg * 0.28) / Math.max(4, halfFovDeg * 0.3)
      );
      const trackRate = 14.5 + Math.min(24.0, edgeUrgency * 20.0);
      let alpha = 1 - Math.exp(-dt * trackRate);
      if (angleDeg > halfFovDeg * 0.68) {
        const minReq = 1 - (halfFovDeg * 0.68) / Math.max(1e-3, angleDeg);
        alpha = Math.max(alpha, Math.min(0.95, minReq));
      }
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
        this.camera.lookAt(focusX, focusY, focusZ);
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
      dy: number
    ) => {
      if (!this.callbacks.isMenuOpen()) {
        this.handleMouseDelta(dx, dy);
      }
    };

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onTogglePauseMenu();
        return;
      }

      if (e.code === 'KeyK' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleCueArmory();
        return;
      }

      if (this.callbacks.isMenuOpen()) return;
      if (!e.metaKey && !e.ctrlKey && e.code !== 'F11' && e.code !== 'F12') {
        // Consume every held/repeated gameplay key event so macOS WKWebView/AppKit never fires NSBeep()!
        e.preventDefault();
      }
      this.keysDown.add(e.code);

      const isTacticalToggleKey =
        e.code === 'KeyF' || e.code === 'KeyO' || e.code === 'KeyT';
      if (
        !this.isPointerLocked &&
        this.posture !== 'overhead_2d' &&
        !isTacticalToggleKey &&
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

      if (e.code === 'KeyG' && !e.repeat) {
        this.callbacks.onCycleAimAidPreset();
        return;
      }

      if (e.code === 'KeyS' && !e.repeat) {
        if (!this.liveCanPlayerAim) return; // During AI turn free-walk, 'S' is backward walk!
        if (this.posture === 'free_walk' || this.posture === 'overhead_2d') {
          this.setPosture('stance');
        }
        this.isPanoramicOverview = false;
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
      } else if (e.code === 'KeyH') {
        this.isHoldingHelp = true;
      } else if ((e.code === 'KeyF' || e.code === 'KeyO' || e.code === 'KeyT') && !e.repeat) {
        this.toggleOverheadTacticalView();
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (this.posture === 'free_walk' || this.posture === 'overhead_2d') {
          this.setPosture('stance');
        } else if (this.aimPitchDeltaDeg < 10) {
          this.aimPitchDeltaDeg = 22.0;
        } else {
          this.aimPitchDeltaDeg = 0;
        }
      } else if (e.code === 'KeyZ' && !e.repeat) {
        this.zoomFovOffsetDeg = this.zoomFovOffsetDeg < -8 ? 0 : -20;
      } else if (e.code === 'KeyC' && !e.repeat) {
        this.resetCameraToStandardStance();
      } else if (e.code === 'KeyX' && !e.repeat) {
        this.callbacks.onChalkCue();
      } else if (e.code === 'KeyR' && !e.repeat) {
        this.callbacks.onRetryLastShot();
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
      } else if (e.code === 'KeyH') {
        this.isHoldingHelp = false;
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

      // Locked 2D Top-Down Tactical Cursor View (`F`): visible mouse cursor selects Pocket / Ball!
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
      } else if (e.button === 2) {
        this.isRmbHeld = false;
      }
      if (!this.isLmbHeld && !this.isRmbHeld) {
        this.isHeadMicroLooking = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.callbacks.isMenuOpen()) {
        this.hasLastClientPos = false;
        return;
      }
      if (this.posture === 'overhead_2d') {
        this.callbacks.onOverheadPointerHover?.(e.clientX, e.clientY);
        return;
      }
      if ((window as unknown as Record<string, unknown>).__NATIVE_POINTER_LOCKED__) {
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

  public beginManualStroke(): void {
    if (this.animStrokeActive) return;
    this.isStrokingMode = true;
    this.strokeHistory = [{ t: performance.now(), pullM: this.pullBackMeters, latPx: 0 }];
    this.maxPullDuringStrokeM = this.pullBackMeters;
    this.lateralAccumPx = 0;
  }

  /**
   * True 1:1 Linear Billiard Cue Impact Kinematics (`v_cue = v_stick_at_impact`):
   * - Physical travel scale `0.00105 m/px` (~95px = 10cm backswing, ~285px = 30cm full backswing).
   * - Exact zero-crossing interpolation at `pull = 0` + contiguous forward-stroke terminal window (`<= 30ms`)
   *   captures instantaneous forward hand velocity right at cue-ball contact (excluding turnaround pauses!).
   * - Default `strokePowerCurveGamma = 1.0` delivers strictly linear proportionality (`R² = 1.000`) with zero artificial backswing cap.
   */
  public feedManualStrokeDelta(dyPx: number, dxPx = 0): void {
    if (!this.isStrokingMode || this.animStrokeActive) return;

    const dirSign = this.ergonomics.invertPullDirection ? -1 : 1;
    const strokeGain = this.ergonomics.strokeSpeedSensitivity;
    const deltaPull = dyPx * 0.00105 * dirSign * strokeGain;
    const prevPull = this.pullBackMeters;
    const nextPull = this.pullBackMeters + deltaPull;
    const now = performance.now();

    this.lateralAccumPx = this.lateralAccumPx * 0.85 + dxPx;
    this.strokeHistory.push({ t: now, pullM: nextPull, latPx: this.lateralAccumPx });
    if (this.strokeHistory.length > 32) this.strokeHistory.shift();

    if (nextPull > this.maxPullDuringStrokeM) {
      this.maxPullDuringStrokeM = Math.min(0.4, nextPull);
    }

    if (deltaPull < 0 && prevPull > 0 && nextPull <= 0.0001 && this.maxPullDuringStrokeM >= 0.008) {
      const prevIdx = Math.max(0, this.strokeHistory.length - 2);
      const prevSample =
        this.strokeHistory.length >= 2
          ? this.strokeHistory[prevIdx]
          : { t: now - 8.33, pullM: prevPull };
      // If user paused motionless at the top of backswing (>18ms without mouse movement events),
      // the active forward tick itself only spanned one ~8.33-10ms input frame, NOT the idle pause!
      const rawLastStepMs = Math.max(1.0, now - prevSample.t);
      const stepDtMs = rawLastStepMs > 18.0 ? 9.0 : rawLastStepMs;
      const effPrevT = now - stepDtMs;
      const stepSpan = Math.max(1e-6, prevPull - nextPull);
      const zeroFrac = Math.max(0.0, Math.min(1.0, prevPull / stepSpan));
      const tImpact = effPrevT + stepDtMs * zeroFrac;

      // Accumulate strictly forward-moving segments right before impact (<= 28ms active delivery window),
      // stripping out any stationary pause (>18ms) at the top of the backswing!
      let accPullM = prevPull;
      let accDtMs = tImpact - effPrevT;
      for (let i = prevIdx - 1; i >= 0; i--) {
        const cur = this.strokeHistory[i];
        const nxt = this.strokeHistory[i + 1];
        if (cur.pullM <= nxt.pullM) break; // Turnaround peak
        const rawGapMs = Math.max(1.0, nxt.t - cur.t);
        const activeSegMs = rawGapMs > 18.0 ? stepDtMs : rawGapMs;
        if (accDtMs + activeSegMs > 30.0 && accDtMs >= 6.0) break;
        accPullM = cur.pullM;
        accDtMs += activeSegMs;
        if (rawGapMs > 18.0 || accDtMs >= 20.0) break;
      }

      const dtSec = Math.max(0.003, accDtMs * 0.001);
      const rawImpactSpeedMs = Math.max(0.12, accPullM / dtSec);

      const gamma = Math.max(0.7, this.ergonomics.strokePowerCurveGamma);
      let cueSpeedMs =
        Math.abs(gamma - 1.0) < 0.015
          ? rawImpactSpeedMs
          : 2.5 * Math.pow(rawImpactSpeedMs / 2.5, gamma);
      cueSpeedMs = Math.max(0.15, Math.min(11.5, cueSpeedMs));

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

  public handleMouseDelta(dx: number, dy: number): void {
    // Locked 2D Overhead Tactical View (`F`): strictly non-rotatable!
    if (this.posture === 'overhead_2d') {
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
        this.headMicroPitchDeg = Math.max(
          -3.5,
          Math.min(26.0, this.headMicroPitchDeg + yDir * dy * 0.095 * this.ergonomics.aimPitchSensitivity * fineMult)
        );
      } else {
        this.feedManualStrokeDelta(dy, dx);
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
      const chinM = this.ergonomics.chinHeightCm * 0.01;
      const defaultDist = 0.34 + this.bridgeDistanceM + chinM * 0.7;
      const minOffset = Math.min(-0.12, 0.34 - defaultDist);
      const maxOffset = Math.max(0.6, 2.15 - defaultDist);
      const distGain = 0.0028 * this.ergonomics.freeLookSensitivity * fineMult;
      const lmbSign = this.ergonomics.invertLmbDolly ? 1 : -1;
      this.stanceDistanceOffsetM = Math.max(
        minOffset,
        Math.min(maxOffset, this.stanceDistanceOffsetM + lmbSign * dy * distGain)
      );
      const zoomDamping = Math.max(0.3, (this.camera.fov || 41) / 41);
      this.aimAzimuthRad +=
        dx * 0.0012 * this.ergonomics.aimYawSensitivity * fineMult * zoomDamping;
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
    this.aimAzimuthRad +=
      dx * 0.0018 * this.ergonomics.aimYawSensitivity * fineMult * zoomDamping;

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
      if (perp < ob.radius + 0.018) {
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

    if (
      this.posture !== 'free_walk' &&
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
      if ((this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) && !this.isStrokingMode) {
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
