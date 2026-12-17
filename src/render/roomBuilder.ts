import * as THREE from 'three';
import { HallThemeId, TableBlueprint } from '../core/types';
import { PbrAssetLoader } from './pbrAssetLoader';

/**
 * Architectural 4K PBR Billiard Hall Venue Builder (V2 Simulator Grade):
 * Uses real 4K photographic parquet wood decking, red brick masonry, plastered walls,
 * walnut timber beams, leather booths, multi-table club furnishings, coffered ceilings,
 * and broadcast arena architecture.
 */
export function buildBilliardHallGroup(
  theme: HallThemeId,
  table: TableBlueprint
): THREE.Group {
  const group = new THREE.Group();
  group.name = `BilliardHall_${theme}`;

  const floorY = -table.slateHeight;

  if (theme === 'crucible_arena') {
    buildCrucibleArena(group, table, floorY);
  } else if (theme === 'classic_club') {
    buildClassicWalnutClub(group, table, floorY);
  } else {
    buildModernStudioLoft(group, table, floorY);
  }

  return group;
}

export function buildEnvironmentProbeScene(theme: HallThemeId): THREE.Scene {
  const probeScene = new THREE.Scene();
  probeScene.background = new THREE.Color(
    theme === 'crucible_arena' ? 0x141d2c : theme === 'classic_club' ? 0x2d1f16 : 0x2b313b
  );

  const panelMat = new THREE.MeshBasicMaterial({
    color: theme === 'classic_club' ? 0xfff3dc : 0xf7fbff,
  });
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.12), panelMat);
    p.rotation.x = Math.PI / 2;
    p.position.set((i - 1) * 0.98, 1.45, 0);
    probeScene.add(p);
  }

  const wallColor =
    theme === 'crucible_arena' ? 0x283c5c : theme === 'classic_club' ? 0x664127 : 0x4b5563;
  const sideMat = new THREE.MeshBasicMaterial({ color: wallColor });
  for (const sz of [-4.5, 4.5]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.2), sideMat);
    w.position.set(0, 0.5, sz);
    w.lookAt(0, 0.5, 0);
    probeScene.add(w);
  }

  const groundBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: 0x153d24 })
  );
  groundBounce.rotation.x = -Math.PI / 2;
  groundBounce.position.y = -0.5;
  probeScene.add(groundBounce);

  return probeScene;
}

