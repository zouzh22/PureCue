import * as THREE from 'three';
import { CueSpec, Vec3 } from '../core/types';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * Procedural 3D Custom Cue Stick Renderer.
 * Local coordinates of cueGroup:
 * - Origin (0, 0, 0) is the exact center of the domed cue tip crown!
 * - Cue shaft extends backward along -X from x = 0 to x = -cue.lengthM.
 * Thus orienting cueGroup along strike direction d_cue places the tip right at the
 * exact off-center English contact point on the cue ball surface!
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
    const jointRadius = tipRadius + 0.0046;
    const buttRadius = 0.0148;
    const totalLen = spec.lengthM;
    const shaftLen = totalLen * 0.68;
    const buttLen = totalLen - shaftLen;

    // 1. Domed Leather / Phenolic Tip + Chalk Top Coating
    const tipHeight = 0.0055;
    const isPhenolic = spec.tipHardness === 'phenolic';
    const tipMat = new THREE.MeshStandardMaterial({
      color: isPhenolic ? 0x221b18 : 0x5c3d28,
      roughness: isPhenolic ? 0.25 : 0.78,
    });
    // CylinderGeometry is along Y; rotate.z = -PI/2 aligns +Y -> +X (tip crown at x = 0)
    const tipGeom = new THREE.CylinderGeometry(tipRadius * 0.96, tipRadius, tipHeight, 20);
    tipGeom.rotateZ(-Math.PI / 2);
    tipGeom.translate(-tipHeight * 0.5 - 0.0012, 0, 0);
    this.cueMeshGroup.add(new THREE.Mesh(tipGeom, tipMat));

    // Chalked domed crown cap right at x = 0
    const domeColor =
      spec.chalkLevel > 0.15
        ? new THREE.Color(spec.chalkColor)
        : new THREE.Color(isPhenolic ? 0x2a201c : 0x704c34);
    const domeGeom = new THREE.SphereGeometry(
      tipRadius * 0.97,
      18,
      10,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.48
    );
    domeGeom.rotateZ(-Math.PI / 2);
    domeGeom.scale(0.38, 1, 1);
    const domeMesh = new THREE.Mesh(
      domeGeom,
      new THREE.MeshStandardMaterial({
        color: domeColor,
        roughness: 0.9,
      })
    );
    this.cueMeshGroup.add(domeMesh);

    // 2. Ferrule (Brass / Titanium / Juma Ivory / Carbon)
    const ferruleLen = spec.ferruleMaterial === 'brass' ? 0.0085 : 0.013;
    const ferruleColors: Record<string, { color: number; metalness: number; roughness: number }> = {
      brass: { color: 0xd8ad48, metalness: 0.88, roughness: 0.22 },
      titanium: { color: 0xc8d0d8, metalness: 0.85, roughness: 0.25 },
      juma: { color: 0xf4efe2, metalness: 0.05, roughness: 0.28 },
      carbon: { color: 0x16181c, metalness: 0.25, roughness: 0.32 },
    };
    const fc = ferruleColors[spec.ferruleMaterial] ?? ferruleColors.brass;
    const ferruleStart = -tipHeight - 0.0012;
    const ferruleGeom = new THREE.CylinderGeometry(tipRadius, tipRadius * 1.03, ferruleLen, 20);
    ferruleGeom.rotateZ(-Math.PI / 2);
    ferruleGeom.translate(ferruleStart - ferruleLen * 0.5, 0, 0);
    this.cueMeshGroup.add(
      new THREE.Mesh(
        ferruleGeom,
        new THREE.MeshStandardMaterial({
          color: fc.color,
          metalness: fc.metalness,
          roughness: fc.roughness,
        })
      )
    );

    // 3. Tapered Shaft (Ash Chevrons / Hard Maple / 3K Carbon Fiber)
    const shaftTex = ProceduralTextureFactory.getWoodOrCarbonTexture(spec.shaftMaterial);
    const shaftStart = ferruleStart - ferruleLen;
    const shaftGeom = new THREE.CylinderGeometry(tipRadius * 1.03, jointRadius, shaftLen, 22);
    shaftGeom.rotateZ(-Math.PI / 2);
    shaftGeom.translate(shaftStart - shaftLen * 0.5, 0, 0);
    const shaftMesh = new THREE.Mesh(
      shaftGeom,
      new THREE.MeshPhysicalMaterial({
        map: shaftTex,
        roughness: spec.shaftMaterial === 'carbon' ? 0.28 : 0.34,
        clearcoat: 0.35,
      })
    );
    shaftMesh.castShadow = true;
    this.cueMeshGroup.add(shaftMesh);

    // Brass / Steel Joint Collar Ring
    const jointStart = shaftStart - shaftLen;
    const collarLen = 0.012;
    const collarGeom = new THREE.CylinderGeometry(jointRadius, jointRadius * 1.02, collarLen, 20);
    collarGeom.rotateZ(-Math.PI / 2);
    collarGeom.translate(jointStart - collarLen * 0.5, 0, 0);
    this.cueMeshGroup.add(
      new THREE.Mesh(
        collarGeom,
        new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.86, roughness: 0.22 })
      )
    );

    // 4. Butt Sleeve & Grip Wrap
    const buttTex = ProceduralTextureFactory.getWoodOrCarbonTexture(spec.buttWood);
    const buttStart = jointStart - collarLen;
    const buttGeom = new THREE.CylinderGeometry(jointRadius * 1.02, buttRadius, buttLen, 22);
    buttGeom.rotateZ(-Math.PI / 2);
    buttGeom.translate(buttStart - buttLen * 0.5, 0, 0);
    const buttMesh = new THREE.Mesh(
      buttGeom,
      new THREE.MeshPhysicalMaterial({
        map: buttTex,
        roughness: 0.22,
        clearcoat: 0.78,
        clearcoatRoughness: 0.14,
      })
    );
    buttMesh.castShadow = true;
    this.cueMeshGroup.add(buttMesh);

    if (spec.wrapStyle !== 'wrapless') {
      const wrapLen = buttLen * 0.58;
      const wrapColors: Record<string, { color: number; rough: number }> = {
        linen: { color: 0x262629, rough: 0.82 },
        leather: { color: 0x161517, rough: 0.52 },
        rubber: { color: 0x1e2229, rough: 0.9 },
      };
      const wc = wrapColors[spec.wrapStyle] ?? wrapColors.leather;
      const wrapGeom = new THREE.CylinderGeometry(
        jointRadius * 1.12,
        buttRadius * 0.96,
        wrapLen,
        22
      );
      wrapGeom.rotateZ(-Math.PI / 2);
      wrapGeom.translate(buttStart - buttLen * 0.52, 0, 0);
      this.cueMeshGroup.add(
        new THREE.Mesh(
          wrapGeom,
          new THREE.MeshStandardMaterial({ color: wc.color, roughness: wc.rough })
        )
      );
    }

    // Rubber Bumper or Telescopic Extension
    const tailX = buttStart - buttLen;
    if (spec.hasExtension) {
      const extLen = 0.24;
      const extGeom = new THREE.CylinderGeometry(buttRadius * 1.02, buttRadius * 1.06, extLen, 20);
      extGeom.rotateZ(-Math.PI / 2);
      extGeom.translate(tailX - extLen * 0.5, 0, 0);
      this.cueMeshGroup.add(
        new THREE.Mesh(
          extGeom,
          new THREE.MeshStandardMaterial({ color: 0x17191e, roughness: 0.38, metalness: 0.3 })
        )
      );
    } else {
      const bumperGeom = new THREE.CylinderGeometry(buttRadius * 0.95, buttRadius * 0.86, 0.016, 18);
      bumperGeom.rotateZ(-Math.PI / 2);
      bumperGeom.translate(tailX - 0.008, 0, 0);
      this.cueMeshGroup.add(
        new THREE.Mesh(
          bumperGeom,
          new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.92 })
        )
      );
    }
  }

  /**
   * Positions and aligns the 3D cue stick relative to the active cue ball's center,
   * reflecting real-time horizontal azimuth, vertical elevation, off-center English tip offset
   * (tipOffsetX, tipOffsetY), and pull-back / feathering stroke displacement (`pullBackMeters`)!
   */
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

    // dCue: unit vector along which the cue shaft points (+X of local cueGroup)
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
    const c = Math.sqrt(Math.max(0.05 * ballRadius * ballRadius, ballRadius * ballRadius - a * a - b * b));

    // Exact contact point on cue ball surface + pullBackMeters along -dCue
    const tipGap = 0.0035 + pullBackMeters;
    const tipPos = new THREE.Vector3(cueBallCenter.x, cueBallCenter.y, cueBallCenter.z)
      .addScaledVector(rightVec, a)
      .addScaledVector(uCue, b)
      .addScaledVector(dCue, -(c + tipGap));

    this.root.position.copy(tipPos);

    // Construct orthonormal rotation matrix: local +X = dCue, local +Y = uCue, local +Z = rightVec
    const rotMat = new THREE.Matrix4().makeBasis(dCue, uCue, rightVec);
    this.root.quaternion.setFromRotationMatrix(rotMat);
  }
}
