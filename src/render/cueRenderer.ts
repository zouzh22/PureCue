import * as THREE from 'three';
import { CueSpec, Vec3 } from '../core/types';
import { PbrAssetLoader } from './pbrAssetLoader';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * Museum-Grade 3D Custom Cue Stick Renderer (V2):
 * - Multi-layered Kamui-style pigskin tip + clear acrylic backing pad + chalked domed crown
 * - Precision chamfered brass / titanium / Juma ferrule
 * - Hand-spliced 4-point butterfly flame-veneer forearm & butt texture + real wood micro-normal relief
 * - Engraved dual brass joint rings, textured leather/linen wrap, and optional telescopic extension.
 */
export class CueRenderer {
  public root = new THREE.Group();
  private cueMeshGroup = new THREE.Group();

  constructor() {
    this.root.name = 'CustomCueRoot';
    this.root.add(this.cueMeshGroup);
  }

  public rebuildCueMesh(spec: CueSpec): void {
    while (this.cueMeshGroup.children.length > 0) {
      const ch = this.cueMeshGroup.children[0] as THREE.Mesh;
      this.cueMeshGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) (ch.material as THREE.Material).dispose();
    }

    const tipRadius = (spec.tipDiameterMm * 0.001) / 2;
    const buttRadius = 0.0148;
    const totalLen = spec.lengthM;

    // 1. Clear Acrylic Backing Pad + Multi-Layered Pigskin / Phenolic Tip + Chalk Crown
    const padLen = 0.0012;
    const tipHeight = 0.0052;
    const isPhenolic = spec.tipHardness === 'phenolic';

    const domeColor =
      spec.chalkLevel > 0.15
        ? new THREE.Color(spec.chalkColor)
        : new THREE.Color(isPhenolic ? 0x2a201c : 0x704c34);
    const domeGeom = new THREE.SphereGeometry(
      tipRadius * 0.98,
      24,
      14,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.48
    );
    domeGeom.rotateZ(-Math.PI / 2);
    domeGeom.scale(0.42, 1, 1);
    this.cueMeshGroup.add(
      new THREE.Mesh(
        domeGeom,
        new THREE.MeshStandardMaterial({
          color: domeColor,
          roughness: 0.94,
        })
      )
    );

    const tipGeom = new THREE.CylinderGeometry(tipRadius * 0.97, tipRadius, tipHeight, 26);
    tipGeom.rotateZ(-Math.PI / 2);
    tipGeom.translate(-tipHeight * 0.5 - 0.001, 0, 0);
    this.cueMeshGroup.add(
      new THREE.Mesh(
        tipGeom,
        new THREE.MeshPhysicalMaterial({
          color: isPhenolic ? 0x1c1614 : 0x563622,
          roughness: isPhenolic ? 0.2 : 0.72,
          clearcoat: isPhenolic ? 0.8 : 0.15,
        })
      )
    );

    // Clear Kamui acrylic pad ring between leather tip and ferrule
    const padStart = -tipHeight - 0.001;
    const padGeom = new THREE.CylinderGeometry(tipRadius, tipRadius, padLen, 26);
    padGeom.rotateZ(-Math.PI / 2);
    padGeom.translate(padStart - padLen * 0.5, 0, 0);
    this.cueMeshGroup.add(
      new THREE.Mesh(
        padGeom,
        new THREE.MeshPhysicalMaterial({
          color: 0xdbeafe,
          roughness: 0.1,
          transmission: 0.55,
          transparent: true,
          opacity: 0.88,
        })
      )
    );

