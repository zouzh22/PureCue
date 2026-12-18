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
  onRetryLastShot: () => void;
  onCycleCueBall: () => void;
  onToggleReplay: () => void;
  onSwitchCueSlot: (slotIndex: number) => void;
  onTogglePauseMenu: () => void;
  onToggleCueArmory: () => void;
  onCycleAimAidPreset: () => void;
  onAimOrSpinChanged: () => void;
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
  public orbitPitchDeg = 8.5; // Continuous spherical orbit elevation [3.2° .. 76.0°] around cue ball!
  private smoothedOrbitPitchDeg = 8.5;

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
  public isZoomDragging = false;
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

  public resetSpinAndElevation(): void {
    this.tipOffsetX = 0;
    this.tipOffsetY = 0;
    this.userElevationDeg = 0;
    this.bridgeDistanceM = 0.24;
    this.callbacks.onAimOrSpinChanged();
  }

  public snapOrbitNow(): void {
    this.smoothedOrbitPitchDeg = this.orbitPitchDeg;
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
    if (p === 'free_walk' && this.posture !== 'free_walk') {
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
      this.orbitPitchDeg = 28.0;
    } else if (p === 'stance') {
      if (this.posture === 'standing_line' || this.orbitPitchDeg > 22) {
        this.orbitPitchDeg = 8.5;
      }
      if (this.posture === 'free_walk') {
        const cb = this.liveBallsRef.find(
          (b) => b.id === this.liveActiveCueBallId && b.phase !== 'potted'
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
          b.phase !== 'falling_pocket'
      ) ?? balls.find((b) => b.phase !== 'potted' && b.phase !== 'falling_pocket');

    const minGuardDeg = cueBall
      ? this.computeMinimumClearanceElevation(cueBall, balls, table, this.aimAzimuthRad)
      : 0;
    this.effectiveElevationDeg = Math.max(minGuardDeg, this.userElevationDeg);

    if (canPlayerAim && !this.animStrokeActive && !this.callbacks.isMenuOpen()) {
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

    // Smoothly track user's spherical orbit pitch around the cue ball [3.2° .. 76.0°]
    this.smoothedOrbitPitchDeg +=
      (this.orbitPitchDeg - this.smoothedOrbitPitchDeg) * Math.min(1, dt * 24);

    const az = this.aimAzimuthRad;
    const fx = Math.cos(az);
    const fz = Math.sin(az);
    const rx = -fz;
    const rz = fx;

    const chinM = this.ergonomics.chinHeightCm * 0.01;
    const eyeOffsetM = this.ergonomics.dominantEyeOffsetMm * 0.001;

    // Combine user camera orbit pitch with cue-butt elevation clearance when jacked up > 6 deg
    const cueElevRad = (this.effectiveElevationDeg * Math.PI) / 180;
    const cueElevSin = Math.sin(cueElevRad);
    const minPitchForCueDeg = this.effectiveElevationDeg * 0.58 + 3.2;
    const effPitchDeg = Math.max(this.smoothedOrbitPitchDeg, minPitchForCueDeg);
    const phiRad = (effPitchDeg * Math.PI) / 180;

    // Normalized orbit height parameter t in [0, 1]
    const tOrbit = Math.max(0, Math.min(1, (effPitchDeg - 3.2) / (76.0 - 3.2)));

    // Spherical radius D(phi) centered on cueBall.pos:
    // Tight 0.58~0.68m behind bridge at low aiming angle -> expands smoothly to 1.68m high bird's-eye survey
    const baseStanceDist = 0.32 + this.bridgeDistanceM + chinM * 0.7;
    const sphereRadius = baseStanceDist + 1.04 * Math.pow(tOrbit, 0.85);

    const horizBack = Math.cos(phiRad) * sphereRadius;
    const vertOffset = Math.sin(phiRad) * sphereRadius + chinM * 0.32 * (1 - tOrbit);

    const elevSideClearM =
      this.effectiveElevationDeg > 6
        ? -Math.sin(((this.effectiveElevationDeg - 6) * Math.PI) / 180) * 0.1 * (1 - tOrbit * 0.6)
        : 0;
    const latOffset = (eyeOffsetM + elevSideClearM) * (1 - tOrbit * 0.7);

    const camX = cueBall.pos.x - fx * horizBack + rx * latOffset;
    const camZ = cueBall.pos.z - fz * horizBack + rz * latOffset;
    const camY = Math.max(cueBall.pos.y + 0.022, cueBall.pos.y + vertOffset);
    this.camera.position.set(camX, camY, camZ);

    // Spherical Pivot Gaze Target:
    // Anchored near the Cue Ball so rotating Left/Right/Up/Down truly pivots AROUND the Cue Ball!
    // At low aiming angles (tOrbit -> 0), shifts slightly ahead along the shot line (0.24m) for comfortable down-table sight;
    // as you orbit upward (tOrbit -> 1), locks straight onto cueBall.pos!
    const forwardLeadM = 0.24 * Math.pow(1 - tOrbit, 1.5) * (1 - cueElevSin * 0.5);
    this.camera.lookAt(
      cueBall.pos.x + fx * forwardLeadM + rx * latOffset * 0.2,
      cueBall.pos.y * 1.05,
      cueBall.pos.z + fz * forwardLeadM + rz * latOffset * 0.2
    );

    const baseFov =
      this.ergonomics.stanceFovDeg +
      (this.ergonomics.surveyFovDeg - this.ergonomics.stanceFovDeg) * tOrbit;
    const finalFov = Math.max(15, Math.min(62, baseFov + this.zoomFovOffsetDeg));
    if (Math.abs(this.camera.fov - finalFov) > 0.02) {
      this.camera.fov = finalFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public updateDuringLiveShot(
    dt: number,
    simTime: number,
    balls: BallState[],
    activeCueBallId: number
  ): void {
    if (this.posture === 'overhead_2d' || this.posture === 'free_walk') return;
    if (simTime < 0.34) return;

    const riseAlpha = Math.min(1, (simTime - 0.34) / 0.9);
    const smoothRise = riseAlpha * riseAlpha * (3 - 2 * riseAlpha);

    if (smoothRise > 0.05 && this.camera.position.y < 0.56) {
      this.camera.position.y += (0.56 - this.camera.position.y) * Math.min(1, dt * 2.2);
    }

    const cb = balls.find((b) => b.id === activeCueBallId && b.phase !== 'potted');
    if (cb) {
      const focusX = cb.pos.x * 0.55;
      const focusZ = cb.pos.z * 0.55;
      const curDir = new THREE.Vector3();
      this.camera.getWorldDirection(curDir);
      const curTarget = this.camera.position.clone().addScaledVector(curDir, 1.8);
      const desiredTarget = new THREE.Vector3(focusX, cb.radius, focusZ);
      curTarget.lerp(desiredTarget, Math.min(1, dt * 3.0));
      this.camera.lookAt(curTarget);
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
      this.keysDown.add(e.code);

      if (
        !this.isPointerLocked &&
        (window as unknown as Record<string, unknown>).__IS_NATIVE_MACOS_APP__
      ) {
        this.requestTablePointerLock();
      }

      if (e.code === 'KeyG' && !e.repeat) {
        this.callbacks.onCycleAimAidPreset();
        return;
      }

      if (e.code === 'KeyS' && !e.repeat) {
        if (this.posture === 'free_walk' || this.posture === 'overhead_2d') {
          this.setPosture('stance');
        }
        this.beginManualStroke();
      } else if (e.code === 'KeyE' && !e.repeat) {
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
        this.isMovingBallKey = true;
        this.activeMoveBallId = null;
      } else if (e.code === 'KeyH') {
        this.isHoldingHelp = true;
      } else if ((e.code === 'KeyO' || e.code === 'KeyT') && !e.repeat) {
        this.setPosture(this.posture === 'overhead_2d' ? 'stance' : 'overhead_2d');
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (this.posture === 'free_walk' || this.posture === 'overhead_2d') {
          this.setPosture('stance');
        } else if (this.orbitPitchDeg < 18) {
          this.orbitPitchDeg = 30.0;
        } else {
          this.orbitPitchDeg = 8.5;
        }
      } else if (e.code === 'KeyZ' && !e.repeat) {
        this.zoomFovOffsetDeg = this.zoomFovOffsetDeg < -8 ? 0 : -20;
      } else if (e.code === 'KeyC' && !e.repeat) {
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
      this.isZoomDragging = false;
      this.hasLastClientPos = false;
    });

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener('mousedown', (e) => {
      if (this.callbacks.isMenuOpen()) return;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      this.hasLastClientPos = true;

      if (!this.isPointerLocked) {
        this.requestTablePointerLock();
      }

      if (e.button === 0) {
        this.isZoomDragging = true;
      } else if (e.button === 2) {
        this.isFreeViewing = true;
        if (this.posture !== 'free_walk') {
          this.setPosture('free_walk');
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.isZoomDragging = false;
      if (e.button === 2) this.isFreeViewing = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.callbacks.isMenuOpen()) {
        this.hasLastClientPos = false;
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
   * Realistic Progressive Billiard Cue Delivery Kinematics:
   * - Physical travel scale `0.00095 m/px` gives realistic backswing feel (~100px = 9.5cm, ~320px = 30cm).
   * - Exact zero-crossing interpolation at `pull = 0` eliminates single-frame overshoot spikes.
   * - Backswing length naturally bounds peak cue speed (a 5cm short tap cannot accidentally fire a 10m/s break!).
   * - Progressive Gamma (~1.35) places ordinary relaxed strokes cleanly in `1.4 ~ 2.6 m/s` positional range.
   */
  public feedManualStrokeDelta(dyPx: number, dxPx = 0): void {
    if (!this.isStrokingMode || this.animStrokeActive) return;

    const dirSign = this.ergonomics.invertPullDirection ? -1 : 1;
    const strokeGain = this.ergonomics.strokeSpeedSensitivity;
    const deltaPull = dyPx * 0.00095 * dirSign * strokeGain;
    const prevPull = this.pullBackMeters;
    const nextPull = this.pullBackMeters + deltaPull;
    const now = performance.now();

    this.lateralAccumPx = this.lateralAccumPx * 0.85 + dxPx;
    this.strokeHistory.push({ t: now, pullM: Math.max(0, nextPull), latPx: this.lateralAccumPx });
    if (this.strokeHistory.length > 28) this.strokeHistory.shift();

    if (nextPull > this.maxPullDuringStrokeM) {
      this.maxPullDuringStrokeM = Math.min(0.36, nextPull);
    }

    if (prevPull > 0.003 && nextPull <= 0 && this.maxPullDuringStrokeM > 0.014) {
      // Exact linear zero-crossing time interpolation within final step
      const prevSample =
        this.strokeHistory.length >= 2
          ? this.strokeHistory[this.strokeHistory.length - 2]
          : { t: now - 12, pullM: prevPull };
      const stepSpan = Math.max(1e-5, prevPull - nextPull);
      const zeroFrac = Math.max(0.1, Math.min(1.0, prevPull / stepSpan));
      const tImpact = prevSample.t + (now - prevSample.t) * zeroFrac;

      // Look back over a smooth 55ms forward delivery window
      let anchor = this.strokeHistory[0];
      for (let i = this.strokeHistory.length - 2; i >= 0; i--) {
        if (tImpact - this.strokeHistory[i].t <= 60 && this.strokeHistory[i].pullM > 0.005) {
          anchor = this.strokeHistory[i];
        }
      }

      const dtSec = Math.max(0.014, (tImpact - anchor.t) * 0.001);
      const rawVel = Math.max(0.1, anchor.pullM / dtSec); // true meters/sec up to pull=0

      const normalized = Math.min(1.25, rawVel / 6.5);
      const gamma = Math.max(0.8, this.ergonomics.strokePowerCurveGamma);
      const backswingCapMs = 0.55 + 22.5 * Math.pow(this.maxPullDuringStrokeM, 0.95);

      let cueSpeedMs = Math.min(backswingCapMs, 7.4 * Math.pow(normalized, gamma));
      cueSpeedMs = Math.max(0.22, Math.min(8.6, cueSpeedMs));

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

    this.pullBackMeters = Math.max(0, Math.min(0.36, nextPull));
  }

  public handleMouseDelta(dx: number, dy: number): void {
    const fine =
      this.keysDown.has('ShiftLeft') ||
      this.keysDown.has('ShiftRight') ||
      this.keysDown.has('ControlLeft');
    const fineMult = fine ? this.ergonomics.fineAimMultiplier : 1.0;

    // 1. Hold 'S' -> Progressive Cue Stroke
    if (this.isStrokingMode) {
      this.feedManualStrokeDelta(dy, dx);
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
      this.userElevationDeg = Math.max(0, Math.min(80, this.userElevationDeg - dy * 0.19 * bGain));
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

    // 5. Hold Left-Click + Mouse Y -> Smooth Deep Macro Optical Zoom (+ fine aim on Mouse X)
    if (this.isZoomDragging) {
      this.zoomFovOffsetDeg = Math.max(
        -25,
        Math.min(14, this.zoomFovOffsetDeg + dy * 0.085 * this.ergonomics.zoomSensitivity)
      );
      if (this.posture === 'free_walk') {
        this.freeWalkYaw += dx * 0.002 * this.ergonomics.aimYawSensitivity * fineMult;
      } else {
        const zoomScale = Math.max(0.28, (this.camera.fov || 41) / 41);
        this.aimAzimuthRad +=
          dx * 0.0018 * this.ergonomics.aimYawSensitivity * fineMult * zoomScale;
        this.callbacks.onAimOrSpinChanged();
      }
      return;
    }

    // 6. Free-Walk / Hold 'V' Perspective Translation & 360° Head Look
    if (this.posture === 'free_walk' || this.isFreeViewing) {
      if (this.posture !== 'free_walk') {
        this.setPosture('free_walk');
      }
      const lookSens = this.ergonomics.freeLookSensitivity * fineMult;
      if (this.isFreeViewing) {
        const fx = Math.cos(this.freeWalkYaw);
        const fz = Math.sin(this.freeWalkYaw);
        const rx = -fz;
        const rz = fx;
        const step = 0.0042 * lookSens;
        this.freeWalkPos.x += (rx * dx + fx * -dy) * step;
        this.freeWalkPos.z += (rz * dx + fz * -dy) * step;

        const maxX = (this.liveTableRef ? this.liveTableRef.playLength * 0.5 : 1.8) + 2.55;
        const maxZ = (this.liveTableRef ? this.liveTableRef.playWidth * 0.5 : 0.9) + 2.45;
        this.freeWalkPos.x = Math.max(-maxX, Math.min(maxX, this.freeWalkPos.x));
        this.freeWalkPos.z = Math.max(-maxZ, Math.min(maxZ, this.freeWalkPos.z));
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
      this.orbitPitchDeg = Math.max(
        3.2,
        Math.min(
          76.0,
          this.orbitPitchDeg +
            yDir * dy * 0.115 * this.ergonomics.aimPitchSensitivity * fineMult * zoomDamping
        )
      );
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
          if (b.phase === 'potted') continue;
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

    const targetBall = balls.find((b) => b.id === this.activeMoveBallId && b.phase !== 'potted');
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
        if (other.id === ball.id || other.phase === 'potted') continue;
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

  private computeMinimumClearanceElevation(
    cueBall: BallState,
    balls: BallState[],
    table: TableBlueprint,
    azimuthRad: number
  ): number {
    const backX = -Math.cos(azimuthRad);
    const backZ = -Math.sin(azimuthRad);
    const R = cueBall.radius;
    let minDeg = 0;

    const hx = table.playLength * 0.5;
    const hz = table.playWidth * 0.5;
    let tRail = Infinity;
    if (Math.abs(backX) > 1e-4) {
      const tx = ((backX > 0 ? hx : -hx) - cueBall.pos.x) / backX;
      if (tx > 0) tRail = Math.min(tRail, tx);
    }
    if (Math.abs(backZ) > 1e-4) {
      const tz = ((backZ > 0 ? hz : -hz) - cueBall.pos.z) / backZ;
      if (tz > 0) tRail = Math.min(tz, tRail);
    }
    if (tRail < 0.35) {
      const clearH = R * 0.58;
      const deg = (Math.atan2(clearH, Math.max(0.025, tRail)) * 180) / Math.PI;
      minDeg = Math.max(minDeg, deg);
    }

    for (const b of balls) {
      if (b.id === cueBall.id || b.phase === 'potted') continue;
      const dx = b.pos.x - cueBall.pos.x;
      const dz = b.pos.z - cueBall.pos.z;
      const alongBack = dx * backX + dz * backZ;
      if (alongBack <= 0 || alongBack > 0.42) continue;
      const perp = Math.abs(dx * -backZ + dz * backX);
      if (perp < R * 1.35) {
        const deg = (Math.atan2(R * 1.18, Math.max(0.022, alongBack - R * 0.4)) * 180) / Math.PI;
        minDeg = Math.max(minDeg, deg);
      }
    }

    return Math.min(72, minDeg);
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
