import * as THREE from 'three';
import { CueSpec, Vec3 } from '../core/types';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * PureCue V3 Artisan 3D Cue Stick Modeler:
 * Builds a complete, multi-component 3D cue stick that is shared identically between:
 * 1. The live first-person gameplay camera (`CueRenderer`), AND
 * 2. The interactive 360° rotatable 3D Cue Armory Showcase (`CueShowcaseRenderer`)!
 *
 * Modeled 3D Components:
 * - Multi-layered Kamui pigskin leather tip (stacked 3D leather laminations) + chalked domed crown
 * - Translucent sapphire/clear acrylic tip backing pad
 * - Precision chamfered brass / titanium / ivory-Juma / carbon ferrule
 * - Tapered shaft & hand-inlaid forearm/butt (8 distinct inlay styles)
 * - Raised 3D machined metallic joint collar, forearm trim rings, & butt sleeve trim rings
 * - Sculpted grip wrap (3D ribbed sport rubber grooves, wound Irish linen threads, or embossed calfskin)
 * - Engraved oval brass maker's nameplate badge on Snooker/Heyball butts + contoured rubber bumper
 * - Optional screw-in 25cm carbon telescopic rear extension.
 */
export function buildDetailedCueStickMesh(spec: CueSpec): THREE.Group {
  const group = new THREE.Group();
  group.name = `Cue3D_${spec.id}`;

  const tipRadius = (spec.tipDiameterMm * 0.001) / 2;
  const buttRadius = 0.0148;
  const totalLen = spec.lengthM;
  const isPhenolic = spec.tipHardness === 'phenolic';

  // Helper to get exact tapered radius at distance `distFromTip` along body
  const padLen = 0.0013;
  const tipHeight = 0.0054;
  const ferruleLen = spec.ferruleMaterial === 'brass' ? 0.009 : 0.014;
  const bodyStart = -(tipHeight + 0.001 + padLen + ferruleLen);
  const bodyLen = Math.max(0.75, totalLen - Math.abs(bodyStart));
  const radiusAtFraction = (f: number) => tipRadius * 1.03 + (buttRadius - tipRadius * 1.03) * f;

  // 1. Chalked Tip Dome + Stacked Multi-Layer Leather Tip
  const domeColor =
    spec.chalkLevel > 0.15
      ? new THREE.Color(spec.chalkColor)
      : new THREE.Color(isPhenolic ? 0x241d1a : 0x6e472f);
  const domeGeom = new THREE.SphereGeometry(
    tipRadius * 0.985,
    26,
    14,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.48
  );
  domeGeom.rotateZ(-Math.PI / 2);
  domeGeom.scale(0.42, 1, 1);
  const domeMesh = new THREE.Mesh(
    domeGeom,
    new THREE.MeshStandardMaterial({ color: domeColor, roughness: 0.92 })
  );
  domeMesh.name = 'CueTipDome';
  group.add(domeMesh);

  // Stacked 4-layer laminated pigskin tip (or glossy 1-piece phenolic break/jump tip)
  const numLayers = isPhenolic ? 1 : 4;
  const layerLen = tipHeight / numLayers;
  for (let l = 0; l < numLayers; l++) {
    const r0 = tipRadius * (0.97 + (l / numLayers) * 0.03);
    const r1 = tipRadius * (0.97 + ((l + 1) / numLayers) * 0.03);
    const lg = new THREE.CylinderGeometry(r0, r1, layerLen * 0.96, 26);
    lg.rotateZ(-Math.PI / 2);
    lg.translate(-0.001 - layerLen * (l + 0.5), 0, 0);
    const col = isPhenolic
      ? 0x181414
      : l % 2 === 0
        ? 0x5c3923
        : 0x3f2515;
    group.add(
      new THREE.Mesh(
        lg,
        new THREE.MeshPhysicalMaterial({
          color: col,
          roughness: isPhenolic ? 0.16 : 0.65,
          clearcoat: isPhenolic ? 0.9 : 0.2,
        })
      )
    );
  }

  // 2. Translucent Sapphire / Clear Acrylic Backing Pad
  const padStart = -tipHeight - 0.001;
  const padGeom = new THREE.CylinderGeometry(tipRadius * 1.005, tipRadius * 1.01, padLen, 26);
  padGeom.rotateZ(-Math.PI / 2);
  padGeom.translate(padStart - padLen * 0.5, 0, 0);
  group.add(
    new THREE.Mesh(
      padGeom,
      new THREE.MeshPhysicalMaterial({
        color: spec.shaftMaterial === 'carbon' ? 0x38bdf8 : 0xf43f5e,
        roughness: 0.12,
        metalness: 0.1,
        clearcoat: 0.9,
      })
    )
  );

  // 3. Precision Chamfered Ferrule
  const ferruleColors: Record<string, { color: number; metalness: number; roughness: number }> = {
    brass: { color: 0xe2b653, metalness: 0.94, roughness: 0.16 },
    titanium: { color: 0xd8dfe8, metalness: 0.92, roughness: 0.2 },
    juma: { color: 0xf7f2e4, metalness: 0.04, roughness: 0.22 },
    carbon: { color: 0x17191e, metalness: 0.28, roughness: 0.26 },
  };
  const fc = ferruleColors[spec.ferruleMaterial] ?? ferruleColors.brass;
  const ferruleStart = padStart - padLen;
  const ferruleGeom = new THREE.CylinderGeometry(tipRadius * 1.01, tipRadius * 1.03, ferruleLen, 28);
  ferruleGeom.rotateZ(-Math.PI / 2);
  ferruleGeom.translate(ferruleStart - ferruleLen * 0.5, 0, 0);
  group.add(
    new THREE.Mesh(
      ferruleGeom,
      new THREE.MeshPhysicalMaterial({
        color: fc.color,
        metalness: fc.metalness,
        roughness: fc.roughness,
        clearcoat: 0.45,
        envMapIntensity: 1.45,
      })
    )
  );

  // 4. Main Tapered Shaft + Hand-Inlaid Forearm & Butt Sleeve
  const cueTex = ProceduralTextureFactory.getArtisanCueTexture(
    spec.shaftMaterial,
    spec.buttWood,
    spec.inlayStyle ?? 'classic_4pt_flame'
  );

  const bodyGeom = new THREE.CylinderGeometry(tipRadius * 1.03, buttRadius, bodyLen, 36, 12);
  bodyGeom.rotateZ(-Math.PI / 2);
  bodyGeom.translate(bodyStart - bodyLen * 0.5, 0, 0);
  const bodyMesh = new THREE.Mesh(
    bodyGeom,
    new THREE.MeshPhysicalMaterial({
      map: cueTex,
      roughness: spec.shaftMaterial === 'carbon' ? 0.24 : 0.24,
      metalness: 0.03,
      clearcoat: spec.buttWood === 'carbon_matte' ? 0.35 : 0.78,
      clearcoatRoughness: spec.buttWood === 'carbon_matte' ? 0.32 : 0.12,
      envMapIntensity: 1.15,
    })
  );
  bodyMesh.castShadow = true;
  group.add(bodyMesh);

  // 5. Raised 3D Metallic Joint Collar & Decorative Trim Rings
  const goldMetal = new THREE.MeshPhysicalMaterial({
    color: 0xe4b854,
    metalness: 0.95,
    roughness: 0.16,
    clearcoat: 0.4,
    envMapIntensity: 1.5,
  });
  const silverMetal = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    metalness: 0.94,
    roughness: 0.18,
    clearcoat: 0.4,
    envMapIntensity: 1.5,
  });
  const accentMetal = new THREE.MeshPhysicalMaterial({
    color: spec.accentHex ? new THREE.Color(spec.accentHex) : new THREE.Color(0xe4b854),
    metalness: 0.85,
    roughness: 0.2,
    clearcoat: 0.5,
  });

  const addTrimRing = (frac: number, widthM: number, mat: THREE.Material, bulge = 1.018) => {
    const xPos = bodyStart - bodyLen * frac;
    const r = radiusAtFraction(frac) * bulge;
    const rg = new THREE.CylinderGeometry(r * 0.996, r * 1.004, widthM, 32);
    rg.rotateZ(-Math.PI / 2);
    rg.translate(xPos, 0, 0);
    group.add(new THREE.Mesh(rg, mat));
  };

  const isOnePieceSplice =
    spec.inlayStyle === 'classic_4pt_flame' || spec.inlayStyle === 'royal_crown_8pt';
  if (isOnePieceSplice) {
    // 3/4 Snooker / Russian quick-release brass joint at 73%
    addTrimRing(0.73, 0.013, goldMetal, 1.016);
    addTrimRing(0.975, 0.005, goldMetal, 1.014);
  } else {
    // Pool / Heyball / Carom center joint collar at 49% + decorative forearm/sleeve rings
    const primaryMetal =
      spec.ferruleMaterial === 'brass' || spec.inlayStyle === 'dragon_gold_abalone'
        ? goldMetal
        : silverMetal;
    addTrimRing(0.49, 0.018, primaryMetal, 1.022);
    addTrimRing(0.478, 0.0035, accentMetal, 1.024);
    addTrimRing(0.502, 0.0035, accentMetal, 1.024);
    addTrimRing(0.685, 0.0055, primaryMetal, 1.018);
    addTrimRing(0.915, 0.0055, primaryMetal, 1.018);
    addTrimRing(0.978, 0.007, primaryMetal, 1.016);
  }

  // 6. Sculpted 3D Grip Wrap (69% .. 91% of body)
  if (spec.wrapStyle !== 'wrapless') {
    const f0 = 0.69;
    const f1 = 0.91;
    const wrapLen = bodyLen * (f1 - f0);
    const wrapCenter = bodyStart - bodyLen * ((f0 + f1) * 0.5);
    const r0 = radiusAtFraction(f0) * 1.016;
    const r1 = radiusAtFraction(f1) * 1.016;

    if (spec.wrapStyle === 'rubber') {
      // Segmented 3D ribbed sport break grip!
      const segs = 12;
      const segLen = wrapLen / segs;
      const rubMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.78 });
      for (let s = 0; s < segs; s++) {
        const u0 = s / segs;
        const u1 = (s + 0.84) / segs;
        const sr0 = r0 + (r1 - r0) * u0;
        const sr1 = r0 + (r1 - r0) * u1;
        const sg = new THREE.CylinderGeometry(sr0, sr1, segLen * 0.84, 28);
        sg.rotateZ(-Math.PI / 2);
        sg.translate(bodyStart - bodyLen * (f0 + (f1 - f0) * ((u0 + u1) * 0.5)), 0, 0);
        group.add(new THREE.Mesh(sg, rubMat));
      }
    } else {
      const wrapGeom = new THREE.CylinderGeometry(r0, r1, wrapLen, 32);
      wrapGeom.rotateZ(-Math.PI / 2);
      wrapGeom.translate(wrapCenter, 0, 0);
      const isLeather = spec.wrapStyle === 'leather';
      group.add(
        new THREE.Mesh(
          wrapGeom,
          new THREE.MeshPhysicalMaterial({
            color: isLeather ? 0x191718 : 0x242830,
            roughness: isLeather ? 0.42 : 0.84,
            clearcoat: isLeather ? 0.24 : 0.02,
          })
        )
      );
    }
  }

  // 7. Authentic Engraved Brass Maker's Nameplate Medallion near Butt Sleeve (Top side +Y)
  const badgeX = bodyStart - bodyLen * 0.945;
  const badgeR = radiusAtFraction(0.945);
  const badgeGeom = new THREE.CylinderGeometry(0.0055, 0.0055, 0.0016, 20);
  badgeGeom.scale(1.55, 1, 0.85);
  const badgeMesh = new THREE.Mesh(badgeGeom, goldMetal);
  badgeMesh.position.set(badgeX, badgeR * 0.96, 0);
  group.add(badgeMesh);

  // 8. Butt Cap & Contoured Rubber Bumper (or 25cm Carbon Telescopic Extension)
  const tailX = bodyStart - bodyLen;
  if (spec.hasExtension) {
    const extCollar = new THREE.CylinderGeometry(buttRadius * 1.05, buttRadius * 1.05, 0.016, 28);
    extCollar.rotateZ(-Math.PI / 2);
    extCollar.translate(tailX - 0.008, 0, 0);
    group.add(new THREE.Mesh(extCollar, accentMetal));

    const extLen = 0.24;
    const extGeom = new THREE.CylinderGeometry(buttRadius * 1.02, buttRadius * 1.07, extLen, 28);
    extGeom.rotateZ(-Math.PI / 2);
    extGeom.translate(tailX - 0.016 - extLen * 0.5, 0, 0);
    group.add(
      new THREE.Mesh(
        extGeom,
        new THREE.MeshPhysicalMaterial({
          color: 0x14171d,
          roughness: 0.26,
          metalness: 0.35,
          clearcoat: 0.55,
        })
      )
    );
  } else {
    const capGeom = new THREE.CylinderGeometry(buttRadius, buttRadius * 0.985, 0.01, 28);
    capGeom.rotateZ(-Math.PI / 2);
    capGeom.translate(tailX - 0.005, 0, 0);
    group.add(new THREE.Mesh(capGeom, isOnePieceSplice ? goldMetal : silverMetal));

    const bumperGeom = new THREE.SphereGeometry(buttRadius * 0.92, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
    bumperGeom.rotateZ(Math.PI / 2);
    bumperGeom.scale(0.65, 1, 1);
    bumperGeom.translate(tailX - 0.01, 0, 0);
    group.add(
      new THREE.Mesh(
        bumperGeom,
        new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.9 })
      )
    );
  }

  return group;
}

