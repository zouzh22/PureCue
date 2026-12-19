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
  private designationGroup = new THREE.Group();
  private ballMarkerGroup = new THREE.Group();
  private pocketMarkerGroup = new THREE.Group();
  private foulMarkerGroup = new THREE.Group();
  private foulRingMat!: THREE.MeshBasicMaterial;
  private foulArrowMat!: THREE.MeshBasicMaterial;
  private hoverMarkerMesh!: THREE.Mesh;
  private designationMaterials: Array<{ mat: THREE.MeshBasicMaterial; baseWeight: number }> = [];
  private selectionRing: THREE.Group;

  private currentRadius = 0.028575;
  private sphereGeom: THREE.SphereGeometry;
  private shadowGeom: THREE.PlaneGeometry;

  // Pooled Ghost-Ball geometries & ShaderMaterials (zero per-frame WebGL shader recompilation!)
  private pooledRadius = -1;
  private pooledHaloRingGeom: THREE.RingGeometry | null = null;
  private pooledClassicRingGeom: THREE.RingGeometry | null = null;
  private pooledFresnelSphereGeom: THREE.SphereGeometry | null = null;
  private pooledCrystalSphereGeom: THREE.SphereGeometry | null = null;
  private readonly pooledContactPinGeom = new THREE.SphereGeometry(0.0026, 16, 12);
  private readonly pooledCenterDotGeom = new THREE.CircleGeometry(0.0034, 16);
  private readonly pooledFresnelMat: THREE.ShaderMaterial;
  private readonly pooledOpticalMats: THREE.ShaderMaterial[];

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
        depthWrite: false,
      })
    );
    ringOuter.rotation.x = -Math.PI / 2;
    ringOuter.renderOrder = 5;
    this.selectionRing.add(ringOuter);

    // 4 directional cardinal chevrons indicating 360° planar ball placement
    const arrowGeom = new THREE.CircleGeometry(0.0055, 3);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const arr = new THREE.Mesh(arrowGeom, arrowMat);
      arr.rotation.x = -Math.PI / 2;
      arr.rotation.z = -a;
      arr.position.set(Math.cos(a) * 0.048, 0.0002, Math.sin(a) * 0.048);
      arr.renderOrder = 5;
      this.selectionRing.add(arr);
    }
    this.selectionRing.visible = false;

    this.pooledFresnelMat = this.createFresnelGhostMaterial(0xe2f2ff, 0.86);
    this.pooledOpticalMats = [
      this.createOpticalLineMaterial(0xf1f5f9, 0.86, false),
      this.createOpticalLineMaterial(0x34d399, 0.86, true),
      this.createOpticalLineMaterial(0x38bdf8, 0.86, true),
      this.createOpticalLineMaterial(0x38bdf8, 0.86, false),
    ];
    for (const m of [this.pooledFresnelMat, ...this.pooledOpticalMats]) {
      m.userData.pooledGuideAsset = true;
    }
    this.pooledContactPinGeom.userData.pooledGuideAsset = true;
    this.pooledCenterDotGeom.userData.pooledGuideAsset = true;

    this.group.add(this.selectionRing);
    this.group.add(this.ribbonGroup);
    this.group.add(this.guideGroup);
    this.initDesignationIndicators();
    this.group.add(this.designationGroup);
    this.initReplayFoulMarker();
    this.group.add(this.foulMarkerGroup);
  }

  private initReplayFoulMarker(): void {
    this.foulMarkerGroup.name = 'ReplayFoulMarker';
    this.foulRingMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.foulRingMat.userData.pooledGuideAsset = true;
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.038, 0.046, 48), this.foulRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.0022;
    outerRing.renderOrder = 14;
    outerRing.geometry.userData.pooledGuideAsset = true;
    this.foulMarkerGroup.add(outerRing);

    const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.018, 0.022, 36), this.foulRingMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.0024;
    innerRing.renderOrder = 14;
    innerRing.geometry.userData.pooledGuideAsset = true;
    this.foulMarkerGroup.add(innerRing);

    this.foulArrowMat = new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.foulArrowMat.userData.pooledGuideAsset = true;
    const arrowGeom = this.createArrowExtrudeGeometry(0.042, 0.015, 0.011, 0.0038, 0.0025);
    arrowGeom.userData.pooledGuideAsset = true;
    const a1 = new THREE.Mesh(arrowGeom, this.foulArrowMat);
    a1.position.y = 0.072;
    a1.renderOrder = 15;
    const a2 = new THREE.Mesh(arrowGeom, this.foulArrowMat);
    a2.rotation.y = Math.PI / 2;
    a2.position.y = 0.072;
    a2.renderOrder = 15;
    this.foulMarkerGroup.add(a1, a2);
    this.foulMarkerGroup.visible = false;
  }

  public updateReplayFoulMarker(
    visible: boolean,
    pos: { x: number; y: number; z: number } | null,
    isNearFoulMoment: boolean,
    timeSec: number
  ): void {
    if (!visible || !pos) {
      this.foulMarkerGroup.visible = false;
      return;
    }
    this.foulMarkerGroup.visible = true;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * (isNearFoulMoment ? 9.5 : 4.2));
    this.foulMarkerGroup.position.set(pos.x, Math.max(0, pos.y - this.currentRadius), pos.z);
    this.foulMarkerGroup.rotation.y = timeSec * 1.1;
    const scale = isNearFoulMoment ? 1.0 + 0.14 * pulse : 0.94 + 0.05 * pulse;
    this.foulMarkerGroup.scale.set(scale, 1, scale);
    this.foulRingMat.opacity = isNearFoulMoment ? 0.55 + 0.4 * pulse : 0.28 + 0.18 * pulse;
    this.foulArrowMat.opacity = isNearFoulMoment ? 0.62 + 0.35 * pulse : 0.32 + 0.18 * pulse;
  }

  private createArrowExtrudeGeometry(
    totalLen: number,
    headLen: number,
    headHalfW: number,
    shaftHalfW: number,
    thickness: number
  ): THREE.ExtrudeGeometry {
    // Arrow lies in XY plane pointing toward (0, 0) tip from +Y shaft (`y in [0, totalLen]`)
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(headHalfW, headLen);
    s.lineTo(shaftHalfW, headLen);
    s.lineTo(shaftHalfW, totalLen);
    s.lineTo(-shaftHalfW, totalLen);
    s.lineTo(-shaftHalfW, headLen);
    s.lineTo(-headHalfW, headLen);
    s.closePath();
    const geom = new THREE.ExtrudeGeometry(s, {
      depth: thickness,
      bevelEnabled: false,
    });
    geom.translate(0, 0, -thickness * 0.5);
    return geom;
  }

  private initDesignationIndicators(): void {
    this.designationGroup.name = 'TacticalDesignationIndicators';
    this.designationMaterials = [];

    const regMat = (color: number, baseWeight: number): THREE.MeshBasicMaterial => {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.7 * baseWeight,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.designationMaterials.push({ mat, baseWeight });
      return mat;
    };

    // 1. Designated Target Ball Marker (Tiny, whisper-translucent 3D micro-arrow + 2D selection arrow)
    const ballRingMat = regMat(0xe0f2fe, 0.45);
    const ballRing = new THREE.Mesh(new THREE.RingGeometry(0.030, 0.033, 44), ballRingMat);
    ballRing.rotation.x = -Math.PI / 2;
    ballRing.position.y = 0.002;
    ballRing.name = 'ballHalo';
    this.ballMarkerGroup.add(ballRing);

    // Tiny delicate 23mm × 10mm micro-arrow above the ball (subtle & unobtrusive in 3D aiming!)
    const ballArrow3DGeom = this.createArrowExtrudeGeometry(0.023, 0.010, 0.0052, 0.0018, 0.0016);
    const ballArrow3DMat = regMat(0xe0f2fe, 1.0);
    const ballArrow3DA = new THREE.Mesh(ballArrow3DGeom, ballArrow3DMat);
    ballArrow3DA.position.y = 0.062;
    ballArrow3DA.name = 'ballArrow3DA';
    const ballArrow3DB = new THREE.Mesh(ballArrow3DGeom, ballArrow3DMat);
    ballArrow3DB.rotation.y = Math.PI * 0.5;
    ballArrow3DB.position.y = 0.062;
    ballArrow3DB.name = 'ballArrow3DB';
    this.ballMarkerGroup.add(ballArrow3DA, ballArrow3DB);

    // Planar horizontal floating arrow (shown ONLY in locked 2D top-down `F` view!)
    const ballPlanarGeom = this.createArrowExtrudeGeometry(0.072, 0.028, 0.016, 0.0055, 0.003);
    const ballPlanarArrow = new THREE.Mesh(ballPlanarGeom, regMat(0x7dd3fc, 0.95));
    ballPlanarArrow.rotation.x = -Math.PI / 2;
    ballPlanarArrow.position.set(0, 0.045, 0.035);
    ballPlanarArrow.name = 'ballPlanarArrow';
    this.ballMarkerGroup.add(ballPlanarArrow);
    this.ballMarkerGroup.visible = false;

    // 2. Designated Pocket Marker (Subtle rim ring + delicate micro-arrow in 3D, clean arrow in 2D)
    const pktRingMat = regMat(0xfde047, 0.55);
    const pktRing = new THREE.Mesh(new THREE.RingGeometry(0.041, 0.046, 48), pktRingMat);
    pktRing.rotation.x = -Math.PI / 2;
    pktRing.position.y = 0.0038;
    pktRing.name = 'pktHalo';
    this.pocketMarkerGroup.add(pktRing);

    const pktPlanarGeom = this.createArrowExtrudeGeometry(0.088, 0.034, 0.020, 0.007, 0.003);
    const pktPlanarMat = regMat(0xfde047, 0.95);
    const pktPlanarArrow = new THREE.Mesh(pktPlanarGeom, pktPlanarMat);
    pktPlanarArrow.rotation.x = -Math.PI / 2;
    pktPlanarArrow.position.set(0, 0.042, 0.03);
    pktPlanarArrow.name = 'pktPlanarArrow';
    this.pocketMarkerGroup.add(pktPlanarArrow);

    const pktVertGeom = this.createArrowExtrudeGeometry(0.032, 0.014, 0.0072, 0.0024, 0.002);
    const pktVertMat = regMat(0xfef08a, 1.0);
    const pktVertA = new THREE.Mesh(pktVertGeom, pktVertMat);
    pktVertA.position.y = 0.038;
    pktVertA.name = 'pktVertA';
    const pktVertB = new THREE.Mesh(pktVertGeom, pktVertMat);
    pktVertB.rotation.y = Math.PI * 0.5;
    pktVertB.position.y = 0.038;
    pktVertB.name = 'pktVertB';
    this.pocketMarkerGroup.add(pktVertA, pktVertB);
    this.pocketMarkerGroup.visible = false;

    // 3. 2D Overhead Cursor Hover Ring
    this.hoverMarkerMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.036, 0.043, 44),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.hoverMarkerMesh.rotation.x = -Math.PI / 2;
    this.hoverMarkerMesh.position.y = 0.0035;
    this.hoverMarkerMesh.visible = false;

    this.designationGroup.add(this.ballMarkerGroup, this.pocketMarkerGroup, this.hoverMarkerMesh);
    this.designationGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.renderOrder = 6;
    });
  }

  /**
   * Updates 2D Overhead (`F`) and 3D First-Person Tactical Designation Floating Arrows:
   * - In 2D `overhead_2d` view: clean translucent indicator (`opacity ~ 0.52`) + cursor hover halo.
   * - In 3D aiming view: ultra-light, whisper-faint breathing micro-arrow (`opacity 0.008 .. 0.21`)!
   */
  public updateDesignationIndicators(params: {
    timeSec: number;
    isOverhead2D: boolean;
    visible: boolean;
    designatedBall: { x: number; y: number; z: number; radius: number; colorHex?: string } | null;
    cueBallPos: { x: number; z: number } | null;
    designatedPocket: { x: number; z: number; radius: number } | null;
    hoverTarget: { x: number; z: number; radius: number; isPocket: boolean } | null;
  }): void {
    if (!params.visible) {
      this.designationGroup.visible = false;
      return;
    }
    this.designationGroup.visible = true;

    // Ultra-subtle faint breathing in 3D view (`0.008 .. 0.21`); readable translucent glow in 2D `F` view!
    const wave = 0.5 + 0.5 * Math.sin(params.timeSec * 2.7);
    const breathAlpha = params.isOverhead2D
      ? 0.48 + 0.10 * wave
      : 0.008 + 0.205 * Math.pow(wave, 1.45);
    const bobOffset = (params.isOverhead2D ? 0.003 : 0.0028) * Math.sin(params.timeSec * 2.7);

    for (const entry of this.designationMaterials) {
      entry.mat.opacity = Math.min(0.72, breathAlpha * entry.baseWeight);
    }

    // 1. Target Ball Floating Micro-Arrow
    if (params.designatedBall) {
      const b = params.designatedBall;
      this.ballMarkerGroup.visible = true;
      this.ballMarkerGroup.position.set(b.x, 0, b.z);
      const scaleR = b.radius / 0.028575;

      const halo = this.ballMarkerGroup.getObjectByName('ballHalo') as THREE.Mesh;
      if (halo) {
        halo.visible = params.isOverhead2D;
        halo.scale.set(scaleR, scaleR, 1);
      }

      const a3dA = this.ballMarkerGroup.getObjectByName('ballArrow3DA') as THREE.Mesh;
      const a3dB = this.ballMarkerGroup.getObjectByName('ballArrow3DB') as THREE.Mesh;
      const planar = this.ballMarkerGroup.getObjectByName('ballPlanarArrow') as THREE.Mesh;
      if (a3dA && a3dB) {
        a3dA.visible = !params.isOverhead2D;
        a3dB.visible = !params.isOverhead2D;
        const hoverY = b.radius * 2.0 + 0.013 + bobOffset;
        a3dA.position.y = hoverY;
        a3dB.position.y = hoverY;
        a3dA.rotation.y = params.timeSec * 0.6;
        a3dB.rotation.y = params.timeSec * 0.6 + Math.PI * 0.5;
      }
      if (planar) {
        planar.visible = params.isOverhead2D;
        let fromX = params.cueBallPos ? params.cueBallPos.x : 0;
        let fromZ = params.cueBallPos ? params.cueBallPos.z : 0;
        let vx = fromX - b.x;
        let vz = fromZ - b.z;
        const vLen = Math.hypot(vx, vz);
        if (vLen < 1e-4) {
          vx = -1;
          vz = 0;
        } else {
          vx /= vLen;
          vz /= vLen;
        }
        const yaw = Math.atan2(-vx, -vz);
        const gap = b.radius * 1.32 + 0.005 + bobOffset * 0.8;
        planar.rotation.set(-Math.PI / 2, 0, yaw);
        planar.position.set(vx * gap, 0.048, vz * gap);
      }
    } else {
      this.ballMarkerGroup.visible = false;
    }

    // 2. Pocket Floating Micro-Arrow
    if (params.designatedPocket) {
      const p = params.designatedPocket;
      this.pocketMarkerGroup.visible = true;
      this.pocketMarkerGroup.position.set(p.x, 0, p.z);
      const pScale = Math.max(0.75, p.radius / 0.055);
      const halo = this.pocketMarkerGroup.getObjectByName('pktHalo') as THREE.Mesh;
      if (halo) halo.scale.set(pScale, pScale, 1);

      let inX = -p.x * 0.45;
      let inZ = -p.z;
      const inLen = Math.hypot(inX, inZ) || 1;
      inX /= inLen;
      inZ /= inLen;
      const pktPlanar = this.pocketMarkerGroup.getObjectByName('pktPlanarArrow') as THREE.Mesh;
      if (pktPlanar) {
        pktPlanar.visible = params.isOverhead2D;
        const yaw = Math.atan2(-inX, -inZ);
        const standOff = p.radius * 0.62 + 0.006 + bobOffset;
        pktPlanar.rotation.set(-Math.PI / 2, 0, yaw);
        pktPlanar.position.set(inX * standOff, 0.045, inZ * standOff);
      }
      const vA = this.pocketMarkerGroup.getObjectByName('pktVertA') as THREE.Mesh;
      const vB = this.pocketMarkerGroup.getObjectByName('pktVertB') as THREE.Mesh;
      if (vA && vB) {
        vA.visible = !params.isOverhead2D;
        vB.visible = !params.isOverhead2D;
        const vy = 0.036 + bobOffset;
        vA.position.y = vy;
        vB.position.y = vy;
        vA.rotation.y = params.timeSec * 0.6;
        vB.rotation.y = params.timeSec * 0.6 + Math.PI * 0.5;
      }
    } else {
      this.pocketMarkerGroup.visible = false;
    }

    // 3. 2D Cursor Hover Halo
    if (params.isOverhead2D && params.hoverTarget) {
      this.hoverMarkerMesh.visible = true;
      this.hoverMarkerMesh.position.set(params.hoverTarget.x, 0.004, params.hoverTarget.z);
      const hs = params.hoverTarget.radius / 0.042;
      this.hoverMarkerMesh.scale.set(hs, hs, 1);
      (this.hoverMarkerMesh.material as THREE.MeshBasicMaterial).color.setHex(
        params.hoverTarget.isPocket ? 0xfde047 : 0x38bdf8
      );
    } else {
      this.hoverMarkerMesh.visible = false;
    }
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
      sMesh.renderOrder = 2;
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
    this.foulMarkerGroup.visible = false;
    for (const b of balls) {
      const mesh = this.ballMeshes.get(b.id);
      const shadow = this.shadowMeshes.get(b.id);
      if (!mesh || !shadow) continue;

      if (b.phase === 'potted' || b.phase === 'off_table') {
        mesh.visible = false;
        shadow.visible = false;
        continue;
      }

      mesh.visible = true;
      mesh.position.set(b.pos.x, b.pos.y, b.pos.z);
      mesh.quaternion.set(b.orientation.x, b.orientation.y, b.orientation.z, b.orientation.w);

      // Deep-pocket well ambient occlusion shading: as a potted ball drops visibly below the slate rim
      // (`y: +0.35*R -> -5.2*R`) into the shadowed leather pocket bag, smoothly darken albedo & IBL reflections
      // so it never pops out of existence near the lip and never glows underground!
      const bMat = mesh.material as THREE.MeshPhysicalMaterial;
      if (b.offTableSince === undefined && b.pos.y < -b.radius * 0.65) {
        // Keep ball 100% full brightness while flying across the pocket mouth & hitting the leather back-hood ("空心入袋响袋"),
        // then shade gently down to 50% (never pitch-black!) inside the visible woven cotton net basket!
        const wellDepthT = Math.max(
          0,
          Math.min(1, (-b.radius * 0.65 - b.pos.y) / (b.radius * 4.6))
        );
        const shade = Math.max(0.5, 1 - wellDepthT * 0.5);
        bMat.color.setRGB(shade, shade, shade);
        bMat.envMapIntensity = 3.4 * Math.max(0.38, 1 - wellDepthT * 0.62);
      } else {
        bMat.color.setRGB(1, 1, 1);
        bMat.envMapIntensity = 3.4;
      }

      const overHole = table ? isInsidePocketCutout(b.pos.x, b.pos.z, table) : false;
      if (b.offTableSince !== undefined && table) {
        // Off-table ball falling/bouncing on the room's parquet wood floor!
        const floorY = -table.slateHeight;
        const heightAboveFloor = Math.max(0, b.pos.y - (floorY + b.radius));
        shadow.visible = heightAboveFloor < 0.75;
        const spread = 1 + heightAboveFloor * 8;
        const diam = b.radius * 2.15 * spread;
        shadow.scale.set(diam, diam, 1);
        shadow.position.set(b.pos.x, floorY + 0.0012, b.pos.z);
        const mat = shadow.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0.06, 0.68 / (1 + heightAboveFloor * 14));
      } else if (overHole || b.pos.y < b.radius * 0.85) {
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

      if (fb.phase === 'potted' || fb.phase === 'off_table') {
        mesh.visible = false;
        shadow.visible = false;
        continue;
      }

      mesh.visible = true;
      mesh.position.set(fb.x, fb.y, fb.z);
      mesh.quaternion.set(fb.qx, fb.qy, fb.qz, fb.qw);

      const overHole = isInsidePocketCutout(fb.x, fb.z, table);
      const fbMat = mesh.material as THREE.MeshPhysicalMaterial;
      if (overHole && fb.y < -this.currentRadius * 0.65) {
        const wellDepthT = Math.max(
          0,
          Math.min(1, (-this.currentRadius * 0.65 - fb.y) / (this.currentRadius * 4.6))
        );
        const shade = Math.max(0.5, 1 - wellDepthT * 0.5);
        fbMat.color.setRGB(shade, shade, shade);
        fbMat.envMapIntensity = 3.4 * Math.max(0.38, 1 - wellDepthT * 0.62);
      } else {
        fbMat.color.setRGB(1, 1, 1);
        fbMat.envMapIntensity = 3.4;
      }
      const outsideSlate =
        Math.abs(fb.x) > table.playLength * 0.5 + 0.05 ||
        Math.abs(fb.z) > table.playWidth * 0.5 + 0.05 ||
        (!overHole && fb.y < -0.005);
      if (outsideSlate) {
        const floorY = -table.slateHeight;
        const hFloor = Math.max(0, fb.y - (floorY + this.currentRadius));
        shadow.visible = hFloor < 0.75;
        const diam = this.currentRadius * 2.15 * (1 + hFloor * 8);
        shadow.scale.set(diam, diam, 1);
        shadow.position.set(fb.x, floorY + 0.0012, fb.z);
        (shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
          0.06,
          0.68 / (1 + hFloor * 14)
        );
      } else if (overHole || fb.y < this.currentRadius * 0.85) {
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
      depthWrite: false,
    });
    const line = new THREE.Line(geom, mat);
    line.renderOrder = 4;
    this.ribbonGroup.add(line);
  }

  public setGuidesVisible(visible: boolean): void {
    this.guideGroup.visible = visible;
  }

  private ensurePooledGhostGeometries(): void {
    if (Math.abs(this.pooledRadius - this.currentRadius) < 1e-6 && this.pooledHaloRingGeom) {
      return;
    }
    this.pooledHaloRingGeom?.dispose();
    this.pooledClassicRingGeom?.dispose();
    this.pooledFresnelSphereGeom?.dispose();
    this.pooledCrystalSphereGeom?.dispose();

    this.pooledRadius = this.currentRadius;
    this.pooledHaloRingGeom = new THREE.RingGeometry(
      this.currentRadius * 0.88,
      this.currentRadius * 1.02,
      48
    );
    this.pooledClassicRingGeom = new THREE.RingGeometry(
      this.currentRadius * 0.87,
      this.currentRadius * 1.01,
      40
    );
    this.pooledFresnelSphereGeom = new THREE.SphereGeometry(this.currentRadius * 0.996, 44, 30);
    this.pooledCrystalSphereGeom = new THREE.SphereGeometry(this.currentRadius * 0.99, 28, 20);

    for (const g of [
      this.pooledHaloRingGeom,
      this.pooledClassicRingGeom,
      this.pooledFresnelSphereGeom,
      this.pooledCrystalSphereGeom,
    ]) {
      g.userData.pooledGuideAsset = true;
    }
  }

  private raycastCushionSegments(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    table: TableBlueprint | undefined,
    hx: number,
    hz: number
  ): { t: number; nx: number; nz: number } | null {
    if (table && table.segments.length > 0) {
      let bestT = Infinity;
      let bestNx = 0;
      let bestNz = 0;
      for (const s of table.segments) {
        if (s.isJawFacing) continue;
        // Shift segment inward by ball radius along inward normal `(s.nx, s.nz)`
        const ax = s.ax + s.nx * this.currentRadius;
        const az = s.az + s.nz * this.currentRadius;
        const bx = s.bx + s.nx * this.currentRadius;
        const bz = s.bz + s.nz * this.currentRadius;
        const sx = bx - ax;
        const sz = bz - az;
        const denom = dx * sz - dz * sx;
        if (Math.abs(denom) < 1e-7) continue;
        // Only collide when moving into the cushion (`dot(d, n) < 0`)
        if (dx * s.nx + dz * s.nz >= -1e-5) continue;
        const qx = ax - ox;
        const qz = az - oz;
        const t = (qx * sz - qz * sx) / denom;
        const u = (qx * dz - qz * dx) / denom;
        if (t > 1e-4 && u >= -0.015 && u <= 1.015 && t < bestT) {
          bestT = t;
          bestNx = s.nx;
          bestNz = s.nz;
        }
      }
      if (Number.isFinite(bestT)) {
        return { t: bestT, nx: bestNx, nz: bestNz };
      }
    }

    let tx = Infinity;
    let tz = Infinity;
    if (Math.abs(dx) > 1e-5) {
      const cand = ((dx > 0 ? hx : -hx) - ox) / dx;
      if (cand > 1e-4) tx = cand;
    }
    if (Math.abs(dz) > 1e-5) {
      const cand = ((dz > 0 ? hz : -hz) - oz) / dz;
      if (cand > 1e-4) tz = cand;
    }
    const tHit = Math.min(tx, tz);
    if (!Number.isFinite(tHit) || tHit <= 0) return null;
    return tx < tz
      ? { t: tHit, nx: dx > 0 ? -1 : 1, nz: 0 }
      : { t: tHit, nx: 0, nz: dz > 0 ? -1 : 1 };
  }

  /**
   * Renders full player-customizable V3 Aiming Lines & Ghost Ball (Zero per-frame shader recompilation):
   * - Styles: `'optical'` | `'solid'` | `'dashed'` | `'dotted'` | `'corridor'` (full ball-width corridor!)
   * - Lengths: independent metric cutoffs for primary aim line, object-ball line, and cue-ball deflection path
   * - Cushion Bounces: `0`, `1`, or `2` rail reflections against exact `table.segments`
   * - Ghost Ball: `'fresnel'` | `'ring'` | `'crystal'` | `'off'`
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
    this.ensurePooledGhostGeometries();

    const palettes: Record<
      TrainingAidsConfig['lineColorPreset'],
      { main: number; cue: number; obj: number; ghost: number }
    > = {
      classic_white: { main: 0xf1f5f9, cue: 0x38bdf8, obj: 0x34d399, ghost: 0xe2f2ff },
      cyan_ice: { main: 0x38bdf8, cue: 0xc084fc, obj: 0x34d399, ghost: 0x7dd3fc },
      emerald_neon: { main: 0x34d399, cue: 0x38bdf8, obj: 0xfde047, ghost: 0x6ee7b7 },
      amber_gold: { main: 0xfde047, cue: 0x38bdf8, obj: 0xfb7185, ghost: 0xfef08a },
    };
    const pal = palettes[opts.lineColorPreset ?? 'classic_white'] ?? palettes.classic_white;
    const baseHalfW = 0.00175 * (opts.lineThicknessScale ?? 1.0);
    const opacity = opts.lineOpacity ?? 0.86;
    const guideY = 0.002;
    const isOptical = (opts.aimLineStyle ?? 'optical') === 'optical';

    const hx = table ? table.playLength * 0.5 - this.currentRadius : 1.8;
    const hz = table ? table.playWidth * 0.5 - this.currentRadius : 0.9;
    let opticalPoolSlot = 0;

    // 1. Primary Geometric Aiming Line (with exact `table.segments` Multi-Cushion Bank Reflections!)
    if (opts.geometricAimLine && opts.aimLineLengthM > 0.05) {
      let remLen = opts.aimLineLengthM;
      let curX = cueBallPos.x;
      let curZ = cueBallPos.z;
      let dirX = Math.cos(aimAzimuthRad);
      let dirZ = Math.sin(aimAzimuthRad);

      const startInset = isOptical ? this.currentRadius * 0.98 : 0;
      const aimPoly: THREE.Vector3[] = [
        new THREE.Vector3(curX + dirX * startInset, guideY, curZ + dirZ * startInset),
      ];
      const maxSegments = 1 + (opts.cushionBounces ?? 0);
      let terminatedAtGhost = false;

      for (let seg = 0; seg < maxSegments && remLen > 0.01; seg++) {
        const hit = this.raycastCushionSegments(curX, curZ, dirX, dirZ, table, hx, hz);
        const tHit = hit ? hit.t : remLen + 1;

        // Only terminate straight geometric line at Ghost Ball if Ghost Ball truly lies ON this ray (`perp < 0.18*R`),
        // so English squirt / swerve never falsely truncates the pure cue-axis reference line!
        if (prediction?.ghostBallCenter) {
          const dxG = prediction.ghostBallCenter.x - curX;
          const dzG = prediction.ghostBallCenter.z - curZ;
          const alongG = dxG * dirX + dzG * dirZ;
          const perpG = Math.abs(dxG * dirZ - dzG * dirX);
          if (alongG > 1e-4 && perpG <= this.currentRadius * 0.18 && alongG <= tHit + 0.005) {
            const ghostShellOffset =
              opts.ghostBall && opts.ghostBallStyle !== 'off' ? this.currentRadius * 0.96 : 0;
            const targetDist = Math.max(startInset + 0.004, alongG - ghostShellOffset);
            const step = Math.min(remLen, targetDist);
            terminatedAtGhost = step >= targetDist - 1e-4;
            aimPoly.push(new THREE.Vector3(curX + dirX * step, guideY, curZ + dirZ * step));
            break;
          }
        }

        if (!hit || remLen <= tHit) {
          aimPoly.push(new THREE.Vector3(curX + dirX * remLen, guideY, curZ + dirZ * remLen));
          break;
        }

        curX += dirX * tHit;
        curZ += dirZ * tHit;
        remLen -= tHit;
        aimPoly.push(new THREE.Vector3(curX, guideY, curZ));

        if (table && this.isNearPocketMouth(curX, curZ, table)) {
          break;
        }

        const dotN = dirX * hit.nx + dirZ * hit.nz;
        dirX -= 2 * dotN * hit.nx;
        dirZ -= 2 * dotN * hit.nz;
      }

      if (aimPoly.length >= 2) {
        this.addStyledPolylineMeshes(
          this.guideGroup,
          aimPoly,
          opts.aimLineStyle ?? 'optical',
          pal.main,
          isOptical ? baseHalfW * 1.45 : baseHalfW,
          opacity,
          this.currentRadius,
          !terminatedAtGhost,
          opticalPoolSlot++
        );
      }
    }

    if (!prediction) return;

    // 2. ShootersPool-Class Ghost Ball Contact Indicator ('fresnel' | 'ring' | 'crystal') using Pooled Geometries!
    const ghostStyle = opts.ghostBall ? (opts.ghostBallStyle ?? 'fresnel') : 'off';
    if (ghostStyle !== 'off' && prediction.ghostBallCenter) {
      const gx = prediction.ghostBallCenter.x;
      const gz = prediction.ghostBallCenter.z;

      if (ghostStyle === 'fresnel') {
        const haloRing = new THREE.Mesh(
          this.pooledHaloRingGeom!,
          new THREE.MeshBasicMaterial({
            color: pal.ghost,
            transparent: true,
            opacity: Math.min(0.68, opacity * 0.62),
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        haloRing.rotation.x = -Math.PI / 2;
        haloRing.position.set(gx, guideY + 0.0002, gz);
        haloRing.renderOrder = 8;
        this.guideGroup.add(haloRing);

        this.pooledFresnelMat.uniforms.uColor.value.setHex(pal.ghost);
        this.pooledFresnelMat.uniforms.uOpacity.value = opacity;
        const fresnelSphere = new THREE.Mesh(this.pooledFresnelSphereGeom!, this.pooledFresnelMat);
        fresnelSphere.position.set(gx, prediction.ghostBallCenter.y, gz);
        fresnelSphere.renderOrder = 9;
        this.guideGroup.add(fresnelSphere);

        if (prediction.targetBallPath.length > 0) {
          const tb0 = prediction.targetBallPath[0];
          const nx = tb0.x - gx;
          const nz = tb0.z - gz;
          const nLen = Math.hypot(nx, nz);
          if (nLen > 1e-5) {
            const contactPin = new THREE.Mesh(
              this.pooledContactPinGeom,
              new THREE.MeshBasicMaterial({
                color: pal.obj,
                transparent: true,
                opacity: Math.min(1.0, opacity * 1.1),
                depthTest: false,
              })
            );
            contactPin.renderOrder = 12;
            contactPin.position.set(
              gx + (nx / nLen) * this.currentRadius,
              prediction.ghostBallCenter.y,
              gz + (nz / nLen) * this.currentRadius
            );
            this.guideGroup.add(contactPin);
          }
        }
      } else {
        const ringMesh = new THREE.Mesh(
          this.pooledClassicRingGeom!,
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
        ringMesh.renderOrder = 8;
        this.guideGroup.add(ringMesh);

        const centerDot = new THREE.Mesh(
          this.pooledCenterDotGeom,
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
        centerDot.renderOrder = 9;
        this.guideGroup.add(centerDot);

        if (ghostStyle === 'crystal') {
          const crystalSphere = new THREE.Mesh(
            this.pooledCrystalSphereGeom!,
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
          crystalSphere.renderOrder = 9;
          this.guideGroup.add(crystalSphere);
        }
      }
    }

    const clipBoundX = table ? table.playLength * 0.5 + 0.04 : 2.0;
    const clipBoundZ = table ? table.playWidth * 0.5 + 0.04 : 1.1;

    const extractTrimmedPath = (
      samples: TrajectorySample[],
      maxMeters: number,
      startOffsetIdx = 0,
      endLimitIdx = samples.length - 1
    ): THREE.Vector3[] => {
      const out: THREE.Vector3[] = [];
      if (maxMeters <= 0.02 || samples.length <= startOffsetIdx) return out;
      const lastIdx = Math.min(samples.length - 1, endLimitIdx);
      let acc = 0;
      for (let i = startOffsetIdx; i <= lastIdx; i++) {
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
          if (segD < 0.0015) continue;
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
          opts.aimLineStyle === 'dotted' ? 'dotted' : isOptical ? 'optical' : 'solid',
          pal.obj,
          isOptical ? baseHalfW * 2.35 : baseHalfW * 1.08,
          Math.min(0.98, opacity * 1.08),
          this.currentRadius,
          true,
          opticalPoolSlot++
        );
      }
    }

    // 4. Cue Ball Squirt/Swerve Approach + Post-Impact Separation Path (`母球分离角与塞偏走位线`)
    if (
      opts.realDeflectedPath &&
      (opts.cuePathLengthM ?? 0.65) > 0.04 &&
      prediction.cueBallPath.length >= 2
    ) {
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

        // If side-spin squirt or massé swerve bends the pre-impact approach away from the straight cue axis,
        // render the curved approach arc into the Ghost Ball as well!
        const dxG = prediction.ghostBallCenter.x - cueBallPos.x;
        const dzG = prediction.ghostBallCenter.z - cueBallPos.z;
        const perpSquirt = Math.abs(
          dxG * Math.sin(aimAzimuthRad) - dzG * Math.cos(aimAzimuthRad)
        );
        if (perpSquirt > this.currentRadius * 0.14 && startIdx >= 1) {
          const prePts = extractTrimmedPath(
            prediction.cueBallPath,
            opts.aimLineLengthM ?? 2.8,
            0,
            startIdx
          );
          if (prePts.length >= 2) {
            this.addStyledPolylineMeshes(
              this.guideGroup,
              prePts,
              isOptical ? 'optical' : 'dashed',
              pal.cue,
              isOptical ? baseHalfW * 1.65 : baseHalfW * 0.85,
              opacity * 0.85,
              this.currentRadius,
              false,
              opticalPoolSlot++
            );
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
          isOptical ? 'optical' : 'dashed',
          pal.cue,
          isOptical ? baseHalfW * 2.15 : baseHalfW * 0.95,
          opacity * 0.98,
          this.currentRadius,
          true,
          opticalPoolSlot++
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

  private createFresnelGhostMaterial(colorHex: number, opacity: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: opacity },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          float ndv = abs(dot(normalize(vWorldNormal), normalize(vViewDir)));
          float rim = pow(clamp(1.0 - ndv, 0.0, 1.0), 2.75);
          float crispEdge = smoothstep(0.32, 0.06, ndv) * 0.55;
          float alpha = clamp((0.045 + rim * 0.82 + crispEdge) * uOpacity, 0.0, 0.96);
          vec3 col = mix(uColor, vec3(1.0), clamp(rim * 0.65 + crispEdge * 0.5, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });
  }

  private createOpticalLineMaterial(
    colorHex: number,
    opacity: number,
    fadeTail: boolean
  ): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: opacity },
        uFadeTail: { value: fadeTail ? 1.0 : 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uFadeTail;
        varying vec2 vUv;
        void main() {
          float d = abs(vUv.y * 2.0 - 1.0);
          float fw = fwidth(d);
          float coreEdge = max(0.38, min(0.96, fw * 1.55));
          float core = 1.0 - smoothstep(0.0, coreEdge, d);
          float halo = exp(-d * d * 3.6) * (1.0 - smoothstep(0.7, 1.0, d)) * 0.56;
          float crossAlpha = clamp(core * 0.92 + halo, 0.0, 1.0);
          float headFade = smoothstep(0.0, 0.02, vUv.x);
          float tailFade = mix(1.0, smoothstep(1.0, 0.48, vUv.x), uFadeTail);
          float alpha = crossAlpha * headFade * tailFade * uOpacity;
          if (alpha < 0.004) discard;
          vec3 col = mix(uColor, vec3(1.0), core * 0.34);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  private addStyledPolylineMeshes(
    targetGroup: THREE.Group,
    pts: THREE.Vector3[],
    style: TrainingAidsConfig['aimLineStyle'],
    colorHex: number,
    halfWidth: number,
    opacity: number,
    ballRadius: number,
    fadeTail = false,
    opticalPoolSlot = 0
  ): void {
    const pushOrdered = (m: THREE.Mesh) => {
      m.renderOrder = 8;
      targetGroup.add(m);
    };

    if (style === 'optical') {
      const pooledMat = this.pooledOpticalMats[opticalPoolSlot];
      let optMat: THREE.ShaderMaterial;
      if (pooledMat) {
        pooledMat.uniforms.uColor.value.setHex(colorHex);
        pooledMat.uniforms.uOpacity.value = opacity;
        pooledMat.uniforms.uFadeTail.value = fadeTail ? 1.0 : 0.0;
        optMat = pooledMat;
      } else {
        optMat = this.createOpticalLineMaterial(colorHex, opacity, fadeTail);
      }
      pushOrdered(this.buildFlatRibbonMesh(pts, halfWidth, 0, optMat));
      return;
    }

    const lineMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    if (style === 'corridor') {
      const corridorFillMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: opacity * 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      pushOrdered(this.buildFlatRibbonMesh(pts, ballRadius, 0, corridorFillMat));
      pushOrdered(this.buildFlatRibbonMesh(pts, halfWidth * 0.85, -ballRadius, lineMat));
      pushOrdered(this.buildFlatRibbonMesh(pts, halfWidth * 0.85, ballRadius, lineMat));
      pushOrdered(this.buildFlatRibbonMesh(pts, halfWidth * 0.55, 0, lineMat));
      return;
    }

    if (style === 'solid') {
      pushOrdered(this.buildFlatRibbonMesh(pts, halfWidth, 0, lineMat));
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
        pushOrdered(new THREE.Mesh(g, lineMat));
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
      pushOrdered(new THREE.Mesh(g, lineMat));
    }
  }

  private buildFlatRibbonMesh(
    pts: THREE.Vector3[],
    halfWidth: number,
    lateralOffset: number,
    mat: THREE.Material
  ): THREE.Mesh {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const cumDist: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      cumDist.push(cumDist[i - 1] + pts[i - 1].distanceTo(pts[i]));
    }
    const totalLen = Math.max(1e-5, cumDist[cumDist.length - 1]);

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

      const u = cumDist[i] / totalLen;
      const cx = pts[i].x + nx * lateralOffset;
      const cz = pts[i].z + nz * lateralOffset;
      positions.push(
        cx - nx * halfWidth, pts[i].y, cz - nz * halfWidth,
        cx + nx * halfWidth, pts[i].y, cz + nz * halfWidth
      );
      uvs.push(u, 0, u, 1);
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const b = i * 2;
      indices.push(b, b + 1, b + 3, b, b + 3, b + 2);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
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
    const seenMats = new Set<THREE.Material>();
    while (grp.children.length > 0) {
      const child = grp.children[0] as THREE.Mesh | THREE.Line;
      grp.remove(child);
      if (child.geometry && !child.geometry.userData?.pooledGuideAsset) {
        child.geometry.dispose();
      }
      if (Array.isArray(child.material)) {
        for (const m of child.material) {
          if (m && !m.userData?.pooledGuideAsset && !seenMats.has(m)) {
            seenMats.add(m);
            m.dispose();
          }
        }
      } else if (
        child.material &&
        !child.material.userData?.pooledGuideAsset &&
        !seenMats.has(child.material)
      ) {
        seenMats.add(child.material);
        child.material.dispose();
      }
    }
  }
}
