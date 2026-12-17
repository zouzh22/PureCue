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
  onExecuteShot: (cueSpeedMs: number, strokeLateralErrorRad: number, telemetry: StrokeTelemetry) => void;
  onChalkCue: () => void;
  onRetryLastShot: () => void;
  onCycleCueBall: () => void;
  onToggleReplay: () => void;
  onSelectPowerPresetIndex: (index: number) => void;
  onAimOrSpinChanged: () => void;
}

/**
 * Biomechanical First-Person Cue Sighting, Stance & Dual-Mode Stroke Controller.
 *
 * Solves ShootersPool's core aiming & perspective pain points:
 * 1. Rectilinear Foveal Vision Center (43 deg default FOV, customizable dominant-eye offset & chin height)
 *    focused past the cue ball onto the object-ball horizon so shaft, cue ball, and target sit
 *    naturally aligned along the central vertical macular plane without fisheye distortion.
 * 2. Smooth 0.26s biomechanical transition between Standing Pre-Shot Survey (Space) and Chin-on-Cue Stance,
 *    preserving 100.00% of azimuth alignment.
 * 3. Anchored Elastic Head-Glance (hold V): lift/turn head to inspect angles while bridge & cue stay locked,
 *    springing back to exact Vision Center upon release.
 * 4. Dual-Gain Precision Aiming (Shift 0.14x fine damping + Q/E 0.025 deg micro-trim + Z optical zoom).
 * 5. Automatic Rail & Blocking-Ball Minimum Elevation Guard (cue shaft never clips through rails/balls behind it).
 * 6. Dual Stroke Support: Organic mouse pull-and-stroke (hold S or stroke bar) + Calibrated Power Presets.
 */
export class ErgonomicCameraController {
  public camera: THREE.PerspectiveCamera;
  public domElement: HTMLElement;
  public ergonomics: CameraErgonomicsConfig;

  public posture: PlayerPosture = 'stance';
  public aimAzimuthRad = 0;
  public userElevationDeg = 0;
  public effectiveElevationDeg = 0;
  public tipOffsetX = 0;
  public tipOffsetY = 0;
  public selectedSpeedMs = 2.6;

  // Live cue pull-back displacement (meters) for feathering & animated preset strike
  public pullBackMeters = 0;
  public isStrokingMode = false; // Holding 'S'
  public isOpticalZoomed = false; // 'Z' toggle/hold
  public isElasticGlancing = false; // Holding 'V'
  public sandboxDragEnabled = false; // 'B' free ball placement mode

  // Smooth posture interpolation state
  private stanceBlend = 1.0; // 1.0 = down in stance, 0.0 = standing behind line
  private zoomBlend = 0.0;
  private glanceYawOffset = 0;
  private glancePitchOffset = 0;
  private glanceLiftOffset = 0;

  // Free-walk camera state ('F')
  private freeWalkPos = new THREE.Vector3(-2.1, 0.82, 0);
  private freeWalkYaw = 0;
  private freeWalkPitch = -0.32;

  // Mouse stroke kinematics tracking
  private strokeHistory: Array<{ t: number; pullM: number; latPx: number }> = [];
  private maxPullDuringStrokeM = 0;
  private lateralAccumPx = 0;

  // Automated preset/AI animated stroke state
  private animStrokeActive = false;
  private animStrokeTime = 0;
  private animTargetSpeedMs = 2.6;

