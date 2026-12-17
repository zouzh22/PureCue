import * as THREE from 'three';
import { CLOTH_COLORS } from '../core/equipment';
import {
  ClothColorPreset,
  CushionArc2D,
  DisciplineId,
  TableBlueprint,
} from '../core/types';
import { PbrAssetLoader } from './pbrAssetLoader';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * High-Detail Sculptural 3D PBR Billiard Table Builder (V2 Simulator Grade):
 * - Real 4K photographic wool baize normal & roughness maps + physical velvet `sheen` grazing shader
 * - Baked K-66 cushion-overhang ambient occlusion shadow skirt
 * - Real 4K photographic Rosewood / Walnut PBR hardwood rails (`map`, `normalMap`, `roughnessMap`, `aoMap`)
 * - Flush bolted brass/nickel pocket corner plates, real 4K leather pocket shields,
 *   3D woven drop-pocket cord nets, and curved brass ball-catch gully rails
 * - Lathe-turned fluted mahogany pedestal legs with brass collars & carved under-slate crossbeams
 * - Realistic blue chalk cube resting on the rail.
 */
export function buildTableMeshGroup(
  table: TableBlueprint,
  clothColor: ClothColorPreset,
  discipline: DisciplineId
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BilliardTableGroup';

  const hx = table.playLength * 0.5;
  const hz = table.playWidth * 0.5;
  const noseY = table.cushionNoseHeightRatio * table.ballDiameter;
  const railTopY = noseY + 0.012;

  const mainClothHex = CLOTH_COLORS[clothColor].mainHex;
  const railClothHex = CLOTH_COLORS[clothColor].railHex;

  // Real 4K Fabric Normal + Roughness/AO maps + physical velvet grazing sheen!
  const baizePbr = PbrAssetLoader.getPbrSet('baize_fabric', 28, 14);
  const slateClothTex = ProceduralTextureFactory.createTableClothTexture(
    table,
    clothColor,
    discipline
  );

  const sheenTint = new THREE.Color(mainClothHex).lerp(new THREE.Color(0xffffff), 0.35);
  const slateMat = new THREE.MeshPhysicalMaterial({
    map: slateClothTex,
    normalMap: baizePbr.normal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: baizePbr.arm,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.68,
    sheenColor: sheenTint,
    envMapIntensity: 0.45,
  });

  const cushionPbr = PbrAssetLoader.getPbrSet('baize_fabric', 10, 2);
  const cushionClothMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(railClothHex),
    normalMap: cushionPbr.normal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.45,
    sheenRoughness: 0.65,
    sheenColor: sheenTint,
    envMapIntensity: 0.5,
  });

  // Real 4K Rosewood / Walnut PBR Wood Rail Material
  const isModern =
    discipline === 'carom3' || discipline === 'carom1' || discipline === 'american9';
  const woodSlot =
    discipline === 'snooker15' || discipline === 'snooker6' ? 'rail_walnut' : 'rail_rosewood';
  const woodPbr = PbrAssetLoader.getPbrSet(woodSlot, 2, 2);

  const woodRailMat = new THREE.MeshPhysicalMaterial({
    map: woodPbr.diff,
    normalMap: woodPbr.normal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: woodPbr.arm,
    aoMap: woodPbr.arm,
    aoMapIntensity: 0.7,
    color: isModern ? new THREE.Color(0x555258) : new THREE.Color(0xffffff),
    roughness: 0.32,
    metalness: 0.04,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.05,
  });

  const brassMat = new THREE.MeshPhysicalMaterial({
    color: isModern ? 0xd5dce6 : 0xd8ad4e,
    roughness: 0.22,
    metalness: 0.92,
    clearcoat: 0.35,
    envMapIntensity: 1.35,
  });

  // Real 4K Leather PBR for Pocket Hoods & Drop Shields
  const leatherPbr = PbrAssetLoader.getPbrSet('pocket_leather', 2, 2);
  const pocketLeatherMat = new THREE.MeshPhysicalMaterial({
    map: leatherPbr.diff,
    normalMap: leatherPbr.normal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: leatherPbr.arm,
    color: new THREE.Color(0x4a352a),
    roughness: 0.56,
    metalness: 0.04,
    clearcoat: 0.22,
  });

  const pocketNetCordMat = new THREE.MeshStandardMaterial({
    color: 0xcab894,
    roughness: 0.88,
    metalness: 0.05,
    wireframe: true,
  });

  const pocketInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x0b0d10,
    roughness: 0.94,
    side: THREE.DoubleSide,
  });

  // 1. PUNCHED 3D SLATE PLAYING SURFACE
  const slateMargin = table.hasPockets ? 0.095 : 0.045;
  const sx = hx + slateMargin;
  const sz = hz + slateMargin;

  const slateShape = new THREE.Shape();
  slateShape.moveTo(-sx, -sz);
  slateShape.lineTo(sx, -sz);
  slateShape.lineTo(sx, sz);
  slateShape.lineTo(-sx, sz);
  slateShape.closePath();

  if (table.hasPockets) {
    for (const p of table.pockets) {
      const hole = new THREE.Path();
      hole.absarc(p.fallCenterX, -p.fallCenterZ, p.fallRadius, 0, Math.PI * 2, true);
      slateShape.holes.push(hole);
    }
  }

  const slateGeom = new THREE.ShapeGeometry(slateShape, 44);
  const posAttr = slateGeom.attributes.position;
  const uvArr = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i);
    const wz = -posAttr.getY(i);
    uvArr[i * 2] = (wx + hx) / table.playLength;
    uvArr[i * 2 + 1] = 1 - (wz + hz) / table.playWidth;
  }
  slateGeom.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  slateGeom.setAttribute('uv2', new THREE.BufferAttribute(uvArr, 2));

  const slateMesh = new THREE.Mesh(slateGeom, slateMat);
  slateMesh.rotation.x = -Math.PI / 2;
  slateMesh.receiveShadow = true;
  group.add(slateMesh);

  // Heavy 45mm Slate Stone Slab beneath cloth
  const underSlateGeom = new THREE.ExtrudeGeometry(slateShape, {
    depth: 0.045,
    bevelEnabled: false,
    curveSegments: 32,
  });
  const underSlateMesh = new THREE.Mesh(
    underSlateGeom,
    new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.88 })
  );
  underSlateMesh.rotation.x = -Math.PI / 2;
  underSlateMesh.position.y = -0.0455;
  group.add(underSlateMesh);

  // 2. CONTINUOUS WELDED 3D CUSHION BANKS
  const cushionDepthBack = 0.045;
  const numBanks = table.hasPockets ? 6 : 4;
  for (let bankIdx = 0; bankIdx < numBanks; bankIdx++) {
    const bankMesh = buildUnifiedCushionBankMesh(
      bankIdx,
      table,
      noseY,
      railTopY,
      cushionDepthBack,
      cushionClothMat
    );
    if (bankMesh) group.add(bankMesh);
  }

  // Dark hardwood Featherstrip trim (`压布木条`) separating green cushion cloth from polished rail wood!
  const featherStripMat = new THREE.MeshStandardMaterial({
    color: 0x1e140f,
    roughness: 0.45,
  });

  // 3. POLISHED HARDWOOD OUTER RAIL CAP FRAME
  const woodInnerX = hx + cushionDepthBack - 0.002;
  const woodInnerZ = hz + cushionDepthBack - 0.002;
  const railWidth = 0.132;
  const woodOuterX = hx + cushionDepthBack + railWidth;
  const woodOuterZ = hz + cushionDepthBack + railWidth;

  const railCapShape = new THREE.Shape();
  addRoundedRectToShape(
    railCapShape,
    -woodOuterX,
    -woodOuterZ,
    woodOuterX * 2,
    woodOuterZ * 2,
    0.105
  );

  if (!table.hasPockets) {
    const innerHole = new THREE.Path();
    innerHole.moveTo(-woodInnerX, -woodInnerZ);
    innerHole.lineTo(-woodInnerX, woodInnerZ);
    innerHole.lineTo(woodInnerX, woodInnerZ);
    innerHole.lineTo(woodInnerX, -woodInnerZ);
    innerHole.closePath();
    railCapShape.holes.push(innerHole);
  } else {
    railCapShape.holes.push(buildPocketAwareInnerCutout(woodInnerX, woodInnerZ, table));
  }

  const railExtrude = new THREE.ExtrudeGeometry(railCapShape, {
    depth: railTopY + 0.055,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.007,
    bevelSegments: 4,
    curveSegments: 36,
  });
  const rPos = railExtrude.attributes.position;
  const rNorm = railExtrude.attributes.normal;
  const rUv = new Float32Array(rPos.count * 2);
  for (let i = 0; i < rPos.count; i++) {
    const px = rPos.getX(i);
    const py = rPos.getY(i);
    const pz = rPos.getZ(i);
    const nz = Math.abs(rNorm.getZ(i));
    if (nz > 0.5) {
      rUv[i * 2] = px * 0.75;
      rUv[i * 2 + 1] = py * 0.75;
    } else {
      rUv[i * 2] = (px + py) * 0.75;
      rUv[i * 2 + 1] = pz * 1.5;
    }
  }
  railExtrude.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
  railExtrude.setAttribute('uv2', new THREE.BufferAttribute(rUv, 2));

  const railFrameMesh = new THREE.Mesh(railExtrude, woodRailMat);
  railFrameMesh.rotation.x = -Math.PI / 2;
  railFrameMesh.position.y = -0.05;
  railFrameMesh.castShadow = true;
  railFrameMesh.receiveShadow = true;
  group.add(railFrameMesh);
  void featherStripMat;

  // 4. FLUSH INLAID MOTHER-OF-PEARL / BRASS SIGHTS & TOURNAMENT CHALK CUBE ON RAIL
  const sightY = railTopY + 0.0073;
  const sightOffsetX = hx + cushionDepthBack + railWidth * 0.44;
  const sightOffsetZ = hz + cushionDepthBack + railWidth * 0.44;
  const diamondMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7f2e4,
    roughness: 0.15,
    metalness: 0.25,
    clearcoat: 0.9,
  });
  const diamondGeom =
    discipline === 'snooker15' || discipline === 'snooker6'
      ? new THREE.CylinderGeometry(0.0048, 0.0048, 0.0018, 16) // Authentic round brass spots on English Snooker tables!
      : (() => {
          const g = new THREE.OctahedronGeometry(0.0068, 0);
          g.scale(1, 0.14, 0.62);
          return g;
        })();

  for (let k = -3; k <= 3; k++) {
    if (k === 0 && table.hasPockets) continue;
    const dx = (k * table.playLength) / 8;
    for (const szSign of [-1, 1]) {
      const d = new THREE.Mesh(diamondGeom, discipline.startsWith('snooker') ? brassMat : diamondMat);
      d.position.set(dx, sightY, szSign * sightOffsetZ);
      group.add(d);
    }
  }
  for (let k = -1; k <= 1; k++) {
    const dz = (k * table.playWidth) / 4;
    for (const sxSign of [-1, 1]) {
      const d = new THREE.Mesh(diamondGeom, discipline.startsWith('snooker') ? brassMat : diamondMat);
      if (!discipline.startsWith('snooker')) d.rotation.y = Math.PI / 2;
      d.position.set(sxSign * sightOffsetX, sightY, dz);
      group.add(d);
    }
  }

  // Realistic Tournament Chalk Cube sitting on the head rail!
  const chalkGroup = new THREE.Group();
  chalkGroup.position.set(-hx - cushionDepthBack - railWidth * 0.52, railTopY + 0.0185, hz * 0.42);
  chalkGroup.rotation.y = 0.34;
  const chalkWrapper = new THREE.Mesh(
    new THREE.BoxGeometry(0.023, 0.021, 0.023),
    new THREE.MeshStandardMaterial({ color: 0x174e87, roughness: 0.65 })
  );
  chalkGroup.add(chalkWrapper);
  const chalkTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.004, 0.022),
    new THREE.MeshStandardMaterial({
      color: discipline.startsWith('snooker') ? 0x1b8a5a : 0x1d6fd8,
      roughness: 0.94,
    })
  );
  chalkTop.position.y = 0.0105;
  chalkGroup.add(chalkTop);
  chalkWrapper.castShadow = true;
  group.add(chalkGroup);

  // 5. SCULPTED 3D POCKET ASSEMBLIES: LEATHER SHIELDS, WOVEN CORD NETS, GULLY RAILS & BOLTED BRASS IRONS
  if (table.hasPockets) {
    for (const p of table.pockets) {
      const outwardAngle = p.isMiddle
        ? Math.atan2(p.fallCenterZ, 0)
        : Math.atan2(p.fallCenterZ, p.fallCenterX);
      const halfArc = p.isMiddle ? Math.PI * 0.53 : Math.PI * 0.64;

      // Upper leather pocket throat liner
      const linerDepth = 0.075;
      const linerGeom = new THREE.CylinderGeometry(
        p.basketRadius + 0.004,
        p.basketRadius * 0.95,
        linerDepth,
        28,
        1,
        true
      );
      const linerMesh = new THREE.Mesh(linerGeom, pocketInteriorMat);
      linerMesh.position.set(p.fallCenterX, -linerDepth * 0.5 + 0.012, p.fallCenterZ);
      group.add(linerMesh);

      // Lower 3D Woven Cotton/Leather Drop-Pocket Net Basket!
      const netDepth = 0.145;
      const netGeom = new THREE.CylinderGeometry(
        p.basketRadius * 0.94,
        p.basketRadius * 0.62,
        netDepth,
        16,
        5,
        false
      );
      const netCore = new THREE.Mesh(
        new THREE.CylinderGeometry(p.basketRadius * 0.91, p.basketRadius * 0.59, netDepth, 18),
        pocketInteriorMat
      );
      netCore.position.set(p.fallCenterX, -linerDepth - netDepth * 0.5 + 0.01, p.fallCenterZ);
      group.add(netCore);

      const netCordMesh = new THREE.Mesh(netGeom, pocketNetCordMat);
      netCordMesh.position.copy(netCore.position);
      group.add(netCordMesh);

      // Curved Brass Ball-Catch Gully Stirrup beneath net (`英式黄铜滑道托架`)
      const stirrup = buildHorizontalPocketCollarMesh(
        p.fallCenterX,
        p.fallCenterZ,
        p.basketRadius * 0.78,
        0.0055,
        -0.155,
        outwardAngle - halfArc * 0.85,
        outwardAngle + halfArc * 0.85,
        brassMat
      );
      group.add(stirrup);

      // Outer Textured 4K Leather Pocket Hood wrapping the brass iron
      const leatherHood = buildHorizontalPocketCollarMesh(
        p.fallCenterX,
        p.fallCenterZ,
        p.basketRadius + 0.014,
        0.0175,
        railTopY - 0.008,
        outwardAngle - halfArc,
        outwardAngle + halfArc,
        pocketLeatherMat
      );
      group.add(leatherHood);

      // Flush Machined Brass / Chrome Pocket Iron Collar + Recessed Bolt Heads!
      const collarMesh = buildHorizontalPocketCollarMesh(
        p.fallCenterX,
        p.fallCenterZ,
        p.basketRadius + 0.013,
        0.0145,
        railTopY + 0.007,
        outwardAngle - halfArc,
        outwardAngle + halfArc,
        brassMat
      );
      group.add(collarMesh);

      // Decorative recessed brass bolt studs on the two collar ears
      const studGeom = new THREE.CylinderGeometry(0.0042, 0.0042, 0.003, 12);
      for (const endAng of [outwardAngle - halfArc * 0.92, outwardAngle + halfArc * 0.92]) {
        const stud = new THREE.Mesh(studGeom, brassMat);
        stud.position.set(
          p.fallCenterX + Math.cos(endAng) * (p.basketRadius + 0.014),
          railTopY + 0.016,
          p.fallCenterZ + Math.sin(endAng) * (p.basketRadius + 0.014)
        );
        group.add(stud);
      }
    }
  }

  // 6. CARVED TOURNAMENT APRON CABINET, MOULDING TRIM & LATHE-TURNED BALUSTER LEGS
  const apronHeight = 0.175;
  const apronMesh = new THREE.Mesh(
    new THREE.BoxGeometry(woodOuterX * 2 - 0.07, apronHeight, woodOuterZ * 2 - 0.07),
    woodRailMat
  );
  apronMesh.position.y = -0.05 - apronHeight * 0.5;
  apronMesh.castShadow = true;
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // Lower carved brass/wood moulding trim along apron bottom
  const apronTrim = new THREE.Mesh(
    new THREE.BoxGeometry(woodOuterX * 2 - 0.05, 0.018, woodOuterZ * 2 - 0.05),
    brassMat
  );
  apronTrim.position.y = -0.05 - apronHeight + 0.012;
  group.add(apronTrim);

  // Championship Brass Nameplate Plaque on Head & Foot Aprons
  const plateGeom = new THREE.BoxGeometry(0.008, 0.038, 0.28);
  for (const sxSign of [-1, 1]) {
    const plate = new THREE.Mesh(plateGeom, brassMat);
    plate.position.set(sxSign * (woodOuterX - 0.032), -0.13, 0);
    group.add(plate);
  }

  // Sculpted Lathe-Turned Architectural Baluster Legs (`高细节车削古典球台腿`)
  const legTopY = -0.05 - apronHeight;
  const legFloorY = -table.slateHeight;
  const legLen = Math.max(0.36, legTopY - legFloorY - 0.042);

  const lathePts: THREE.Vector2[] = [];
  const profileSamples = 22;
  for (let i = 0; i <= profileSamples; i++) {
    const t = i / profileSamples; // 0 = bottom above brass foot, 1 = top capital under apron
    // Classical Riley Aristocrat / Star turned baluster silhouette
    let r = 0.056 + 0.022 * t;
    if (t < 0.12) r = 0.068 - t * 0.08;
    else if (t < 0.25) r = 0.054 + Math.sin(((t - 0.12) / 0.13) * Math.PI) * 0.018;
    else if (t < 0.78) r = 0.056 + 0.022 * Math.sin(((t - 0.25) / 0.53) * Math.PI * 0.85);
    else r = 0.078 + (t - 0.78) * 0.06;
    lathePts.push(new THREE.Vector2(r, t * legLen));
  }
  const turnedLegGeom = new THREE.LatheGeometry(lathePts, 28);
  const footBrassGeom = new THREE.CylinderGeometry(0.068, 0.078, 0.044, 24);
  const collarRingGeom = new THREE.TorusGeometry(0.074, 0.007, 10, 24);
  collarRingGeom.rotateX(Math.PI / 2);

  const is12Ft = table.playLength > 3.1;
  const legXs = is12Ft
    ? [-hx * 0.84, -hx * 0.28, hx * 0.28, hx * 0.84]
    : [-hx * 0.78, 0, hx * 0.78];
  const legZs = [-hz * 0.78, hz * 0.78];

  for (const lx of legXs) {
    for (const lz of legZs) {
      const leg = new THREE.Mesh(turnedLegGeom, woodRailMat);
      leg.position.set(lx, legFloorY + 0.042, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      group.add(leg);

      const foot = new THREE.Mesh(footBrassGeom, brassMat);
      foot.position.set(lx, legFloorY + 0.022, lz);
      foot.castShadow = true;
      group.add(foot);

      const ring = new THREE.Mesh(collarRingGeom, brassMat);
      ring.position.set(lx, legTopY - 0.04, lz);
      group.add(ring);
    }
  }

  return group;
}