function buildCrucibleArena(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const parquet = PbrAssetLoader.getPbrSet('floor_parquet', 8, 7);
  const fabric = PbrAssetLoader.getPbrSet('baize_fabric', 18, 16);
  const leather = PbrAssetLoader.getPbrSet('pocket_leather', 3, 3);
  const walnut = PbrAssetLoader.getPbrSet('rail_walnut', 4, 2);

  // 1. Arena Outer Hardwood Stage Deck + Royal Crimson Tournament Carpet
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(17, 15),
    new THREE.MeshPhysicalMaterial({
      map: parquet.diff,
      normalMap: parquet.normal,
      roughnessMap: parquet.arm,
      color: 0x475569,
      roughness: 0.48,
      clearcoat: 0.25,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  const innerCarpet = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 3.4, table.playWidth + 3.2),
    new THREE.MeshPhysicalMaterial({
      normalMap: fabric.normal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      color: 0x541b26,
      roughness: 0.9,
      sheen: 0.3,
      sheenColor: new THREE.Color(0x88293b),
    })
  );
  innerCarpet.rotation.x = -Math.PI / 2;
  innerCarpet.position.y = floorY + 0.003;
  innerCarpet.receiveShadow = true;
  group.add(innerCarpet);

  // Gold carpet border inlay
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdcae4c,
    roughness: 0.25,
    metalness: 0.88,
  });

  // 2. Wood-and-Navy Illuminated Arena Perimeter Barriers
  const boardHalfX = table.playLength * 0.5 + 2.75;
  const boardHalfZ = table.playWidth * 0.5 + 2.65;
  const boardH = 0.88;
  const boardMat = new THREE.MeshPhysicalMaterial({
    map: walnut.diff,
    normalMap: walnut.normal,
    color: 0x24344d,
    roughness: 0.38,
    clearcoat: 0.45,
  });
  const ledStripMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });

  const sides = [
    { w: boardHalfX * 2, x: 0, z: -boardHalfZ, ry: 0 },
    { w: boardHalfX * 2, x: 0, z: boardHalfZ, ry: 0 },
    { w: boardHalfZ * 2, x: -boardHalfX, z: 0, ry: Math.PI / 2 },
    { w: boardHalfZ * 2, x: boardHalfX, z: 0, ry: Math.PI / 2 },
  ];
  for (const s of sides) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(s.w, boardH, 0.1), boardMat);
    wall.position.set(s.x, floorY + boardH * 0.5, s.z);
    wall.rotation.y = s.ry;
    wall.receiveShadow = true;
    group.add(wall);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.03, 0.036, 0.13), brassMat);
    cap.position.set(s.x, floorY + boardH + 0.018, s.z);
    cap.rotation.y = s.ry;
    group.add(cap);

    const led = new THREE.Mesh(new THREE.BoxGeometry(s.w - 0.4, 0.016, 0.115), ledStripMat);
    led.position.set(s.x, floorY + 0.12, s.z);
    led.rotation.y = s.ry;
    group.add(led);
  }

  // 3. 360-Degree Tiered Upholstered Amphitheater Seating Rows (BOTH ±Z sides AND ±X ends!)
  const tierMat = new THREE.MeshStandardMaterial({ color: 0x1e2c42, roughness: 0.82 });
  const seatLeatherMat = new THREE.MeshPhysicalMaterial({
    map: leather.diff,
    normalMap: leather.normal,
    color: 0x2e466b,
    roughness: 0.52,
  });
  for (let tier = 0; tier < 4; tier++) {
    const h = 0.45 + tier * 0.46;
    const distZ = boardHalfZ + 0.72 + tier * 0.86;
    for (const szSign of [-1, 1]) {
      const riser = new THREE.Mesh(new THREE.BoxGeometry(14.6, h, 0.78), tierMat);
      riser.position.set(0, floorY + h * 0.5, szSign * distZ);
      group.add(riser);

      for (let sIdx = -7; sIdx <= 7; sIdx++) {
        if (sIdx === 0) continue;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.36, 0.44), seatLeatherMat);
        seat.position.set(sIdx * 0.84, floorY + h + 0.18, szSign * (distZ + 0.08));
        group.add(seat);
      }
    }

    // End-of-table (±X) amphitheater tiers directly visible behind the 15-ball rack in first-person stance!
    const distX = boardHalfX + 0.72 + tier * 0.86;
    for (const sxSign of [-1, 1]) {
      const riserX = new THREE.Mesh(new THREE.BoxGeometry(0.78, h, 10.6), tierMat);
      riserX.position.set(sxSign * distX, floorY + h * 0.5, 0);
      group.add(riserX);

      for (let sIdx = -5; sIdx <= 5; sIdx++) {
        if (sIdx === 0) continue;
        const seatX = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.36, 0.66), seatLeatherMat);
        seatX.position.set(sxSign * (distX + 0.08), floorY + h + 0.18, sIdx * 0.84);
        group.add(seatX);
      }
    }
  }

  // Illuminated Championship Stage Portal Columns on ±X ends
  for (const sxSign of [-1, 1]) {
    for (const pz of [-2.4, 2.4]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.8, 0.28), boardMat);
      col.position.set(sxSign * (boardHalfX + 3.9), floorY + 1.9, pz);
      group.add(col);
      const goldBand = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.08, 0.31), brassMat);
      goldBand.position.set(sxSign * (boardHalfX + 3.9), floorY + 1.85, pz);
      group.add(goldBand);
    }
  }

  // Player Lounge Armchairs & Side Mineral-Water Tables
  const chairMat = new THREE.MeshPhysicalMaterial({
    map: leather.diff,
    normalMap: leather.normal,
    color: 0x3b231d,
    roughness: 0.48,
  });
  for (const sxSign of [-1, 1]) {
    const chair = new THREE.Group();
    chair.position.set(sxSign * 1.55, floorY, -boardHalfZ + 0.48);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.42, 0.58), chairMat);
    seat.position.y = 0.21;
    chair.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.62, 0.14), chairMat);
    back.position.set(0, 0.68, -0.22);
    chair.add(back);
    for (const armS of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.54), chairMat);
      arm.position.set(armS * 0.34, 0.48, 0);
      chair.add(arm);
    }
    group.add(chair);

    // Side table between chairs
    if (sxSign === 1) {
      const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 20), boardMat);
      tbl.position.set(0, floorY + 0.54, -boardHalfZ + 0.46);
      group.add(tbl);
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.14, 0.54, 16), brassMat);
      ped.position.set(0, floorY + 0.27, -boardHalfZ + 0.46);
      group.add(ped);
    }
  }

  // Arena Outer Ceiling Truss & Backdrop Enclosure
  const outerBox = new THREE.Mesh(
    new THREE.BoxGeometry(17, 5.6, 15.5),
    new THREE.MeshStandardMaterial({
      color: 0x131b29,
      roughness: 0.9,
      side: THREE.BackSide,
    })
  );
  outerBox.position.y = floorY + 2.8;
  group.add(outerBox);

  for (const [lx, lz] of [
    [-4.5, -3.8],
    [4.5, -3.8],
    [-4.5, 3.8],
    [4.5, 3.8],
  ]) {
    const wash = new THREE.PointLight(0x9ec5ff, 3.8, 14.0, 1.15);
    wash.position.set(lx, 2.5, lz);
    group.add(wash);
  }

  buildOverheadCanopyLamp(group, table.playLength * 0.84, table.playWidth * 0.68, 1.56, 'arena');
}

