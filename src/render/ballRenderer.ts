import * as THREE from 'three';
import {
  BallState,
  DisciplineId,
  ReplayFrameBall,
  TableBlueprint,
  TrajectorySample,
} from '../core/types';
import { isInsidePocketCutout } from '../physics/clothDynamics';
import { AimPredictionResult } from '../physics/engine';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * Renders high-gloss clearcoat phenolic billiard spheres, dynamic grounded contact-AO
 * shadow discs, post-shot 3D phase-colored trajectory ribbons (blue=sliding, green=rolling,
 * orange=airborne), and optional training-mode Ghost Ball / Deflected Trajectory guides.
 */
export class BallRenderer {
  public group = new THREE.Group();
  private ballMeshes = new Map<number, THREE.Mesh>();
  private shadowMeshes = new Map<number, THREE.Mesh>();

  private ribbonGroup = new THREE.Group();
  private guideGroup = new THREE.Group();
  private selectionRing: THREE.Mesh;

  private currentRadius = 0.028575;
  private sphereGeom: THREE.SphereGeometry;
  private shadowGeom: THREE.PlaneGeometry;

  constructor() {
    this.group.name = 'BallsAndTrajectoriesGroup';
    this.sphereGeom = new THREE.SphereGeometry(this.currentRadius, 42, 32);
    this.shadowGeom = new THREE.PlaneGeometry(1, 1);

    const ringGeom = new THREE.RingGeometry(0.033, 0.041, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    this.selectionRing = new THREE.Mesh(ringGeom, ringMat);
    this.selectionRing.rotation.x = -Math.PI / 2;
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
    this.sphereGeom = new THREE.SphereGeometry(this.currentRadius, 44, 32);

    const shadowTex = ProceduralTextureFactory.getBallContactShadowTexture();
    const microRoughTex = ProceduralTextureFactory.getBallMicroRoughnessTexture();

    for (const b of balls) {
      const tex = ProceduralTextureFactory.getBallTexture(b.spec, discipline);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughnessMap: microRoughTex,
        roughness: 0.11,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughnessMap: microRoughTex,
        clearcoatRoughness: 0.045,
        reflectivity: 0.94,
        ior: 1.58, // Authentic cast phenolic resin refractive index!
        envMapIntensity: 1.25,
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

      // Grounded Contact-AO shadow right on the cloth (y = 0.0006 m)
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
        this.selectionRing.position.set(b.pos.x, 0.0014, b.pos.z);
        const s = b.radius / 0.028575;
        this.selectionRing.scale.set(s, s, 1);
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

  /**
   * Renders the post-shot 3D Cue-Ball Motion Phase Ribbon:
   * - Cyan-Blue = Sliding / Swerve phase
   * - Emerald-Green = Pure Rolling phase
   * - Amber-Orange = Airborne Jump phase
   */
  public setPostShotRibbon(samples: TrajectorySample[], visible: boolean): void {
    this.disposeChildren(this.ribbonGroup);
    if (!visible || samples.length < 2) return;

    const positions: number[] = [];
    const colors: number[] = [];

    for (const s of samples) {
      positions.push(s.x, Math.max(0.002, s.y - this.currentRadius + 0.0025), s.z);
      if (s.phase === 'airborne') {
        colors.push(0.98, 0.57, 0.14); // Orange airborne jump
      } else if (s.phase === 'sliding') {
        colors.push(0.22, 0.74, 0.98); // Cyan sliding / draw / swerve
      } else {
        colors.push(0.2, 0.88, 0.52); // Emerald pure rolling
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
   * Renders toggleable Training Mode guides:
   * 1. Straight geometric cue centerline (dashed white, clipped at ghost ball or cushion nose)
   * 2. Real deflected + swerved cue ball physics path (cyan, clipped inside playable slate)
   * 3. Ghost ball wireframe sphere at exact contact point
   * 4. Object ball post-throw path (amber, clipped inside playable slate)
   */
  public updateTrainingGuides(
    cueBallPos: { x: number; y: number; z: number } | null,
    aimAzimuthRad: number,
    prediction: AimPredictionResult | null,
    opts: {
      geometricAimLine: boolean;
      realDeflectedPath: boolean;
      ghostBall: boolean;
      objectBallPath: boolean;
    },
    table?: TableBlueprint
  ): void {
    this.disposeChildren(this.guideGroup);
    if (!cueBallPos) return;

    const fx = Math.cos(aimAzimuthRad);
    const fz = Math.sin(aimAzimuthRad);
    const hx = table ? table.playLength * 0.5 - this.currentRadius : 1.8;
    const hz = table ? table.playWidth * 0.5 - this.currentRadius : 0.9;

    if (opts.geometricAimLine) {
      let maxRay = 4.0;
      if (Math.abs(fx) > 1e-5) {
        const tx = ((fx > 0 ? hx : -hx) - cueBallPos.x) / fx;
        if (tx > 0) maxRay = Math.min(maxRay, tx);
      }
      if (Math.abs(fz) > 1e-5) {
        const tz = ((fz > 0 ? hz : -hz) - cueBallPos.z) / fz;
        if (tz > 0) maxRay = Math.min(maxRay, tz);
      }
      if (prediction?.ghostBallCenter) {
        const dGhost = Math.hypot(
          prediction.ghostBallCenter.x - cueBallPos.x,
          prediction.ghostBallCenter.z - cueBallPos.z
        );
        maxRay = Math.min(maxRay, dGhost);
      }

      const pts = [
        new THREE.Vector3(cueBallPos.x, cueBallPos.y, cueBallPos.z),
        new THREE.Vector3(
          cueBallPos.x + fx * maxRay,
          cueBallPos.y,
          cueBallPos.z + fz * maxRay
        ),
      ];
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(
        geom,
        new THREE.LineDashedMaterial({
          color: 0xffffff,
          dashSize: 0.04,
          gapSize: 0.025,
          transparent: true,
          opacity: 0.45,
        })
      );
      line.computeLineDistances();
      this.guideGroup.add(line);
    }

    if (!prediction) return;

    const clipBoundX = table ? table.playLength * 0.5 + 0.04 : 2.0;
    const clipBoundZ = table ? table.playWidth * 0.5 + 0.04 : 1.1;
    const filterInTable = (samples: TrajectorySample[]) => {
      const out: THREE.Vector3[] = [];
      for (const p of samples) {
        if (
          p.phase === 'falling_pocket' ||
          p.phase === 'potted' ||
          Math.abs(p.x) > clipBoundX ||
          Math.abs(p.z) > clipBoundZ
        ) {
          break;
        }
        out.push(new THREE.Vector3(p.x, Math.max(this.currentRadius, p.y), p.z));
      }
      return out;
    };

    if (opts.realDeflectedPath && prediction.cueBallPath.length >= 2) {
      const pts = filterInTable(prediction.cueBallPath);
      if (pts.length >= 2) {
        const geom = new THREE.BufferGeometry().setFromPoints(pts);
        this.guideGroup.add(
          new THREE.Line(
            geom,
            new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88 })
          )
        );
      }
    }

    if (opts.ghostBall && prediction.ghostBallCenter) {
      const g = new THREE.Mesh(
        new THREE.SphereGeometry(this.currentRadius, 20, 16),
        new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          wireframe: true,
          transparent: true,
          opacity: 0.44,
        })
      );
      g.position.set(
        prediction.ghostBallCenter.x,
        prediction.ghostBallCenter.y,
        prediction.ghostBallCenter.z
      );
      this.guideGroup.add(g);
    }

    if (opts.objectBallPath && prediction.targetBallPath.length >= 2) {
      const pts = filterInTable(prediction.targetBallPath);
      if (pts.length >= 2) {
        const geom = new THREE.BufferGeometry().setFromPoints(pts);
        this.guideGroup.add(
          new THREE.Line(
            geom,
            new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 })
          )
        );
      }
    }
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
