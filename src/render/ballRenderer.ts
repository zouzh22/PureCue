import * as THREE from 'three';
import {
  BallState,
  DisciplineId,
  ReplayFrameBall,
  TableBlueprint,
  TrainingAidsConfig,
  TrajectorySample,
} from '../core/types';
import { isInsidePocketCutout } from '../physics/clothDynamics';
import { AimPredictionResult } from '../physics/engine';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * PureCue V3 High-Gloss Phenolic Ball & True-3D Variable-Width Aiming Guide Renderer:
 * Uses real 3D ribbon/dash/dot/corridor geometry instead of 1px WebGL GL_LINES so line thickness,
 * styles (Solid / Dashed / Dotted / Ball-Width Corridor), multi-cushion bounce segments,
 * adjustable metric lengths, and Ring/Crystal Ghost Balls render crisply on macOS Metal!
 */
export class BallRenderer {
  public group = new THREE.Group();
  private ballMeshes = new Map<number, THREE.Mesh>();
  private shadowMeshes = new Map<number, THREE.Mesh>();

  private ribbonGroup = new THREE.Group();
  private guideGroup = new THREE.Group();
  private selectionRing: THREE.Group;

  private currentRadius = 0.028575;
  private sphereGeom: THREE.SphereGeometry;
  private shadowGeom: THREE.PlaneGeometry;

