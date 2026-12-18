import * as THREE from 'three';
import {
  PhysicsEvent,
  ReplayFrameBall,
  ShotRecord,
  TableBlueprint,
} from '../core/types';

export type ReplayCameraMode =
  | 'pov'
  | 'broadcast'
  | 'follow_cue'
  | 'pocket_closeup'
  | 'free_orbit';

/**
 * 120Hz Multi-Angle Instant Replay & Slow-Motion Analysis Engine.
 * Supports smooth quaternion slerp & linear interpolation at arbitrary slow-motion rates
 * (0.1x super-slow-mo to inspect throw/jaw-rattle -> 2.0x), frame scrubbing, JSON export,
 * and 5 instant broadcast/player camera rigs.
 */
export class ShotReplaySystem {
  public activeRecord: ShotRecord | null = null;
  public isReplaying = false;
  public isPaused = false;
  public playbackSpeed = 1.0; // 0.1, 0.25, 0.5, 1.0, 2.0
  public currentTime = 0;
  public cameraMode: ReplayCameraMode = 'broadcast';

  // Free 360° orbit + pan + zoom camera state during replay
  public orbitPivot = new THREE.Vector3(0, 0.03, 0);
  public orbitAzimuth = -Math.PI * 0.72;
  public orbitElevation = 0.52;
  public orbitDistance = 2.35;
  public presetZoomScale = 1.0;
  private lastLookTarget = new THREE.Vector3(0, 0.03, 0);
  private audioCursorIdx = 0;
  private dueAudioEvents: PhysicsEvent[] = [];

  public startReplay(record: ShotRecord, mode: ReplayCameraMode = 'broadcast'): void {
    if (record.replayFrames.length === 0) return;
    this.activeRecord = record;
    this.cameraMode = mode;
    this.currentTime = 0;
    this.audioCursorIdx = 0;
    this.dueAudioEvents = [];
    this.isPaused = false;
    this.presetZoomScale = 1.0;
    this.orbitPivot.set(0, 0.03, 0);
    this.orbitAzimuth = -Math.PI * 0.72;
    this.orbitElevation = 0.52;
    this.orbitDistance = 2.35;
    this.isReplaying = true;
  }

  public stopReplay(): void {
    this.isReplaying = false;
    this.isPaused = false;
    this.dueAudioEvents = [];
  }

  public setCameraMode(mode: ReplayCameraMode, table?: TableBlueprint): void {
    this.cameraMode = mode;
    this.presetZoomScale = 1.0;
    if (mode === 'free_orbit') {
      this.orbitPivot.set(0, 0.03, 0);
      this.orbitAzimuth = -Math.PI * 0.72;
      this.orbitElevation = 0.52;
      this.orbitDistance = Math.max(2.1, (table?.playLength ?? 2.54) * 0.82);
    }
  }

  /**
   * Seamlessly captures the exact active preset camera pose into `free_orbit` with ZERO 1-frame jump,
   * so dragging or WASD-moving from ANY replay camera angle immediately grants 360° freedom!
   */
  public captureCurrentCameraIntoFreeOrbit(camera: THREE.PerspectiveCamera): void {
    if (this.cameraMode === 'free_orbit') return;
    this.orbitPivot.copy(this.lastLookTarget);
    const offset = camera.position.clone().sub(this.orbitPivot);
    const dist = Math.max(0.24, Math.min(6.2, offset.length() || 2.1));
    this.orbitDistance = dist;
    const sinElev = Math.max(-0.985, Math.min(0.985, offset.y / dist));
    this.orbitElevation = Math.max(0.05, Math.min(1.45, Math.asin(sinElev)));
    this.orbitAzimuth = Math.atan2(offset.z, offset.x);
    this.cameraMode = 'free_orbit';
  }

  public orbitByPixels(camera: THREE.PerspectiveCamera, dx: number, dy: number): void {
    if (!this.isReplaying) return;
    this.captureCurrentCameraIntoFreeOrbit(camera);
    this.orbitAzimuth += dx * 0.0052;
    this.orbitElevation = Math.max(0.05, Math.min(1.45, this.orbitElevation + dy * 0.0046));
  }

  public panByPixels(
    camera: THREE.PerspectiveCamera,
    dx: number,
    dy: number,
    table?: TableBlueprint
  ): void {
    if (!this.isReplaying) return;
    this.captureCurrentCameraIntoFreeOrbit(camera);
    const fx = -Math.cos(this.orbitAzimuth);
    const fz = -Math.sin(this.orbitAzimuth);
    const rx = Math.sin(this.orbitAzimuth);
    const rz = -Math.cos(this.orbitAzimuth);
    const scale = 0.00145 * Math.max(0.55, this.orbitDistance);
    this.orbitPivot.x += (-rx * dx + fx * dy) * scale;
    this.orbitPivot.z += (-rz * dx + fz * dy) * scale;
    this.clampOrbitPivot(table);
  }

