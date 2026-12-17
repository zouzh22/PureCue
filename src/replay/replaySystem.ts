import * as THREE from 'three';
import {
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

  // Free orbit camera angles during replay
  public orbitAzimuth = -Math.PI * 0.72;
  public orbitElevation = 0.52;
  public orbitDistance = 2.35;

  public startReplay(record: ShotRecord, mode: ReplayCameraMode = 'broadcast'): void {
    if (record.replayFrames.length === 0) return;
    this.activeRecord = record;
    this.cameraMode = mode;
    this.currentTime = 0;
    this.isPaused = false;
    this.isReplaying = true;
  }

  public stopReplay(): void {
    this.isReplaying = false;
    this.isPaused = false;
  }

  public seekTo(timeSec: number): void {
    if (!this.activeRecord) return;
    this.currentTime = Math.max(0, Math.min(this.activeRecord.duration, timeSec));
  }

  /**
   * Advances replay clock, returns interpolated 6-DOF ball states at currentTime,
   * and updates the 3D camera rig according to the selected ReplayCameraMode.
   */
  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    table: TableBlueprint
  ): ReplayFrameBall[] | null {
    if (!this.isReplaying || !this.activeRecord) return null;

    if (!this.isPaused) {
      this.currentTime += dt * this.playbackSpeed;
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

    switch (this.cameraMode) {
      case 'pov': {
        camera.fov = 43;
        camera.updateProjectionMatrix();
        const az = record.strike.aimAzimuthRad;
        const fx = Math.cos(az);
        const fz = Math.sin(az);
        camera.position.set(preCb.pos.x - fx * 0.64, preCb.pos.y + 0.12, preCb.pos.z - fz * 0.64);
        camera.lookAt(preCb.pos.x + fx * 1.45, preCb.pos.y * 1.1, preCb.pos.z + fz * 1.45);
        break;
      }

      case 'broadcast': {
        // Crucible TV End-Table Broadcast Rig (elevated behind foot/baulk end capturing whole table!)
        camera.fov = 44;
        camera.updateProjectionMatrix();
        const endX = table.playLength * 0.5 + 1.45;
        camera.position.set(endX, 1.36, 0.0);
        camera.lookAt(-table.playLength * 0.08, 0.02, 0);
        break;
      }

      case 'follow_cue': {
        camera.fov = 46;
        camera.updateProjectionMatrix();
        const az = record.strike.aimAzimuthRad;
        const fx = Math.cos(az);
        const fz = Math.sin(az);
        camera.position.set(cb.x - fx * 0.72, Math.max(0.24, cb.y + 0.22), cb.z - fz * 0.72);
        camera.lookAt(cb.x + fx * 0.35, cb.y, cb.z + fz * 0.35);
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
        camera.position.set(
          tx - (dirToCenterX / len) * 0.52,
          0.34,
          tz - (dirToCenterZ / len) * 0.52
        );
        camera.lookAt(tx + (dirToCenterX / len) * 0.18, 0.03, tz + (dirToCenterZ / len) * 0.18);
        break;
      }

      case 'free_orbit': {
        camera.fov = 45;
        camera.updateProjectionMatrix();
        const cx = Math.cos(this.orbitElevation) * Math.cos(this.orbitAzimuth) * this.orbitDistance;
        const cy = Math.max(0.15, Math.sin(this.orbitElevation) * this.orbitDistance);
        const cz = Math.cos(this.orbitElevation) * Math.sin(this.orbitAzimuth) * this.orbitDistance;
        camera.position.set(cx, cy, cz);
        camera.lookAt(0, 0.03, 0);
        break;
      }
    }
  }
}