function buildClassicWalnutClub(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const parquet = PbrAssetLoader.getPbrSet('floor_parquet', 7, 6);
  const brick = PbrAssetLoader.getPbrSet('wall_brick', 6, 2);
  const plaster = PbrAssetLoader.getPbrSet('wall_plaster', 5, 2);
  const walnut = PbrAssetLoader.getPbrSet('rail_walnut', 4, 2);
  const leather = PbrAssetLoader.getPbrSet('pocket_leather', 3, 3);
  const fabric = PbrAssetLoader.getPbrSet('baize_fabric', 14, 14);

  // 1. Real 4K Satin Hardwood Deck Flooring
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(15.5, 13.5),
    new THREE.MeshPhysicalMaterial({
      map: parquet.diff,
      normalMap: parquet.normal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: parquet.arm,
      aoMap: parquet.arm,
      roughness: 0.44,
      clearcoat: 0.32,
      clearcoatRoughness: 0.28,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  // Heritage Persian-style burgundy wool rug with gold border under main table
  const rugBorder = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 1.72, table.playWidth + 1.72),
    new THREE.MeshStandardMaterial({ color: 0x8f6b32, roughness: 0.88 })
  );
  rugBorder.rotation.x = -Math.PI / 2;
  rugBorder.position.y = floorY + 0.0025;
  rugBorder.receiveShadow = true;
  group.add(rugBorder);

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 1.56, table.playWidth + 1.56),
    new THREE.MeshPhysicalMaterial({
      normalMap: fabric.normal,
      color: 0x4d1c1d,
      roughness: 0.92,
      sheen: 0.35,
    })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = floorY + 0.004;
  rug.receiveShadow = true;
  group.add(rug);

  // 2. Architectural 4K Red Brick Accent Walls (±X) & Warm Plastered Walls (±Z) + Coffered Timber Ceiling!
  const roomW = 14.6;
  const roomD = 12.4;
  const roomH = 4.1;

  const plasterMat = new THREE.MeshStandardMaterial({
    map: plaster.diff,
    normalMap: plaster.normal,
    roughnessMap: plaster.arm,
    color: 0xa69480,
    roughness: 0.85,
    envMapIntensity: 0.55,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    map: brick.diff,
    normalMap: brick.normal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: brick.arm,
    aoMap: brick.arm,
    aoMapIntensity: 0.45,
    color: 0xd8b8a6,
    roughness: 0.8,
    envMapIntensity: 0.65,
  });

  for (const szSign of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomH), plasterMat);
    w.position.set(0, floorY + roomH * 0.5, szSign * roomD * 0.5);
    if (szSign === 1) w.rotation.y = Math.PI;
    w.receiveShadow = true;
    group.add(w);
  }
  for (const sxSign of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(roomD, roomH), brickMat);
    w.position.set(sxSign * roomW * 0.5, floorY + roomH * 0.5, 0);
    w.rotation.y = sxSign === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
    w.receiveShadow = true;
    group.add(w);
  }

  // Coffered Timber Ceiling + Exposed Walnut Beams
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(roomW, roomD),
    new THREE.MeshStandardMaterial({ color: 0x2b241f, roughness: 0.9 })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = floorY + roomH;
  group.add(ceiling);

  const dadoMat = new THREE.MeshPhysicalMaterial({
    map: walnut.diff,
    normalMap: walnut.normal,
    roughnessMap: walnut.arm,
    color: 0x6b442d,
    roughness: 0.54,
    clearcoat: 0.14,
    clearcoatRoughness: 0.52,
    envMapIntensity: 0.38,
  });

  for (let bx = -5.4; bx <= 5.4; bx += 2.7) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, roomD), dadoMat);
    beam.position.set(bx, floorY + roomH - 0.12, 0);
    group.add(beam);
  }

  // Sculpted Walnut Dado Wainscoting + Chair Rail Moulding along all 4 walls
  for (const sz of [-roomD * 0.5 + 0.04, roomD * 0.5 - 0.04]) {
    const dado = new THREE.Mesh(new THREE.BoxGeometry(roomW, 1.18, 0.06), dadoMat);
    dado.position.set(0, floorY + 0.59, sz);
    group.add(dado);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.05, 0.1), dadoMat);
    cap.position.set(0, floorY + 1.2, sz);
    group.add(cap);
  }
  for (const sx of [-roomW * 0.5 + 0.04, roomW * 0.5 - 0.04]) {
    const dado = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.18, roomD), dadoMat);
    dado.position.set(sx, floorY + 0.59, 0);
    group.add(dado);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, roomD), dadoMat);
    cap.position.set(sx, floorY + 1.2, 0);
    group.add(cap);
  }

  // Warm Frosted Glass & Brass Wall Sconces on BOTH ±Z walls AND ±X brick walls (visible directly behind the rack!)
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdcae4c,
    metalness: 0.9,
    roughness: 0.22,
  });
  const sconceGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.24, 0.95) });
  for (const sx of [-3.6, 0, 3.6]) {
    for (const szSign of [-1, 1]) {
      const wz = szSign * (roomD * 0.5 - 0.14);
      const backplate = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16), brassMat);
      backplate.rotation.x = Math.PI / 2;
      backplate.position.set(sx, floorY + 2.15, szSign * (roomD * 0.5 - 0.05));
      group.add(backplate);

      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.055, 0.24, 18), sconceGlowMat);
      shade.position.set(sx, floorY + 2.24, wz);
      group.add(shade);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.04, 0.08, 16), brassMat);
      collar.position.set(sx, floorY + 2.09, wz);
      group.add(collar);
    }
  }
  for (const sz of [-2.4, 2.4]) {
    for (const sxSign of [-1, 1]) {
      const wx = sxSign * (roomW * 0.5 - 0.14);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.055, 0.24, 18), sconceGlowMat);
      shade.position.set(wx, floorY + 2.05, sz);
      group.add(shade);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.04, 0.08, 16), brassMat);
      collar.position.set(wx, floorY + 1.9, sz);
      group.add(collar);
    }
  }

  // Framed Heritage Championship Art & Mahogany Credenza on +X Brick Wall (directly behind foot rail in break view!)
  const credenza = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.92, 2.8), dadoMat);
  credenza.position.set(roomW * 0.5 - 0.32, floorY + 0.46, 0);
  credenza.castShadow = true;
  group.add(credenza);

  for (const fz of [-1.4, 0, 1.4]) {
    const frameOuter = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.78, 0.96), dadoMat);
    frameOuter.position.set(roomW * 0.5 - 0.06, floorY + 1.85, fz);
    group.add(frameOuter);
    const canvasArt = new THREE.Mesh(
      new THREE.PlaneGeometry(0.82, 0.64),
      new THREE.MeshStandardMaterial({
        color: fz === 0 ? 0x1c3d2b : 0x3b2a22,
        roughness: 0.7,
      })
    );
    canvasArt.rotation.y = -Math.PI / 2;
    canvasArt.position.set(roomW * 0.5 - 0.09, floorY + 1.85, fz);
    group.add(canvasArt);
  }

  for (const [lx, lz] of [
    [-3.4, -4.5],
    [3.4, -4.5],
    [-3.4, 4.5],
    [3.4, 4.5],
    [-5.8, -2.1],
    [-5.8, 2.1],
    [5.8, -2.1],
    [5.8, 2.1],
  ]) {
    const clubLight = new THREE.PointLight(0xffdfb0, 6.2, 14.5, 1.12);
    clubLight.position.set(lx, 2.3, lz);
    group.add(clubLight);
  }

  // Handcrafted Walnut Wall Cue Cabinet with 8 Spliced Cues + Hanging Triangle Rack
  const rackGroup = new THREE.Group();
  rackGroup.position.set(-2.1, floorY + 1.55, -roomD * 0.5 + 0.11);
  rackGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.68, 0.05), dadoMat));
  rackGroup.add(
    (() => {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.14), dadoMat);
      shelf.position.set(0, -0.82, 0.04);
      return shelf;
    })()
  );
  const ashMat = new THREE.MeshStandardMaterial({ color: 0xe6cb98, roughness: 0.3 });
  const buttMat = new THREE.MeshStandardMaterial({ color: 0x1c1412, roughness: 0.25 });
  for (let i = 0; i < 8; i++) {
    const cx = (i - 3.5) * 0.13;
    const cueStick = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.0135, 1.45, 12), ashMat);
    cueStick.position.set(cx, 0.03, 0.05);
    rackGroup.add(cueStick);
    const cueButt = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.015, 0.42, 12), buttMat);
    cueButt.position.set(cx, -0.51, 0.05);
    rackGroup.add(cueButt);
  }
  group.add(rackGroup);

  // Vintage Tournament Scoreboard & Framed Championship Prints
  const boardGroup = new THREE.Group();
  boardGroup.position.set(2.1, floorY + 1.78, -roomD * 0.5 + 0.09);
  boardGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.82, 0.06), dadoMat));
  const slatePlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(1.24, 0.64),
    new THREE.MeshStandardMaterial({ color: 0x15281e, roughness: 0.76 })
  );
  slatePlaque.position.set(0, 0, 0.033);
  boardGroup.add(slatePlaque);
  for (const ry of [-0.15, 0.15]) {
    const runner = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 1.16, 12), brassMat);
    runner.rotation.z = Math.PI / 2;
    runner.position.set(0, ry, 0.05);
    boardGroup.add(runner);
  }
  group.add(boardGroup);

  // 4K Leather Chesterfield Lounge Sofa & Drink Table along Brick Wall (-X)
  const sofa = new THREE.Group();
  sofa.position.set(-roomW * 0.5 + 0.62, floorY, 0);
  const sofaMat = new THREE.MeshPhysicalMaterial({
    map: leather.diff,
    normalMap: leather.normal,
    roughnessMap: leather.arm,
    color: 0x4a251b,
    roughness: 0.48,
    clearcoat: 0.2,
  });
  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.4, 2.6), sofaMat);
  sofaBase.position.y = 0.2;
  sofa.add(sofaBase);
  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.58, 2.6), sofaMat);
  sofaBack.position.set(-0.29, 0.64, 0);
  sofa.add(sofaBack);
  for (const szArm of [-1.22, 1.22]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.34, 0.22), sofaMat);
    arm.position.set(0, 0.52, szArm);
    sofa.add(arm);
  }
  group.add(sofa);

  // Neighboring Billiard Table with own Brass Chandelier, Rails & Resting Balls
  const neighborZ = 4.15;
  if (neighborZ > table.playWidth * 0.5 + 2.3) {
    const nGroup = new THREE.Group();
    nGroup.position.set(0, 0, neighborZ);
    const nCloth = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.05, 1.24),
      new THREE.MeshStandardMaterial({ color: 0x1b6d39, roughness: 0.85 })
    );
    nCloth.position.y = -0.015;
    nGroup.add(nCloth);

    for (const sz of [-0.67, 0.67]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.095, 0.12), dadoMat);
      r.position.set(0, 0.022, sz);
      nGroup.add(r);
    }
    for (const sx of [-1.26, 1.26]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.095, 1.44), dadoMat);
      r.position.set(sx, 0.022, 0);
      nGroup.add(r);
    }
    const nBallColors = [0xf2ead7, 0xd62828, 0xf3b71b, 0x1754b8, 0x141518, 0x157a46];
    nBallColors.forEach((col, idx) => {
      const nb = new THREE.Mesh(
        new THREE.SphereGeometry(0.0285, 16, 14),
        new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.1, clearcoat: 1.0 })
      );
      nb.position.set(-0.62 + idx * 0.25, 0.038, Math.sin(idx * 1.9) * 0.28);
      nGroup.add(nb);
    });

    const nApron = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.17, 1.34), dadoMat);
    nApron.position.y = -0.115;
    nGroup.add(nApron);
    for (const lx of [-1.04, 1.04]) {
      for (const lz of [-0.53, 0.53]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.05, 0.62, 16), dadoMat);
        leg.position.set(lx, -0.46, lz);
        nGroup.add(leg);
      }
    }
    group.add(nGroup);
  }

  buildClassicBrassChandelier(group, table.playLength * 0.74, 1.44);
}