  public panByKeyboard(
    camera: THREE.PerspectiveCamera,
    forwardInput: number,
    rightInput: number,
    dt: number,
    table?: TableBlueprint
  ): void {
    if (!this.isReplaying || (forwardInput === 0 && rightInput === 0)) return;
    this.captureCurrentCameraIntoFreeOrbit(camera);
    const fx = -Math.cos(this.orbitAzimuth);
    const fz = -Math.sin(this.orbitAzimuth);
    const rx = Math.sin(this.orbitAzimuth);
    const rz = -Math.cos(this.orbitAzimuth);
    const speed = Math.max(0.85, this.orbitDistance * 0.85) * dt;
    this.orbitPivot.x += (fx * forwardInput + rx * rightInput) * speed;
    this.orbitPivot.z += (fz * forwardInput + rz * rightInput) * speed;
    this.clampOrbitPivot(table);
  }

  public zoomByWheel(deltaY: number): void {
    if (!this.isReplaying) return;
    const factor = Math.exp(Math.max(-0.32, Math.min(0.32, deltaY * 0.0014)));
    if (this.cameraMode === 'free_orbit') {
      this.orbitDistance = Math.max(0.24, Math.min(6.2, this.orbitDistance * factor));
    } else {
      this.presetZoomScale = Math.max(0.35, Math.min(2.4, this.presetZoomScale * factor));
    }
  }

  private clampOrbitPivot(table?: TableBlueprint): void {
    const maxX = (table ? table.playLength * 0.65 : 1.9) + 0.85;
    const maxZ = (table ? table.playWidth * 0.65 : 1.0) + 0.85;
    this.orbitPivot.x = Math.max(-maxX, Math.min(maxX, this.orbitPivot.x));
    this.orbitPivot.z = Math.max(-maxZ, Math.min(maxZ, this.orbitPivot.z));
  }

  public seekTo(timeSec: number): void {
    if (!this.activeRecord) return;
    this.currentTime = Math.max(0, Math.min(this.activeRecord.duration, timeSec));
    this.dueAudioEvents = [];
    // Fast-forward audio cursor to `currentTime` so scrubbing never blasts past collisions!
    const evs = this.activeRecord.events;
    let idx = 0;
    while (idx < evs.length && evs[idx].time < this.currentTime - 1e-4) {
      idx++;
    }
    this.audioCursorIdx = idx;
  }

  public consumeDueAudioEvents(): PhysicsEvent[] {
    if (this.dueAudioEvents.length === 0) return [];
    const out = this.dueAudioEvents;
    this.dueAudioEvents = [];
    return out;
  }

