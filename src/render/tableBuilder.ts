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
 * the 2000Hz physics TableBlueprint (punched 3D circular pocket slate cutouts,
 * exact K-66/L-77 undercut cushion profile along every straight rail and rounded jaw arc,
 * polished hardwood rail frame, diamond sights, brass/chrome pocket plates, and tournament legs).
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
  const R = table.ballDiameter * 0.5;
  const noseY = table.cushionNoseHeightRatio * table.ballDiameter;
  const railTopY = noseY + 0.012;

  const clothHex = CLOTH_COLORS[clothColor].mainHex;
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
    roughness: 0.87,
    metalness: 0.0,
  });

  const cushionClothMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(railClothHex),
    bumpMap: bumpTex,
    bumpScale: 0.001,
    roughness: 0.82,
    metalness: 0.0,
  });

  const isModern = discipline === 'carom3' || discipline === 'carom1' || discipline === 'american9';
  const woodStyle = discipline === 'snooker15' || discipline === 'snooker6' ? 'walnut' : isModern ? 'ebony' : 'rosewood';
  const woodTex = ProceduralTextureFactory.getWoodOrCarbonTexture(woodStyle);
  woodTex.repeat.set(3, 1);

  const woodRailMat = new THREE.MeshPhysicalMaterial({
    map: woodTex,
    roughness: 0.24,
    metalness: 0.04,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: isModern ? 0xd5dce4 : 0xd2a84e, // Brushed chrome on modern Pool/Carom, warm brass on Snooker/Heyball/Pyramid
    roughness: 0.26,
    metalness: 0.86,
  });

  const pocketLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x1a1715,
    roughness: 0.68,
    metalness: 0.08,
  });

  const pocketInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x090a0c,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });

  // 1. PUNCHED 3D SLATE PLAYING SURFACE (with real circular holes at all 6 pocket fall cutouts!)
  const slateMargin = table.hasPockets ? 0.095 : 0.045;
  const sx = hx + slateMargin;
  const sz = hz + slateMargin;

  // Define shape in (worldX, -worldZ) so rotation.x = -PI/2 maps directly to (worldX, 0, worldZ)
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
  // Normalize UVs strictly onto [-hx, +hx] x [-hz, +hz] so Baulk/D-zone/Spots align to 0.1 mm!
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

  // Under-slate stone backing plate (also punched with pocket holes so drop cups aren't blocked)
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

  // 2. EXACT PHYSICS-MATCHED 3D CUSHIONS & ROUNDED/ANGLED JAWS
  const cushionDepthBack = 0.046;
  for (const seg of table.segments) {
    const mesh = buildStraightCushionMesh(seg, noseY, railTopY, cushionDepthBack, cushionClothMat);
    group.add(mesh);
  }
  for (const arc of table.arcs) {
    const mesh = buildArcCushionMesh(arc, noseY, railTopY, cushionDepthBack, cushionClothMat);
    group.add(mesh);
  }

  // 3. POLISHED HARDWOOD OUTER RAIL CAP FRAME (with circular cutouts around pocket baskets)
  const woodInnerX = hx + cushionDepthBack - 0.003;
  const woodInnerZ = hz + cushionDepthBack - 0.003;
  const railWidth = 0.125;
  const woodOuterX = hx + cushionDepthBack + railWidth;
  const woodOuterZ = hz + cushionDepthBack + railWidth;

  const railCapShape = new THREE.Shape();
  // Rounded outer corners of billiard table frame
  const outerCornerR = 0.095;
  addRoundedRectToShape(railCapShape, -woodOuterX, -woodOuterZ, woodOuterX * 2, woodOuterZ * 2, outerCornerR);

  // Cut out inner playing + pocket opening contour
  if (!table.hasPockets) {
    const innerHole = new THREE.Path();
    innerHole.moveTo(-woodInnerX, -woodInnerZ);
    innerHole.lineTo(-woodInnerX, woodInnerZ);
    innerHole.lineTo(woodInnerX, woodInnerZ);
    innerHole.lineTo(woodInnerX, -woodInnerZ);
    innerHole.closePath();
    railCapShape.holes.push(innerHole);
  } else {
    const innerHole = buildPocketAwareInnerCutout(woodInnerX, woodInnerZ, table);
    railCapShape.holes.push(innerHole);
  }

  const railExtrude = new THREE.ExtrudeGeometry(railCapShape, {
    depth: railTopY + 0.052,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 3,
    curveSegments: 32,
  });
  // Normalize wood UVs
  const rPos = railExtrude.attributes.position;
  const rUv = new Float32Array(rPos.count * 2);
  for (let i = 0; i < rPos.count; i++) {
    rUv[i * 2] = rPos.getX(i) * 1.4;
    rUv[i * 2 + 1] = rPos.getY(i) * 1.4;
  }
  railExtrude.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));

  const railFrameMesh = new THREE.Mesh(railExtrude, woodRailMat);
  railFrameMesh.rotation.x = -Math.PI / 2;
  railFrameMesh.position.y = -0.048;
  railFrameMesh.castShadow = true;
  railFrameMesh.receiveShadow = true;
  group.add(railFrameMesh);

  // 4. INLAID DIAMOND SIGHTS (颗星钻石刻度系统: 8 divisions along length, 4 along width!)
  const sightY = railTopY + 0.0068;
  const sightOffsetX = hx + cushionDepthBack + railWidth * 0.42;
  const sightOffsetZ = hz + cushionDepthBack + railWidth * 0.42;
  const diamondMat = new THREE.MeshStandardMaterial({
    color: 0xf4efe2,
    roughness: 0.2,
    metalness: 0.35,
  });
  const diamondGeom = new THREE.OctahedronGeometry(0.0065, 0);
  diamondGeom.scale(1, 0.15, 0.65);

  // Long rails: k = -3, -2, -1, (0 if pocketless carom!), +1, +2, +3 at k * (playLength / 8)
  for (let k = -3; k <= 3; k++) {
    if (k === 0 && table.hasPockets) continue;
    const dx = (k * table.playLength) / 8;
    for (const szSign of [-1, 1]) {
      const d = new THREE.Mesh(diamondGeom, diamondMat);
      d.position.set(dx, sightY, szSign * sightOffsetZ);
      group.add(d);
    }
  }
  // Short rails: k = -1, 0, +1 at k * (playWidth / 4)
  for (let k = -1; k <= 1; k++) {
    const dz = (k * table.playWidth) / 4;
    for (const sxSign of [-1, 1]) {
      const d = new THREE.Mesh(diamondGeom, diamondMat);
      d.rotation.y = Math.PI / 2;
      d.position.set(sxSign * sightOffsetX, sightY, dz);
      group.add(d);
    }
  }

  // 5. 3D RECESSED POCKET CUPS, BRASS/CHROME POCKET IRONS & LEATHER GULLY BASKETS
  if (table.hasPockets) {
    for (const p of table.pockets) {
      const cupDepth = 0.165;
      const cupGeom = new THREE.CylinderGeometry(
        p.basketRadius,
        p.basketRadius * 0.86,
        cupDepth,
        28,
        1,
        true
      );
      const cupMesh = new THREE.Mesh(cupGeom, pocketInteriorMat);
      cupMesh.position.set(p.fallCenterX, -cupDepth * 0.5 + 0.008, p.fallCenterZ);
      group.add(cupMesh);

      // Pocket bottom leather pad
      const padGeom = new THREE.CircleGeometry(p.basketRadius * 0.86, 24);
      const padMesh = new THREE.Mesh(padGeom, pocketLeatherMat);
      padMesh.rotation.x = -Math.PI / 2;
      padMesh.position.set(p.fallCenterX, -cupDepth + 0.009, p.fallCenterZ);
      group.add(padMesh);

      // Curved Brass / Chrome Pocket Iron Collar wrapping the outer half of the pocket
      const outwardAngle = p.isMiddle
        ? Math.atan2(p.fallCenterZ, 0)
        : Math.atan2(p.fallCenterZ, p.fallCenterX);
      const arcSpan = p.isMiddle ? Math.PI * 1.02 : Math.PI * 1.18;
      const collarRing = new THREE.TorusGeometry(
        p.basketRadius + 0.011,
        0.014,
        12,
        28,
        arcSpan
      );
      const collarMesh = new THREE.Mesh(collarRing, brassMat);
      collarMesh.rotation.x = Math.PI / 2;
      collarMesh.rotation.z = outwardAngle - arcSpan * 0.5;
      collarMesh.position.set(p.fallCenterX, railTopY + 0.004, p.fallCenterZ);
      collarMesh.castShadow = true;
      group.add(collarMesh);

      // Leather drop shield beneath brass collar
      const leatherHoodGeom = new THREE.CylinderGeometry(
        p.basketRadius + 0.014,
        p.basketRadius + 0.006,
        0.055,
        24,
        1,
        true,
        -outwardAngle + Math.PI * 0.5 - arcSpan * 0.5,
        arcSpan
      );
      const hoodMesh = new THREE.Mesh(leatherHoodGeom, pocketLeatherMat);
      hoodMesh.position.set(p.fallCenterX, railTopY - 0.022, p.fallCenterZ);
      group.add(hoodMesh);
    }
  }

  // 6. APRON CABINET SKIRT & TOURNAMENT PEDESTAL LEGS (down to y = -table.slateHeight)
  const apronHeight = 0.16;
  const apronGeom = new THREE.BoxGeometry(
    woodOuterX * 2 - 0.08,
    apronHeight,
    woodOuterZ * 2 - 0.08
  );
  const apronMesh = new THREE.Mesh(apronGeom, woodRailMat);
  apronMesh.position.y = -0.048 - apronHeight * 0.5;
  apronMesh.castShadow = true;
  group.add(apronMesh);

  // Brass brand nameplate on head & foot aprons
  const plateGeom = new THREE.BoxGeometry(0.006, 0.032, 0.22);
  for (const sxSign of [-1, 1]) {
    const plate = new THREE.Mesh(plateGeom, brassMat);
    plate.position.set(sxSign * (woodOuterX - 0.038), -0.12, 0);
    group.add(plate);
  }

  // Turned / Pedestal Legs (8 legs on 12ft Snooker/Pyramid tables, 6/4 sturdy pedestals on 9ft/10ft)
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

  // Ensure R unused warning clean while documenting scale
  void R;

  return group;
}