    // 2. Precision Machined Ferrule
    const ferruleLen = spec.ferruleMaterial === 'brass' ? 0.0085 : 0.0135;
    const ferruleColors: Record<string, { color: number; metalness: number; roughness: number }> = {
      brass: { color: 0xdcae4c, metalness: 0.92, roughness: 0.18 },
      titanium: { color: 0xd0d7e0, metalness: 0.9, roughness: 0.22 },
      juma: { color: 0xf4efe2, metalness: 0.04, roughness: 0.24 },
      carbon: { color: 0x16181c, metalness: 0.25, roughness: 0.28 },
    };
    const fc = ferruleColors[spec.ferruleMaterial] ?? ferruleColors.brass;
    const ferruleStart = padStart - padLen;
    const ferruleGeom = new THREE.CylinderGeometry(tipRadius, tipRadius * 1.03, ferruleLen, 26);
    ferruleGeom.rotateZ(-Math.PI / 2);
    ferruleGeom.translate(ferruleStart - ferruleLen * 0.5, 0, 0);
    this.cueMeshGroup.add(
      new THREE.Mesh(
        ferruleGeom,
        new THREE.MeshPhysicalMaterial({
          color: fc.color,
          metalness: fc.metalness,
          roughness: fc.roughness,
          clearcoat: 0.4,
          envMapIntensity: 1.4,
        })
      )
    );

    // 3. Seamless One-Piece / 3/4 Hand-Spliced Shaft + Four-Point Butterfly Butt!
    const bodyStart = ferruleStart - ferruleLen;
    const bodyLen = totalLen - Math.abs(bodyStart);
    const spliceTex = ProceduralTextureFactory.getHandSplicedCueTexture(
      spec.shaftMaterial,
      spec.buttWood
    );
    const woodNormal = PbrAssetLoader.getPbrSet('rail_walnut', 2, 6).normal;

    const bodyGeom = new THREE.CylinderGeometry(tipRadius * 1.03, buttRadius, bodyLen, 32, 8);
    bodyGeom.rotateZ(-Math.PI / 2);
    bodyGeom.translate(bodyStart - bodyLen * 0.5, 0, 0);
    const bodyMesh = new THREE.Mesh(
      bodyGeom,
      new THREE.MeshPhysicalMaterial({
        map: spliceTex,
        normalMap: spec.shaftMaterial === 'carbon' ? null : woodNormal,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughness: spec.shaftMaterial === 'carbon' ? 0.24 : 0.28,
        metalness: 0.02,
        clearcoat: 0.62,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.1,
      })
    );
    bodyMesh.castShadow = true;
    this.cueMeshGroup.add(bodyMesh);

    // 3/4 Brass Quick-Release Joint Ring at 72% down the cue
    const jointX = bodyStart - bodyLen * 0.72;
    const jointR = tipRadius * 1.03 + (buttRadius - tipRadius * 1.03) * 0.72;
    const ringGeom = new THREE.CylinderGeometry(jointR * 1.012, jointR * 1.016, 0.011, 28);
    ringGeom.rotateZ(-Math.PI / 2);
    ringGeom.translate(jointX, 0, 0);
    this.cueMeshGroup.add(
      new THREE.Mesh(
        ringGeom,
        new THREE.MeshPhysicalMaterial({
          color: 0xdcae4c,
          metalness: 0.92,
          roughness: 0.18,
          envMapIntensity: 1.35,
        })
      )
    );

    // Optional Grip Wrap (4K Leather / Linen / Rubber)
    if (spec.wrapStyle !== 'wrapless') {
      const wrapLen = bodyLen * 0.24;
      const wrapCenter = bodyStart - bodyLen * 0.8;
      const rTop = tipRadius * 1.03 + (buttRadius - tipRadius * 1.03) * 0.68;
      const rBot = tipRadius * 1.03 + (buttRadius - tipRadius * 1.03) * 0.92;
      const leatherSet = PbrAssetLoader.getPbrSet('pocket_leather', 3, 6);
      const wrapGeom = new THREE.CylinderGeometry(rTop * 1.015, rBot * 1.015, wrapLen, 28);
      wrapGeom.rotateZ(-Math.PI / 2);
      wrapGeom.translate(wrapCenter, 0, 0);
      this.cueMeshGroup.add(
        new THREE.Mesh(
          wrapGeom,
          new THREE.MeshPhysicalMaterial({
            map: spec.wrapStyle === 'leather' ? leatherSet.diff : null,
            normalMap: leatherSet.normal,
            normalScale: new THREE.Vector2(0.55, 0.55),
            color: spec.wrapStyle === 'linen' ? 0x24262b : 0x1a1716,
            roughness: spec.wrapStyle === 'leather' ? 0.48 : 0.85,
          })
        )
      );
    }

