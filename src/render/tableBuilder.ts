import * as THREE from 'three';
import { CLOTH_COLORS } from '../core/equipment';
import {
  ClothColorPreset,
  CushionArc2D,
  DisciplineId,
  TableBlueprint,
} from '../core/types';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * PureCue V3 Precision Multi-Part 3D Championship Billiard Table Modeler:
 * - Silky directional worsted wool baize (Strachan 6811 / Simonis 860 micro-twill normal + velvet sheen)
 * - Straight-grained cabinetmaker mahogany / dark-walnut / matte-ebony hardwood rails (zero corner knot distortion)
 * - Sculpted 3D die-cast champagne-gold / satin-chrome corner & side-pocket castings with hex bolts
 * - 3D multi-ring braided cord drop-pocket baskets + stitched leather shields + brass ball-catch gullies
 * - Recessed beveled molding apron panels + under-table 3D brass Cross-Rest (`十字架杆器`) on brass J-hooks
 * - Lathe-turned fluted mahogany / gold-accented tournament pedestal legs with machined leveling feet.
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

  const baizeNormal = ProceduralTextureFactory.getWorstedBaizeNormalTexture();
  const slateClothTex = ProceduralTextureFactory.createTableClothTexture(
    table,
    clothColor,
    discipline
  );

  const sheenTint = new THREE.Color(mainClothHex).lerp(new THREE.Color(0xffffff), 0.32);
  const slateMat = new THREE.MeshPhysicalMaterial({
    map: slateClothTex,
    normalMap: baizeNormal,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.87,
    metalness: 0.0,
    sheen: 0.38,
    sheenRoughness: 0.7,
    sheenColor: sheenTint,
    envMapIntensity: 0.4,
  });

  const cushionClothMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(railClothHex),
    normalMap: baizeNormal,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.66,
    sheenColor: sheenTint,
    envMapIntensity: 0.45,
  });

  const isModernChrome =
    discipline === 'carom3' || discipline === 'carom1' || discipline === 'american9';
  const woodTone = isModernChrome
    ? 'ebony_stain'
    : discipline.startsWith('snooker')
      ? 'mahogany'
      : 'dark_walnut';
  const fineWoodTex = ProceduralTextureFactory.getFineHardwoodTexture(woodTone);

  const woodRailMat = new THREE.MeshPhysicalMaterial({
    map: fineWoodTex,
    roughness: 0.28,
    metalness: 0.03,
    clearcoat: 0.68,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.95,
  });

  const darkTrimWoodMat = new THREE.MeshPhysicalMaterial({
    color: 0x181210,
    roughness: 0.42,
    clearcoat: 0.3,
  });

  const metalCastingMat = new THREE.MeshPhysicalMaterial({
    color: isModernChrome ? 0xd8dfe9 : 0xdcb258,
    roughness: 0.23,
    metalness: 0.91,
    clearcoat: 0.35,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.25,
  });

  const pocketLeatherMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x2d1e17),
    roughness: 0.52,
    metalness: 0.04,
    clearcoat: 0.22,
    clearcoatRoughness: 0.4,
  });

  const cordStrandMat = new THREE.MeshStandardMaterial({
    color: 0xcab58c,
    roughness: 0.82,
    metalness: 0.04,
  });

  const pocketInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x0a0c10,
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

  const slateMesh = new THREE.Mesh(slateGeom, slateMat);
  slateMesh.rotation.x = -Math.PI / 2;
  slateMesh.receiveShadow = true;
  group.add(slateMesh);

  const underSlateGeom = new THREE.ExtrudeGeometry(slateShape, {
    depth: 0.045,
    bevelEnabled: false,
    curveSegments: 32,
  });
  const underSlateMesh = new THREE.Mesh(
    underSlateGeom,
    new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.9 })
  );
  underSlateMesh.rotation.x = -Math.PI / 2;
  underSlateMesh.position.y = -0.0455;
  group.add(underSlateMesh);

  // 2. CONTINUOUS WELDED 3D K-66 CUSHION BANKS + DARK HARDWOOD FEATHERSTRIPS (`压布嵌条`)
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

    const mainSeg = table.segments.find((s) => s.cushionBankIndex === bankIdx && !s.isJawFacing);
    if (mainSeg) {
      const len = Math.hypot(mainSeg.bx - mainSeg.ax, mainSeg.bz - mainSeg.az);
      const midX = (mainSeg.ax + mainSeg.bx) * 0.5 - mainSeg.nx * (cushionDepthBack + 0.003);
      const midZ = (mainSeg.az + mainSeg.bz) * 0.5 - mainSeg.nz * (cushionDepthBack + 0.003);
      const isHorizX = Math.abs(mainSeg.nz) > 0.5;
      const fsGeom = isHorizX
        ? new THREE.BoxGeometry(len, 0.004, 0.007)
        : new THREE.BoxGeometry(0.007, 0.004, len);
      const fs = new THREE.Mesh(fsGeom, darkTrimWoodMat);
      fs.position.set(midX, railTopY + 0.0055, midZ);
      group.add(fs);
    }
  }

  // 3. POLISHED HARDWOOD RAIL CAP FRAME + DIE-CAST 3D METALLIC CORNER & SIDE CASTINGS
  const woodInnerX = hx + cushionDepthBack - 0.002;
  const woodInnerZ = hz + cushionDepthBack - 0.002;
  const railWidth = 0.132;
  const woodOuterX = hx + cushionDepthBack + railWidth;
  const woodOuterZ = hz + cushionDepthBack + railWidth;
  const cornerR = 0.105;

  const railCapShape = new THREE.Shape();
  addRoundedRectToShape(
    railCapShape,
    -woodOuterX,
    -woodOuterZ,
    woodOuterX * 2,
    woodOuterZ * 2,
    cornerR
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
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 4,
    curveSegments: 36,
  });
  // Align wood grain cleanly along each rail's longitudinal direction!
  const rPos = railExtrude.attributes.position;
  const rUv = new Float32Array(rPos.count * 2);
  for (let i = 0; i < rPos.count; i++) {
    const px = rPos.getX(i);
    const py = rPos.getY(i);
    const pz = rPos.getZ(i);
    const onLongRail = Math.abs(py) > Math.abs(px) * (woodOuterZ / woodOuterX);
    if (onLongRail) {
      rUv[i * 2] = px * 1.1;
      rUv[i * 2 + 1] = py * 2.2 + pz * 1.8;
    } else {
      rUv[i * 2] = py * 1.1;
      rUv[i * 2 + 1] = px * 2.2 + pz * 1.8;
    }
  }
  railExtrude.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));

  const railFrameMesh = new THREE.Mesh(railExtrude, woodRailMat);
  railFrameMesh.rotation.x = -Math.PI / 2;
  railFrameMesh.position.y = -0.05;
  railFrameMesh.castShadow = true;
  railFrameMesh.receiveShadow = true;
  group.add(railFrameMesh);

  // Sculpted 3D Die-Cast Metal Outer Corner Castings (`乔氏/星牌式压铸金属大护角`)
  // Wraps all 4 outer rounded corners cleanly, adding real 3D industrial hardware detail!
  for (const sxSign of [-1, 1]) {
    for (const szSign of [-1, 1]) {
      const cx = sxSign * (woodOuterX - cornerR);
      const cz = szSign * (woodOuterZ - cornerR);
      const startAng =
        sxSign === 1 && szSign === 1
          ? 0
          : sxSign === -1 && szSign === 1
            ? Math.PI * 0.5
            : sxSign === -1 && szSign === -1
              ? Math.PI
              : Math.PI * 1.5;
      const cornerArmor = buildOuterCornerCastingMesh(
        cx,
        cz,
        cornerR + 0.0075,
        -0.055,
        railTopY + 0.0085,
        startAng - 0.14,
        startAng + Math.PI * 0.5 + 0.14,
        metalCastingMat
      );
      group.add(cornerArmor);
    }
  }

  // 4. FLUSH 3D BEVELED SIGHTS & TOURNAMENT CHALK CUBE
  const sightY = railTopY + 0.0068;
  const sightOffsetX = hx + cushionDepthBack + railWidth * 0.44;
  const sightOffsetZ = hz + cushionDepthBack + railWidth * 0.44;
  const pearlMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8f4e8,
    roughness: 0.14,
    metalness: 0.2,
    clearcoat: 0.95,
  });
  const diamondGeom = discipline.startsWith('snooker')
    ? new THREE.CylinderGeometry(0.0048, 0.0048, 0.002, 18)
    : (() => {
        const g = new THREE.OctahedronGeometry(0.0072, 0);
        g.scale(1, 0.16, 0.58);
        return g;
      })();

  for (let k = -3; k <= 3; k++) {
    if (k === 0 && table.hasPockets) continue;
    const dx = (k * table.playLength) / 8;
    for (const szSign of [-1, 1]) {
      const bezel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0082, 0.0082, 0.0012, 16),
        metalCastingMat
      );
      bezel.position.set(dx, sightY - 0.0003, szSign * sightOffsetZ);
      if (discipline.startsWith('snooker')) group.add(bezel);

      const d = new THREE.Mesh(
        diamondGeom,
        discipline.startsWith('snooker') ? metalCastingMat : pearlMat
      );
      d.position.set(dx, sightY, szSign * sightOffsetZ);
      group.add(d);
    }
  }
  for (let k = -1; k <= 1; k++) {
    const dz = (k * table.playWidth) / 4;
    for (const sxSign of [-1, 1]) {
      const d = new THREE.Mesh(
        diamondGeom,
        discipline.startsWith('snooker') ? metalCastingMat : pearlMat
      );
      if (!discipline.startsWith('snooker')) d.rotation.y = Math.PI / 2;
      d.position.set(sxSign * sightOffsetX, sightY, dz);
      group.add(d);
    }
  }

  // Sculpted 3D Tournament Chalk Cube with concave dimple sitting on head rail
  const chalkGroup = new THREE.Group();
  chalkGroup.position.set(-hx - cushionDepthBack - railWidth * 0.52, railTopY + 0.017, hz * 0.42);
  chalkGroup.rotation.y = 0.34;
  const chalkWrapper = new THREE.Mesh(
    new THREE.BoxGeometry(0.023, 0.02, 0.023),
    new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.45, metalness: 0.4 })
  );
  chalkWrapper.castShadow = true;
  chalkGroup.add(chalkWrapper);
  const chalkBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.0222, 0.006, 0.0222),
    new THREE.MeshStandardMaterial({
      color: discipline.startsWith('snooker') ? 0x1b8a5a : 0x1d6fd8,
      roughness: 0.94,
    })
  );
  chalkBody.position.y = 0.0085;
  chalkGroup.add(chalkBody);
  const chalkDimple = new THREE.Mesh(
    new THREE.SphereGeometry(0.0065, 14, 10),
    new THREE.MeshStandardMaterial({
      color: discipline.startsWith('snooker') ? 0x136843 : 0x1452a3,
      roughness: 0.96,
    })
  );
  chalkDimple.scale.set(1, 0.35, 1);
  chalkDimple.position.y = 0.0108;
  chalkGroup.add(chalkDimple);
  group.add(chalkGroup);

  // 5. TRUE 3D MULTI-PART POCKET ASSEMBLIES (NO WIREFRAME SHORTCUTS!)
  if (table.hasPockets) {
    const boltGeom = new THREE.CylinderGeometry(0.0042, 0.0042, 0.0032, 6); // Real hexagonal socket bolts!
    for (const p of table.pockets) {
      const outwardAngle = p.isMiddle
        ? Math.atan2(p.fallCenterZ, 0)
        : Math.atan2(p.fallCenterZ, p.fallCenterX);
      const halfArc = p.isMiddle ? Math.PI * 0.53 : Math.PI * 0.64;

      // Dark shock-absorbing pocket throat liner
      const linerDepth = 0.075;
      const linerMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(
          p.basketRadius + 0.004,
          p.basketRadius * 0.94,
          linerDepth,
          28,
          1,
          true
        ),
        pocketInteriorMat
      );
      linerMesh.position.set(p.fallCenterX, -linerDepth * 0.5 + 0.012, p.fallCenterZ);
      group.add(linerMesh);

      // 3D Braided Drop-Pocket Cord Basket: 3 horizontal retaining rings + 14 crisscrossed 3D diagonal struts + leather base cup!
      const netTopY = -linerDepth + 0.012;
      const netDepth = 0.135;
      const rTop = p.basketRadius * 0.92;
      const rBot = p.basketRadius * 0.62;

      for (const ringFrac of [0.05, 0.5, 0.95]) {
        const rr = rTop + (rBot - rTop) * ringFrac;
        const ry = netTopY - netDepth * ringFrac;
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(rr, 0.0032, 8, 24),
          ringFrac > 0.9 ? pocketLeatherMat : cordStrandMat
        );
        torus.rotation.x = Math.PI / 2;
        torus.position.set(p.fallCenterX, ry, p.fallCenterZ);
        group.add(torus);
      }

      const numStrands = 12;
      for (let s = 0; s < numStrands; s++) {
        for (const twist of [-1, 1]) {
          const a0 = (s / numStrands) * Math.PI * 2;
          const a1 = a0 + twist * 0.52;
          const p0 = new THREE.Vector3(
            p.fallCenterX + Math.cos(a0) * rTop,
            netTopY,
            p.fallCenterZ + Math.sin(a0) * rTop
          );
          const p1 = new THREE.Vector3(
            p.fallCenterX + Math.cos(a1) * rBot,
            netTopY - netDepth,
            p.fallCenterZ + Math.sin(a1) * rBot
          );
          const dir = p1.clone().sub(p0);
          const len = dir.length();
          const strand = new THREE.Mesh(
            new THREE.CylinderGeometry(0.0022, 0.0022, len, 6),
            cordStrandMat
          );
          strand.position.copy(p0).addScaledVector(dir, 0.5);
          strand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
          group.add(strand);
        }
      }

      // Leather bottom catch cup
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(rBot, rBot * 0.84, 0.024, 20),
        pocketLeatherMat
      );
      cup.position.set(p.fallCenterX, netTopY - netDepth - 0.01, p.fallCenterZ);
      group.add(cup);

      // Curved Brass Ball-Catch Gully Stirrup
      group.add(
        buildHorizontalPocketCollarMesh(
          p.fallCenterX,
          p.fallCenterZ,
          p.basketRadius * 0.8,
          0.0055,
          -0.165,
          outwardAngle - halfArc * 0.85,
          outwardAngle + halfArc * 0.85,
          metalCastingMat
        )
      );

      // Saddle-Stitched Leather Pocket Shield + Flush Machined Metal Pocket Iron Collar
      group.add(
        buildHorizontalPocketCollarMesh(
          p.fallCenterX,
          p.fallCenterZ,
          p.basketRadius + 0.014,
          0.017,
          railTopY - 0.007,
          outwardAngle - halfArc,
          outwardAngle + halfArc,
          pocketLeatherMat
        )
      );
      group.add(
        buildHorizontalPocketCollarMesh(
          p.fallCenterX,
          p.fallCenterZ,
          p.basketRadius + 0.013,
          0.014,
          railTopY + 0.007,
          outwardAngle - halfArc,
          outwardAngle + halfArc,
          metalCastingMat
        )
      );

      for (const endAng of [outwardAngle - halfArc * 0.9, outwardAngle + halfArc * 0.9]) {
        const bolt = new THREE.Mesh(boltGeom, metalCastingMat);
        bolt.position.set(
          p.fallCenterX + Math.cos(endAng) * (p.basketRadius + 0.0135),
          railTopY + 0.0155,
          p.fallCenterZ + Math.sin(endAng) * (p.basketRadius + 0.0135)
        );
        group.add(bolt);
      }
    }
  }

  // 6. RECESSED-PANEL TOURNAMENT APRON CABINET + UNDER-TABLE 3D BRASS CROSS-REST (`十字架杆器`)
  const apronHeight = 0.175;
  const apronY = -0.05 - apronHeight * 0.5;
  const apronW = woodOuterX * 2 - 0.072;
  const apronD = woodOuterZ * 2 - 0.072;

  const apronMesh = new THREE.Mesh(
    new THREE.BoxGeometry(apronW, apronHeight, apronD),
    woodRailMat
  );
  apronMesh.position.y = apronY;
  apronMesh.castShadow = true;
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // Decorative 3D beveled molding frames on all 4 apron sides
  for (const szSign of [-1, 1]) {
    for (const bayX of [-hx * 0.48, hx * 0.48]) {
      const panelW = hx * 0.72;
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(panelW, 0.095, 0.012),
        darkTrimWoodMat
      );
      frame.position.set(bayX, apronY + 0.006, szSign * (apronD * 0.5 + 0.003));
      group.add(frame);

      const innerTrim = new THREE.Mesh(
        new THREE.BoxGeometry(panelW - 0.03, 0.068, 0.015),
        woodRailMat
      );
      innerTrim.position.set(bayX, apronY + 0.006, szSign * (apronD * 0.5 + 0.004));
      group.add(innerTrim);
    }
  }

  // Lower metallic trim strip & Championship Head/Foot Nameplates
  const apronTrim = new THREE.Mesh(
    new THREE.BoxGeometry(apronW + 0.016, 0.016, apronD + 0.016),
    metalCastingMat
  );
  apronTrim.position.y = -0.05 - apronHeight + 0.01;
  group.add(apronTrim);

  for (const sxSign of [-1, 1]) {
    const plaqueBezel = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.048, 0.32),
      darkTrimWoodMat
    );
    plaqueBezel.position.set(sxSign * (apronW * 0.5 + 0.003), apronY + 0.006, 0);
    group.add(plaqueBezel);
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(0.015, 0.034, 0.28),
      metalCastingMat
    );
    plaque.position.set(sxSign * (apronW * 0.5 + 0.004), apronY + 0.006, 0);
    group.add(plaque);
  }

  // Authentic 3D Sculpted Brass Cross-Rest (`十字架杆器`) hanging on twin brass hooks under +Z apron!
  const restGroup = new THREE.Group();
  const restZ = apronD * 0.5 + 0.032;
  const restY = apronY - 0.055;
  for (const hxPos of [-0.42, 0.42]) {
    const hookStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.045, 10),
      metalCastingMat
    );
    hookStem.rotation.x = Math.PI / 2;
    hookStem.position.set(hxPos, restY + 0.014, restZ - 0.018);
    restGroup.add(hookStem);
    const hookTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.022, 10),
      metalCastingMat
    );
    hookTip.position.set(hxPos, restY + 0.01, restZ + 0.004);
    restGroup.add(hookTip);
  }
  const restShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0065, 0.0095, 1.32, 14),
    new THREE.MeshStandardMaterial({ color: 0xdab982, roughness: 0.34 })
  );
  restShaft.rotation.z = Math.PI / 2;
  restShaft.position.set(0, restY, restZ);
  restGroup.add(restShaft);
  // Sculpted brass X-cross head at +X end of rest shaft
  for (const ang of [Math.PI * 0.24, -Math.PI * 0.24]) {
    const bar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.0045, 0.078, 12),
      metalCastingMat
    );
    bar.rotation.x = ang;
    bar.position.set(0.67, restY, restZ);
    restGroup.add(bar);
  }
  group.add(restGroup);

  // 7. SCULPTED PEDESTAL LEGS (Turned Baluster for Snooker/Club, Fluted Gold-Collared Pillars for Pool, Trapezoidal Dual-Frame for Carom)
  const legTopY = -0.05 - apronHeight;
  const legFloorY = -table.slateHeight;
  const legLen = Math.max(0.36, legTopY - legFloorY - 0.042);

  if (!table.hasPockets) {
    // Modern Carom Cantilevered Architectural Dual-Pedestal Beams
    for (const lx of [-hx * 0.58, hx * 0.58]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, legLen, hz * 1.25),
        woodRailMat
      );
      pillar.position.set(lx, legFloorY + 0.042 + legLen * 0.5, 0);
      pillar.castShadow = true;
      group.add(pillar);

      const baseFoot = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.042, hz * 1.38),
        metalCastingMat
      );
      baseFoot.position.set(lx, legFloorY + 0.021, 0);
      group.add(baseFoot);
    }
  } else {
    const lathePts: THREE.Vector2[] = [];
    const profileSamples = 24;
    for (let i = 0; i <= profileSamples; i++) {
      const t = i / profileSamples;
      let r = 0.058 + 0.022 * t;
      if (t < 0.12) r = 0.072 - t * 0.08;
      else if (t < 0.26) r = 0.056 + Math.sin(((t - 0.12) / 0.14) * Math.PI) * 0.018;
      else if (t < 0.78) r = 0.058 + 0.024 * Math.sin(((t - 0.26) / 0.52) * Math.PI * 0.85);
      else r = 0.082 + (t - 0.78) * 0.065;
      lathePts.push(new THREE.Vector2(r, t * legLen));
    }
    const turnedLegGeom = new THREE.LatheGeometry(lathePts, 28);
    const footBrassGeom = new THREE.CylinderGeometry(0.072, 0.084, 0.044, 24);
    const collarRingGeom = new THREE.TorusGeometry(0.078, 0.007, 10, 24);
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

        const foot = new THREE.Mesh(footBrassGeom, metalCastingMat);
        foot.position.set(lx, legFloorY + 0.022, lz);
        foot.castShadow = true;
        group.add(foot);

        const ring = new THREE.Mesh(collarRingGeom, metalCastingMat);
        ring.position.set(lx, legTopY - 0.038, lz);
        group.add(ring);
      }
    }
  }

  return group;
}