function buildModernStudioLoft(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const plaster = PbrAssetLoader.getPbrSet('wall_plaster', 6, 6);
  const parquet = PbrAssetLoader.getPbrSet('floor_parquet', 6, 5);
  const walnut = PbrAssetLoader.getPbrSet('rail_walnut', 2, 4);
  const fabric = PbrAssetLoader.getPbrSet('baize_fabric', 16, 16);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(15.5, 13.5),
    new THREE.MeshPhysicalMaterial({
      map: parquet.diff,
      normalMap: parquet.normal,
      roughnessMap: parquet.arm,
      color: 0x646c78,
      roughness: 0.52,
      clearcoat: 0.2,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 1.85, table.playWidth + 1.85),
    new THREE.MeshPhysicalMaterial({
      normalMap: fabric.normal,
      color: 0x222730,
      roughness: 0.92,
      sheen: 0.25,
    })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = floorY + 0.003;
  rug.receiveShadow = true;
  group.add(rug);

  const roomBox = new THREE.Mesh(
    new THREE.BoxGeometry(14.8, 4.3, 12.8),
    new THREE.MeshStandardMaterial({
      map: plaster.diff,
      normalMap: plaster.normal,
      color: 0x4b5362,
      roughness: 0.82,
      side: THREE.BackSide,
    })
  );
  roomBox.position.y = floorY + 2.15;
  group.add(roomBox);

  // Architectural Oak Acoustic Slat Wall (-Z) with PBR grain
  const slatMat = new THREE.MeshPhysicalMaterial({
    map: walnut.diff,
    normalMap: walnut.normal,
    color: 0xb6885d,
    roughness: 0.42,
  });
  for (let i = -24; i <= 24; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.07, 3.8, 0.05), slatMat);
    slat.position.set(i * 0.16, floorY + 1.95, -6.34);
    group.add(slat);
  }

  // Mullioned Industrial Loft Daylight Window (+X)
  const winGroup = new THREE.Group();
  winGroup.position.set(7.36, floorY + 2.15, 0);
  winGroup.rotation.y = -Math.PI / 2;
  winGroup.add(
    new THREE.Mesh(
      new THREE.PlaneGeometry(4.6, 2.6),
      new THREE.MeshBasicMaterial({ color: 0xe6f0fa })
    )
  );
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x181b20, metalness: 0.7, roughness: 0.35 });
  for (let mx = -2.3; mx <= 2.3; mx += 1.15) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.65, 0.06), frameMat);
    bar.position.x = mx;
    winGroup.add(bar);
  }
  for (let my = -1.3; my <= 1.3; my += 0.86) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(4.65, 0.05, 0.06), frameMat);
    bar.position.y = my;
    winGroup.add(bar);
  }
  group.add(winGroup);

  for (const [lx, lz] of [
    [-3.4, -4.4],
    [3.4, -4.4],
    [4.8, 0.0],
    [0.0, 4.4],
  ]) {
    const loftLight = new THREE.PointLight(0xf5f8ff, 4.0, 14.0, 1.15);
    loftLight.position.set(lx, 2.3, lz);
    group.add(loftLight);
  }

  buildOverheadCanopyLamp(group, table.playLength * 0.85, table.playWidth * 0.64, 1.52, 'studio');
}