export class CueRenderer {
  public root = new THREE.Group();
  private cueMeshGroup = new THREE.Group();
  private lastStructSig = '';
  private readonly scratchDCue = new THREE.Vector3();
  private readonly scratchUCue = new THREE.Vector3();
  private readonly scratchRight = new THREE.Vector3();
  private readonly scratchTipPos = new THREE.Vector3();
  private readonly scratchBasisMat = new THREE.Matrix4();

  constructor() {
    this.root.name = 'CustomCueRoot';
    this.root.add(this.cueMeshGroup);
  }

  public rebuildCueMesh(spec: CueSpec): void {
    const structSig = `${spec.id}|${spec.tipDiameterMm}|${spec.tipHardness}|${spec.ferruleMaterial}|${spec.shaftMaterial}|${spec.buttWood}|${spec.inlayStyle ?? ''}|${spec.accentHex ?? ''}|${spec.wrapStyle}|${spec.lengthM}|${spec.hasExtension ? 1 : 0}|${spec.chalkColor}`;
    if (structSig === this.lastStructSig && this.cueMeshGroup.children.length > 0) {
      // O(1) chalk dome tint update after shots without tearing down & re-allocating 30 cue meshes!
      const dome = this.cueMeshGroup.getObjectByName('CueTipDome') as THREE.Mesh | undefined;
      if (dome && dome.material) {
        const isPhenolic = spec.tipHardness === 'phenolic';
        const mat = dome.material as THREE.MeshStandardMaterial;
        mat.color.set(
          spec.chalkLevel > 0.15 ? spec.chalkColor : isPhenolic ? 0x241d1a : 0x6e472f
        );
      }
      return;
    }

    this.lastStructSig = structSig;
    this.disposeGroup(this.cueMeshGroup);
    const built = buildDetailedCueStickMesh(spec);
    this.cueMeshGroup.add(built);
  }

  private disposeGroup(grp: THREE.Group): void {
    while (grp.children.length > 0) {
      const ch = grp.children[0];
      grp.remove(ch);
      ch.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
          else m.material.dispose();
        }
      });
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

    const dCue = this.scratchDCue.set(cosE * fhX, -sinE, cosE * fhZ).normalize();
    const uCue = this.scratchUCue.set(sinE * fhX, cosE, sinE * fhZ).normalize();
    const rightVec = this.scratchRight.set(rightX, 0, rightZ);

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
    const tipPos = this.scratchTipPos
      .set(cueBallCenter.x, cueBallCenter.y, cueBallCenter.z)
      .addScaledVector(rightVec, a)
      .addScaledVector(uCue, b)
      .addScaledVector(dCue, -(c + tipGap));

    this.root.position.copy(tipPos);

    this.scratchBasisMat.makeBasis(dCue, uCue, rightVec);
    this.root.quaternion.setFromRotationMatrix(this.scratchBasisMat);
  }
}