/**
 * Builds a sculpted 3D outer metallic corner armor plate wrapping the rounded rail corner.
 */
function buildOuterCornerCastingMesh(
  cx: number,
  cz: number,
  radius: number,
  yBottom: number,
  yTop: number,
  startAngle: number,
  endAngle: number,
  mat: THREE.Material
): THREE.Mesh {
  const steps = 20;
  const thickness = 0.008;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const a = startAngle + (endAngle - startAngle) * u;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const rOut = radius;
    const rIn = radius - thickness;

    // 4 vertices per slice: 0=outBot, 1=outTop, 2=inTop, 3=inBot
    positions.push(
      cx + cos * rOut, yBottom, cz + sin * rOut,
      cx + cos * rOut, yTop, cz + sin * rOut,
      cx + cos * rIn, yTop, cz + sin * rIn,
      cx + cos * rIn, yBottom, cz + sin * rIn
    );
  }

  for (let i = 0; i < steps; i++) {
    const b0 = i * 4;
    const b1 = (i + 1) * 4;
    // Outer face
    indices.push(b0 + 0, b1 + 0, b0 + 1, b0 + 1, b1 + 0, b1 + 1);
    // Top bevel cap
    indices.push(b0 + 1, b1 + 1, b0 + 2, b0 + 2, b1 + 1, b1 + 2);
    // Bottom cap
    indices.push(b0 + 3, b1 + 3, b0 + 0, b0 + 0, b1 + 3, b1 + 0);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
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
      [0.0, noseY],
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