  constructor() {
    this.group.name = 'BallsAndTrajectoriesGroup';
    this.sphereGeom = new THREE.SphereGeometry(this.currentRadius, 64, 48);
    this.shadowGeom = new THREE.PlaneGeometry(1, 1);

    this.selectionRing = new THREE.Group();
    const ringOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.034, 0.04, 36),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
      })
    );
    ringOuter.rotation.x = -Math.PI / 2;
    this.selectionRing.add(ringOuter);

    // 4 directional cardinal chevrons indicating 360° planar ball placement
    const arrowGeom = new THREE.CircleGeometry(0.0055, 3);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const arr = new THREE.Mesh(arrowGeom, arrowMat);
      arr.rotation.x = -Math.PI / 2;
      arr.rotation.z = -a;
      arr.position.set(Math.cos(a) * 0.048, 0.0002, Math.sin(a) * 0.048);
      this.selectionRing.add(arr);
    }
    this.selectionRing.visible = false;

    this.group.add(this.selectionRing);
    this.group.add(this.ribbonGroup);
    this.group.add(this.guideGroup);
  }

  public rebuildForBalls(balls: BallState[], discipline: DisciplineId): void {
    this.clearBalls();
    if (balls.length === 0) return;

    this.currentRadius = balls[0].radius;
    this.sphereGeom.dispose();
    this.sphereGeom = new THREE.SphereGeometry(this.currentRadius, 64, 48);

    const shadowTex = ProceduralTextureFactory.getBallContactShadowTexture();
    const microRoughTex = ProceduralTextureFactory.getBallMicroRoughnessTexture();

    for (const b of balls) {
      const tex = ProceduralTextureFactory.getBallTexture(b.spec, discipline);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughnessMap: microRoughTex,
        roughness: 0.095,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughnessMap: microRoughTex,
        clearcoatRoughness: 0.038,
        reflectivity: 0.96,
        ior: 1.58,
        envMapIntensity: 3.4,
      });

      const mesh = new THREE.Mesh(this.sphereGeom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      this.ballMeshes.set(b.id, mesh);
      this.group.add(mesh);

      const sMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const sMesh = new THREE.Mesh(this.shadowGeom, sMat);
      sMesh.rotation.x = -Math.PI / 2;
      this.shadowMeshes.set(b.id, sMesh);
      this.group.add(sMesh);
    }

    this.syncFromPhysics(balls, null, false);
  }

  public syncFromPhysics(
    balls: BallState[],
    table: TableBlueprint | null,
    highlightBallInHandId: number | false
  ): void {
    for (const b of balls) {
      const mesh = this.ballMeshes.get(b.id);
      const shadow = this.shadowMeshes.get(b.id);
      if (!mesh || !shadow) continue;

      if (b.phase === 'potted') {
        mesh.visible = false;
        shadow.visible = false;
        continue;
      }

      mesh.visible = true;
      mesh.position.set(b.pos.x, b.pos.y, b.pos.z);
      mesh.quaternion.set(b.orientation.x, b.orientation.y, b.orientation.z, b.orientation.w);

      const overHole = table ? isInsidePocketCutout(b.pos.x, b.pos.z, table) : false;
      if (overHole || b.pos.y < b.radius * 0.85) {
        shadow.visible = false;
      } else {
        shadow.visible = true;
        const heightAboveCloth = Math.max(0, b.pos.y - b.radius);
        const spread = 1 + heightAboveCloth * 14;
        const diam = b.radius * 2.15 * spread;
        shadow.scale.set(diam, diam, 1);
        shadow.position.set(b.pos.x, 0.0006, b.pos.z);
        const mat = shadow.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0.08, 0.74 / (1 + heightAboveCloth * 28));
      }

      if (highlightBallInHandId !== false && b.id === highlightBallInHandId) {
        this.selectionRing.visible = true;
        this.selectionRing.position.set(b.pos.x, 0.0016, b.pos.z);
        const s = b.radius / 0.028575;
        this.selectionRing.scale.set(s, 1, s);
      }
    }

    if (highlightBallInHandId === false) {
      this.selectionRing.visible = false;
    }
  }

  public syncFromReplayFrame(frameBalls: ReplayFrameBall[], table: TableBlueprint): void {
    this.selectionRing.visible = false;
    for (const fb of frameBalls) {
      const mesh = this.ballMeshes.get(fb.id);
      const shadow = this.shadowMeshes.get(fb.id);
      if (!mesh || !shadow) continue;

      if (fb.phase === 'potted') {
        mesh.visible = false;
        shadow.visible = false;
        continue;
      }

      mesh.visible = true;
      mesh.position.set(fb.x, fb.y, fb.z);
      mesh.quaternion.set(fb.qx, fb.qy, fb.qz, fb.qw);

      const overHole = isInsidePocketCutout(fb.x, fb.z, table);
      if (overHole || fb.y < this.currentRadius * 0.85) {
        shadow.visible = false;
      } else {
        shadow.visible = true;
        const h = Math.max(0, fb.y - this.currentRadius);
        const diam = this.currentRadius * 2.15 * (1 + h * 14);
        shadow.scale.set(diam, diam, 1);
        shadow.position.set(fb.x, 0.0006, fb.z);
        (shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.74 / (1 + h * 28));
      }
    }
  }

  public setPostShotRibbon(samples: TrajectorySample[], visible: boolean): void {
    this.disposeChildren(this.ribbonGroup);
    if (!visible || samples.length < 2) return;

    const positions: number[] = [];
    const colors: number[] = [];

    for (const s of samples) {
      positions.push(s.x, Math.max(0.002, s.y - this.currentRadius + 0.0025), s.z);
      if (s.phase === 'airborne') {
        colors.push(0.98, 0.57, 0.14);
      } else if (s.phase === 'sliding') {
        colors.push(0.22, 0.74, 0.98);
      } else {
        colors.push(0.2, 0.88, 0.52);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
    });
    this.ribbonGroup.add(new THREE.Line(geom, mat));
  }

  public setGuidesVisible(visible: boolean): void {
    this.guideGroup.visible = visible;
  }

  /**
   * Renders full player-customizable V3 Aiming Lines & Ghost Ball:
   * - Styles: `'solid'` | `'dashed'` | `'dotted'` | `'corridor'` (full ball-width corridor!)
   * - Lengths: independent metric cutoffs for primary aim line, object-ball line, and cue-ball deflection path
   * - Cushion Bounces: `0`, `1`, or `2` rail reflections
   * - Ghost Ball: `'ring'` (precision cloth ring + contact dot) | `'crystal'` (3D translucent sphere) | `'off'`
   * - Color Palette & Thickness/Opacity sliders.
   */
  public updateTrainingGuides(
    cueBallPos: { x: number; y: number; z: number } | null,
    aimAzimuthRad: number,
    prediction: AimPredictionResult | null,
    opts: TrainingAidsConfig,
    table?: TableBlueprint
  ): void {
    this.disposeChildren(this.guideGroup);
    if (!cueBallPos || opts.aimPreset === 'off') return;

    const palettes: Record<
      TrainingAidsConfig['lineColorPreset'],
      { main: number; cue: number; obj: number; ghost: number }
    > = {
      classic_white: { main: 0xf8fafc, cue: 0x38bdf8, obj: 0xfbbf24, ghost: 0xffffff },
      cyan_ice: { main: 0x38bdf8, cue: 0xc084fc, obj: 0x34d399, ghost: 0x7dd3fc },
      emerald_neon: { main: 0x34d399, cue: 0x38bdf8, obj: 0xfde047, ghost: 0x6ee7b7 },
      amber_gold: { main: 0xfde047, cue: 0x38bdf8, obj: 0xfb7185, ghost: 0xfef08a },
    };
    const pal = palettes[opts.lineColorPreset ?? 'classic_white'] ?? palettes.classic_white;
    const baseHalfW = 0.0017 * (opts.lineThicknessScale ?? 1.0);
    const opacity = opts.lineOpacity ?? 0.78;
    const guideY = 0.0022; // Crisp slightly-elevated plane right on the cloth surface (zero parallax error!)

    const hx = table ? table.playLength * 0.5 - this.currentRadius : 1.8;
    const hz = table ? table.playWidth * 0.5 - this.currentRadius : 0.9;

    // 1. Primary Geometric Aiming Line (with optional Multi-Cushion Specular Bank Reflections!)
    if (opts.geometricAimLine && opts.aimLineLengthM > 0.05) {
      let remLen = opts.aimLineLengthM;
      let curX = cueBallPos.x;
      let curZ = cueBallPos.z;
      let dirX = Math.cos(aimAzimuthRad);
      let dirZ = Math.sin(aimAzimuthRad);

      const aimPoly: THREE.Vector3[] = [new THREE.Vector3(curX, guideY, curZ)];
      const maxSegments = 1 + (opts.cushionBounces ?? 0);

      for (let seg = 0; seg < maxSegments && remLen > 0.01; seg++) {
        let tx = Infinity;
        let tz = Infinity;
        if (Math.abs(dirX) > 1e-5) {
          const cand = ((dirX > 0 ? hx : -hx) - curX) / dirX;
          if (cand > 1e-4) tx = cand;
        }
        if (Math.abs(dirZ) > 1e-5) {
          const cand = ((dirZ > 0 ? hz : -hz) - curZ) / dirZ;
          if (cand > 1e-4) tz = cand;
        }
        const tHit = Math.min(tx, tz);
        if (!Number.isFinite(tHit) || tHit <= 0) break;

        // Stop cleanly at Ghost Ball center if it lies along this ray segment before the cushion!
        if (prediction?.ghostBallCenter) {
          const dxG = prediction.ghostBallCenter.x - curX;
          const dzG = prediction.ghostBallCenter.z - curZ;
          const dGhost = Math.hypot(dxG, dzG);
          const alignDot = dGhost > 1e-4 ? (dxG * dirX + dzG * dirZ) / dGhost : 0;
          if (dGhost > 1e-4 && alignDot > 0.985 && dGhost <= tHit + 0.005) {
            const step = Math.min(remLen, dGhost);
            aimPoly.push(new THREE.Vector3(curX + dirX * step, guideY, curZ + dirZ * step));
            break;
          }
        }

        if (remLen <= tHit) {
          aimPoly.push(new THREE.Vector3(curX + dirX * remLen, guideY, curZ + dirZ * remLen));
          break;
        }

        curX += dirX * tHit;
        curZ += dirZ * tHit;
        remLen -= tHit;
        aimPoly.push(new THREE.Vector3(curX, guideY, curZ));

        // Stop if bounce enters a pocket opening
        if (table && this.isNearPocketMouth(curX, curZ, table)) {
          break;
        }

        if (tx < tz) dirX = -dirX;
        else dirZ = -dirZ;
      }

      if (aimPoly.length >= 2) {
        this.addStyledPolylineMeshes(
          this.guideGroup,
          aimPoly,
          opts.aimLineStyle ?? 'solid',
          pal.main,
          baseHalfW,
          opacity,
          this.currentRadius
        );
      }
    }

    if (!prediction) return;

    // 2. Ghost Ball Contact Indicator ('ring' or 'crystal')
    const ghostStyle = opts.ghostBall ? (opts.ghostBallStyle ?? 'ring') : 'off';
    if (ghostStyle !== 'off' && prediction.ghostBallCenter) {
      const gx = prediction.ghostBallCenter.x;
      const gz = prediction.ghostBallCenter.z;

      // Always ground with a crisp cloth contact ring + pinpoint center dot
      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(this.currentRadius * 0.87, this.currentRadius * 1.01, 40),
        new THREE.MeshBasicMaterial({
          color: pal.ghost,
          transparent: true,
          opacity: Math.min(0.95, opacity * 0.95),
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.set(gx, guideY + 0.0003, gz);
      this.guideGroup.add(ringMesh);

      const centerDot = new THREE.Mesh(
        new THREE.CircleGeometry(0.0038, 16),
        new THREE.MeshBasicMaterial({
          color: pal.obj,
          transparent: true,
          opacity: Math.min(1, opacity * 1.05),
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      centerDot.rotation.x = -Math.PI / 2;
      centerDot.position.set(gx, guideY + 0.0005, gz);
      this.guideGroup.add(centerDot);

      if (ghostStyle === 'crystal') {
        const crystalSphere = new THREE.Mesh(
          new THREE.SphereGeometry(this.currentRadius * 0.99, 28, 20),
          new THREE.MeshPhysicalMaterial({
            color: pal.ghost,
            roughness: 0.08,
            clearcoat: 1.0,
            transparent: true,
            opacity: Math.min(0.42, opacity * 0.36),
            depthWrite: false,
          })
        );
        crystalSphere.position.set(gx, prediction.ghostBallCenter.y, gz);
        this.guideGroup.add(crystalSphere);
      }
    }

    const clipBoundX = table ? table.playLength * 0.5 + 0.04 : 2.0;
    const clipBoundZ = table ? table.playWidth * 0.5 + 0.04 : 1.1;

    const extractTrimmedPath = (
      samples: TrajectorySample[],
      maxMeters: number,
      startOffsetIdx = 0
    ): THREE.Vector3[] => {
      const out: THREE.Vector3[] = [];
      if (maxMeters <= 0.02 || samples.length <= startOffsetIdx) return out;
      let acc = 0;
      for (let i = startOffsetIdx; i < samples.length; i++) {
        const p = samples[i];
        if (
          p.phase === 'falling_pocket' ||
          p.phase === 'potted' ||
          Math.abs(p.x) > clipBoundX ||
          Math.abs(p.z) > clipBoundZ
        ) {
          break;
        }
        const v = new THREE.Vector3(p.x, guideY + 0.0004, p.z);
        if (out.length > 0) {
          const prev = out[out.length - 1];
          const segD = prev.distanceTo(v);
          if (segD < 0.002) continue;
          if (acc + segD >= maxMeters) {
            const remain = maxMeters - acc;
            out.push(prev.clone().lerp(v, remain / segD));
            break;
          }
          acc += segD;
        }
        out.push(v);
      }
      return out;
    };

    // 3. Object Ball Post-Impact Throw Trajectory (`目标球进球辅助线`)
    if (
      opts.objectBallPath &&
      (opts.objectLineLengthM ?? 1.2) > 0.04 &&
      prediction.targetBallPath.length >= 2
    ) {
      const obPts = extractTrimmedPath(prediction.targetBallPath, opts.objectLineLengthM ?? 1.2);
      if (obPts.length >= 2) {
        this.addStyledPolylineMeshes(
          this.guideGroup,
          obPts,
          opts.aimLineStyle === 'dotted' ? 'dotted' : 'solid',
          pal.obj,
          baseHalfW * 1.08,
          Math.min(0.96, opacity * 1.05),
          this.currentRadius
        );
      }
    }

    // 4. Cue Ball Post-Impact Separation / Squirt-Swerve Path (`母球分离角与塞偏走位线`)
    if (
      opts.realDeflectedPath &&
      (opts.cuePathLengthM ?? 0.65) > 0.04 &&
      prediction.cueBallPath.length >= 2
    ) {
      // If hitting an object ball, start the cyan cue-ball tangent line AT the ghost-ball impact point
      // (unless side-spin squirt/swerve is active, in which case showing the curved pre-impact swerve is super informative!)
      let startIdx = 0;
      if (prediction.ghostBallCenter) {
        let bestD = Infinity;
        for (let i = 0; i < prediction.cueBallPath.length; i++) {
          const s = prediction.cueBallPath[i];
          const d = Math.hypot(
            s.x - prediction.ghostBallCenter.x,
            s.z - prediction.ghostBallCenter.z
          );
          if (d < bestD) {
            bestD = d;
            startIdx = i;
          }
        }
      }
      const cbPts = extractTrimmedPath(
        prediction.cueBallPath,
        opts.cuePathLengthM ?? 0.65,
        startIdx
      );
      if (cbPts.length >= 2) {
        this.addStyledPolylineMeshes(
          this.guideGroup,
          cbPts,
          'dashed',
          pal.cue,
          baseHalfW * 0.95,
          opacity * 0.92,
          this.currentRadius
        );
      }
    }
  }

  private isNearPocketMouth(x: number, z: number, table: TableBlueprint): boolean {
    if (!table.hasPockets) return false;
    for (const p of table.pockets) {
      if (Math.hypot(x - p.mouthX, z - p.mouthZ) < p.mouthWidth * 0.62) {
        return true;
      }
    }
    return false;
  }

  private addStyledPolylineMeshes(
    targetGroup: THREE.Group,
    pts: THREE.Vector3[],
    style: TrainingAidsConfig['aimLineStyle'],
    colorHex: number,
    halfWidth: number,
    opacity: number,
    ballRadius: number
  ): void {
    const lineMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    if (style === 'corridor') {
      // Dual Ball-Width Corridor Rails (±ballRadius) + Translucent Corridor Fill + Center Hairline!
      const corridorFillMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: opacity * 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      targetGroup.add(this.buildFlatRibbonMesh(pts, ballRadius, 0, corridorFillMat));
      targetGroup.add(this.buildFlatRibbonMesh(pts, halfWidth * 0.85, -ballRadius, lineMat));
      targetGroup.add(this.buildFlatRibbonMesh(pts, halfWidth * 0.85, ballRadius, lineMat));
      targetGroup.add(this.buildFlatRibbonMesh(pts, halfWidth * 0.55, 0, lineMat));
      return;
    }

    if (style === 'solid') {
      targetGroup.add(this.buildFlatRibbonMesh(pts, halfWidth, 0, lineMat));
      return;
    }

    // Resample polyline by arc length for crisp 3D dashes or dots!
    const dashLen = style === 'dashed' ? 0.042 : 0.008;
    const period = style === 'dashed' ? 0.068 : 0.032;

    if (style === 'dotted') {
      const positions: number[] = [];
      const indices: number[] = [];
      const dotR = halfWidth * 1.9;
      const segs = 10;
      let distCarry = 0;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segLen = a.distanceTo(b);
        if (segLen < 1e-5) continue;
        let t = distCarry;
        while (t <= segLen) {
          const p = a.clone().lerp(b, t / segLen);
          const baseIdx = positions.length / 3;
          positions.push(p.x, p.y, p.z);
          for (let s = 0; s <= segs; s++) {
            const ang = (s / segs) * Math.PI * 2;
            positions.push(p.x + Math.cos(ang) * dotR, p.y, p.z + Math.sin(ang) * dotR);
          }
          for (let s = 0; s < segs; s++) {
            indices.push(baseIdx, baseIdx + 1 + s, baseIdx + 2 + s);
          }
          t += period;
        }
        distCarry = t - segLen;
      }
      if (positions.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        g.setIndex(indices);
        targetGroup.add(new THREE.Mesh(g, lineMat));
      }
      return;
    }

    // 'dashed': build single merged BufferGeometry of crisp 3D dash quads
    const positions: number[] = [];
    const indices: number[] = [];
    let sGlobal = 0;

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-5) continue;
      const nx = (-dz / segLen) * halfWidth;
      const nz = (dx / segLen) * halfWidth;

      let cursor = 0;
      while (cursor < segLen) {
        const phase = (sGlobal + cursor) % period;
        if (phase < dashLen) {
          const d0 = cursor;
          const d1 = Math.min(segLen, cursor + (dashLen - phase));
          const p0x = a.x + (dx * d0) / segLen;
          const p0z = a.z + (dz * d0) / segLen;
          const p1x = a.x + (dx * d1) / segLen;
          const p1z = a.z + (dz * d1) / segLen;

          const base = positions.length / 3;
          positions.push(
            p0x - nx, a.y, p0z - nz,
            p0x + nx, a.y, p0z + nz,
            p1x + nx, b.y, p1z + nz,
            p1x - nx, b.y, p1z - nz
          );
          indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
          cursor = d1 + (period - dashLen);
        } else {
          cursor += period - phase;
        }
      }
      sGlobal += segLen;
    }

    if (positions.length > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setIndex(indices);
      targetGroup.add(new THREE.Mesh(g, lineMat));
    }
  }

  private buildFlatRibbonMesh(
    pts: THREE.Vector3[],
    halfWidth: number,
    lateralOffset: number,
    mat: THREE.Material
  ): THREE.Mesh {
    const positions: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const nx = -tz;
      const nz = tx;

      const cx = pts[i].x + nx * lateralOffset;
      const cz = pts[i].z + nz * lateralOffset;
      positions.push(
        cx - nx * halfWidth, pts[i].y, cz - nz * halfWidth,
        cx + nx * halfWidth, pts[i].y, cz + nz * halfWidth
      );
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const b = i * 2;
      indices.push(b, b + 1, b + 3, b, b + 3, b + 2);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setIndex(indices);
    return new THREE.Mesh(geom, mat);
  }

  public getBallMeshesArray(): THREE.Mesh[] {
    return Array.from(this.ballMeshes.values());
  }

  private clearBalls(): void {
    for (const m of this.ballMeshes.values()) {
      this.group.remove(m);
      (m.material as THREE.Material).dispose();
    }
    for (const s of this.shadowMeshes.values()) {
      this.group.remove(s);
      (s.material as THREE.Material).dispose();
    }
    this.ballMeshes.clear();
    this.shadowMeshes.clear();
  }

  private disposeChildren(grp: THREE.Group): void {
    while (grp.children.length > 0) {
      const child = grp.children[0] as THREE.Mesh | THREE.Line;
      grp.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else if (child.material) {
        child.material.dispose();
      }
    }
  }
}