    // Brass Butt Cap & Rubber Bumper / Telescopic Extension
    const tailX = bodyStart - bodyLen;
    if (spec.hasExtension) {
      const extLen = 0.25;
      const extGeom = new THREE.CylinderGeometry(buttRadius * 1.02, buttRadius * 1.06, extLen, 26);
      extGeom.rotateZ(-Math.PI / 2);
      extGeom.translate(tailX - extLen * 0.5, 0, 0);
      this.cueMeshGroup.add(
        new THREE.Mesh(
          extGeom,
          new THREE.MeshPhysicalMaterial({
            color: 0x16191f,
            roughness: 0.28,
            metalness: 0.35,
            clearcoat: 0.5,
          })
        )
      );
    } else {
      const brassCap = new THREE.CylinderGeometry(buttRadius, buttRadius * 0.98, 0.008, 24);
      brassCap.rotateZ(-Math.PI / 2);
      brassCap.translate(tailX - 0.004, 0, 0);
      this.cueMeshGroup.add(
        new THREE.Mesh(
          brassCap,
          new THREE.MeshStandardMaterial({ color: 0xdcae4c, metalness: 0.9, roughness: 0.2 })
        )
      );

      const bumperGeom = new THREE.CylinderGeometry(buttRadius * 0.95, buttRadius * 0.84, 0.015, 22);
      bumperGeom.rotateZ(-Math.PI / 2);
      bumperGeom.translate(tailX - 0.0155, 0, 0);
      this.cueMeshGroup.add(
        new THREE.Mesh(
          bumperGeom,
          new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.92 })
        )
      );
    }
  }

  public updatePose(
    cueBallCenter: Vec3,
    ballRadius: number,
    aimAzimuthRad: number,
    elevationDeg: number,
    tipOffsetX: number,
    tipOffsetY: number,
    pullBackMeters: number,
    visible: boolean
  ): void {
    this.root.visible = visible;
    if (!visible) return;

    const elevRad = Math.max(0, Math.min(82, elevationDeg)) * (Math.PI / 180);
    const cosE = Math.cos(elevRad);
    const sinE = Math.sin(elevRad);

    const fhX = Math.cos(aimAzimuthRad);
    const fhZ = Math.sin(aimAzimuthRad);
    const rightX = -fhZ;
    const rightZ = fhX;

    const dCue = new THREE.Vector3(cosE * fhX, -sinE, cosE * fhZ).normalize();
    const uCue = new THREE.Vector3(sinE * fhX, cosE, sinE * fhZ).normalize();
    const rightVec = new THREE.Vector3(rightX, 0, rightZ);

    let ux = tipOffsetX;
    let uy = tipOffsetY;
    const mag = Math.hypot(ux, uy);
    if (mag > 1) {
      ux /= mag;
      uy /= mag;
    }

    const a = ux * 0.8 * ballRadius;
    const b = uy * 0.8 * ballRadius;
    const c = Math.sqrt(
      Math.max(0.05 * ballRadius * ballRadius, ballRadius * ballRadius - a * a - b * b)
    );

    const tipGap = 0.003 + pullBackMeters;
    const tipPos = new THREE.Vector3(cueBallCenter.x, cueBallCenter.y, cueBallCenter.z)
      .addScaledVector(rightVec, a)
      .addScaledVector(uCue, b)
      .addScaledVector(dCue, -(c + tipGap));

    this.root.position.copy(tipPos);

    const rotMat = new THREE.Matrix4().makeBasis(dCue, uCue, rightVec);
    this.root.quaternion.setFromRotationMatrix(rotMat);
  }
}