  // Input & raycast state
  private keysDown = new Set<string>();
  private isLeftDragging = false;
  private isRightDragging = false;
  private draggingBallId: number | null = null;
  private lastMouseX = 0;
  private lastMouseY = 0;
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
    this.callbacks.onAimOrSpinChanged();
  }

  public resetSpinAndElevation(): void {
    this.tipOffsetX = 0;
    this.tipOffsetY = 0;
    this.userElevationDeg = 0;
    this.callbacks.onAimOrSpinChanged();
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

  /**
   * Natural biomechanical post-shot follow-through:
   * Holds shooter's head still through impact for 0.32s, then rises gently by ~0.34m
   * and smoothly tracks the moving cue ball / table action!
   */
  public updateDuringLiveShot(
    dt: number,
    simTime: number,
    balls: BallState[],
    activeCueBallId: number
  ): void {
    if (this.posture === 'overhead_2d' || this.posture === 'free_walk') return;
    if (simTime < 0.32) return; // Authentic cue follow-through head stillness!

    const riseAlpha = Math.min(1, (simTime - 0.32) / 0.85);
    const smoothRise = riseAlpha * riseAlpha * (3 - 2 * riseAlpha);

    const targetY = Math.min(0.68, this.camera.position.y + 0.28 * dt);
    if (smoothRise > 0.05 && this.camera.position.y < 0.58) {
      this.camera.position.y += (0.58 - this.camera.position.y) * Math.min(1, dt * 2.4);
    }
    void targetY;

    const cb = balls.find((b) => b.id === activeCueBallId && b.phase !== 'potted');
    if (cb) {
      // Gently pan gaze halfway between table center (0,0) and moving cue ball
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

  public setPosture(p: PlayerPosture): void {
    if (p === 'free_walk' && this.posture !== 'free_walk') {
      this.freeWalkPos.copy(this.camera.position);
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.freeWalkYaw = Math.atan2(dir.z, dir.x);
      this.freeWalkPitch = Math.asin(Math.max(-0.95, Math.min(0.95, dir.y)));
    }
    this.posture = p;
  }

  /**
   * Main per-frame camera & cue-stroke update.
   */
  public update(
    dt: number,
    balls: BallState[],
    activeCueBallId: number,
    table: TableBlueprint,
    canPlayerAim: boolean,
    ballInHandZone: false | 'anywhere' | 'behind_head_string' | 'd_zone'
  ): void {
    const cueBall = balls.find((b) => b.id === activeCueBallId && b.phase !== 'potted') ?? balls[0];
    this.slatePlane.constant = -(cueBall?.radius ?? 0.0285);

    // 1. Compute automatic minimum bridge elevation guard so shaft never clips rails or balls behind cue ball
    const minGuardDeg = cueBall
      ? this.computeMinimumClearanceElevation(cueBall, balls, table, this.aimAzimuthRad)
      : 0;
    this.effectiveElevationDeg = Math.max(minGuardDeg, this.userElevationDeg);

    // 2. Keyboard continuous aiming / trim / walk
    if (canPlayerAim && !this.animStrokeActive) {
      this.processContinuousKeyboard(dt, table);
    }

    // 3. Animated preset / AI cue action (feather -> backswing -> pause -> crisp acceleration!)
    if (this.animStrokeActive) {
      this.animStrokeTime += dt;
      const pullAmp = Math.min(0.28, 0.055 + this.animTargetSpeedMs * 0.024);
      if (this.animStrokeTime < 0.22) {
        // Gentle pre-stroke feathering
        this.pullBackMeters = Math.sin((this.animStrokeTime / 0.22) * Math.PI) * (pullAmp * 0.35);
      } else if (this.animStrokeTime < 0.52) {
        // Smooth backswing draw + micro-pause at top of backswing
        const u = (this.animStrokeTime - 0.22) / 0.3;
        const smooth = u * u * (3 - 2 * u);
        this.pullBackMeters = smooth * pullAmp;
      } else if (this.animStrokeTime < 0.63) {
        // Accelerating forward delivery through cue ball!
        const u = (this.animStrokeTime - 0.52) / 0.11;
        this.pullBackMeters = (1 - u * u) * pullAmp;
      } else {
        this.pullBackMeters = 0;
        this.animStrokeActive = false;
        this.callbacks.onExecuteShot(this.animTargetSpeedMs, 0, {
          backswingCm: Math.round(pullAmp * 100),
          peakForwardSpeedMs: this.animTargetSpeedMs,
          lateralDeviationDeg: 0,
          tempoRatingZh: '标准匀速发力 (预设校准)',
        });
      }
    } else if (!this.isStrokingMode) {
      // Smoothly relax cue tip back to idle 3.5mm address position
      this.pullBackMeters += (0 - this.pullBackMeters) * Math.min(1, dt * 16);
    }

    // 4. Smoothly decay elastic head-glance when 'V' is released
    if (!this.isElasticGlancing) {
      const spring = Math.min(1, dt * 14);
      this.glanceYawOffset += (0 - this.glanceYawOffset) * spring;
      this.glancePitchOffset += (0 - this.glancePitchOffset) * spring;
      this.glanceLiftOffset += (0 - this.glanceLiftOffset) * spring;
    }

    // 5. Update Camera Transform based on active posture
    const targetStanceBlend = this.posture === 'stance' ? 1.0 : 0.0;
    this.stanceBlend += (targetStanceBlend - this.stanceBlend) * Math.min(1, dt * 11);

    const targetZoom = this.isOpticalZoomed ? 1.0 : 0.0;
    this.zoomBlend += (targetZoom - this.zoomBlend) * Math.min(1, dt * 12);

    if (this.posture === 'overhead_2d') {
      const fov = 40;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      const span = Math.max(table.playLength * 0.66, table.playWidth * 1.15);
      const height = span / Math.tan((fov * 0.5 * Math.PI) / 180);
      this.camera.position.set(0, height, 0.001);
      this.camera.up.set(0, 0, -1);
      this.camera.lookAt(0, 0, 0);
      return;
    }

    this.camera.up.set(0, 1, 0);

    if (this.posture === 'free_walk') {
      this.camera.fov = this.ergonomics.surveyFovDeg - this.zoomBlend * 22;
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

    // Biomechanical Stance <-> Standing-Behind-Line Interpolation!
    if (!cueBall) return;

    const az = this.aimAzimuthRad + this.glanceYawOffset;
    const fx = Math.cos(az);
    const fz = Math.sin(az);
    const rx = -fz;
    const rz = fx;

    const chinM = this.ergonomics.chinHeightCm * 0.01;
    const eyeOffsetM = this.ergonomics.dominantEyeOffsetMm * 0.001;
    const elevLiftM = Math.sin((this.effectiveElevationDeg * Math.PI) / 180) * 0.42;

    // Down-on-shot eye position vs Standing-behind-line survey eye position
    const stanceDistBack = 0.56 + chinM * 0.95;
    const stanceEyeY = cueBall.pos.y + chinM + 0.032 + elevLiftM + this.glanceLiftOffset;

    const standDistBack = 1.28;
    const standEyeY = 0.66 + this.glanceLiftOffset; // ~1.45m human eye height above room floor!

    const b = this.stanceBlend;
    const distBack = standDistBack + (stanceDistBack - standDistBack) * b;
    const eyeY = standEyeY + (stanceEyeY - standEyeY) * b;
    const latOffset = eyeOffsetM * b;

    const camX = cueBall.pos.x - fx * distBack + rx * latOffset;
    const camZ = cueBall.pos.z - fz * distBack + rz * latOffset;
    this.camera.position.set(camX, eyeY, camZ);

    // Compute natural macular gaze distance: focus toward nearest ball ahead in aim cone (clamped 0.95m..2.1m)
    const focusDist = this.computeNaturalGazeDistance(cueBall, balls, fx, fz);
    const stanceLookDist = focusDist;
    const standLookDist = 0.85;
    const lookDist = standLookDist + (stanceLookDist - standLookDist) * b;

    const lookY =
      cueBall.pos.y * (1.12 * b + 0.65 * (1 - b)) + Math.tan(this.glancePitchOffset) * (distBack + lookDist);

    this.camera.lookAt(
      cueBall.pos.x + fx * lookDist + rx * latOffset * 0.25,
      lookY,
      cueBall.pos.z + fz * lookDist + rz * latOffset * 0.25
    );

    // Smooth Rectilinear FOV (43 deg in stance, 54 deg standing, 23 deg in optical focus zoom!)
    const baseFov =
      this.ergonomics.surveyFovDeg +
      (this.ergonomics.stanceFovDeg - this.ergonomics.surveyFovDeg) * b;
    const zoomedFov = Math.max(21, baseFov - 20 * this.zoomBlend);
    if (Math.abs(this.camera.fov - zoomedFov) > 0.02) {
      this.camera.fov = zoomedFov;
      this.camera.updateProjectionMatrix();
    }

    void ballInHandZone;
  }

  /**
   * Handles 3D mouse interaction for Ball-in-Hand placement & Sandbox free ball dragging.
   */
  public tryHandleBallDragPointerDown(
    clientX: number,
    clientY: number,
    balls: BallState[],
    activeCueBallId: number,
    table: TableBlueprint,
    ballInHandZone: false | 'anywhere' | 'behind_head_string' | 'd_zone'
  ): boolean {
    if (!ballInHandZone && !this.sandboxDragEnabled) return false;

    const hitPt = this.raycastToSlate(clientX, clientY);
    if (!hitPt) return false;

    if (this.sandboxDragEnabled) {
      // Find closest ball within 1.8 * radius
      let closest: BallState | null = null;
      let minDist = table.ballDiameter * 1.1;
      for (const b of balls) {
        if (b.phase === 'potted') continue;
        const d = Math.hypot(b.pos.x - hitPt.x, b.pos.z - hitPt.z);
        if (d < minDist) {
          minDist = d;
          closest = b;
        }
      }
      if (closest) {
        this.draggingBallId = closest.id;
        return true;
      }
    } else if (ballInHandZone) {
      const cb = balls.find((b) => b.id === activeCueBallId && b.phase !== 'potted');
      if (cb) {
        const d = Math.hypot(cb.pos.x - hitPt.x, cb.pos.z - hitPt.z);
        if (d < table.ballDiameter * 1.6 || this.posture === 'overhead_2d') {
          this.draggingBallId = cb.id;
          this.moveBallSafelyTo(cb, hitPt.x, hitPt.z, balls, table, ballInHandZone);
          return true;
        }
      }
    }
    return false;
  }

  public handleBallDragPointerMove(
    clientX: number,
    clientY: number,
    balls: BallState[],
    table: TableBlueprint,
    ballInHandZone: false | 'anywhere' | 'behind_head_string' | 'd_zone'
  ): boolean {
    if (this.draggingBallId === null) return false;
    const hitPt = this.raycastToSlate(clientX, clientY);
    if (!hitPt) return true;

    const b = balls.find((x) => x.id === this.draggingBallId);
    if (b) {
      const zone = this.sandboxDragEnabled ? 'anywhere' : ballInHandZone || 'anywhere';
      this.moveBallSafelyTo(b, hitPt.x, hitPt.z, balls, table, zone);
      this.callbacks.onAimOrSpinChanged();
    }
    return true;
  }

  public endBallDrag(): void {
    this.draggingBallId = null;
  }

  public isDraggingBall(): boolean {
    return this.draggingBallId !== null;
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

  private raycastToSlate(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.slatePlane, out);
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

  /**
   * Computes minimum physical cue elevation (deg) needed to clear a nearby cushion rail
   * or obstructing ball immediately behind the cue ball.
   */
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

    // 1. Distance backward to rail nose height (~1.27 R)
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
      // Rail cap is ~0.48*R higher than cue ball center, plus ~0.07m rail width behind nose
      const clearH = R * 0.58;
      const deg = (Math.atan2(clearH, Math.max(0.025, tRail)) * 180) / Math.PI;
      minDeg = Math.max(minDeg, deg);
    }

    // 2. Any ball directly behind cue ball along -aim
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
      if (this.keysDown.has('KeyS')) {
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
      if (this.keysDown.has('KeyE')) this.freeWalkPos.y += speed * 0.6;
      if (this.keysDown.has('KeyQ')) this.freeWalkPos.y -= speed * 0.6;

      const maxX = table.playLength * 0.5 + 2.4;
      const maxZ = table.playWidth * 0.5 + 2.3;
      this.freeWalkPos.x = Math.max(-maxX, Math.min(maxX, this.freeWalkPos.x));
      this.freeWalkPos.z = Math.max(-maxZ, Math.min(maxZ, this.freeWalkPos.z));
      this.freeWalkPos.y = Math.max(0.05, Math.min(2.2, this.freeWalkPos.y));
      return;
    }

    let changed = false;
    const rotRate = (fine ? 0.14 : 0.85) * dt;
    const microRate = 0.032 * dt; // Ultra-fine Q/E sub-degree trim!

    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) {
      this.aimAzimuthRad -= rotRate;
      changed = true;
    }
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) {
      this.aimAzimuthRad += rotRate;
      changed = true;
    }
    if (this.keysDown.has('KeyQ')) {
      this.aimAzimuthRad -= microRate;
      changed = true;
    }
    if (this.keysDown.has('KeyE') && !this.keysDown.has('AltLeft')) {
      this.aimAzimuthRad += microRate;
      changed = true;
    }
    if (this.keysDown.has('ArrowUp')) {
      this.userElevationDeg = Math.min(78, this.userElevationDeg + 28 * dt);
      changed = true;
    }
    if (this.keysDown.has('ArrowDown')) {
      this.userElevationDeg = Math.max(0, this.userElevationDeg - 28 * dt);
      changed = true;
    }

    if (changed) this.callbacks.onAimOrSpinChanged();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      // Ignore typing in input fields
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      this.keysDown.add(e.code);

      if (e.code === 'KeyS' && this.posture !== 'free_walk' && !e.repeat) {
        this.beginManualStroke();
      } else if (e.code === 'KeyV' && !e.repeat) {
        this.isElasticGlancing = true;
      } else if (e.code === 'KeyZ' && !e.repeat) {
        this.isOpticalZoomed = !this.isOpticalZoomed;
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (this.posture === 'stance') this.setPosture('standing_line');
        else if (this.posture === 'standing_line') this.setPosture('stance');
        else this.setPosture('stance');
      } else if (e.code === 'KeyF' && !e.repeat) {
        this.setPosture(this.posture === 'free_walk' ? 'stance' : 'free_walk');
      } else if (e.code === 'KeyT' && !e.repeat) {
        this.setPosture(this.posture === 'overhead_2d' ? 'stance' : 'overhead_2d');
      } else if (e.code === 'KeyC' && !e.repeat) {
        this.callbacks.onChalkCue();
      } else if (e.code === 'KeyR' && !e.repeat) {
        this.callbacks.onRetryLastShot();
      } else if (e.code === 'Tab' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onCycleCueBall();
      } else if (e.code === 'KeyP' && !e.repeat) {
        this.callbacks.onToggleReplay();
      } else if (e.code === 'Enter' && !e.repeat) {
        this.triggerAnimatedPresetStrike(this.selectedSpeedMs);
      } else if (e.code.startsWith('Digit') && !e.repeat) {
        const num = parseInt(e.code.replace('Digit', ''), 10);
        if (num >= 1 && num <= 7) {
          this.callbacks.onSelectPowerPresetIndex(num - 1);
        } else if (num === 0) {
          this.resetSpinAndElevation();
        }
      } else if (e.code === 'KeyL' && !e.repeat) {
        if (document.pointerLockElement === this.domElement) {
          document.exitPointerLock();
        } else {
          void this.domElement.requestPointerLock?.();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
      if (e.code === 'KeyS') {
        this.isStrokingMode = false;
        this.strokeHistory = [];
      } else if (e.code === 'KeyV') {
        this.isElasticGlancing = false;
      }
    });

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener('mousedown', (e) => {
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (e.button === 0) this.isLeftDragging = true;
      if (e.button === 2) this.isRightDragging = true;
      if (e.button === 1) this.isElasticGlancing = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isLeftDragging = false;
        this.endBallDrag();
      }
      if (e.button === 2) this.isRightDragging = false;
      if (e.button === 1) this.isElasticGlancing = false;
    });

    window.addEventListener('mousemove', (e) => {
      const isLocked = document.pointerLockElement === this.domElement;
      const dx = isLocked ? e.movementX : e.clientX - this.lastMouseX;
      const dy = isLocked ? e.movementY : e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;

      if (this.draggingBallId !== null) return;
      if (!isLocked && !this.isLeftDragging && !this.isRightDragging && !this.isStrokingMode && !this.isElasticGlancing) {
        return;
      }

      this.handleMouseDelta(dx, dy);
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (this.keysDown.has('AltLeft') || this.keysDown.has('AltRight')) {
          this.userElevationDeg = Math.max(0, Math.min(78, this.userElevationDeg - e.deltaY * 0.06));
          this.callbacks.onAimOrSpinChanged();
        } else {
          // Smoothly adjust chin height or stand/drop
          this.ergonomics.chinHeightCm = Math.max(
            3.2,
            Math.min(22.0, this.ergonomics.chinHeightCm + e.deltaY * 0.015)
          );
        }
      },
      { passive: false }
    );

    // Mobile / Android Touchscreen Support (1-finger precision aim, 2-finger pinch optical zoom)
    let touchLastX = 0;
    let touchLastY = 0;
    let pinchLastDist = 0;
    this.domElement.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) {
          touchLastX = e.touches[0].clientX;
          touchLastY = e.touches[0].clientY;
        } else if (e.touches.length === 2) {
          pinchLastDist = Math.hypot(
            e.touches[1].clientX - e.touches[0].clientX,
            e.touches[1].clientY - e.touches[0].clientY
          );
        }
      },
      { passive: true }
    );
    this.domElement.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        if (this.draggingBallId !== null) return;
        if (e.touches.length === 1) {
          const dx = e.touches[0].clientX - touchLastX;
          const dy = e.touches[0].clientY - touchLastY;
          touchLastX = e.touches[0].clientX;
          touchLastY = e.touches[0].clientY;
          this.handleMouseDelta(dx * 0.85, dy * 0.85);
        } else if (e.touches.length === 2) {
          const d = Math.hypot(
            e.touches[1].clientX - e.touches[0].clientX,
            e.touches[1].clientY - e.touches[0].clientY
          );
          if (Math.abs(d - pinchLastDist) > 18) {
            this.isOpticalZoomed = d > pinchLastDist;
            pinchLastDist = d;
          }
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
    // Pulling mouse DOWN (+dyPx) draws the cue BACKWARD (+pullBackMeters);
    // Pushing mouse UP (-dyPx) drives the cue FORWARD toward the cue ball!
    const deltaPull = dyPx * 0.00145 * dirSign;
    const prevPull = this.pullBackMeters;
    const nextPull = this.pullBackMeters + deltaPull;
    const now = performance.now();

    this.lateralAccumPx = this.lateralAccumPx * 0.85 + dxPx;
    this.strokeHistory.push({ t: now, pullM: nextPull, latPx: this.lateralAccumPx });
    if (this.strokeHistory.length > 24) this.strokeHistory.shift();

    if (nextPull > this.maxPullDuringStrokeM) {
      this.maxPullDuringStrokeM = nextPull;
    }

    // Check cue tip impact crossing (from pulled back > 0.015m across <= 0)!
    if (prevPull > 0.004 && nextPull <= 0 && this.maxPullDuringStrokeM > 0.018) {
      // Compute forward velocity over the last ~45ms delivery window
      let lookback = this.strokeHistory[0];
      for (let i = this.strokeHistory.length - 1; i >= 0; i--) {
        if (now - this.strokeHistory[i].t <= 55) {
          lookback = this.strokeHistory[i];
        }
      }
      const dtSec = Math.max(0.008, (now - lookback.t) * 0.001);
      const rawSpeed = (lookback.pullM - nextPull) / dtSec;
      const cueSpeedMs = Math.max(0.32, Math.min(11.2, rawSpeed * 1.48));

      const latErrRad = this.ergonomics.strictStrokeDeviation
        ? Math.max(-0.035, Math.min(0.035, this.lateralAccumPx * 0.00028))
        : 0;
      const latDeg = (this.lateralAccumPx * 0.00028 * 180) / Math.PI;

      const backCm = Math.round(this.maxPullDuringStrokeM * 100);
      const absLat = Math.abs(latDeg);
      const tempoRatingZh =
        absLat < 0.25
          ? '笔直纯净出杆 (Straight Delivery)'
          : absLat < 0.7
            ? '轻微侧偏 (Minor Lateral Drift)'
            : '出杆明显歪斜 (Crooked Stroke)';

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

    this.pullBackMeters = Math.max(0, Math.min(0.34, nextPull));
  }

  private handleMouseDelta(dx: number, dy: number): void {
    const fine = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');
    const sens = this.ergonomics.mouseAimSensitivity * (fine ? this.ergonomics.fineAimMultiplier : 1.0);

    // 1. Active manual cue stroke ('S' held)
    if (this.isStrokingMode) {
      this.feedManualStrokeDelta(dy, dx);
      return;
    }

    // 2. Anchored Elastic Head-Glance ('V' or Middle Mouse)
    if (this.isElasticGlancing) {
      this.glanceYawOffset = Math.max(-1.2, Math.min(1.2, this.glanceYawOffset + dx * 0.0032));
      this.glancePitchOffset = Math.max(-0.45, Math.min(0.55, this.glancePitchOffset - dy * 0.0025));
      if (dy < 0) {
        this.glanceLiftOffset = Math.min(0.42, this.glanceLiftOffset - dy * 0.0008);
      }
      return;
    }

    // 3. Free-Walk look ('F')
    if (this.posture === 'free_walk') {
      this.freeWalkYaw += dx * 0.003 * sens;
      this.freeWalkPitch = Math.max(-1.25, Math.min(0.85, this.freeWalkPitch - dy * 0.0028 * sens));
      return;
    }

    // 4. Cue Elevation adjustment ('G' held)
    if (this.keysDown.has('KeyG')) {
      this.userElevationDeg = Math.max(0, Math.min(78, this.userElevationDeg - dy * 0.22));
      this.callbacks.onAimOrSpinChanged();
      return;
    }

    // 5. Right-Mouse Drag or Alt + Mouse = Tip English Spin Offset!
    if (this.isRightDragging || this.keysDown.has('AltLeft') || this.keysDown.has('AltRight')) {
      this.tipOffsetX += dx * 0.0055;
      this.tipOffsetY -= dy * 0.0055;
      const mag = Math.hypot(this.tipOffsetX, this.tipOffsetY);
      if (mag > 1) {
        this.tipOffsetX /= mag;
        this.tipOffsetY /= mag;
      }
      this.callbacks.onAimOrSpinChanged();
      return;
    }

    // 6. Primary Horizontal Azimuth Aiming + Subtle Stance Chin-Height Tilt!
    // Zooming narrows angular rate automatically so screen-space aiming stays buttery-consistent!
    const zoomDamping = this.isOpticalZoomed ? 0.45 : 1.0;
    this.aimAzimuthRad += dx * 0.0022 * sens * zoomDamping;
    this.callbacks.onAimOrSpinChanged();
  }
}
