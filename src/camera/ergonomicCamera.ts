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
  onSwitchCueSlot: (slotIndex: number) => void; // Keys 1..4 -> ShootersPool Cue Case!
  onTogglePauseMenu: () => void; // Esc / Tab
  onAimOrSpinChanged: () => void;
  isMenuOpen: () => boolean;
}

/**
 * ShootersPool-Authentic First-Person Raw-Mouse & Chord Controller (V2):
 *
 * - Raw Mouse Movement (NO button held!): Immediately rotates horizontal aim (Mouse X)
 *   and subtle head/stance pitch (Mouse Y). Clicking the 3D viewport locks the cursor
 *   via Pointer Lock for infinite 360-degree FPS aiming without hitting screen edges.
 * - Hold `E` + Move Mouse: Smoothly slides cue tip hit point (English / High-Low-Left-Right)
 *   on the cue ball face. Double-tap `E` resets to center `(0, 0)`.
 * - Hold `B` + Move Mouse: Smoothly adjusts cue elevation / butt angle (`0..80 deg` on Mouse Y)
 *   and bridge distance (`16..42 cm` on Mouse X). Double-tap `B` resets elevation to `0 deg`.
 * - Hold `S` + Move Mouse Back/Forth: Real biomechanical cue feathering & forward delivery stroke!
 * - Hold `V` + Move Mouse (or WASD): Free perspective movement around the table; pressing `S`
 *   or `Space` snaps smoothly back into down-on-shot stance alignment!
 * - Hold Left-Mouse-Button + Move Mouse Y (or Scroll Wheel / `Z`): Smooth optical focal zoom!
 * - Hold `M` + Move Mouse: Move Ball-in-Hand (or reposition any ball in Practice Sandbox)!
 * - Keys `1..4`: Quick-switch between the 4 Cues in your Cue Case (Playing / Break / Jump / Extension).
 * - Key `O` (or `T`): Overhead table blueprint view.
 * - Hold `H`: Peek minimal translucent keybind overlay.
 */
export class ErgonomicCameraController {
  public camera: THREE.PerspectiveCamera;
  public domElement: HTMLElement;
  public ergonomics: CameraErgonomicsConfig;

  public posture: PlayerPosture = 'stance';
  public aimAzimuthRad = 0;
  public pitchTiltRad = 0; // Subtle user vertical head tilt (-0.22 .. +0.32 rad)
  public userElevationDeg = 0;
  public effectiveElevationDeg = 0;
  public bridgeDistanceM = 0.24;
  public tipOffsetX = 0;
  public tipOffsetY = 0;

  /** Optional training speed lock (0 = authentic free mouse stroke speed; >0 = locked m/s) */
  public lockedSpeedCapMs = 0;
  public selectedSpeedMs = 2.8;

  // Live modifier states (drive contextual auto-fading HUD indicators!)
  public pullBackMeters = 0;
  public isStrokingMode = false; // Holding 'S'
  public isAdjustingSpin = false; // Holding 'E'
  public isAdjustingBridge = false; // Holding 'B'
  public isFreeViewing = false; // Holding 'V'
  public isMovingBallKey = false; // Holding 'M'
  public isHoldingHelp = false; // Holding 'H'
  public isZoomDragging = false; // Holding Left Mouse Button for ShootersPool zoom
  public isPointerLocked = false;

  // Timestamp of last spin/bridge edit for smooth contextual HUD auto-fade (0.75s)
  public lastSpinEditTime = -9999;
  public lastBridgeEditTime = -9999;

  // Smooth optical zoom offset in degrees (-22 .. +12 deg from stanceFovDeg)
  public zoomFovOffsetDeg = 0;
  public sandboxDragEnabled = false;

  private stanceBlend = 1.0;
  private freeWalkPos = new THREE.Vector3(-2.1, 0.82, 0);
  private freeWalkYaw = 0;
  private freeWalkPitch = -0.32;

  // Double-tap detectors for 'E' (reset spin) and 'B' (reset elevation)
  private lastETapMs = 0;
  private lastBTapMs = 0;

  // Mouse stroke kinematics
  private strokeHistory: Array<{ t: number; pullM: number; latPx: number }> = [];
  private maxPullDuringStrokeM = 0;
  private lateralAccumPx = 0;