function buildOverheadCanopyLamp(
  group: THREE.Group,
  lenX: number,
  widZ: number,
  heightY: number,
  style: 'arena' | 'studio'
): void {
  const lampGroup = new THREE.Group();
  lampGroup.name = 'OverheadLuminaireGroup';
  lampGroup.position.y = heightY;

  const housingMat = new THREE.MeshStandardMaterial({
    color: style === 'arena' ? 0x151920 : 0x20252e,
    roughness: 0.32,
    metalness: 0.68,
  });
  lampGroup.add(new THREE.Mesh(new THREE.BoxGeometry(lenX, 0.1, widZ), housingMat));

  // Emissive HDR diffuser > 1.0 brightness so physical Bloom gives realistic soft halation!
  const diffuser = new THREE.Mesh(
    new THREE.PlaneGeometry(lenX - 0.09, widZ - 0.09),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.35, 1.34, 1.3) })
  );
  diffuser.rotation.x = Math.PI / 2;
  diffuser.position.y = -0.051;
  lampGroup.add(diffuser);

  // Louvered grid baffles across competition lamp
  const baffleMat = new THREE.MeshStandardMaterial({ color: 0x2c3340, metalness: 0.7, roughness: 0.3 });
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.025, widZ - 0.1), baffleMat);
    b.position.set((i / 4) * lenX, -0.055, 0);
    lampGroup.add(b);
  }

  const cableMat = new THREE.MeshStandardMaterial({ color: 0x768190, metalness: 0.85 });
  for (const sx of [-lenX * 0.38, lenX * 0.38]) {
    for (const sz of [-widZ * 0.36, widZ * 0.36]) {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 2.0, 8), cableMat);
      cable.position.set(sx, 1.04, sz);
      lampGroup.add(cable);
    }
  }

  group.add(lampGroup);
}