  /**
   * Advances replay clock, collects speed-synchronized 48kHz audio events for the elapsed slice,
   * returns interpolated 6-DOF ball states at currentTime, and updates the 3D camera rig.
   */
  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    table: TableBlueprint
  ): ReplayFrameBall[] | null {
    if (!this.isReplaying || !this.activeRecord) return null;

    if (!this.isPaused) {
      const prevTime = this.currentTime;
      const rate = Math.max(0.15, this.playbackSpeed);
      this.currentTime += dt * this.playbackSpeed;

      const evs = this.activeRecord.events;
      while (
        this.audioCursorIdx < evs.length &&
        evs[this.audioCursorIdx].time <= this.currentTime + 1e-5
      ) {
        const ev = evs[this.audioCursorIdx++];
        if (ev.time >= prevTime - 1e-4) {
          this.dueAudioEvents.push({
            ...ev,
            time: prevTime + Math.max(0, ev.time - prevTime) / rate,
          });
        }
      }

      if (this.currentTime >= this.activeRecord.duration) {
        this.currentTime = this.activeRecord.duration;
        this.isPaused = true;
      }
    }

    const interpolated = this.sampleInterpolatedBalls(this.activeRecord, this.currentTime);
    this.applyReplayCameraRig(camera, this.activeRecord, interpolated, table);
    return interpolated;
  }

  private sampleInterpolatedBalls(record: ShotRecord, t: number): ReplayFrameBall[] {
    const frames = record.replayFrames;
    if (frames.length === 1 || t <= frames[0].time) return frames[0].balls;
    const last = frames[frames.length - 1];
    if (t >= last.time) return last.balls;

    // Binary search surrounding 120Hz frames
    let lo = 0;
    let hi = frames.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].time <= t) lo = mid;
      else hi = mid;
    }

    const fA = frames[lo];
    const fB = frames[hi];
    const span = Math.max(1e-6, fB.time - fA.time);
    const alpha = Math.max(0, Math.min(1, (t - fA.time) / span));

    const qA = new THREE.Quaternion();
    const qB = new THREE.Quaternion();

    return fA.balls.map((bA, idx) => {
      const bB = fB.balls[idx] ?? bA;
      qA.set(bA.qx, bA.qy, bA.qz, bA.qw);
      qB.set(bB.qx, bB.qy, bB.qz, bB.qw);
      qA.slerp(qB, alpha);

      return {
        id: bA.id,
        x: bA.x + (bB.x - bA.x) * alpha,
        y: bA.y + (bB.y - bA.y) * alpha,
        z: bA.z + (bB.z - bA.z) * alpha,
        qx: qA.x,
        qy: qA.y,
        qz: qA.z,
        qw: qA.w,
        phase: alpha < 0.5 ? bA.phase : bB.phase,
        wx: bA.wx + (bB.wx - bA.wx) * alpha,
        wy: bA.wy + (bB.wy - bA.wy) * alpha,
        wz: bA.wz + (bB.wz - bA.wz) * alpha,
        speed: bA.speed + (bB.speed - bA.speed) * alpha,
      };
    });
  }

  private applyReplayCameraRig(
    camera: THREE.PerspectiveCamera,
    record: ShotRecord,
    balls: ReplayFrameBall[],
    table: TableBlueprint
  ): void {
    camera.up.set(0, 1, 0);
    const cbId = record.strike.cueBallId;
    const cb = balls.find((b) => b.id === cbId) ?? balls[0];
    const preCb = record.preShotBalls.find((b) => b.id === cbId) ?? record.preShotBalls[0];

    const placePresetCam = (
      camX: number,
      camY: number,
      camZ: number,
      lookX: number,
      lookY: number,
      lookZ: number
    ) => {
      this.lastLookTarget.set(lookX, lookY, lookZ);
      const z = this.presetZoomScale;
      camera.position.set(
        lookX + (camX - lookX) * z,
        Math.max(0.08, lookY + (camY - lookY) * z),
        lookZ + (camZ - lookZ) * z
      );
      camera.lookAt(lookX, lookY, lookZ);
    };

    switch (this.cameraMode) {
      case 'pov': {
        camera.fov = 41;
        camera.updateProjectionMatrix();
        const az = record.strike.aimAzimuthRad;
        const fx = Math.cos(az);
        const fz = Math.sin(az);
        placePresetCam(
          preCb.pos.x - fx * 0.7,
          preCb.pos.y + 0.11,
          preCb.pos.z - fz * 0.7,
          preCb.pos.x + fx * 1.35,
          preCb.pos.y * 1.05,
          preCb.pos.z + fz * 1.35
        );
        break;
      }

      case 'broadcast': {
        // Crucible TV End-Table Broadcast Rig (elevated behind foot/baulk end capturing whole table!)
        camera.fov = 44;
        camera.updateProjectionMatrix();
        const endX = table.playLength * 0.5 + 1.45;
        placePresetCam(endX, 1.36, 0.0, -table.playLength * 0.08, 0.02, 0);
        break;
      }

      case 'follow_cue': {
        camera.fov = 46;
        camera.updateProjectionMatrix();
        const az = record.strike.aimAzimuthRad;
        const fx = Math.cos(az);
        const fz = Math.sin(az);
        placePresetCam(
          cb.x - fx * 0.72,
          Math.max(0.24, cb.y + 0.22),
          cb.z - fz * 0.72,
          cb.x + fx * 0.35,
          cb.y,
          cb.z + fz * 0.35
        );
        break;
      }

      case 'pocket_closeup': {
        camera.fov = 38;
        camera.updateProjectionMatrix();
        const potEvt = record.events.find((e) => e.type === 'ball_potted' && e.ballA !== cbId);
        const hitEvt = record.events.find((e) => e.type === 'ball_ball');
        let tx = 0;
        let tz = 0;
        if (potEvt && potEvt.pocketIndex !== undefined && table.pockets[potEvt.pocketIndex]) {
          const pk = table.pockets[potEvt.pocketIndex];
          tx = pk.mouthX;
          tz = pk.mouthZ;
        } else if (hitEvt) {
          tx = hitEvt.pos.x;
          tz = hitEvt.pos.z;
        }
        // Position camera looking back from pocket mouth toward incoming ball angle!
        const dirToCenterX = -tx;
        const dirToCenterZ = -tz;
        const len = Math.hypot(dirToCenterX, dirToCenterZ) || 1;
        placePresetCam(
          tx - (dirToCenterX / len) * 0.52,
          0.34,
          tz - (dirToCenterZ / len) * 0.52,
          tx + (dirToCenterX / len) * 0.18,
          0.03,
          tz + (dirToCenterZ / len) * 0.18
        );
        break;
      }

      case 'free_orbit': {
        camera.fov = 44;
        camera.updateProjectionMatrix();
        this.lastLookTarget.copy(this.orbitPivot);
        const cx =
          this.orbitPivot.x +
          Math.cos(this.orbitElevation) * Math.cos(this.orbitAzimuth) * this.orbitDistance;
        const cy = Math.max(
          0.09,
          this.orbitPivot.y + Math.sin(this.orbitElevation) * this.orbitDistance
        );
        const cz =
          this.orbitPivot.z +
          Math.cos(this.orbitElevation) * Math.sin(this.orbitAzimuth) * this.orbitDistance;
        camera.position.set(cx, cy, cz);
        camera.lookAt(this.orbitPivot);
        break;
      }
    }
  }
}