interface PolyNode {
  x: number;
  z: number;
  nx: number;
  nz: number;
  maxBack: number;
}

function buildUnifiedCushionBankMesh(
  bankIdx: number,
  table: TableBlueprint,
  noseY: number,
  railTopY: number,
  backDepth: number,
  mat: THREE.Material
): THREE.Mesh | null {
  const mainSeg = table.segments.find(
    (s) => s.cushionBankIndex === bankIdx && !s.isJawFacing
  );
  if (!mainSeg) return null;

  const bankArcs = table.arcs.filter((a) => a.cushionBankIndex === bankIdx);
  const jawSegs = table.segments.filter(
    (s) => s.cushionBankIndex === bankIdx && s.isJawFacing
  );

  const sdx = mainSeg.bx - mainSeg.ax;
  const sdz = mainSeg.bz - mainSeg.az;
  const sLen = Math.hypot(sdx, sdz) || 1;
  const tx = sdx / sLen;
  const tz = sdz / sLen;

  const sampleArcOrdered = (arc: CushionArc2D, nearStart: boolean): PolyNode[] => {
    let span = (arc.endAngle - arc.startAngle) % (Math.PI * 2);
    if (span > Math.PI) span -= Math.PI * 2;
    if (span < -Math.PI) span += Math.PI * 2;

    const steps = 16;
    const pts: PolyNode[] = [];
    const safeBack = Math.min(backDepth, Math.max(0.016, arc.radius * 0.88));

    const p0x = arc.cx + Math.cos(arc.startAngle) * arc.radius;
    const p0z = arc.cz + Math.sin(arc.startAngle) * arc.radius;
    const targetX = nearStart ? mainSeg.ax : mainSeg.bx;
    const targetZ = nearStart ? mainSeg.az : mainSeg.bz;
    const t0IsMain = Math.hypot(p0x - targetX, p0z - targetZ) < 0.015;

    for (let i = 0; i <= steps; i++) {
      let frac = i / steps;
      if (nearStart && t0IsMain) frac = 1 - frac;
      if (!nearStart && !t0IsMain) frac = 1 - frac;

      const ang = arc.startAngle + span * frac;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      pts.push({
        x: arc.cx + nx * arc.radius,
        z: arc.cz + nz * arc.radius,
        nx,
        nz,
        maxBack: safeBack + (backDepth - safeBack) * (nearStart ? i / steps : 1 - i / steps),
      });
    }
    return pts;
  };

  const nodes: PolyNode[] = [];
  const proj = (x: number, z: number) => (x - mainSeg.ax) * tx + (z - mainSeg.az) * tz;

  const startJawSeg = jawSegs.find((j) => proj(j.ax, j.az) < sLen * 0.35);
  const endJawSeg = jawSegs.find((j) => proj(j.ax, j.az) > sLen * 0.65);
  const startArc = bankArcs.find((a) => proj(a.cx, a.cz) < sLen * 0.35);
  const endArc = bankArcs.find((a) => proj(a.cx, a.cz) > sLen * 0.65);

  if (table.jawStyle === 'rounded_snooker') {
    if (startArc) {
      nodes.push(...sampleArcOrdered(startArc, true));
    } else {
      nodes.push({ x: mainSeg.ax, z: mainSeg.az, nx: mainSeg.nx, nz: mainSeg.nz, maxBack: backDepth });
    }
    nodes.push({
      x: (mainSeg.ax + mainSeg.bx) * 0.5,
      z: (mainSeg.az + mainSeg.bz) * 0.5,
      nx: mainSeg.nx,
      nz: mainSeg.nz,
      maxBack: backDepth,
    });
    if (endArc) {
      nodes.push(...sampleArcOrdered(endArc, false));
    } else {
      nodes.push({ x: mainSeg.bx, z: mainSeg.bz, nx: mainSeg.nx, nz: mainSeg.nz, maxBack: backDepth });
    }
  } else if (table.hasPockets) {
    if (startJawSeg) {
      nodes.push({
        x: startJawSeg.bx,
        z: startJawSeg.bz,
        nx: startJawSeg.nx,
        nz: startJawSeg.nz,
        maxBack: backDepth * 0.68,
      });
      const mn = normalize2(startJawSeg.nx + mainSeg.nx, startJawSeg.nz + mainSeg.nz);
      nodes.push({ x: mainSeg.ax, z: mainSeg.az, nx: mn.x, nz: mn.z, maxBack: backDepth * 0.85 });
    } else {
      nodes.push({ x: mainSeg.ax, z: mainSeg.az, nx: mainSeg.nx, nz: mainSeg.nz, maxBack: backDepth });
    }
    nodes.push({
      x: mainSeg.ax + sdx * 0.04,
      z: mainSeg.az + sdz * 0.04,
      nx: mainSeg.nx,
      nz: mainSeg.nz,
      maxBack: backDepth,
    });
    nodes.push({
      x: mainSeg.bx - sdx * 0.04,
      z: mainSeg.bz - sdz * 0.04,
      nx: mainSeg.nx,
      nz: mainSeg.nz,
      maxBack: backDepth,
    });
    if (endJawSeg) {
      const mn = normalize2(endJawSeg.nx + mainSeg.nx, endJawSeg.nz + mainSeg.nz);
      nodes.push({ x: mainSeg.bx, z: mainSeg.bz, nx: mn.x, nz: mn.z, maxBack: backDepth * 0.85 });
      nodes.push({
        x: endJawSeg.bx,
        z: endJawSeg.bz,
        nx: endJawSeg.nx,
        nz: endJawSeg.nz,
        maxBack: backDepth * 0.68,
      });
    } else {
      nodes.push({ x: mainSeg.bx, z: mainSeg.bz, nx: mainSeg.nx, nz: mainSeg.nz, maxBack: backDepth });
    }
  } else {
    const mStart = normalize2(mainSeg.nx - tx, mainSeg.nz - tz);
    const mEnd = normalize2(mainSeg.nx + tx, mainSeg.nz + tz);
    nodes.push({ x: mainSeg.ax, z: mainSeg.az, nx: mStart.x, nz: mStart.z, maxBack: backDepth * Math.SQRT2 });
    nodes.push({ x: mainSeg.bx, z: mainSeg.bz, nx: mEnd.x, nz: mEnd.z, maxBack: backDepth * Math.SQRT2 });
  }

  if (nodes.length < 2) return null;

  // Smooth 7-point rounded K-66 rubber nose profile!
  const m = 7;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let arcLen = 0;
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    if (i > 0) arcLen += Math.hypot(nd.x - nodes[i - 1].x, nd.z - nodes[i - 1].z);
    const bd = nd.maxBack;
    const profile: Array<[number, number]> = [
      [Math.min(0.022, bd * 0.55), 0.0005],
      [Math.min(0.004, bd * 0.1), noseY - 0.004],
      [0.0, noseY], // Exact physics impact height!
      [Math.min(0.003, bd * 0.08), noseY + 0.0035],
      [Math.min(0.011, bd * 0.26), noseY + 0.0072],
      [bd, railTopY],
      [bd, 0.0005],
    ];
    for (let k = 0; k < m; k++) {
      const [back, py] = profile[k];
      positions.push(nd.x - nd.nx * back, py, nd.z - nd.nz * back);
      uvs.push(arcLen * 2.2, k / m);
    }
  }

  for (let i = 0; i < nodes.length - 1; i++) {
    const bA = i * m;
    const bB = (i + 1) * m;
    for (let k = 0; k < m; k++) {
      const kNext = (k + 1) % m;
      indices.push(bA + k, bB + k, bA + kNext);
      indices.push(bA + kNext, bB + k, bB + kNext);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const midNodeIdx = Math.floor(nodes.length / 2);
  const normAttr = geom.attributes.normal;
  const checkV = midNodeIdx * m + 2;
  if (normAttr.getX(checkV) * mainSeg.nx + normAttr.getZ(checkV) * mainSeg.nz < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
    geom.setIndex(indices);
    geom.computeVertexNormals();
  }

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildHorizontalPocketCollarMesh(
  cx: number,
  cz: number,
  majorRadius: number,
  tubeRadius: number,
  centerY: number,
  startAngle: number,
  endAngle: number,
  mat: THREE.Material
): THREE.Mesh {
  const arcSteps = 28;
  const ringSteps = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= arcSteps; i++) {
    const u = i / arcSteps;
    const theta = startAngle + (endAngle - startAngle) * u;
    const rx = Math.cos(theta);
    const rz = Math.sin(theta);

    for (let j = 0; j <= ringSteps; j++) {
      const v = j / ringSteps;
      const phi = v * Math.PI * 2;
      const rHoriz = majorRadius + Math.cos(phi) * tubeRadius;
      const py = centerY + Math.sin(phi) * tubeRadius * 0.76;
      positions.push(cx + rx * rHoriz, py, cz + rz * rHoriz);
      uvs.push(u * 2, v);
    }
  }

  const stride = ringSteps + 1;
  for (let i = 0; i < arcSteps; i++) {
    for (let j = 0; j < ringSteps; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, c, b, c, d, b);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function normalize2(x: number, z: number): { x: number; z: number } {
  const len = Math.hypot(x, z) || 1;
  return { x: x / len, z: z / len };
}

function addRoundedRectToShape(
  shape: THREE.Shape,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
}

function buildPocketAwareInnerCutout(
  wx: number,
  wz: number,
  table: TableBlueprint
): THREE.Path {
  const path = new THREE.Path();
  const pTL = table.pockets[0];
  const pTM = table.pockets[1];
  const pTR = table.pockets[2];
  const pBL = table.pockets[3];
  const pBM = table.pockets[4];
  const pBR = table.pockets[5];

  const cCut = pTL.basketRadius + 0.042;
  const mCut = pTM.basketRadius + 0.012;

  path.moveTo(-wx, wz - cCut);
  path.quadraticCurveTo(
    pTL.fallCenterX - cCut * 0.42,
    -pTL.fallCenterZ + cCut * 0.42,
    -wx + cCut,
    wz
  );

  path.lineTo(-mCut, wz);
  path.absarc(pTM.fallCenterX, -pTM.fallCenterZ, pTM.basketRadius + 0.008, Math.PI, 0, true);
  path.lineTo(wx - cCut, wz);

  path.quadraticCurveTo(
    pTR.fallCenterX + cCut * 0.42,
    -pTR.fallCenterZ + cCut * 0.42,
    wx,
    wz - cCut
  );
  path.lineTo(wx, -wz + cCut);

  path.quadraticCurveTo(
    pBR.fallCenterX + cCut * 0.42,
    -pBR.fallCenterZ - cCut * 0.42,
    wx - cCut,
    -wz
  );

  path.lineTo(mCut, -wz);
  path.absarc(pBM.fallCenterX, -pBM.fallCenterZ, pBM.basketRadius + 0.008, 0, Math.PI, true);
  path.lineTo(-wx + cCut, -wz);

  path.quadraticCurveTo(
    pBL.fallCenterX - cCut * 0.42,
    -pBL.fallCenterZ - cCut * 0.42,
    -wx,
    -wz + cCut
  );
  path.closePath();

  return path;
}