function buildClassicBrassChandelier(
  group: THREE.Group,
  spanX: number,
  heightY: number
): void {
  const chand = new THREE.Group();
  chand.name = 'OverheadLuminaireGroup';
  chand.position.y = heightY;

  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcae4c,
    roughness: 0.2,
    metalness: 0.92,
    clearcoat: 0.4,
  });
  const shadeMat = new THREE.MeshPhysicalMaterial({
    color: 0x126e38,
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const shadeInnerMat = new THREE.MeshStandardMaterial({
    color: 0xfef9eb,
    roughness: 0.3,
    side: THREE.BackSide,
  });
  const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.38, 1.12) });

  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, spanX, 16), brassMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 0.24;
  chand.add(bar);

  const numShades = spanX > 2.2 ? 4 : 3;
  for (let i = 0; i < numShades; i++) {
    const x = -spanX * 0.42 + (i / (numShades - 1)) * (spanX * 0.84);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.19, 28, 1, true), shadeMat);
    shade.position.set(x, 0.06, 0);
    chand.add(shade);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.246, 0.186, 24, 1, true), shadeInnerMat);
    inner.position.set(x, 0.059, 0);
    chand.add(inner);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.006, 10, 28), brassMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, -0.035, 0);
    chand.add(rim);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.14, 12), brassMat);
    stem.position.set(x, 0.19, 0);
    chand.add(stem);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.056, 16, 12), bulbMat);
    bulb.position.set(x, 0.015, 0);
    chand.add(bulb);
  }

  for (const sx of [-spanX * 0.34, spanX * 0.34]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.8, 12), brassMat);
    rod.position.set(sx, 1.12, 0);
    chand.add(rod);
  }

  group.add(chand);
}