/**
 * Builds an exact 3D K-66/L-77 undercut cushion prism along a straight 2D physics segment.
 */
function buildStraightCushionMesh(
  seg: CushionSegment2D,
  noseY: number,
  railTopY: number,
  backDepth: number,
  mat: THREE.Material
): THREE.Mesh {
  // Cross-section points in (backOffset >= 0 along -normal, heightY):
  // 0: Slate base under nose (back 0.022m, y = 0.0005)
  // 1: Nose tip (back 0.0m, y = noseY) -> exact physics collision line!
  // 2: Upper nose shoulder (back 0.008m, y = noseY + 0.006)
  // 3: Rail cap junction (back backDepth, y = railTopY)
  // 4: Back base on slate (back backDepth, y = 0.0005)
  const profile: Array<[number, number]> = [
    [0.022, 0.0005],
    [0.0, noseY],
    [0.007, noseY + 0.006],
    [backDepth, railTopY],
    [backDepth, 0.0005],
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segLen = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);

  for (let end = 0; end < 2; end++) {
    const px = end === 0 ? seg.ax : seg.bx;
    const pz = end === 0 ? seg.az : seg.bz;
    for (let k = 0; k < profile.length; k++) {
      const [back, py] = profile[k];
      positions.push(px - seg.nx * back, py, pz - seg.nz * back);
      uvs.push(end * segLen * 2, k * 0.25);
    }
  }

  const m = profile.length;
  for (let k = 0; k < m; k++) {
    const kNext = (k + 1) % m;
    const a0 = k;
    const a1 = kNext;
    const b0 = m + k;
    const b1 = m + kNext;
    indices.push(a0, b0, a1, a1, b0, b1);
  }
  // End caps
  indices.push(0, 1, 2, 0, 2, 3, 0, 3, 4);
  indices.push(m, m + 2, m + 1, m, m + 3, m + 2, m, m + 4, m + 3);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  // Fix winding if segment direction inverted triangle outward normal
  const posAttr = geom.attributes.position;
  const normAttr = geom.attributes.normal;
  // Vertex 1 is the nose tip; its normal should point roughly along (+seg.nx, 0, +seg.nz)
  if (normAttr.getX(1) * seg.nx + normAttr.getZ(1) * seg.nz < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
    geom.setIndex(indices);
    geom.computeVertexNormals();
  }
  void posAttr;

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Sweeps the exact K-66/L-77 cushion profile around a rounded jaw knuckle arc (`CushionArc2D`).
 */
function buildArcCushionMesh(
  arc: CushionArc2D,
  noseY: number,
  railTopY: number,
  backDepth: number,
  mat: THREE.Material
): THREE.Mesh {
  const clampDepth = Math.min(backDepth, arc.radius * 0.92);
  const profile: Array<[number, number]> = [
    [Math.min(0.018, arc.radius * 0.6), 0.0005],
    [0.0, noseY],
    [Math.min(0.006, arc.radius * 0.25), noseY + 0.006],
    [clampDepth, railTopY],
    [clampDepth, 0.0005],
  ];

  // Shortest directed angular sweep from startAngle to endAngle
  let span = (arc.endAngle - arc.startAngle) % (Math.PI * 2);
  if (span > Math.PI) span -= Math.PI * 2;
  if (span < -Math.PI) span += Math.PI * 2;

  const steps = 14;
  const m = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const theta = arc.startAngle + span * t;
    const nx = Math.cos(theta);
    const nz = Math.sin(theta);

    for (let k = 0; k < m; k++) {
      const [back, py] = profile[k];
      const r = arc.radius - back;
      positions.push(arc.cx + nx * r, py, arc.cz + nz * r);
      uvs.push(t, k * 0.25);
    }
  }

  for (let s = 0; s < steps; s++) {
    const baseA = s * m;
    const baseB = (s + 1) * m;
    for (let k = 0; k < m; k++) {
      const kNext = (k + 1) % m;
      indices.push(baseA + k, baseB + k, baseA + kNext);
      indices.push(baseA + kNext, baseB + k, baseB + kNext);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const normAttr = geom.attributes.normal;
  const testNx = Math.cos(arc.startAngle + span * 0.5);
  const testNz = Math.sin(arc.startAngle + span * 0.5);
  const midIdx = Math.floor(steps / 2) * m + 1;
  if (normAttr.getX(midIdx) * testNx + normAttr.getZ(midIdx) * testNz < 0) {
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

/**
 * Traces the inner wood rail cutout path in (worldX, -worldZ) including scalloped pocket bays
 * so the wooden rail never covers any of the 6 circular pocket baskets.
 */
function buildPocketAwareInnerCutout(
  wx: number,
  wz: number,
  table: TableBlueprint
): THREE.Path {
  const path = new THREE.Path();
  // Recall Shape coords: X = worldX, Y = -worldZ!
  // Pocket indices: 0=TL(-x,-z -> Y=+wz), 1=TM(0,-z -> Y=+wz), 2=TR(+x,-z -> Y=+wz),
  //                 5=BR(+x,+z -> Y=-wz), 4=BM(0,+z -> Y=-wz), 3=BL(-x,+z -> Y=-wz)
  const pTL = table.pockets[0];
  const pTM = table.pockets[1];
  const pTR = table.pockets[2];
  const pBL = table.pockets[3];
  const pBM = table.pockets[4];
  const pBR = table.pockets[5];

  const cCut = pTL.basketRadius + 0.045;
  const mCut = pTM.basketRadius + 0.015;

  // Trace clockwise in (X, Y=-Z) so hole winding is opposite to CCW outer rect:
  // Start on left edge below TL corner: (-wx, +wz - cCut) -> TL bay -> top edge (+Y) -> TM bay -> TR bay -> right edge -> BR -> BM -> BL -> close
  path.moveTo(-wx, wz - cCut);
  path.quadraticCurveTo(pTL.fallCenterX - cCut * 0.45, -pTL.fallCenterZ + cCut * 0.45, -wx + cCut, wz);

  path.lineTo(-mCut, wz);
  path.absarc(pTM.fallCenterX, -pTM.fallCenterZ, pTM.basketRadius + 0.008, Math.PI, 0, true);
  path.lineTo(wx - cCut, wz);

  path.quadraticCurveTo(pTR.fallCenterX + cCut * 0.45, -pTR.fallCenterZ + cCut * 0.45, wx, wz - cCut);
  path.lineTo(wx, -wz + cCut);

  path.quadraticCurveTo(pBR.fallCenterX + cCut * 0.45, -pBR.fallCenterZ - cCut * 0.45, wx - cCut, -wz);

  path.lineTo(mCut, -wz);
  path.absarc(pBM.fallCenterX, -pBM.fallCenterZ, pBM.basketRadius + 0.008, 0, Math.PI, true);
  path.lineTo(-wx + cCut, -wz);

  path.quadraticCurveTo(pBL.fallCenterX - cCut * 0.45, -pBL.fallCenterZ - cCut * 0.45, -wx, -wz + cCut);
  path.closePath();

  return path;
}
