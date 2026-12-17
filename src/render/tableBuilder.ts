import * as THREE from 'three';
import { CLOTH_COLORS } from '../core/equipment';
import {
  ClothColorPreset,
  CushionArc2D,
  CushionSegment2D,
  DisciplineId,
  TableBlueprint,
} from '../core/types';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * Constructs a high-detail 3D PBR Billiard Table mesh strictly synchronized with
 * the 2000Hz physics TableBlueprint:
 * - Punched 3D circular pocket slate cutouts
 * - Continuous, crease-free K-66/L-77 cushion bank upholstery (welded arc -> rail -> arc per bank)
 * - Exact horizontally aligned brass/chrome pocket irons hugging every corner & middle pocket
 * - Polished hardwood rail cap with planar grain UVs, diamond sights, apron & turned legs.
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

  const railClothHex = CLOTH_COLORS[clothColor].railHex;

  const bumpTex = ProceduralTextureFactory.getClothMicroBumpTexture();
  const slateClothTex = ProceduralTextureFactory.createTableClothTexture(
    table,
    clothColor,
    discipline
  );

  const slateMat = new THREE.MeshStandardMaterial({
    map: slateClothTex,
    bumpMap: bumpTex,
    bumpScale: 0.0012,
    roughness: 0.85,
    metalness: 0.0,
  });

  const cushionClothMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(railClothHex),
    bumpMap: bumpTex,
    bumpScale: 0.0009,
    roughness: 0.8,
    metalness: 0.0,
  });

  const isModern =
    discipline === 'carom3' || discipline === 'carom1' || discipline === 'american9';
  const woodStyle =
    discipline === 'snooker15' || discipline === 'snooker6'
      ? 'walnut'
      : isModern
        ? 'ebony'
        : 'rosewood';
  const woodTex = ProceduralTextureFactory.getWoodOrCarbonTexture(woodStyle);
  woodTex.repeat.set(2.5, 2.5);

  const woodRailMat = new THREE.MeshPhysicalMaterial({
    map: woodTex,
    roughness: 0.24,
    metalness: 0.04,
    clearcoat: 0.68,
    clearcoatRoughness: 0.15,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: isModern ? 0xd8dfe8 : 0xd6ac52,
    roughness: 0.24,
    metalness: 0.88,
  });

  const pocketLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x1c1816,
    roughness: 0.64,
    metalness: 0.08,
  });

  const pocketInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x090b0e,
    roughness: 0.95,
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

  const slateGeom = new THREE.ShapeGeometry(slateShape, 40);
  const posAttr = slateGeom.attributes.position;
  const uvArr = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i);
    const wz = -posAttr.getY(i);
    uvArr[i * 2] = (wx + hx) / table.playLength;
    uvArr[i * 2 + 1] = 1 - (wz + hz) / table.playWidth;
  }
  slateGeom.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));

  const slateMesh = new THREE.Mesh(slateGeom, slateMat);
  slateMesh.rotation.x = -Math.PI / 2;
  slateMesh.receiveShadow = true;
  group.add(slateMesh);

  const underSlateGeom = new THREE.ExtrudeGeometry(slateShape, {
    depth: 0.045,
    bevelEnabled: false,
    curveSegments: 28,
  });
  const underSlateMesh = new THREE.Mesh(
    underSlateGeom,
    new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.9 })
  );
  underSlateMesh.rotation.x = -Math.PI / 2;
  underSlateMesh.position.y = -0.0455;
  group.add(underSlateMesh);

  // 2. CONTINUOUS WELDED 3D CUSHION BANKS (Zero Pinching / Zero Internal End-Cap Artifacts!)
  const cushionDepthBack = 0.044;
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

  // 3. POLISHED HARDWOOD OUTER RAIL CAP FRAME
  const woodInnerX = hx + cushionDepthBack - 0.002;
  const woodInnerZ = hz + cushionDepthBack - 0.002;
  const railWidth = 0.126;
  const woodOuterX = hx + cushionDepthBack + railWidth;
  const woodOuterZ = hz + cushionDepthBack + railWidth;

  const railCapShape = new THREE.Shape();
  addRoundedRectToShape(
    railCapShape,
    -woodOuterX,
    -woodOuterZ,
    woodOuterX * 2,
    woodOuterZ * 2,
    0.098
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
    depth: railTopY + 0.052,
    bevelEnabled: true,
    bevelThickness: 0.0055,
    bevelSize: 0.0055,
    bevelSegments: 3,
    curveSegments: 36,
  });
  // Triplanar-style UV projection so top & side bevels have clean un-stretched wood grain!
  const rPos = railExtrude.attributes.position;
  const rNorm = railExtrude.attributes.normal;
  const rUv = new Float32Array(rPos.count * 2);
  for (let i = 0; i < rPos.count; i++) {
    const px = rPos.getX(i);
    const py = rPos.getY(i);
    const pz = rPos.getZ(i);
    const nz = Math.abs(rNorm.getZ(i));
    if (nz > 0.5) {
      rUv[i * 2] = px * 0.9;
      rUv[i * 2 + 1] = py * 0.9;
    } else {
      rUv[i * 2] = (px + py) * 0.9;
      rUv[i * 2 + 1] = pz * 1.8;
    }
  }
  railExtrude.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));

  const railFrameMesh = new THREE.Mesh(railExtrude, woodRailMat);
  railFrameMesh.rotation.x = -Math.PI / 2;
  railFrameMesh.position.y = -0.048;
  railFrameMesh.castShadow = true;
  railFrameMesh.receiveShadow = true;
  group.add(railFrameMesh);

  // 4. INLAID DIAMOND SIGHTS (颗星钻石刻度)
  const sightY = railTopY + 0.0062;
  const sightOffsetX = hx + cushionDepthBack + railWidth * 0.43;
  const sightOffsetZ = hz + cushionDepthBack + railWidth * 0.43;
  const diamondMat = new THREE.MeshStandardMaterial({
    color: 0xf6f1e3,
    roughness: 0.2,
    metalness: 0.35,
  });
  const diamondGeom = new THREE.OctahedronGeometry(0.0065, 0);
  diamondGeom.scale(1, 0.15, 0.65);

  for (let k = -3; k <= 3; k++) {
    if (k === 0 && table.hasPockets) continue;
    const dx = (k * table.playLength) / 8;
    for (const szSign of [-1, 1]) {
      const d = new THREE.Mesh(diamondGeom, diamondMat);
      d.position.set(dx, sightY, szSign * sightOffsetZ);
      group.add(d);
    }
  }
  for (let k = -1; k <= 1; k++) {
    const dz = (k * table.playWidth) / 4;
    for (const sxSign of [-1, 1]) {
      const d = new THREE.Mesh(diamondGeom, diamondMat);
      d.rotation.y = Math.PI / 2;
      d.position.set(sxSign * sightOffsetX, sightY, dz);
      group.add(d);
    }
  }

  // 5. 3D RECESSED POCKET CUPS & EXACT HORIZONTALLY SWEPT BRASS/CHROME POCKET IRONS
  if (table.hasPockets) {
    for (const p of table.pockets) {
      const cupDepth = 0.165;
      const cupGeom = new THREE.CylinderGeometry(
        p.basketRadius + 0.004,
        p.basketRadius * 0.86,
        cupDepth,
        28,
        1,
        true
      );
      const cupMesh = new THREE.Mesh(cupGeom, pocketInteriorMat);
      cupMesh.position.set(p.fallCenterX, -cupDepth * 0.5 + 0.01, p.fallCenterZ);
      group.add(cupMesh);

      const padGeom = new THREE.CircleGeometry(p.basketRadius * 0.86, 24);
      const padMesh = new THREE.Mesh(padGeom, pocketLeatherMat);
      padMesh.rotation.x = -Math.PI / 2;
      padMesh.position.set(p.fallCenterX, -cupDepth + 0.011, p.fallCenterZ);
      group.add(padMesh);

      // Exact XZ-plane U-shaped Brass/Chrome Pocket Iron Collar (zero Euler rotation skew!)
      const outwardAngle = p.isMiddle
        ? Math.atan2(p.fallCenterZ, 0)
        : Math.atan2(p.fallCenterZ, p.fallCenterX);
      const halfArc = p.isMiddle ? Math.PI * 0.52 : Math.PI * 0.62;

      const collarMesh = buildHorizontalPocketCollarMesh(
        p.fallCenterX,
        p.fallCenterZ,
        p.basketRadius + 0.012,
        0.015,
        railTopY + 0.0055,
        outwardAngle - halfArc,
        outwardAngle + halfArc,
        brassMat
      );
      group.add(collarMesh);
    }
  }

  // 6. APRON CABINET SKIRT & TOURNAMENT PEDESTAL LEGS
  const apronHeight = 0.16;
  const apronMesh = new THREE.Mesh(
    new THREE.BoxGeometry(woodOuterX * 2 - 0.08, apronHeight, woodOuterZ * 2 - 0.08),
    woodRailMat
  );
  apronMesh.position.y = -0.048 - apronHeight * 0.5;
  apronMesh.castShadow = true;
  group.add(apronMesh);

  const plateGeom = new THREE.BoxGeometry(0.006, 0.032, 0.22);
  for (const sxSign of [-1, 1]) {
    const plate = new THREE.Mesh(plateGeom, brassMat);
    plate.position.set(sxSign * (woodOuterX - 0.038), -0.12, 0);
    group.add(plate);
  }

  const legTopY = -0.048 - apronHeight;
  const legFloorY = -table.slateHeight;
  const legLen = Math.max(0.35, legTopY - legFloorY - 0.035);
  const is12Ft = table.playLength > 3.1;
  const legXs = is12Ft
    ? [-hx * 0.84, -hx * 0.28, hx * 0.28, hx * 0.84]
    : [-hx * 0.78, 0, hx * 0.78];
  const legZs = [-hz * 0.78, hz * 0.78];

  const legGeom = new THREE.CylinderGeometry(0.072, 0.056, legLen, 20);
  const footBrassGeom = new THREE.CylinderGeometry(0.064, 0.072, 0.038, 20);

  for (const lx of legXs) {
    for (const lz of legZs) {
      const leg = new THREE.Mesh(legGeom, woodRailMat);
      leg.position.set(lx, legTopY - legLen * 0.5, lz);
      leg.castShadow = true;
      group.add(leg);

      const foot = new THREE.Mesh(footBrassGeom, brassMat);
      foot.position.set(lx, legFloorY + 0.019, lz);
      group.add(foot);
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

/**
 * Welds each cushion bank (left jaw arc/facing -> straight main rail -> right jaw arc/facing)
 * into a single continuous C1 spline strip so pocket jaws have zero creases or pinching.
 */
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

  // Unit tangent along mainSeg from A -> B
  const sdx = mainSeg.bx - mainSeg.ax;
  const sdz = mainSeg.bz - mainSeg.az;
  const sLen = Math.hypot(sdx, sdz) || 1;
  const tx = sdx / sLen;
  const tz = sdz / sLen;

  const sampleArcOrdered = (arc: CushionArc2D, nearStart: boolean): PolyNode[] => {
    let span = (arc.endAngle - arc.startAngle) % (Math.PI * 2);
    if (span > Math.PI) span -= Math.PI * 2;
    if (span < -Math.PI) span += Math.PI * 2;

    const steps = 14;
    const pts: PolyNode[] = [];
    const safeBack = Math.min(backDepth, Math.max(0.016, arc.radius * 0.88));

    // Determine whether t=0 or t=1 touches mainSeg endpoint
    const p0x = arc.cx + Math.cos(arc.startAngle) * arc.radius;
    const p0z = arc.cz + Math.sin(arc.startAngle) * arc.radius;
    const targetX = nearStart ? mainSeg.ax : mainSeg.bx;
    const targetZ = nearStart ? mainSeg.az : mainSeg.bz;
    const t0IsMain = Math.hypot(p0x - targetX, p0z - targetZ) < 0.015;

    for (let i = 0; i <= steps; i++) {
      // If nearStart (before mainSeg.A), sweep from outer throat -> mainSeg.A;
      // If nearEnd (after mainSeg.B), sweep from mainSeg.B -> outer throat!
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

  // Find arc & throat facing attached near mainSeg.A vs mainSeg.B
  const proj = (x: number, z: number) => (x - mainSeg.ax) * tx + (z - mainSeg.az) * tz;

  const startJawSeg = jawSegs.find((j) => proj(j.ax, j.az) < sLen * 0.35);
  const endJawSeg = jawSegs.find((j) => proj(j.ax, j.az) > sLen * 0.65);
  const startArc = bankArcs.find((a) => proj(a.cx, a.cz) < sLen * 0.35);
  const endArc = bankArcs.find((a) => proj(a.cx, a.cz) > sLen * 0.65);

  if (table.jawStyle === 'rounded_snooker') {
    if (startArc) {
      nodes.push(...sampleArcOrdered(startArc, true));
    } else {
      nodes.push({
        x: mainSeg.ax,
        z: mainSeg.az,
        nx: mainSeg.nx,
        nz: mainSeg.nz,
        maxBack: backDepth,
      });
    }

    // Midpoints along main straight rail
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
      nodes.push({
        x: mainSeg.bx,
        z: mainSeg.bz,
        nx: mainSeg.nx,
        nz: mainSeg.nz,
        maxBack: backDepth,
      });
    }
  } else if (table.hasPockets) {
    // Angled straight-cut jaws (American Pool / Russian Pyramid): clean mitered 4-point contour!
    if (startJawSeg) {
      nodes.push({
        x: startJawSeg.bx,
        z: startJawSeg.bz,
        nx: startJawSeg.nx,
        nz: startJawSeg.nz,
        maxBack: backDepth * 0.68,
      });
      const mn = normalize2(startJawSeg.nx + mainSeg.nx, startJawSeg.nz + mainSeg.nz);
      nodes.push({
        x: mainSeg.ax,
        z: mainSeg.az,
        nx: mn.x,
        nz: mn.z,
        maxBack: backDepth * 0.85,
      });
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
      nodes.push({
        x: mainSeg.bx,
        z: mainSeg.bz,
        nx: mn.x,
        nz: mn.z,
        maxBack: backDepth * 0.85,
      });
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
    // Pocketless Carom: mitered 45 deg corners so all 4 rails meet seamlessly!
    const mStart = normalize2(mainSeg.nx - tx, mainSeg.nz - tz);
    const mEnd = normalize2(mainSeg.nx + tx, mainSeg.nz + tz);
    nodes.push({
      x: mainSeg.ax,
      z: mainSeg.az,
      nx: mStart.x,
      nz: mStart.z,
      maxBack: backDepth * Math.SQRT2,
    });
    nodes.push({
      x: mainSeg.bx,
      z: mainSeg.bz,
      nx: mEnd.x,
      nz: mEnd.z,
      maxBack: backDepth * Math.SQRT2,
    });
  }

  if (nodes.length < 2) return null;

  // Sweep 5-point K-66 profile along unified nodes
  const m = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let arcLen = 0;
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    if (i > 0) {
      arcLen += Math.hypot(nd.x - nodes[i - 1].x, nd.z - nodes[i - 1].z);
    }
    const bd = nd.maxBack;
    const profile: Array<[number, number]> = [
      [Math.min(0.02, bd * 0.52), 0.0005],
      [0.0, noseY],
      [Math.min(0.007, bd * 0.2), noseY + 0.006],
      [bd, railTopY],
      [bd, 0.0005],
    ];
    for (let k = 0; k < m; k++) {
      const [back, py] = profile[k];
      positions.push(nd.x - nd.nx * back, py, nd.z - nd.nz * back);
      uvs.push(arcLen * 2.0, k * 0.25);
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

  // Outer throat end caps only
  const lastBase = (nodes.length - 1) * m;
  indices.push(0, 1, 2, 0, 2, 3, 0, 3, 4);
  indices.push(lastBase, lastBase + 2, lastBase + 1, lastBase, lastBase + 3, lastBase + 2, lastBase, lastBase + 4, lastBase + 3);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  // Verify outward nose normal points into table (+mainSeg.nx, +mainSeg.nz)
  const midNodeIdx = Math.floor(nodes.length / 2);
  const normAttr = geom.attributes.normal;
  const checkV = midNodeIdx * m + 1;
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

/**
 * Generates a curved brass/chrome pocket iron tube directly in horizontal world XZ coordinates
 * from startAngle to endAngle around (cx, cz), guaranteeing 100% exact pocket symmetry!
 */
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
  const arcSteps = 26;
  const ringSteps = 12;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= arcSteps; i++) {
    const u = i / arcSteps;
    const theta = startAngle + (endAngle - startAngle) * u;
    const rx = Math.cos(theta);
    const rz = Math.sin(theta);

    for (let j = 0; j <= ringSteps; j++) {
      const phi = (j / ringSteps) * Math.PI * 2;
      const rHoriz = majorRadius + Math.cos(phi) * tubeRadius;
      const py = centerY + Math.sin(phi) * tubeRadius * 0.72;
      positions.push(cx + rx * rHoriz, py, cz + rz * rHoriz);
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
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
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

// Keep unused type import documented cleanly
export type { CushionSegment2D };