  // Optional animated shot (for AI or locked calibration shot)
  private animStrokeActive = false;
  private animStrokeTime = 0;
  private animTargetSpeedMs = 2.8;

  // Unlocked hover fallback tracking so moving mouse works IMMEDIATELY even before clicking!
  private keysDown = new Set<string>();
  private hasLastClientPos = false;
  private lastClientX = 0;
  private lastClientY = 0;
  private activeMoveBallId: number | null = null;
  private virtualCursorNdc = new THREE.Vector2(0, 0);
  private raycaster = new THREE.Raycaster();
  private slatePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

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
    this.pitchTiltRad = 0;
    this.callbacks.onAimOrSpinChanged();
  }

  public resetSpinAndElevation(): void {
    this.tipOffsetX = 0;
    this.tipOffsetY = 0;
    this.userElevationDeg = 0;
    this.bridgeDistanceM = 0.24;
    this.callbacks.onAimOrSpinChanged();
  }

  public requestTablePointerLock(): void {
    if (this.callbacks.isMenuOpen()) return;
    if (document.pointerLockElement !== this.domElement) {
      try {
        // Request raw unadjusted mouse input where supported for zero OS acceleration distortion!
        const req = (
          this.domElement as unknown as {
            requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
          }
        ).requestPointerLock({ unadjustedMovement: true });
        if (req && typeof (req as Promise<void>).catch === 'function') {
          (req as Promise<void>).catch(() => {
            void this.domElement.requestPointerLock?.();
          });
        }
      } catch {
        void this.domElement.requestPointerLock?.();
      }
    }
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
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
      this.freeWalkPos.copy(this.camera.position);
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.freeWalkYaw = Math.atan2(dir.z, dir.x);
      this.freeWalkPitch = Math.asin(Math.max(-0.95, Math.min(0.95, dir.y)));
    }
    if (p === 'stance') {
      this.pitchTiltRad = 0;
    }
    this.posture = p;
  }

  public update(
    dt: number,
    balls: BallState[],
    activeCueBallId: number,
    table: TableBlueprint,
    canPlayerAim: boolean,
    ballInHandZone: false | 'anywhere' | 'behind_head_string' | 'd_zone'
  ): void {
    const cueBall =
      balls.find((b) => b.id === activeCueBallId && b.phase !== 'potted') ?? balls[0];
    this.slatePlane.constant = -(cueBall?.radius ?? 0.0285);

    const minGuardDeg = cueBall
      ? this.computeMinimumClearanceElevation(cueBall, balls, table, this.aimAzimuthRad)
      : 0;
    this.effectiveElevationDeg = Math.max(minGuardDeg, this.userElevationDeg);

    if (canPlayerAim && !this.animStrokeActive && !this.callbacks.isMenuOpen()) {
      this.processContinuousKeyboard(dt, table);
      if (this.isMovingBallKey) {
        this.updateKeyBallReposition(balls, activeCueBallId, table, ballInHandZone);
      }
    }

    // Animated stroke delivery (used by AI or optional calibrated speed fire)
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

    const targetStanceBlend = this.posture === 'stance' ? 1.0 : 0.0;
    this.stanceBlend += (targetStanceBlend - this.stanceBlend) * Math.min(1, dt * 11);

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
      const fov = Math.max(20, Math.min(64, this.ergonomics.surveyFovDeg + this.zoomFovOffsetDeg));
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

    const az = this.aimAzimuthRad;
    const fx = Math.cos(az);
    const fz = Math.sin(az);
    const rx = -fz;
    const rz = fx;

    const chinM = this.ergonomics.chinHeightCm * 0.01;
    const eyeOffsetM = this.ergonomics.dominantEyeOffsetMm * 0.001;
    const elevRad = (this.effectiveElevationDeg * Math.PI) / 180;
    const elevSin = Math.sin(elevRad);
    const elevLiftM = elevSin * 0.62;
    // Right-handed biomechanical clearance: as cue butt jacks up >6 deg for jump/masse,
    // player stands taller and shifts head slightly left of the rising right-hand cue butt
    const elevSideClearM =
      this.effectiveElevationDeg > 6
        ? -Math.sin(((this.effectiveElevationDeg - 6) * Math.PI) / 180) * 0.105
        : 0;

    const stanceDistBack = (0.34 + this.bridgeDistanceM + chinM * 0.85) * (1 + 0.1 * elevSin);
    const pitchLift = this.ergonomics.lockPitchInStance ? 0 : Math.max(-0.03, this.pitchTiltRad * 0.24);
    const stanceEyeY = cueBall.pos.y + chinM + 0.03 + elevLiftM + pitchLift;

    const standDistBack = 1.26;
    const standEyeY = 0.66 + this.pitchTiltRad * 0.45;

    const b = this.stanceBlend;
    const distBack = standDistBack + (stanceDistBack - standDistBack) * b;
    const eyeY = Math.max(cueBall.pos.y + 0.025, standEyeY + (stanceEyeY - standEyeY) * b);
    const latOffset = (eyeOffsetM + elevSideClearM) * b;

    const camX = cueBall.pos.x - fx * distBack + rx * latOffset;
    const camZ = cueBall.pos.z - fz * distBack + rz * latOffset;
    this.camera.position.set(camX, eyeY, camZ);

    const rawFocusDist = this.computeNaturalGazeDistance(cueBall, balls, fx, fz);
    const elevGazeWeight = Math.min(0.94, elevSin * 1.35) * b;
    const focusDist = rawFocusDist * (1 - elevGazeWeight) + 0.15 * elevGazeWeight;
    const lookDist = 0.85 + (focusDist - 0.85) * b;
    const pitchLookY = this.ergonomics.lockPitchInStance && b > 0.8 ? 0 : this.pitchTiltRad * 0.42;
    const lookY = cueBall.pos.y * (1.12 * b + 0.65 * (1 - b)) + pitchLookY;

    this.camera.lookAt(
      cueBall.pos.x + fx * lookDist + rx * latOffset * 0.25,
      lookY,
      cueBall.pos.z + fz * lookDist + rz * latOffset * 0.25
    );

    const baseFov =
      this.ergonomics.surveyFovDeg +
      (this.ergonomics.stanceFovDeg - this.ergonomics.surveyFovDeg) * b;
    const finalFov = Math.max(19, Math.min(62, baseFov + this.zoomFovOffsetDeg));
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
    if (simTime < 0.32) return;

    const riseAlpha = Math.min(1, (simTime - 0.32) / 0.85);
    const smoothRise = riseAlpha * riseAlpha * (3 - 2 * riseAlpha);

    if (smoothRise > 0.05 && this.camera.position.y < 0.58) {
      this.camera.position.y += (0.58 - this.camera.position.y) * Math.min(1, dt * 2.4);
    }

    const cb = balls.find((b) => b.id === activeCueBallId && b.phase !== 'potted');
    if (cb) {
      const focusX = cb.pos.x * 0.55;
      const focusZ = cb.pos.z * 0.55;
      const curDir = new THREE.Vector3();
      this.camera.getWorldDirection(curDir);
      const curTarget = this.camera.position.clone().addScaledVector(curDir, 1.8);
      const desiredTarget = new THREE.Vector3(focusX, cb.radius, focusZ);
      curTarget.lerp(desiredTarget, Math.min(1, dt * 3.2));
      this.camera.lookAt(curTarget);
    }
  }

  private bindEvents(): void {
    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.domElement;
    });

    // Expose native macOS AppKit raw mouse delta hook if hosted inside PureCue.app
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

      if (this.callbacks.isMenuOpen()) return;
      this.keysDown.add(e.code);

      if (e.code === 'KeyS' && !e.repeat) {
        // In ShootersPool, pressing S from free-view snaps straight back onto your shot stance!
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
        if (this.posture === 'stance') this.setPosture('standing_line');
        else this.setPosture('stance');
      } else if (e.code === 'KeyZ' && !e.repeat) {
        this.zoomFovOffsetDeg = this.zoomFovOffsetDeg < -8 ? 0 : -18;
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
        // ShootersPool 1..4 Cue Case Quick-Switch!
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

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener('mousedown', (e) => {
      if (this.callbacks.isMenuOpen()) return;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      this.hasLastClientPos = true;

      // Engage native FPS pointer lock on click!
      if (!this.isPointerLocked) {
        this.requestTablePointerLock();
      }

      if (e.button === 0) {
        // ShootersPool: Hold Left-Click + Move Mouse Forward/Back = Smooth Zoom!
        this.isZoomDragging = true;
      } else if (e.button === 2) {
        // Right mouse drag can also pan free look convenience
        this.isFreeViewing = true;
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
        return; // Handled directly at hardware polling rate by __NATIVE_MOUSE_DELTA__!
      }

      let dx = 0;
      let dy = 0;
      if (document.pointerLockElement === this.domElement) {
        dx = e.movementX;
        dy = e.movementY;
      } else {
        // Immediate unclicked hover response so moving mouse NEVER feels dead even before first click!
        if (this.hasLastClientPos) {
          dx = e.clientX - this.lastClientX;
          dy = e.clientY - this.lastClientY;
        }
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        this.hasLastClientPos = true;

        const rect = this.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          this.virtualCursorNdc.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -(((e.clientY - rect.top) / rect.height) * 2 - 1)
          );
        }
      }

      if (dx === 0 && dy === 0) return;
      this.handleMouseDelta(dx, dy);
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.callbacks.isMenuOpen()) return;
        e.preventDefault();
        // Smooth optical focal zoom on wheel
        this.zoomFovOffsetDeg = Math.max(
          -23,
          Math.min(14, this.zoomFovOffsetDeg + e.deltaY * 0.018 * this.ergonomics.zoomSensitivity)
        );
      },
      { passive: false }
    );

    // Touch compatibility for Android Capacitor build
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

  public feedManualStrokeDelta(dyPx: number, dxPx = 0): void {
    if (!this.isStrokingMode || this.animStrokeActive) return;

    const dirSign = this.ergonomics.invertPullDirection ? -1 : 1;
    const strokeGain = this.ergonomics.strokeSpeedSensitivity;
    const deltaPull = dyPx * 0.00145 * dirSign * strokeGain;
    const prevPull = this.pullBackMeters;
    const nextPull = this.pullBackMeters + deltaPull;
    const now = performance.now();

    this.lateralAccumPx = this.lateralAccumPx * 0.85 + dxPx;
    this.strokeHistory.push({ t: now, pullM: nextPull, latPx: this.lateralAccumPx });
    if (this.strokeHistory.length > 24) this.strokeHistory.shift();

    if (nextPull > this.maxPullDuringStrokeM) {
      this.maxPullDuringStrokeM = nextPull;
    }

    // Impact crossing detection
    if (prevPull > 0.0035 && nextPull <= 0 && this.maxPullDuringStrokeM > 0.015) {
      let lookback = this.strokeHistory[0];
      for (let i = this.strokeHistory.length - 1; i >= 0; i--) {
        if (now - this.strokeHistory[i].t <= 55) {
          lookback = this.strokeHistory[i];
        }
      }
      const dtSec = Math.max(0.008, (now - lookback.t) * 0.001);
      const rawVel = Math.max(0.15, (lookback.pullM - nextPull) / dtSec);

      // Apply calibrated power curve gamma
      const normalized = Math.min(1.35, rawVel / 6.2);
      let cueSpeedMs =
        10.4 * Math.pow(normalized, this.ergonomics.strokePowerCurveGamma);
      cueSpeedMs = Math.max(0.28, Math.min(11.4, cueSpeedMs));

      if (this.lockedSpeedCapMs > 0) {
        cueSpeedMs = this.lockedSpeedCapMs;
      }

      const latErrRad = this.ergonomics.strictStrokeDeviation
        ? Math.max(-0.035, Math.min(0.035, this.lateralAccumPx * 0.00026))
        : 0;
      const latDeg = (this.lateralAccumPx * 0.00026 * 180) / Math.PI;
      const backCm = Math.round(this.maxPullDuringStrokeM * 100);
      const absLat = Math.abs(latDeg);
      const tempoRatingZh =
        absLat < 0.25 ? '出杆笔直' : absLat < 0.7 ? '轻微侧偏' : '出杆偏斜';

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

    this.pullBackMeters = Math.max(0, Math.min(0.35, nextPull));
  }

  private handleMouseDelta(dx: number, dy: number): void {
    const fine =
      this.keysDown.has('ShiftLeft') ||
      this.keysDown.has('ShiftRight') ||
      this.keysDown.has('ControlLeft');
    const fineMult = fine ? this.ergonomics.fineAimMultiplier : 1.0;

    // 1. Hold 'S' -> Real Cue Stroke!
    if (this.isStrokingMode) {
      this.feedManualStrokeDelta(dy, dx);
      return;
    }

    // 2. Hold 'E' -> Tip Spin / English on Cue Ball!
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

    // 3. Hold 'B' -> Bridge & Butt Elevation Angle!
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

    // 4. Hold 'M' -> Ball-in-Hand / Training Free Ball Reposition!
    if (this.isMovingBallKey) {
      this.virtualCursorNdc.x = Math.max(-0.98, Math.min(0.98, this.virtualCursorNdc.x + dx * 0.0022));
      this.virtualCursorNdc.y = Math.max(-0.98, Math.min(0.98, this.virtualCursorNdc.y - dy * 0.0028));
      return;
    }

    // 5. ShootersPool Hold Left-Click + Mouse Y -> Smooth Optical Zoom!
    if (this.isZoomDragging) {
      this.zoomFovOffsetDeg = Math.max(
        -23,
        Math.min(14, this.zoomFovOffsetDeg + dy * 0.085 * this.ergonomics.zoomSensitivity)
      );
      // Still allow fine horizontal aiming while zoom-holding
      const zoomScale = Math.max(0.35, (this.camera.fov || 42) / 42);
      this.aimAzimuthRad +=
        dx * 0.0018 * this.ergonomics.aimYawSensitivity * fineMult * zoomScale;
      this.callbacks.onAimOrSpinChanged();
      return;
    }

    // 6. Free-Walk / Hold 'V' Perspective Look & Strafe
    if (this.posture === 'free_walk' || this.isFreeViewing) {
      if (this.posture !== 'free_walk') {
        this.setPosture('free_walk');
      }
      const lookSens = this.ergonomics.freeLookSensitivity * fineMult;
      if (this.isFreeViewing) {
        // Holding V + Mouse translates camera smoothly around table perimeter while looking at table!
        const rightX = -Math.sin(this.freeWalkYaw);
        const rightZ = Math.cos(this.freeWalkYaw);
        const fwdX = Math.cos(this.freeWalkYaw);
        const fwdZ = Math.sin(this.freeWalkYaw);
        this.freeWalkPos.x -= (rightX * dx - fwdX * dy) * 0.0045 * lookSens;
        this.freeWalkPos.z -= (rightZ * dx - fwdZ * dy) * 0.0045 * lookSens;
        this.freeWalkPos.x = Math.max(-3.8, Math.min(3.8, this.freeWalkPos.x));
        this.freeWalkPos.z = Math.max(-3.2, Math.min(3.2, this.freeWalkPos.z));
        // Auto-orient toward table center while orbiting with V!
        this.freeWalkYaw = Math.atan2(-this.freeWalkPos.z, -this.freeWalkPos.x);
      } else {
        this.freeWalkYaw += dx * 0.0024 * lookSens;
        const ySign = this.ergonomics.invertAimY ? 1 : -1;
        this.freeWalkPitch = Math.max(
          -1.25,
          Math.min(0.85, this.freeWalkPitch + ySign * dy * 0.0022 * lookSens)
        );
      }
      return;
    }

    // 7. Default Immediate Raw-Mouse First-Person Aiming (NO mouse button required!)
    const zoomDamping = Math.max(0.38, (this.camera.fov || 42) / 42);
    this.aimAzimuthRad +=
      dx * 0.00175 * this.ergonomics.aimYawSensitivity * fineMult * zoomDamping;

    if (!this.ergonomics.lockPitchInStance || this.posture !== 'stance') {
      const ySign = this.ergonomics.invertAimY ? 1 : -1;
      this.pitchTiltRad = Math.max(
        -0.22,
        Math.min(
          0.36,
          this.pitchTiltRad + ySign * dy * 0.0013 * this.ergonomics.aimPitchSensitivity * fineMult
        )
      );
    }

    this.callbacks.onAimOrSpinChanged();
  }

  private updateKeyBallReposition(
    balls: BallState[],
    activeCueBallId: number,
    table: TableBlueprint,
    ballInHandZone: false | 'anywhere' | 'behind_head_string' | 'd_zone'
  ): void {
    if (!ballInHandZone && !this.sandboxDragEnabled) return;

    this.raycaster.setFromCamera(this.virtualCursorNdc, this.camera);
    const hitPt = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.slatePlane, hitPt)) return;

    if (this.activeMoveBallId === null) {
      if (ballInHandZone && !this.sandboxDragEnabled) {
        this.activeMoveBallId = activeCueBallId;
      } else {
        let best: BallState | null = null;
        let bestDist = Infinity;
        for (const b of balls) {
          if (b.phase === 'potted') continue;
          const d = Math.hypot(b.pos.x - hitPt.x, b.pos.z - hitPt.z);
          if (d < bestDist) {
            bestDist = d;
            best = b;
          }
        }
        this.activeMoveBallId = best?.id ?? activeCueBallId;
      }
    }

    const targetBall = balls.find((b) => b.id === this.activeMoveBallId && b.phase !== 'potted');
    if (targetBall) {
      const zone = this.sandboxDragEnabled ? 'anywhere' : ballInHandZone || 'anywhere';
      this.moveBallSafelyTo(targetBall, hitPt.x, hitPt.z, balls, table, zone);
      this.callbacks.onAimOrSpinChanged();
    }
  }

  private moveBallSafelyTo(
    ball: BallState,
    rawX: number,
    rawZ: number,
    balls: BallState[],
    table: TableBlueprint,
    zone: 'anywhere' | 'behind_head_string' | 'd_zone'
  ): void {
    const R = table.ballDiameter / 2;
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

    if (isValidBallPlacement(x, z, ball.id, balls, table, zone)) {
      ball.pos.x = x;
      ball.pos.z = z;
      ball.pos.y = R;
    }
  }

  private computeNaturalGazeDistance(
    cueBall: BallState,
    balls: BallState[],
    fx: number,
    fz: number
  ): number {
    let nearestForward = 1.45;
    let found = false;
    for (const b of balls) {
      if (b.id === cueBall.id || b.phase === 'potted') continue;
      const dx = b.pos.x - cueBall.pos.x;
      const dz = b.pos.z - cueBall.pos.z;
      const forward = dx * fx + dz * fz;
      if (forward <= 0.05) continue;
      const lateral = Math.abs(dx * -fz + dz * fx);
      if (lateral / forward < 0.25 && (!found || forward < nearestForward)) {
        nearestForward = forward;
        found = true;
      }
    }
    return Math.max(0.88, Math.min(2.15, found ? nearestForward * 0.92 : 1.45));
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
      if (tz > 0) tRail = Math.min(tRail, tz);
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

    if (this.posture === 'free_walk') {
      const speed = (fine ? 0.65 : 2.1) * dt;
      const fx = Math.cos(this.freeWalkYaw);
      const fz = Math.sin(this.freeWalkYaw);
      const rx = -fz;
      const rz = fx;

      if (this.keysDown.has('KeyW')) {
        this.freeWalkPos.x += fx * speed;
        this.freeWalkPos.z += fz * speed;
      }
      if (this.keysDown.has('KeyS') && !this.isStrokingMode) {
        this.freeWalkPos.x -= fx * speed;
        this.freeWalkPos.z -= fz * speed;
      }
      if (this.keysDown.has('KeyD')) {
        this.freeWalkPos.x += rx * speed;
        this.freeWalkPos.z += rz * speed;
      }
      if (this.keysDown.has('KeyA')) {
        this.freeWalkPos.x -= rx * speed;
        this.freeWalkPos.z -= rz * speed;
      }

      const maxX = table.playLength * 0.5 + 2.5;
      const maxZ = table.playWidth * 0.5 + 2.4;
      this.freeWalkPos.x = Math.max(-maxX, Math.min(maxX, this.freeWalkPos.x));
      this.freeWalkPos.z = Math.max(-maxZ, Math.min(maxZ, this.freeWalkPos.z));
      return;
    }

    let changed = false;
    const rotRate = (fine ? 0.12 : 0.75) * dt;
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) {
      this.aimAzimuthRad -= rotRate;
      changed = true;
    }
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) {
      this.aimAzimuthRad += rotRate;
      changed = true;
    }
    if (changed) this.callbacks.onAimOrSpinChanged();
  }
}
